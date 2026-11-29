import { useSyncExternalStore } from 'react';

import { deliverBytesMulti } from './download';
import { beginJob, endJob } from './jobs';
import {
  BatchQueue,
  CancelledError,
  type QueueItem,
  type QueueItemState,
  type QueueOperation,
} from './batch-queue';
import { engine } from '../engine/client';
import i18n from '../i18n';
import {
  PAGE_NUMBERS_DEFAULT_PRESET,
  presetConfig,
  presetScope,
  type PageNumbersPreset,
} from './page-numbers-config';
import { carryOverBookmarks } from './outline-carry';
import type { OrganizePagePlan } from '../engine/pdf-lib';

/*
 * Phase-7 queue UI wiring: singleton BatchQueue with REAL merge/compress
 * adapters (engine worker), delivery through the phase-3 contract
 * (deliverBytesMulti → typed report → ledger), and the phase-3 job
 * lifecycle: the queue holds an active job while ANY work can resume
 * (queued/running/awaiting-input/paused/failed) so the updater/restart
 * confirmation accurately includes queue work. Extending the registry to
 * further tool executors (OCR arbitration, page numbers …) is recorded
 * follow-up in the phase report.
 */

/** Extending this registry is follow-up work (see phase report). */
export function buildQueueRegistry(): Map<string, QueueOperation> {
  const map = new Map<string, QueueOperation>();
  map.set('merge', {
    id: 'merge',
    cardinality: { in: 'many', out: 'one' },
    acceptsPdf: true,
    run: async (inputs, _options, ctx) => {
      const parts: Uint8Array[] = [];
      for (const f of inputs) {
        if (ctx.shouldStop()) throw new CancelledError();
        parts.push(new Uint8Array(await f.arrayBuffer()));
      }
      const out = await engine.mergePdfs(parts);
      ctx.onProgress(0.9);
      return [
        {
          // stable per item+step: retry re-delivers exactly this identity
          artifactId: ctx.itemId + ':merge:0',
          filename: 'gop-tai-lieu.pdf',
          bytes: out,
          mime: 'application/pdf',
        },
      ];
    },
  });
  // Phase-8: diagnostics/report vs repair adapters (plan: register both in
  // operations/queue). Report is TERMINAL (json out, not PDF).
  map.set('diagnose', {
    id: 'diagnose',
    cardinality: { in: 'one', out: 'one' },
    acceptsPdf: true,
    outKind: 'json' as const,
    run: async (inputs, _options, ctx) => {
      const f = inputs[0];
      if (!f) throw new Error('diagnose: missing input');
      if (ctx.shouldStop()) throw new CancelledError();
      const bytes = new Uint8Array(await f.arrayBuffer());
      const { runDiagnostics } = await import('./pdf-diagnostics');
      const report = await runDiagnostics(bytes);
      return [
        {
          artifactId: ctx.itemId + ':diagnose:0',
          filename: f.name.replace(/\.pdf$/i, '') + '-chan-doan.json',
          bytes: new TextEncoder().encode(JSON.stringify(report, null, 2)),
          mime: 'application/json',
        },
      ];
    },
  });
  map.set('repair', {
    id: 'repair',
    cardinality: { in: 'one', out: 'one' },
    acceptsPdf: true,
    run: async (inputs, _options, ctx) => {
      const f = inputs[0];
      if (!f) throw new Error('repair: missing input');
      if (ctx.shouldStop()) throw new CancelledError();
      const bytes = new Uint8Array(await f.arrayBuffer());
      // Typed lock classification (PdfLockedError → queue.err_locked) instead
      // of a raw qpdf exit (v0.13 review M7).
      await engine.loadPdf(bytes);
      const { runRepair } = await import('./pdf-repair');
      const out = await runRepair(bytes, f.name);
      return [
        {
          artifactId: ctx.itemId + ':repair:0',
          filename: out.filename,
          bytes: out.bytes,
          mime: 'application/pdf',
        },
      ];
    },
  });
  map.set('compress', {
    id: 'compress',
    cardinality: { in: 'one', out: 'one' },
    acceptsPdf: true,
    run: async (inputs, _options, ctx) => {
      const f = inputs[0];
      if (!f) throw new Error('compress: missing input');
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (ctx.shouldStop()) throw new CancelledError();
      // Preflight for the typed lock error, then compress the NORMALIZED
      // bytes so an owner-only input yields a plain (unencrypted) output.
      const { info } = await engine.loadPdf(bytes);
      const plain = info.wasDecrypted ? await engine.decryptEmptyPassword(bytes) : null;
      const out = await engine.compressVectorPack(plain ?? bytes);
      ctx.onProgress(0.9);
      const base = f.name.replace(/\.pdf$/i, '');
      return [
        {
          artifactId: ctx.itemId + ':compress:0',
          filename: base + '-nen.pdf',
          bytes: out,
          mime: 'application/pdf',
        },
      ];
    },
  });
  // v0.13.0 phase 4: page-numbers (1→1) + organize (many→1, keep-source-
  // order plan with outline carry-over — the merge-with-bookmarks op).
  // Options are PANEL-supplied; filename artifacts stay locale-INVARIANT
  // (RT finding 11 — every existing adapter ships vi-stemmed names).
  map.set('page-numbers', {
    id: 'page-numbers',
    cardinality: { in: 'one', out: 'one' },
    acceptsPdf: true,
    run: async (inputs, options, ctx) => {
      const f = inputs[0];
      if (!f) throw new Error('page-numbers: missing input');
      if (ctx.shouldStop()) throw new CancelledError();
      const bytes = new Uint8Array(await f.arrayBuffer());
      const raw = (options.preset as number | undefined) ?? PAGE_NUMBERS_DEFAULT_PRESET;
      const preset = ([0, 1, 2, 3] as const).includes(raw as PageNumbersPreset)
        ? (raw as PageNumbersPreset)
        : PAGE_NUMBERS_DEFAULT_PRESET;
      // Scope needs the page count (pdf.js main-thread count; the engine
      // clamp is the backstop only — same posture as the tool).
      let numPages = 0;
      try {
        const { getPageCount } = await import('../engine/pdfjs');
        numPages = await getPageCount(bytes);
      } catch {
        numPages = 0;
      }
      const config = presetConfig(preset, (k) => i18n.t(k));
      const out = await engine.applyPageNumbers(bytes, {
        template: config.template,
        position: config.position,
        margin: config.margin,
        fontSize: config.fontSize,
        startNumber: config.startNumber,
        pages: numPages > 0 ? presetScope(numPages, config) : undefined,
        filename: f.name,
      });
      ctx.onProgress(0.9);
      const base = f.name.replace(/\.pdf$/i, '');
      return [
        {
          artifactId: ctx.itemId + ':page-numbers:0',
          filename: base + '-so-trang.pdf',
          bytes: out,
          mime: 'application/pdf',
        },
      ];
    },
  });
  map.set('organize', {
    id: 'organize',
    cardinality: { in: 'many', out: 'one' },
    acceptsPdf: true,
    run: async (inputs, _options, ctx) => {
      if (inputs.length === 0) throw new Error('organize: missing inputs');
      const sources: Uint8Array[] = [];
      for (const f of inputs) {
        if (ctx.shouldStop()) throw new CancelledError();
        sources.push(new Uint8Array(await f.arrayBuffer()));
      }
      ctx.onProgress(0.15);
      // Outline carry-over: read + remap BEFORE the engine call (pdf.js
      // main thread); a bookmarkless/corrupt source degrades to merge-like.
      const bookmarks = await carryOverBookmarks(sources);
      // Default plan: keep every source page in input order. PER-SOURCE
      // settle (review P1 2026-11-21): one unreadable source must not
      // collapse EVERY source to 1 page while carryOverBookmarks remapped
      // with real counts — bookmarks would point past the truncated
      // output. carryOverBookmarks' independent per-source fallback
      // (assume 1) follows the same rule, so plan and offsets agree.
      const { getPageCount } = await import('../engine/pdfjs');
      const settled = await Promise.allSettled(sources.map((b) => getPageCount(b)));
      const counts = settled.map((r) => (r.status === 'fulfilled' ? r.value : 1));
      const pages: OrganizePagePlan[] = [];
      sources.forEach((_b, i) => {
        const n = counts[i] ?? 1;
        for (let p = 1; p <= n; p += 1) pages.push({ kind: 'source', source: i, page: p });
      });
      if (pages.length === 0) throw new Error('organize: empty page plan');
      const { bytes } = await engine.organizeExport(sources, pages, bookmarks);
      ctx.onProgress(0.9);
      const label = inputs.length > 1 ? `${inputs.length}-file-tap-hop` : 'tap-hop';
      return [
        {
          artifactId: ctx.itemId + ':organize:0',
          filename: label + '-giu-dau-trang.pdf',
          bytes,
          mime: 'application/pdf',
        },
      ];
    },
  });
  return map;
}

