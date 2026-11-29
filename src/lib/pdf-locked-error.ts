/**
 * Typed refusal for PDFs whose USER password is non-empty (v0.13 audit P1-3).
 *
 * Lives in its own tiny module so BOTH realms can reference the class without
 * pulling the engine: the worker throws it from `loadDoc`, the main thread
 * throws it from `loadDocMain`, and the UI matches it by name
 * (`isEncryptedError` in src/lib/suggest.ts — comlink preserves name/message).
 *
 * The message deliberately contains "encrypted" as well: the pre-v0.13 UI
 * matcher keyed on `/encrypted/i`, so an old page talking to a new worker (or
 * vice versa) still classifies the refusal correctly.
 */
export class PdfLockedError extends Error {
  constructor() {
    super('pdftoolkit: PDF is encrypted (locked, cannot open with empty password)');
    this.name = 'PdfLockedError';
  }
}

/** Above this size an implicit owner-only decrypt is refused instead of run:
 * qpdf has no timeout and its module-wide lock serializes every engine op, so
 * a crafted/huge file could pin the engine for minutes. 64MB exceeds every
 * realistic document except giant scans (which users encrypt with a real
 * password anyway). */
export const MAX_IMPLICIT_DECRYPT_BYTES = 64 * 1024 * 1024;

/** pdf-lib's EncryptedPDFError has name "Error" at runtime — the message is
 * the reliable half (same finding as the v0.8.0 unlock CTA). */
export function isEncryptedLoadError(e: unknown): boolean {
  return e instanceof Error && /encrypted/i.test(e.message);
}
