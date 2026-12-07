import type { APIRoute } from 'astro';
import { workerEnv } from '../../../lib/security/imageSecret';
import { handleShare } from '../../../lib/share/handler';

export const prerender = false;

export const ALL: APIRoute = async ({ request, params }) => handleShare(request, await workerEnv(), 'facebook', params.action ?? '');
