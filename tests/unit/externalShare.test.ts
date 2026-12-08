import { describe, expect, it } from 'vitest';
import { facebookShareUrl, messengerShareUrl, shareText, telegramShareUrl, whatsappShareUrl, xShareUrl } from '../../src/lib/share/externalShare';

const link = 'https://starnews.com.bd/national/30768';
const caption = 'ভারতের ভারপ্রাপ্ত হাইকমিশনারকে তলব\nব্যাখ্যা চাওয়া হয়েছে';

describe('external share links', () => {
  it('appends the short link to the caption once', () => {
    expect(shareText(caption, link)).toBe(`${caption}\n\n${link}`);
    expect(shareText(`  ${caption}\n${link}  `, link)).toBe(`${caption}\n${link}`);
    expect(shareText('   ', link)).toBe(link);
    expect(shareText(caption, '')).toBe(caption);
  });

  it('encodes Bengali text and new lines for WhatsApp', () => {
    const url = new URL(whatsappShareUrl(shareText(caption, link)));
    expect(url.origin + url.pathname).toBe('https://wa.me/');
    expect(url.searchParams.get('text')).toBe(`${caption}\n\n${link}`);
  });

  it('gives Facebook only the link, because sharer.php ignores text', () => {
    const url = new URL(facebookShareUrl(link));
    expect(url.href.startsWith('https://www.facebook.com/sharer/sharer.php?')).toBe(true);
    expect([...url.searchParams]).toEqual([['u', link]]);
  });

  it('sends the caption and link separately to Telegram and X', () => {
    const telegram = new URL(telegramShareUrl(link, caption));
    expect(telegram.origin + telegram.pathname).toBe('https://t.me/share/url');
    expect(Object.fromEntries(telegram.searchParams)).toEqual({ url: link, text: caption });
    const x = new URL(xShareUrl(link, caption));
    expect(x.origin + x.pathname).toBe('https://x.com/intent/post');
    expect(Object.fromEntries(x.searchParams)).toEqual({ text: caption, url: link });
    expect([...new URL(telegramShareUrl(link, '  ')).searchParams.keys()]).toEqual(['url']);
  });

  it('uses the Messenger app on phones and the send dialog on desktop', () => {
    expect(messengerShareUrl(link, '', true)).toBe(`fb-messenger://share/?link=${encodeURIComponent(link)}`);
    const desktop = new URL(messengerShareUrl(link, '1751263832631098', false)!);
    expect(desktop.origin + desktop.pathname).toBe('https://www.facebook.com/dialog/send');
    expect(Object.fromEntries(desktop.searchParams)).toEqual({ app_id: '1751263832631098', link, redirect_uri: link });
    expect(messengerShareUrl(link, '', false)).toBeNull();
  });
});
