import { describe, expect, it, vi } from 'vitest';
import { handleShare, type ShareProvider } from '../../src/lib/share/handler';

const origin = 'https://photocard.example.test';
const channel = 'UC1234567890123456789012';
const caption = 'বাংলা caption\nhttps://starnews.com.bd/example';
const longToken = 'private-long-token';
const pageToken = 'private-page-token';

function fixture(provider: ShareProvider) {
  const values = new Map<string, string>();
  const env = {
    SHARE_FACEBOOK: 'true', SHARE_YOUTUBE: 'true', SHARE_YOUTUBE_PILOT: 'true',
    FB_APP_ID: '123', FB_APP_SECRET: 'fake-facebook-app-secret', FB_REDIRECT_URI: origin + '/api/facebook/callback',
    GOOGLE_CLIENT_ID: 'fake.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'fake-google-app-secret',
    GOOGLE_REDIRECT_URI: origin + '/api/youtube/callback',
    SHARE_SESSION_KEY: 'throwaway-key-for-test-fixture-1234',
    ARTICLE_RATE_LIMITER: { limit: () => Promise.resolve({ success: true }) },
    SHARE_SESSIONS: {
      get: async (key: string) => values.get(key) ?? null,
      put: async (key: string, value: string) => { values.set(key, value); },
      delete: async (key: string) => { values.delete(key); },
    },
  };
  const fetcher = vi.fn<typeof fetch>(async () => { throw new Error('Unmocked provider call'); });
  const call = (action: string, init?: RequestInit) =>
    handleShare(new Request(origin + '/api/' + provider + '/' + action, init), env, provider, action.split('?')[0]!, fetcher);
  const pngHead = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 4, 56, 0, 0, 5, 70]);
  function upload(target: string, cookie: string, requestOrigin = origin) {
    const body = new FormData();
    body.set('target', target);
    body.set('caption', caption);
    body.set('image', new File([pngHead], 'photocard.png', { type: 'image/png' }));
    return call('share', { method: 'POST', headers: { origin: requestOrigin, cookie }, body });
  }
  async function connect() {
    const start = await call('auth');
    expect(start.status).toBe(302);
    const url = new URL(start.headers.get('location')!);
    const stateCookie = start.headers.get('set-cookie')!;
    expect(stateCookie).toContain('HttpOnly; Secure; SameSite=Lax');
    const headers = { cookie: stateCookie.split(';')[0]! };
    const state = url.searchParams.get('state')!;
    const malicious = await call('callback?code=bogus&state=wrong', { headers });
    expect(malicious.status).toBe(400);
    expect(fetcher).not.toHaveBeenCalled();
    if (provider === 'facebook') {
      expect(url.origin).toBe('https://www.facebook.com');
      expect(url.searchParams.get('scope')).toBe('pages_show_list,pages_read_engagement,pages_manage_posts');
      expect(url.searchParams.get('auth_type')).toBe('rerequest');
      fetcher.mockResolvedValueOnce(Response.json({ access_token: 'private-short-token' }));
      fetcher.mockResolvedValueOnce(Response.json({ access_token: longToken, expires_in: 5000 }));
    } else {
      expect(url.origin).toBe('https://accounts.google.com');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      fetcher.mockResolvedValueOnce(Response.json({ access_token: longToken, expires_in: 3600, refresh_token: 'private-refresh-token' }));
    }
    const callback = await call('callback?code=valid&state=' + state, { headers });
    expect(callback.status).toBe(200);
    expect(await callback.text()).toContain("status:'connected'");
    expect([...values.values()].join()).not.toContain(longToken);
    const cookies = callback.headers.getSetCookie();
    expect(cookies.some((cookie) => cookie.includes('-state=;'))).toBe(true);
    const connected = cookies.find((cookie) => cookie.startsWith('__Host-share-' + provider + '='))!;
    expect(connected).toContain('HttpOnly; Secure; SameSite=Lax');
    return connected.split(';')[0]!;
  }
  return { call, upload, connect, values, env, fetcher };
}

