import html2canvas from 'html2canvas';
import { EXPORT_SCALE, getTemplate, resolveTemplate } from '../../config/templates';
import { titleFits } from './titleBounds';
import { CARD_TEXT_WEIGHT, cardFontFamily } from './layerStyles';
import { decodeImage, waitForFonts, type CardRenderer, type ExportSnapshot } from './renderer';

/** Export the frozen preview DOM at native resolution. No second layout or layer stack. */
export class Html2CanvasRenderer implements CardRenderer {
  readonly name = 'html2canvas';

  async render(snapshot: ExportSnapshot): Promise<Blob> {
    const template = resolveTemplate(getTemplate(snapshot.state.templateId), snapshot.state.adVisible);
    try {
      await document.fonts.load(`${CARD_TEXT_WEIGHT} 60px ${cardFontFamily(snapshot.state.language)}`);
    } catch { /* fonts.ready below still waits for available fonts. */ }
    await waitForFonts();

    // Validate the exact assets frozen in the preview; never substitute a photo.
    await Promise.all([...snapshot.cardElement.querySelectorAll<HTMLImageElement>('img')].map(async image => {
      try { await decodeImage(image.src); }
      catch {
        const code = image.classList.contains('card-template') ? 'TEMPLATE_UNAVAILABLE'
          : image.classList.contains('photo') ? 'PHOTO_UNAVAILABLE'
          : image.closest('.card-ad') ? 'AD_UNAVAILABLE' : 'QR_UNAVAILABLE';
        throw new Error(code);
      }
    }));

    const { width, height } = template.canvas;
    const container = document.createElement('div');
    container.setAttribute('aria-hidden', 'true');
    container.style.cssText = `position:fixed;left:-9999px;top:0;width:${width}px;height:${height}px;overflow:hidden;background:#fff;`;
    const card = snapshot.cardElement;
    // Zoom and entry animation belong to the editor, not the card artwork.
    card.classList.remove('card-enter');
    Object.assign(card.style, { width: `${width}px`, height: `${height}px`, transform: 'none', animation: 'none' });
    for (const layer of card.querySelectorAll<HTMLElement>('.drag-layer')) {
      layer.removeAttribute('tabindex');
      layer.style.outline = 'none';
    }
    container.appendChild(card);
    try {
      document.body.appendChild(container);
      await Promise.all([...card.querySelectorAll<HTMLImageElement>('img')].map(image => image.decode()));
      const title = card.querySelector<HTMLElement>('.card-title');
      if (!title || !titleFits(title, snapshot.state.titlePosition, template.titleRegion)) throw new Error('HEADLINE_OVERFLOW');
      const canvas = await html2canvas(card, {
        backgroundColor: '#ffffff', scale: EXPORT_SCALE,
        useCORS: true, allowTaint: false,
        width, height, windowWidth: window.innerWidth, windowHeight: window.innerHeight,
      });
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('EXPORT_FAILED');
      return blob;
    } finally { container.remove(); }
  }
}

export const defaultRenderer = new Html2CanvasRenderer();
