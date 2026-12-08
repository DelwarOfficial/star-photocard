import { expect, test } from '@playwright/test';

test('pages, API responses and static assets prohibit search indexing', async ({ request }) => {
  for (const path of ['/', '/data-deletion/', '/api/image', '/photos/favicon.png']) {
    const response = await request.get(path);
    expect(response.headers()['x-robots-tag'], path).toBe('noindex, nofollow, noimageindex');
    if (path !== '/api/image') expect(response.status(), path).toBe(200);
    if (path === '/' || path === '/data-deletion/') {
      expect(await response.text()).toContain('<meta name="robots" content="noindex, nofollow, noimageindex"');
    }
  }
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  const rules = await robots.text();
  expect(rules).toContain('Allow: /');
  expect(rules).not.toMatch(/^Disallow:\s*\/\s*$/m);
});
