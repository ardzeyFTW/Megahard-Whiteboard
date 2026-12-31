// Enterprise white-label branding modal: app name, logo, accent color, default PDF footer/watermark, and profile JSON import/export.
import {
  BRAND_SWATCHES,
  DEFAULT_BRAND,
  applyBrandTheme,
  exportBrandJson,
  getBrand,
  parseBrandJson,
  resetBrand,
  saveBrand,
  type BrandConfig,
} from '../brand';
import { saveBlob } from '../io';
import { safeFileName } from '../util';
import { h, showModal, textButton, toast } from './dom';
import { LOGO_SVG } from './icons';

const MAX_LOGO_DIM = 128;

async function fileToLogoDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPEG, WebP, or SVG).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image.'));
      el.src = objectUrl;
    });
    const w = img.naturalWidth || MAX_LOGO_DIM;
    const h = img.naturalHeight || MAX_LOGO_DIM;
    const scale = Math.min(1, MAX_LOGO_DIM / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not process that image.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function showBrandModal(onChange: (brand: BrandConfig) => void): void {
  const draft: BrandConfig = { ...getBrand() };

  // Live miniature header preview
  const previewLogo = h('span', { class: 'brand-preview-logo' });
  const previewName = h('span', { class: 'brand-preview-name' });
  const previewBadge = h('span', { class: 'beta-badge' }, 'Beta');
  const previewBar = h('div', { class: 'brand-preview' }, previewLogo, previewName, previewBadge);

  const appNameInput = h('input', {
    class: 'text-input',
    type: 'text',
    value: draft.appName,
    maxlength: 60,
    placeholder: DEFAULT_BRAND.appName,
    'aria-label': 'App name',
  });
  const companyInput = h('input', {
    class: 'text-input',
    type: 'text',
    value: draft.companyName,
    maxlength: 80,
    placeholder: 'e.g. Apex Review Center',
    'aria-label': 'Organization or review center name',
  });
  const footerInput = h('input', {
    class: 'text-input',
    type: 'text',
    value: draft.pdfFooterText,
    maxlength: 120,
    placeholder: 'e.g. Confidential — For enrolled students only',
    'aria-label': 'Default PDF footer text',
  });
  const watermarkInput = h('input', {
    class: 'text-input',
    type: 'text',
    value: draft.pdfWatermarkText,
    maxlength: 48,
    placeholder: 'e.g. APEX REVIEW',
    'aria-label': 'Default PDF repeating watermark',
  });
  const hideBetaToggle = h('input', {
    class: 'switch',
    type: 'checkbox',
    checked: draft.hideBetaBadge,
  });

  const colorInput = h('input', {
    class: 'brand-color-input',
    type: 'color',
    value: draft.accentColor || '#2f6fde',
    'aria-label': 'Custom accent color',
  });
  const swatchRow = h('div', { class: 'brand-swatches', role: 'radiogroup', 'aria-label': 'Accent color presets' });
  const swatchButtons = BRAND_SWATCHES.map((hex) => {
    const btn = h('button', {
      class: 'brand-swatch',
      type: 'button',
      role: 'radio',
      title: hex,
      'aria-label': `Accent color ${hex}`,
      style: { background: hex },
    });
    btn.addEventListener('click', () => {
      draft.accentColor = hex;
      colorInput.value = hex;
      syncPreview();
    });
    return { hex, btn };
  });
  swatchRow.append(...swatchButtons.map((s) => s.btn));

  const logoFileInput = h('input', {
    type: 'file',
    accept: 'image/png,image/jpeg,image/webp,image/svg+xml,image/gif',
    hidden: true,
  });
  const removeLogoBtn = textButton('Remove logo', () => {
    draft.logoDataUrl = '';
    syncPreview();
  }, 'btn');

  const profileFileInput = h('input', {
    type: 'file',
    accept: 'application/json,.json',
    hidden: true,
  });

  function syncInputs() {
    appNameInput.value = draft.appName;
    companyInput.value = draft.companyName;
    footerInput.value = draft.pdfFooterText;
    watermarkInput.value = draft.pdfWatermarkText;
    hideBetaToggle.checked = draft.hideBetaBadge;
    colorInput.value = draft.accentColor || '#2f6fde';
  }

  function syncPreview() {
    const displayName = draft.appName.trim() || DEFAULT_BRAND.appName;
    previewName.textContent = displayName;
    previewBadge.hidden = draft.hideBetaBadge;
    if (draft.logoDataUrl) {
      previewLogo.replaceChildren(h('img', { class: 'brand-custom-logo', src: draft.logoDataUrl, alt: '' }));
    } else {
      previewLogo.innerHTML = LOGO_SVG;
    }
    removeLogoBtn.disabled = !draft.logoDataUrl;
    if (draft.accentColor) {
      previewBar.style.setProperty('--accent', draft.accentColor);
      previewBar.style.setProperty('--brand-preview-border', draft.accentColor);
    } else {
      previewBar.style.removeProperty('--accent');
      previewBar.style.removeProperty('--brand-preview-border');
    }
    for (const s of swatchButtons) {
      const active = draft.accentColor.toLowerCase() === s.hex.toLowerCase();
      s.btn.classList.toggle('active', active);
      s.btn.setAttribute('aria-checked', String(active));
    }
  }

  appNameInput.addEventListener('input', () => {
    draft.appName = appNameInput.value;
    syncPreview();
  });
  companyInput.addEventListener('input', () => {
    draft.companyName = companyInput.value;
  });
  footerInput.addEventListener('input', () => {
    draft.pdfFooterText = footerInput.value;
  });
  watermarkInput.addEventListener('input', () => {
    draft.pdfWatermarkText = watermarkInput.value;
  });
  hideBetaToggle.addEventListener('change', () => {
    draft.hideBetaBadge = hideBetaToggle.checked;
    syncPreview();
  });
  colorInput.addEventListener('input', () => {
    draft.accentColor = colorInput.value.toLowerCase();
    syncPreview();
  });
  logoFileInput.addEventListener('change', async () => {
    const file = logoFileInput.files?.[0];
    logoFileInput.value = '';
    if (!file) return;
    try {
      draft.logoDataUrl = await fileToLogoDataUrl(file);
      syncPreview();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not load logo.');
    }
  });
  profileFileInput.addEventListener('change', async () => {
    const file = profileFileInput.files?.[0];
    profileFileInput.value = '';
    if (!file) return;
    try {
      const imported = parseBrandJson(await file.text());
      Object.assign(draft, imported);
      syncInputs();
      syncPreview();
      toast('Brand profile loaded — click Save Branding to apply.');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not import brand profile.');
    }
  });

  syncPreview();

  const defaultColorBtn = textButton('Default', () => {
    draft.accentColor = '';
    colorInput.value = '#2f6fde';
    syncPreview();
  }, 'btn');

  const body = h('div', { class: 'brand-modal' },
    h('div', { class: 'brand-field' },
      h('span', { class: 'field-label' }, 'Header preview'),
      previewBar,
    ),
    h('div', { class: 'brand-row-2' },
      h('label', { class: 'brand-field' }, h('span', { class: 'field-label' }, 'App name'), appNameInput),
      h('label', { class: 'brand-field' }, h('span', { class: 'field-label' }, 'Organization / review center'), companyInput),
    ),
    h('div', { class: 'brand-field' },
      h('span', { class: 'field-label' }, 'Custom logo (auto-scaled to 128×128 PNG)'),
      h('div', { class: 'brand-logo-row' },
        textButton('Upload logo', () => logoFileInput.click(), 'btn', 'upload'),
        removeLogoBtn,
      ),
    ),
    h('div', { class: 'brand-field' },
      h('span', { class: 'field-label' }, 'Accent color'),
      h('div', { class: 'brand-color-row' },
        colorInput,
        swatchRow,
        defaultColorBtn,
      ),
    ),
    h('div', { class: 'brand-row-2' },
      h('label', { class: 'brand-field' }, h('span', { class: 'field-label' }, 'Default PDF footer'), footerInput),
      h('label', { class: 'brand-field' }, h('span', { class: 'field-label' }, 'Default PDF watermark'), watermarkInput),
    ),
    h('label', { class: 'pdf-toggle' }, hideBetaToggle, h('span', {}, 'Hide Beta badge')),
    h('p', { class: 'muted brand-hint' }, 'Export a .json brand profile to share these defaults with instructors and team devices.'),
    logoFileInput,
    profileFileInput,
  );

  let close: () => void = () => undefined;

  const actions = [
    textButton('Import (.json)', () => profileFileInput.click(), 'btn', 'upload'),
    textButton('Export (.json)', async () => {
      const json = exportBrandJson(draft);
      const blob = new Blob([json], { type: 'application/json' });
      const name = safeFileName(draft.companyName || draft.appName || 'brand-profile');
      const ok = await saveBlob(blob, `${name}-brand.json`);
      if (ok) toast('Brand profile exported');
    }, 'btn', 'download'),
    textButton('Reset', () => {
      const cleared = resetBrand();
      Object.assign(draft, cleared);
      applyBrandTheme(cleared);
      syncInputs();
      syncPreview();
      onChange(cleared);
      toast('Branding reset to default');
    }, 'btn'),
    textButton('Cancel', () => close()),
    textButton('Save Branding', () => {
      const saved = saveBrand(draft);
      applyBrandTheme(saved);
      onChange(saved);
      toast('Branding saved');
      close();
    }, 'btn primary'),
  ];

  close = showModal('White-Label Branding', body, actions);
}
