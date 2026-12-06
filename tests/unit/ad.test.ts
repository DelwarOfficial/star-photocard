import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AD_CREATIVE_SIZE, AD_STRIP_HEIGHT, adSlot, CARD_HEIGHT, CARD_WIDTH, EXPORT_SCALE, resolveTemplate, templates } from '../../src/config/templates';
import { adCreativeStyle, adSlotStyle } from '../../src/lib/card/layerStyles';
import { cardReducer } from '../../src/lib/card/reducer';
import { createCardState, layoutDefaults } from '../../src/lib/card/types';

// Exact-case listing: existsSync is case-insensitive on Windows/macOS, but the Workers asset server is not.
const TEMPLATE_FILES = readdirSync(fileURLToPath(new URL('../../public/templates', import.meta.url)));
const THUMB_FILES = readdirSync(fileURLToPath(new URL('../../public/templates/thumbs', import.meta.url)));
const served = (path: string) =>
  path.startsWith('/templates/thumbs/')
    ? THUMB_FILES.includes(path.replace('/templates/thumbs/', ''))
    : TEMPLATE_FILES.includes(path.replace('/templates/', ''));

const AD = { src: 'blob:ad', width: AD_CREATIVE_SIZE.width, height: AD_CREATIVE_SIZE.height };

describe('ad registry', () => {
  it('every template has an existing ad artwork and the one strip height', () => {
    expect(templates).toHaveLength(7);
    for (const t of templates) {
      for (const path of [t.src, t.thumbnail, t.ad.artwork]) expect(served(path), `${path} (exact case)`).toBe(true);
      expect(t.ad.stripHeight).toBe(AD_STRIP_HEIGHT);
    }
  });

  it('the strip is 165 layout px = the recommended 1080 × 165 creative at export', () => {
    expect(AD_STRIP_HEIGHT).toBe(165);
    expect(AD_CREATIVE_SIZE.height).toBe(165);
    expect(AD_CREATIVE_SIZE.height).toBe(AD_STRIP_HEIGHT * EXPORT_SCALE);
    expect(AD_CREATIVE_SIZE.width).toBe(CARD_WIDTH * EXPORT_SCALE);
  });

  it('ad mode swaps artwork and uses footer overrides or the strip shift', () => {
    for (const t of templates) {
      expect(resolveTemplate(t, false)).toBe(t);
      const ad = resolveTemplate(t, true);
      expect(ad.src).toBe(t.ad.artwork);
      expect(ad.canvas).toEqual(t.canvas);
      // Automatic shift unless that ad artwork's footer moved differently (explicit override).
      if (t.ad.layout.date) expect(ad.date).toEqual(t.ad.layout.date);
      else expect(ad.date).toEqual({ ...t.date, y: t.date.y - t.ad.stripHeight });
      if (t.ad.layout.qr !== undefined) expect(ad.qr).toEqual(t.ad.layout.qr);
      else if (t.qr) expect(ad.qr).toEqual({ ...t.qr, y: t.qr.y - t.ad.stripHeight });
    }
  });

  it('ad layouts keep every box above the strip', () => {
    for (const t of templates) {
      const ad = resolveTemplate(t, true);
      const slot = adSlot(ad);
      expect(slot).toEqual({ x: 0, y: CARD_HEIGHT - AD_STRIP_HEIGHT, width: CARD_WIDTH, height: AD_STRIP_HEIGHT });
      const boxes = [ad.titleRegion, ad.photo, ad.photoTag, ad.qr].filter((b) => b !== null);
      for (const b of boxes) expect(b.y + b.height, t.id).toBeLessThanOrEqual(slot.y + 1);
      expect(ad.date.y + ad.date.fontSize * 1.15).toBeLessThanOrEqual(slot.y);
      if (ad.qr) expect(slot.y - (ad.qr.y + ad.qr.height), t.id).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('ad creative fit', () => {
  it('the slot paints above the artwork (z 5) and below the text layers (10+)', () => {
    const z = adSlotStyle(templates[0]!).zIndex as number;
    expect(z).toBeGreaterThan(5);
    expect(z).toBeLessThan(10);
  });
  const slot = adSlot(templates[0]!);
  it('a 1080 × 165 creative fills the strip edge to edge', () => {
    const s = adCreativeStyle(templates[0]!, AD);
    expect(Math.abs((s.left as number))).toBeLessThan(0.5);
    expect(Math.abs((s.top as number))).toBeLessThan(0.5);
    expect(Math.abs((s.width as number) - slot.width)).toBeLessThan(0.5);
    expect(Math.abs((s.height as number) - slot.height)).toBeLessThan(0.5);
  });
  it('other ratios are contained, centred and letterboxed — never cropped', () => {
    const tall = adCreativeStyle(templates[0]!, { src: 'x', width: 400, height: 400 });
    expect(tall).toMatchObject({ top: 0, width: slot.height, height: slot.height, left: (slot.width - slot.height) / 2 });
    const wide = adCreativeStyle(templates[0]!, { src: 'x', width: 4000, height: 100 });
    expect(wide).toMatchObject({ left: 0, width: slot.width });
    expect((wide.top as number) * 2 + (wide.height as number)).toBeCloseTo(slot.height);
  });
});

describe('ad state', () => {
  it('cannot turn on without a creative', () => {
    const s = createCardState('x');
    expect(cardReducer(s, { type: 'SET_AD_VISIBLE', visible: true })).toBe(s);
  });

  it('a creative turns ad mode on and keeps the QR nudge relative to the active footer', () => {
    const t = templates[0]!;
    let s = cardReducer(createCardState('x'), { type: 'SET_QR_POSITION', position: { x: t.qr!.x + 5, y: t.qr!.y + 7 } });
    s = cardReducer(s, { type: 'SET_AD_IMAGE', image: AD });
    expect(s.adVisible).toBe(true);
    expect(s.adImage).toEqual(AD);
    const ad = resolveTemplate(t, true);
    expect(s.qrPosition).toEqual({ x: ad.qr!.x + 5, y: ad.qr!.y + 7 });
    expect(s.titlePosition).toEqual(layoutDefaults(resolveTemplate(t, true)).titlePosition);

    const off = cardReducer(s, { type: 'SET_AD_VISIBLE', visible: false });
    expect(off.qrPosition).toEqual({ x: t.qr!.x + 5, y: t.qr!.y + 7 });
    expect(off.adImage).toEqual(AD); // kept, so toggling back on needs no re-upload
    expect(cardReducer(off, { type: 'SET_AD_VISIBLE', visible: true }).adVisible).toBe(true);

    const reset = cardReducer(s, { type: 'FULL_RESET', date: 'x', templateId: t.id });
    expect(reset).toMatchObject({ adVisible: false, adImage: null });
    expect(reset.qrPosition).toEqual({ x: t.qr!.x, y: t.qr!.y });
  });

  it('switching templates and resetting layout use the ad layout while ad mode is on', () => {
    let s = cardReducer(createCardState('x'), { type: 'SET_AD_IMAGE', image: AD });
    for (const t of templates) {
      s = cardReducer(s, { type: 'SWITCH_TEMPLATE', templateId: t.id });
      expect(s).toMatchObject(layoutDefaults(resolveTemplate(t, true)));
      expect(cardReducer(s, { type: 'RESET_LAYOUT' })).toMatchObject(layoutDefaults(resolveTemplate(t, true)));
    }
  });
});

describe('headline layout', () => {
  it('every template (and its ad variant) defaults to 75px in a wide box inside its safe region', () => {
    for (const t of templates) {
      for (const v of [resolveTemplate(t, false), resolveTemplate(t, true)]) {
        expect(v.title.defaultFontSize).toBe(75);
        const r = v.titleRegion;
        expect(v.title.x).toBeGreaterThanOrEqual(r.x);
        expect(v.title.x + v.title.width).toBeLessThanOrEqual(r.x + r.width);
        // Wide: ≤ 70 layout px side margins, but never touching the card edge.
        expect(v.title.x).toBeGreaterThan(30);
        expect(v.title.x).toBeLessThanOrEqual(70);
        // The shorter no-category ad panel fits two 75 px lines at line-height 1.3.
        const lines = v.id === 'common-card-without-details' && v.src.includes('/ad-') ? 2 : 3;
        expect(r.y + r.height - v.title.y, v.id).toBeGreaterThanOrEqual(lines * 75 * 1.3);
      }
    }
  });
});

describe('measured artwork geometry', () => {
  it.each([
    ['common-card', [0, 650, 461, 626, 159, 49, 80, 1263, 1229], [0, 627, 461, 602, 159, 49, 80, 1120, 1086]],
    ['common-card-without-details', [0, 650, 80, 1263, 1214], [0, 653, 80, 1120, 1086]],
    ['common-card-bottom', [540, 1190, 460, 95, 160, 49, 80, 1263, 1229], [429, 1062, 460, 44, 159, 48, 80, 1120, 1086]],
    ['special-card-top', [0, 1350, 80, 1263, 1229], [0, 1185, 80, 1121, 1087]],
    ['special-card-bottom', [0, 1350, 80, 1273, 1239], [0, 1185, 80, 1118, 1084]],
    ['just-in', [0, 847, 69, 1292, 1242], [0, 715, 80, 1143, 1081]],
    ['breaking-news', [80, 1275, 1226], [80, 1133, 1083]],
  ])('%s follows the photo window, pill and footer in both artworks', (id, base, ad) => {
    const template = templates.find((t) => t.id === id)!;
    for (const [variant, expected] of [[template, base], [resolveTemplate(template, true), ad]] as const) {
      const { photo, photoTag, date, qr } = variant;
      expect([
        ...(photo ? [photo.y, photo.y + photo.height] : []),
        ...(photoTag ? [photoTag.x, photoTag.y, photoTag.width, photoTag.height] : []),
        date.x, date.y, qr?.y,
      ]).toEqual(expected);
    }
  });
});
