import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import QRCode from 'qrcode';
import { todayBanglaDate } from '../../src/lib/text/dates';
import { resolveTemplate, templates } from '../../src/config/templates';

const ARTICLE_URL = 'https://www.starnews.com.bd/bangla-news';
// Exports share the native 1080 × 1350 layout dimensions.
const CARD_W = 1080;
const CARD_H = 1350;
const DIMENSIONS = `${CARD_W} × ${CARD_H} PNG`;
const UPLOAD_PHOTO = fileURLToPath(new URL('../../public/photos/Star-news-file-image.webp', import.meta.url));

async function mockArticle(
  page: Page,
  extra: { imageUrl?: string; category?: string | null; canonicalUrl?: string },
): Promise<void> {
  await page.route('**/api/article', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        data: {
          canonicalUrl: ARTICLE_URL,
          title: 'পরীক্ষামূলক *শিরোনাম* এখানে',
          publishedAt: '2026-09-04T10:30:00+06:00',
          formattedDate: '৪ সেপ্টেম্বর ২০২৬',
          dateSource: 'json-ld',
          language: 'bn',
          ...extra,
        },
      }),
    }),
  );
}

/** Astro drops the `ssr` attribute once the island hydrates; typing earlier is lost. */
async function open(page: Page): Promise<void> {
  await page.goto('/');
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

async function generate(page: Page): Promise<void> {
  await open(page);
  await page.getByLabel('Star News article link').fill(ARTICLE_URL);
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Card ready');
}

/**
 * The card's QR must encode `target`: sample every module of the rendered QR
 * image and compare with the expected matrix (equivalent to scanning it).
 */
async function expectQrEncodes(page: Page, target: string): Promise<void> {
  const { modules } = QRCode.create(target, { errorCorrectionLevel: 'M' });
  const expected = Array.from(modules.data, (bit) => (bit ? '1' : '0')).join('');
  const img = page.locator('.qr img');
  await expect(img).toHaveCount(1);
  await expect
    .poll(() =>
      img.evaluate(async (el: HTMLImageElement, size: number) => {
        await el.decode();
        const canvas = document.createElement('canvas');
        canvas.width = el.naturalWidth;
        canvas.height = el.naturalHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(el, 0, 0);
        const cell = el.naturalWidth / size; // margin 0: modules fill the image
        let bits = '';
        for (let r = 0; r < size; r += 1) {
          for (let c = 0; c < size; c += 1) {
            const [red] = ctx.getImageData(Math.floor((c + 0.5) * cell), Math.floor((r + 0.5) * cell), 1, 1).data;
            bits += red! < 128 ? '1' : '0';
          }
        }
        return bits;
      }, modules.size),
    )
    .toBe(expected);
}

/** Download the PNG and return the RGB at each card point (given in 1080 × 1350 layout space). */
async function exportPixels(page: Page, points: Array<{ x: number; y: number }>): Promise<number[][]> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  const b64 = (await readFile((await download.path())!)).toString('base64');
  return page.evaluate(
    async ({ src, points }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      // Layout points map directly to native PNG pixels.
      return points.map(({ x, y }) =>
        Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3)),
      );
    },
    { src: `data:image/png;base64,${b64}`, points },
  );
}

/** A solid-colour PNG generated in the page, for upload tests. */
async function solidPng(page: Page, color: string, width = 1600, height = 1000): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const b64 = await page.evaluate(({ fill, width, height }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, { fill: color, width, height });
  return { name: 'solid.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

/** The template picker button (its name includes the current template). */
const pickerButton = (page: Page) => page.getByRole('button', { name: /^Template/ });

const categorySelect = (page: Page) => page.getByLabel('Category (yellow label)', { exact: true });

/** Choose Custom in the category dropdown and type a value. */
async function customCategory(page: Page, value: string): Promise<void> {
  await categorySelect(page).selectOption('__custom__');
  await page.getByLabel('Your category', { exact: true }).fill(value);
}

async function pickTemplate(page: Page, name: RegExp): Promise<void> {
  await pickerButton(page).click();
  await page.getByRole('option', { name }).click();
}

async function downloadPng(page: Page): Promise<{ width: number; height: number; name: string }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  const png = await readFile((await download.path())!);
  // PNG signature, then IHDR width/height as big-endian uint32 at bytes 16-23.
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  const ihdr = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: ihdr.getUint32(16), height: ihdr.getUint32(20), name: download.suggestedFilename() };
}

