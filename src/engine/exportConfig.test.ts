import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampExportRange,
  createDefaultExportConfig,
  estimateExportSizeBytes,
  formatExportSummaryLine,
  formatFileSize,
  getExportBitrate,
  getExportDimensions,
  getExportRenderProfile,
  resolveExportWindow,
} from './exportConfig';

test('getExportDimensions returns exact 1080p and 720p dimensions across aspect ratios', () => {
  assert.deepEqual(getExportDimensions('9:16', '1080p'), { width: 1080, height: 1920 });
  assert.deepEqual(getExportDimensions('1:1', '1080p'), { width: 1080, height: 1080 });
  assert.deepEqual(getExportDimensions('16:9', '1080p'), { width: 1920, height: 1080 });
  assert.deepEqual(getExportDimensions('9:16', '720p'), { width: 720, height: 1280 });
  assert.deepEqual(getExportDimensions('16:9', '720p'), { width: 1280, height: 720 });
});

test('clampExportRange enforces valid [startSec, endSec] bounds and minimum span', () => {
  assert.deepEqual(clampExportRange(-5, 500, 120), { startSec: 0, endSec: 120 });
  assert.deepEqual(clampExportRange(18, 18.1, 120), { startSec: 18, endSec: 18.5 });
  assert.deepEqual(clampExportRange(120, 120, 120), { startSec: 119.5, endSec: 120 });
});

test('resolveExportWindow and formatExportSummaryLine reflect preview vs independent export tier', () => {
  const cfg = {
    ...createDefaultExportConfig(120),
    quality: 'high' as const,
    rangeMode: 'custom' as const,
    startSec: 18,
    endSec: 32,
  };
  const win = resolveExportWindow(cfg, 120);
  assert.equal(win.startSec, 18);
  assert.equal(win.endSec, 32);
  assert.equal(win.lengthSec, 14);

  const summary = formatExportSummaryLine('auto', 'medium', cfg, 120);
  assert.equal(summary, 'Preview: Auto (Medium) · Exporting: High (0:18–0:32)');
});

test('getExportRenderProfile guarantees HIGH shader fidelity independent of LOW device tier', () => {
  const p = getExportRenderProfile('low', 'high');
  assert.equal(p.shaderScale, 1.0);
  assert.equal(p.detailScale, 1.0);
  assert.ok(p.postScale >= 0.8);
  assert.ok(getExportBitrate('high', '1080p', 60) > getExportBitrate('medium', '720p', 30));
});

test('estimateExportSizeBytes and formatFileSize produce readable estimates', () => {
  const highBytes = estimateExportSizeBytes('high', '1080p', 60, 10);
  const lowBytes = estimateExportSizeBytes('low', '720p', 30, 10);
  assert.ok(highBytes > lowBytes * 3);
  assert.equal(formatFileSize(512 * 1024), '512 KB');
  assert.equal(formatFileSize(14.6 * 1024 * 1024), '14.6 MB');
});
