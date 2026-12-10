// Checks the live article fetch once (read-only; nothing is posted).
import { chromium } from '@playwright/test';
const BASE = process.argv[2] ?? 'https://star-news-photocard-staging.starnewsdigital1.workers.dev/';
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(BASE);
await page.locator('astro-island:not([ssr])').waitFor({ state: 'attached' });
await page.getByLabel('Star News article link').fill('https://starnews.com.bd/national/30768/acting-high-commissioner-of-india-summoned-and-asked-for-an-explanation.html');
await page.getByRole('button', { name: 'Generate', exact: true }).click();
await page.getByRole('status').filter({ hasText: /Card ready|couldn/ }).waitFor({ timeout: 30000 });
console.log('status:', await page.getByRole('status').first().innerText());
console.log('headline filled:', (await page.getByLabel('Headline', { exact: true }).inputValue()).length > 0);
console.log('category:', await page.getByLabel('Category (yellow label)', { exact: true }).inputValue());
console.log('date:', await page.getByLabel('Date', { exact: true }).inputValue());
console.log('photo source:', await page.getByText(/^Photo source:/).innerText());
console.log('download enabled:', await page.getByRole('button', { name: 'Download PNG' }).isEnabled());
console.log('whatsapp href:', await page.getByRole('link', { name: /WhatsApp/ }).getAttribute('href'));
await browser.close();
