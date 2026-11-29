<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **pdftoolkit** (5352 symbols, 13824 relationships, 300 execution flows). Use the GitNexus MCP tools to understand code, assess impact, and navigate safely.

> Index stale? Run `node .gitnexus/run.cjs analyze` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? `npx gitnexus analyze` (npm 11 crash → `npm i -g gitnexus`; #1939).

## Always Do

- **MUST run impact analysis before editing any symbol.** Before modifying a function, class, or method, run `impact({target: "symbolName", direction: "upstream"})` and report the blast radius (direct callers, affected processes, risk level) to the user.
- **MUST run `detect_changes()` before committing** to verify your changes only affect expected symbols and execution flows. For regression review, compare against the default branch: `detect_changes({scope: "compare", base_ref: "main"})`.
- **MUST warn the user** if impact analysis returns HIGH or CRITICAL risk before proceeding with edits.
- When exploring unfamiliar code, use `query({search_query: "concept"})` to find execution flows instead of grepping. It returns process-grouped results ranked by relevance.
- When you need full context on a specific symbol — callers, callees, which execution flows it participates in — use `context({name: "symbolName"})`.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method without first running `impact` on it.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit changes without running `detect_changes()` to check affected scope.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/pdftoolkit/context` | Codebase overview, check index freshness |
| `gitnexus://repo/pdftoolkit/clusters` | All functional areas |
| `gitnexus://repo/pdftoolkit/processes` | All execution flows |
| `gitnexus://repo/pdftoolkit/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->

# Operational rules (project-specific — each rule comes from a real incident)

## 1. Public-repo discipline (violated once already — do not repeat)

- **This repo is PUBLIC.** `plans/`, `docs/`, `wireframes/` are **local-only**
  (internal planning, research, design refs). They are gitignored. Never stage
  them; never run bare `git add -A` / `git add .` — stage explicit paths.
- Before every push, verify the index:
  `git ls-files | grep -E '^(plans|docs|wireframes|temp)/'` must print nothing.
- If internal content ever reaches history, deleting the files is not enough —
  rewrite history:
  `git filter-branch --index-filter 'git rm -r --cached --ignore-unmatch -q plans docs wireframes' -- --all`,
  then delete the `refs/original/*` backup refs, `git reflog expire --expire=now --all`,
  `git gc --prune=now --aggressive`, force-push, and re-point any tags/releases.
- `temp/`, `render-check/`, `test-results/`, `dist/`, and generated PDF
  fixtures are gitignored build/research artifacts too.

## 2. Git identity

- **Never** pass `-c user.name=...` / `-c user.email=...` overrides. The global
  git config (`vibecoder11200 <vpsviet11200@gmail.com>`) is authoritative — a
  `zk <zk@local>` override once produced a misattributed public history that
  had to be rewritten. Verify `git config user.email` before the first commit
  in any fresh clone or `git init`.

## 3. Two test runners share `tests/`

- `npm test` (vitest, node-side): everything EXCEPT `tests/*.e2e.spec.ts`
  (excluded in `vite.config.ts`). Plain `foo.spec.ts(x)` files are vitest.
- `npm run test:e2e` (Playwright, chromium): `testMatch` is
  `**/*.e2e.spec.ts` — browser specs MUST be named `foo.e2e.spec.ts`.
- New node-side spec: just add the file. New browser-side spec: name it
  `*.e2e.spec.ts` (the suffix is what keeps the runners apart — since phase 4
  there is no per-file config edit; getting the name wrong lands the spec in
  the wrong runner or in neither).
- `npm test` needs fixtures first: `node tests/fixtures/gen.mjs` (fixtures are
  gitignored).
- The 100MB tier is opt-in: `node tests/fixtures/gen.mjs --large` then
  `MATRIX_100MB=1 npx vitest run tests/matrix-100mb.spec.ts --no-file-parallelism`
  (its own file + own process since 2026-10-09 — the old single-process
  tier stacking OOM'd every nightly; lift the heap to 8192 for it too).
  Fixture generation
  needs a big heap: `NODE_OPTIONS=--max-old-space-size=8192`.

## 4. Build invariants (breaking any of these ships a broken app)

- `vite.config.ts` aliases `js-pdf-signer` → `src/index.js` (CJS). The
  package's `browser` field is an export-less IIFE; without the alias the
  digital-signature feature dies in the browser build while vitest stays
  green. Do not remove the alias — the Playwright test
  "digital self-sign downloads a signed PDF" guards it.
- pdf.js standard fonts are precached via workbox `globPatterns` (NOT
  `includeAssets`, which only sees `publicDir/`), with sha256 revisions pinned
  in `manifestTransforms`. Those revisions are recomputed from package
  contents in `vite.config.ts` at build time — keep that code when editing
  the config.
- The service worker is a custom `src/sw.ts` built via `injectManifest`
  (phase 6a, migrated from `generateSW`). `src/sw.ts` MUST keep:
  `precacheAndRoute(self.__WB_MANIFEST)` (the injection point — the build
  replaces it), `cleanupOutdatedCaches()`, `clientsClaim()` (generateSW
  parity — without it a controller-less page, e.g. after a hard reload,
  never gets controllerchange when the waiting worker activates), the
  `NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api/] })`
  SPA fallback, and the `SKIP_WAITING` message listener (`registerType:
  'prompt'` depends on it; `use-app-update.tsx` sends the message). The
  update banner owns its reload itself — postMessage SKIP_WAITING + reload
  on controllerchange/activation/stall-timer — because the plugin's
  `updateServiceWorker` reload path is unreliable exactly there
  (vite-plugin-pwa#789); do not "simplify" it back to `updateServiceWorker`.
  The SW also answers `REQUEST_BUILD_COMMIT` with its inlined `BUILD_COMMIT`
  (define reaches the SW build — the identifier must stay bare; define never
  replaces string literals); a waiting worker reporting the SAME commit as
  the page is activated SILENTLY (hard-reload case — no banner), and
  `tests/update-flow.e2e.spec.ts` gates both scenarios by mutating
  `dist/sw.js` between page loads.
  Two gates
  guard the manifest: `scripts/precache-diff.mjs` (diff `{url, revision}` vs
  `plans/precache-baseline.sw.js` — local-only; refresh it when the diff shows
  only intentional deltas) and
  `tests/sw-precache.spec.ts` (qpdf.wasm + font sha256 pins in `dist/sw.js`).
  In 6b the share-target fetch handler was added to the same file, and its
  client-side listener MUST stay on `navigator.serviceWorker` (never `window`
  — same-origin messages on the github.io shared origin are spoofable).
- The pdf.js and pdfsigner chunks must stay lazy:
  `src/hooks/use-thumbnails.ts` loads the renderer via dynamic import. Do not
  convert it to a static import (~400KB+ would move into the entry bundle).
- On Windows, a stray `NUL` file (reserved name) blocks `git add` entirely;
  delete it with Node:
  `node -e "require('fs').unlinkSync('D:/pdftoolkit/NUL')"`.

### Desktop/Tauri invariants (v0.4.0 phase 1+)

- `vite.config.ts` `base` is `'/'` iff `TAURI_ENV_PLATFORM` is set (the tauri
  CLI sets it for both dev and build) — **NEVER `'./'`** (a reload at
  /tools/* resolves assets against the route; Tauri's no-redirect fallback
  serves index.html as JS → blank window, tauri#12332). Web keeps
  `/pdftoolkit/`.
- **CSP is per-target**: web meta CSP = v0.3.0 CSP + `'wasm-unsafe-eval'`
  ONLY (byte-guard: `temp/csp-baseline-index.html` diff / review gate);
  desktop swaps the meta via the `desktop-csp` transformIndexHtml plugin and
  carries the identical string in `src-tauri/tauri.conf.json`
  `security.csp` — edit the two together.
- `src/hooks/use-app-update.tsx` gates SW registration on `!isTauri()`
  (`src/lib/platform.ts`). Do NOT switch back to `useRegisterSW` — it calls
  `registerSW()` unconditionally (its `immediate` only shifts timing), so the
  gate must stay on the plain `virtual:pwa-register` `registerSW` call.
- `src-tauri/tauri.conf.json` has NO version literal — `"../package.json"`
  is the single version source (CI asserts tag == conf version == package).
- **Release channel split (D5/R6)**: web releases are ALWAYS cut with
  `gh release create v* --latest=false` — `releases/latest` must stay the
  DESKTOP channel (the updater endpoint resolves latest.json from it).
  Desktop releases: tag `app-v*` → `desktop-release.yml` (4 legs build with
  `includeUpdaterJson: false`; the `publish` job composes latest.json once,
  asserts 4 platform keys + tag==version, appends sha256 checksums). The
  updater minisign PRIVATE key lives ONLY in `temp/tauri-signing/`
  (gitignored) + GitHub Secrets — never commit it; losing key or password
  strands the desktop fleet on "up to date" forever.
- `dist/` is DESKTOP-flavored after `npm run tauri build` (base '/', desktop
  CSP). Before any web gate (`npm test` sw-precache specs / `test:e2e` /
  deploy), rerun plain `npm run build`; `tests/sw-precache.spec.ts` asserts
  every index.html asset URL stays under `/pdftoolkit/` as the tripwire.
- **Router basename follows `import.meta.env.BASE_URL`** (`src/routes.tsx`) —
  NEVER hardcode `/pdftoolkit`: it blank-rendered the entire desktop window
  (rc-probe regression; web looked fine because the app IS served under
  /pdftoolkit there).
- **Save flow (rc-probe regression #2)**: WebView2's `<a download>` drops
  files silently (no chooser, no visible path). Every tool deliver MUST go
  through `deliverBytes`/`deliverBytesMulti` (`src/lib/download.ts`). On
  desktop, single-output saves go through the native Save-As dialog
  (plugin-dialog + plugin-fs; the dialog's `save` command grants the picked
  path to the fs scope at runtime — there is NO static `$HOME/**` scope).
  Multi-output saves (phase 3) pick ONE directory and write through the
  Rust session writer (`src-tauri/src/save_writer.rs`): token + basename +
  raw bytes only, atomic no-clobber publish with `-2..-999` suffix,
  held-handle confinement (parent swap cannot re-bind), reparse/junction
  fail-closed — `deliverBytesMulti` returns a typed `DeliveryReport`
  (`src/lib/delivery-report.ts`), never a boolean; consumers render
  `DeliveryReportBar` with per-entry retry (`src/lib/use-delivery.ts`).
  Never call `downloadBytes` directly from a tool. The FSA toggle
  (`canSaveElsewhere`) is web-only by design.
- **Desktop e2e**: `npm run test:e2e` runs BOTH projects — `chromium` (web
  dist, `/pdftoolkit/` base) and `desktop` (`*.desktop.e2e.spec.ts` against
  `dist-desktop/` served at ROOT with `__TAURI_INTERNALS__` mocked; scripts
  `scripts/build-desktop.mjs` + `preview-desktop.mjs`). Desktop specs must be
  named `*.desktop.e2e.spec.ts` so the web project ignores them.
- CI: macos-13 (Intel) runners are RETIRED (jobs queue forever) — the Intel
  macOS leg cross-compiles `x86_64-apple-darwin` on `macos-latest`.
- OCR assets: `scripts/sync-tessdata.mjs` copies tesseract core+tessdata
  from node_modules into `public/` (first step of `npm run build`). OCR
  binaries are NEVER committed; `scripts/tessdata-manifest.json` (committed)
  pins their sha256. They are deliberately NOT in the SW precache (~28MB
  measured vs the hard 17MB precache budget) — `src/lib/ocr.ts` fetches them
  same-origin on first use into a Cache API store (web: offline after the
  first OCR run; desktop: always on disk via the bundle).

### Native OCR engine invariants (v0.6.0, llama.cpp sidecar)

- **The updater `on_before_exit` hook is MANDATORY for any child-process
  feature** (Windows `exit(0)` bypasses RunEvent). DOCUMENTED DEVIATION:
  tauri-plugin-updater 2.13.1 exposes `on_before_exit` ONLY on
  `UpdaterBuilder` (updater.rs:407), never on the app-facing plugin
  `Builder`, and `UpdaterExt::updater_builder()` is blanket-impl'd
  (cannot override) — see the long comment at the plugin registration in
  `src-tauri/src/lib.rs`. The engine invariant holds through the pre-decided
  fallback: the child lives in a KILL_ON_JOB_CLOSE Job Object (kernel reaps
  it at the exact moment the process dies on `exit(0)`), plus the startup
  stray sweep. Do NOT "fix" the bare `.build()` without re-reading that
  comment.
- `restart_with_gpu_force` MUST call `shutdown_all` before its `exit(0)`s,
  and the Unix startup stray sweep is mandatory (`std::process::exit` skips
  the supervisor's Drop — review F6 of the v0.6.0 plan).
- Engine binaries + GGUFs are pinned in `scripts/native-engine-manifest.json`
  (committed; `scripts/sync-native-engine.mjs` re-pins API-only, `--check`
  gates CI). NEVER commit engine/model binaries; NEVER precache them (17MB
  SW budget). Extracted files are hash-mapped in `installed.json` markers
  and re-verified at EVERY engine start (quarantine = tamper detection).
- Engine storage lives under `app_local_data_dir()/pdftoolkit-native/` —
  NEVER roaming `app_data_dir` (1.4GB must not sync).
- The sidecar CSP is UNCHANGED by design: the webview never fetches the
  sidecar — all traffic is proxied through Rust (`native_engine::ocr`), so
  NO connect-src addition is ever needed. A PR touching the CSP triple
  (index.html meta / desktop-csp plugin / tauri.conf.json) "for the native
  engine" is a smell.
- llama-server argv is FROZEN from the phase 1 spike (`SERVER_ARGS_TAIL` in
  `native_engine/mod.rs`): b11553 removed `--no-log-colors` (→
  `--log-colors off`), needs `--verbose` for the device/engagement lines,
  and rejects unnormalized/`\\?\` paths (store::normalize). llamaTag is
  pinned (`PINNED_LLAMA_TAG`) and asserted against the manifest in cargo
  tests + against the authenticated `/props` `build_info` at every start.
- Startup classification (`classify_startup_exit`): the stderr-tail
  keywords (`classify_stderr_tail`) outrank BOTH the unix signal and the
  exit code on every platform — a real GGML assert dies via `abort()`
  (SIGABRT on unix) with the telltale line on stderr, and the signal
  branch must not mask it as `Crashed(-6)`. Only a SIGKILL with an empty
  tail keeps its special `BlockedByOs` meaning.
- Desktop native e2e specs are `*.desktop.e2e.spec.ts` and MUST use the
  `tests/helpers/tauri-mock.ts` seam (registry-based `transformCallback` +
  `{message,index}`/`{end,index}` frame shapes — byte-compat with the real
  Channel is pinned by `tests/tauri-mock-channel.spec.ts` running the REAL
  Channel class). Never a bespoke `__TAURI_INTERNALS__` in new specs.
  `tests/src-purity.spec.ts` is the src↛tests import gate (tsconfig is a
  single project — tsc does NOT enforce the boundary).

### OCR output invariants (v0.7.0)

- **Sandwich PDF** (`src/lib/ocr-sandwich.ts`): the invisible text layer is
  ALWAYS the subset Roboto via `drawText(..., { opacity: 0 })` — never raw
  `pushOperators`/Tr 3 (the `fontKey` trap: `font.name` instead of the mangled
  `page.fontKey` renders fine and is silently unsearchable). The build is
  CLICK-TIME from `files[0].bytes` + `aiResults[i].text` — never from bytes
  retained through the run loop, and never from the joined done-view artifact
  (its `--- N trang ---` separators are locale-dependent). The canvas is the
  module's OWN — never the run's shared canvas. Text layer carries DISPLAY
  text (`displayLines`), not markdown syntax.
- **DOCX export** (`src/lib/markdown-docx.ts`): `docx` chunks are lazy and
  only load inside the PDF worker on first export; Packer serialization forks
  on `Blob` (`toBlob` in the worker, `toBuffer` in node — jszip NODEBUFFER
  dies in the browser). Math interception happens INSIDE `ai-markdown.ts`'s
  inline stage (`data-latex` carrier spans, gated by the `mathSafe`
  length/brace-depth pre-check) — never a whole-string `$`-split (it shreds
  tables). `latexToMath` failures must never fail the export (docx/html's
  invalid-math path keeps the literal text).
- **Prompt parity**: the native `OCR_PROMPT` (`ocr.rs`) and the web worker's
  twin are byte-locked and ENFORCED by `tests/ocr-prompt-parity.spec.ts`
  (v0.7.0 A/B verdict: the long instruction prompt BEAT the terse
  trained-prefix prompts on headings; keep it). Web raster stays capped at
  1024 long edge (+700 MB RAM verdict); native ships uncapped 150-DPI PNGs.
  llama.cpp PR #17383 (CUDA rel-pos/window vision ops) is UNMERGED — the
  optional win-x64/cuda-12.4 leg would run GLM-OCR's vision encoder on CPU;
  win-x64/vulkan remains the shipped Windows backend.
- **Page selection**: `runAiPages({ pages })` (sorted selection) replaces the
  loop enumeration; resume filters it to `>= startPage`; progress/benchmark
  denominators use the selection count (`completedBefore` counts toward the
  benchmark record threshold, recorded ONCE per run). The benchmark record
  predicate is PRESET IDENTITY (`tuning === AI_TUNING_PRESETS.full`), never a
  literal 1024/4096 comparison.

### Watermark / page-numbers / chaining invariants (v0.8.0)

- The phase-1 geometry primitives (`visibleGeometry`/`visualToPageSpace`/
  `drawAngleFor`/`anchorPoint`, src/engine/pdf-lib.ts) are THE shared
  placement math: any future stamping or annotate feature MUST reuse them —
  never reimplement `/Rotate` + CropBox compensation (the pdf.js-oracle
  property matrix in tests/watermark-engine.spec.ts is the correctness
  contract; v0.9 annotate inherits it).
- ContinueChip appears only after single-PDF-output runs (hosts: the 13
  enumerated sites; split/pdf-to-img/ocr are NOT hosts). Hosts retain the
  LAST output by reference ONLY when ≤ 100MB — above that they retain
  NOTHING (no reference at all, GC-eligible — `useLastOutput`); clear on
  new-run start and reset. The chip parks via `appendPendingFiles` ONLY
  (never `setPendingFiles` — REPLACE clobbers a parked OS-launch batch);
  the handoff module contract (File handles only) is frozen.
- `ToolDef.acceptsPdf` marks PDF-intake tools that consume pending files
  (ocr and img-to-pdf deliberately DO NOT carry it) — it gates BOTH the
  chip picker and the suggestion-sheet all-tools grid; parking into a tool
  that never takes or rejects PDFs leaks the file through the handoff
  replay. The chip/picker MUST declare `useTranslation(['common',
  'tools'])` — an inline `tools:` prefix alone never triggers the lazy
  namespace load on tool pages.
- Watermark "edit" is form re-apply; visual stamp editing is v0.9 annotate.
  Watermark image intake runs the `src/lib/image-intake.ts` declared-
  dimension gate (~100MP) BEFORE any embed — never move the gate to embed
  time (pdf-lib PNG decode is ~w×h×8; a forged 60000×60000 IHDR = worker OOM).
- `src/lib/page-template.ts` (token renderer) has ZERO pdf-lib imports —
  the page-numbers live preview imports it statically; keep pdf-lib out of
  it or the entry chunk grows (finding 7). `src/lib/roboto.ts` keeps the
  `?inline` import DYNAMIC for the same reason (finding 10).

### Watermark-removal / presets / engine-resilience invariants (v0.8.1)

- **Removal conservatism (spike GO — plans/reports/spike-wm-removal-2026-10-22.md)**:
  content-stream edits remove a BT..ET block ONLY when every show-op in it
  matches; any parse anomaly → typed error, output untouched. The structural
  matcher keys on `(Tf size, operand hex)` — NEVER the font resource name
  (pdf-lib renames the same font object per page — spike discovery #1).
  Whole-block removal rides single-show blocks; partial blocks are refused.
  `stampWatermark` writes the `pdftoolkit-wm` /Info ownership tag; re-stamping
  OVERWRITES the tag (reversal removes only the last stamp — by design).
  fflate lives in dependencies (zlib-wrapper `unzlibSync` for /FlateDecode —
  raw `inflateSync` is the wrong wrapper and silently corrupts streams).
- **Worker resilience**: `EngineCrashedError` + lazy respawn in
  `src/engine/client.ts` — the in-flight op REJECTS (never auto-retried: an
  op that already delivered must not silently re-run); tools surface it via
  `src/lib/engine-error.ts` with an onRetry affordance.
- **Preset chains** (`src/lib/presets.ts` + `src/lib/preset-session.ts`): the
  session store holds NO files — the chained File rides `appendPendingFiles`
  ONLY (same frozen handoff contract); a preset's later steps must be
  pending-consumers (tests enforce; img-to-pdf is entry-only). Default
  prefill is read ONCE on mount when a session targets the tool.
- **Chaining citizenship**: ocr takes pending files at mount (14th taker)
  and carries `acceptsPdf`; its AI sandwich chains through the ContinueChip
  BUILDER variant (click-time build — the v0.7.0 nothing-retained invariant
  holds; no bytes are held before a target is picked). img-to-pdf still
  carries no `acceptsPdf` (PDF-rejecting intake).
- **Split probe gate** (`split-tool.tsx`, flake class pinned 2026-10-22):
  the page-count probe (`engine.loadPdf`) is async and the CTA stays
  enabled while it is pending — `run()` MUST await `probeRef` (looping
  across a mid-await file swap) before deciding anything;
  `split.err_unreadable` means the probe FAILED, never "still loading"
  (the probe catch sets it proactively, like the extract/compress family).
  The hint shows `split.probing` while `probePending`, and meta is gated on
  `numPages > 0` — the "File có 0 trang" transient must NEVER render (the
  desktop e2e pins the real count with `[1-9]\d*` as the tripwire).
- **i18n namespace discipline (v0.8.1 shipped raw keys — pinned
  2026-10-23)**: every bare `t('ns.key')` literal in src/ MUST resolve in
  `common.json` (the only eagerly-bundled ns). Declaring extra namespaces
  via `useTranslation(['common', 'tools'])` does NOT make their keys
  reachable for bare lookups with the lazy resourcesToBackend — the
  v0.8.1 watermark-removal UI shipped rendering raw keys this way (chunk
  fetched 200, key still raw; live-verified on production). `tools.json`
  is a title/desc-only grid feed (consumed by tool-card's fixed
  `useTranslation('tools')`). Enforced by `tests/i18n-resolve.spec.ts`
  (t()/key-literal scan + plural-suffix rules + tools.json shape + vi/en
  parity). Adding a tool-UI key to tools.json is the trap; put it in
  common.json.

### Redact / editor invariants (v0.9.0 M1)

- **The orphan rule (security guarantee)**: every redact output passes
  composed `redactFinalize` — pdf-lib full rewrite (`useObjectStreams:
  false`, never incremental) → INTERNAL `qpdfRewrite` (orphan GC, drops
  unreferenced objects only; NOT on the client engine surface) →
  `qpdfCanonicalUncompress` decompressed second pass (qpdf flate-compresses
  by DEFAULT — a raw-byte scan of its output sees nothing) → scoped
  byte-scan for the secrets in 5 encodings (utf8, UTF-16BE ±BOM, hex of
  both) over the affected pages' /Contents+/Annots subtrees + doc scrub
  targets. Any hit → `RedactVerifyError`, NOTHING returned (fail closed).
- **Single deliver path**: `src/lib/redact-pipeline.ts` is the ONLY
  composer (census → painted raster JPEGs → finalize → main-thread
  pdf.js semantic leg + pixel-uniformity leg). The tool UI never calls
  engine primitives; only wrapper output reaches `deliverBytes`. The
  semantic leg gets exactly ONE bounded retry (escalate failed pages to
  raster); byte-scan failure has no retry.
- **Buffer-free engine section**: `src/engine/pdf-lib.ts` from the
  `Redact engine (v0.9.0 phase 2)` marker down runs in the browser worker
  AND main thread — `Buffer.` there passes every node-side gate (vitest,
  matrix, CI) and explodes only in the real app (shipped once as "Xử lý
  thất bại: Buffer is not defined", caught by the e2e release gate —
  `tests/redact-tool.spec.ts` scans the section as the tripwire).
- **Conservatism**: a BT..ET block is removed only when EVERY show op
  (Tj and each TJ element) falls FULLY inside a mark; census-flagged
  pages (Type3, no-ToUnicode, ActualText/Tr3, patterns, text XObjects,
  OC layers, text/widgets/hidden annots) force the raster tier; widget
  deletion escalates to FIELD level; signed (ByteRange) and vertical-text
  inputs refuse BEFORE mutation. The walker is token-aware — the v0.8.1
  `/BT[\s\S]*?ET/g` regex breaks on secrets containing "ET".
- **Tool #17 'editor'** (category 'sec', `acceptsPdf: true`) mounts the
  four-tab shell; M1 ships the redact tab (annotate/edit/crop mount in
  phases 4–7 via the shared `EditorCanvas`). Census-flagged pages default
  to BURN; keep is opt-in and surfaced. Raster budget
  (`REDACT_RASTER_BUDGET`, confirm gate above cap). The editor's marks
  are FRACTIONS of the visible page box; all rect math round-trips through
  the v0.8.0 geometry primitives. D3: editor editing surfaces are
  desktop/tablet-only (`editor.phone_notice`); pinch-zoom deferred.
- - **Signed-input posture (v0.9.x review decisions)**: EVERY mutating
  editor op (applyAnnotate / editTextRuns / cropPages / redactFinalize)
  refuses digitally-signed inputs BEFORE mutation via the shared
  `docHasDigitalSignature` predicate (/FT /Sig + /V /ByteRange walk).
  Detection requires /V + /ByteRange — the gen.mjs form-vn-signed.pdf
  fixture is the form tool's LOOSER R15 marker (no /V) and does NOT
  trip it. Watermark predates this and stays silent (documented
  legacy). Highlight /CA is the STORED opacity (max 0.5) — never
  re-double it; preview === applied.
**Raster pages paint rects BEFORE `encodeJpeg`** (finding 1) — an
  unpainted raster ships the secret as pixels; the wrapper's pixel leg
  re-renders and asserts every painted region is uniform. The e2e
  invisible-failure gate (extraction AND pixel variants,
  `tests/redact.e2e.spec.ts`) is a RELEASE gate.
- **Redact keyword search (v0.10.0 rider)**: proposals are RUN-BAND
  granular (`src/lib/redact-search.ts`) — the surgical tier removes a
  BT..ET block only when every show op lies FULLY inside a mark, so a
  word-level proposal would refuse the run. Grouping happens on the
  STRING-carrying `getVisualTextItems` (never zip `getTextItemRects`
  with items — different skip filters, silent misalignment, F5). The
  per-page text cache is a REF cleared in the `[source]` reset; every
  search loop captures the generation ref and drops stale results.
  Apply path count is unchanged: promotion appends to the same marks
  array; `runRedactionPipeline` remains the ONLY apply composer.

### PDF→Word invariants (v0.10.0)

- **ONE composer**: tools call `runPdf2Word` (`src/lib/pdf2word.ts`) —
  never the stage functions directly (redact-pipeline discipline). The
  AI scan seam is CALLER-wired (`aiConvertPages`); scan routing requires
  the explicit confirm card (F6 — census PRE-HIGHLIGHTS only, cpu-tier
  gets the slow warning); forced-digital on a scan page must REFUSE via
  `Pdf2WordScanError`, never silently AI-fallback.
- **Pipeline order is load-bearing** (spike lessons, tests pin them):
  visual items feed XY-cut BEFORE line clustering (clustering first
  merges two-column rows and destroys the gutter); td[5] is ALREADY
  y-down (a second flip reverses reading order); table detection is
  pitch-banded cell-ALIGNMENT clustering with the coverage guard
  (≤0.65 median cell width on NON-last columns — the last column has
  no right bound in text geometry) so body columns never false-tabulate.
- **Emitter contract (F9)**: pipe escaping happens ONCE at
  `emitTableMarkdown` (`\|`; ai-markdown unescapes on re-split) —
  detectTable stores raw text (double-escaping corrupts cells).
  `markdownToDocx` `title` is optional; the default 'pdftoolkit-ocr'
  keeps the OCR path byte-identical.
- **No vendor rule applied**: algorithms re-expressed from published
  descriptions only (Nagy XY-cut; pdfminer LAParams as the tuning
  surface; pdfplumber's alignment strategy — all MIT/permissive,
  attribution in README); zero code from pdf2md/pdfminer/camelot/
  PyMuPDF. pdf2md 0.1.x is AGPL — never a dependency.
- **Tool #18 chip semantics (F4, decided)**: `acceptsPdf: true` makes
  pdf-to-word a chip DESTINATION like ocr; its DOCX output is not a PDF
  so it is NEVER a chip host (no ContinueChip, nothing retained — the
  v0.8.0 host enumeration stays untouched).
- **Budgets (F1)**: PDF2WORD_PAGE_CAP=100, PDF2WORD_MAX_ITEMS_PER_PAGE
  (typed refusals, never silent truncation); census samples
  first/middle/last (the rule is explicit in `censusSample`); routing
  stays PER-PAGE chars. The 100MB nightly pdf2word leg is a journaled
  v0.10.x deferral — the PR-tier matrix leg is the real coverage.

### v0.13.0 invariants (target-compress / zip / preset builder / queue)

- **Target-size compression honesty** (`src/lib/target-compress.ts`): a
  verdict is NEVER claimed without measuring the real rebuild — `met`
  requires the delivered bytes ≤ target, `best-effort` is ≤ input but >
  target, `refuse-bigger` returns null bytes. `pickPlan` qMax is the top
  MEASURED rung at the current scale (encoding an unmeasured rung was a
  real lib bug — do not "simplify" back to QUALITY_LADDER[0]). Census
  budget is 10 encodes (6 + 2 + 2); render long edge caps at 4500px;
  full passes stream page-by-page (no raster retention).
- **ZIP export** (`src/lib/deliver-zip.ts`): store-only writer (cap 65535
  entries, hard 200MB `ZIP_MAX_TOTAL_BYTES`), soft cap 150MB falls back
  to per-file delivery — `isZipSizeError` detects BY NAME across comlink.
  Hosts are split + compare ONLY (pdf-to-img is zip-by-default already;
  tables is single-output). ZIP filenames stay locale-INVARIANT
  (`-tap-hop.zip`, `-so-sanh-tap-hop.zip`) — same RT-finding-11 posture
  as every other artifact name; do NOT add a locale key for them.
- **Preset builder v1** (`custom-preset-adapter.ts` + `preset-session.ts`):
  the session carries the RESOLVED chain (builtin OR custom) — customs
  dying at step 1 was the v0.13.0 RT finding 6; the runtime prefill is
  SLUG-keyed, which is only sound because builder v1 forbids repeating a
  slug within one chain (UI-validated; keep that validation).
  `BUILDER_SLUGS` = 6; organize/tables stay OUT of v1 (complex state
  models — recorded follow-up). Builder UI keys live under `pbuilder`
  in common.json (NOT tools.json).
- **Queue phase 4**: `presetConfig`/`presetScope` (`src/lib/page-numbers-config.ts`)
  is the SINGLE mapping shared by the tool UI and the queue adapter
  (RT finding 8 — it used to live scattered in the tool). The organize
  adapter's bookmark carry rides `carryOverBookmarks`
  (`src/lib/outline-carry.ts`) — cumulative-offset remap, per-source
  try/catch (outline fail → merge-like, never throws). Queue artifact
  names stay locale-invariant (`-so-trang.pdf`,
  `-giu-dau-trang.pdf`).

### v0.13 audit-fix invariants (2026-11-30)

- **(a) Encrypted input**: every engine load goes through `loadDoc`
  (`src/engine/pdf-lib.ts`); owner-permission-only PDFs are normalized once
  via qpdf `--password=` (≤64MB `MAX_IMPLICIT_DECRYPT_BYTES`), real user
  passwords throw typed `PdfLockedError` (message also contains "encrypted").
  `loadPdf` reports `wasDecrypted`; main-thread consumers use
  `loadDocMain` + the worker `decryptEmptyPassword` op. `redactFinalize`
  parses census from the SAME normalized bytes (single decrypt).
- **(b) Redact vector tier**: `redactVectorProbe` runs BEFORE the first
  finalize; CTM-transformed path bboxes, `sh`, `BI` and form XObjects
  intersecting a mark escalate the page to raster (never clip — bytes would
  survive). `/Thumb` + `/PieceInfo` are deleted before save AND scanned by
  the scoped byte-scan (fail closed).
- **(c) Queue**: `transition(item, next, onChange)` notifies the store
  (`syncJob` unlocks Settings when empty); `enqueue` fans N files into N
  items for `cardinality.in === 'one'`; pause is honored before delivery and
  RELEASES the heavy slot (resume re-queues; ledger prevents double
  delivery); delivered artifact bytes are released; errors render
  `item.errorKey` (`queue.err_locked` for `PdfLockedError`).
- **(d) Delivery cancel**: `deliverSingle` returning false resolves
  `{ overall: 'cancelled', entries: [] }` and keeps `report` null — no failed
  bar, no "done" progress.
- **(e) Rust save_writer**: the folder dialog lives in
  `save_session_begin(app)` (spawn_blocking) — the webview no longer names
  the multi-file directory; typed `SaveBeginError{Cancelled,Io}`; basename
  length counts UTF-16 units, reserved names include COM¹/²/³ + LPT¹/²/³;
  TTL is idle time since the last successful write; writes run in
  `spawn_blocking`.
- **(f) CSP**: web meta has NO `frame-ancestors` (ignored in meta) and
  `src/frame-bust.ts` runs first in `main.tsx`; desktop CSP/tauri.conf KEEP
  `frame-ancestors`. Update `temp/csp-baseline-index.html` with the change.
- **(g) Share-target ACK**: SW flush posts batches with ids and keeps them
  until the page asserts `SHARE_TARGET_ACK` (sender scope + ready-client
  gate, 5s re-send suppression, TTL purge). The page keeps a
  sessionStorage seen-batch ledger.

## 5. GitHub Pages deploy

- Site: https://vibecoder11200.github.io/pdftoolkit/ — deployed from `main` by
  `.github/workflows/pages.yml` (`build_type=workflow`). PRs build but never
  deploy; the nightly job only runs the 100MB matrix.
- SPA deep links: `vite.config.ts` plugin `emit-404-fallback` copies the built
  `index.html` to `dist/404.html`, so Pages serves the app (status stays 404)
  for cold paths like `/pdftoolkit/tools/merge`. `tests/spa-fallback.spec.ts`
  pins the copy when `dist/` exists.
- If deploy fails at `configure-pages` with "Resource not accessible by
  integration" on a fresh repo, enable Pages once with the user token:
  `gh api -X POST repos/<owner>/pdftoolkit/pages -f build_type=workflow`.
  The workflow's `configure-pages` step then acts as an idempotent guard.

### Launch-kit / v0.9.0 invariants

- **Editor overlay testids are per-tab**: redact = `editor-overlay`,
  annotate = `annotate-overlay`, edit = `edit-overlay`, crop =
  `crop-overlay` (`crop-suggestion` while a suggestion shows). Before ANY
  overlay drag: `waitForFunction(canvas.width > 100)` (the e2e pattern) —
  the redact canvas satisfies it during a tab remount, so also wait for
  the SPECIFIC tab's overlay testid. Drag fractions are TOP-LEFT-relative
  on the overlay box; drags landing below the viewport fold are SILENTLY
  DROPPED (two launch-kit capture incidents — keep y ≤ ~0.20 at 900px
  viewport height).
- **Default locale is `vi`; the stored choice wins** (`lng:` in
  `src/i18n.ts` reads `readStoredLng()` → `'en'` only when localStorage
  `i18nextLng === 'en'`, else `'vi'`; VI is bundled, EN lazy). Tests/captures
  switch language ONLY via the nav toggle: desktop has direct VI/EN buttons
  (`sm:flex`); phone hides them
  behind the hamburger — open the menu, click EN, then close it via
  `button[aria-expanded="true"][aria-controls="mobile-nav-panel"]`
  (clicking `header button` last hits EN again inside the panel and
  leaves the menu open over screenshots).
- **Vite 8 (Rolldown) findings pinned by PR-3**: `stampOutOrtCdn`
  generateBundle mutations (CDN string replace + ort-wasm deletion) WORK
  under Rolldown and are gated by `tests/ai-build.spec.ts`; the precache
  is now 63 entries (~8.4 MB) and the pdf-lib mega-chunk re-split
  (pako/jpeg/es/dist/dist-js/src + `rolldown-runtime` ×2) is EXPECTED
  churn — refresh `plans/precache-baseline.sw.js` only on that class of
  intentional delta. plugin-react 6 needed `--legacy-peer-deps`
  (@babel/core ^8 optional-peer chain); `npm ci` is green on the lock.
- **Preview-server orphan trap (Windows)**: `spawn('npx', …,
  {shell:true})` + `kill()` kills only the cmd wrapper — vite keeps the
  port. ALWAYS `taskkill` the port owner (netstat) before reusing a
  preview port, or the next server dies with an "unsettled top-level
  await" and zero diagnostics.
- Launch assets live in `screenshots/` (committed): synthetic fixture
  documents only (`temp/launch-doc.mjs` pattern — Sample/Doe/Example
  Street), never real data. Capture scripts are local-only (`temp/*.mjs`).
  `plans/release-body-v090.md` carries both channel commands; web is
  ALWAYS `--latest=false`.

## 6. Definition of done

All green before reporting complete:

```bash
npx tsc --noEmit && npm test && npm run build && npm run test:e2e
cd src-tauri && cargo test
```

(e2e runs against `dist/`, so build must precede it. `cargo test` is mandatory
whenever `src-tauri/` changed — the v0.13 save_writer hardening added
basename/TTL tests there.)
