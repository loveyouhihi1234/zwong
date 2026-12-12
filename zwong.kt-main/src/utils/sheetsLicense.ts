export type LicenseStatus = 'ACTIVE' | 'LOCKED';

export interface SheetUserRecord {
  licenseKey: string;
  userName: string;
  status: LicenseStatus;
  expiresAt: string; // YYYY-MM-DD | FOREVER
  maxDevices: number;
  deviceIds: string[];
  deviceCount: number;
  dailyLimit: number;
  usedToday: number;
  usedDate: string;
  totalSolved: number;
  lastUsedAt: string;
  note: string;
  // 6 cột mở rộng (M -> R), tương thích ngược với Sheet 12 cột cũ
  maxMst: number; // 0 = không giới hạn
  mstList: string[];
  deviceLabels: string[];
  captchaCount: number;
  hddtCount: number;
  hosoCount: number;
}

export interface SheetUsersSummary {
  totalUsers: number;
  activeCount: number;
  lockedCount: number;
  expiredCount: number;
  totalSolvedAll: number;
  totalCaptchaAll: number;
  totalHddtAll: number;
  totalHosoAll: number;
}

export function normalizeMst(raw: string): string {
  let clean = String(raw || '').trim().toUpperCase();
  if (!clean) return '';
  clean = clean.replace(/\s+/g, '');
  clean = clean.replace(/-QL$/i, '');
  clean = clean.replace(/[^0-9-]/g, '');
  if (/^\d{13}$/.test(clean)) {
    return `${clean.slice(0, 10)}-${clean.slice(10)}`;
  }
  if (/^\d{10}(-\d{3})?$/.test(clean)) {
    return clean;
  }
  return '';
}

export function parseMstListInput(raw: string | string[] | null | undefined): string[] {
  const items = Array.isArray(raw)
    ? raw
    : String(raw || '').split(/[,;\n\r|]+/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const norm = normalizeMst(String(item || ''));
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

export function normalizeSheetUserRecord(raw: Partial<SheetUserRecord>): SheetUserRecord {
  const deviceIds = Array.isArray(raw.deviceIds)
    ? raw.deviceIds.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const mstList = parseMstListInput(raw.mstList);
  const deviceLabels = Array.isArray(raw.deviceLabels)
    ? raw.deviceLabels.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  return {
    licenseKey: String(raw.licenseKey || '').trim().toUpperCase(),
    userName: String(raw.userName || '').trim(),
    status: raw.status === 'LOCKED' ? 'LOCKED' : 'ACTIVE',
    expiresAt: String(raw.expiresAt || 'FOREVER').trim().toUpperCase() || 'FOREVER',
    maxDevices: Math.max(1, Number(raw.maxDevices) || 1),
    deviceIds,
    deviceCount: typeof raw.deviceCount === 'number' ? raw.deviceCount : deviceIds.length,
    dailyLimit: Math.max(0, Number(raw.dailyLimit) || 0),
    usedToday: Math.max(0, Number(raw.usedToday) || 0),
    usedDate: String(raw.usedDate || '').trim(),
    totalSolved: Math.max(0, Number(raw.totalSolved) || 0),
    lastUsedAt: String(raw.lastUsedAt || '').trim(),
    note: String(raw.note || '').trim(),
    maxMst: Math.max(0, Number(raw.maxMst) || 0),
    mstList,
    deviceLabels,
    captchaCount: Math.max(0, Number(raw.captchaCount) || 0),
    hddtCount: Math.max(0, Number(raw.hddtCount) || 0),
    hosoCount: Math.max(0, Number(raw.hosoCount) || 0),
  };
}

export function getVnTodayDateKey(nowMs = Date.now()): string {
  const vnMs = nowMs + 7 * 60 * 60 * 1000;
  return new Date(vnMs).toISOString().slice(0, 10);
}

export function addDaysToVnDateKey(days: number, baseDateKey?: string): string {
  const startKey = baseDateKey && /^\d{4}-\d{2}-\d{2}$/.test(baseDateKey)
    ? baseDateKey
    : getVnTodayDateKey();
  const baseMs = Date.parse(`${startKey}T00:00:00.000Z`);
  const nextMs = baseMs + Math.round(days) * 24 * 60 * 60 * 1000;
  return new Date(nextMs).toISOString().slice(0, 10);
}

export function isExpiredLicenseDate(expiresAt: string, todayKey = getVnTodayDateKey()): boolean {
  const clean = String(expiresAt || '').trim().toUpperCase();
  if (!clean || clean === 'FOREVER' || clean === 'VĨNH VIỄN') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return false;
  return todayKey > clean;
}

export function generateLicenseKey(prefix = 'TC'): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i++) {
      out += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return out;
  };
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4) || 'TC';
  return `${cleanPrefix}-${pick(4)}-${pick(4)}`;
}

export function validateAppsScriptWebAppUrl(raw: string): boolean {
  const clean = String(raw || '').trim();
  return /^https:\/\/script\.(google|googleusercontent)\.com\/.+/i.test(clean);
}

