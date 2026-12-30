// Client-side PDF 1.4 generator for Enterprise board exports.
// Supports page formats (A4, Letter, Legal, 16:9, Auto), portrait/landscape orientation,
// company headers & footers, and repeating diagonal vector watermarks.
import type { BoardDoc } from './types';
import { ImageCache, renderBoard } from './render';
import { isDark } from './util';

export type PdfFormat = 'a4' | 'letter' | 'legal' | 'presentation' | 'auto';
export type PdfOrientation = 'portrait' | 'landscape';
export type WatermarkDensity = 'sparse' | 'normal' | 'dense';

export interface PdfExportOptions {
  format: PdfFormat;
  orientation: PdfOrientation;
  companyName: string;
  headerTitle: string;
  footerText: string;
  includeDate: boolean;
  includePageNumbers: boolean;
  watermarkText: string;
  watermarkOpacity: number;
  watermarkAngle: number;
  watermarkDensity: WatermarkDensity;
}

export const DEFAULT_PDF_OPTIONS: PdfExportOptions = {
  format: 'a4',
  orientation: 'landscape',
  companyName: '',
  headerTitle: '',
  footerText: '',
  includeDate: true,
  includePageNumbers: true,
  watermarkText: '',
  watermarkOpacity: 0.12,
  watermarkAngle: -35,
  watermarkDensity: 'normal',
};

const FORMAT_POINTS: Record<Exclude<PdfFormat, 'auto'>, { w: number; h: number }> = {
  a4: { w: 595.28, h: 841.89 },
  letter: { w: 612, h: 792 },
  legal: { w: 612, h: 1008 },
  presentation: { w: 540, h: 960 },
};

export function resolvePageSize(
  format: PdfFormat,
  orientation: PdfOrientation,
  imgW: number,
  imgH: number,
): { pageW: number; pageH: number } {
  if (format === 'auto') {
    const safeW = Math.max(1, imgW);
    const safeH = Math.max(1, imgH);
    const maxPt = 842;
    const scale = maxPt / Math.max(safeW, safeH);
    return {
      pageW: Math.max(300, Math.round(safeW * scale * 100) / 100),
      pageH: Math.max(300, Math.round(safeH * scale * 100) / 100),
    };
  }
  const base = FORMAT_POINTS[format];
  const shortSide = Math.min(base.w, base.h);
  const longSide = Math.max(base.w, base.h);
  return orientation === 'landscape'
    ? { pageW: longSide, pageH: shortSide }
    : { pageW: shortSide, pageH: longSide };
}

