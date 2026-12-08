/*
 * Share links for apps that take no image through a URL. Facebook's sharer
 * takes only a link (no text); WhatsApp takes text; Messenger takes a link.
 * Only the Web Share API can send the card file itself, so that stays in the panel.
 */

/** Caption plus the short link, with the link added once. */
export function shareText(caption: string, link: string) {
  const text = caption.trim();
  if (!link || text.includes(link)) return text;
  return text ? `${text}\n\n${link}` : link;
}

export function whatsappShareUrl(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function facebookShareUrl(link: string) {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`;
}

function withQuery(base: string, params: Record<string, string>) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) if (value.trim()) url.searchParams.set(key, value.trim());
  return url.href;
}

/** Telegram and X show the link as a preview below the text, so pass them apart. */
export function telegramShareUrl(link: string, caption: string) {
  return withQuery('https://t.me/share/url', { url: link, text: caption });
}

export function xShareUrl(link: string, caption: string) {
  return withQuery('https://x.com/intent/post', { text: caption, url: link });
}

/** Desktop Messenger needs the Meta App ID; without it there is no desktop link. */
export function messengerShareUrl(link: string, appId: string, mobile: boolean) {
  if (mobile) return `fb-messenger://share/?link=${encodeURIComponent(link)}`;
  if (!appId) return null;
  const url = new URL('https://www.facebook.com/dialog/send');
  url.search = new URLSearchParams({ app_id: appId, link, redirect_uri: link }).toString();
  return url.href;
}
