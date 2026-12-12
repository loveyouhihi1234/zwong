import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

function loadLicenseModule() {
  const code = fs.readFileSync(path.resolve(process.cwd(), 'extension', 'license.js'), 'utf8');
  const sandbox: Record<string, unknown> = {
    crypto: webcrypto,
    TextEncoder,
  };
  sandbox.self = sandbox;
  vm.runInNewContext(code, sandbox);
  return sandbox.TaxCapLicense as {
    LICENSE_CACHE_TTL_MS: number;
    USAGE_SYNC_BATCH_SIZE: number;
    CLOCK_ROLLBACK_TOLERANCE_MS: number;
    CLOCK_DRIFT_TOLERANCE_MS: number;
    getTodayDateKey: (nowMs?: number) => string;
    normalizeLicenseKey: (raw: string) => string;
    isValidAppsScriptUrl: (url: string) => boolean;
    resolveEffectiveApiUrl: (inputUrl: string, savedUrl?: string, hardcodedDefaultUrl?: string) => string;
    normalizeMst: (raw: string) => string;
    normalizeMstList: (raw: unknown) => string[];
    computeFixedStorageGb: (units: Array<{ type?: string; capacity?: number }>) => number;
    buildHardwareProfile: (info: {
      cpu?: { modelName?: string; archName?: string; numOfProcessors?: number };
      memory?: { capacity?: number };
      storage?: Array<{ type?: string; capacity?: number }>;
      platform?: { os?: string; arch?: string };
    }) => {
      canonical: string;
      label: string;
      osLabel: string;
      cpuShort: string;
      threads: number;
      ramGb: number;
      fixedStorageGb: number;
    };
    computeHardwareFingerprint: (info: Record<string, unknown>) => Promise<{ deviceId: string; deviceLabel: string; canonical: string }>;
    detectClockAnomaly: (state: unknown, nowMs?: number) => { tampered: boolean; reason: string; message: string };
    checkMstAccess: (state: unknown, rawMst: string) => { allowed: boolean; mst: string; needsBind: boolean; reason: string; message: string };
    createEmptyLicenseState: (defaultApiUrl?: string) => Record<string, unknown>;
    evaluateLocalLicense: (
      state: unknown,
      nowMs?: number,
    ) => {
      unlocked: boolean;
      needsRefresh: boolean;
      reason: string;
      message: string;
      effectiveUsedToday: number;
      remainingToday: number | null;
      msUntilRefresh: number;
    };
    applyServerVerifyResult: (
      prev: unknown,
      serverData: Record<string, unknown>,
      ctx?: Record<string, unknown>,
    ) => Record<string, unknown>;
    incrementPendingUsage: (
      prev: unknown,
      amount?: number,
      nowMs?: number,
      feature?: 'captcha' | 'hddt' | 'hoso',
    ) => Record<string, unknown>;
  };
}

const VALID_URL = 'https://script.google.com/macros/s/AKfycbxTestId123/exec';
const OTHER_URL = 'https://script.google.com/macros/s/AKfycbxOther999/exec';

test('unactivated state is strictly locked until verified by server', () => {
  const lic = loadLicenseModule();
  const empty = lic.createEmptyLicenseState(VALID_URL);
  const res = lic.evaluateLocalLicense(empty, 1_000_000);
  assert.equal(res.unlocked, false);
  assert.equal(res.reason, 'UNACTIVATED');
  assert.equal(lic.normalizeLicenseKey(' tc-minh 8821! '), 'TC-MINH8821');
  assert.equal(lic.isValidAppsScriptUrl(VALID_URL), true);
  assert.equal(lic.isValidAppsScriptUrl('https://evil.example.com/exec'), false);
});

test('hardcoded URL in config.js always overrides storage/user input', () => {
  const lic = loadLicenseModule();
  assert.equal(lic.resolveEffectiveApiUrl(OTHER_URL, OTHER_URL, VALID_URL), VALID_URL);
  assert.equal(lic.resolveEffectiveApiUrl(OTHER_URL, '', ''), OTHER_URL);
  assert.equal(lic.resolveEffectiveApiUrl('', OTHER_URL, ''), OTHER_URL);
});

