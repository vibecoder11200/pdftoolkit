import { useCallback, useRef, useState } from 'react';
import {
  deliveryOverall,
  retentionBudgetOk,
  type DeliveryReport,
} from './delivery-report';
import { deliverBytes, deliverBytesMulti, type DeliverEntry } from './download';
import { isDesktopSaveAvailable } from './desktop-save';

/*
 * Phase-3 delivery state for tool pages: one deliver call site per tool
 * that consumes the typed report, retains failed bytes ONLY within the
 * explicit retry budget, and re-delivers failed entries with their ORIGINAL
 * artifact ids (the success ledger — delivered entries are never re-sent).
 * Complete/dispatched/cancelled reports are not surfaced; partial/failed
 * render the shared DeliveryReportBar.
 *
 * v0.13.0 phase 2 (ADDITIVE): deliverSingle packs the ZIP-export path —
 * one artifact through deliverBytes (native Save-As on desktop, one
 * download on web), ledger identity + retry routed by mime so a failed zip
 * save retries AS A ZIP, never through the multi/session-writer path.
 */

let runCounter = 0;

export interface UseDeliveryApi {
  report: DeliveryReport | null;
  deliver: (entries: DeliverEntry[], mime?: string) => Promise<DeliveryReport>;
  deliverSingle: (bytes: Uint8Array, filename: string, mime?: string) => Promise<DeliveryReport>;
  retry: () => Promise<DeliveryReport | null>;
  dismiss: () => void;
  clear: () => void;
  canRetry: boolean;
}

export function useDelivery(): UseDeliveryApi {
  const [report, setReport] = useState<DeliveryReport | null>(null);
  const entriesRef = useRef<DeliverEntry[] | null>(null);
  const mimeRef = useRef('application/pdf');
  const budgetOkRef = useRef<boolean>(true);

  const deliver = useCallback(async (entries: DeliverEntry[], mime?: string) => {
    runCounter += 1;
    const runId = `r${runCounter}-${Date.now().toString(36)}`;
    const tagged = entries.map((e, i) => ({
      ...e,
      artifactId: e.artifactId ?? `${runId}:${i}`,
    }));
    // ALWAYS re-stamp: a prior ZIP run must not leave 'application/zip'
    // stranded here — split-tool pairs a no-mime deliver() with the zip
    // deliverSingle path, and a stale mime would reroute the retry of a
    // later LOOSE run through the single-zip path (review P1 2026-11-21).
    mimeRef.current = mime ?? 'application/pdf';
    entriesRef.current = retentionBudgetOk(tagged) ? tagged : null;
    budgetOkRef.current = retentionBudgetOk(tagged);
    const r = await deliverBytesMulti(tagged, mimeRef.current);
    if (r.overall === 'complete' || r.overall === 'dispatched' || r.overall === 'cancelled') {
      setReport(null);
    } else {
      setReport(r);
    }
    return r;
  }, []);

  const deliverSingle = useCallback(
    async (bytes: Uint8Array, filename: string, mime = 'application/zip') => {
      runCounter += 1;
      const runId = `r${runCounter}-${Date.now().toString(36)}`;
      const entry: DeliverEntry = { bytes, filename, artifactId: `${runId}:zip` };
      const ok = retentionBudgetOk([entry]);
      entriesRef.current = ok ? [entry] : null;
      budgetOkRef.current = ok;
      mimeRef.current = mime;
      const delivered = await deliverBytes(bytes, filename, 'download', mime);
      if (!delivered) {
        // Picker cancel is NOT a failure: no report, no "Hoàn tất" (v0.13
        // audit P2-6). Consumers treat 'cancelled' as "stay ready".
        setReport(null);
        return { overall: 'cancelled', entries: [] } satisfies DeliveryReport;
      }
      const saved = isDesktopSaveAvailable();
      const result: DeliveryReport = {
        overall: saved ? 'complete' : 'dispatched',
        entries: [
          {
            artifactId: entry.artifactId!,
            filename,
            status: saved ? 'saved' : 'dispatched',
          },
        ],
      };
      setReport(null);
      return result;
    },
    [],
  );

  const retry = useCallback(async () => {
    const current = report;
    const bytes = entriesRef.current;
    if (!current || !bytes) return null;
    const failedIds = new Set(
      current.entries.filter((e) => e.status === 'failed').map((e) => e.artifactId),
    );
    const failedEntries = bytes.filter(
      (e) => e.artifactId !== undefined && failedIds.has(e.artifactId),
    );
    if (failedEntries.length === 0) return null;
    if (mimeRef.current === 'application/zip') {
      // The ZIP single path retries AS A ZIP (deliverBytes — native Save-As
      // on desktop, one download on web), never the multi/session writer.
      const single = await deliverSingle(
        failedEntries[0]!.bytes,
        failedEntries[0]!.filename,
        'application/zip',
      );
      return single;
    }
    const r = await deliverBytesMulti(failedEntries, mimeRef.current ?? 'application/pdf');
    const merged = current.entries.map((e) => {
      const replacement = r.entries.find((x) => x.artifactId === e.artifactId);
      return replacement ?? e;
    });
    const next: DeliveryReport = { overall: deliveryOverall(merged), entries: merged };
    if (next.overall === 'complete' || next.overall === 'dispatched') setReport(null);
    else setReport(next);
    return next;
  }, [report, deliverSingle]);

  const dismiss = useCallback(() => setReport(null), []);

  const clear = useCallback(() => {
    entriesRef.current = null;
    setReport(null);
  }, []);

  return { report, deliver, deliverSingle, retry, dismiss, clear, canRetry: budgetOkRef.current };
}
