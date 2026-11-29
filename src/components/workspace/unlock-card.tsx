import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '../ui/button';

/**
 * ONE unlock affordance for every tool that can hold a password-locked PDF
 * (v0.13 audit P1-3). Empty submits are allowed on purpose — owner-only
 * files are already normalized by the engine, and hiding the pre-check makes
 * a wrong password a translated message instead of a silent no-op.
 */
export function UnlockCard({
  onUnlock,
  busy = false,
}: {
  onUnlock: (password: string) => Promise<boolean>;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const submit = async () => {
    setFailed(false);
    setPending(true);
    const ok = await onUnlock(password);
    setPending(false);
    if (ok) setPassword('');
    else setFailed(true);
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13.5px] text-text-primary">{t('file_locked')}</p>
      <label className="block text-sm">
        <span className="mb-1 block font-bold">{t('unlock_password_label')}</span>
        <input
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !pending && !busy) void submit();
          }}
          placeholder={t('unlock_password_placeholder')}
          className="min-h-11 w-full rounded-lg border border-border-strong px-3.5 text-sm"
        />
      </label>
      {failed ? (
        <p role="alert" className="text-[13px] text-danger">
          {t('unlock_wrong_password')}
        </p>
      ) : null}
      <Button variant="secondary" disabled={pending || busy} onClick={() => void submit()}>
        {t('unlock_submit')}
      </Button>
      <Link to="/tools/encrypt" className="text-[13px] font-semibold text-accent hover:underline">
        {t('file_locked_cta')}
      </Link>
    </div>
  );
}
