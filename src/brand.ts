// Enterprise white-label branding configuration, persistence, profile JSON import/export, and live theme application.
import { readPrefs, writePrefs } from './prefs';

export interface BrandConfig {
  appName: string;
  companyName: string;
  logoDataUrl: string;
  accentColor: string;
  pdfFooterText: string;
  pdfWatermarkText: string;
  hideBetaBadge: boolean;
}

export const DEFAULT_BRAND: BrandConfig = {
  appName: 'Alpha Whiteboard',
  companyName: '',
  logoDataUrl: '',
  accentColor: '',
  pdfFooterText: '',
  pdfWatermarkText: '',
  hideBetaBadge: false,
};

export const BRAND_SWATCHES = [
  '#2f6fde',
  '#0f766e',
  '#2563eb',
  '#7c3aed',
  '#be123c',
  '#c2410c',
  '#15803d',
  '#334155',
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const LOGO_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;
const MAX_LOGO_LENGTH = 250_000;

function cleanString(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

export function sanitizeBrand(raw: unknown): BrandConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_BRAND };
  const obj = raw as Record<string, unknown>;
  const appName = cleanString(obj.appName, 60) || DEFAULT_BRAND.appName;
  const companyName = cleanString(obj.companyName, 80);
  const rawLogo = typeof obj.logoDataUrl === 'string' ? obj.logoDataUrl.trim() : '';
  const logoDataUrl = rawLogo.length <= MAX_LOGO_LENGTH && LOGO_DATA_URL_RE.test(rawLogo) ? rawLogo : '';
  const rawAccent = typeof obj.accentColor === 'string' ? obj.accentColor.trim() : '';
  const accentColor = HEX_COLOR_RE.test(rawAccent) ? rawAccent.toLowerCase() : '';
  const pdfFooterText = cleanString(obj.pdfFooterText, 120);
  const pdfWatermarkText = cleanString(obj.pdfWatermarkText, 48);
  const hideBetaBadge = Boolean(obj.hideBetaBadge);
  return { appName, companyName, logoDataUrl, accentColor, pdfFooterText, pdfWatermarkText, hideBetaBadge };
}

export function getBrand(): BrandConfig {
  return sanitizeBrand(readPrefs().brand);
}

export function saveBrand(patch: Partial<BrandConfig>): BrandConfig {
  const next = sanitizeBrand({ ...getBrand(), ...patch });
  writePrefs({ brand: next });
  return next;
}

export function resetBrand(): BrandConfig {
  writePrefs({ brand: undefined });
  return { ...DEFAULT_BRAND };
}

export function exportBrandJson(brand: BrandConfig = getBrand()): string {
  const clean = sanitizeBrand(brand);
  return JSON.stringify(
    {
      format: 'alpha-whiteboard-brand',
      version: 1,
      ...clean,
    },
    null,
    2,
  );
}

const BRAND_KEYS: (keyof BrandConfig)[] = [
  'appName',
  'companyName',
  'logoDataUrl',
  'accentColor',
  'pdfFooterText',
  'pdfWatermarkText',
  'hideBetaBadge',
];

export function parseBrandJson(text: string): BrandConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Invalid brand profile JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid brand profile format.');
  }
  const obj = parsed as Record<string, unknown>;
  const hasKnownKey = obj.format === 'alpha-whiteboard-brand' || BRAND_KEYS.some((k) => k in obj);
  if (!hasKnownKey) {
    throw new Error('This file does not look like a brand profile.');
  }
  return sanitizeBrand(obj);
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function darkenHex(hex: string, factor = 0.14): string {
  const [r, g, b] = hexToRgb(hex);
  const toHex = (c: number) => Math.max(0, Math.min(255, Math.round(c * (1 - factor)))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function applyBrandTheme(brand: BrandConfig = getBrand()): void {
  if (typeof document === 'undefined') return;
  const clean = sanitizeBrand(brand);
  document.title = clean.appName;
  const style = document.documentElement.style;
  if (clean.accentColor) {
    const [r, g, b] = hexToRgb(clean.accentColor);
    style.setProperty('--accent', clean.accentColor);
    style.setProperty('--accent-soft', `rgba(${r}, ${g}, ${b}, 0.14)`);
    style.setProperty('--accent-hover', darkenHex(clean.accentColor, 0.14));
  } else {
    style.removeProperty('--accent');
    style.removeProperty('--accent-soft');
    style.removeProperty('--accent-hover');
  }
}
