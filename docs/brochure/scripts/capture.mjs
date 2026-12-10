// Captures brochure screenshots and exported cards from the running app.
// Usage: node docs/brochure/scripts/capture.mjs [baseUrl]
// Uses demonstration content only; it never connects or posts to a social account.
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const BASE = process.argv[2] ?? 'https://star-news-photocard-staging.starnewsdigital1.workers.dev/';
const OUT = fileURLToPath(new URL('../assets/', import.meta.url));
const SHOTS = `${OUT}screens/`;
const CARDS = `${OUT}cards/`;
let DEMO_PHOTO = '';

const DEMO = {
  'common-card': { name: 'Photo on top', title: 'বর্ষার আগে শহরের *খাল পরিষ্কারে* বিশেষ অভিযান শুরু', category: 'জাতীয়' },
  'common-card-without-details': { name: 'Photo on top (no category)', title: 'জাতীয় বইমেলায় *তরুণ লেখকদের* নতুন বইয়ের ভিড়' },
  'common-card-bottom': { name: 'Photo at bottom', title: 'উপকূলে *ঘূর্ণিঝড়ের প্রস্তুতি* নিয়ে জরুরি বৈঠক', category: 'সারা দেশ' },
  'special-card-top': { name: 'Full photo, headline on top', title: 'শীতের সকালে *ঘন কুয়াশায়* ঢাকা রাজধানী', category: 'আবহাওয়া' },
  'special-card-bottom': { name: 'Full photo, headline at bottom', title: 'ক্যাম্পাসে *বিজ্ঞান মেলায়* শিক্ষার্থীদের উদ্ভাবন', category: 'ক্যাম্পাস' },
  'just-in': { name: 'Just In', title: 'নমুনা শিরোনাম: *এইমাত্র পাওয়া* খবর এখানে বসবে' },
  'breaking-news': { name: 'Breaking News', title: 'নমুনা ব্রেকিং শিরোনাম: *জরুরি ঘোষণা* এখানে বসবে' },
};

async function open(page) {
  await page.goto(BASE);
  await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
}

async function pickTemplate(page, name) {
  await page.getByRole('button', { name: /^Template/ }).click();
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(`^${name.replace(/[()]/g, '\\$&')} (Article|Custom)$`) }).click();
}

async function fill(page, id, { credit = 'প্রতীকী ছবি' } = {}) {
  const demo = DEMO[id];
  await pickTemplate(page, demo.name);
  // Upload the illustration in both modes (required for custom cards, optional for article cards).
  const photo = page.getByLabel(/^(Photo \(required|Use your own photo)/);
  if (await photo.count()) await photo.setInputFiles(DEMO_PHOTO);
  await page.getByLabel('Headline', { exact: true }).fill(demo.title);
  const category = page.getByLabel('Category (yellow label)', { exact: true });
  if (demo.category && (await category.count())) await category.selectOption(demo.category);
  const tag = page.getByLabel('Photo tag', { exact: true });
  if (await tag.isEnabled().catch(() => false)) await tag.selectOption(credit).catch(() => {});
  await page.getByRole('button', { name: 'Fit headline', exact: true }).click();
  await page.getByRole('button', { name: 'Download PNG' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('.download-button[disabled], button[disabled][data-action="download"]'));
  await page.waitForTimeout(400);
}

async function download(page, file) {
  const button = page.getByRole('button', { name: 'Download PNG' });
  await button.isEnabled() || (await page.waitForTimeout(500));
  const [dl] = await Promise.all([page.waitForEvent('download'), button.click()]);
  await dl.saveAs(`${CARDS}${file}`);
}

async function adCreative(browser) {
  const page = await browser.newPage({ viewport: { width: 1080, height: 165 } });
  await page.setContent(`<body style="margin:0;font-family:'Nirmala UI',sans-serif">
    <div style="width:1080px;height:165px;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;padding:0 56px;background:linear-gradient(90deg,#185f8d,#0f3d5c);color:#fff">
      <div><div style="font-size:22px;opacity:.85">নমুনা বিজ্ঞাপন</div><div style="font-size:46px;font-weight:700">আপনার ব্র্যান্ডের বার্তা এখানে</div></div>
      <div style="border:3px solid #ffd100;color:#ffd100;border-radius:999px;padding:14px 30px;font-size:30px;font-weight:700">স্পনসর</div>
    </div></body>`);
  const path = `${OUT}demo-ad-creative.png`;
  await page.screenshot({ path });
  await page.close();
  return path;
}

async function demoPhoto(browser) {
  // A flat illustration, not a photograph, so no card can be mistaken for real news imagery.
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  await page.setContent(`<body style="margin:0"><svg width="1600" height="1200" viewBox="0 0 1600 1200" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fd0ec"/><stop offset="1" stop-color="#f6e7c8"/></linearGradient>
    <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5aa3c6"/><stop offset="1" stop-color="#2b6f93"/></linearGradient></defs>
    <rect width="1600" height="1200" fill="url(#sky)"/>
    <circle cx="1210" cy="330" r="110" fill="#ffd36b"/>
    <path d="M0 640 Q300 520 620 610 T1250 590 T1600 600 V780 H0Z" fill="#7fae7a"/>
    <path d="M0 700 Q400 620 800 690 T1600 680 V820 H0Z" fill="#4f8d58"/>
    <rect y="780" width="1600" height="420" fill="url(#water)"/>
    <g fill="#2f6b3a">${[80,230,360,1340,1480].map((x)=>`<rect x="${x+18}" y="560" width="14" height="150" fill="#6b4b2e"/><circle cx="${x+25}" cy="540" r="62"/>`).join('')}</g>
    <g fill="#ffffff" opacity=".35">${[860,930,1000].map((y,i)=>`<rect x="${200+i*240}" y="${y}" width="${380-i*60}" height="6" rx="3"/>`).join('')}</g>
    <path d="M560 890 Q780 960 1000 890 L960 940 Q780 990 600 940Z" fill="#7a3e1d"/>
    <path d="M770 900 V700 L900 880Z" fill="#f2efe6"/><rect x="766" y="690" width="8" height="215" fill="#5b3a1e"/>
  </svg></body>`);
  const path = `${OUT}demo-illustration.png`;
  await page.screenshot({ path });
  await page.close();
  return path;
}

await mkdir(SHOTS, { recursive: true });
await mkdir(CARDS, { recursive: true });
const browser = await chromium.launch();
DEMO_PHOTO = await demoPhoto(browser);
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true });
const page = await context.newPage();

