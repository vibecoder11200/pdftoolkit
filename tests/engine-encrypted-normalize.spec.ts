import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import * as qpdfModule from '../src/engine/qpdf';
import {
  MAX_IMPLICIT_DECRYPT_BYTES,
  PdfLockedError,
  applyAnnotate,
  cropPages,
  docHasDigitalSignature,
  editTextRuns,
  loadDoc,
  loadPdf,
  mergePdfs,
  redactFinalize,
  rotatePages,
} from '../src/engine/pdf-lib';
import { isEncryptedError } from '../src/lib/suggest';
import { pageCountOf } from './helpers/text-assert';

const here = dirname(fileURLToPath(import.meta.url));
const bytes = (name: string): Uint8Array => new Uint8Array(readFileSync(join(here, 'fixtures', name)));
const SMALL = bytes('fixture-small.pdf');
const OWNER_ONLY = bytes('fixture-owner-only.pdf');
const USER_PASS = bytes('fixture-user-pass.pdf');
const COMPARE_A = bytes('fixture-compare-a.pdf');
const SIGNED_OWNER_ONLY = bytes('fixture-signed-owner-only.pdf');

describe('encrypted-input normalize (v0.13 audit P1-3)', () => {
  it('owner-permission-only input loads transparently (empty user password)', async () => {
    const { info } = await loadPdf(OWNER_ONLY);
    expect(info.numPages).toBe(40);
    expect(info.wasDecrypted).toBe(true);
    // fingerprint/size stay bound to the ORIGINAL upload.
    expect(info.fileSizeBytes).toBe(OWNER_ONLY.byteLength);
    expect(info.fingerprint).not.toBe('');
  });

  it('clean input never touches qpdf and reports wasDecrypted false', async () => {
    const spy = vi.spyOn(qpdfModule, 'decryptWithEmptyPassword');
    try {
      const { info } = await loadPdf(SMALL);
      expect(info.numPages).toBe(2);
      expect(info.wasDecrypted).toBe(false);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('a real user password raises the typed PdfLockedError (name + message layers)', async () => {
    await expect(loadPdf(USER_PASS)).rejects.toMatchObject({ name: 'PdfLockedError' });
    try {
      await loadPdf(USER_PASS);
      throw new Error('expected PdfLockedError');
    } catch (e) {
      expect(e).toBeInstanceOf(PdfLockedError);
      expect((e as Error).message).toMatch(/encrypted/i);
      // comlink round-trip only preserves name/message — the UI matcher must
      // accept BOTH layers (suggest.isEncryptedError).
      expect(isEncryptedError(e)).toBe(true);
      expect(isEncryptedError(Object.assign(new Error('x'), { name: 'PdfLockedError' }))).toBe(true);
    }
  });

  it('merge consumes owner-only input page-for-page (audit: 4/44 regression)', async () => {
    const out = await mergePdfs([SMALL, OWNER_ONLY, COMPARE_A]);
    expect(await pageCountOf(out)).toBe(44);
  });

  it('mutating ops run on owner-only input', async () => {
    const rotated = await rotatePages(OWNER_ONLY, [1], 90);
    const { info } = await loadPdf(rotated);
    expect(info.pageInfos[0]!.rotation).toBe(90);
    expect(info.pageInfos[1]!.rotation).toBe(0);
  });

  it('signed + owner-only keeps the signature refusal after normalize', async () => {
    const { doc } = { doc: await loadDoc(SIGNED_OWNER_ONLY) };
    expect(docHasDigitalSignature(doc)).toBe(true);

    await expect(
      applyAnnotate(SIGNED_OWNER_ONLY, { stamps: [], annots: [] }, new Uint8Array()),
    ).rejects.toThrow(/digital signature/i);
    await expect(
      editTextRuns(
        SIGNED_OWNER_ONLY,
        {
          runs: [
            {
              page: 1,
              rect: { x: 10, y: 10, w: 40, h: 12 },
              baselineY: 12,
              text: 'PDF',
              replacement: 'X',
            },
          ],
        },
        new Uint8Array(),
      ),
    ).rejects.toThrow(/digital signature/i);
    await expect(
      cropPages(SIGNED_OWNER_ONLY, [{ page: 1, rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } }]),
    ).rejects.toThrow(/digital signature/i);
    await expect(redactFinalize(SIGNED_OWNER_ONLY, { secrets: ['PDFTOOLKIT'] })).rejects.toThrow(
      /digital signature/i,
    );
  });

  it('owner-only normalize is capped (no qpdf run above the budget)', async () => {
    // A real >64MB owner-only fixture is not shipped (generator cost); the
    // cap is a plain comparison on the input length before decrypt — pin the
    // constant so lowering it silently cannot go unnoticed.
    expect(MAX_IMPLICIT_DECRYPT_BYTES).toBe(64 * 1024 * 1024);
  });
});