export function summarizeSheetUsers(
  users: SheetUserRecord[],
  todayKey = getVnTodayDateKey(),
): SheetUsersSummary {
  let activeCount = 0;
  let lockedCount = 0;
  let expiredCount = 0;
  let totalSolvedAll = 0;
  let totalCaptchaAll = 0;
  let totalHddtAll = 0;
  let totalHosoAll = 0;

  for (const u of users) {
    totalSolvedAll += Number(u.totalSolved) || 0;
    totalCaptchaAll += Number(u.captchaCount) || 0;
    totalHddtAll += Number(u.hddtCount) || 0;
    totalHosoAll += Number(u.hosoCount) || 0;
    if (u.status === 'LOCKED') {
      lockedCount += 1;
    } else if (isExpiredLicenseDate(u.expiresAt, todayKey)) {
      expiredCount += 1;
    } else {
      activeCount += 1;
    }
  }

  return {
    totalUsers: users.length,
    activeCount,
    lockedCount,
    expiredCount,
    totalSolvedAll,
    totalCaptchaAll,
    totalHddtAll,
    totalHosoAll,
  };
}

export async function callSheetsApi<T = Record<string, unknown>>(
  scriptUrl: string,
  payload: Record<string, unknown>,
): Promise<T & { ok?: boolean; message?: string }> {
  const cleanUrl = String(scriptUrl || '').trim().replace(/\/+$/, '');
  if (!validateAppsScriptWebAppUrl(cleanUrl)) {
    throw new Error('URL Google Apps Script phải bắt đầu bằng https://script.google.com/...');
  }
  const res = await fetch(cleanUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Google Apps Script không trả về JSON hợp lệ (kiểm tra quyền Deploy: Anyone).');
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Phản hồi Google Apps Script không hợp lệ.');
  }
  return data as T & { ok?: boolean; message?: string };
}

export interface SheetHeaderColumn {
  key: string;
  viLabel: string;
  description: string;
  width: number;
}

export const SHEET_HEADER_COLUMNS: SheetHeaderColumn[] = [
  { key: 'licenseKey', viLabel: 'Mã kích hoạt', description: 'Mã duy nhất cấp cho người dùng (VD: TC-AB12-CD34)', width: 170 },
  { key: 'userName', viLabel: 'Tên người dùng', description: 'Tên khách hàng / kế toán sử dụng', width: 180 },
  { key: 'status', viLabel: 'Trạng thái', description: 'ACTIVE (Đang bật) hoặc LOCKED (Đã khóa)', width: 120 },
  { key: 'expiresAt', viLabel: 'Ngày hết hạn', description: 'Định dạng YYYY-MM-DD hoặc FOREVER (Vĩnh viễn)', width: 145 },
  { key: 'maxDevices', viLabel: 'Số máy tối đa', description: 'Số máy tính phần cứng được kích hoạt cùng lúc', width: 120 },
  { key: 'deviceIds', viLabel: 'Danh sách ID máy', description: 'Mã phần cứng cố định hw_... (chỉ Admin mới xóa/reset được)', width: 220 },
  { key: 'dailyLimit', viLabel: 'Giới hạn lượt/ngày', description: '0 = Không giới hạn tổng lượt dùng mỗi ngày', width: 145 },
  { key: 'usedToday', viLabel: 'Đã dùng hôm nay', description: 'Tổng lượt đã dùng trong ngày hiện tại (tự ghi)', width: 130 },
  { key: 'usedDate', viLabel: 'Ngày ghi nhận', description: 'Ngày YYYY-MM-DD tương ứng với cột Đã dùng hôm nay', width: 135 },
  { key: 'totalSolved', viLabel: 'Tổng lượt dùng', description: 'Tổng cộng dồn tất cả lượt từ trước tới nay', width: 135 },
  { key: 'lastUsedAt', viLabel: 'Dùng gần nhất', description: 'Thời điểm đồng bộ gần nhất theo giờ Việt Nam (GMT+7)', width: 175 },
  { key: 'note', viLabel: 'Ghi chú', description: 'SĐT, Zalo, tên gói cước hoặc ghi chú quản trị', width: 220 },
  { key: 'maxMst', viLabel: 'Giới hạn MST', description: '0 = Không giới hạn MST (gói đại lý thuế / dịch vụ)', width: 125 },
  { key: 'mstList', viLabel: 'Danh sách MST đã gắn', description: 'Các MST dùng chung cho Tab HĐĐT & Tab Hồ sơ (tự ghi)', width: 220 },
  { key: 'deviceLabels', viLabel: 'Cấu hình thiết bị', description: 'Nhãn phần cứng dễ đọc (CPU · RAM · Ổ cứng cố định · OS)', width: 310 },
  { key: 'captchaCount', viLabel: 'Tổng lượt Captcha', description: 'Tổng số captcha đã giải ở Tab 3', width: 135 },
  { key: 'hddtCount', viLabel: 'Tổng lượt tải HĐĐT', description: 'Tổng số lượt tải/xuất hóa đơn điện tử ở Tab 1', width: 145 },
  { key: 'hosoCount', viLabel: 'Tổng lượt tải Hồ sơ', description: 'Tổng số lượt tải hồ sơ thuế ở Tab 2', width: 145 },
];

export function formatBilingualSheetHeader(col: Pick<SheetHeaderColumn, 'key' | 'viLabel'>): string {
  return `${col.key}\n(${col.viLabel})`;
}

