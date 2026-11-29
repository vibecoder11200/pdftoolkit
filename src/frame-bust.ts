/**
 * Web-only frame bust (v0.13 audit P3-1): `frame-ancestors` is IGNORED when
 * delivered via a meta tag (browsers log an error every load and the page
 * stays embeddable). The desktop CSP keeps frame-ancestors because Tauri
 * serves it as a real header; the web build drops it from the meta and
 * defends in script before the app renders.
 */
if (window.top !== window.self) {
  try {
    window.top!.location.href = window.location.href;
  } catch {
    /* cross-origin embedder — cannot navigate it */
  }
}

export {};