test.describe('photocard generator', () => {
  test('article cards show a QR before any article: root domain, then the article short link', async ({ page }) => {
    await mockArticle(page, {});
    await open(page);
    await pickTemplate(page, /Photo on top \(no category\)/);
    const toggle = page.getByLabel(/^Show QR code/);
    await toggle.uncheck();
    await expect(page.locator('.qr')).toHaveCount(0);
    await toggle.check();
    await expectQrEncodes(page, 'https://starnews.com.bd');
    await page.getByLabel('Star News article link').fill(ARTICLE_URL);
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Card ready');
    await expectQrEncodes(page, ARTICLE_URL);
  });

  test('empty state disables export, auto-dates the card and validates URLs', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { name: 'Photocard Generator' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Copy PNG' })).toBeDisabled();
    // With a configured secret (CI writes one to .dev.vars) the signing warning must not appear.
    await expect(page.locator('.config-warning')).toHaveCount(0);
    // Auto-date: today in Bengali, already on the card and in the editable field.
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue(todayBanglaDate());
    await expect(page.locator('.card-date')).toHaveText(todayBanglaDate());
    await page.getByLabel('Star News article link').fill('https://evil.test/article');
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Only Star News links');
  });

  test('article mode: fetched values populate the card and stay editable', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
    // The card date stays today's date — the article's own date is not used.
    await expect(page.locator('.card-date')).toHaveText(todayBanglaDate());
    await expectQrEncodes(page, ARTICLE_URL);
    await page.getByLabel('Headline', { exact: true }).fill('সম্পাদিত শিরোনাম');
    await expect(page.locator('.card-title')).toHaveText('সম্পাদিত শিরোনাম');
    await categorySelect(page).selectOption('রাজনীতি');
    await expect(page.locator('.card-pill')).toHaveText('রাজনীতি');
  });

  test('article mode: category pre-fills the pill and the QR encodes the short article link', async ({ page }) => {
    const canonical = 'https://starnews.com.bd/division/25787/canonical-story.html?utm=x#top';
    await mockArticle(page, { category: 'রংপুর', canonicalUrl: canonical });
    await generate(page);
    await expect(page.locator('.card-pill')).toHaveText('রংপুর');
    // Not a preset: shown as the article's own value, and still editable through Custom.
    await expect(categorySelect(page).locator('option:checked')).toHaveText('রংপুর (from article)');
    await customCategory(page, 'রংপুর বিভাগ');
    await expect(page.locator('.card-pill')).toHaveText('রংপুর বিভাগ');
    // Section + ID only: slug, query and hash stripped.
    await expectQrEncodes(page, 'https://starnews.com.bd/division/25787');
  });

  test('post-render editing: text fields, zoom buttons, custom upload and QR toggle', async ({ page }) => {
    await mockArticle(page, { category: 'রংপুর' });
    await generate(page);

    // Text fields stay editable after generate and update the card live.
    await page.getByLabel('Headline', { exact: true }).fill('নতুন *শিরোনাম*');
    await expect(page.locator('.card-title')).toHaveText('নতুন শিরোনাম');
    await page.getByLabel('Date', { exact: true }).fill('১২ অক্টোবর ২০২৬');
    await expect(page.locator('.card-date')).toHaveText('১২ অক্টোবর ২০২৬');
    await categorySelect(page).selectOption('খেলা');
    await expect(page.locator('.card-pill')).toHaveText('খেলা');

    // Zoom +/- composes with panning, and zooming back out re-clamps the pan.
    const zoomIn = page.getByRole('button', { name: 'Zoom photo in' });
    const zoomOut = page.getByRole('button', { name: 'Zoom photo out' });
    await expect(zoomOut).toBeDisabled();
    for (let i = 0; i < 5; i += 1) await zoomIn.click();
    await expect(page.getByLabel(/^Photo zoom/)).toHaveValue('1.5');
    const photoPos = page.getByText(/^Photo position:/);
    for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Move photo up', exact: true }).click({ modifiers: [] });
    await page.locator('.drag-layer').first().focus();
    await page.keyboard.press('Shift+ArrowUp');
    await expect(photoPos).not.toHaveText('Photo position: 0, 0 px');
    for (let i = 0; i < 5; i += 1) await zoomOut.click();
    await expect(page.getByLabel(/^Photo zoom/)).toHaveValue('1');
    await expect(photoPos).toHaveText('Photo position: 0, 0 px');

    // Custom upload overrides the article photo in preview and export.
    await page.getByLabel(/^Use your own photo/).setInputFiles(await solidPng(page, '#00c853'));
    await expect(page.locator('.photo')).toHaveAttribute('src', /^blob:/);
    const photoCentre = { x: 540, y: 300 };
    const qrCentre = { x: 765, y: 1265 }; // inside the common-card QR box
    const [photoOn, qrOn] = await exportPixels(page, [photoCentre, qrCentre]);
    expect(photoOn![1]).toBeGreaterThan(150); // green upload, not the article photo
    expect(photoOn![0]).toBeLessThan(60);
    expect(Math.min(...qrOn!)).toBeLessThan(80); // QR modules or white box are there…

    // QR off: gone from the preview and from the exported PNG.
    await page.getByLabel(/^Show QR code/).uncheck();
    await expect(page.locator('.qr')).toHaveCount(0);
    const [, qrOff] = await exportPixels(page, [photoCentre, qrCentre]);
    expect(Math.max(...qrOff!)).toBeLessThan(80); // dark footer, no white QR box
    // …and back on.
    await page.getByLabel(/^Show QR code/).check();
    await expect(page.locator('.qr')).toHaveCount(1);
  });

  test('photo credit presets, custom text and reset (preview + export)', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    const select = page.getByLabel('Photo tag', { exact: true });
    const tag = page.locator('.card-credit');
    await expect(tag).toBeHidden();
    for (const preset of ['সংগৃহীত', 'এআই ছবি', 'ফাইল ছবি', 'প্রতীকী ছবি', 'সৌজন্য ছবি', 'ছবি: স্টার নিউজ', 'স্টার নিউজ গ্রাফিক্স']) {
      await select.selectOption(preset);
      await expect(tag).toBeVisible();
      await expect(tag).toHaveText(preset);
    }
    await select.selectOption('');
    await expect(tag).toBeHidden();
    await expect(tag).toHaveAttribute('aria-hidden', 'true');

    // Custom: field appears, live updates on each keystroke (spaces survive), 40-character cap.
    await select.selectOption('__custom__');
    const custom = page.getByLabel('Your tag', { exact: true });
    await expect(custom).toBeVisible();
    await expect(tag).toBeHidden(); // empty custom = no tag
    await custom.pressSequentially('ছবি সংগৃহীত');
    await expect(tag).toHaveText('ছবি সংগৃহীত');
    await expect(tag).not.toHaveAttribute('aria-hidden', 'true');
    await custom.fill('ক'.repeat(45));
    await expect(custom).toHaveValue('ক'.repeat(40));
    await custom.fill('   ');
    await expect(tag).toBeHidden();
    await custom.fill('ছবি: সংগৃহীত');

    // Exported PNG carries the dark credit box at the registry position (common-card: bottom-left of photo).
    await page.getByLabel(/^Use your own photo/).setInputFiles(await solidPng(page, '#00c853'));
    const inTag = { x: 30, y: 592 };
    const [withTag] = await exportPixels(page, [inTag]);
    expect(withTag![1]).toBeLessThan(100); // dark tag over the green photo

    // Reset clears the selection, the custom field and the tag.
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(select).toHaveValue('');
    await expect(page.getByLabel('Your tag', { exact: true })).toHaveCount(0);
    await expect(tag).toBeHidden();
  });

  test('article without an image falls back to the demo photo in preview and export', async ({ page }) => {
    await mockArticle(page, {}); // no imageUrl
    await generate(page);
    await expect(page.getByRole('status')).toContainText('using the demo photo');
    await expect(page.locator('.photo')).toHaveAttribute('src', '/photos/Star-news-file-image.webp');
    // The demo photo's own centre pixel; cover geometry keeps the image centre at the window centre.
    const demoCentre = await page.evaluate(async () => {
      const img = new Image();
      img.src = '/photos/Star-news-file-image.webp';
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return Array.from(ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data.slice(0, 3));
    });
    // common-card photo window: 0..1080 × 0..651 → centre (540, 325).
    const [exported] = await exportPixels(page, [{ x: 540, y: 325 }]);
    for (let i = 0; i < 3; i += 1) expect(Math.abs(exported![i]! - demoCentre[i]!)).toBeLessThan(40);
  });

  test('the editor chrome is English; Bengali only in card content', async ({ page }) => {
    await mockArticle(page, { category: 'খেলা' });
    await generate(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.card')).toHaveAttribute('lang', 'bn');
    const bengaliChrome = await page.locator('.controls').evaluate((root) => {
      const hits: string[] = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const parent = n.parentElement!;
        // Card-content values: preset options, the category suggestions and Bengali field contents.
        if (parent.closest('option, datalist, [lang="bn"]')) continue;
        if (/[ঀ-৿]/.test(n.textContent ?? '')) hits.push((n.textContent ?? '').trim());
      }
      for (const el of root.querySelectorAll('[aria-label], [title], [placeholder]')) {
        for (const attr of ['aria-label', 'title']) {
          const v = el.getAttribute(attr);
          if (v && /[ঀ-৿]/.test(v)) hits.push(`${attr}=${v}`);
        }
      }
      return hits;
    });
    expect(bengaliChrome).toEqual([]);
  });

  test('template dropdown: grouped options, keyboard selection, cross-fade', async ({ page }) => {
    await open(page);
    const button = pickerButton(page);
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toContainText('Photo on top');
    await button.click();
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    const article = list.getByRole('group', { name: /Article cards/ });
    const custom = list.getByRole('group', { name: /Custom cards/ });
    await expect(article.getByRole('option')).toHaveText([
      /Photo on top(?! \(no category\))/,
      /Photo on top \(no category\)/,
      /Photo at bottom/,
      /Full photo, headline on top/,
      /Full photo, headline at bottom/,
    ]);
    await expect(custom.getByRole('option')).toHaveText([/Just In/, /Breaking News/]);
    await expect(article.getByRole('option').first()).toContainText('Article');
    await expect(custom.getByRole('option').first()).toContainText('Custom');
    // Keyboard: End jumps to the last option, Enter picks it and returns focus to the button.
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(list).toBeHidden();
    await expect(button).toBeFocused();
    await expect(button).toContainText('Breaking News');
    await expect(page.locator('.card')).toHaveClass(/card-enter/);
    // Escape closes without changing the choice.
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press('Home');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();
    await expect(button).toContainText('Breaking News');
  });

  test('nudge pad moves the selected layer, including diagonals', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    await page.getByRole('radio', { name: 'Headline' }).click();
    const pos = page.getByText(/^Headline position:/);
    const before = (await pos.textContent())!.match(/(-?\d+), (-?\d+)/)!.slice(1).map(Number);
    await page.getByRole('button', { name: 'Move headline up-right' }).click();
    await page.getByRole('button', { name: 'Move headline up-right' }).click({ modifiers: ['Shift'] });
    await expect(pos).toHaveText(`Headline position: ${before[0]! + 11}, ${before[1]! - 11} px`);
    await page.getByRole('button', { name: 'Reset headline' }).click();
    await expect(pos).toHaveText(`Headline position: ${before[0]}, ${before[1]} px`);
  });

  test('keyboard shortcuts: G generate, arrows nudge, D download, R reset; not while typing', async ({ page }) => {
    await mockArticle(page, {});
    await open(page);
    await page.getByLabel('Star News article link').fill(ARTICLE_URL);
    // Typing "g" in a field must not trigger Generate.
    await page.getByLabel('Headline', { exact: true }).press('g');
    await expect(page.getByRole('status')).not.toContainText('Card ready');
    await page.getByLabel('Enable keyboard shortcuts').check();
    await page.locator('h1').click(); // move focus out of the fields
    await page.keyboard.press('g');
    await expect(page.getByRole('status')).toContainText('Card ready');
    await page.getByRole('radio', { name: 'Headline' }).click();
    await page.locator('h1').click();
    const pos = page.getByText(/^Headline position:/);
    const before = await pos.textContent();
    await page.keyboard.press('Shift+ArrowDown');
    await expect(pos).not.toHaveText(before!);
    const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('d')]);
    expect(download.suggestedFilename()).toMatch(/\.png$/);
    page.once('dialog', (dialog) => void dialog.accept());
    await page.keyboard.press('r');
    await expect(page.getByLabel('Headline', { exact: true })).toHaveValue('');
  });

  test('empty state, loading shimmer and export toast', async ({ page }) => {
    await page.route('**/api/article', async (route) => {
      await new Promise((r) => setTimeout(r, 600));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { canonicalUrl: ARTICLE_URL, title: 'শিরোনাম', language: 'bn' } }),
      });
    });
    await open(page);
    await expect(page.locator('.preview-empty')).toContainText('Your card will appear here');
    await page.getByLabel('Star News article link').fill(ARTICLE_URL);
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.locator('.preview-skeleton')).toBeVisible();
    await expect(page.getByRole('status')).toContainText('Card ready');
    await expect(page.locator('.preview-skeleton')).toHaveCount(0);
    await expect(page.locator('.preview-empty')).toHaveCount(0);
    await page.getByRole('button', { name: 'Download PNG' }).click();
    await expect(page.locator('.toast')).toContainText('PNG downloaded');
    await expect(page.locator('.toast')).toBeHidden({ timeout: 6000 });
  });

  test('preview stays visible while the controls scroll (desktop)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await mockArticle(page, {});
    await generate(page);
    await page.getByRole('button', { name: 'Download PNG' }).scrollIntoViewIfNeeded();
    const frame = (await page.locator('.preview-frame').boundingBox())!;
    expect(frame.y).toBeGreaterThanOrEqual(0);
    expect(frame.y + frame.height / 2).toBeLessThan(800);
  });

  test('photo fills each template window by default; "Show whole photo" letterboxes it (preview + export)', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    // Full photo, headline at bottom: the artwork is transparent over the upper part of the photo.
    await pickTemplate(page, /Full photo, headline at bottom/);
    await page.getByLabel(/^Use your own photo/).setInputFiles(await solidPng(page, '#00c853')); // 16:10 landscape
    const photo = page.locator('.photo');
    await expect(photo).toHaveCSS('object-fit', 'cover');
    const top = { x: 540, y: 30 }; // layout px, inside the window, well above a 16:10 letterbox
    const [covered] = await exportPixels(page, [top]);
    expect(covered![1]).toBeGreaterThan(150); // green photo reaches the top edge
    expect(covered![0]).toBeLessThan(60);

    const toggle = page.getByLabel('Show whole photo (no crop)');
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(photo).toHaveCSS('object-fit', 'contain');
    await expect(page.getByText(/^Photo position:/)).toHaveText('Photo position: 0, 0 px');
    const [letterboxed] = await exportPixels(page, [top]);
    expect(Math.min(...letterboxed!)).toBeGreaterThan(200); // card background, not photo

    // Switching templates keeps the choice; reset clears it.
    await pickTemplate(page, /Photo on top(?! \(no category\))/);
    await expect(page.getByLabel('Show whole photo (no crop)')).toBeChecked();
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page.getByLabel('Show whole photo (no crop)')).not.toBeChecked();
  });

  test('default cover pan preserves the exported crop and whole-photo pan preserves both edges', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    const pattern = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 400;
      const ctx = canvas.getContext('2d')!;
      const gradient = ctx.createLinearGradient(0, 0, 1600, 0);
      gradient.addColorStop(0, '#ff0000');
      gradient.addColorStop(1, '#0000ff');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 1600, 400);
      return canvas.toDataURL('image/png').split(',')[1]!;
    });
    await page.getByLabel(/^Use your own photo/).setInputFiles({
      name: 'pan.png', mimeType: 'image/png', buffer: Buffer.from(pattern, 'base64'),
    });
    const photo = page.locator('.photo');
    await expect(photo).toHaveCSS('position', 'absolute');
    const points = [1, 540, 1078].map((x) => ({ x, y: 325 }));
    const before = await exportPixels(page, points);
    const nudgePhoto = (direction: string) =>
      page.getByRole('button', { name: `Move photo ${direction}`, exact: true }).click({ modifiers: ['Shift'] });
    for (const direction of ['left', 'right']) {
      await nudgePhoto(direction);
      await expect(page.getByText(/^Photo position:/)).toHaveText('Photo position: 0, 0 px');
      expect(await exportPixels(page, points)).toEqual(before);
    }
    await page.getByRole('button', { name: 'Zoom photo in' }).click();
    await nudgePhoto('left');
    await expect(page.getByText(/^Photo position:/)).toHaveText('Photo position: -10, 0 px');
    await nudgePhoto('right');
    await expect(page.getByText(/^Photo position:/)).toHaveText('Photo position: 0, 0 px');

    await page.getByLabel('Show whole photo (no crop)').check();
    await expect(page.getByRole('button', { name: 'Zoom photo in' })).toBeDisabled();
    await nudgePhoto('left');
    await nudgePhoto('down');
    await expect(page.getByText(/^Photo position:/)).toHaveText('Photo position: 0, 10 px');
    await expect(photo).toHaveCSS('width', '1080px');
    const [left, , right] = await exportPixels(page, points);
    expect(left![0]).toBeGreaterThan(250);
    expect(right![2]).toBeGreaterThan(250);
  });

  test(`downloads a ${CARD_W} × ${CARD_H} PNG`, async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    const png = await downloadPng(page);
    expect(png.name).toMatch(/^star-news-photocard-\d{8}-\d{6}\.png$/);
    expect(png).toMatchObject({ width: CARD_W, height: CARD_H });
    await expect(page.getByRole('status')).toContainText(`PNG downloaded at exactly ${CARD_W} × ${CARD_H}`);
  });

  test('custom mode: breaking news is text-only', async ({ page }) => {
    await open(page);
    await pickTemplate(page, /Breaking News/);
    await expect(page.getByLabel('Star News article link')).toHaveCount(0);
    await expect(page.locator('input[type=file]:not(#ad-image)')).toHaveCount(0);
    await expect(page.locator('.photo-window')).toHaveCount(0);
    await expect(page.locator('.card-date')).toHaveText(todayBanglaDate());
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await page.getByLabel('Headline', { exact: true }).fill('মিরপুরে স্বাস্থ্যকেন্দ্রে হামলা');
    await expectQrEncodes(page, 'https://starnews.com.bd');
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
    expect(await downloadPng(page)).toMatchObject({ width: CARD_W, height: CARD_H });
  });

  test('custom mode: just-in needs an uploaded photo before export', async ({ page }) => {
    await open(page);
    await pickTemplate(page, /Just In/);
    await expect(page.getByLabel('Star News article link')).toHaveCount(0);
    await page.getByLabel('Headline', { exact: true }).fill('আগামী দুই মাসে প্রধানমন্ত্রীর তিন দেশ সফরের প্রস্তুতি');
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    const upload = page.getByLabel(/^Photo \(required/);
    await upload.setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
    await expect(page.getByRole('status')).toContainText('This photo could not be opened');
    await expect(upload).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await upload.setInputFiles(UPLOAD_PHOTO);
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
    await expect(page.locator('.card-date')).toHaveText(todayBanglaDate());
    await expectQrEncodes(page, 'https://starnews.com.bd');
    expect(await downloadPng(page)).toMatchObject({ width: CARD_W, height: CARD_H });
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(upload).toHaveValue('');
    await page.getByLabel('Headline', { exact: true }).fill('Sample headline');
    await upload.setInputFiles(UPLOAD_PHOTO);
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
  });

  test('reset re-applies the auto-date and keeps the card type', async ({ page }) => {
    await open(page);
    await pickTemplate(page, /Breaking News/);
    await page.getByLabel('Date', { exact: true }).fill('১ জানুয়ারি ২০২০');
    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue(todayBanglaDate());
    await expect(pickerButton(page)).toContainText('Breaking News');
  });

  test('a failed photo download keeps the article, leaves the photo empty and blocks export until a photo is added', async ({ page }) => {
    await page.route('**/api/image**', (route) =>
      route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":{"code":"IMAGE_ERROR"}}' }),
    );
    await mockArticle(page, { imageUrl: '/api/image?token=expired', category: 'খেলা' });
    await open(page);
    await page.getByLabel('Star News article link').fill(ARTICLE_URL);
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('couldn’t load the card photo');
    // The article survives: headline, category and the QR's article link.
    await expect(page.getByLabel('Headline', { exact: true })).toHaveValue('পরীক্ষামূলক *শিরোনাম* এখানে');
    await expect(page.locator('.card-pill')).toHaveText('খেলা');
    await expectQrEncodes(page, ARTICLE_URL);
    // No wrong photo: the window is empty and export waits for a real one.
    await expect(page.locator('.photo')).toHaveCount(0);
    await expect(page.getByText(/^Photo source:/)).toContainText('couldn’t be loaded');
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await expect(page.getByText('Add a photo for this card to enable export.')).toBeVisible();
    // Uploading your own photo unblocks it.
    await page.locator('#local-image').setInputFiles(UPLOAD_PHOTO);
    await expect(page.locator('.photo')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
  });

  test('every template renders its artwork and exports at full size', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    await pickerButton(page).click();
    const count = await page.getByRole('listbox').getByRole('option').count();
    expect(count).toBe(7);
    await page.keyboard.press('Escape');
    for (let i = 0; i < count; i += 1) {
      await pickerButton(page).click();
      await page.getByRole('listbox').getByRole('option').nth(i).click();
      if (await page.getByLabel(/^Photo \(required/).count()) {
        await page.getByLabel(/^Photo \(required/).setInputFiles(UPLOAD_PHOTO);
      }
      await expect(page.locator('.card-date')).toHaveText(todayBanglaDate());
      const custom = (await page.getByLabel('Star News article link').count()) === 0;
      await expectQrEncodes(page, custom ? 'https://starnews.com.bd' : ARTICLE_URL);
      const loaded = await page
        .locator('.card-template')
        .evaluate((img: HTMLImageElement) => img.decode().then(() => img.naturalWidth > 0, () => false));
      expect(loaded).toBe(true);
      expect(await downloadPng(page)).toMatchObject({ width: CARD_W, height: CARD_H });
    }
  });

  test('ad strip: every template swaps to its ad artwork and fits the creative edge to edge; reset clears it', async ({ page }) => {
    // Every request in the ad flow (all six ad artworks, the creative) must succeed.
    const failed: string[] = [];
    page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
    page.on('requestfailed', (r) => { if (!r.url().startsWith('blob:')) failed.push(`failed ${r.url()}`); });
    await mockArticle(page, {});
    await generate(page);
    const creative = await solidPng(page, '#ff00ff', 1080, 165); // the recommended size
    const toggle = page.getByLabel('Ad strip at the bottom');
    // No creative yet: the toggle asks for one, and ad mode turns on once it is chosen.
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), toggle.click()]);
    await chooser.setFiles(creative);
    await expect(toggle).toBeChecked();
    // The input keeps showing the chosen file (it used to snap back to "No file chosen").
    await expect(page.locator('#ad-image')).toHaveValue(/solid\.png$/);
    await expect(page.locator('.card-ad img')).toBeVisible();

    const count = 7;
    for (let i = 0; i < count; i += 1) {
      await pickerButton(page).click();
      await page.getByRole('listbox').getByRole('option').nth(i).click();
      if (await page.getByLabel(/^Photo \(required/).count()) {
        await page.getByLabel(/^Photo \(required/).setInputFiles(UPLOAD_PHOTO);
      }
      await expect(toggle).toBeChecked();
      await expect(page.locator('.card-template')).toHaveAttribute('src', /\/templates\/ad-/);
      // Preview: the slot is full width × 165 layout px at the bottom, creative edge to edge.
      const box = await page.locator('.card-ad img').evaluate((el: HTMLElement) => ({
        left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight,
        slotTop: (el.parentElement as HTMLElement).offsetTop,
      }));
      expect(box).toMatchObject({ left: 0, top: 0, width: 1080, height: 165, slotTop: 1185 });
      // Preview paint order: the creative is the topmost element over the strip, not the artwork.
      // Centre it: on phones the export bar is fixed to the bottom edge of the screen.
      await page.locator('.card-ad img').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const topmost = await page.locator('.card-ad img').evaluate((el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit === el;
      });
      expect(topmost).toBe(true);
      // Export: native 1080 × 1350; the strip's corners and centre are the creative, the card above is not.
      const px = await exportPixels(page, [
        { x: 1, y: 1186 }, { x: 1078, y: 1348 }, { x: 540, y: 1300 }, { x: 540, y: 1175 },
      ]);
      for (const p of px.slice(0, 3)) expect(p).toEqual([255, 0, 255]);
      expect(px[3]).not.toEqual([255, 0, 255]);
      expect(await downloadPng(page)).toMatchObject({ width: CARD_W, height: CARD_H });
    }

    await toggle.click();
    await expect(page.locator('.card-template')).not.toHaveAttribute('src', /\/templates\/ad-/);
    await expect(page.locator('.card-ad')).toHaveCount(0);
    await toggle.click(); // creative kept: back on without re-uploading
    await expect(page.locator('.card-ad img')).toBeVisible();

    // A slightly taller creative keeps its full image and has dark side margins.
    await page.locator('#ad-image').setInputFiles(await solidPng(page, '#0080ff', 1080, 180));
    await expect.poll(() => page.locator('.card-ad img').evaluate((img: HTMLImageElement) => img.naturalHeight)).toBe(180);
    await expect(page.locator('.card-ad')).toHaveCSS('background-color', 'rgb(16, 21, 30)');
    expect(await exportPixels(page, [
      { x: 1, y: 1267 }, { x: 540, y: 1267 }, { x: 1078, y: 1267 },
    ])).toEqual([[16, 21, 30], [0, 128, 255], [16, 21, 30]]);

    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(toggle).not.toBeChecked();
    await expect(page.locator('.card-ad')).toHaveCount(0);
    await expect(page.locator('#ad-image')).toHaveValue('');
    expect(failed).toEqual([]);
    await expect(page.locator('.card-template')).not.toHaveAttribute('src', /\/templates\/ad-/);
  });

  test('dragging empty card space moves nothing; dragging the headline moves only it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await mockArticle(page, {});
    await generate(page);
    const qrLabel = page.getByText(/^QR position:/);
    const titleLabel = page.getByText(/^Headline position:/);
    const qrBefore = await qrLabel.textContent();
    const titleBefore = await titleLabel.textContent();
    const frame = (await page.locator('.preview-frame').boundingBox())!;

    // Bottom-left of the card holds no draggable layer (baked logo only).
    await page.mouse.move(frame.x + 10, frame.y + frame.height - 50);
    await page.mouse.down();
    await page.mouse.move(frame.x + 60, frame.y + frame.height - 100, { steps: 5 });
    await page.mouse.up();
    await expect(qrLabel).toHaveText(qrBefore!);
    await expect(titleLabel).toHaveText(titleBefore!);

    const title = (await page.locator('.card-title').boundingBox())!;
    await page.mouse.move(title.x + title.width / 2, title.y + title.height / 2);
    await page.mouse.down();
    await page.mouse.move(title.x + title.width / 2, title.y + title.height / 2 - 40, { steps: 5 });
    await page.mouse.up();
    await expect(titleLabel).not.toHaveText(titleBefore!);
    await expect(qrLabel).toHaveText(qrBefore!);
  });

  test('footer credits the author with a safe new-tab link', async ({ page }) => {
    await open(page);
    const footer = page.locator('footer.site-footer');
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toBeVisible();
    await expect(footer).toContainText('Built by Delwar Hossain');
    const link = footer.getByRole('link', { name: /Delwar Hossain/ });
    await expect(link).toHaveAttribute('href', 'https://delwarhossain.net');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /\bnoopener\b/);
    // Fully on screen and comfortably tappable.
    const box = (await link.boundingBox())!;
    const width = page.viewportSize()!.width;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.height).toBeGreaterThanOrEqual(44);
  });

  test('responsive widths do not break the workspace', async ({ page }) => {
    for (const width of [320, 375, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      await expect(page.getByRole('heading', { name: 'Photocard Generator' })).toBeVisible();
      await expect(page.getByText(DIMENSIONS).first()).toBeVisible();
      // The card must not widen the layout (mobile browsers would zoom the whole tool out).
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
    }
  });

  test('narrow layout contains header and export controls across font metrics', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await open(page);
    for (const font of ['Arial', 'Verdana', 'Tahoma']) {
      const style = await page.addStyleTag({ content: `:root { font-family: ${font}, sans-serif; letter-spacing: .04em; }` });
      const bounds = await page.evaluate(() => {
        const header = document.querySelector('.app-header')!.getBoundingClientRect();
        const toolbar = document.querySelector('.toolbar')!.getBoundingClientRect();
        const actions = document.querySelector('.export-actions')!.getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.export-actions .button')].map(button => button.getBoundingClientRect());
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          headerContainsToolbar: toolbar.left >= header.left && toolbar.right <= header.right,
          actionsContainButtons: buttons.every(button => button.left >= actions.left && button.right <= actions.right),
        };
      });
      expect(bounds, `320px with ${font}`).toEqual({ overflow: 0, headerContainsToolbar: true, actionsContainButtons: true });
      await style.evaluate(element => element.parentNode?.removeChild(element));
    }
  });

  test('shortcuts default on, can be disabled, and font sizes update through the dropdown', async ({ page }) => {
    await open(page);
    await expect(page.getByLabel('Enable keyboard shortcuts')).toBeChecked();
    await page.getByLabel('Enable keyboard shortcuts').uncheck();
    await page.getByLabel('Headline', { exact: true }).fill('A short headline');
    await page.locator('h1').click();
    await page.keyboard.press('g');
    await expect(page.getByRole('status')).not.toContainText('Fetching');
    await page.getByLabel('Exact size', { exact: true }).selectOption('52');
    await expect(page.locator('.card-title')).toHaveCSS('font-size', '52px');
    await expect(page.locator('.card-title')).toHaveCSS('font-weight', '600');
  });

  test('headline size: 75px default, slider and dropdown stay in sync and update the preview', async ({ page }) => {
    await open(page);
    const slider = page.locator('#font-size-range');
    const select = page.getByLabel('Exact size', { exact: true });
    const title = page.locator('.card-title');
    await expect(slider).toHaveValue('75');
    await expect(select).toHaveValue('75');
    await expect(title).toHaveCSS('font-size', '75px');
    // Slider → dropdown + preview (keyboard drives the native range input like a drag).
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(select).toHaveValue('77');
    await expect(title).toHaveCSS('font-size', '77px');
    await slider.fill('96');
    await expect(select).toHaveValue('96');
    await expect(title).toHaveCSS('font-size', '96px');
    // Dropdown → slider + preview.
    await select.selectOption('60');
    await expect(slider).toHaveValue('60');
    await expect(title).toHaveCSS('font-size', '60px');
    // −/+ buttons step by 1 and respect the bounds.
    await page.getByRole('button', { name: 'Make the headline larger' }).click();
    await expect(select).toHaveValue('61');
    await select.selectOption('30');
    await expect(page.getByRole('button', { name: 'Make the headline smaller' })).toBeDisabled();
    // Every template defaults to 75px.
    await pickTemplate(page, /Breaking News/);
    await expect(slider).toHaveValue('75');
    await expect(title).toHaveCSS('font-size', '75px');
  });
  test('category dropdown: presets, custom, auto vs manual, restore, all templates, export', async ({ page }) => {
    let category: string | null = 'খেলা';
    await page.route('**/api/article', (route) =>
      route.fulfill({ json: { data: { canonicalUrl: ARTICLE_URL, title: 'শিরোনাম', language: 'bn', category } } }),
    );
    await generate(page);
    const pill = page.locator('.card-pill');
    // Auto category that is a preset: pre-selected.
    await expect(categorySelect(page)).toHaveValue('খেলা');
    await expect(pill).toHaveText('খেলা');
    // All 17 presets plus No category and Custom are offered.
    await expect(categorySelect(page).locator('option')).toHaveCount(17 + 2);
    // A fresh fetch updates the auto value while nothing was chosen by hand.
    category = 'অজানা বিভাগ';
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Card ready');
    await expect(categorySelect(page).locator('option:checked')).toHaveText('অজানা বিভাগ (from article)');
    await expect(pill).toHaveText('অজানা বিভাগ');
    // Manual preset wins over later fetches.
    await categorySelect(page).selectOption('আইন ও আদালত');
    await expect(pill).toHaveText('আইন ও আদালত');
    category = 'বিশ্ব';
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Card ready');
    await expect(pill).toHaveText('আইন ও আদালত');
    // Custom: typed live, keystroke by keystroke, capped at 40 characters.
    await categorySelect(page).selectOption('__custom__');
    const custom = page.getByLabel('Your category', { exact: true });
    await expect(pill).toHaveCount(0); // empty custom = no label
    await custom.pressSequentially('বিজ্ঞান ও গবেষণা');
    await expect(pill).toHaveText('বিজ্ঞান ও গবেষণা');
    await custom.fill('ক'.repeat(45));
    await expect(custom).toHaveValue('ক'.repeat(40));
    await custom.fill('প্রবাস');
    // Restore the article's category (the latest fetched one).
    await page.getByRole('button', { name: 'Use the article’s category' }).click();
    await expect(categorySelect(page)).toHaveValue('বিশ্ব');
    await expect(pill).toHaveText('বিশ্ব');
    await expect(page.getByLabel('Your category', { exact: true })).toHaveCount(0);
    // Cards without a pill hide the field but keep the value for the next pill card.
    await pickTemplate(page, /Full photo, headline on top/);
    await expect(categorySelect(page)).toHaveCount(0);
    await expect(page.locator('#photo-tag-help')).toContainText('no category label');
    await pickTemplate(page, /Photo at bottom/);
    await expect(categorySelect(page)).toHaveValue('বিশ্ব');
    await expect(pill).toHaveText('বিশ্ব');
    // Export carries the same pill: dark text pixels inside the (baked) yellow pill zone.
    const pillPixels = async () => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download PNG' }).click()]);
      const b64 = (await readFile((await download.path())!)).toString('base64');
      return page.evaluate(async (src) => {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
        // The pill spans x 460–619 and y 95–143. The interior sample uses the
        // old rectangle's edges multiplied by 1080/1600 and rounded.
        const d = g.getImageData(466, 101, 148, 37).data;
        let dark = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i]! + d[i + 1]! + d[i + 2]! < 200) dark += 1;
        return dark;
      }, `data:image/png;base64,${b64}`);
    };
    expect(await pillPixels()).toBeGreaterThan(50);
    // Long section names shrink to fit inside the baked pill instead of being clipped.
    await categorySelect(page).selectOption('আইন ও আদালত');
    await expect
      .poll(() => pill.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)))
      .toBeLessThan(30);
    expect(await pill.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await categorySelect(page).selectOption('');
    await expect(pill).toHaveCount(0);
    expect(await pillPixels()).toBe(0);
  });

  test('successive articles replace automatic categories and preserve manual overrides', async ({ page }) => {
    let category = 'Sports';
    await page.route('**/api/article', route => route.fulfill({ json: { data: { canonicalUrl: ARTICLE_URL, title: 'Short headline', language: 'bn', category } } }));
    await generate(page);
    category = 'Politics';
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.locator('.card-pill')).toHaveText('Politics');
    await customCategory(page, 'Manual');
    category = 'Economy';
    await page.getByRole('button', { name: 'Generate', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Card ready');
    await expect(page.locator('.card-pill')).toHaveText('Manual');
  });
  test('edits during fetch cancel the old composition request', async ({ page }) => {
    let abortedRequests = 0;
    page.on('requestfailed', request => {
      if (new URL(request.url()).pathname === '/api/article') abortedRequests++;
    });
    const pending: Array<{ release: () => void; handled: Promise<void> }> = [];
    await page.route('**/api/article', async route => {
      let release!: () => void;
      let finish!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      const handled = new Promise<void>(resolve => { finish = resolve; });
      pending.push({ release, handled });
      await gate;
      await route.fulfill({ json: { data: { canonicalUrl: ARTICLE_URL, title: 'Old server headline', language: 'bn' } } }).catch(() => {});
      finish();
    });
    const startRequest = async (count: number) => {
      await page.getByRole('button', { name: 'Generate', exact: true }).click();
      await expect.poll(() => pending.length).toBe(count);
      await expect(page.getByRole('status')).toContainText('Fetching');
    };
    const releaseAfterEdit = async (index: number) => {
      await expect.poll(() => abortedRequests).toBe(index + 1);
      const request = pending[index]!;
      request.release();
      await request.handled;
      await expect(page.getByLabel('Headline', { exact: true })).toHaveValue('Keep my edit');
    };
    await open(page);
    await page.getByLabel('Star News article link').fill(ARTICLE_URL);
    await startRequest(1);
    await page.getByLabel('Headline', { exact: true }).fill('Keep my edit');
    await expect(page.getByRole('status')).toContainText('latest edits');
    await releaseAfterEdit(0);
    await startRequest(2);
    await page.locator('#local-image').setInputFiles(UPLOAD_PHOTO);
    const photo = page.locator('.photo');
    await expect(photo).toHaveAttribute('src', /^blob:/);
    const uploadedSrc = await photo.getAttribute('src');
    await releaseAfterEdit(1);
    await expect(photo).toHaveAttribute('src', uploadedSrc!);
    await startRequest(3);
    await pickTemplate(page, /Breaking News/);
    await releaseAfterEdit(2);
  });
  test('retained article image exports after its signed endpoint expires', async ({ page }) => {
    let calls = 0;
    const bytes = await readFile(UPLOAD_PHOTO);
    await page.route('**/api/image**', route => { calls++; return calls === 1 ? route.fulfill({ contentType: 'image/webp', body: bytes }) : route.fulfill({ status: 403 }); });
    await mockArticle(page, { imageUrl: '/api/image?token=short-lived' });
    await generate(page);
    await expect(page.locator('.photo')).toHaveAttribute('src', /^blob:/);
    await page.getByLabel('Headline', { exact: true }).fill('Still editable');
    expect(await downloadPng(page)).toMatchObject({ width: CARD_W, height: CARD_H });
    expect(calls).toBe(1);
  });
  test('Breaking News uses vertical space before shrinking and still protects its branding', async ({ page, isMobile }) => {
    await open(page);
    await pickTemplate(page, /Breaking News/);
    await page.getByLabel('Headline', { exact: true }).fill('গঙ্গা চুক্তির মেয়াদ শেষ\nহতে আর চার দিন,\nআলোচনায় আগ্রহ\nদেখাচ্ছে না ভারত');
    for (const ad of [false, true]) {
      if (ad) {
        const creative = await solidPng(page, '#ffffff', 1080, 165);
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser'), page.getByLabel('Ad strip at the bottom').click(),
        ]);
        await chooser.setFiles(creative);
        await expect(page.getByLabel('Ad strip at the bottom')).toBeChecked();
      }
      await page.getByLabel('Exact size', { exact: true }).selectOption('107');
      await page.getByRole('button', { name: 'Fit headline', exact: true }).click();
      await expect(page.getByLabel('Exact size', { exact: true })).toHaveValue('107');
      const bounds = await page.locator('.card-title').evaluate((node: HTMLElement) => ({
        x: node.offsetLeft, y: node.offsetTop, width: node.offsetWidth, bottom: node.offsetTop + node.offsetHeight,
      }));
      expect(bounds.x).toBe(60);
      expect(bounds.width).toBe(960);
      expect(bounds.y).toBeGreaterThanOrEqual(64);
      expect(bounds.y).toBeLessThan(ad ? 348 : 440);
      expect(bounds.bottom).toBeLessThanOrEqual(ad ? 805 : 898);
      await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
      await page.locator('.preview-frame').screenshot({ path: `test-results/vertical-fit-${isMobile ? 'mobile' : 'desktop'}-${ad ? 'ad' : 'plain'}.png` });
      expect(await downloadPng(page)).toMatchObject({ width: CARD_W, height: CARD_H });
      await page.getByLabel('Headline', { exact: true }).fill(Array(30).fill('বাংলা সংবাদ').join('\n'));
      await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
      await page.getByLabel('Headline', { exact: true }).fill('গঙ্গা চুক্তির মেয়াদ শেষ\nহতে আর চার দিন,\nআলোচনায় আগ্রহ\nদেখাচ্ছে না ভারত');
    }
  });

  test('every normal and ad template uses its full vertical band before shrinking', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    const creative = await solidPng(page, '#ffffff', 1080, 165);
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'), page.getByLabel('Ad strip at the bottom').click(),
    ]);
    await chooser.setFiles(creative);
    // Inspect the actual offscreen export scene when it is attached, before
    // html2canvas rasterizes it. All visible layers must match the preview.
    await page.evaluate(() => {
      const scene = (root: Element) => [...root.querySelectorAll<HTMLElement>(
        '.photo-window,.photo,.card-template,.card-ad,.card-ad img,.card-date,.card-credit:not([hidden]),.card-pill,.card-title,.card-title>div,.card-title span,.qr,.qr img',
      )].map(element => {
        const style = getComputedStyle(element);
        return { text: element.textContent, source: element.getAttribute('src'),
          box: [element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight],
          paint: ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'color', 'textShadow', 'whiteSpace', 'zIndex', 'backgroundColor']
            .map(key => style[key as keyof CSSStyleDeclaration]),
        };
      });
      new MutationObserver(records => {
        for (const record of records) for (const added of record.addedNodes) {
          if (!(added instanceof HTMLElement)) continue;
          const card = added.querySelector('.card');
          if (!card || card.closest('.preview-frame')) continue;
          const preview = document.querySelector('.preview-frame .card')!;
          document.documentElement.dataset.exportSceneParity = String(JSON.stringify(scene(card)) === JSON.stringify(scene(preview)));
        }
      }).observe(document.body, { childList: true });
    });
    for (const base of templates) {
      await pickerButton(page).click();
      await page.getByRole('option').filter({ has: page.getByText(base.label, { exact: true }) }).click();
      if (await page.getByLabel(/^Photo \(required/).count()) await page.getByLabel(/^Photo \(required/).setInputFiles(UPLOAD_PHOTO);
      for (const ad of [false, true]) {
        await page.getByLabel('Ad strip at the bottom').setChecked(ad);
        await expect(page.getByLabel('Ad strip at the bottom')).toBeChecked({ checked: ad });
        const template = resolveTemplate(base, ad);
        await page.getByLabel('Headline', { exact: true }).fill('বাংলা\nবাংলা\nবাংলা');
        await page.getByLabel('Exact size', { exact: true }).selectOption('120');
        const before = await page.locator('.card-title').evaluate((node: HTMLElement) => node.offsetHeight);
        await page.getByRole('button', { name: 'Fit headline', exact: true }).click();
        const result = await page.locator('.card-title').evaluate((node: HTMLElement) => {
          const size = parseInt(node.style.fontSize, 10);
          const bounds = { x: node.offsetLeft, y: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight };
          node.style.fontSize = `${size + 1}px`;
          const nextHeight = node.offsetHeight;
          node.style.fontSize = `${size}px`;
          return { ...bounds, size, nextHeight };
        });
        const label = `${base.id}, ad=${ad}`;
        expect(result.x, label).toBe(template.title.x);
        expect(result.width, label).toBe(template.title.width);
        expect(result.y, label).toBeGreaterThanOrEqual(template.titleRegion.y);
        expect(result.y + result.height, label).toBeLessThanOrEqual(template.titleRegion.y + template.titleRegion.height);
        if (before <= template.titleRegion.height) expect(result.size, label).toBe(120);
        else expect(result.nextHeight, label).toBeGreaterThan(template.titleRegion.height);
        await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
        expect(await downloadPng(page)).toMatchObject({ width: CARD_W, height: CARD_H });
        expect(await page.evaluate(() => document.documentElement.dataset.exportSceneParity), label).toBe('true');
        await page.getByLabel('Headline', { exact: true }).fill(Array(40).fill('বাংলা').join('\n'));
        await page.getByRole('button', { name: 'Fit headline', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
      }
    }
  });

  test('overflow blocks export and Fit headline resolves recoverable overflow', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    for (const name of [/Photo on top(?! \(no category\))/, /Photo on top \(no category\)/, /Photo at bottom/, /Full photo, headline on top/, /Full photo, headline at bottom/, /Just In/, /Breaking News/]) {
      await pickTemplate(page, name);
      if (await page.getByLabel(/^Photo \(required/).count()) await page.getByLabel(/^Photo \(required/).setInputFiles(UPLOAD_PHOTO);
      await page.getByLabel('Headline', { exact: true }).fill(Array(30).fill('বাংলা headline').join('\n'));
      await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
      await expect(page.getByRole('alert')).toContainText('safe area');
      await page.getByLabel('Headline', { exact: true }).fill('বাংলা headline one two three four five six seven eight');
      await page.getByLabel('Exact size', { exact: true }).selectOption('120');
      await page.getByRole('button', { name: 'Fit headline', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Download PNG' })).toBeEnabled();
      expect(await downloadPng(page)).toMatchObject({ width: CARD_W, height: CARD_H });
    }
  });

  test('editor order puts photo controls in Content, QR and ad before nudges, and Details before Export', async ({ page }) => {
    await mockArticle(page, {});
    await generate(page);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      /1.*Card type/, /2.*Content/, /3.*Layout/, /4.*Details/, /5.*Export/,
    ]);
    const content = page.locator('section[aria-labelledby="content-heading"]');
    const order = await content.locator('input, textarea, select').evaluateAll((fields) =>
      fields.map((field) => field.id),
    );
    expect(order.slice(order.indexOf('headline'))).toEqual([
      'headline', 'font-size-range', 'font-size-select', 'local-image', 'whole-photo',
      'zoom-range',
    ]);
    await expect(content.getByRole('button', { name: 'Zoom photo out' })).toBeVisible();
    await expect(content.getByRole('button', { name: 'Zoom photo in' })).toBeVisible();
    const layout = page.locator('section[aria-labelledby="design-heading"]');
    const layoutOrder = await layout.locator('#qr-visible, #ad-visible, #ad-image, .nudge').evaluateAll((elements) =>
      elements.map((element) => element.id || element.className),
    );
    expect(layoutOrder).toEqual(['qr-visible', 'ad-visible', 'ad-image', 'nudge']);
    const details = page.locator('.controls > section:last-child');
    await expect(details).toHaveAttribute('aria-labelledby', 'details-heading');
    const detailsOrder = await details.locator('input, select').evaluateAll((fields) => fields.map((field) => field.id));
    expect(detailsOrder).toEqual(['pub-date', 'photo-tag', 'photo-credit']);
    await expect(details.getByRole('button', { name: 'Today' })).toBeVisible();
  });

  test('UI structure: overflow error on the headline, export beside the preview, headings, restore only when useful', async ({ page, isMobile }) => {
    await mockArticle(page, {});
    await generate(page);
    await expect(page.getByRole('heading', { level: 3, name: 'Position' })).toHaveCount(1);
    // Overflow: the error sits on the headline field, marks it invalid, and fixes in one click.
    const headline = page.getByLabel('Headline', { exact: true });
    await headline.fill(Array(30).fill('বাংলা headline').join('\n'));
    await expect(headline).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#headline-error')).toContainText('safe area');
    await expect(page.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
    await headline.fill('বাংলা headline one two three four five six seven eight');
    await page.getByLabel('Exact size', { exact: true }).selectOption('120');
    if (await page.locator('#headline-error').count()) await page.getByRole('button', { name: 'Fit it now' }).click();
    await expect(page.locator('#headline-error')).toHaveCount(0);
    await expect(headline).not.toHaveAttribute('aria-invalid', 'true');
    // Export lives with the preview; on phones it is a bar fixed to the bottom of the screen.
    await expect(page.locator('.preview-stage .export-actions')).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, 0));
    const bar = (await page.locator('.export-actions').boundingBox())!;
    const viewport = page.viewportSize()!;
    if (isMobile) expect(bar.y + bar.height).toBeGreaterThan(viewport.height - 100);
    expect(bar.y + bar.height).toBeLessThanOrEqual(viewport.height);
    // "Use the article photo again" only while your own upload replaces the article photo.
    const restore = page.getByRole('button', { name: 'Use the article photo again' });
    await expect(restore).toHaveCount(0);
    await page.locator('#local-image').setInputFiles(UPLOAD_PHOTO);
    await expect(restore).toBeVisible();
    await restore.click();
    await expect(restore).toHaveCount(0);
  });
});
