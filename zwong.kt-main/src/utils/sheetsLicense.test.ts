import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  addDaysToVnDateKey,
  buildGoogleAppsScriptCode,
  formatBilingualSheetHeader,
  generateLicenseKey,
  isExpiredLicenseDate,
  normalizeMst,
  normalizeSheetUserRecord,
  parseMstListInput,
  SHEET_HEADER_COLUMNS,
  summarizeSheetUsers,
  validateAppsScriptWebAppUrl,
  type SheetUserRecord,
} from './sheetsLicense.ts';

test('generateLicenseKey produces clean unambiguous TC-XXXX-YYYY codes', () => {
  const k1 = generateLicenseKey();
  const k2 = generateLicenseKey('vip');
  assert.match(k1, /^TC-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.match(k2, /^VIP-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
});

test('addDaysToVnDateKey and isExpiredLicenseDate handle forever and bounded dates accurately', () => {
  assert.equal(addDaysToVnDateKey(30, '2026-11-01'), '2026-12-01');
  assert.equal(isExpiredLicenseDate('FOREVER', '2026-11-14'), false);
  assert.equal(isExpiredLicenseDate('2026-11-14', '2026-11-14'), false);
  assert.equal(isExpiredLicenseDate('2026-11-13', '2026-11-14'), true);
});

test('normalizeMst and parseMstListInput normalize -ql suffix, whitespace, and 13-digit branches', () => {
  assert.equal(normalizeMst(' 0101234567 -ql '), '0101234567');
  assert.equal(normalizeMst('0101234567001'), '0101234567-001');
  assert.equal(normalizeMst('0101234567-002-QL'), '0101234567-002');
  assert.equal(normalizeMst('invalid'), '');
  assert.deepEqual(
    parseMstListInput('0101234567-ql, 0101234567, 0101234567001; invalid'),
    ['0101234567', '0101234567-001'],
  );
});

test('validateAppsScriptWebAppUrl allows Google Apps Script exec URLs only', () => {
  assert.equal(validateAppsScriptWebAppUrl('https://script.google.com/macros/s/AKfycb123/exec'), true);
  assert.equal(validateAppsScriptWebAppUrl('http://localhost:3000'), false);
});

test('summarizeSheetUsers computes active, locked, expired, and 3-tab totals', () => {
  const users: SheetUserRecord[] = [
    normalizeSheetUserRecord({
      licenseKey: 'TC-1111-2222',
      userName: 'A',
      status: 'ACTIVE',
      expiresAt: '2026-12-31',
      maxDevices: 2,
      deviceIds: ['hw_aaa111'],
      deviceCount: 1,
      totalSolved: 50,
      captchaCount: 40,
      hddtCount: 6,
      hosoCount: 4,
    }),
    normalizeSheetUserRecord({
      licenseKey: 'TC-3333-4444',
      userName: 'B',
      status: 'LOCKED',
      expiresAt: 'FOREVER',
      maxDevices: 1,
      totalSolved: 10,
      captchaCount: 10,
    }),
    normalizeSheetUserRecord({
      licenseKey: 'TC-5555-6666',
      userName: 'C',
      status: 'ACTIVE',
      expiresAt: '2026-11-01',
      maxDevices: 1,
      totalSolved: 5,
      hddtCount: 3,
      hosoCount: 2,
    }),
  ];
  const summary = summarizeSheetUsers(users, '2026-11-14');
  assert.equal(summary.totalUsers, 3);
  assert.equal(summary.activeCount, 1);
  assert.equal(summary.lockedCount, 1);
  assert.equal(summary.expiredCount, 1);
  assert.equal(summary.totalSolvedAll, 65);
  assert.equal(summary.totalCaptchaAll, 50);
  assert.equal(summary.totalHddtAll, 9);
  assert.equal(summary.totalHosoAll, 6);
});

test('buildGoogleAppsScriptCode produces valid JS with 18 columns, per-key cache, createTextFinder, onEdit, serverNowMs, and locked deactivate', () => {
  const gs = buildGoogleAppsScriptCode('my-secret-999');
  assert.doesNotThrow(() => new vm.Script(gs, { filename: 'Code.gs' }));
  assert.equal(gs.includes("const DEFAULT_ADMIN_SECRET = 'my-secret-999';"), true);
  assert.equal(gs.includes("const CACHE_PREFIX = 'u_';"), true);
  assert.equal(gs.includes('createTextFinder(key)'), true);
  assert.equal(gs.includes('matchEntireCell(true)'), true);
  assert.equal(gs.includes('function onEdit(e)'), true);
  assert.equal(gs.includes('serverNowMs'), true);
  assert.equal(gs.includes('CacheService.getScriptCache()'), true);
  assert.equal(gs.includes('LockService.getScriptLock()'), true);
  assert.equal(gs.includes("'licenseKey\\n(Mã kích hoạt)'"), true);
  assert.equal(gs.includes("'maxMst\\n(Giới hạn MST)'"), true);
  assert.equal(gs.includes("'mstList\\n(Danh sách MST đã gắn)'"), true);
  assert.equal(gs.includes("'deviceLabels\\n(Cấu hình thiết bị)'"), true);
  assert.equal(gs.includes("'captchaCount\\n(Tổng lượt Captcha)'"), true);
  assert.equal(gs.includes("'hddtCount\\n(Tổng lượt tải HĐĐT)'"), true);
  assert.equal(gs.includes("'hosoCount\\n(Tổng lượt tải Hồ sơ)'"), true);
  assert.equal(gs.includes('menuUpdateBilingualHeaders'), true);

  // Verify customer deactivate NEVER removes deviceIds
  const deactivateBlock = gs.slice(
    gs.indexOf('function handleDeactivate_'),
    gs.indexOf('function isAuthorizedAdmin_'),
  );
  assert.equal(deactivateBlock.includes('target.deviceIds ='), false, 'handleDeactivate_ must NOT remove deviceIds');
  assert.equal(gs.includes("setNumberFormat('@')"), true, 'Code.gs must format MST column as plain text to keep leading zeros');
  assert.equal(gs.includes('schemaVersion: 3'), true, 'Code.gs admin responses must expose schemaVersion: 3');

  // Execute Code.gs helper functions directly in VM to verify numeric leading-zero MST recovery (e.g. Google Sheets converting "0101234567" -> 101234567)
  const sandbox: Record<string, unknown> = {};
  vm.runInNewContext(gs, sandbox);
  const norm = sandbox.normalizeMst_ as (v: unknown) => string;
  const parseList = sandbox.parseMstList_ as (v: unknown) => string[];
  assert.equal(norm(101234567), '0101234567');
  assert.equal(norm(101234567001), '0101234567-001');
  assert.equal(norm('0101234567-ql'), '0101234567');
  assert.deepEqual(Array.from(parseList(101234567)), ['0101234567']);
  assert.deepEqual(Array.from(parseList('0101234567, 0101234567-001')), ['0101234567', '0101234567-001']);
});

test('SHEET_HEADER_COLUMNS defines all 18 bilingual columns preserving A..L and appending M..R', () => {
  assert.equal(SHEET_HEADER_COLUMNS.length, 18);
  assert.equal(formatBilingualSheetHeader(SHEET_HEADER_COLUMNS[0]), 'licenseKey\n(Mã kích hoạt)');
  assert.equal(formatBilingualSheetHeader(SHEET_HEADER_COLUMNS[11]), 'note\n(Ghi chú)');
  assert.equal(SHEET_HEADER_COLUMNS[12].key, 'maxMst');
  assert.equal(SHEET_HEADER_COLUMNS[13].key, 'mstList');
  assert.equal(SHEET_HEADER_COLUMNS[14].key, 'deviceLabels');
  assert.equal(SHEET_HEADER_COLUMNS[15].key, 'captchaCount');
  assert.equal(SHEET_HEADER_COLUMNS[16].key, 'hddtCount');
  assert.equal(SHEET_HEADER_COLUMNS[17].key, 'hosoCount');
  for (const col of SHEET_HEADER_COLUMNS) {
    assert.ok(col.key.length > 0);
    assert.ok(col.viLabel.length > 0);
    assert.ok(col.description.length > 0);
  }
});
