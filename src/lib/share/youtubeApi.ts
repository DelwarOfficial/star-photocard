import { z } from 'zod';
import { readBoundedBytes } from '../security/boundedFetch';
import { ShareError } from './facebookGraph';

export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
const tokenResponse = z.object({
  access_token: z.string().min(1).max(4096),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).max(4096).optional(),
});
export const channelId = z.string().regex(/^UC[A-Za-z0-9_-]{22}$/);
const channelList = z.object({
  items: z.array(z.object({ id: channelId, snippet: z.object({ title: z.string().min(1).max(300) }) })),
  nextPageToken: z.string().max(4096).optional(),
});
const uploadResponse = z.object({ imageUploadToken: z.string().min(1).max(8192) });
const postResponse = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/) });
const providerError = z.object({
  error: z.union([z.string(), z.object({ errors: z.array(z.object({ reason: z.string() })).optional() })]),
});

let failures = 0;
let retryAfter = 0;

async function youtube<T>(url: string, schema: z.ZodType<T>, init: RequestInit, fetcher: typeof fetch, mode: 'read' | 'write' | 'publish'): Promise<T> {
  const unavailable = () => new ShareError(503, 'PROVIDER_UNAVAILABLE', 'YouTube is temporarily unavailable. Try again shortly.');
  if (retryAfter > Date.now()) throw unavailable();
  for (let attempt = 0; attempt < (mode === 'read' ? 2 : 1); attempt++) {
    try {
      const response = await fetcher(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(8000) });
      const bytes = await readBoundedBytes(response, 512 * 1024);
      const payload: unknown = JSON.parse(new TextDecoder().decode(bytes));
      if (!response.ok) {
        const err = providerError.safeParse(payload);
        const error = err.success ? err.data.error : undefined;
        const reason = typeof error === 'string' ? error : error?.errors?.[0]?.reason;
        if (response.status === 401 || reason === 'invalid_grant') throw new ShareError(401, 'RECONNECT', 'Reconnect YouTube to continue.');
        if (response.status === 429 || ['rateLimitExceeded', 'quotaExceeded', 'userRateLimitExceeded'].includes(reason ?? '')) {
          retryAfter = Date.now() + 60_000;
          throw new ShareError(429, 'PROVIDER_RATE_LIMITED', 'YouTube is limiting requests. Try again later.');
        }
        if (response.status === 403 || reason === 'failedPrecondition') throw manualYouTube();
        if (response.status >= 500) throw unavailable();
        throw new ShareError(502, 'YOUTUBE_REJECTED', 'YouTube rejected the request. Check the channel and try again.');
      }
      const parsed = schema.safeParse(payload);
      if (!parsed.success) throw unavailable();
      failures = 0;
      return parsed.data;
    } catch (error) {
      if (error instanceof ShareError && error.code !== 'PROVIDER_UNAVAILABLE') throw error;
      if (++failures >= 4) retryAfter = Date.now() + 30_000;
      if (mode === 'read' && attempt === 0 && retryAfter <= Date.now()) continue;
      if (mode === 'publish') {
        throw new ShareError(502, 'PUBLISH_UNCONFIRMED', 'YouTube did not confirm the post. Check your channel before trying again.');
      }
      throw unavailable();
    }
  }
  throw unavailable();
}

export function manualYouTube() {
  return new ShareError(501, 'YOUTUBE_MANUAL', 'Community publishing requires YouTube partner access. Download the card and post it manually.');
}

export function youtubeToken(config: { appId: string; secret: string }, params: Record<string, string>, fetcher: typeof fetch) {
  return youtube('https://oauth2.googleapis.com/token', tokenResponse, {
    method: 'POST',
    body: new URLSearchParams({ ...params, client_id: config.appId, client_secret: config.secret }),
  }, fetcher, 'write');
}

export async function youtubeChannels(accessToken: string, fetcher: typeof fetch) {
  const channels = new Map<string, { id: string; name: string }>();
  let cursor: string | undefined;
  for (let i = 0; i < 10; i++) {
    const params = new URLSearchParams({ part: 'snippet', mine: 'true', maxResults: '50', ...(cursor ? { pageToken: cursor } : {}) });
    const result = await youtube(`https://youtube.googleapis.com/youtube/v3/channels?${params}`, channelList, {
      headers: { authorization: `Bearer ${accessToken}` },
    }, fetcher, 'read');
    for (const channel of result.items) channels.set(channel.id, { id: channel.id, name: channel.snippet.title });
    if (!result.nextPageToken) return channels;
    if (cursor === result.nextPageToken) break;
    cursor = result.nextPageToken;
  }
  throw new ShareError(502, 'CHANNEL_LIST_INCOMPLETE', 'YouTube did not return a complete channel list.');
}

export async function publishYouTube(channel: string, accessToken: string, image: File, caption: string, fetcher: typeof fetch) {
  const headers = { authorization: `Bearer ${accessToken}`, 'content-type': 'image/png' };
  const upload = await youtube(`https://youtube.googleapis.com/upload/youtube/v3/posts/image?channelId=${channel}`, uploadResponse, {
    method: 'POST', headers, body: image,
  }, fetcher, 'write');
  const post = await youtube('https://youtube.googleapis.com/youtube/v3/posts?part=snippet,attachments', postResponse, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      snippet: { channelId: channel, ...(caption ? { textDisplay: caption } : {}) },
      attachments: { imageAttachments: [{ uploadToken: upload.imageUploadToken }] },
    }),
  }, fetcher, 'publish');
  return { postId: post.id, permalink: `https://www.youtube.com/post/${post.id}` };
}
