export type Language = 'bn' | 'en';
export type Point = Readonly<{ x: number; y: number }>;
export type Rect = Readonly<Point & { width: number; height: number }>;
export type Size = Readonly<{ width: number; height: number }>;

/** `cover` fills the photo window and crops; `contain` fits the whole photo, letterboxed. */
export type PhotoFit = 'contain' | 'cover';

/** Article cards are filled from a fetched URL; custom cards are written from scratch. */
export type CardMode = 'article' | 'custom';

/** Card layout and artwork share a 1080 × 1350 canvas. */
export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

/** Export, layout and artwork use the same 1080 × 1350 pixels at 1:1. */
export const EXPORT_WIDTH = CARD_WIDTH;
export const EXPORT_HEIGHT = CARD_HEIGHT;
export const EXPORT_SCALE = EXPORT_WIDTH / CARD_WIDTH;

/** Root domain; the QR target for custom cards, which have no reference article URL. */
export const SITE_URL = 'https://starnews.com.bd';

export type TemplateDefinition = Readonly<{
  id: string;
  label: string;
  /** Public asset path for the full-size template PNG. */
  src: string;
  /** Picker thumbnail: the artwork over the demo photo (built by scripts/thumbnails.mjs). */
  thumbnail: string;
  language: Language;
  mode: CardMode;
  /** Custom cards that cannot export until the user uploads their own photo. */
  requiresImage: boolean;
  canvas: Size;
  /** Transparent photo window in the artwork; null when the card has no photo. */
  photo: Rect | null;
  /**
   * How the photo fills its window by default. `cover` fills it edge to edge (the
   * reference cards) and crops overflow; `contain` shows the whole photo, letterboxed.
   * The editor's "Show whole photo" toggle forces `contain` on any template.
   */
  photoFit: PhotoFit;
  /** Date text sits beside the baked calendar icon; y is the text box top. */
  date: Readonly<Point & { width: number; fontSize: number }>;
  dateAlign: 'left' | 'center';
  dateColor: string;
  /** Category label drawn inside the baked (empty) yellow pill; null when there is no editable pill. */
  photoTag: Rect & Readonly<{ fontSize: number }> | null;
  /**
   * Photo-credit tag (সংগৃহীত, এআই ছবি, …): top-left of the tag box inside the photo,
   * placed in a corner clear of the headline, pill and footer. null when there is no photo.
   */
  photoCredit: Readonly<Point & { fontSize: number }> | null;
  titleRegion: Rect;
  title: Readonly<Point & { width: number; defaultFontSize: number; maxFontSize: number }>;
  titleColor: string;
  titleShadow: boolean;
  /** Colour for *highlighted* words; null renders highlights in titleColor (no emphasis). */
  highlightColor: string | null;
  /** White QR box aligned with the meta stack; null hides the QR for that card. */
  qr: (Rect & Readonly<{ inset: number }>) | null;
  /** Rows in the baked meta stack (url, date, "বিস্তারিত কমেন্টে"). */
  metaRows: 2 | 3;
  /** Ad variant of this card (see {@link AdVariant}); every template has one. */
  ad: AdVariant;
}>;

/**
 * Ad mode uses a separate 1080 × 1350 artwork with a white strip at the bottom.
 * Variants can override the default footer shift with measured positions.
 */
export type AdVariant = Readonly<{
  /** Public path of the ad artwork. */
  artwork: string;
  /** Strip height in layout px (the creative is fitted into full width × this). */
  stripHeight: number;
  /**
   * Boxes the ad artwork moved. `date`/`qr` here are absolute and replace the automatic
   * strip shift — only for ad artworks whose footer did not move by exactly the strip.
   */
  layout: Partial<Pick<TemplateDefinition, 'photo' | 'photoTag' | 'photoCredit' | 'titleRegion' | 'title' | 'date' | 'qr'>>;
}>;

// Layout coordinates map 1:1 to pixels in the 1080 × 1350 PNGs.
const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
const canvas: Size = { width: CARD_WIDTH, height: CARD_HEIGHT };
const photoWindow = (top: number, bottom: number) => rect(0, top, CARD_WIDTH, bottom - top);

const HIGHLIGHT_YELLOW = '#FFF200';
const WHITE = '#FFFFFF';
const BLACK = '#000000';

// Centre the 23 px date line alongside the baked calendar icon.
const dateLeft = (iconCenter: number, textX = 80) => ({ x: textX, y: iconCenter - 12, width: 203, fontSize: 20 });

export const TITLE_FONT_MIN = 30;
export const TITLE_FONT_MAX = 120;
export const TITLE_FONT_DEFAULT = 75;

const title = (x: number, y: number, width: number) => ({
  x,
  y,
  width,
  defaultFontSize: TITLE_FONT_DEFAULT,
  maxFontSize: TITLE_FONT_MAX,
});

/** One headline policy for every normal/ad layout: unchanged side margins,
 * and the full measured vertical band clear of protected artwork. */
const headlineRegion = (top: number, bottom: number): Rect => rect(48, top, CARD_WIDTH - 96, bottom - top);

