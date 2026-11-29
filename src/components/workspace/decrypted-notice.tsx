import { useTranslation } from 'react-i18next';

/**
 * One-line disclosure for owner-permission-only input (v0.13 audit P1-3):
 * the engine normalized the file, so the produced copy is no longer
 * encrypted / permission-restricted. Quiet, not a modal — the user only
 * needs to know the output differs from the upload.
 */
export function DecryptedNotice({ show }: { show: boolean }) {
  const { t } = useTranslation();
  if (!show) return null;
  return <p className="text-[12.5px] text-text-muted">{t('file_decrypted_notice')}</p>;
}
