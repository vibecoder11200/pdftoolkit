import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';

// v0.13 audit P1-3 matrix: ONE behavior per outcome.
//  - owner-permission-only (empty user password) → every tool processes it;
//  - real user password → one translated message + the decrypt-tool escape;
//  - no raw pdf-lib English anywhere (fill-form included).

const readFixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`));
const OWNER_ONLY = readFixture('fixture-owner-only.pdf');
const USER_PASS = readFixture('fixture-user-pass.pdf');
const SMALL = readFixture('fixture-small.pdf');
const COMPARE_A = readFixture('fixture-compare-a.pdf');

const RAW_ENGLISH = /PDFDocument\.load|ignoreEncryption|is encrypted/i;

async function dropPdf(page: Page, bytes: Uint8Array, name: string) {
  const input = page.locator('input[type="file"]').first();
  await input.setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
}

// Auto-loading PDF tools (encrypt runs only on CTA; img-to-pdf rejects PDFs;
// ocr starts its own pipeline — covered by the five unlock flows instead).
const PDF_TOOLS = [
  'merge',
  'split',
  'extract',
  'remove',
  'reorder',
  'rotate',
  'compress',
  'pdf-to-img',
  'metadata',
  'sign',
  'fill-form',
  'watermark',
  'page-numbers',
  'editor',
  'pdf-to-word',
  'blank-pages',
  'organize',
  'tables',
  'scan-cleanup',
];

test.describe('locked-file matrix — user password', () => {
  for (const slug of PDF_TOOLS) {
    test(`${slug}: one translated message + unlock escape, no raw English`, async ({ page }) => {
      await page.goto(`./tools/${slug}`);
      await dropPdf(page, USER_PASS, 'user-pass.pdf');
      await expect(page.getByText('File đang khóa mật khẩu', { exact: false }).first()).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.getByRole('link', { name: 'Mở khóa bằng công cụ Giải mã' }).first()).toBeVisible();
      await expect(page.locator('body')).not.toContainText(RAW_ENGLISH);
    });
  }

  test('compare: both slots classify the locked input', async ({ page }) => {
    await page.goto('./tools/compare');
    const inputs = page.locator('input[type="file"]');
    await inputs.nth(0).setInputFiles({ name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(USER_PASS) });
    await page
      .locator('input[type="file"]')
      .first()
      .setInputFiles({ name: 'b.pdf', mimeType: 'application/pdf', buffer: Buffer.from(USER_PASS) });
    await expect(page.getByText('File đang khóa mật khẩu', { exact: false }).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator('body')).not.toContainText(RAW_ENGLISH);
  });
});

test.describe('locked-file matrix — owner-permission-only', () => {
  test('metadata reads the 40-page file (no lock notice)', async ({ page }) => {
    await page.goto('./tools/metadata');
    await dropPdf(page, OWNER_ONLY, 'owner-only.pdf');
    await expect(page.locator('fieldset input').first()).toHaveValue('pdftoolkit-fixture-medium', {
      timeout: 30_000,
    });
    await expect(page.locator('body')).not.toContainText('File đang khóa mật khẩu');

  });

  test('merge produces all 44 pages (audit: was 4/44 silently)', async ({ page }) => {
    await page.goto('./tools/merge');
    const input = page.locator('input[type="file"]').first();
    await input.setInputFiles([
      { name: 'small.pdf', mimeType: 'application/pdf', buffer: Buffer.from(SMALL) },
      { name: 'owner-only.pdf', mimeType: 'application/pdf', buffer: Buffer.from(OWNER_ONLY) },
      { name: 'compare-a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(COMPARE_A) },
    ]);
    await expect(page.getByText(/40 trang/).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('body')).not.toContainText('File đang khóa mật khẩu');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Gộp và tải xuống' }).click();
    const download = await downloadPromise;
    const path = await download.path();
    const merged = await PDFDocument.load(new Uint8Array(readFileSync(path!)));
    expect(merged.getPageCount()).toBe(44);
  });

  test('split probe counts the 40 pages (no "0 trang" transient)', async ({ page }) => {
    await page.goto('./tools/split');
    await dropPdf(page, OWNER_ONLY, 'owner-only.pdf');
    await expect(page.getByText(/40 trang/).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('body')).not.toContainText('File đang khóa mật khẩu');
  });
});