const pages = () => Response.json({ data: [
  { id: '123', name: 'Star News Test', access_token: pageToken, tasks: ['CREATE_CONTENT'] },
  { id: '456', name: 'No publishing task', access_token: pageToken, tasks: ['ANALYZE'] },
] });
const channels = () => Response.json({ items: [{ id: channel, snippet: { title: 'Star News Test' } }] });

describe('provider sharing routes', () => {
  it('connects Facebook, rechecks Page access, uploads the same PNG and caption, and disconnects', async () => {
    const f = fixture('facebook');
    const cookie = await f.connect();
    const calls = f.fetcher.mock.calls;
    expect(new URL(String(calls[1]?.[0])).searchParams.get('grant_type')).toBe('fb_exchange_token');
    f.fetcher.mockResolvedValueOnce(pages());
    const list = await f.call('targets', { headers: { cookie } });
    expect(await list.json()).toEqual({ data: { targets: [{ id: '123', name: 'Star News Test' }] } });
    expect((await f.upload('123', cookie, 'https://untrusted.test')).status).toBe(403);
    f.fetcher.mockResolvedValueOnce(pages());
    expect((await f.upload('456', cookie)).status).toBe(403);
    f.fetcher.mockResolvedValueOnce(pages());
    f.fetcher.mockResolvedValueOnce(Response.json({ id: '99', post_id: '123_99' }));
    f.fetcher.mockResolvedValueOnce(Response.json({ permalink_url: 'https://www.facebook.com/123/posts/99' }));
    const result = await f.upload('123', cookie);
    const publish = calls.find(([url]) => String(url).endsWith('/123/photos'));
    expect(publish).toBeDefined();
    expect(new Headers(publish?.[1]?.headers).get('authorization')).toBe('Bearer ' + pageToken);
    const multipart = publish?.[1]?.body as FormData;
    expect(multipart.get('caption')).toBe(caption);
    expect((multipart.get('source') as File).size).toBe(24);
    expect(multipart.has('message')).toBe(false);
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({ data: { postId: '123_99', permalink: 'https://www.facebook.com/123/posts/99' } });
    const disconnected = await f.call('disconnect', { method: 'POST', headers: { origin, cookie } });
    expect(disconnected.status).toBe(204);
    expect(f.values.size).toBe(0);
    expect((await f.call('targets', { headers: { cookie } })).status).toBe(401);
    // Workers fetch throws on redirect: 'error'; only 'follow' and 'manual' are supported.
    expect(calls.every(([, init]) => init?.redirect === 'manual')).toBe(true);
  });

  it('explains why the Facebook Page list is empty', async () => {
    const f = fixture('facebook');
    const cookie = await f.connect();
    const granted = (...declined: string[]) => Response.json({ data: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts']
      .map((permission) => ({ permission, status: declined.includes(permission) ? 'declined' : 'granted' })) });
    const reason = async () => ((await (await f.call('targets', { headers: { cookie } })).json()) as { data: { targets: unknown[]; reason: string } }).data;
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [] }));
    f.fetcher.mockResolvedValueOnce(granted('pages_show_list'));
    expect(await reason()).toEqual({ targets: [], reason: expect.stringContaining('allow every permission') });
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [{ id: '456', name: 'Analyst only', access_token: pageToken, tasks: ['ANALYZE'] }] }));
    f.fetcher.mockResolvedValueOnce(granted());
    expect((await reason()).reason).toContain('found 1 Page, but');
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [] }));
    f.fetcher.mockResolvedValueOnce(granted());
    expect((await reason()).reason).toContain('Business integrations');
  });

  it('maps an expired Facebook token and never retries ambiguous publishing', async () => {
    const f = fixture('facebook');
    const cookie = await f.connect();
    f.fetcher.mockResolvedValueOnce(Response.json({ error: { code: 190, message: 'private details' } }, { status: 400 }));
    const expired = await f.call('targets', { headers: { cookie } });
    expect(await expired.json()).toEqual({ error: { code: 'RECONNECT', message: 'Connect or reconnect Facebook to continue.' } });
    f.fetcher.mockResolvedValueOnce(pages());
    f.fetcher.mockRejectedValueOnce(new Error('connection went away'));
    const before = f.fetcher.mock.calls.length;
    const result = await f.upload('123', cookie);
    expect(result.status).toBe(502);
    expect(await result.json()).toMatchObject({ error: { code: 'PUBLISH_UNCONFIRMED' } });
    expect(f.fetcher.mock.calls.length - before).toBe(2);
  });

  it('keeps YouTube manual without pilot access and publishes only to connected channels when enabled', async () => {
    const f = fixture('youtube');
    f.env.SHARE_YOUTUBE_PILOT = 'false';
    const manual = await f.call('targets');
    expect(manual.status).toBe(501);
    expect(await manual.json()).toMatchObject({ error: { code: 'YOUTUBE_MANUAL' } });
    expect(f.fetcher).not.toHaveBeenCalled();
    f.env.SHARE_YOUTUBE_PILOT = 'true';
    const cookie = await f.connect();
    expect((f.fetcher.mock.calls[0]?.[1]?.body as URLSearchParams).get('code_verifier')).toMatch(/^[a-f0-9]{64}$/);
    f.fetcher.mockResolvedValueOnce(channels());
    const list = await f.call('targets', { headers: { cookie } });
    expect(await list.json()).toEqual({ data: { targets: [{ id: channel, name: 'Star News Test' }] } });
    f.fetcher.mockResolvedValueOnce(channels());
    expect((await f.upload('UC0000000000000000000000', cookie)).status).toBe(403);
    f.fetcher.mockResolvedValueOnce(channels());
    f.fetcher.mockResolvedValueOnce(Response.json({ imageUploadToken: 'image-token' }));
    f.fetcher.mockResolvedValueOnce(Response.json({ id: 'Ugkx-post' }));
    const result = await f.upload(channel, cookie);
    const upload = f.fetcher.mock.calls.find(([url]) => String(url).endsWith('/upload/youtube/v3/posts/image?channelId=' + channel));
    expect(new Headers(upload?.[1]?.headers).get('content-type')).toBe('image/png');
    expect((upload?.[1]?.body as File).size).toBe(24);
    const publish = f.fetcher.mock.calls.find(([url]) => String(url).endsWith('/youtube/v3/posts?part=snippet,attachments'));
    expect(JSON.parse(String(publish?.[1]?.body))).toEqual({
      snippet: { channelId: channel, textDisplay: caption },
      attachments: { imageAttachments: [{ uploadToken: 'image-token' }] },
    });
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({ data: { postId: 'Ugkx-post', permalink: 'https://www.youtube.com/post/Ugkx-post' } });
    f.fetcher.mockResolvedValueOnce(channels());
    f.fetcher.mockResolvedValueOnce(Response.json({ error: { errors: [{ reason: 'forbidden' }] } }, { status: 403 }));
    const fallback = await f.upload(channel, cookie);
    expect(await fallback.json()).toMatchObject({ error: { code: 'YOUTUBE_MANUAL' } });
    expect((await f.call('disconnect', { method: 'POST', headers: { origin, cookie } })).status).toBe(204);
    expect(f.values.size).toBe(0);
    expect(f.fetcher.mock.calls.every(([, init]) => init?.redirect === 'manual')).toBe(true);
  });

  it('fails closed when disabled or throttled', async () => {
    const f = fixture('facebook');
    f.env.SHARE_FACEBOOK = 'false';
    expect((await f.call('auth')).status).toBe(404);
    f.env.SHARE_FACEBOOK = 'true';
    f.env.ARTICLE_RATE_LIMITER.limit = async () => ({ success: false });
    expect((await f.call('auth')).status).toBe(429);
    expect(f.fetcher).not.toHaveBeenCalled();
  });
});
