import { useState } from 'react';
import { engine } from '../engine/client';

/**
 * Working-copy unlock for tools that hold a dropped file (v0.13 audit P1-3).
 * A successfully decrypted copy is pinned to the exact source bytes it came
 * from, so a new drop can never inherit the previous file's decryption
 * (same contract as fill-form's `decrypted` state).
 *
 * Empty passwords are allowed: owner-permission-only files no longer reach
 * this path (the engine normalizes them), so an empty submit on a real
 * password simply fails and the card reports `unlock_wrong_password`.
 */
export function useUnlockedSource(source: { bytes: Uint8Array } | null): {
  workingBytes: Uint8Array | null;
  unlock: (password: string) => Promise<boolean>;
} {
  const [unlocked, setUnlocked] = useState<{ for: Uint8Array; bytes: Uint8Array } | null>(null);
  const workingBytes = source
    ? unlocked && unlocked.for === source.bytes
      ? unlocked.bytes
      : source.bytes
    : null;
  const unlock = async (password: string): Promise<boolean> => {
    if (!source) return false;
    try {
      const plain = await engine.decryptPdf(source.bytes, password);
      setUnlocked({ for: source.bytes, bytes: plain });
      return true;
    } catch {
      // qpdf exits non-zero for every decrypt failure; wrong password is the
      // overwhelmingly common one (same mapping as the encrypt tool).
      return false;
    }
  };
  return { workingBytes, unlock };
}
