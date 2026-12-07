import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const ARTICLE = 'https://starnews.com.bd/country/1234/example.html';

test('shares an exported photocard through a mocked OAuth popup and offers the YouTube handoff', async ({ page, context, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1440, height: 900 });
  await page.route(/\/$/, async (route) => {
    const source = await route.fetch();
    const html = (await source.text()).replace(/((?:&quot;|")(?:(?:facebook)|(?:youtube))(?:&quot;|"):\[0,)false/g, '$1true');
    await route.fulfill({ response: source, body: html });
  });
  await page.route('**/api/article', (route) => route.fulfill({
    json: { data: { canonicalUrl: ARTICLE, title: 'Share this photocard', language: 'en' } },
  }));
  let connected = false;
  let uploaded: { png: Buffer; caption: FormDataEntryValue | null; target: FormDataEntryValue | null } | undefined;
  await context.route('**/api/facebook/*', async (route) => {
    const url = new URL(route.request().url());
    switch (url.pathname.split('/').at(-1)) {
      case 'auth':
        await route.fulfill({
          contentType: 'text/html',
          body: '<script>location.replace("/api/facebook/callback?state=mocked&code=mocked")</script>',
        });
        break;
      case 'callback':
        connected = url.searchParams.get('state') === 'mocked';
        await route.fulfill({
          contentType: 'text/html',
          body: '<p>Test account connected.</p><script>new BroadcastChannel("photocard-share").postMessage({provider:"facebook",status:"connected"});</script>',
        });
        break;
      case 'targets':
        await route.fulfill(connected
          ? { json: { data: { targets: [{ id: '123', name: 'Star News Test' }] } } }
          : { status: 401, json: { error: { code: 'RECONNECT', message: 'Connect Facebook.' } } });
        break;
      case 'share': {
        const request = route.request();
        const type = await request.headerValue('content-type');
        const form = await new Response(new Uint8Array(request.postDataBuffer() ?? []), {
          headers: { 'content-type': type ?? '' },
        }).formData();
        const image = form.get('image');
        if (image instanceof File && image.name === 'photocard.png') {
          uploaded = { png: Buffer.from(await image.arrayBuffer()), caption: form.get('caption'), target: form.get('target') };
        }
        await route.fulfill({ status: 201, json: { data: { postId: '123_45', permalink: 'https://www.facebook.com/123/posts/45' } } });
        break;
      }
      case 'disconnect':
        connected = false;
        await route.fulfill({ status: 204 });
        break;
      default:
        await route.abort();
    }
  });

  await page.goto('/');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  const panel = page.getByRole('complementary', { name: 'Share' });
  await expect(panel.getByRole('button', { name: 'Share card' })).toBeDisabled();
  const shareBox = (await panel.boundingBox())!;
  const previewBox = (await page.getByRole('region', { name: 'Photocard preview' }).boundingBox())!;
  if (isMobile) expect(shareBox.y).toBeGreaterThan(previewBox.y);
  else expect(shareBox.x).toBeGreaterThan(previewBox.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(isMobile ? 320 : 1440);
  await page.getByLabel('Star News article link').fill(ARTICLE);
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Card ready');
  const [popup] = await Promise.all([context.waitForEvent('page'), panel.getByRole('link', { name: /Connect Facebook/ }).click()]);
  await expect(popup.getByText('Test account connected.')).toBeVisible();
  await expect(panel.getByText('Connected to Facebook.')).toBeVisible();
  await popup.close();
  await panel.getByLabel('Facebook Page', { exact: true }).selectOption('123');
  await expect(panel.getByLabel('Caption (optional)')).toHaveValue('Share this photocard\n\n' + ARTICLE);
  await panel.getByLabel('Caption (optional)').fill('Editorial caption');
  await panel.getByRole('button', { name: 'Share card' }).click();
  await expect(panel.getByRole('link', { name: /View post/ })).toHaveAttribute('href', 'https://www.facebook.com/123/posts/45');
  expect(uploaded).toMatchObject({ caption: 'Editorial caption', target: '123' });
  await panel.getByRole('button', { name: 'Disconnect' }).click();
  await expect(panel.getByRole('link', { name: /Connect Facebook/ })).toBeVisible();

  await panel.getByRole('tab', { name: 'YouTube Community' }).click();
  await expect(panel.getByLabel('Caption (optional)')).toHaveValue('Editorial caption');
  await expect(panel.getByRole('link', { name: /Open YouTube/ })).toHaveAttribute('href', 'https://www.youtube.com/');
  const [download] = await Promise.all([page.waitForEvent('download'), panel.getByRole('button', { name: 'Download card' }).click()]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  expect(await readFile((await download.path())!)).toEqual(uploaded!.png);
});

test('share tabs stay clickable above the sticky preview at laptop widths', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Sticky preview applies from 901px');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.route(/\/$/, async (route) => {
    const source = await route.fetch();
    const html = (await source.text()).replace(/((?:&quot;|")(?:(?:facebookPreview)|(?:youtube))(?:&quot;|"):\[0,)false/g, '$1true');
    await route.fulfill({ response: source, body: html });
  });
  await page.goto('/');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  const panel = page.getByRole('complementary', { name: 'Share' });
  // A plain click fails when another element covers the tab.
  await panel.getByRole('tab', { name: 'YouTube Community' }).click();
  await expect(panel.getByRole('tab', { name: 'YouTube Community' })).toHaveAttribute('aria-selected', 'true');
  await expect(panel.getByRole('link', { name: /Open YouTube/ })).toBeVisible();
});
