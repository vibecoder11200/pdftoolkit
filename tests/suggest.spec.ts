import { describe, expect, it } from 'vitest';
import { buildSuggestions } from '../src/lib/suggest';
import type { PdfInfo } from '../src/engine/pdf-lib';

// buildSuggestions takes an injectable loadPdfInfo so these tests never touch
// the Worker. Node's File (undici) supports slice()/arrayBuffer(), which is
// all the tier-1 magic sniff needs.
function pdfFile(name = 'doc.pdf', size = 1024): File {
  const bytes = new Uint8Array(Math.max(size, 8));
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // %PDF-1.4
  return new File([bytes], name, { type: 'application/pdf' });
}

function bytesFile(name: string, content: string, type: string): File {
  return new File([new TextEncoder().encode(content)], name, { type });
}

const okLoader = async (bytes: Uint8Array): Promise<PdfInfo> =>
  ({
    numPages: 2,
    pageInfos: [],
    fingerprint: 'f',
    fileSizeBytes: bytes.byteLength,
  }) as PdfInfo;

const lockedLoader = async (): Promise<PdfInfo> => {
  const err = new Error(
    'Input document to `PDFDocument.load` is encrypted. You can use `PDFDocument.load(bytes, { ignoreEncryption: true })`.',
  );
  err.name = 'EncryptedPDFError';
  throw err;
};

/** v0.13: the engine's typed refusal for a non-empty USER password. */
const typedLockedLoader = async (): Promise<PdfInfo> => {
  const err = new Error('pdftoolkit: PDF is encrypted (locked, cannot open with empty password)');
  err.name = 'PdfLockedError';
  throw err;
};

const corruptLoader = async (bytes: Uint8Array): Promise<PdfInfo> => {
  // Corrupt exactly one file in mixed batches: the small one.
  if (bytes.byteLength <= 1024) throw new Error('Cannot parse broken document');
  return okLoader(bytes);
};

const longLoader = async (bytes: Uint8Array): Promise<PdfInfo> =>
  ({
    numPages: 5,
    pageInfos: [],
    fingerprint: 'f',
    fileSizeBytes: bytes.byteLength,
  }) as PdfInfo;

const neverLoader = (): Promise<PdfInfo> => new Promise(() => undefined);

describe('buildSuggestions — tier 1', () => {
  it('single PDF → compress first, plus the all-tools grid', async () => {
    const r = await buildSuggestions([pdfFile()], { loadPdfInfo: okLoader });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['compress', 'watermark']);
    expect(r.showAllTools).toBe(true);
    expect(r.rejected).toEqual([]);
  });

  it('two PDFs → merge only; no all-tools grid', async () => {
    const r = await buildSuggestions([pdfFile('a.pdf'), pdfFile('b.pdf')], { loadPdfInfo: okLoader });
    // compress is single-file — ranking it for a multi-PDF set made the sheet
    // route N files into a tool that silently keeps only the first.
    expect(r.suggestions.map((s) => s.slug)).toEqual(['merge']);
    expect(r.showAllTools).toBe(false);
  });

  it('PDF + image mix → compress for the PDF, img-to-pdf for the images', async () => {
    const r = await buildSuggestions([pdfFile('a.pdf'), bytesFile('photo.jpg', 'x', 'image/jpeg')], {
      loadPdfInfo: okLoader,
    });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['compress', 'watermark', 'img-to-pdf']);
    // Compress is single-file: the mixed drop means only the PDF gets loaded,
    // so the ranked row must say so instead of implying the whole set goes in.
    expect(r.suggestions[0].partial).toBe(true);
  });

  it('lone PDF keeps the compress row unmarked (nothing is dropped)', async () => {
    const r = await buildSuggestions([pdfFile('a.pdf')], { loadPdfInfo: okLoader });
    expect(r.suggestions[0].partial).toBeUndefined();
  });

  it('images only → img-to-pdf top, no PDF suggestions', async () => {
    const r = await buildSuggestions(
      [bytesFile('a.png', 'x', 'image/png'), bytesFile('b.jpeg', 'x', 'image/jpeg')],
      { loadPdfInfo: okLoader },
    );
    expect(r.suggestions.map((s) => s.slug)).toEqual(['img-to-pdf']);
    expect(r.showAllTools).toBe(false);
  });

  it('webp is NOT suggested img-to-pdf — it lands in rejected', async () => {
    const r = await buildSuggestions([bytesFile('pic.webp', 'x', 'image/webp')], { loadPdfInfo: okLoader });
    expect(r.suggestions).toEqual([]);
    expect(r.rejected).toEqual([{ name: 'pic.webp', reason: 'unsupported' }]);
  });

  it('a .pdf-named file without PDF magic is rejected as not-pdf', async () => {
    const r = await buildSuggestions([bytesFile('fake.pdf', 'hello world', 'application/pdf')], {
      loadPdfInfo: okLoader,
    });
    expect(r.suggestions).toEqual([]);
    expect(r.rejected).toEqual([{ name: 'fake.pdf', reason: 'not-pdf' }]);
  });

  it('heic is refused regardless of extension casing', async () => {
    const r = await buildSuggestions([bytesFile('IMG_0001.HEIC', 'x', 'image/heic')], {
      loadPdfInfo: okLoader,
    });
    expect(r.rejected).toEqual([{ name: 'IMG_0001.HEIC', reason: 'heic-refused' }]);
  });

  it('over 200MB is rejected as too-large', async () => {
    const big = pdfFile('huge.pdf', 201 * 1024 * 1024);
    const r = await buildSuggestions([big], { loadPdfInfo: okLoader });
    expect(r.rejected).toEqual([{ name: 'huge.pdf', reason: 'too-large' }]);
  });
});

