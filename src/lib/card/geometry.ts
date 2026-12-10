import { CARD_HEIGHT, CARD_WIDTH, type PhotoFit, type Point, type Rect, type Size } from '../../config/templates';

const DEFAULT_CANVAS: Size = { width: CARD_WIDTH, height: CARD_HEIGHT };
const PAN_UNITS_PER_PIXEL = 1024;

export type ImageGeometry = Readonly<Rect & { scale: number }>;

export type { PhotoFit };

function zoomFactor(zoom: number): number {
  return Number.isFinite(zoom) ? Math.max(1, zoom) : 1;
}

/**
 * The fit actually used for a card: the template's own `photoFit`, unless the user
 * asked to see the whole photo (no crop), which always means `contain`.
 */
export function effectivePhotoFit(templateFit: PhotoFit, showWholePhoto: boolean): PhotoFit {
  return showWholePhoto ? 'contain' : templateFit;
}

/**
 * Shared photo math for intrinsic image (iw, ih), viewport (x, y, vw, vh), zoom z and
 * offset (dx, dy). The ONE function preview CSS, drag bounds and the exporter agree on.
 */
export function photoGeometry(
  image: Readonly<{ width: number; height: number }>,
  viewport: Rect,
  zoom = 1,
  offset: Point = { x: 0, y: 0 },
  fit: PhotoFit = 'cover',
): ImageGeometry {
  if (image.width <= 0 || image.height <= 0 || viewport.width <= 0 || viewport.height <= 0) {
    throw new RangeError('Image and viewport dimensions must be positive.');
  }
  const sx = viewport.width / image.width;
  const sy = viewport.height / image.height;
  const baseScale = fit === 'contain' ? Math.min(sx, sy) : Math.max(sx, sy);
  const scale = baseScale * zoomFactor(zoom);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: viewport.x + (viewport.width - width) / 2 + offset.x,
    y: viewport.y + (viewport.height - height) / 2 + offset.y,
    width,
    height,
    scale,
  };
}

/** Cover variant, kept for callers and tests that want fill-and-crop explicitly. */
export function coverGeometry(
  image: Readonly<{ width: number; height: number }>,
  viewport: Rect,
  zoom = 1,
  offset: Point = { x: 0, y: 0 },
): ImageGeometry {
  return photoGeometry(image, viewport, zoom, offset, 'cover');
}

/** Scale that fits the active template's canvas into a preview box (never upscales). */
export function previewScale(width: number, height = Number.POSITIVE_INFINITY, canvas: Size = DEFAULT_CANVAS): number {
  if (!Number.isFinite(width) || width < 0) return 0;
  if (height !== Number.POSITIVE_INFINITY && (!Number.isFinite(height) || height < 0)) return 0;
  return Math.min(width / canvas.width, height / canvas.height, 1);
}

/**
 * Cover pans only within the extra margins created by zoom, keeping the default
 * framing fixed. Contain gets half the gap between the zoomed photo and the window
 * per axis: smaller, it moves inside the letterbox; larger, it pans without a gap.
 */
export function clampPhotoOffset(
  image: Readonly<{ width: number; height: number }>,
  viewport: Rect,
  zoom: number,
  offset: Point,
  fit: PhotoFit = 'cover',
): Point {
  const drawn = photoGeometry(image, viewport, zoom, undefined, fit);
  const base = photoGeometry(image, viewport, 1, undefined, fit);
  const slackX = fit === 'contain' ? Math.abs(viewport.width - drawn.width) / 2 : (drawn.width - base.width) / 2;
  const slackY = fit === 'contain' ? Math.abs(viewport.height - drawn.height) / 2 : (drawn.height - base.height) / 2;
  // Binary subpixels keep integer nudges reversible after a fractional drag.
  // Round the bounds inward so quantization cannot expose or clip an edge.
  const clampAxis = (value: number, slack: number) => {
    const bound = Math.floor(slack * PAN_UNITS_PER_PIXEL);
    const position = Math.round(value * PAN_UNITS_PER_PIXEL);
    if (bound === 0 || position === 0) return 0;
    return Math.min(bound, Math.max(-bound, position)) / PAN_UNITS_PER_PIXEL;
  };
  return { x: clampAxis(offset.x, slackX), y: clampAxis(offset.y, slackY) };
}

/** Draw a card photo using the same bounds as the editor's pan controls. */
export function framedPhotoGeometry(image: Size, viewport: Rect, zoom: number, offset: Point, fit: PhotoFit): ImageGeometry {
  return photoGeometry(image, viewport, zoom, clampPhotoOffset(image, viewport, zoom, offset, fit), fit);
}

/** Keep a box fully inside the active template's canvas. */
export function clampToCanvas(position: Point, size: Size, canvas: Size = DEFAULT_CANVAS): Point {
  return {
    x: Math.min(canvas.width - size.width, Math.max(0, position.x)),
    y: Math.min(canvas.height - size.height, Math.max(0, position.y)),
  };
}