export function buildGoogleAppsScriptCode(adminSecret = 'CHANGE_THIS_ADMIN_SECRET'): string {
  const safeSecret = String(adminSecret || 'CHANGE_THIS_ADMIN_SECRET').replace(/['"\\`\r\n]/g, '');
  const headersLiteral = SHEET_HEADER_COLUMNS.map((col) =>
    `  '${col.key}\\n(${col.viLabel})'`
  ).join(',\n');
  const widthsLiteral = SHEET_HEADER_COLUMNS.map((col) => col.width).join(', ');
  return `/**
 * TaxCap Suite — Google Sheets License Server v3 (18 cột, tương thích ngược 100%)
 * Quản lý bản quyền chung cho cả 3 tính năng: Tải HĐĐT · Tải Hồ sơ · Tự điền Captcha
 *
 * Nâng cấp nổi bật:
 *  - 18 cột (A -> R): giữ nguyên 12 cột cũ A..L, nối thêm maxMst, mstList, deviceLabels, captchaCount, hddtCount, hosoCount.
 *  - Cache riêng từng key (u_<licenseKey>): không bao giờ chạm giới hạn 100 KB của CacheService.
 *  - Tìm đúng 1 dòng bằng createTextFinder(key).matchEntireCell(true): không phải đọc toàn bảng khi verify/ghi.
 *  - Simple trigger onEdit(e): sửa tay bất kỳ ô nào trên sheet Users sẽ tự xóa ngay cache u_<licenseKey>.
 *  - Chống tua ngược đồng hồ: luôn trả về serverNowMs (Unix ms của máy chủ Google) trong mọi phản hồi.
 *  - Khóa quyền tự gỡ máy ở phía khách: action 'deactivate' chỉ chốt nốt lượt dùng đang chờ, KHÔNG xóa deviceIds.
 */
const DEFAULT_ADMIN_SECRET = '${safeSecret}';
const SHEET_NAME = 'Users';
const CACHE_PREFIX = 'u_';
const CACHE_TTL_SEC = 120;
const MAX_UNLIMITED_MST_LOG = 50;
const HEADERS = [
${headersLiteral}
];
const COLUMN_WIDTHS = [${widthsLiteral}];

function getAdminSecret_() {
  var prop = PropertiesService.getScriptProperties().getProperty('ADMIN_SECRET');
  return (prop && prop.trim()) ? prop.trim() : DEFAULT_ADMIN_SECRET;
}

function getVnToday_() {
  return Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd');
}

function getVnNowStr_() {
  return Utilities.formatDate(new Date(), 'GMT+7', 'yyyy-MM-dd HH:mm:ss');
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function normalizeKey_(raw) {
  return String(raw || '').trim().toUpperCase();
}

function cacheKeyFor_(licenseKey) {
  return CACHE_PREFIX + normalizeKey_(licenseKey);
}

function invalidateUserCache_(licenseKey) {
  var key = normalizeKey_(licenseKey);
  if (!key) return;
  try {
    CacheService.getScriptCache().remove(cacheKeyFor_(key));
  } catch (e) {}
}

function normalizeMst_(raw) {
  if (typeof raw === 'number' && isFinite(raw) && raw > 0) {
    var intStr = String(Math.trunc(raw));
    if (intStr.length >= 8 && intStr.length <= 10) {
      while (intStr.length < 10) intStr = '0' + intStr;
      return intStr;
    }
    if (intStr.length >= 11 && intStr.length <= 13) {
      while (intStr.length < 13) intStr = '0' + intStr;
      return intStr.slice(0, 10) + '-' + intStr.slice(10);
    }
  }
  var clean = String(raw || '').trim().toUpperCase();
  if (!clean) return '';
  clean = clean.replace(/\\s+/g, '');
  clean = clean.replace(/-QL$/i, '');
  clean = clean.replace(/[^0-9-]/g, '');
  if (/^\\d{13}$/.test(clean)) {
    return clean.slice(0, 10) + '-' + clean.slice(10);
  }
  if (/^\\d{10}(-\\d{3})?$/.test(clean)) {
    return clean;
  }
  return '';
}

function parseMstList_(raw) {
  if (typeof raw === 'number' && isFinite(raw) && raw > 0) {
    var one = normalizeMst_(raw);
    return one ? [one] : [];
  }
  var items = Array.isArray(raw) ? raw : String(raw || '').split(/[,;\\n\\r|]+/);
  var seen = {};
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var m = normalizeMst_(items[i]);
    if (m && !seen[m]) {
      seen[m] = true;
      out.push(m);
    }
  }
  return out;
}

function parseDeviceLabels_(raw) {
  if (Array.isArray(raw)) {
    return raw.map(function(s) { return String(s || '').trim(); }).filter(Boolean);
  }
  var text = String(raw || '').trim();
  if (!text) return [];
  return text.split('|').map(function(s) { return s.trim(); }).filter(Boolean);
}

function sanitizeLabelText_(raw) {
  return String(raw || '').replace(/[|\\r\\n]+/g, ' ').replace(/\\s+/g, ' ').trim().slice(0, 120);
}

function hasDeviceLabelEntry_(labels, deviceId, deviceLabel) {
  var cleanLabel = sanitizeLabelText_(deviceLabel);
  if (!deviceId || !cleanLabel) return true;
  var expected = deviceId + ': ' + cleanLabel;
  for (var i = 0; i < labels.length; i++) {
    if (labels[i] === expected) return true;
  }
  return false;
}

function upsertDeviceLabel_(labels, deviceId, deviceLabel) {
  var cleanLabel = sanitizeLabelText_(deviceLabel);
  if (!deviceId || !cleanLabel) return false;
  var entry = deviceId + ': ' + cleanLabel;
  var prefix = deviceId + ':';
  for (var i = 0; i < labels.length; i++) {
    if (labels[i] === entry) return false;
    if (labels[i].indexOf(prefix) === 0) {
      labels[i] = entry;
      return true;
    }
  }
  labels.push(entry);
  return true;
}

function formatPlainTextColumns_(sheet) {
  try {
    sheet.getRange('A:A').setNumberFormat('@');
    sheet.getRange('D:D').setNumberFormat('@');
    sheet.getRange('F:F').setNumberFormat('@');
    sheet.getRange('I:I').setNumberFormat('@');
    sheet.getRange('N:N').setNumberFormat('@');
  } catch (e) {}
}

function applyHeaderRowStyle_(sheet) {
  var maxCols = sheet.getMaxColumns();
  if (maxCols < HEADERS.length) {
    sheet.insertColumnsAfter(maxCols, HEADERS.length - maxCols);
  }
  var headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
  headerRange.setValues([HEADERS]);
  headerRange
    .setFontWeight('bold')
    .setBackground('#e2e8f0')
    .setFontColor('#0f172a')
    .setWrap(true)
    .setVerticalAlignment('middle')
    .setHorizontalAlignment('center');
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 44);
  for (var c = 0; c < COLUMN_WIDTHS.length; c++) {
    sheet.setColumnWidth(c + 1, COLUMN_WIDTHS[c]);
  }
  formatPlainTextColumns_(sheet);
}

function ensureUsersSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  var maxCols = sheet.getMaxColumns();
  if (maxCols < HEADERS.length) {
    sheet.insertColumnsAfter(maxCols, HEADERS.length - maxCols);
  }
  if (sheet.getLastRow() === 0) {
    applyHeaderRowStyle_(sheet);
  } else if (!String(sheet.getRange(1, 13).getValue() || '').trim()) {
    // Tự động nâng cấp dòng tiêu đề cột M -> R khi nối từ Sheet 12 cột cũ, không chạm dữ liệu khách
    applyHeaderRowStyle_(sheet);
  }
  return sheet;
}

function writeUserRow_(sheet, rowIndex, user) {
  // Ép cột N (mstList) sang định dạng Văn bản thuần '@' trước khi ghi để KHÔNG mất số 0 đầu của MST (VD: 0101234567)
  sheet.getRange(rowIndex, 14).setNumberFormat('@');
  sheet.getRange(rowIndex, 1, 1, HEADERS.length).setValues([userToRow_(user)]);
}

function rowToUser_(row, rowIndex) {
  var devRaw = String(row[5] || '').trim();
  var deviceIds = devRaw ? devRaw.split(',').map(function(s) { return s.trim(); }).filter(Boolean) : [];
  var mstList = parseMstList_(row.length > 13 ? row[13] : '');
  var deviceLabels = parseDeviceLabels_(row.length > 14 ? row[14] : '');
  return {
    rowIndex: rowIndex,
    licenseKey: normalizeKey_(row[0]),
    userName: String(row[1] || '').trim(),
    status: String(row[2] || 'ACTIVE').trim().toUpperCase() === 'LOCKED' ? 'LOCKED' : 'ACTIVE',
    expiresAt: row[3] instanceof Date
      ? Utilities.formatDate(row[3], 'GMT+7', 'yyyy-MM-dd')
      : (String(row[3] || 'FOREVER').trim().toUpperCase() || 'FOREVER'),
    maxDevices: Math.max(1, Number(row[4]) || 1),
    deviceIds: deviceIds,
    deviceCount: deviceIds.length,
    dailyLimit: Math.max(0, Number(row[6]) || 0),
    usedToday: Math.max(0, Number(row[7]) || 0),
    usedDate: row[8] instanceof Date
      ? Utilities.formatDate(row[8], 'GMT+7', 'yyyy-MM-dd')
      : String(row[8] || '').trim(),
    totalSolved: Math.max(0, Number(row[9]) || 0),
    lastUsedAt: row[10] instanceof Date
      ? Utilities.formatDate(row[10], 'GMT+7', 'yyyy-MM-dd HH:mm:ss')
      : String(row[10] || '').trim(),
    note: String(row[11] || '').trim(),
    maxMst: Math.max(0, Number(row.length > 12 ? row[12] : 0) || 0),
    mstList: mstList,
    deviceLabels: deviceLabels,
    captchaCount: Math.max(0, Number(row.length > 15 ? row[15] : 0) || 0),
    hddtCount: Math.max(0, Number(row.length > 16 ? row[16] : 0) || 0),
    hosoCount: Math.max(0, Number(row.length > 17 ? row[17] : 0) || 0)
  };
}

function userToRow_(u) {
  return [
    u.licenseKey,
    u.userName,
    u.status,
    u.expiresAt || 'FOREVER',
    Math.max(1, Number(u.maxDevices) || 1),
    (u.deviceIds || []).join(','),
    Math.max(0, Number(u.dailyLimit) || 0),
    Math.max(0, Number(u.usedToday) || 0),
    u.usedDate || '',
    Math.max(0, Number(u.totalSolved) || 0),
    u.lastUsedAt || '',
    u.note || '',
    Math.max(0, Number(u.maxMst) || 0),
    (u.mstList || []).join(','),
    (u.deviceLabels || []).join(' | '),
    Math.max(0, Number(u.captchaCount) || 0),
    Math.max(0, Number(u.hddtCount) || 0),
    Math.max(0, Number(u.hosoCount) || 0)
  ];
}

function findUserRowByKey_(sheet, licenseKey) {
  var key = normalizeKey_(licenseKey);
  if (!key) return 0;
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  var finder = sheet.getRange(2, 1, lastRow - 1, 1)
    .createTextFinder(key)
    .matchEntireCell(true)
    .matchCase(false);
  var cell = finder.findNext();
  return cell ? cell.getRow() : 0;
}

function loadUserByKey_(licenseKey, bypassCache) {
  var key = normalizeKey_(licenseKey);
  if (!key) return null;
  var cache = CacheService.getScriptCache();
  var cKey = cacheKeyFor_(key);
  if (!bypassCache) {
    var cachedStr = cache.get(cKey);
    if (cachedStr) {
      try {
        return JSON.parse(cachedStr);
      } catch (e) {}
    }
  }
  var sheet = ensureUsersSheet_();
  var rowIndex = findUserRowByKey_(sheet, key);
  if (rowIndex < 2) return null;
  var row = sheet.getRange(rowIndex, 1, 1, HEADERS.length).getValues()[0];
  var user = rowToUser_(row, rowIndex);
  try {
    cache.put(cKey, JSON.stringify(user), CACHE_TTL_SEC);
  } catch (e) {}
  return user;
}

function saveUserToCache_(user) {
  if (!user || !user.licenseKey) return;
  try {
    CacheService.getScriptCache().put(cacheKeyFor_(user.licenseKey), JSON.stringify(user), CACHE_TTL_SEC);
  } catch (e) {}
}

function loadAllUsers_() {
  var sheet = ensureUsersSheet_();
  var lastRow = sheet.getLastRow();
  var users = [];
  if (lastRow >= 2) {
    var values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
    for (var i = 0; i < values.length; i++) {
      if (String(values[i][0] || '').trim()) {
        users.push(rowToUser_(values[i], i + 2));
      }
    }
  }
  return users;
}

function isExpired_(expiresAt, todayKey) {
  var clean = String(expiresAt || 'FOREVER').trim().toUpperCase();
  if (!clean || clean === 'FOREVER') return false;
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(clean)) return false;
  return todayKey > clean;
}

function parseUsageDeltas_(body) {
  var rawDelta = Math.max(0, Math.min(500, Number(body.delta) || 0));
  var captchaDelta = Math.max(0, Math.min(500, Number(body.captchaDelta) || 0));
  var hddtDelta = Math.max(0, Math.min(500, Number(body.hddtDelta) || 0));
  var hosoDelta = Math.max(0, Math.min(500, Number(body.hosoDelta) || 0));
  var tabSum = captchaDelta + hddtDelta + hosoDelta;
  if (tabSum === 0 && rawDelta > 0) {
    // Tương thích ngược với bản Extension cũ chỉ gửi delta
    captchaDelta = rawDelta;
    tabSum = rawDelta;
  }
  return {
    effectiveDelta: Math.max(rawDelta, tabSum),
    captchaDelta: captchaDelta,
    hddtDelta: hddtDelta,
    hosoDelta: hosoDelta
  };
}

function buildUserPayload_(u, today, extra) {
  var sameDay = u.usedDate === today;
  var out = {
    ok: true,
    serverNowMs: Date.now(),
    userName: u.userName,
    status: u.status,
    expiresAt: u.expiresAt,
    maxDevices: u.maxDevices,
    deviceCount: u.deviceIds.length,
    deviceLabels: u.deviceLabels || [],
    dailyLimit: u.dailyLimit,
    usedToday: sameDay ? u.usedToday : 0,
    usedDate: today,
    totalSolved: u.totalSolved,
    maxMst: u.maxMst || 0,
    mstList: u.mstList || [],
    captchaCount: u.captchaCount || 0,
    hddtCount: u.hddtCount || 0,
    hosoCount: u.hosoCount || 0
  };
  if (extra) {
    for (var k in extra) {
      if (Object.prototype.hasOwnProperty.call(extra, k)) out[k] = extra[k];
    }
  }
  return out;
}

function handleVerify_(body) {
  var licenseKey = normalizeKey_(body.licenseKey);
  var deviceId = String(body.deviceId || '').trim();
  var deviceLabel = sanitizeLabelText_(body.deviceLabel);
  var mst = normalizeMst_(body.mst);
  var deltas = parseUsageDeltas_(body);
  var today = getVnToday_();
  var serverNowMs = Date.now();

  if (!licenseKey || !deviceId) {
    return jsonOut_({
      ok: false,
      reason: 'UNACTIVATED',
      serverNowMs: serverNowMs,
      message: 'Thiếu mã kích hoạt hoặc mã thiết bị.'
    });
  }

  // FAST PATH (0 lần đọc/ghi Sheet): lấy từ Cache riêng u_<licenseKey> khi không cần ghi mới
  if (deltas.effectiveDelta === 0) {
    var hit = loadUserByKey_(licenseKey, false);
    if (!hit) {
      return jsonOut_({ ok: false, reason: 'NOT_FOUND', serverNowMs: serverNowMs, message: 'Mã kích hoạt không tồn tại.' });
    }
    if (hit.status === 'LOCKED') {
      return jsonOut_({ ok: false, reason: 'LOCKED', userName: hit.userName, serverNowMs: serverNowMs, message: 'Tài khoản đã bị Admin tạm khóa.' });
    }
    if (isExpired_(hit.expiresAt, today)) {
      return jsonOut_({ ok: false, reason: 'EXPIRED', userName: hit.userName, expiresAt: hit.expiresAt, serverNowMs: serverNowMs, message: 'Mã kích hoạt đã hết hạn.' });
    }
    var knownDevice = hit.deviceIds.indexOf(deviceId) !== -1;
    var labelSynced = hasDeviceLabelEntry_(hit.deviceLabels || [], deviceId, deviceLabel);
    var sameDay = hit.usedDate === today;
    var cachedUsedToday = sameDay ? hit.usedToday : 0;

    if (mst) {
      var mstKnownFast = hit.mstList.indexOf(mst) !== -1;
      if (!mstKnownFast && hit.maxMst > 0 && hit.mstList.length >= hit.maxMst) {
        return jsonOut_(buildUserPayload_(hit, today, {
          ok: false,
          reason: 'MST_LIMIT',
          message: 'Mã này chỉ hỗ trợ tối đa ' + hit.maxMst + ' MST. Đã gắn: ' + hit.mstList.join(', ')
        }));
      }
    }

    if (hit.dailyLimit > 0 && cachedUsedToday >= hit.dailyLimit) {
      return jsonOut_(buildUserPayload_(hit, today, {
        ok: false,
        reason: 'DAILY_LIMIT',
        message: 'Đã hết hạn mức lượt hôm nay.'
      }));
    }

    var needsMstWrite = Boolean(mst && hit.mstList.indexOf(mst) === -1 && (hit.maxMst > 0 || hit.mstList.length < MAX_UNLIMITED_MST_LOG));
    if (knownDevice && labelSynced && sameDay && !needsMstWrite) {
      return jsonOut_(buildUserPayload_(hit, today, { cached: true }));
    }
  }

  // WRITE PATH: Dùng LockService + createTextFinder chỉ đọc/ghi đúng 1 dòng
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var target = loadUserByKey_(licenseKey, true);
    if (!target) {
      return jsonOut_({ ok: false, reason: 'NOT_FOUND', serverNowMs: Date.now(), message: 'Mã kích hoạt không tồn tại.' });
    }
    if (target.status === 'LOCKED') {
      return jsonOut_({ ok: false, reason: 'LOCKED', userName: target.userName, serverNowMs: Date.now(), message: 'Tài khoản đã bị Admin tạm khóa.' });
    }
    if (isExpired_(target.expiresAt, today)) {
      return jsonOut_({ ok: false, reason: 'EXPIRED', userName: target.userName, expiresAt: target.expiresAt, serverNowMs: Date.now(), message: 'Mã kích hoạt đã hết hạn.' });
    }

    var dirty = false;
    if (target.deviceIds.indexOf(deviceId) === -1) {
      if (target.deviceIds.length >= target.maxDevices) {
        return jsonOut_(buildUserPayload_(target, today, {
          ok: false,
          reason: 'DEVICE_LIMIT',
          message: 'Mã này đã đạt giới hạn ' + target.maxDevices + ' thiết bị. Liên hệ Admin để Reset thiết bị.'
        }));
      }
      target.deviceIds.push(deviceId);
      dirty = true;
    }

    if (upsertDeviceLabel_(target.deviceLabels, deviceId, deviceLabel)) {
      dirty = true;
    }

    if (mst && target.mstList.indexOf(mst) === -1) {
      if (target.maxMst > 0 && target.mstList.length >= target.maxMst) {
        if (dirty) {
          var sheetBeforeMst = ensureUsersSheet_();
          writeUserRow_(sheetBeforeMst, target.rowIndex, target);
          saveUserToCache_(target);
        }
        return jsonOut_(buildUserPayload_(target, today, {
          ok: false,
          reason: 'MST_LIMIT',
          message: 'Mã này chỉ hỗ trợ tối đa ' + target.maxMst + ' MST. Đã gắn: ' + target.mstList.join(', ')
        }));
      }
      if (target.maxMst > 0 || target.mstList.length < MAX_UNLIMITED_MST_LOG) {
        target.mstList.push(mst);
        dirty = true;
      }
    }

    if (target.usedDate !== today) {
      target.usedToday = 0;
      target.usedDate = today;
      dirty = true;
    }

    if (deltas.effectiveDelta > 0) {
      target.usedToday += deltas.effectiveDelta;
      target.totalSolved += deltas.effectiveDelta;
      target.captchaCount += deltas.captchaDelta;
      target.hddtCount += deltas.hddtDelta;
      target.hosoCount += deltas.hosoDelta;
      target.lastUsedAt = getVnNowStr_();
      dirty = true;
    } else if (dirty) {
      target.lastUsedAt = getVnNowStr_();
    }

    if (dirty) {
      var sheet = ensureUsersSheet_();
      writeUserRow_(sheet, target.rowIndex, target);
      saveUserToCache_(target);
    }

    if (target.dailyLimit > 0 && target.usedToday > target.dailyLimit) {
      return jsonOut_(buildUserPayload_(target, today, {
        ok: false,
        reason: 'DAILY_LIMIT',
        message: 'Bạn đã dùng hết hạn mức lượt trong ngày hôm nay.'
      }));
    }

    return jsonOut_(buildUserPayload_(target, today));
  } finally {
    lock.releaseLock();
  }
}

/**
 * Khách bấm "Đăng xuất key": chỉ chốt nốt lượt dùng đang chờ (nếu có).
 * KHÔNG xóa deviceId hay deviceLabels khỏi Google Sheet để khóa đổi máy trái phép.
 * Muốn đổi máy mới, Admin bắt buộc phải bấm "Reset máy" trên Web Admin hoặc sửa Sheet.
 */
function handleDeactivate_(body) {
  var licenseKey = normalizeKey_(body.licenseKey);
  var deltas = parseUsageDeltas_(body);
  var today = getVnToday_();
  var serverNowMs = Date.now();
  if (!licenseKey || deltas.effectiveDelta === 0) {
    return jsonOut_({ ok: true, serverNowMs: serverNowMs });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var target = loadUserByKey_(licenseKey, true);
    if (!target) return jsonOut_({ ok: true, serverNowMs: Date.now() });

    if (target.usedDate !== today) {
      target.usedToday = 0;
      target.usedDate = today;
    }
    target.usedToday += deltas.effectiveDelta;
    target.totalSolved += deltas.effectiveDelta;
    target.captchaCount += deltas.captchaDelta;
    target.hddtCount += deltas.hddtDelta;
    target.hosoCount += deltas.hosoDelta;
    target.lastUsedAt = getVnNowStr_();

    var sheet = ensureUsersSheet_();
    writeUserRow_(sheet, target.rowIndex, target);
    saveUserToCache_(target);
    return jsonOut_({ ok: true, serverNowMs: Date.now() });
  } finally {
    lock.releaseLock();
  }
}

function isAuthorizedAdmin_(body) {
  var expected = getAdminSecret_();
  var provided = String(body.adminSecret || '').trim();
  return Boolean(expected && provided && provided === expected);
}

function handleAdminList_() {
  var users = loadAllUsers_();
  return jsonOut_({ ok: true, schemaVersion: 3, users: users, today: getVnToday_(), serverNowMs: Date.now() });
}

function handleAdminCreate_(body) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sheet = ensureUsersSheet_();
    var key = normalizeKey_(body.licenseKey).replace(/[^A-Z0-9-]/g, '');
    if (!key) {
      return jsonOut_({ ok: false, message: 'Mã kích hoạt không hợp lệ.' });
    }
    if (findUserRowByKey_(sheet, key) >= 2) {
      return jsonOut_({ ok: false, message: 'Mã kích hoạt này đã tồn tại.' });
    }
    var newUser = {
      licenseKey: key,
      userName: String(body.userName || 'Khách hàng mới').trim(),
      status: String(body.status || 'ACTIVE').toUpperCase() === 'LOCKED' ? 'LOCKED' : 'ACTIVE',
      expiresAt: String(body.expiresAt || 'FOREVER').trim().toUpperCase() || 'FOREVER',
      maxDevices: Math.max(1, Number(body.maxDevices) || 2),
      deviceIds: [],
      deviceCount: 0,
      dailyLimit: Math.max(0, Number(body.dailyLimit) || 0),
      usedToday: 0,
      usedDate: getVnToday_(),
      totalSolved: 0,
      lastUsedAt: '',
      note: String(body.note || '').trim(),
      maxMst: Math.max(0, Number(body.maxMst) || 0),
      mstList: parseMstList_(body.mstList),
      deviceLabels: [],
      captchaCount: 0,
      hddtCount: 0,
      hosoCount: 0
    };
    var nextRow = Math.max(2, sheet.getLastRow() + 1);
    writeUserRow_(sheet, nextRow, newUser);
    invalidateUserCache_(key);
    return jsonOut_({ ok: true, schemaVersion: 3, user: newUser, serverNowMs: Date.now() });
  } finally {
    lock.releaseLock();
  }
}

function handleAdminUpdate_(body) {
  var key = normalizeKey_(body.licenseKey);
  if (!key) return jsonOut_({ ok: false, message: 'Thiếu mã kích hoạt.' });
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var target = loadUserByKey_(key, true);
    if (!target) return jsonOut_({ ok: false, message: 'Không tìm thấy mã kích hoạt.' });

    if (body.status === 'ACTIVE' || body.status === 'LOCKED') target.status = body.status;
    if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) target.expiresAt = body.expiresAt.trim().toUpperCase();
    if (body.maxDevices !== undefined) target.maxDevices = Math.max(1, Number(body.maxDevices) || 1);
    if (body.dailyLimit !== undefined) target.dailyLimit = Math.max(0, Number(body.dailyLimit) || 0);
    if (body.maxMst !== undefined) target.maxMst = Math.max(0, Number(body.maxMst) || 0);
    if (body.mstList !== undefined) target.mstList = parseMstList_(body.mstList);
    if (typeof body.userName === 'string') target.userName = body.userName.trim();
    if (typeof body.note === 'string') target.note = body.note.trim();
    if (body.resetDevices) {
      target.deviceIds = [];
      target.deviceLabels = [];
    }
    if (body.resetMst) {
      target.mstList = [];
    }

    var sheet = ensureUsersSheet_();
    writeUserRow_(sheet, target.rowIndex, target);
    invalidateUserCache_(key);
    return jsonOut_({ ok: true, schemaVersion: 3, user: target, serverNowMs: Date.now() });
  } finally {
    lock.releaseLock();
  }
}

function handleAdminDelete_(body) {
  var key = normalizeKey_(body.licenseKey);
  if (!key) return jsonOut_({ ok: false, message: 'Thiếu mã kích hoạt.' });
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var sheet = ensureUsersSheet_();
    var rowIndex = findUserRowByKey_(sheet, key);
    if (rowIndex < 2) return jsonOut_({ ok: false, message: 'Không tìm thấy mã kích hoạt.' });
    sheet.deleteRow(rowIndex);
    invalidateUserCache_(key);
    return jsonOut_({ ok: true, serverNowMs: Date.now() });
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  return jsonOut_({ ok: true, service: 'taxcap-sheets-license', version: 3, today: getVnToday_(), serverNowMs: Date.now() });
}

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonOut_({ ok: false, message: 'JSON không hợp lệ.' });
  }
  var action = String(body.action || '');
  if (action === 'health') return jsonOut_({ ok: true, service: 'taxcap-sheets-license', version: 3, today: getVnToday_(), serverNowMs: Date.now() });
  if (action === 'verify') return handleVerify_(body);
  if (action === 'deactivate') return handleDeactivate_(body);

  if (action.indexOf('admin_') === 0) {
    if (!isAuthorizedAdmin_(body)) {
      return jsonOut_({ ok: false, unauthorized: true, message: 'Sai Mật khẩu Admin (ADMIN_SECRET).' });
    }
    if (action === 'admin_list') return handleAdminList_();
    if (action === 'admin_create') return handleAdminCreate_(body);
    if (action === 'admin_update') return handleAdminUpdate_(body);
    if (action === 'admin_delete') return handleAdminDelete_(body);
  }
  return jsonOut_({ ok: false, message: 'Hành động không hỗ trợ.' });
}

/**
 * Simple trigger: tự động xóa cache u_<licenseKey> ngay lập tức khi bạn sửa tay
 * bất kỳ ô nào trong sheet Users (khóa/mở khóa, gia hạn, xóa máy, sửa MST...).
 */
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    var sheet = e.range.getSheet();
    if (!sheet || sheet.getName() !== SHEET_NAME) return;
    var startRow = Math.max(2, e.range.getRow());
    var endRow = e.range.getLastRow();
    if (endRow < 2) return;
    var keys = sheet.getRange(startRow, 1, endRow - startRow + 1, 1).getValues();
    var cacheKeys = [];
    for (var i = 0; i < keys.length; i++) {
      var k = normalizeKey_(keys[i][0]);
      if (k) cacheKeys.push(cacheKeyFor_(k));
    }
    if (e.range.getColumn() === 1 && e.oldValue) {
      var oldK = normalizeKey_(e.oldValue);
      if (oldK) cacheKeys.push(cacheKeyFor_(oldK));
    }
    if (cacheKeys.length > 0) {
      CacheService.getScriptCache().removeAll(cacheKeys);
    }
  } catch (err) {}
}

// Menu tiện ích ngay trong Google Sheets
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('TaxCap Admin')
    .addItem('1. Khởi tạo bảng Users (18 cột Anh - Việt)', 'menuInitSheet')
    .addItem('2. Tạo nhanh mã 30 ngày', 'menuQuickCreate30Days')
    .addItem('3. Xóa Cache tất cả key ngay', 'menuClearCache')
    .addItem('4. Cập nhật tiêu đề 18 cột (giữ nguyên dữ liệu cũ)', 'menuUpdateBilingualHeaders')
    .addToUi();
}

function menuInitSheet() {
  var sheet = ensureUsersSheet_();
  applyHeaderRowStyle_(sheet);
  SpreadsheetApp.getUi().alert('Đã sẵn sàng bảng Users với 18 cột tiêu đề song ngữ Anh - Việt!');
}

function menuUpdateBilingualHeaders() {
  var sheet = ensureUsersSheet_();
  applyHeaderRowStyle_(sheet);
  SpreadsheetApp.getUi().alert('Đã cập nhật dòng 1 lên 18 cột tiêu đề song ngữ Anh - Việt (giữ nguyên toàn bộ dữ liệu khách cũ).');
}

function menuQuickCreate30Days() {
  var sheet = ensureUsersSheet_();
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var gen = function(n) {
    var s = '';
    for (var i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s;
  };
  var code = 'TC-' + gen(4) + '-' + gen(4);
  var exp = Utilities.formatDate(new Date(Date.now() + 30 * 86400000), 'GMT+7', 'yyyy-MM-dd');
  sheet.appendRow([code, 'Khách mới', 'ACTIVE', exp, 2, '', 0, 0, getVnToday_(), 0, '', 'Tạo từ Sheet', 0, '', '', 0, 0, 0]);
  invalidateUserCache_(code);
  SpreadsheetApp.getUi().alert('Đã tạo mã mới: ' + code + ' (Hết hạn: ' + exp + ')');
}

function menuClearCache() {
  var sheet = ensureUsersSheet_();
  var lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    var keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    var cacheKeys = [];
    for (var i = 0; i < keys.length; i++) {
      var k = normalizeKey_(keys[i][0]);
      if (k) cacheKeys.push(cacheKeyFor_(k));
    }
    if (cacheKeys.length > 0) {
      CacheService.getScriptCache().removeAll(cacheKeys);
    }
  }
  SpreadsheetApp.getUi().alert('Đã xóa bộ nhớ đệm CacheService cho tất cả mã kích hoạt!');
}
`;
}
