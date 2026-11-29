import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// v0.13 audit P1-1 regression: an unreadable file must be surfaced on its own
// card and BLOCK the merge — never a silent 4/44-page output reported done.
const SMALL = new Uint8Array(readFileSync('tests/fixtures/fixture-small.pdf'));
const CORRUPT = Buffer.from('%PDF-1.4\nthis body is not a PDF at all\n%%EOF\n');

test('merge blocks on a corrupt file and names it', async ({ page }) => {
  await page.goto('./tools/merge');
  await page.locator('input[type="file"]').first().setInputFiles([
    { name: 'small.pdf', mimeType: 'application/pdf', buffer: Buffer.from(SMALL) },
    { name: 'broken.pdf', mimeType: 'application/pdf', buffer: CORRUPT },
  ]);
  await expect(page.getByText('Không đọc được file này', { exact: false })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText('Còn file không đọc được', { exact: false }).first()).toBeVisible();
  const cta = page.getByRole('button', { name: 'Gộp và tải xuống' });
  await expect(cta).toBeDisabled();
  const downloads: string[] = [];
  page.on('download', (d) => downloads.push(d.suggestedFilename()));
  await cta.click({ force: true }).catch(() => undefined);
  await page.waitForTimeout(1500);
  expect(downloads).toEqual([]);
});

test('removing the bad file re-enables the merge', async ({ page }) => {
  await page.goto('./tools/merge');
  await page.locator('input[type="file"]').first().setInputFiles([
    { name: 'small.pdf', mimeType: 'application/pdf', buffer: Buffer.from(SMALL) },
    { name: 'broken.pdf', mimeType: 'application/pdf', buffer: CORRUPT },
  ]);
  await page.getByRole('button', { name: 'Bỏ các file lỗi' }).click();
  await expect(page.getByRole('button', { name: 'Gộp và tải xuống' })).toBeEnabled({ timeout: 30_000 });
});
