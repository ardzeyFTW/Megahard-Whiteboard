import type { BoardDoc } from '../types';
import type { ImageCache } from '../render';
import {
  DEFAULT_PDF_OPTIONS,
  exportBoardToPdf,
  type PdfExportOptions,
  type PdfFormat,
  type PdfOrientation,
  type WatermarkDensity,
} from '../pdfExport';
import { readPrefs, writePrefs } from '../prefs';
import { currentPlan } from '../plans';
import { getBrand } from '../brand';
import { saveBlob } from '../io';
import { safeFileName } from '../util';
import { h, segmented, showModal, textButton, toast } from './dom';

function loadSavedPdfOptions(boardName: string): PdfExportOptions {
  const saved = readPrefs().pdfExport as Partial<PdfExportOptions> | undefined;
  const brand = getBrand();
  return {
    ...DEFAULT_PDF_OPTIONS,
    ...(saved && typeof saved === 'object' ? saved : {}),
    companyName: saved?.companyName || brand.companyName,
    footerText: saved?.footerText || brand.pdfFooterText,
    watermarkText: saved?.watermarkText || brand.pdfWatermarkText,
    headerTitle: saved?.headerTitle ?? boardName,
  };
}

function savePdfOptions(opts: PdfExportOptions) {
  writePrefs({
    pdfExport: {
      format: opts.format,
      orientation: opts.orientation,
      companyName: opts.companyName,
      footerText: opts.footerText,
      includeDate: opts.includeDate,
      includePageNumbers: opts.includePageNumbers,
      watermarkText: opts.watermarkText,
      watermarkOpacity: opts.watermarkOpacity,
      watermarkAngle: opts.watermarkAngle,
      watermarkDensity: opts.watermarkDensity,
    },
  });
}

