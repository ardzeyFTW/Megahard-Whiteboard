import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  DEFAULT_BRAND,
  exportBrandJson,
  getBrand,
  parseBrandJson,
  resetBrand,
  sanitizeBrand,
  saveBrand,
} from './brand';

describe('brand', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    });
  });

  it('returns default brand when nothing is saved', () => {
    expect(getBrand()).toEqual(DEFAULT_BRAND);
  });

  it('sanitizes invalid accent colors and unsafe logo URLs', () => {
    const clean = sanitizeBrand({
      appName: '  Apex Review Board  ',
      companyName: '  Apex Review Center ',
      accentColor: 'not-a-color',
      logoDataUrl: 'javascript:alert(1)',
      pdfFooterText: '  Confidential  ',
      pdfWatermarkText: '  APEX  ',
      hideBetaBadge: 1,
    });
    expect(clean).toEqual({
      appName: 'Apex Review Board',
      companyName: 'Apex Review Center',
      accentColor: '',
      logoDataUrl: '',
      pdfFooterText: 'Confidential',
      pdfWatermarkText: 'APEX',
      hideBetaBadge: true,
    });

    const withValidValues = sanitizeBrand({
      appName: '',
      accentColor: '#0F766E',
      logoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    expect(withValidValues.appName).toBe(DEFAULT_BRAND.appName);
    expect(withValidValues.accentColor).toBe('#0f766e');
    expect(withValidValues.logoDataUrl).toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  it('persists saved brand changes and resets cleanly to default', () => {
    const saved = saveBrand({
      appName: 'Summit Studio',
      companyName: 'Summit Edu',
      accentColor: '#7c3aed',
      hideBetaBadge: true,
    });
    expect(saved.appName).toBe('Summit Studio');
    expect(getBrand()).toEqual(saved);

    const updated = saveBrand({ pdfWatermarkText: 'SUMMIT ONLY' });
    expect(updated.appName).toBe('Summit Studio');
    expect(updated.pdfWatermarkText).toBe('SUMMIT ONLY');

    expect(resetBrand()).toEqual(DEFAULT_BRAND);
    expect(getBrand()).toEqual(DEFAULT_BRAND);
  });

  it('round-trips brand profiles through JSON export and import', () => {
    const original = sanitizeBrand({
      appName: 'Beacon Whiteboard',
      companyName: 'Beacon Review Center',
      logoDataUrl: 'data:image/png;base64,AAAA',
      accentColor: '#be123c',
      pdfFooterText: 'Do not redistribute',
      pdfWatermarkText: 'BEACON REVIEW',
      hideBetaBadge: true,
    });
    const json = exportBrandJson(original);
    expect(parseBrandJson(json)).toEqual(original);
    expect(() => parseBrandJson('not json')).toThrow();
    expect(() => parseBrandJson('{"foo":"bar"}')).toThrow();
  });
});