/** Escape text for PDF literal strings in WinAnsi/ASCII. */
function pdfStr(text: string): string {
  const clean = text.replace(/[^\x20-\x7e]/g, (ch) => {
    if (ch === '\u2014' || ch === '\u2013') return '-';
    if (ch === '\u2018' || ch === '\u2019') return "'";
    if (ch === '\u201c' || ch === '\u201d') return '"';
    return ' ';
  });
  return clean.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return [1, 1, 1];
  const v = parseInt(m[1], 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export interface PdfBuildInput {
  imageJpegBytes: Uint8Array;
  imageWidth: number;
  imageHeight: number;
  boardName: string;
  backgroundColor: string;
  options: PdfExportOptions;
  dateLabel?: string;
}

/** Build a complete, standards-compliant PDF 1.4 byte array. */
export function buildPdfDocument(input: PdfBuildInput): Uint8Array {
  const { imageJpegBytes, imageWidth, imageHeight, boardName, backgroundColor, options } = input;
  const { pageW, pageH } = resolvePageSize(options.format, options.orientation, imageWidth, imageHeight);

  const marginX = 36;
  const hasHeader = Boolean(options.companyName.trim() || options.headerTitle.trim());
  const hasFooter = Boolean(options.footerText.trim() || options.includeDate || options.includePageNumbers);
  const topSpace = hasHeader ? 54 : 32;
  const bottomSpace = hasFooter ? 48 : 32;

  const contentX = marginX;
  const contentY = bottomSpace;
  const contentW = Math.max(100, pageW - marginX * 2);
  const contentH = Math.max(100, pageH - topSpace - bottomSpace);

  const scale = Math.min(contentW / Math.max(1, imageWidth), contentH / Math.max(1, imageHeight));
  const drawW = imageWidth * scale;
  const drawH = imageHeight * scale;
  const drawX = contentX + (contentW - drawW) / 2;
  const drawY = contentY + (contentH - drawH) / 2;

  const darkBg = isDark(backgroundColor);
  const [bgR, bgG, bgB] = hexToRgb01(backgroundColor);

  const ops: string[] = [];

  // Optional subtle page background if dark board, otherwise crisp white paper
  if (darkBg) {
    ops.push(`q ${fmt(bgR)} ${fmt(bgG)} ${fmt(bgB)} rg 0 0 ${fmt(pageW)} ${fmt(pageH)} re f Q`);
  }

  // Draw the board image
  ops.push(`q ${fmt(drawW)} 0 0 ${fmt(drawH)} ${fmt(drawX)} ${fmt(drawY)} cm /Im1 Do Q`);

  // Header & Footer text color
  const textRgb = darkBg ? '0.91 0.92 0.93' : '0.12 0.14 0.16';
  const mutedRgb = darkBg ? '0.65 0.68 0.72' : '0.40 0.43 0.47';
  const ruleRgb = darkBg ? '0.28 0.30 0.34' : '0.86 0.88 0.90';

  if (hasHeader) {
    const headerY = pageH - 28;
    const ruleY = pageH - 38;
    if (options.companyName.trim()) {
      ops.push(`BT /F2 10 Tf ${textRgb} rg ${fmt(marginX)} ${fmt(headerY)} Td (${pdfStr(options.companyName.trim())}) Tj ET`);
    }
    const rightHeader = options.headerTitle.trim() || boardName;
    if (rightHeader) {
      const estW = rightHeader.length * 4.8;
      const rx = Math.max(marginX + 120, pageW - marginX - estW);
      ops.push(`BT /F1 9.5 Tf ${mutedRgb} rg ${fmt(rx)} ${fmt(headerY)} Td (${pdfStr(rightHeader)}) Tj ET`);
    }
    ops.push(`q ${ruleRgb} RG 0.6 w ${fmt(marginX)} ${fmt(ruleY)} m ${fmt(pageW - marginX)} ${fmt(ruleY)} l S Q`);
  }

  if (hasFooter) {
    const ruleY = 34;
    const footerY = 20;
    ops.push(`q ${ruleRgb} RG 0.6 w ${fmt(marginX)} ${fmt(ruleY)} m ${fmt(pageW - marginX)} ${fmt(ruleY)} l S Q`);
    if (options.footerText.trim()) {
      ops.push(`BT /F1 8.5 Tf ${mutedRgb} rg ${fmt(marginX)} ${fmt(footerY)} Td (${pdfStr(options.footerText.trim())}) Tj ET`);
    }
    const rightParts: string[] = [];
    if (options.includeDate) {
      rightParts.push(input.dateLabel ?? new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }));
    }
    if (options.includePageNumbers) {
      rightParts.push('Page 1 of 1');
    }
    if (rightParts.length) {
      const rightStr = rightParts.join('  |  ');
      const estW = rightStr.length * 4.3;
      const rx = Math.max(marginX + 100, pageW - marginX - estW);
      ops.push(`BT /F1 8.5 Tf ${mutedRgb} rg ${fmt(rx)} ${fmt(footerY)} Td (${pdfStr(rightStr)}) Tj ET`);
    }
  }

  // Repeating diagonal watermark across the entire page
  const wm = options.watermarkText.trim();
  if (wm) {
    const rad = (options.watermarkAngle * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const fontSize = 26;
    const stepX = options.watermarkDensity === 'dense' ? 170 : options.watermarkDensity === 'sparse' ? 300 : 225;
    const stepY = options.watermarkDensity === 'dense' ? 115 : options.watermarkDensity === 'sparse' ? 210 : 155;
    const wmRgb = darkBg ? '0.92 0.94 0.98' : '0.18 0.22 0.28';

    ops.push('q /GS1 gs');
    ops.push(`${wmRgb} rg`);
    for (let y = -pageH * 0.25; y <= pageH * 1.25; y += stepY) {
      const rowOffset = (Math.round(y / stepY) % 2) * (stepX * 0.45);
      for (let x = -pageW * 0.25; x <= pageW * 1.25; x += stepX) {
        const tx = x + rowOffset;
        const ty = y;
        ops.push(`BT /F2 ${fontSize} Tf ${fmt(cos)} ${fmt(sin)} ${fmt(-sin)} ${fmt(cos)} ${fmt(tx)} ${fmt(ty)} Tm (${pdfStr(wm)}) Tj ET`);
      }
    }
    ops.push('Q');
  }

  const contentStream = ops.join('\n');
  const encoder = new TextEncoder();
  const contentBytes = encoder.encode(contentStream);
  const wmOpacity = Math.min(0.45, Math.max(0.03, options.watermarkOpacity));

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // object 0 is always free
  let pos = 0;

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    pos += b.length;
  };
  const pushStr = (s: string) => pushBytes(encoder.encode(s));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const startObj = (id: number) => {
    offsets[id] = pos;
    pushStr(`${id} 0 obj\n`);
  };

  // 1: Catalog
  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  startObj(2);
  pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // 3: Page
  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] ` +
      `/Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Im1 6 0 R >> /ExtGState << /GS1 7 0 R >> >> ` +
      `/Contents 8 0 R >>\nendobj\n`,
  );

  // 4: Helvetica Regular
  startObj(4);
  pushStr('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n');

  // 5: Helvetica Bold
  startObj(5);
  pushStr('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n');

  // 6: Image XObject (DCTDecode raw JPEG)
  startObj(6);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${Math.round(imageWidth)} /Height ${Math.round(imageHeight)} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imageJpegBytes.length} >>\nstream\n`,
  );
  pushBytes(imageJpegBytes);
  pushStr('\nendstream\nendobj\n');

  // 7: ExtGState for watermark opacity
  startObj(7);
  pushStr(`<< /Type /ExtGState /ca ${fmt(wmOpacity)} /CA ${fmt(wmOpacity)} >>\nendobj\n`);

  // 8: Page Content Stream
  startObj(8);
  pushStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr('\nendstream\nendobj\n');

  // Cross-reference table
  const xrefPos = pos;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  const out = new Uint8Array(pos);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const idx = dataUrl.indexOf(',');
  const b64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** Render a board and generate a downloadable PDF Blob with the requested formatting, headers/footers, and watermark. */
export async function exportBoardToPdf(
  doc: BoardDoc,
  images: ImageCache,
  options: PdfExportOptions,
): Promise<Blob | null> {
  if (!doc.elements.length) return null;
  await images.ensure(doc.elements, doc.assets);
  const canvas = renderBoard(doc, images, { padding: 48, scale: 2.5 });
  const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
  const imageJpegBytes = dataUrlToBytes(jpegUrl);
  const pdfBytes = buildPdfDocument({
    imageJpegBytes,
    imageWidth: canvas.width,
    imageHeight: canvas.height,
    boardName: doc.name,
    backgroundColor: doc.background.color,
    options,
  });
  return new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
