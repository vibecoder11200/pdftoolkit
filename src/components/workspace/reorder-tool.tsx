import { useEffect, useRef, useState } from 'react';
import { isEncryptedError } from '../../lib/suggest';
import { useTranslation } from 'react-i18next';
import { useDropFiles } from '../../hooks/use-drop-files';
import { takePendingFiles } from '../../lib/handoff';
import { useThumbnails } from '../../hooks/use-thumbnails';
import { engine } from '../../engine/client';
import { deliverBytes } from '../../lib/download';
import { formatBytes } from '../../lib/format';
import { Dropzone } from '../ui/dropzone';
import { Button } from '../ui/button';
import { SaveElsewhereButton } from '../ui/save-elsewhere-button';
import { WorkspaceShell } from './workspace-shell';
import { ContinueChip } from './continue-chip';
import { useLastOutput } from '../../hooks/use-last-output';
import { ThumbnailStrip } from './thumbnail-strip';

export function ReorderTool() {
  const { t, i18n } = useTranslation();
  const { files, error: fileError, add, clear } = useDropFiles();
  const { lastOutput, keep } = useLastOutput();
  // Home-sheet handoff (one-shot take; StrictMode's double effect adds nothing).
  useEffect(() => {
    const taken = takePendingFiles();
    if (taken?.files.length) void add([taken.files[0]]);
  }, [add]);

  // `order` is the full permutation: display position -> original 1-based page.
  const [order, setOrder] = useState<number[]>([]);
  const [numPages, setNumPages] = useState(0);
  const [progress, setProgress] = useState<{ value: number; label: string } | null>(null);
  const [runErrorKey, setRunErrorKey] = useState<string | null>(null);
  const [loadErrorKey, setLoadErrorKey] = useState<string | null>(null);
  const genRef = useRef(0);
  const lng = i18n.resolvedLanguage === 'en' ? 'en' : 'vi';

  const src = files.length > 0 ? files[0] : null;

  useEffect(() => {
    const gen = (genRef.current += 1);
    setLoadErrorKey(null);
    if (!src) {
      setNumPages(0);
      setOrder([]);
      return;
    }
    void (async () => {
      try {
        const { info } = await engine.loadPdf(src.bytes);
        if (genRef.current !== gen) return;
        setNumPages(info.numPages);
        setOrder(Array.from({ length: info.numPages }, (_, i) => i + 1));
      } catch (e) {
        if (genRef.current !== gen) return;
        setNumPages(0);
        setOrder([]);
        setLoadErrorKey(isEncryptedError(e) ? 'file_locked' : 'reorder.error_load');
      }
    })();
  }, [src]);

  // Keyed by ORIGINAL page number, not display position: dragging while a
  // render is pending keeps each blob URL attached to the right page.
  const thumbJobs =
    src && numPages > 0
      ? Array.from({ length: numPages }, (_, i) => ({
          id: `p${i + 1}`,
          bytes: src.bytes,
          page: i + 1,
          version: genRef.current,
        }))
      : [];
  const { urlFor, observe } = useThumbnails(thumbJobs);

  const move = (fromPos: number, toPos: number) => {
    setOrder((prev) => {
      const fi = fromPos - 1;
      const ti = toPos - 1;
      if (fi < 0 || ti < 0 || fi >= prev.length || ti >= prev.length) return prev;
      const arr = [...prev];
      const [moved] = arr.splice(fi, 1);
      arr.splice(ti, 0, moved);
      return arr;
    });
  };

  const step = (index: number, delta: -1 | 1) => {
    setOrder((prev) => {
      const j = index + delta;
      if (index < 0 || j < 0 || index >= prev.length || j >= prev.length) return prev;
      const arr = [...prev];
      [arr[index], arr[j]] = [arr[j], arr[index]];
      return arr;
    });
  };

  const run = async (dest: 'download' | 'pick' = 'download') => {
    setRunErrorKey(null);
    if (!src || order.length === 0) {
      setRunErrorKey('reorder.error_no_file');
      return;
    }
    try {
      setProgress({ value: 20, label: t('reorder.progress_working', { count: order.length }) });
      const out = await engine.reorderPages(src.bytes, order);
      if (await deliverBytes(out, 'reordered.pdf', dest)) {
        setProgress({ value: 100, label: t('reorder.progress_done') });
        keep(out, 'reordered.pdf');
      } else {
        setProgress(null); // picker cancelled — not an error
      }
    } catch {
      setRunErrorKey('reorder.error_save');
      setProgress(null);
    }
  };

  const resetAll = () => {
    clear();
    setOrder([]);
    setNumPages(0);
    setProgress(null);
    setRunErrorKey(null);
    setLoadErrorKey(null);
  };

  const error = fileError ?? (runErrorKey ? t(runErrorKey) : null) ?? (loadErrorKey ? t(loadErrorKey) : null);

  return (
    <WorkspaceShell
      title={t('reorder.title')}
      meta={
        src
          ? t('meta.file_pages', {
                name: src.file.name,
                count: order.length,
                size: formatBytes(src.file.size, lng === 'vi' ? 'vi-VN' : 'en-US'),
              })
          : undefined
      }
      steps={[
        { key: 'pick', label: t('steps.pick'), state: src ? 'done' : 'now' },
        { key: 'configure', label: t('steps.configure'), state: src ? 'now' : 'todo' },
        { key: 'download', label: t('steps.download'), state: 'todo' },
      ]}
      error={error}
      side={
        <>
          <Button onClick={() => void run()} disabled={!src || order.length === 0}>
            {t('reorder.cta')}
          </Button>
          <SaveElsewhereButton
            disabled={!src || order.length === 0}
            onClick={() => void run('pick')}
          />
          {lastOutput ? (
            <ContinueChip bytes={lastOutput.bytes} filename={lastOutput.filename} />
          ) : null}
          {progress ? null : (
            <span className="text-[13px] text-text-muted">{t('reorder.progress_idle')}</span>
          )}
        </>
      }
      progress={progress}
      onReset={resetAll}
      onReselectAll={() =>
        setOrder((prev) =>
          prev.length > 0
            ? Array.from({ length: prev.length }, (_, i) => i + 1)
            : Array.from({ length: numPages }, (_, i) => i + 1),
        )
      }
    >
      <Dropzone
        title={t('reorder.dropzone_title')}
        hint={t('reorder.dropzone_hint')}
        accept="application/pdf,.pdf"
        multiple={false}
        onFiles={(f) => {
          if (f.length === 0) return;
          clear();
          void add([f[0]]);
        }}
      />
      {order.length > 0 ? (
        <>
          <div className="mt-3.5 mb-2.5 flex flex-wrap items-center gap-2 text-[13px] text-text-muted">
            <span className="font-bold text-text-primary">
              {t('reorder.page_count', { count: order.length })}
            </span>
            <span>· {t('reorder.thumb_hint')}</span>
          </div>
          <ThumbnailStrip
            pages={order.map((orig, idx) => ({
              key: `p${orig}`,
              pageNumber: idx + 1,
              url: urlFor(`p${orig}`),
              selected: true,
            }))}
            fullscreenTitle={(n) => t('reorder.fs_title', { n })}
            closeLabel={t('reorder.fs_close')}
            register={observe}
            onToggle={() => {}}
            onMove={(from, to) => move(from, to)}
            keyboardMoveHint={t('a11y.keyboard_move_hint')}
          />
          <ol className="mt-3 flex flex-col gap-2" aria-label={t('reorder.title')}>
            {order.map((orig, idx) => (
              <li
                key={`reorder-row-${orig}`}
                className="flex items-center gap-2 rounded-lg border border-border-default p-2 text-[13.5px]"
              >
                <span className="font-bold tabular-nums">
                  {t('reorder.position', { n: idx + 1 })}
                </span>
                <span className="text-text-muted">{t('reorder.source_page', { n: orig })}</span>
                <span className="ml-auto flex gap-2">
                  <button
                    type="button"
                    aria-label={t('reorder.move_up', { n: idx + 1 })}
                    disabled={idx === 0}
                    onClick={() => step(idx, -1)}
                    className="min-h-10 min-w-10 rounded-lg border border-border-strong disabled:opacity-40"
                  >
                    {t('reorder.up')}
                  </button>
                  <button
                    type="button"
                    aria-label={t('reorder.move_down', { n: idx + 1 })}
                    disabled={idx === order.length - 1}
                    onClick={() => step(idx, 1)}
                    className="min-h-10 min-w-10 rounded-lg border border-border-strong disabled:opacity-40"
                  >
                    {t('reorder.down')}
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </WorkspaceShell>
  );
}

// token-mapped