test('hardware fingerprint combines CPU + RAM + OS + fixed storage GB and ignores removable USB drives', async () => {
  const lic = loadLicenseModule();
  const baseInfo = {
    os: 'win',
    cpu: { modelName: 'Intel(R) Core(TM) i5-8250U CPU @ 1.60GHz', archName: 'x86_64', numOfProcessors: 8 },
    memory: { capacity: 8 * 1024 * 1024 * 1024 },
    storage: [
      { type: 'fixed', capacity: 512 * 1000 ** 3 },
      { type: 'removable', capacity: 64 * 1000 ** 3 },
    ],
  };
  const withoutUsb = {
    ...baseInfo,
    storage: [{ type: 'fixed', capacity: 512 * 1000 ** 3 }],
  };
  const withSecondFixedDisk = {
    ...baseInfo,
    storage: [
      { type: 'fixed', capacity: 512 * 1000 ** 3 },
      { type: 'fixed', capacity: 1000 * 1000 ** 3 },
    ],
  };

  assert.equal(lic.computeFixedStorageGb(baseInfo.storage), 512);
  assert.equal(lic.computeFixedStorageGb(withoutUsb.storage), 512);
  assert.equal(lic.computeFixedStorageGb(withSecondFixedDisk.storage), 1512);

  const fp1 = await lic.computeHardwareFingerprint(baseInfo);
  const fp2 = await lic.computeHardwareFingerprint(withoutUsb);
  const fp3 = await lic.computeHardwareFingerprint(withSecondFixedDisk);

  assert.match(fp1.deviceId, /^hw_[0-9a-f]{12}$/);
  assert.equal(fp1.deviceId, fp2.deviceId, 'Plugging/unplugging USB must not change hw_ fingerprint');
  assert.notEqual(fp1.deviceId, fp3.deviceId, 'Adding a fixed disk changes total fixed storage capacity');
  assert.equal(fp1.deviceLabel.includes('Win'), true);
  assert.equal(fp1.deviceLabel.includes('i5-8250U'), true);
  assert.equal(fp1.deviceLabel.includes('8GB'), true);
  assert.equal(fp1.deviceLabel.includes('512GB'), true);
});

test('MST normalization and maxMst / mstList rules handle -ql, 13-digit branches, and non-locking MST_LIMIT', () => {
  const lic = loadLicenseModule();
  assert.equal(lic.normalizeMst(' 0101234567 -ql '), '0101234567');
  assert.equal(lic.normalizeMst('0101234567-001-QL'), '0101234567-001');
  assert.equal(lic.normalizeMst('0101234567001'), '0101234567-001');
  assert.equal(lic.normalizeMst('abc'), '');

  const t0 = Date.UTC(2026, 10, 14, 2, 0, 0);
  const today = lic.getTodayDateKey(t0);

  let state = lic.applyServerVerifyResult(
    lic.createEmptyLicenseState(VALID_URL),
    {
      ok: true,
      userName: 'Công ty Minh Anh',
      status: 'ACTIVE',
      expiresAt: '2026-12-31',
      maxDevices: 2,
      deviceCount: 1,
      maxMst: 2,
      mstList: ['0101234567', '0101234567-001'],
      dailyLimit: 0,
      usedToday: 0,
      usedDate: today,
      totalSolved: 0,
      serverNowMs: t0,
    },
    { licenseKey: 'TC-MST-0001', licenseApiUrl: VALID_URL, nowMs: t0 },
  );

  assert.equal(lic.checkMstAccess(state, '0101234567-ql').allowed, true);
  assert.equal(lic.checkMstAccess(state, '0101234567-001').allowed, true);
  const blocked = lic.checkMstAccess(state, '0309999999');
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reason, 'MST_LIMIT');
  assert.equal(blocked.message.includes('0101234567'), true);

  // Server returning MST_LIMIT must NOT lock the overall license key (Tab 3 Captcha still works!)
  state = lic.applyServerVerifyResult(
    state,
    {
      ok: false,
      reason: 'MST_LIMIT',
      maxMst: 2,
      mstList: ['0101234567', '0101234567-001'],
      serverNowMs: t0 + 10_000,
      message: 'Đã đạt giới hạn 2 MST.',
    },
    { licenseKey: 'TC-MST-0001', licenseApiUrl: VALID_URL, nowMs: t0 + 10_000 },
  );
  const ev = lic.evaluateLocalLicense(state, t0 + 11_000);
  assert.equal(ev.unlocked, true, 'MST_LIMIT must not lock the extension key');

  // Unlimited key (maxMst === 0) must still register new MSTs to server so Sheet logs them & picks up admin limit changes immediately
  const unlimited = lic.applyServerVerifyResult(
    lic.createEmptyLicenseState(VALID_URL),
    {
      ok: true,
      userName: 'Đại lý Thuế',
      status: 'ACTIVE',
      expiresAt: 'FOREVER',
      maxDevices: 2,
      deviceCount: 1,
      maxMst: 0,
      mstList: ['0101234567'],
      dailyLimit: 0,
      usedToday: 0,
      usedDate: today,
      totalSolved: 0,
      serverNowMs: t0,
    },
    { licenseKey: 'TC-UNL-0000', licenseApiUrl: VALID_URL, nowMs: t0 },
  );
  const existingCheck = lic.checkMstAccess(unlimited, '0101234567') as unknown as { allowed: boolean; needsRegister: boolean };
  assert.equal(existingCheck.allowed, true);
  assert.equal(existingCheck.needsRegister, false);
  const newCheck = lic.checkMstAccess(unlimited, '0309999999') as unknown as { allowed: boolean; needsRegister: boolean };
  assert.equal(newCheck.allowed, true);
  assert.equal(newCheck.needsRegister, true);
});

