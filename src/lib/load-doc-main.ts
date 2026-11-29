/**
 * Main-thread PDF load with the SAME normalize contract as the engine's
 * `loadDoc` (v0.13 audit P1-3). Only the MAIN-THREAD pdf-lib consumers use
 * this: metadata and sign. (p12 runs inside the worker, so it calls `loadDoc`
 * directly; bookmarks is node/test-side and also uses `loadDoc`.) The decrypt
 * runs inside the engine worker (qpdf MEMFS is worker-owned), so the main
 * thread never instantiates the 1.33MB wasm.
 *
 * `bytes` is copied before crossing to the worker — callers keep their file
 * bytes (the engine client transfers large buffers by default).
 */
import { PDFDocument } from 'pdf-lib';
import { engine } from '../engine/client';
import {
  MAX_IMPLICIT_DECRYPT_BYTES,
  PdfLockedError,
  isEncryptedLoadError,
} from './pdf-locked-error';

export async function loadDocMain(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes.slice());
  } catch (e) {
    if (!isEncryptedLoadError(e)) throw e;
    if (bytes.byteLength > MAX_IMPLICIT_DECRYPT_BYTES) throw new PdfLockedError();
    const normalized = await engine.decryptEmptyPassword(bytes.slice());
    if (!normalized) throw new PdfLockedError();
    return PDFDocument.load(normalized);
  }
}
