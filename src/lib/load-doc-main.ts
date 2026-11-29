/**
 * Main-thread PDF load with the SAME normalize contract as the engine's
 * `loadDoc` (v0.13 audit P1-3). Only the four main-thread pdf-lib consumers
 * use this (metadata, sign, p12 placeholder builds, bookmarks): the decrypt
 * itself still runs inside the engine worker (qpdf MEMFS is worker-owned),
 * so the main thread never instantiates the 1.33MB wasm.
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