test('15-minute cache, 3-tab usage counters, and batch sync clear sent deltas accurately', () => {
  const lic = loadLicenseModule();
  const t0 = Date.UTC(2026, 10, 14, 2, 0, 0); // 09:00 VN
  const today = lic.getTodayDateKey(t0);

  let state = lic.createEmptyLicenseState(VALID_URL);
  state = lic.applyServerVerifyResult(
    state,
    {
      ok: true,
      userName: 'Công ty Minh Anh',
      status: 'ACTIVE',
      expiresAt: '2026-12-31',
      maxDevices: 2,
      deviceCount: 1,
      dailyLimit: 50,
      usedToday: 5,
      usedDate: today,
      totalSolved: 100,
      captchaCount: 90,
      hddtCount: 6,
      hosoCount: 4,
      serverNowMs: t0,
    },
    { licenseKey: 'TC-MINH-1111', licenseApiUrl: VALID_URL, nowMs: t0, sentDelta: 0 },
  );

  // Within 15 minutes -> unlocked, NO refresh needed
  const at5Min = lic.evaluateLocalLicense(state, t0 + 5 * 60 * 1000);
  assert.equal(at5Min.unlocked, true);
  assert.equal(at5Min.needsRefresh, false);
  assert.equal(at5Min.effectiveUsedToday, 5);
  assert.equal(at5Min.remainingToday, 45);

  // Increment 3 tabs separately (7 captcha + 2 hddt + 1 hoso = 10 -> triggers batch sync)
  state = lic.incrementPendingUsage(state, 7, t0 + 60_000, 'captcha');
  state = lic.incrementPendingUsage(state, 2, t0 + 61_000, 'hddt');
  state = lic.incrementPendingUsage(state, 1, t0 + 62_000, 'hoso');
  assert.equal(state.pendingCaptchaDelta, 7);
  assert.equal(state.pendingHddtDelta, 2);
  assert.equal(state.pendingHosoDelta, 1);

  const afterBatch = lic.evaluateLocalLicense(state, t0 + 63_000);
  assert.equal(afterBatch.unlocked, true);
  assert.equal(afterBatch.needsRefresh, true);
  assert.equal(afterBatch.effectiveUsedToday, 15);
  assert.equal(afterBatch.remainingToday, 35);

  // Sync succeeds -> clears sent per-tab deltas
  state = lic.applyServerVerifyResult(
    state,
    {
      ok: true,
      userName: 'Công ty Minh Anh',
      status: 'ACTIVE',
      expiresAt: '2026-12-31',
      maxDevices: 2,
      deviceCount: 1,
      dailyLimit: 50,
      usedToday: 15,
      usedDate: today,
      totalSolved: 110,
      captchaCount: 97,
      hddtCount: 8,
      hosoCount: 5,
      serverNowMs: t0 + 65_000,
    },
    {
      licenseKey: 'TC-MINH-1111',
      licenseApiUrl: VALID_URL,
      nowMs: t0 + 65_000,
      sentDelta: 10,
      sentCaptchaDelta: 7,
      sentHddtDelta: 2,
      sentHosoDelta: 1,
    },
  );
  assert.equal(state.pendingUsageDelta, 0);
  assert.equal(state.pendingCaptchaDelta, 0);
  assert.equal(state.pendingHddtDelta, 0);
  assert.equal(state.pendingHosoDelta, 0);
  assert.equal(lic.evaluateLocalLicense(state, t0 + 66_000).needsRefresh, false);
});

