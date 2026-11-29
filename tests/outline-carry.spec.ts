import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/engine/pdfjs', () => ({
  getOutlineTree: vi.fn(),
  getPageCount: vi.fn(),
}));

import { getOutlineTree, getPageCount } from '../src/engine/pdfjs';
import { carryOverBookmarks } from '../src/lib/outline-carry';

const outline = vi.mocked(getOutlineTree);
const pages = vi.mocked(getPageCount);

const src = (n: number) => new Uint8Array([n]);

describe('carryOverBookmarks (v0.13 thin spec)', () => {
  it('remaps cumulative offsets in source order', async () => {
    outline
      .mockResolvedValueOnce([
        { title: 'A', destPage: 2, children: [{ title: 'A.1', destPage: 1, children: [] }] },
      ])
      .mockResolvedValueOnce([{ title: 'B', destPage: 1, children: [] }]);
    pages.mockResolvedValueOnce(3).mockResolvedValueOnce(2);
    const out = await carryOverBookmarks([src(0), src(1)]);
    expect(out).toEqual([
      { title: 'A', destPage: 2, children: [{ title: 'A.1', destPage: 1 }] },
      { title: 'B', destPage: 4 }, // 3 pages of source 0 + page 1
    ]);
  });

  it('a failed outline contributes nothing but keeps later offsets correct', async () => {
    outline
      .mockRejectedValueOnce(new Error('broken outline'))
      .mockResolvedValueOnce([{ title: 'C', destPage: 1, children: [] }]);
    pages.mockResolvedValueOnce(5).mockResolvedValueOnce(1);
    const out = await carryOverBookmarks([src(0), src(1)]);
    expect(out).toEqual([{ title: 'C', destPage: 6 }]);
  });

  it('count failure falls back to 1 page for the offset', async () => {
    outline
      .mockRejectedValueOnce(new Error('broken outline'))
      .mockResolvedValueOnce([{ title: 'D', destPage: 1, children: [] }]);
    pages.mockRejectedValueOnce(new Error('no pages')).mockResolvedValueOnce(1);
    const out = await carryOverBookmarks([src(0), src(1)]);
    expect(out).toEqual([{ title: 'D', destPage: 2 }]);
  });
});