// Every template, exported exactly as a user would download it.
for (const id of Object.keys(DEMO)) {
  await open(page);
  await fill(page, id);
  await download(page, `${id}.png`);
  console.log('card', id);
}

// Desktop editor with a finished card and a demo caption in the share panel.
await open(page);
await fill(page, 'common-card');
await page.getByLabel('Caption (optional)').fill('নমুনা ক্যাপশন: বিস্তারিত পড়ুন স্টার নিউজে।');
await page.screenshot({ path: `${SHOTS}desktop-editor.png` });
// Sticky panels crop badly as element shots, so clip the page instead.
await page.setViewportSize({ width: 1440, height: 1400 });
await page.evaluate(() => window.scrollTo(0, 0));
const panel = await page.locator('aside.share-panel').boundingBox();
await page.screenshot({ path: `${SHOTS}share-panel.png`, clip: { x: panel.x - 2, y: panel.y - 2, width: panel.width + 4, height: panel.height + 4 } });
await page.setViewportSize({ width: 1440, height: 1000 });
await page.locator('fieldset:has(#details-heading), fieldset:has-text("Rarely changed fields")').first().screenshot({ path: `${SHOTS}details.png` }).catch((e) => console.log('details skipped', e.message));
await page.locator('fieldset:has-text("Edit the headline and adjust the photo")').first().screenshot({ path: `${SHOTS}content.png` }).catch((e) => console.log('content skipped', e.message));
await page.getByRole('button', { name: /^Template/ }).click();
// Thumbnails load lazily; wait until every one has decoded.
await page.getByRole('listbox').locator('img').evaluateAll((imgs) => Promise.all(imgs.map((img) => { img.loading = 'eager'; return img.decode().catch(() => {}); })));
await page.waitForTimeout(300);
await page.getByRole('listbox').screenshot({ path: `${SHOTS}template-picker.png` });
await page.keyboard.press('Escape');

// Ad strip on a card.
const creative = await adCreative(browser);
await open(page);
await fill(page, 'common-card');
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByLabel('Ad strip at the bottom').click()]);
await chooser.setFiles(creative);
await page.getByText('Ad creative added').waitFor();
await page.getByRole('button', { name: 'Fit headline', exact: true }).click();
await page.waitForTimeout(400);
await download(page, 'common-card-ad.png');
await page.locator('fieldset:has-text("Set up the QR and ad strip")').first().screenshot({ path: `${SHOTS}layout.png` }).catch((e) => console.log('layout skipped', e.message));
await context.close();

// Mobile view.
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
const phone = await mobile.newPage();
await open(phone);
await fill(phone, 'special-card-bottom');
await phone.evaluate(() => window.scrollTo(0, 0));
await phone.screenshot({ path: `${SHOTS}mobile-top.png` });
const preview = phone.locator('[aria-label="Photocard preview"], .preview').first();
await preview.scrollIntoViewIfNeeded();
await phone.screenshot({ path: `${SHOTS}mobile-preview.png` });
console.log('scrollWidth', await phone.evaluate(() => document.documentElement.scrollWidth));
await browser.close();
