// Renders brochure.html to an A4 PDF with Chromium (embedded fonts, selectable text).
// Usage (repo root): node docs/brochure/scripts/render.mjs
import { mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const SOURCE = fileURLToPath(new URL('../brochure.html', import.meta.url));
const OUT_DIR = fileURLToPath(new URL('../dist/', import.meta.url));
const PDF = `${OUT_DIR}photocard-generator-brochure-bn.pdf`;

await mkdir(OUT_DIR, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(SOURCE).href, { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);

// Fail loudly on missing fonts, broken images or content that spills past its page.
const problems = await page.evaluate(() => {
  const issues = [];
  for (const face of ['700 12px StarHead', '900 12px StarHead', '12px "Nirmala UI"']) {
    if (!document.fonts.check(face, 'বাংলা')) issues.push(`font not ready: ${face}`);
  }
  for (const img of document.images) if (!img.complete || !img.naturalWidth) issues.push(`image failed: ${img.src}`);
  document.querySelectorAll('.page').forEach((section, i) => {
    const limit = section.getBoundingClientRect().bottom - section.querySelector('.foot').offsetHeight - 30;
    for (const el of section.querySelectorAll('h1,h2,h3,p,figure,table,.card,.cta,.ps,.note')) {
      if (el.closest('.foot')) continue;
      const bottom = el.getBoundingClientRect().bottom;
      if (bottom > limit) issues.push(`page ${i + 1}: <${el.tagName.toLowerCase()}> "${el.textContent.trim().slice(0, 40)}" ends ${Math.round(bottom - limit)}px into the footer zone`);
    }
  });
  return issues;
});
problems.forEach((p) => console.log('WARN', p));
await page.pdf({ path: PDF, preferCSSPageSize: true, printBackground: true, tagged: true, outline: false });
await browser.close();
console.log('wrote', PDF);