// Align the QR with the meta rows, in the open space to the right of the logo.
const qrAt = (stackCenter: number) => ({ ...rect(950, stackCenter - 44, 88, 88), inset: 7 });
const pillAt = (x: number, y: number, width: number, height: number) => ({ ...rect(x, y, width, height), fontSize: 30 });
const creditAt = (y: number) => ({ x: 22, y, fontSize: 19 });
// The credit box is 35 px tall with padding. Leave 16 px below it.
const creditAbove = (bottom: number) => creditAt(bottom - 51);

/** The ad strip occupies rows 1185–1349 in layout and artwork pixels. */
export const AD_STRIP_HEIGHT = 165;
/** Recommended ad creative size in export pixels. */
export const AD_CREATIVE_SIZE: Size = { width: EXPORT_WIDTH, height: Math.round(AD_STRIP_HEIGHT * EXPORT_SCALE) };
const adVariant = (artwork: string, layout: AdVariant['layout'] = {}): AdVariant => ({
  artwork,
  stripHeight: AD_STRIP_HEIGHT,
  layout,
});

export const templates: readonly TemplateDefinition[] = [
  {
    id: 'common-card',
    label: 'Photo on top',
    src: '/templates/common-card.png',
    thumbnail: '/templates/thumbs/common-card.webp',
    language: 'bn',
    mode: 'article',
    requiresImage: false,
    canvas,
    photo: photoWindow(0, 650),
    photoFit: 'cover',
    date: dateLeft(1275),
    dateAlign: 'left',
    dateColor: WHITE,
    photoTag: pillAt(461, 626, 159, 49),
    photoCredit: creditAbove(626),
    titleRegion: headlineRegion(696, 1180),
    title: title(60, 720, 960),
    titleColor: WHITE,
    titleShadow: false,
    highlightColor: HIGHLIGHT_YELLOW,
    qr: qrAt(1273),
    metaRows: 3,
    ad: adVariant('/templates/ad-common-card.png', {
      photo: photoWindow(0, 627),
      date: dateLeft(1132),
      photoTag: pillAt(461, 602, 159, 49),
      photoCredit: creditAbove(602),
      titleRegion: headlineRegion(668, 1050),
      title: title(60, 686, 960),
      qr: qrAt(1130),
    }),
  },
  {
    id: 'common-card-without-details',
    label: 'Photo on top (no category)',
    src: '/templates/common-card-without-details.png',
    thumbnail: '/templates/thumbs/common-card-without-details.webp',
    language: 'bn',
    mode: 'article',
    requiresImage: false,
    canvas,
    photo: photoWindow(0, 650),
    photoFit: 'cover',
    date: dateLeft(1275),
    dateAlign: 'left',
    dateColor: WHITE,
    photoTag: null,
    photoCredit: creditAbove(650),
    titleRegion: headlineRegion(670, 1180),
    title: title(60, 700, 960),
    titleColor: WHITE,
    titleShadow: false,
    highlightColor: HIGHLIGHT_YELLOW,
    qr: qrAt(1258),
    metaRows: 2,
    ad: adVariant('/templates/ad-common-card-without-details.png', {
      photo: photoWindow(0, 653),
      date: dateLeft(1132),
      photoCredit: creditAbove(653),
      titleRegion: headlineRegion(671, 958),
      title: title(60, 691, 960),
      qr: qrAt(1130),
    }),
  },
  {
    id: 'common-card-bottom',
    label: 'Photo at bottom',
    src: '/templates/common-card-bottom.png',
    thumbnail: '/templates/thumbs/common-card-bottom.webp',
    language: 'bn',
    mode: 'article',
    requiresImage: false,
    canvas,
    photo: photoWindow(540, 1190),
    photoFit: 'cover',
    date: dateLeft(1275),
    dateAlign: 'left',
    dateColor: WHITE,
    photoTag: pillAt(460, 95, 160, 49),
    photoCredit: creditAbove(1190),
    titleRegion: headlineRegion(160, 522),
    title: title(60, 181, 960),
    titleColor: WHITE,
    titleShadow: false,
    highlightColor: HIGHLIGHT_YELLOW,
    qr: qrAt(1273),
    metaRows: 3,
    ad: adVariant('/templates/ad-common-card-bottom.png', {
      // The gradient over the photo ends at row 1062.
      photo: photoWindow(429, 1062),
      date: dateLeft(1132),
      photoTag: pillAt(460, 44, 159, 48),
      photoCredit: creditAbove(1062),
      titleRegion: headlineRegion(105, 417),
      title: title(60, 115, 960),
      qr: qrAt(1130),
    }),
  },
  {
    id: 'special-card-top',
    label: 'Full photo, headline on top',
    src: '/templates/special-card-top.png',
    thumbnail: '/templates/thumbs/special-card-top.webp',
    language: 'bn',
    mode: 'article',
    requiresImage: false,
    canvas,
    photo: photoWindow(0, CARD_HEIGHT),
    photoFit: 'cover',
    date: dateLeft(1275),
    dateAlign: 'left',
    dateColor: WHITE,
    photoTag: null,
    photoCredit: creditAbove(1224),
    titleRegion: headlineRegion(58, 580),
    title: title(60, 80, 960),
    titleColor: WHITE,
    titleShadow: true,
    highlightColor: HIGHLIGHT_YELLOW,
    qr: qrAt(1273),
    metaRows: 3,
    ad: adVariant('/templates/ad-special-card-top.png', {
      photo: photoWindow(0, 1185),
      date: dateLeft(1133),
      photoCredit: creditAbove(1088),
      qr: qrAt(1131),
    }),
  },
  {
    id: 'special-card-bottom',
    label: 'Full photo, headline at bottom',
    src: '/templates/special-card-bottom.png',
    thumbnail: '/templates/thumbs/special-card-bottom.webp',
    language: 'bn',
    mode: 'article',
    requiresImage: false,
    canvas,
    photo: photoWindow(0, CARD_HEIGHT),
    photoFit: 'cover',
    date: dateLeft(1285),
    dateAlign: 'left',
    dateColor: WHITE,
    photoTag: null,
    photoCredit: creditAt(22),
    titleRegion: headlineRegion(765, 1235),
    title: title(60, 927, 960),
    titleColor: WHITE,
    titleShadow: true,
    highlightColor: HIGHLIGHT_YELLOW,
    qr: qrAt(1283),
    metaRows: 3,
    ad: adVariant('/templates/ad-special-card-bottom.png', {
      photo: photoWindow(0, 1185),
      date: dateLeft(1130),
      titleRegion: headlineRegion(630, 1081),
      title: title(60, 778, 960),
      qr: qrAt(1128),
    }),
  },
  {
    id: 'just-in',
    label: 'Just In',
    src: '/templates/just-in.png',
    thumbnail: '/templates/thumbs/just-in.webp',
    language: 'bn',
    mode: 'custom',
    requiresImage: true,
    canvas,
    photo: photoWindow(0, 847),
    photoFit: 'cover',
    date: dateLeft(1304, 69),
    dateAlign: 'left',
    dateColor: WHITE,
    photoTag: null,
    photoCredit: creditAbove(826),
    titleRegion: headlineRegion(875, 1248),
    title: title(60, 899, 960),
    titleColor: WHITE,
    titleShadow: false,
    highlightColor: null,
    qr: qrAt(1286),
    metaRows: 2,
    ad: adVariant('/templates/ad-just-in.png', {
      // Include the gradient up to the red panel.
      photo: photoWindow(0, 715),
      date: dateLeft(1155),
      photoCredit: creditAbove(694),
      titleRegion: headlineRegion(744, 1073),
      title: title(60, 755, 960),
      // Leave clearance above the ad strip where the date sits lower on this artwork.
      qr: qrAt(1125),
    }),
  },
  {
    id: 'breaking-news',
    label: 'Breaking News',
    src: '/templates/breaking_news.png',
    thumbnail: '/templates/thumbs/breaking_news.webp',
    language: 'bn',
    mode: 'custom',
    requiresImage: false,
    canvas,
    photo: null,
    photoFit: 'cover', // no photo window; unused
    date: dateLeft(1287),
    dateAlign: 'left',
    dateColor: BLACK,
    photoTag: null,
    photoCredit: null,
    // Use the open vertical space, keeping 64px at the top and clearance
    // above the baked Breaking News lettering (which begins around y=923).
    titleRegion: headlineRegion(64, 898),
    title: title(60, 521, 960),
    titleColor: BLACK,
    titleShadow: false,
    highlightColor: null,
    qr: qrAt(1270),
    metaRows: 2,
    ad: adVariant('/templates/ad-breaking-news.png', {
      date: dateLeft(1145),
      // The ad artwork's baked lettering starts around y=826.
      titleRegion: headlineRegion(64, 805),
      title: title(60, 430, 960),
      qr: qrAt(1127),
    }),
  },
];

export const defaultTemplate = templates[0]!;

export function getTemplate(id: string): TemplateDefinition {
  return templates.find((t) => t.id === id) ?? defaultTemplate;
}

/**
 * The template as it is drawn: with ad mode on, the ad artwork, its re-measured boxes, and
 * the default footer shift. Preview, bounds and export use the resolved template.
 */
export function resolveTemplate(template: TemplateDefinition, adVisible: boolean): TemplateDefinition {
  if (!adVisible) return template;
  const { artwork, stripHeight, layout } = template.ad;
  return {
    ...template,
    ...layout,
    src: artwork,
    date: layout.date ?? { ...template.date, y: template.date.y - stripHeight },
    qr: layout.qr !== undefined ? layout.qr : template.qr && { ...template.qr, y: template.qr.y - stripHeight },
  };
}

/** The ad strip: full card width × stripHeight, flush with the card bottom (layout px). */
export function adSlot(template: TemplateDefinition): Rect {
  const { stripHeight } = template.ad;
  return { x: 0, y: template.canvas.height - stripHeight, width: template.canvas.width, height: stripHeight };
}

export function templatesForMode(mode: CardMode): readonly TemplateDefinition[] {
  return templates.filter((t) => t.mode === mode);
}
