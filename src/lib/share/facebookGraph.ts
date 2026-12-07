import { z } from 'zod';
import { readBoundedBytes } from '../security/boundedFetch';

/*
 * Meta v27 requires a Page token, CREATE_CONTENT, and pages_show_list,
 * pages_read_engagement and pages_manage_posts. Upload the PNG as multipart
 * source with optional caption. Never retry a publish with an unknown outcome.
 * YouTube Community publishing is restricted to approved launch partners. See the research note.
 */
export const FACEBOOK_VERSION = 'v27.0';
export const FACEBOOK_SCOPES = 'pages_show_list,pages_read_engagement,pages_manage_posts';
const GRAPH = `https://graph.facebook.com/${FACEBOOK_VERSION}/`;
const id = z.string().regex(/^\d{1,32}$/);
const token = z.string().min(1).max(4096);
const tokenResponse = z.object({ access_token: token, expires_in: z.number().int().positive().optional() });
const pageResponse = z.object({
  data: z.array(z.object({
    id,
    name: z.string().min(1).max(300),
    access_token: token.optional(),
    tasks: z.array(z.string()).optional(),
    picture: z.object({ data: z.object({ url: z.string().max(2048) }) }).optional(),
  })),
  paging: z.object({ next: z.string().optional(), cursors: z.object({ after: z.string().max(4096).optional() }).optional() }).optional(),
});
const publishResponse = z.object({ id, post_id: z.string().regex(/^\d{1,32}(?:_\d{1,32})?$/).optional() });
const permalinkResponse = z.object({ permalink_url: z.url() });
const graphError = z.object({ error: z.object({ code: z.number(), is_transient: z.boolean().optional() }) });

export class ShareError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

function providerDown() {
  return new ShareError(503, 'PROVIDER_UNAVAILABLE', 'Facebook is temporarily unavailable. Try again shortly.');
}

export function reconnect(provider: 'facebook' | 'youtube' = 'facebook') {
  return new ShareError(401, 'RECONNECT', `Connect or reconnect ${provider === 'facebook' ? 'Facebook' : 'YouTube'} to continue.`);
}

let failures = 0;
let retryAfter = 0;

async function graph<T>(path: string, schema: z.ZodType<T>, options: {
  params?: Record<string, string>;
  accessToken?: string;
  upload?: FormData;
  retryRead?: boolean;
}, fetcher: typeof fetch): Promise<T> {
  if (retryAfter > Date.now()) throw providerDown();
  const url = new URL(path, GRAPH);
  for (const [key, value] of Object.entries(options.params ?? {})) url.searchParams.set(key, value);
  const attempts = options.retryRead ? 2 : 1;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const response = await fetcher(url, {
        method: options.upload ? 'POST' : 'GET',
        headers: options.accessToken ? { authorization: `Bearer ${options.accessToken}` } : {},
        body: options.upload ?? null,
        redirect: 'manual', // Workers fetch rejects 'error'; a 3xx fails below as not ok.
        signal: AbortSignal.timeout(8000),
      });
      const bytes = await readBoundedBytes(response, 512 * 1024);
      const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
      const error = graphError.safeParse(payload);
      if (error.success) {
        const { code, is_transient } = error.data.error;
        if (code === 190) throw reconnect();
        if (response.status === 429 || [4, 17, 32, 613, 80001].includes(code)) {
          retryAfter = Date.now() + 60_000;
          throw new ShareError(429, 'PROVIDER_RATE_LIMITED', 'Facebook is limiting requests. Try again in a minute.');
        }
        if (code === 10 || code === 200) {
          throw new ShareError(403, 'PROVIDER_PERMISSION', 'Facebook denied this action. Check Page publishing permissions and reconnect.');
        }
        if (is_transient || response.status >= 500) throw providerDown();
        throw new ShareError(502, 'FACEBOOK_REJECTED', 'Facebook declined the request. Check your connection and Page access.');
      }
      if (response.status === 429) {
        retryAfter = Date.now() + 60_000;
        throw new ShareError(429, 'PROVIDER_RATE_LIMITED', 'Facebook is limiting requests. Try again in a minute.');
      }
      if (!response.ok) throw providerDown();
      const parsed = schema.safeParse(payload);
      if (!parsed.success) throw providerDown();
      failures = 0;
      return parsed.data;
    } catch (error) {
      if (error instanceof ShareError && error.code !== 'PROVIDER_UNAVAILABLE') throw error;
      if (++failures >= 4) retryAfter = Date.now() + 30_000;
      if (attempt + 1 < attempts && retryAfter <= Date.now()) continue;
      if (options.upload) {
        throw new ShareError(502, 'PUBLISH_UNCONFIRMED', 'Facebook did not confirm the post. Check the Page before trying again.');
      }
      throw providerDown();
    }
  }
  throw providerDown();
}

