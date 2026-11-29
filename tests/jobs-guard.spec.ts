// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { beginJob, endJob, installJobGuard } from '../src/lib/jobs';

// installJobGuard is a process-wide latch (installed once from main.tsx), so
// this file runs the install itself and asserts the listener behavior.
installJobGuard();

function unload(): Event {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e;
}

afterEach(() => {
  endJob('guard-test');
});

describe('installJobGuard (v0.13)', () => {
  it('prevents unload while a job is active', () => {
    beginJob('guard-test');
    const e = unload();
    expect(e.defaultPrevented).toBe(true);
  });

  it('does nothing when no job is active', () => {
    const e = unload();
    expect(e.defaultPrevented).toBe(false);
  });
});
