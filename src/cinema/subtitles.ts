export type SubtitleHorizontalAlignment = 'center';
export type SubtitleVerticalAnchor = 'top' | 'bottom';

export const VERTICAL_916_REF_WIDTH = 1080;
export const VERTICAL_916_REF_HEIGHT = 1920;

export const VERTICAL_SUBTITLE_X_FRAC = 0.5;
export const VERTICAL_SUBTITLE_Y_FRAC = 0.14;
export const VERTICAL_SUBTITLE_MAX_WIDTH_FRAC = 0.84;
export const VERTICAL_SUBTITLE_MARGIN_X_FRAC = 0.08;
export const VERTICAL_SUBTITLE_MAX_LINES = 2;

/**
 * Top band reserved exclusively for 9:16 vertical subtitles (14% anchor + 2 lines + outline/shadow + cushion).
 * Converted to Three.js NDC Y (+1 = top edge, -1 = bottom edge):
 * ndcY = 1 - 2 * 0.255 = +0.49
 */
export const VERTICAL_SUBTITLE_RESERVED_TOP_FRAC = 0.255;
export const VERTICAL_SUBTITLE_SAFE_MAX_NDC_Y = 1 - 2 * VERTICAL_SUBTITLE_RESERVED_TOP_FRAC;

export interface VerticalSubtitleLayout {
  isVertical916: true;
  width: number;
  height: number;
  x: number;
  y: number;
  maxWidth: number;
  marginLeft: number;
  marginRight: number;
  horizontalAlignment: SubtitleHorizontalAlignment;
  verticalAnchor: 'top';
  maxLines: number;
  fontSize: number;
  lineHeight: number;
  fontWeight: number;
  fontFamily: string;
  textColor: string;
  outlineColor: string;
  outlineWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetY: number;
}

export interface HorizontalSubtitleLayout {
  isVertical916: false;
  width: number;
  height: number;
  horizontalAlignment: SubtitleHorizontalAlignment;
  verticalAnchor: 'bottom';
  maxLines: number;
}

export type SubtitleLayoutSpec = VerticalSubtitleLayout | HorizontalSubtitleLayout;

export interface SubtitleRenderInput {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  spokenText: string;
  speaker: string;
  chapterTitle: string;
  shotProgress: number;
}

export interface SubtitleCueResolution {
  layout: VerticalSubtitleLayout;
  lines: string[];
  pages: string[][];
  pageIndex: number;
  totalPages: number;
}

/**
 * Determines 9:16 vertical aspect strictly from output video dimensions (width × height),
 * never from preview window dimensions.
 */
export function isVertical916Output(width: number, height: number): boolean {
  if (!(width > 0 && height > 0)) return false;
  return width / height <= 0.65;
}

export function computeSubtitleLayout(width: number, height: number): SubtitleLayoutSpec {
  if (!isVertical916Output(width, height)) {
    return {
      isVertical916: false,
      width,
      height,
      horizontalAlignment: 'center',
      verticalAnchor: 'bottom',
      maxLines: 2,
    };
  }

  const fontSize = Math.max(13, Math.round(width * 0.041));
  const lineHeight = Math.round(fontSize * 1.28);
  const x = width * VERTICAL_SUBTITLE_X_FRAC;
  const y = height * VERTICAL_SUBTITLE_Y_FRAC;
  const maxWidth = width * VERTICAL_SUBTITLE_MAX_WIDTH_FRAC;
  const marginLeft = width * VERTICAL_SUBTITLE_MARGIN_X_FRAC;
  const marginRight = width * VERTICAL_SUBTITLE_MARGIN_X_FRAC;

  return {
    isVertical916: true,
    width,
    height,
    x,
    y,
    maxWidth,
    marginLeft,
    marginRight,
    horizontalAlignment: 'center',
    verticalAnchor: 'top',
    maxLines: VERTICAL_SUBTITLE_MAX_LINES,
    fontSize,
    lineHeight,
    fontWeight: 600,
    fontFamily: '"Plus Jakarta Sans", sans-serif',
    textColor: '#FFFFFF',
    outlineColor: 'rgba(7, 8, 12, 0.94)',
    outlineWidth: Math.max(2, Math.round(fontSize * 0.13)),
    shadowColor: 'rgba(0, 0, 0, 0.82)',
    shadowBlur: Math.max(4, Math.round(fontSize * 0.28)),
    shadowOffsetY: Math.max(1, Math.round(fontSize * 0.07)),
  };
}

