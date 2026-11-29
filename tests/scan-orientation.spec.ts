// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  detect: vi.fn(),
  createWorker: vi.fn(),
}));

vi.mock('tesseract.js', () => ({ createWorker: mocks.createWorker }));
vi.mock('../src/lib/ocr', () => ({
  OCR_CACHE_NAME: 'pdftoolkit-ocr-test',
  ocrAssetUrl: (file: string) => `/assets/${file}`,
}));

import { detectOrientation } from '../src/lib/scan-orientation';

function canvas(): HTMLCanvasElement {
  return document.createElement('canvas');
}

describe('detectOrientation (v0.13 thin spec)', () => {
  it('?osd-mock=1 returns the canned verdict without touching tesseract', async () => {
    history.replaceState(null, '', '/?osd-mock=1');
    const v = await detectOrientation(canvas());
    expect(v).toEqual({ suggestDegrees: 180, confidence: 0.42 });
    expect(mocks.createWorker).not.toHaveBeenCalled();
  });

  it('DetectOS degrees are complemented into a correction', async () => {
    history.replaceState(null, '', '/');
    mocks.createWorker.mockResolvedValue({
      detect: mocks.detect,
    });
    mocks.detect.mockResolvedValue({
      data: { orientation_degrees: 90, orientation_confidence: 0.9 },
    });
    const cacheStore = {
      match: async () => ({}),
      put: async () => undefined,
    };
    Object.defineProperty(globalThis, 'caches', {
      value: { open: async () => cacheStore },
      configurable: true,
    });
    const v = await detectOrientation(canvas());
    expect(v).toEqual({ suggestDegrees: 270, confidence: 0.9 });
  });

  it('a null orientation is reported as 0 with no confidence', async () => {
    mocks.createWorker.mockResolvedValue({ detect: mocks.detect });
    mocks.detect.mockResolvedValue({ data: { orientation_degrees: null } });
    const v = await detectOrientation(canvas());
    expect(v).toEqual({ suggestDegrees: 0, confidence: null });
  });
});
