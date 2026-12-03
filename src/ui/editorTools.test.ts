import { describe, expect, it } from 'vitest';
import { previewDotSize } from './editorTools';

describe('previewDotSize', () => {
  it('matches world stroke size at 100% zoom', () => {
    expect(previewDotSize(1, 1)).toBe(1);
    expect(previewDotSize(3, 1)).toBe(3);
    expect(previewDotSize(8, 1)).toBe(8);
  });

  it('scales proportionally with zoom to match on-screen stroke width', () => {
    expect(previewDotSize(1, 3.5)).toBe(3.5);
    expect(previewDotSize(4, 2.5)).toBe(10);
    expect(previewDotSize(8, 3.5)).toBe(28);
    expect(previewDotSize(4, 0.5)).toBe(2);
  });

  it('keeps at least 1px when zoomed far out', () => {
    expect(previewDotSize(1, 0.05)).toBe(1);
    expect(previewDotSize(2, 0.25)).toBe(1);
  });
});