/** Phase-3 delivery contract: typed report → per-entry ledger statuses. */
async function deliverViaContract(
  arts: { artifactId: string; filename: string; bytes: Uint8Array; mime: string }[],
): Promise<{ entries: { artifactId: string; status: string }[]; overall: string }> {
  const report = await deliverBytesMulti(
    arts.map((a) => ({ bytes: a.bytes, filename: a.filename, artifactId: a.artifactId })),
  );
  return {
    entries: report.entries.map((e) => ({ artifactId: e.artifactId, status: e.status })),
    overall: report.overall,
  };
}

const RESUMABLE: QueueItemState[] = ['queued', 'running', 'awaiting-input', 'paused', 'failed'];

export class QueueStore {
  readonly queue: BatchQueue;
  /** Retained so enqueue can fan out on cardinality (rebuilding the map in
   * enqueue created a second registry — v0.13 RT finding). */
  private readonly registry: Map<string, QueueOperation>;
  private listeners = new Set<() => void>();
  private version = 0;
  private jobOpen = false;

  constructor(
    registry: Map<string, QueueOperation> = buildQueueRegistry(),
    deliver = deliverViaContract,
  ) {
    this.registry = registry;
    this.queue = new BatchQueue({
      registry,
      deliver,
      // Never re-entrant: bump touches listeners + syncJob only.
      onChange: () => this.bump(),
    });
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  getSnapshot = (): number => this.version;

  private bump(): void {
    this.version += 1;
    for (const l of this.listeners) l();
    this.syncJob();
  }

  /** beginJob while work can resume; endJob when everything is terminal. */
  private syncJob(): void {
    const resumable = this.queue.items.some((i) => RESUMABLE.includes(i.state));
    if (resumable && !this.jobOpen) {
      beginJob('queue');
      this.jobOpen = true;
    } else if (!resumable && this.jobOpen) {
      endJob('queue');
      this.jobOpen = false;
    }
  }

  enqueue(
    operationId: 'merge' | 'compress' | 'diagnose' | 'repair' | 'page-numbers' | 'organize',
    inputs: File[],
    options: Record<string, unknown> = {},
  ): QueueItem[] {
    const op = this.registry.get(operationId);
    if (op?.cardinality.in === 'one' && inputs.length > 1) {
      // One-file op + N files: N independent items (previously the whole
      // batch threw QueueValidationError and vanished — audit P2-3).
      const items = inputs.map((f) => this.queue.enqueue([{ operationId, options }], [f]));
      void this.queue.pump();
      this.bump();
      return items;
    }
    const item = this.queue.enqueue([{ operationId, options }], inputs);
    void this.queue.pump();
    this.bump();
    return [item];
  }

  /** Cardinality of an operation (drives the panel's multiple-file input). */
  cardinalityIn(id: string): 'one' | 'many' {
    return this.registry.get(id)?.cardinality.in ?? 'one';
  }

  pause(id: string): void {
    this.queue.requestPause(id);
    this.bump();
  }

  resume(id: string): void {
    this.queue.resume(id);
    this.bump();
  }

  cancel(id: string): void {
    this.queue.requestCancel(id);
    this.bump();
  }

  clearFinished(): void {
    const done = this.queue.items.filter(
      (i) => i.state === 'succeeded' || i.state === 'cancelled',
    );
    for (const d of done) this.queue.items.splice(this.queue.items.indexOf(d), 1);
    if (done.length > 0) this.bump();
  }
}

export const queueStore = new QueueStore();

/**
 * Snapshot hook: items + a revision counter. Queue state flips inside the
 * runner without React knowledge, so the panel polls while ANY item is
 * non-terminal (documented in the phase report — a transition-hook
 * refactor is follow-up, this keeps the runner React-free).
 */
export function useQueueItems(): { items: QueueItem[]; revision: number } {
  const revision = useSyncExternalStore(queueStore.subscribe, queueStore.getSnapshot);
  return { items: queueStore.queue.items, revision };
}
