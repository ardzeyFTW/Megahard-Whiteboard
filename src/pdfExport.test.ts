import { describe, expect, it } from 'vitest';
import { DEFAULT_PDF_OPTIONS, buildPdfDocument, resolvePageSize } from './pdfExport';

describe('pdfExport', () => {
  it('resolves standard paper formats in portrait and landscape', () => {
    expect(resolvePageSize('a4', 'portrait', 1000, 800)).toEqual({ pageW: 595.28, pageH: 841.89 });
    expect(resolvePageSize('a4', 'landscape', 1000, 800)).toEqual({ pageW: 841.89, pageH: 595.28 });
    expect(resolvePageSize('letter', 'portrait', 1000, 800)).toEqual({ pageW: 612, pageH: 792 });
    expect(resolvePageSize('legal', 'landscape', 1000, 800)).toEqual({ pageW: 1008, pageH: 612 });
  });

  it('builds a valid PDF 1.4 document with company header, footer, and repeating watermark', () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
    const bytes = buildPdfDocument({
      imageJpegBytes: fakeJpeg,
      imageWidth: 1600,
      imageHeight: 900,
      boardName: 'Q4 Architecture',
      backgroundColor: '#ffffff',
      dateLabel: 'Dec 30, 2026',
      options: {
        ...DEFAULT_PDF_OPTIONS,
        format: 'letter',
        orientation: 'landscape',
        companyName: 'Acme Robotics Inc.',
        headerTitle: 'System Diagram',
        footerText: 'Confidential - Internal Only',
        includeDate: true,
        includePageNumbers: true,
        watermarkText: 'ACME CONFIDENTIAL',
        watermarkOpacity: 0.15,
        watermarkAngle: -35,
        watermarkDensity: 'normal',
      },
    });

    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.endsWith('%%EOF\n')).toBe(true);
    expect(text).toContain('/MediaBox [0 0 792 612]');
    expect(text).toContain('/Filter /DCTDecode');
    expect(text).toContain('(Acme Robotics Inc.) Tj');
    expect(text).toContain('(System Diagram) Tj');
    expect(text).toContain('(Confidential - Internal Only) Tj');
    expect(text).toContain('(Dec 30, 2026  |  Page 1 of 1) Tj');
    expect(text).toContain('/GS1 gs');
    expect(text).toContain('/ca 0.15 /CA 0.15');

    // Repeating watermark should appear multiple times across the page
    const watermarkMatches = text.match(/\(ACME CONFIDENTIAL\) Tj/g) ?? [];
    expect(watermarkMatches.length).toBeGreaterThan(6);
  });

  it('omits watermark and header when left blank', () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const bytes = buildPdfDocument({
      imageJpegBytes: fakeJpeg,
      imageWidth: 800,
      imageHeight: 600,
      boardName: 'Quick Sketch',
      backgroundColor: '#ffffff',
      options: {
        ...DEFAULT_PDF_OPTIONS,
        companyName: '',
        headerTitle: '',
        footerText: '',
        includeDate: false,
        includePageNumbers: false,
        watermarkText: '',
      },
    });

    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).not.toContain('/GS1 gs');
    expect(text).not.toContain('Page 1 of 1');
  });
});