function splitWordToFit(
  word: string,
  maxWidth: number,
  measureText: (s: string) => number
): string[] {
  if (measureText(word) <= maxWidth || word.length <= 1) return [word];
  const parts: string[] = [];
  let current = '';
  for (const ch of word) {
    const candidate = current + ch;
    if (current && measureText(candidate) > maxWidth) {
      parts.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Wraps text across as many lines as needed so zero words are cut off or overflow maxWidth,
 * then paginates into timed chunks of at most `maxLines` (2) simultaneous lines.
 */
export function wrapAllSubtitleLines(
  text: string,
  maxWidth: number,
  measureText: (s: string) => number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const tokens: string[] = [];
  for (const w of words) {
    if (measureText(w) > maxWidth) {
      tokens.push(...splitWordToFit(w, maxWidth, measureText));
    } else {
      tokens.push(w);
    }
  }

  const lines: string[] = [];
  let cur = '';
  for (const tok of tokens) {
    const cand = cur ? `${cur} ${tok}` : tok;
    if (!cur || measureText(cand) <= maxWidth) {
      cur = cand;
    } else {
      lines.push(cur);
      cur = tok;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function paginateSubtitleLines(lines: string[], maxLines = VERTICAL_SUBTITLE_MAX_LINES): string[][] {
  if (lines.length === 0) return [];
  const cap = Math.max(1, maxLines);
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += cap) {
    pages.push(lines.slice(i, i + cap));
  }
  return pages;
}

export function selectSynchronizedSubtitlePageIndex(pages: string[][], shotProgress: number): number {
  if (pages.length <= 1) return 0;
  const clamped = Math.min(0.999999, Math.max(0, Number.isFinite(shotProgress) ? shotProgress : 0));
  const weights = pages.map((page) => Math.max(14, page.join(' ').trim().length));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) return 0;

  let accum = 0;
  for (let i = 0; i < weights.length; i++) {
    accum += weights[i] / totalWeight;
    if (clamped < accum) return i;
  }
  return pages.length - 1;
}

export function resolveVerticalSubtitleCue(params: {
  text: string;
  width: number;
  height: number;
  progress: number;
  measureText: (s: string) => number;
}): SubtitleCueResolution {
  const layoutSpec = computeSubtitleLayout(params.width, params.height);
  const layout: VerticalSubtitleLayout = layoutSpec.isVertical916
    ? layoutSpec
    : (computeSubtitleLayout(VERTICAL_916_REF_WIDTH, VERTICAL_916_REF_HEIGHT) as VerticalSubtitleLayout);

  const wrapBudget = layout.maxWidth * 0.96;
  const allLines = wrapAllSubtitleLines(params.text, wrapBudget, params.measureText);
  const pages = paginateSubtitleLines(allLines, layout.maxLines);
  const pageIndex = selectSynchronizedSubtitlePageIndex(pages, params.progress);
  const lines = pages[pageIndex] ?? [];

  return {
    layout,
    lines,
    pages,
    pageIndex,
    totalPages: pages.length,
  };
}

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;

function getBrowserTextMeasurer(font: string): (s: string) => number {
  if (typeof document !== 'undefined') {
    if (!sharedMeasureCtx) {
      const c = document.createElement('canvas');
      sharedMeasureCtx = c.getContext('2d');
    }
    if (sharedMeasureCtx) {
      sharedMeasureCtx.font = font;
      return (s: string) => sharedMeasureCtx!.measureText(s).width;
    }
  }
  // Headless / Node deterministic fallback proportional to 44px reference font
  const fontSizeMatch = font.match(/(\d+(?:\.\d+)?)px/);
  const px = fontSizeMatch ? Number(fontSizeMatch[1]) : 44;
  return (s: string) => s.length * px * 0.54;
}

export function resolveVerticalPreviewSubtitle(
  spokenText: string,
  shotProgress: number
): SubtitleCueResolution {
  const refLayout = computeSubtitleLayout(
    VERTICAL_916_REF_WIDTH,
    VERTICAL_916_REF_HEIGHT
  ) as VerticalSubtitleLayout;
  const font = `${refLayout.fontWeight} ${refLayout.fontSize}px ${refLayout.fontFamily}`;
  const measureText = getBrowserTextMeasurer(font);
  return resolveVerticalSubtitleCue({
    text: spokenText,
    width: VERTICAL_916_REF_WIDTH,
    height: VERTICAL_916_REF_HEIGHT,
    progress: shotProgress,
    measureText,
  });
}

function wrapLegacyHorizontalText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(cand).width <= maxWidth) {
      cur = cand;
    } else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) {
    const consumedCount = lines.join(' ').split(/\s+/).filter(Boolean).length;
    const remaining = words.slice(consumedCount).join(' ');
    lines.push(remaining.length > cur.length ? remaining : cur);
  }
  if (lines.length === maxLines && ctx.measureText(lines[maxLines - 1]).width > maxWidth) {
    let trimmed = lines[maxLines - 1];
    while (trimmed.length > 4 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
      trimmed = trimmed.slice(0, -1).trimEnd();
    }
    lines[maxLines - 1] = `${trimmed}…`;
  }
  return lines;
}

/**
 * Centralized subtitle renderer for exported frames.
 * - Vertical 9:16: strictly TOP_CENTER (x=0.50*W, y=0.14*H, maxWidth=0.84*W, max 2 lines, high-contrast outline + soft shadow).
 * - All other formats (16:9, 1:1): preserves the exact existing bottom subtitle box without any changes.
 */
export function renderSubtitlesOnCanvas(input: SubtitleRenderInput): void {
  const { ctx, width: outW, height: outH, spokenText, speaker, chapterTitle, shotProgress } = input;
  const layout = computeSubtitleLayout(outW, outH);

  if (layout.isVertical916) {
    const font = `${layout.fontWeight} ${layout.fontSize}px ${layout.fontFamily}`;
    ctx.save();
    ctx.font = font;
    const cue = resolveVerticalSubtitleCue({
      text: spokenText,
      width: outW,
      height: outH,
      progress: shotProgress,
      measureText: (s) => ctx.measureText(s).width,
    });
    if (cue.lines.length === 0) {
      ctx.restore();
      return;
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.font = font;

    // Pass 1: soft drop shadow behind outlined glyphs
    ctx.shadowColor = layout.shadowColor;
    ctx.shadowBlur = layout.shadowBlur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = layout.shadowOffsetY;
    ctx.strokeStyle = layout.outlineColor;
    ctx.lineWidth = layout.outlineWidth;
    cue.lines.forEach((ln, idx) => {
      const lineY = layout.y + idx * layout.lineHeight;
      ctx.strokeText(ln, layout.x, lineY, layout.maxWidth);
    });

    // Pass 2: crisp high-contrast fill
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = layout.textColor;
    cue.lines.forEach((ln, idx) => {
      const lineY = layout.y + idx * layout.lineHeight;
      ctx.fillText(ln, layout.x, lineY, layout.maxWidth);
    });
    ctx.restore();
    return;
  }

  // Horizontal 16:9 (and 1:1): preserve existing subtitle rendering verbatim
  const minDim = Math.min(outW, outH);
  const subFontSize = Math.max(12, Math.round(minDim * 0.038));
  const metaFontSize = Math.max(10, Math.round(minDim * 0.03));
  const maxSubWidth = Math.round(outW * 0.82);

  ctx.save();
  ctx.font = `500 ${subFontSize}px "Plus Jakarta Sans", sans-serif`;
  const lines = wrapLegacyHorizontalText(ctx, spokenText, maxSubWidth, 2);
  const lineStep = Math.round(subFontSize * 1.32);
  const boxW = Math.round(outW * 0.9);
  const boxX = Math.round((outW - boxW) / 2);
  const boxH = Math.round(metaFontSize * 2.1 + lines.length * lineStep + minDim * 0.035);
  const boxY = outH - boxH - Math.round(outH * 0.04);

  ctx.fillStyle = 'rgba(16, 17, 20, 0.84)';
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.fillStyle = '#E07A5F';
  ctx.textAlign = 'center';
  ctx.font = `600 ${metaFontSize}px "Plus Jakarta Sans", sans-serif`;
  const metaLines = wrapLegacyHorizontalText(ctx, `${chapterTitle} · ${speaker}`, maxSubWidth, 1);
  ctx.fillText(metaLines[0] ?? speaker, outW / 2, boxY + Math.round(metaFontSize * 1.45));

  ctx.fillStyle = '#F5F1E8';
  ctx.font = `500 ${subFontSize}px "Plus Jakarta Sans", sans-serif`;
  const textStartY = boxY + Math.round(metaFontSize * 1.9 + subFontSize * 1.05);
  lines.forEach((ln, idx) => {
    ctx.fillText(ln, outW / 2, textStartY + idx * lineStep);
  });
  ctx.restore();
}
