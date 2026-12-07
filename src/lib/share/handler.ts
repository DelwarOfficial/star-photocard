import { z } from 'zod';
import { EXPORT_HEIGHT, EXPORT_WIDTH } from '../../config/templates';
import { readBoundedBytes, verifyImageSignature } from '../security/boundedFetch';
import { enforceRateLimit } from '../security/requestLimits';
import { shareAvailability } from './availability';
import { exchangeFacebookCode, FACEBOOK_SCOPES, FACEBOOK_VERSION, facebookEmptyReason, facebookPages, publishFacebook, reconnect, ShareError } from './facebookGraph';
import { channelId, manualYouTube, publishYouTube, youtubeChannels, youtubeToken, YOUTUBE_SCOPE } from './youtubeApi';

export type ShareProvider = 'facebook' | 'youtube';
type Env = Record<string, unknown>;
type SessionStore = Pick<KVNamespace, 'get' | 'put' | 'delete'>;
const MAX_PNG = 4 * 1024 * 1024;
const CAPTION_MAX = 1500;
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const opaque = z.string().regex(/^[a-f0-9]{64}$/);
const cookieAttrs = 'Path=/; HttpOnly; Secure; SameSite=Lax';
const sessionSchema = z.object({
  token: z.string().min(1).max(4096),
  refresh: z.string().min(1).max(4096).optional(),
  tokenExpiry: z.number().positive(),
  expires: z.number().positive(),
});

function configuration(env: Env, provider: ShareProvider, request: Request) {
  const prefix = provider === 'facebook' ? 'FB' : 'GOOGLE';
  const parsed = z.object({
    appId: z.string().regex(/^[A-Za-z0-9_.-]{1,200}$/),
    secret: z.string().min(16).max(512),
    redirect: z.url(),
    key: z.string().min(32).max(512),
  }).safeParse({ appId: provider === 'facebook' ? env.FB_APP_ID : env.GOOGLE_CLIENT_ID, secret: provider === 'facebook' ? env.FB_APP_SECRET : env.GOOGLE_CLIENT_SECRET, redirect: env[prefix + '_REDIRECT_URI'], key: env.SHARE_SESSION_KEY });
  const store = env.SHARE_SESSIONS as SessionStore | undefined;
  if (!parsed.success || !store?.get || !store.put || !store.delete) {
    throw new ShareError(503, 'SHARE_NOT_CONFIGURED', 'Sharing is not configured for this environment.');
  }
  const redirect = new URL(parsed.data.redirect);
  const local = redirect.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(redirect.hostname);
  if ((!local && redirect.protocol !== 'https:') || redirect.username || redirect.password ||
      redirect.href !== new URL(`/api/${provider}/callback`, request.url).href) {
    throw new ShareError(503, 'SHARE_NOT_CONFIGURED', 'The sharing callback is not configured for this address.');
  }
  return { ...parsed.data, store };
}

function random() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readCookie(request: Request, name: string) {
  const prefix = name + '=';
  return request.headers.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length);
}

function encode(bytes: Uint8Array) {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
}

async function encryption(key: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function saveSession(config: ReturnType<typeof configuration>, sessionKey: string, session: z.infer<typeof sessionSchema>) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(sessionKey) },
    await encryption(config.key), new TextEncoder().encode(JSON.stringify(session)));
  await config.store.put(sessionKey, encode(iv) + '.' + encode(new Uint8Array(encrypted)), {
    expirationTtl: Math.max(60, Math.ceil((session.expires - Date.now()) / 1000)),
  });
}

async function loadSession(config: ReturnType<typeof configuration>, sessionKey: string, provider: ShareProvider) {
  const saved = await config.store.get(sessionKey);
  if (!saved) throw reconnect(provider);
  try {
    const [iv, data] = saved.split('.');
    if (!iv || !data) throw reconnect(provider);
    const decrypted = await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: Uint8Array.from(atob(iv), (c) => c.charCodeAt(0)),
      additionalData: new TextEncoder().encode(sessionKey),
    }, await encryption(config.key), Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
    const session = sessionSchema.parse(JSON.parse(new TextDecoder().decode(decrypted)));
    if (session.expires <= Date.now()) throw reconnect(provider);
    return session;
  } catch {
    throw reconnect(provider);
  }
}

function response(data: unknown, status = 200): Response {
  return Response.json({ data }, { status, headers: { 'cache-control': 'no-store' } });
}

