import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const ARTICLE = 'https://starnews.com.bd/country/1234/example.html';

test('shares an exported photocard through a mocked OAuth popup and offers the YouTube handoff', async ({ page, context, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1440, height: 900 });
  await page.route(/\/$/, async (route) => {
    const source = await route.fetch();
    const html = (await source.text()).replace(/((?:&quot;|")(?:(?:facebook)|(?:youtube))(?:&quot;|"):\[0,)false/g, '$1true')
      .replace(/((?:&quot;|")facebookAppId(?:&quot;|"):\[0,(?:&quot;|"))\d*/, '$1123');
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
  await expect(panel.getByRole('button', { name: 'Share card', exact: true })).toBeDisabled();
  const external = panel.getByRole('region', { name: 'Send to apps' });
  await expect(external.getByRole('button', { name: 'WhatsApp' })).toBeDisabled();
  const shareBox = (await panel.boundingBox())!;
  const previewBox = (await page.getByRole('region', { name: 'Photocard preview' }).boundingBox())!;
  if (isMobile) expect(shareBox.y).toBeGreaterThan(previewBox.y);
  else expect(shareBox.x).toBeGreaterThan(previewBox.x);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(isMobile ? 320 : 1440);
  await page.getByLabel('Star News article link').fill(ARTICLE);
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Card ready');
  const short = 'https://starnews.com.bd/country/1234';
  const whatsapp = new URL((await external.getByRole('link', { name: /WhatsApp/ }).getAttribute('href'))!);
  expect(whatsapp.searchParams.get('text')).toBe(`Share this photocard\n\n${short}`);
  await expect(external.getByRole('link', { name: /Facebook/ }))
    .toHaveAttribute('href', `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(short)}`);
  const telegram = new URL((await external.getByRole('link', { name: /Telegram/ }).getAttribute('href'))!);
  expect(Object.fromEntries(telegram.searchParams)).toEqual({ url: short, text: 'Share this photocard' });
  const x = new URL((await external.getByRole('link', { name: /^X\b/ }).getAttribute('href'))!);
  expect(x.origin + x.pathname).toBe('https://x.com/intent/post');
  expect(Object.fromEntries(x.searchParams)).toEqual({ text: 'Share this photocard', url: short });
  const messenger = (await external.getByRole('link', { name: /Messenger/ }).getAttribute('href'))!;
  expect(messenger.startsWith(isMobile ? 'fb-messenger://share/?link=' : 'https://www.facebook.com/dialog/send?app_id=123&')).toBe(true);
  const [popup] = await Promise.all([context.waitForEvent('page'), panel.getByRole('link', { name: /Connect Facebook/ }).click()]);
  await expect(popup.getByText('Test account connected.')).toBeVisible();
  await expect(panel.getByText('Connected to Facebook.')).toBeVisible();
  await popup.close();
  await panel.getByLabel('Facebook Page', { exact: true }).selectOption('123');
  await expect(panel.getByLabel('Caption (optional)')).toHaveValue('Share this photocard');
  await panel.getByLabel('Caption (optional)').fill('Editorial caption');
  await panel.getByRole('button', { name: 'Share card', exact: true }).click();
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

test('sends the card file and text through the system share menu', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(navigator, {
      canShare: () => true,
      share: async (data: ShareData) => {
        (window as unknown as { shared: unknown }).shared = {
          text: data.text, files: data.files?.map((file) => ({ name: file.name, type: file.type, size: file.size })),
        };
      },
    });
  });
  await page.route(/\/$/, async (route) => {
    const source = await route.fetch();
    const html = (await source.text()).replace(/((?:&quot;|")youtube(?:&quot;|"):\[0,)false/g, '$1true');
    await route.fulfill({ response: source, body: html });
  });
  await page.route('**/api/article', (route) => route.fulfill({
    json: { data: { canonicalUrl: ARTICLE, title: 'Share this photocard', language: 'en' } },
  }));
  await page.goto('/');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
  await page.getByLabel('Star News article link').fill(ARTICLE);
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Card ready');
  const panel = page.getByRole('complementary', { name: 'Share' });
  await panel.getByRole('button', { name: 'Share card…' }).click();
  await expect(panel.getByText('Card shared.')).toBeVisible();
  const shared = await page.evaluate(() => (window as unknown as { shared: { text: string; files: { name: string; type: string; size: number }[] } }).shared);
  expect(shared.text).toBe('Share this photocard\n\nhttps://starnews.com.bd/country/1234');
  expect(shared.files).toHaveLength(1);
  expect(shared.files[0]).toMatchObject({ name: 'star-news-1234.png', type: 'image/png' });
  expect(shared.files[0]!.size).toBeGreaterThan(1000);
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