test('anti-clock-tampering detects >5m rollback and >1h server drift and invalidates local cache', () => {
  const lic = loadLicenseModule();
  const t0 = Date.UTC(2026, 10, 14, 2, 0, 0);
  const today = lic.getTodayDateKey(t0);

  const state = lic.applyServerVerifyResult(
    lic.createEmptyLicenseState(VALID_URL),
    {
      ok: true,
      userName: 'Clock Guard User',
      status: 'ACTIVE',
      expiresAt: '2026-12-31',
      maxDevices: 2,
      deviceCount: 1,
      dailyLimit: 0,
      usedToday: 0,
      usedDate: today,
      totalSolved: 0,
      serverNowMs: t0,
    },
    { licenseKey: 'TC-CLK-1111', licenseApiUrl: VALID_URL, nowMs: t0 },
  );

  // User rolls back system clock by 10 minutes
  const rollbackEval = lic.evaluateLocalLicense(state, t0 - 10 * 60 * 1000);
  assert.equal(rollbackEval.unlocked, false);
  assert.equal(rollbackEval.reason, 'CLOCK_TAMPER');
  assert.equal(rollbackEval.needsRefresh, true);

  // Server time differs from client clock by 2 hours
  const drifted = lic.applyServerVerifyResult(
    lic.createEmptyLicenseState(VALID_URL),
    {
      ok: true,
      userName: 'Drifted User',
      status: 'ACTIVE',
      expiresAt: '2026-12-31',
      maxDevices: 2,
      deviceCount: 1,
      dailyLimit: 0,
      usedToday: 0,
      usedDate: today,
      totalSolved: 0,
      serverNowMs: t0 + 2 * 60 * 60 * 1000,
    },
    { licenseKey: 'TC-DRF-2222', licenseApiUrl: VALID_URL, nowMs: t0 },
  );
  const driftEval = lic.evaluateLocalLicense(drifted, t0 + 1000);
  assert.equal(driftEval.unlocked, false);
  assert.equal(driftEval.reason, 'CLOCK_TAMPER');
  assert.equal(driftEval.needsRefresh, true);
});

test('server rejection (LOCKED / EXPIRED / DEVICE_LIMIT) immediately locks extension, while transient network blip uses short grace', () => {
  const lic = loadLicenseModule();
  const t0 = Date.UTC(2026, 10, 14, 2, 0, 0);
  const today = lic.getTodayDateKey(t0);

  let state = lic.applyServerVerifyResult(
    lic.createEmptyLicenseState(VALID_URL),
    {
      ok: true,
      userName: 'User A',
      status: 'ACTIVE',
      expiresAt: '2026-12-31',
      maxDevices: 2,
      deviceCount: 1,
      dailyLimit: 0,
      usedToday: 0,
      usedDate: today,
      totalSolved: 0,
      serverNowMs: t0,
    },
    { licenseKey: 'TC-AAA-1111', licenseApiUrl: VALID_URL, nowMs: t0 },
  );

  // Transient network outage after 16m keeps unlocked during grace window
  state = lic.applyServerVerifyResult(
    state,
    { ok: false, networkError: true, message: 'Timeout' },
    { licenseKey: 'TC-AAA-1111', licenseApiUrl: VALID_URL, nowMs: t0 + 16 * 60 * 1000 },
  );
  assert.equal(lic.evaluateLocalLicense(state, t0 + 17 * 60 * 1000).unlocked, true);

  // Explicit LOCKED response immediately locks extension
  state = lic.applyServerVerifyResult(
    state,
    { ok: false, reason: 'LOCKED', serverNowMs: t0 + 20 * 60 * 1000, message: 'Tài khoản đã bị Admin khóa.' },
    { licenseKey: 'TC-AAA-1111', licenseApiUrl: VALID_URL, nowMs: t0 + 20 * 60 * 1000 },
  );
  const lockedEval = lic.evaluateLocalLicense(state, t0 + 20 * 60 * 1000);
  assert.equal(lockedEval.unlocked, false);
  assert.equal(lockedEval.reason, 'LOCKED');
});

test('dailyLimit blocks solving once reached locally and resets on next VN calendar day', () => {
  const lic = loadLicenseModule();
  const day1 = Date.UTC(2026, 10, 14, 15, 0, 0); // 22:00 VN on 2026-11-14
  const day1Key = lic.getTodayDateKey(day1);

  let state = lic.applyServerVerifyResult(
    lic.createEmptyLicenseState(VALID_URL),
    {
      ok: true,
      userName: 'Limited User',
      status: 'ACTIVE',
      expiresAt: 'FOREVER',
      maxDevices: 1,
      deviceCount: 1,
      dailyLimit: 3,
      usedToday: 2,
      usedDate: day1Key,
      totalSolved: 2,
      serverNowMs: day1,
    },
    { licenseKey: 'TC-LIM-9999', licenseApiUrl: VALID_URL, nowMs: day1 },
  );

  state = lic.incrementPendingUsage(state, 1, day1 + 1000, 'captcha');
  const capped = lic.evaluateLocalLicense(state, day1 + 2000);
  assert.equal(capped.unlocked, false);
  assert.equal(capped.reason, 'DAILY_LIMIT');
  assert.equal(capped.remainingToday, 0);

  // Next VN calendar day resets local counter and triggers refresh
  const day2 = day1 + 3 * 60 * 60 * 1000; // 01:00 VN on 2026-11-15
  const nextDayEval = lic.evaluateLocalLicense(state, day2);
  assert.equal(nextDayEval.unlocked, true);
  assert.equal(nextDayEval.needsRefresh, true);
});