export async function exchangeFacebookCode(config: { appId: string; secret: string; redirect: string }, code: string, fetcher: typeof fetch) {
  const app = { client_id: config.appId, client_secret: config.secret };
  const short = await graph('oauth/access_token', tokenResponse, {
    params: { ...app, redirect_uri: config.redirect, code },
  }, fetcher);
  return graph('oauth/access_token', tokenResponse, {
    params: { ...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token },
  }, fetcher);
}

const permissionResponse = z.object({ data: z.array(z.object({ permission: z.string(), status: z.string() })) });

/** Explains an empty Page list, so an editor knows what to fix. */
export async function facebookEmptyReason(accessToken: string, skipped: number, fetcher: typeof fetch) {
  const { data } = await graph('me/permissions', permissionResponse, { accessToken, retryRead: true }, fetcher);
  const granted = new Set(data.filter((item) => item.status === 'granted').map((item) => item.permission));
  const missing = FACEBOOK_SCOPES.split(',').filter((scope) => !granted.has(scope));
  console.info(JSON.stringify({ event: 'share_targets_empty', provider: 'facebook', missing, skipped }));
  if (missing.length) return 'Facebook did not grant Page access to this app. Click Disconnect, connect again, and allow every permission.';
  if (skipped) return `Facebook found ${skipped} Page${skipped === 1 ? '' : 's'}, but this account cannot create posts there. Ask a Page admin for Content access.`;
  return 'Facebook shared no Pages with this app. In Facebook Settings → Business integrations, remove Star News API, then connect again and choose your Pages.';
}

export async function facebookPages(accessToken: string, fetcher: typeof fetch) {
  const pages = new Map<string, { id: string; name: string; avatar?: string; token: string }>();
  let skipped = 0;
  let after: string | undefined;
  for (let i = 0; i < 10; i++) {
    const result = await graph('me/accounts', pageResponse, {
      params: { fields: 'id,name,access_token,tasks,picture{url}', limit: '50', ...(after ? { after } : {}) },
      accessToken, retryRead: true,
    }, fetcher);
    for (const page of result.data) {
      if (!page.access_token || !page.tasks?.includes('CREATE_CONTENT')) { skipped++; continue; }
      const picture = page.picture?.data.url;
      const avatar = picture && /^https:\/\/[a-z0-9.-]+\.fbcdn\.net\//i.test(picture) ? picture : undefined;
      pages.set(page.id, { id: page.id, name: page.name, ...(avatar ? { avatar } : {}), token: page.access_token });
    }
    if (!result.paging?.next) return { pages, skipped };
    const cursor = result.paging.cursors?.after;
    if (!cursor || cursor === after) break;
    after = cursor;
  }
  throw new ShareError(502, 'PAGE_LIST_INCOMPLETE', 'Facebook did not return a complete Page list.');
}

export async function publishFacebook(pageId: string, pageToken: string, image: File, caption: string, fetcher: typeof fetch) {
  const upload = new FormData();
  upload.set('source', image, 'photocard.png');
  if (caption) upload.set('caption', caption);
  const photo = await graph(`${pageId}/photos`, publishResponse, { accessToken: pageToken, upload }, fetcher);
  const postId = photo.post_id ?? photo.id;
  let permalink = `https://www.facebook.com/photo/?fbid=${photo.id}`;
  if (photo.post_id) {
    try {
      const post = await graph(photo.post_id, permalinkResponse, {
        accessToken: pageToken, params: { fields: 'permalink_url' },
      }, fetcher);
      const url = new URL(post.permalink_url);
      if (url.protocol === 'https:' && ['www.facebook.com', 'facebook.com'].includes(url.hostname) &&
          !url.username && !url.password && !url.port) permalink = url.href;
    } catch {
      // The photo was published. The photo permalink still works if post read-back fails.
    }
  }
  return { postId, permalink };
}
