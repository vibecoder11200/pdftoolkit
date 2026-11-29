// @vitest-environment jsdom
// v0.13 audit P2-6: a picker cancel on the single-file (ZIP) path must NOT
// produce a 'failed' report or a "Hoàn tất" bar — it resolves 'cancelled'
// and keeps the hook's report state null.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const mocks = vi.hoisted(() => ({
  deliverBytes: vi.fn(),
  deliverBytesMulti: vi.fn(),
}));
vi.mock('../src/lib/download', () => ({
  deliverBytes: mocks.deliverBytes,
  deliverBytesMulti: mocks.deliverBytesMulti,
}));

import { useDelivery, type UseDeliveryApi } from '../src/lib/use-delivery';

function mount(): { api: { current: UseDeliveryApi | null }; root: ReturnType<typeof createRoot> } {
  const api: { current: UseDeliveryApi | null } = { current: null };
  const el = document.createElement('div');
  const root = createRoot(el);
  function Probe() {
    api.current = useDelivery();
    return null;
  }
  act(() => {
    root.render(<Probe />);
  });
  return { api, root };
}

beforeEach(() => {
  mocks.deliverBytes.mockReset();
  mocks.deliverBytesMulti.mockReset();
});

describe('useDelivery.deliverSingle (v0.13 cancel semantics)', () => {
  it('picker cancel → overall cancelled, empty entries, report stays null', async () => {
    mocks.deliverBytes.mockResolvedValue(false);
    const { api, root } = mount();
    let result: Awaited<ReturnType<UseDeliveryApi['deliverSingle']>> | null = null;
    await act(async () => {
      result = await api.current!.deliverSingle(new Uint8Array([1]), 'x.zip', 'application/zip');
    });
    expect(result!.overall).toBe('cancelled');
    expect(result!.entries).toEqual([]);
    expect(api.current!.report).toBeNull();
    act(() => root.unmount());
  });

  it('successful save → dispatched on web, report stays null', async () => {
    mocks.deliverBytes.mockResolvedValue(true);
    const { api, root } = mount();
    let result: Awaited<ReturnType<UseDeliveryApi['deliverSingle']>> | null = null;
    await act(async () => {
      result = await api.current!.deliverSingle(new Uint8Array([1]), 'x.zip', 'application/zip');
    });
    expect(result!.overall).toBe('dispatched');
    expect(result!.entries[0]!.status).toBe('dispatched');
    expect(api.current!.report).toBeNull();
    act(() => root.unmount());
  });
});
