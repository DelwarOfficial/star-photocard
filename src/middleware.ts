import { defineMiddleware } from 'astro:middleware';
import { workerEnv } from './lib/security/imageSecret';
import { passwordGate } from './lib/security/sitePassword';

export const onRequest = defineMiddleware(async (context, next) => {
  const env = await workerEnv();
  const password = typeof env.SITE_PASSWORD === 'string' ? env.SITE_PASSWORD : '';
  const response = (await passwordGate(context.request, password)) ?? await next();
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow, noimageindex');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  // NOTE: Astro islands boot from small inline scripts, so script-src must
  // allow 'unsafe-inline'. Nonce-based CSP is a future hardening step.
  headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "img-src 'self' data: blob: https://*.fbcdn.net",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "connect-src 'self'",
      'object-src \'none\'',
      "base-uri 'self'",
      "frame-ancestors 'self'",
    ].join('; '),
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