function callbackPage(provider: ShareProvider, success: boolean, cookies: string[]) {
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  for (const cookie of cookies) headers.append('set-cookie', cookie);
  const status = success ? 'connected' : 'failed';
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Share connection</title>
<p>${success ? 'Connected. You can return to the photocard editor.' : 'Connection failed. Return to the editor and try connecting again.'}</p>
<script>try { new BroadcastChannel('photocard-share').postMessage({provider:'${provider}',status:'${status}'}); } catch {} window.close();</script></html>`,
  { status: success ? 200 : 400, headers });
}

async function readUpload(request: Request, provider: ShareProvider) {
  const limit = MAX_PNG + 32_768;
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.startsWith('multipart/form-data;')) throw new ShareError(415, 'INVALID_UPLOAD', 'Choose a PNG photocard.');
  if (Number(request.headers.get('content-length')) > limit) throw new ShareError(413, 'IMAGE_TOO_LARGE', 'The PNG must be 4 MB or smaller.');
  let form: FormData;
  try {
    const body = await readBoundedBytes(request, limit);
    form = await new Response(body.slice().buffer, { headers: { 'content-type': contentType } }).formData();
  } catch (error) {
    if (error instanceof Error && error.message === 'RESPONSE_TOO_LARGE') throw new ShareError(413, 'IMAGE_TOO_LARGE', 'The PNG must be 4 MB or smaller.');
    throw new ShareError(400, 'INVALID_UPLOAD', 'The share upload could not be read.');
  }
  const raw = z.object({
    target: provider === 'facebook' ? z.string().regex(/^\d{1,32}$/) : channelId,
    caption: z.string().transform((value) => value.replace(/\r\n?/g, '\n')).pipe(z.string().max(CAPTION_MAX)),
  }).safeParse({ target: form.get('target'), caption: form.get('caption') ?? '' });
  const image = form.get('image');
  if (!raw.success || !(image instanceof File) || image.type !== 'image/png') throw new ShareError(400, 'INVALID_UPLOAD', 'Choose a target, a PNG photocard, and a caption of up to 1,500 characters.');
  if (image.size > MAX_PNG) throw new ShareError(413, 'IMAGE_TOO_LARGE', 'The PNG must be 4 MB or smaller.');
  const head = new Uint8Array(await image.slice(0, 24).arrayBuffer());
  const view = new DataView(head.buffer);
  if (head.length !== 24 || verifyImageSignature(head, image.type) !== 'image/png' ||
      view.getUint32(12) !== 0x49484452 || view.getUint32(16) !== EXPORT_WIDTH || view.getUint32(20) !== EXPORT_HEIGHT) {
    throw new ShareError(400, 'INVALID_UPLOAD', 'Share a 1080 × 1350 PNG exported by the editor.');
  }
  return { ...raw.data, image };
}

const actions = { auth: 'GET', callback: 'GET', targets: 'GET', share: 'POST', disconnect: 'POST' } as const;

export async function handleShare(request: Request, env: Env, provider: ShareProvider, action: string, fetcher: typeof fetch = fetch): Promise<Response> {
  const stateName = `__Host-share-${provider}-state`;
  const sessionName = `__Host-share-${provider}`;
  const clearState = `${stateName}=; ${cookieAttrs}; Max-Age=0`;
  try {
    if (!shareAvailability(env)[provider] || !Object.hasOwn(actions, action)) {
      throw new ShareError(404, 'UNAVAILABLE', 'This sharing option is disabled.');
    }
    const allowed = actions[action as keyof typeof actions];
    if (request.method !== allowed) return new Response(null, { status: 405, headers: { allow: allowed, 'cache-control': 'no-store' } });
    if (provider === 'youtube' && env.SHARE_YOUTUBE_PILOT !== 'true') throw manualYouTube();
    const config = configuration(env, provider, request);
    const url = new URL(request.url);
    if ((request.method === 'POST' && request.headers.get('origin') !== url.origin) ||
        (action === 'auth' && request.headers.get('sec-fetch-site') === 'cross-site')) {
      throw new ShareError(403, 'ORIGIN_REJECTED', 'Open sharing from the photocard editor.');
    }
    const limited = await enforceRateLimit(env.ARTICLE_RATE_LIMITER, `share:${provider}:${action}:${request.headers.get('cf-connecting-ip') ?? 'unknown'}`, crypto.randomUUID());
    if (limited) return limited;
    if (action === 'auth') {
      const state = random();
      const auth = new URL(provider === 'facebook'
        ? `https://www.facebook.com/${FACEBOOK_VERSION}/dialog/oauth`
        : 'https://accounts.google.com/o/oauth2/v2/auth');
      for (const [key, value] of Object.entries({
        client_id: config.appId, redirect_uri: config.redirect, state, response_type: 'code',
        scope: provider === 'facebook' ? FACEBOOK_SCOPES : YOUTUBE_SCOPE,
      })) auth.searchParams.set(key, value);
      // Ask again for permissions an editor declined earlier; Facebook skips them otherwise.
      if (provider === 'facebook') auth.searchParams.set('auth_type', 'rerequest');
      let verifier = '';
      if (provider === 'youtube') {
        verifier = random();
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
        auth.searchParams.set('code_challenge', encode(digest).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''));
        auth.searchParams.set('code_challenge_method', 'S256');
        auth.searchParams.set('access_type', 'offline');
        auth.searchParams.set('prompt', 'consent');
      }
      return new Response(null, { status: 302, headers: {
        location: auth.href, 'cache-control': 'no-store',
        'set-cookie': `${stateName}=${state}${verifier ? '.' + verifier : ''}; ${cookieAttrs}; Max-Age=600`,
      } });
    }

    const sessionId = opaque.safeParse(readCookie(request, sessionName));
    const sessionKey = sessionId.success ? `${provider}:${sessionId.data}` : null;
    if (action === 'callback') {
      const [state, verifier] = (readCookie(request, stateName) ?? '').split('.');
      const code = z.string().min(1).max(4096).safeParse(url.searchParams.get('code'));
      if (!code.success || !opaque.safeParse(state).success || state !== url.searchParams.get('state') ||
          (provider === 'youtube' && !opaque.safeParse(verifier).success)) {
        return callbackPage(provider, false, [clearState]);
      }
      const exchange = provider === 'facebook'
        ? await exchangeFacebookCode(config, code.data, fetcher)
        : await youtubeToken(config, { code: code.data, grant_type: 'authorization_code', redirect_uri: config.redirect, code_verifier: verifier! }, fetcher);
      const lifetime = Math.min(SESSION_SECONDS, exchange.expires_in ?? SESSION_SECONDS);
      const id = random();
      const now = Date.now();
      await saveSession(config, `${provider}:${id}`, {
        token: exchange.access_token,
        refresh: 'refresh_token' in exchange && typeof exchange.refresh_token === 'string' ? exchange.refresh_token : undefined,
        tokenExpiry: now + lifetime * 1000,
        expires: now + (provider === 'youtube' ? SESSION_SECONDS : lifetime) * 1000,
      });
      if (sessionKey) await config.store.delete(sessionKey);
      return callbackPage(provider, true, [clearState, `${sessionName}=${id}; ${cookieAttrs}; Max-Age=${provider === 'youtube' ? SESSION_SECONDS : lifetime}`]);
    }

    if (action === 'disconnect') {
      if (sessionKey) await config.store.delete(sessionKey);
      return new Response(null, { status: 204, headers: {
        'cache-control': 'no-store', 'set-cookie': `${sessionName}=; ${cookieAttrs}; Max-Age=0`,
      } });
    }
    if (!sessionKey) throw reconnect(provider);
    const session = await loadSession(config, sessionKey, provider);
    if (session.tokenExpiry <= Date.now() + 30_000) {
      if (provider !== 'youtube' || !session.refresh) throw reconnect(provider);
      const refreshed = await youtubeToken(config, { grant_type: 'refresh_token', refresh_token: session.refresh }, fetcher);
      session.token = refreshed.access_token;
      session.tokenExpiry = Date.now() + refreshed.expires_in * 1000;
      session.refresh = refreshed.refresh_token ?? session.refresh;
      await saveSession(config, sessionKey, session);
    }
    const upload = action === 'share' ? await readUpload(request, provider) : null;
    const facebook = provider === 'facebook' ? await facebookPages(session.token, fetcher) : null;
    const pages = facebook?.pages ?? null;
    const channels = provider === 'youtube' ? await youtubeChannels(session.token, fetcher) : null;
    if (!upload) {
      const targets = pages
        ? Array.from(pages.values(), ({ id, name, avatar }) => ({ id, name, avatar }))
        : Array.from(channels!.values());
      if (facebook && !targets.length) {
        return response({ targets, reason: await facebookEmptyReason(session.token, facebook.skipped, fetcher) });
      }
      return response({ targets });
    }
    const page = pages?.get(upload.target);
    if ((pages && !page) || (channels && !channels.has(upload.target))) {
      throw new ShareError(403, 'TARGET_FORBIDDEN', 'You do not have publishing access to that target.');
    }
    const post = page
      ? await publishFacebook(page.id, page.token, upload.image, upload.caption, fetcher)
      : await publishYouTube(upload.target, session.token, upload.image, upload.caption, fetcher);
    console.info(JSON.stringify({ event: 'photocard_shared', provider, targetId: upload.target, postId: post.postId, timestamp: new Date().toISOString() }));
    const created = response(post, 201);
    created.headers.set('location', post.permalink);
    return created;
  } catch (error) {
    if (action === 'callback' && (!(error instanceof ShareError) || error.status !== 404)) {
      console.warn(JSON.stringify({ event: 'share_connect_failed', provider, code: error instanceof ShareError ? error.code : 'INTERNAL' }));
      return callbackPage(provider, false, [clearState]);
    }
    const safe = error instanceof ShareError ? error : new ShareError(503, 'SHARE_UNAVAILABLE', 'Sharing is temporarily unavailable.');
    return Response.json({ error: { code: safe.code, message: safe.message } }, {
      status: safe.status, headers: { 'cache-control': 'no-store', ...(safe.status === 429 || safe.status === 503 ? { 'retry-after': '60' } : {}) },
    });
  }
}