export function showPdfExportModal(doc: BoardDoc, images: ImageCache): void {
  if (!doc.elements.length) {
    toast('Nothing to export yet. Draw something first.');
    return;
  }

  const opts: PdfExportOptions = loadSavedPdfOptions(doc.name);
  const plan = currentPlan();

  const companyInput = h('input', {
    class: 'text-input',
    type: 'text',
    value: opts.companyName,
    maxlength: 80,
    placeholder: 'e.g. Acme Corporation',
    'aria-label': 'Company name',
  });
  const headerInput = h('input', {
    class: 'text-input',
    type: 'text',
    value: opts.headerTitle,
    maxlength: 100,
    placeholder: doc.name,
    'aria-label': 'Header title',
  });
  const footerInput = h('input', {
    class: 'text-input',
    type: 'text',
    value: opts.footerText,
    maxlength: 120,
    placeholder: 'e.g. Confidential — Internal Use Only',
    'aria-label': 'Footer text',
  });
  const watermarkInput = h('input', {
    class: 'text-input',
    type: 'text',
    value: opts.watermarkText,
    maxlength: 48,
    placeholder: 'e.g. CONFIDENTIAL',
    'aria-label': 'Repeating watermark text',
  });

  const dateToggle = h('input', { class: 'switch', type: 'checkbox', checked: opts.includeDate });
  const pageToggle = h('input', { class: 'switch', type: 'checkbox', checked: opts.includePageNumbers });

  const opacityValue = h('span', { class: 'pdf-range-val' }, `${Math.round(opts.watermarkOpacity * 100)}%`);
  const opacityInput = h('input', {
    class: 'pdf-range',
    type: 'range',
    min: '4',
    max: '35',
    step: '1',
    value: String(Math.round(opts.watermarkOpacity * 100)),
    'aria-label': 'Watermark opacity',
  });

  // Live miniature preview of the PDF page layout
  const previewPage = h('div', { class: 'pdf-preview-page' });
  const previewHeaderLeft = h('span', { class: 'pdf-pv-hl' });
  const previewHeaderRight = h('span', { class: 'pdf-pv-hr' });
  const previewHeader = h('div', { class: 'pdf-pv-header' }, previewHeaderLeft, previewHeaderRight);
  const previewCanvas = h('div', { class: 'pdf-pv-canvas' }, h('span', { class: 'pdf-pv-board-label' }, doc.name));
  const previewFooterLeft = h('span', { class: 'pdf-pv-fl' });
  const previewFooterRight = h('span', { class: 'pdf-pv-fr' });
  const previewFooter = h('div', { class: 'pdf-pv-footer' }, previewFooterLeft, previewFooterRight);
  const previewWatermark = h('div', { class: 'pdf-pv-watermark' });
  previewPage.append(previewHeader, previewCanvas, previewFooter, previewWatermark);

  const syncPreview = () => {
    const isLandscape = opts.orientation === 'landscape';
    previewPage.classList.toggle('landscape', isLandscape);
    previewPage.classList.toggle('portrait', !isLandscape);

    const hasHeader = Boolean(opts.companyName.trim() || opts.headerTitle.trim());
    previewHeader.hidden = !hasHeader;
    previewHeaderLeft.textContent = opts.companyName.trim();
    previewHeaderRight.textContent = opts.headerTitle.trim() || (opts.companyName.trim() ? doc.name : '');

    const hasFooter = Boolean(opts.footerText.trim() || opts.includeDate || opts.includePageNumbers);
    previewFooter.hidden = !hasFooter;
    previewFooterLeft.textContent = opts.footerText.trim();
    const rightParts: string[] = [];
    if (opts.includeDate) rightParts.push('Today');
    if (opts.includePageNumbers) rightParts.push('Page 1 of 1');
    previewFooterRight.textContent = rightParts.join(' | ');

    const wm = opts.watermarkText.trim();
    previewWatermark.hidden = !wm;
    previewWatermark.style.setProperty('--wm-opacity', String(Math.min(0.45, Math.max(0.08, opts.watermarkOpacity * 1.4))));
    if (wm) {
      const count = opts.watermarkDensity === 'dense' ? 12 : opts.watermarkDensity === 'sparse' ? 4 : 8;
      previewWatermark.replaceChildren(...Array.from({ length: count }, () => h('span', {}, wm)));
    } else {
      previewWatermark.replaceChildren();
    }
  };

  companyInput.addEventListener('input', () => {
    opts.companyName = companyInput.value;
    syncPreview();
  });
  headerInput.addEventListener('input', () => {
    opts.headerTitle = headerInput.value;
    syncPreview();
  });
  footerInput.addEventListener('input', () => {
    opts.footerText = footerInput.value;
    syncPreview();
  });
  watermarkInput.addEventListener('input', () => {
    opts.watermarkText = watermarkInput.value;
    syncPreview();
  });
  dateToggle.addEventListener('change', () => {
    opts.includeDate = dateToggle.checked;
    syncPreview();
  });
  pageToggle.addEventListener('change', () => {
    opts.includePageNumbers = pageToggle.checked;
    syncPreview();
  });
  opacityInput.addEventListener('input', () => {
    const pct = Number(opacityInput.value);
    opts.watermarkOpacity = pct / 100;
    opacityValue.textContent = `${pct}%`;
    syncPreview();
  });

  syncPreview();

  const exportBtn = textButton('Export PDF', () => void runExport(), 'btn primary pdf-export-btn', 'download');
  let close: () => void = () => undefined;

  async function runExport() {
    exportBtn.disabled = true;
    exportBtn.lastChild!.textContent = 'Generating…';
    try {
      savePdfOptions(opts);
      const blob = await exportBoardToPdf(doc, images, opts);
      if (!blob) {
        toast('Nothing to export yet. Draw something first.');
        return;
      }
      const saved = await saveBlob(blob, `${safeFileName(doc.name)}.pdf`);
      if (saved) {
        toast('PDF exported');
        close();
      }
    } catch (err) {
      console.error(err);
      toast('PDF export failed');
    } finally {
      exportBtn.disabled = false;
      exportBtn.lastChild!.textContent = 'Export PDF';
    }
  }

  const body = h('div', { class: 'pdf-modal' },
    !plan.enterprisePdf
      ? h('p', { class: 'muted pdf-plan-note' },
          'Enterprise feature (previewing locally). Includes custom page formats, company headers & footers, and repeating watermarks.')
      : null,
    h('div', { class: 'pdf-export-layout' },
      h('div', { class: 'pdf-form' },
        h('div', { class: 'pdf-field' },
          h('span', { class: 'field-label' }, 'Page format'),
          segmented<PdfFormat>(
            [['a4', 'A4'], ['letter', 'Letter'], ['legal', 'Legal'], ['presentation', '16:9'], ['auto', 'Auto']],
            opts.format,
            (f) => { opts.format = f; syncPreview(); },
          ),
        ),
        h('div', { class: 'pdf-field' },
          h('span', { class: 'field-label' }, 'Orientation'),
          segmented<PdfOrientation>(
            [['landscape', 'Landscape'], ['portrait', 'Portrait']],
            opts.orientation,
            (o) => { opts.orientation = o; syncPreview(); },
          ),
        ),
        h('div', { class: 'pdf-row-2' },
          h('label', { class: 'pdf-field' }, h('span', { class: 'field-label' }, 'Company name (header)'), companyInput),
          h('label', { class: 'pdf-field' }, h('span', { class: 'field-label' }, 'Document title (header)'), headerInput),
        ),
        h('label', { class: 'pdf-field' }, h('span', { class: 'field-label' }, 'Footer text'), footerInput),
        h('div', { class: 'pdf-toggles' },
          h('label', { class: 'pdf-toggle' }, dateToggle, h('span', {}, 'Include date')),
          h('label', { class: 'pdf-toggle' }, pageToggle, h('span', {}, 'Page numbers')),
        ),
        h('div', { class: 'pdf-row-2' },
          h('label', { class: 'pdf-field' }, h('span', { class: 'field-label' }, 'Repeating watermark'), watermarkInput),
          h('div', { class: 'pdf-field' },
            h('span', { class: 'field-label' }, 'Watermark density'),
            segmented<WatermarkDensity>(
              [['sparse', 'Sparse'], ['normal', 'Normal'], ['dense', 'Dense']],
              opts.watermarkDensity,
              (d) => { opts.watermarkDensity = d; syncPreview(); },
            ),
          ),
        ),
        h('div', { class: 'pdf-field' },
          h('div', { class: 'pdf-range-head' }, h('span', { class: 'field-label' }, 'Watermark opacity'), opacityValue),
          opacityInput,
        ),
      ),
      h('div', { class: 'pdf-preview-wrap' },
        h('span', { class: 'field-label' }, 'Page preview'),
        previewPage,
      ),
    ),
  );

  close = showModal('Export as PDF', body, [textButton('Cancel', () => close()), exportBtn]);
}
