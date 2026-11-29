import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// GitHub Pages serves dist/404.html for unknown paths; a byte-identical copy
// of the built index.html lets the SPA router boot on cold deep links.
const dist = join(process.cwd(), 'dist');
const built = existsSync(join(dist, 'index.html'));

describe.skipIf(!built)('SPA 404 fallback (vite emit-404-fallback)', () => {
  it('dist/404.html mirrors the built index.html', () => {
    const index = readFileSync(join(dist, 'index.html'));
    const fallback = readFileSync(join(dist, '404.html'));
    expect(fallback.equals(index)).toBe(true);
  });
});