describe('buildSuggestions — tier 2 (worker parse, injectable)', () => {
  it('locked PDF → encrypt with decrypt mode first', async () => {
    const r = await buildSuggestions([pdfFile('locked.pdf')], { loadPdfInfo: lockedLoader });
    expect(r.suggestions[0]).toEqual({
      slug: 'encrypt',
      mode: 'decrypt',
      reasonKey: 'home.reason_decrypt',
    });
    expect(r.showAllTools).toBe(false);
  });

  it('typed PdfLockedError (v0.13 engine refusal) routes the same decrypt row', async () => {
    const r = await buildSuggestions([pdfFile('locked.pdf')], { loadPdfInfo: typedLockedLoader });
    expect(r.suggestions[0]).toMatchObject({ slug: 'encrypt', mode: 'decrypt' });
    expect(r.rejected).toEqual([]);
  });

  it('locked PDF beside other files marks the decrypt row partial', async () => {
    const r = await buildSuggestions([pdfFile('locked.pdf'), bytesFile('photo.jpg', 'x', 'image/jpeg')], {
      loadPdfInfo: lockedLoader,
    });
    expect(r.suggestions[0]).toEqual({
      slug: 'encrypt',
      mode: 'decrypt',
      reasonKey: 'home.reason_decrypt',
      partial: true,
    });
  });

  it('corrupt PDF → unsupported row, remaining PDFs still suggest', async () => {
    const r = await buildSuggestions([pdfFile('broken.pdf'), pdfFile('good.pdf', 2048)], {
      loadPdfInfo: corruptLoader,
    });
    expect(r.rejected).toEqual([{ name: 'broken.pdf', reason: 'corrupt' }]);
    expect(r.suggestions.map((s) => s.slug)).toEqual(['compress', 'watermark']);
  });

  it('tier-2 is skipped past the file cap — no locked detection', async () => {
    const four = [pdfFile('1.pdf'), pdfFile('2.pdf'), pdfFile('3.pdf'), pdfFile('4.pdf')];
    const r = await buildSuggestions(four, { loadPdfInfo: lockedLoader });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['merge']);
    expect(r.suggestions[0].mode).toBeUndefined();
  });

  it('tier-2 is skipped past the size cap (>10MB per file)', async () => {
    const r = await buildSuggestions([pdfFile('big.pdf', 11 * 1024 * 1024)], {
      loadPdfInfo: lockedLoader,
    });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['compress', 'watermark']);
    expect(r.suggestions[0].mode).toBeUndefined();
  });

  it('timeout downgrades to tier-1 instead of guessing', async () => {
    const r = await buildSuggestions([pdfFile('slow.pdf')], { loadPdfInfo: neverLoader });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['compress', 'watermark']);
    expect(r.rejected).toEqual([]);
  }, 10_000);

  it('single PDF with ≥3 parsed pages → page-numbers ranked below watermark (finding 8)', async () => {
    const r = await buildSuggestions([pdfFile()], { loadPdfInfo: longLoader });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['compress', 'watermark', 'page-numbers']);
    expect(r.suggestions[2].reasonKey).toBe('home.reason_page_numbers');
  });

  it('single PDF with <3 pages → no page-numbers even when tier-2 ran', async () => {
    const r = await buildSuggestions([pdfFile()], { loadPdfInfo: okLoader });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['compress', 'watermark']);
  });

  it('tier-2 timeout → page-numbers NEVER suggested on the count-free path', async () => {
    const r = await buildSuggestions([pdfFile('slow.pdf')], { loadPdfInfo: neverLoader });
    expect(r.suggestions.map((s) => s.slug)).not.toContain('page-numbers');
  }, 10_000);

  it('tier-2 skipped (size cap) → page-numbers NEVER suggested', async () => {
    const r = await buildSuggestions([pdfFile('big.pdf', 11 * 1024 * 1024)], {
      loadPdfInfo: longLoader,
    });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['compress', 'watermark']);
  });

  it('locked PDF → neither watermark nor page-numbers', async () => {
    const r = await buildSuggestions([pdfFile('l.pdf')], { loadPdfInfo: lockedLoader });
    expect(r.suggestions.map((s) => s.slug)).toEqual(['encrypt', 'compress']);
    expect(r.suggestions[0].mode).toBe('decrypt');
  });
});
