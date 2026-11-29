import type { TFunction } from 'i18next';
import type { ErrorDetail } from '../components/ui/error-banner';
import { isEncryptedError } from './suggest';

/**
 * ONE load-failure mapping for every tool (v0.13 audit P1-3). Password-locked
 * input becomes the single translated message + the "unlock with the decrypt
 * tool" action (ErrorDetail.locked → ErrorBanner renders the link); anything
 * else keeps the caller's translated "unreadable" copy — never pdf-lib's raw
 * English. Use as the `legacy` argument of engineErrorDetail so the crash
 * branch keeps its Retry affordance.
 */
export function mapLoadError(
  e: unknown,
  t: TFunction,
  fallbackKey: string,
  values?: Record<string, unknown>,
): string | ErrorDetail {
  if (isEncryptedError(e)) {
    return { title: t('file_locked'), detail: t('file_locked_hint'), locked: true };
  }
  return t(fallbackKey, values);
}

/** String-only variant for call sites whose error state cannot carry an
 * ErrorDetail (legacy `useState<string|null>` tools). Same mapping, no link. */
export function mapLoadErrorText(
  e: unknown,
  t: TFunction,
  fallbackKey: string,
  values?: Record<string, unknown>,
): string {
  return isEncryptedError(e) ? t('file_locked') : t(fallbackKey, values);
}
