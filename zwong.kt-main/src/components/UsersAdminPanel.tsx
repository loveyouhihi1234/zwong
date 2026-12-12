import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  CalendarPlus,
  BookOpen,
  X,
} from 'lucide-react';
import {
  addDaysToVnDateKey,
  buildGoogleAppsScriptCode,
  callSheetsApi,
  generateLicenseKey,
  getVnTodayDateKey,
  isExpiredLicenseDate,
  normalizeSheetUserRecord,
  parseMstListInput,
  SHEET_HEADER_COLUMNS,
  summarizeSheetUsers,
  validateAppsScriptWebAppUrl,
  type SheetUserRecord,
} from '../utils/sheetsLicense';

export const SHEETS_URL_STORAGE_KEY = 'taxcap_sheets_url_v2';
const LEGACY_SHEETS_URL_STORAGE_KEY = 'taxcap_sheets_url';
const ADMIN_SECRET_STORAGE_KEY = 'taxcap_sheets_admin_secret_v2';
const LEGACY_ADMIN_SECRET_STORAGE_KEY = 'taxcap_sheets_admin_secret';

function purgeLegacySheetsStorageOnce() {
  try {
    if (localStorage.getItem(LEGACY_SHEETS_URL_STORAGE_KEY) !== null) {
      localStorage.removeItem(LEGACY_SHEETS_URL_STORAGE_KEY);
    }
    if (sessionStorage.getItem(LEGACY_ADMIN_SECRET_STORAGE_KEY) !== null) {
      sessionStorage.removeItem(LEGACY_ADMIN_SECRET_STORAGE_KEY);
    }
  } catch {
    // ignore storage access issues
  }
}

type StatusFilter = 'all' | 'active' | 'locked' | 'expired';

export const UsersAdminPanel: React.FC = () => {
  const [scriptUrl, setScriptUrl] = useState<string>(() => {
    purgeLegacySheetsStorageOnce();
    return localStorage.getItem(SHEETS_URL_STORAGE_KEY) || '';
  });
  const [adminSecret, setAdminSecret] = useState<string>(() => {
    purgeLegacySheetsStorageOnce();
    return sessionStorage.getItem(ADMIN_SECRET_STORAGE_KEY) || '';
  });
  const [showSecret, setShowSecret] = useState<boolean>(false);

  const [users, setUsers] = useState<SheetUserRecord[]>([]);
  const [connected, setConnected] = useState<boolean>(false);
  const [legacyScriptWarning, setLegacyScriptWarning] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [actionBusyKey, setActionBusyKey] = useState<string>('');
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState<boolean>(() => !localStorage.getItem(SHEETS_URL_STORAGE_KEY));

  // Inline MST editor state
  const [editingMstKey, setEditingMstKey] = useState<string>('');
  const [editMaxMstDraft, setEditMaxMstDraft] = useState<number>(0);
  const [editMstListDraft, setEditMstListDraft] = useState<string>('');

  // Generator state for Code.gs setup helper
  const [setupSecretDraft, setSetupSecretDraft] = useState<string>('taxcap-admin-2026');
  const [copiedScript, setCopiedScript] = useState<boolean>(false);
  const [copiedUserKey, setCopiedUserKey] = useState<string>('');

  // Create new license form
  const [newKey, setNewKey] = useState<string>(() => generateLicenseKey());
  const [newName, setNewName] = useState<string>('');
  const [newDuration, setNewDuration] = useState<'7' | '30' | '90' | '365' | 'FOREVER' | 'CUSTOM'>('30');
  const [newCustomDate, setNewCustomDate] = useState<string>(() => addDaysToVnDateKey(30));
  const [newMaxDevices, setNewMaxDevices] = useState<number>(2);
  const [newMaxMst, setNewMaxMst] = useState<number>(0);
  const [newDailyLimit, setNewDailyLimit] = useState<number>(0);
  const [newNote, setNewNote] = useState<string>('');
  const [creating, setCreating] = useState<boolean>(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const todayKey = getVnTodayDateKey();

  const handleScriptUrlChange = (val: string) => {
    setScriptUrl(val);
    if (val.trim()) {
      localStorage.setItem(SHEETS_URL_STORAGE_KEY, val.trim());
    } else {
      localStorage.removeItem(SHEETS_URL_STORAGE_KEY);
    }
  };

  const handleSecretChange = (val: string) => {
    setAdminSecret(val);
    if (val) {
      sessionStorage.setItem(ADMIN_SECRET_STORAGE_KEY, val);
    } else {
      sessionStorage.removeItem(ADMIN_SECRET_STORAGE_KEY);
    }
  };

  const handleResetSheetConnection = () => {
    setScriptUrl('');
    setAdminSecret('');
    setUsers([]);
    setConnected(false);
    setLegacyScriptWarning(false);
    setShowSetupGuide(true);
    localStorage.removeItem(SHEETS_URL_STORAGE_KEY);
    localStorage.removeItem(LEGACY_SHEETS_URL_STORAGE_KEY);
    sessionStorage.removeItem(ADMIN_SECRET_STORAGE_KEY);
    sessionStorage.removeItem(LEGACY_ADMIN_SECRET_STORAGE_KEY);
    setFeedback({
      type: 'ok',
      text: 'Đã xóa liên kết Google Sheet cũ. Hãy làm theo 4 bước bên dưới để tạo Sheet mới hoặc cập nhật Code.gs 18 cột.',
    });
  };

  const fetchUsers = useCallback(
    async (explicitUrl?: string, explicitSecret?: string, preserveFeedback = false) => {
      const url = (explicitUrl ?? scriptUrl).trim();
      const secret = (explicitSecret ?? adminSecret).trim();
      if (!url || !secret) {
        setFeedback({ type: 'err', text: 'Hãy nhập đủ URL Google Apps Script và Mật khẩu Admin.' });
        return;
      }
      if (!validateAppsScriptWebAppUrl(url)) {
        setFeedback({
          type: 'err',
          text: 'URL phải có dạng https://script.google.com/macros/s/.../exec',
        });
        return;
      }

      setLoading(true);
      if (!preserveFeedback) setFeedback(null);
      try {
        const res = await callSheetsApi<{ users?: Partial<SheetUserRecord>[]; schemaVersion?: number }>(url, {
          action: 'admin_list',
          adminSecret: secret,
        });
        if (!res.ok) {
          setConnected(false);
          setLegacyScriptWarning(false);
          setFeedback({ type: 'err', text: res.message || 'Không xác thực được quyền Admin.' });
          return;
        }
        const normalized = Array.isArray(res.users)
          ? res.users.map((row) => normalizeSheetUserRecord(row))
          : [];
        const isLegacy = Number(res.schemaVersion || 0) < 3;
        setUsers(normalized);
        setConnected(true);
        setLegacyScriptWarning(isLegacy);
        localStorage.setItem(SHEETS_URL_STORAGE_KEY, url);
        if (!isLegacy) setShowSetupGuide(false);
      } catch (err) {
        setConnected(false);
        setLegacyScriptWarning(false);
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Lỗi kết nối Google Apps Script.',
        });
      } finally {
        setLoading(false);
      }
    },
    [scriptUrl, adminSecret],
  );

  useEffect(() => {
    if (scriptUrl.trim() && adminSecret.trim()) {
      fetchUsers(scriptUrl, adminSecret);
    }
    // Only auto-connect once on initial mount if credentials are already in session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const summary = useMemo(() => summarizeSheetUsers(users, todayKey), [users, todayKey]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      const expired = isExpiredLicenseDate(u.expiresAt, todayKey);
      if (statusFilter === 'active' && (u.status !== 'ACTIVE' || expired)) return false;
      if (statusFilter === 'locked' && u.status !== 'LOCKED') return false;
      if (statusFilter === 'expired' && !expired) return false;
      if (!q) return true;
      return (
        u.licenseKey.toLowerCase().includes(q) ||
        u.userName.toLowerCase().includes(q) ||
        u.note.toLowerCase().includes(q) ||
        u.mstList.some((m) => m.toLowerCase().includes(q)) ||
        u.deviceLabels.some((d) => d.toLowerCase().includes(q)) ||
        u.deviceIds.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [users, searchQuery, statusFilter, todayKey]);

  const handleCopyCodeGs = async () => {
    const gs = buildGoogleAppsScriptCode(setupSecretDraft || 'taxcap-admin-2026');
    await navigator.clipboard.writeText(gs).catch(() => {});
    setCopiedScript(true);
    if (!adminSecret) {
      handleSecretChange(setupSecretDraft || 'taxcap-admin-2026');
    }
    setTimeout(() => setCopiedScript(false), 1800);
  };

  const handleCopyLicenseKey = async (key: string) => {
    await navigator.clipboard.writeText(key).catch(() => {});
    setCopiedUserKey(key);
    setTimeout(() => setCopiedUserKey(''), 1500);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected) {
      setFeedback({ type: 'err', text: 'Hãy kết nối Google Sheets trước khi tạo mã.' });
      return;
    }
    const cleanKey = newKey.trim().toUpperCase();
    if (!cleanKey) {
      setFeedback({ type: 'err', text: 'Mã kích hoạt không được để trống.' });
      return;
    }
    const expiresAt =
      newDuration === 'FOREVER'
        ? 'FOREVER'
        : newDuration === 'CUSTOM'
          ? newCustomDate
          : addDaysToVnDateKey(Number(newDuration), todayKey);

    setCreating(true);
    setFeedback(null);
    try {
      const res = await callSheetsApi<{ user?: SheetUserRecord }>(scriptUrl, {
        action: 'admin_create',
        adminSecret,
        licenseKey: cleanKey,
        userName: newName.trim() || 'Khách hàng mới',
        status: 'ACTIVE',
        expiresAt,
        maxDevices: newMaxDevices,
        maxMst: newMaxMst,
        dailyLimit: newDailyLimit,
        note: newNote.trim(),
      });
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.message || 'Không tạo được mã kích hoạt.' });
        return;
      }
      await navigator.clipboard.writeText(cleanKey).catch(() => {});
      const mstLabel = newMaxMst > 0 ? `${newMaxMst} MST` : 'Không giới hạn MST';
      setFeedback({
        type: 'ok',
        text: `Đã tạo & sao chép mã ${cleanKey} (Hạn: ${expiresAt === 'FOREVER' ? 'Vĩnh viễn' : expiresAt} · ${mstLabel}).`,
      });
      setNewKey(generateLicenseKey());
      setNewName('');
      setNewNote('');
      await fetchUsers(undefined, undefined, true);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi tạo mã.' });
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateUser = async (
    user: SheetUserRecord,
    patch: {
      status?: 'ACTIVE' | 'LOCKED';
      expiresAt?: string;
      resetDevices?: boolean;
      resetMst?: boolean;
      maxMst?: number;
      mstList?: string[];
    },
    successLabel: string,
  ) => {
    setActionBusyKey(user.licenseKey);
    setFeedback(null);
    try {
      const res = await callSheetsApi<{ schemaVersion?: number }>(scriptUrl, {
        action: 'admin_update',
        adminSecret,
        licenseKey: user.licenseKey,
        ...patch,
      });
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.message || 'Không cập nhật được.' });
        return;
      }
      const touchesMst =
        patch.maxMst !== undefined || patch.mstList !== undefined || Boolean(patch.resetMst);
      if (touchesMst && Number(res.schemaVersion || 0) < 3) {
        setLegacyScriptWarning(true);
        setShowSetupGuide(true);
        setFeedback({
          type: 'err',
          text: 'Google Apps Script vẫn đang chạy bản 12 cột cũ nên chưa lưu được giới hạn MST. Hãy bấm "Sao chép Code.gs" mới dán đè vào Apps Script và chọn Triển khai → Quản lý các bản triển khai → Chỉnh sửa → Phiên bản mới.',
        });
        setEditingMstKey('');
        await fetchUsers(undefined, undefined, true);
        return;
      }
      setFeedback({ type: 'ok', text: `${user.licenseKey}: ${successLabel}` });
      setEditingMstKey('');
      await fetchUsers(undefined, undefined, true);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi cập nhật.' });
    } finally {
      setActionBusyKey('');
    }
  };

  const openInlineMstEditor = (u: SheetUserRecord) => {
    setEditingMstKey(u.licenseKey);
    setEditMaxMstDraft(u.maxMst);
    setEditMstListDraft(u.mstList.join(', '));
  };

  const handleSaveInlineMst = async (u: SheetUserRecord) => {
    const parsedList = parseMstListInput(editMstListDraft);
    await handleUpdateUser(
      u,
      {
        maxMst: Math.max(0, Number(editMaxMstDraft) || 0),
        mstList: parsedList,
      },
      `Đã lưu MST (${parsedList.length}/${editMaxMstDraft > 0 ? editMaxMstDraft : '∞'})`,
    );
  };

  const handleDeleteUser = async (licenseKey: string) => {
    setActionBusyKey(licenseKey);
    setConfirmDeleteKey('');
    setFeedback(null);
    try {
      const res = await callSheetsApi(scriptUrl, {
        action: 'admin_delete',
        adminSecret,
        licenseKey,
      });
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.message || 'Không xóa được tài khoản.' });
        return;
      }
      setFeedback({ type: 'ok', text: `Đã xóa mã ${licenseKey}.` });
      await fetchUsers(undefined, undefined, true);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Lỗi xóa tài khoản.' });
    } finally {
      setActionBusyKey('');
    }
  };

  return (
    <div className="space-y-6">
      {/* Connection Header Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-emerald-700 shrink-0" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Quản lý Người dùng qua Google Sheets (18 cột)
              </h2>
              <p className="text-xs text-slate-600">
                Định danh phần cứng <code className="font-mono">hw_...</code> (CPU · RAM · Ổ cứng cố định · OS), giới hạn MST chung cho HĐĐT &amp; Hồ sơ, cache riêng từng key <code className="font-mono">u_&lt;key&gt;</code> và tự xóa cache khi sửa tay (<code className="font-mono">onEdit</code>).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(scriptUrl.trim() || connected) && (
              <button
                type="button"
                onClick={handleResetSheetConnection}
                className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Xóa link cũ / Đổi Sheet mới</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSetupGuide((v) => !v)}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>{showSetupGuide ? 'Ẩn hướng dẫn cài đặt' : 'Hướng dẫn cài & nâng cấp Code.gs 18 cột'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 items-end">
          <div className="md:col-span-6">
            <label htmlFor="sheets-url-input" className="block text-xs font-medium text-slate-700">
              URL Google Apps Script Web App
            </label>
            <input
              id="sheets-url-input"
              type="url"
              value={scriptUrl}
              onChange={(e) => handleScriptUrlChange(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="sheets-secret-input" className="block text-xs font-medium text-slate-700">
              Mật khẩu Admin (ADMIN_SECRET)
            </label>
            <div className="relative mt-1">
              <input
                id="sheets-secret-input"
                type={showSecret ? 'text' : 'password'}
                value={adminSecret}
                onChange={(e) => handleSecretChange(e.target.value)}
                placeholder="Nhập mật khẩu trong Code.gs..."
                className="w-full rounded-lg border border-slate-300 pl-3 pr-9 py-2 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <button
                type="button"
                aria-label={showSecret ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                onClick={() => setShowSecret((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
              >
                {showSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div className="md:col-span-2">
            <button
              type="button"
              onClick={() => fetchUsers()}
              disabled={loading}
              className="w-full whitespace-nowrap inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{connected ? 'Tải lại' : 'Kết nối'}</span>
            </button>
          </div>
        </div>

        {connected && legacyScriptWarning && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <span>
              <strong>Apps Script đang chạy bản 12 cột cũ:</strong> Tính năng <strong>Giới hạn MST</strong>, cấu hình phần cứng và đếm 3 tab chỉ hoạt động sau khi dán đè <code className="font-mono">Code.gs</code> 18 cột mới và chọn <strong>Triển khai → Quản lý các bản triển khai → Chỉnh sửa → Phiên bản mới</strong>.
            </span>
            <button
              type="button"
              onClick={() => setShowSetupGuide(true)}
              className="whitespace-nowrap rounded-md bg-amber-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
            >
              Mở Code.gs 18 cột
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`rounded-lg border px-3 py-2 text-xs font-medium ${
              feedback.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Setup Guide Drawer */}
        {showSetupGuide && (
          <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-sky-950">
                  Hướng dẫn cài đặt &amp; nâng cấp trọn gói (Code.gs 18 cột · Google Sheet · GitHub Pages · Extension)
                </div>
                <p className="mt-0.5 text-[11px] text-sky-900/80">
                  Đặt mật khẩu Admin trước, sau đó bấm <strong>Sao chép Code.gs</strong> (đã nâng cấp lên 18 cột song ngữ A → R, tương thích ngược 100% với Sheet 12 cột cũ).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={setupSecretDraft}
                  onChange={(e) => setSetupSecretDraft(e.target.value)}
                  aria-label="Đặt mật khẩu Admin trước khi sao chép Code.gs"
                  placeholder="Đặt Mật khẩu Admin..."
                  className="rounded-md border border-sky-300 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 w-44"
                />
                <button
                  type="button"
                  onClick={handleCopyCodeGs}
                  className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-md bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800"
                >
                  {copiedScript ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedScript ? 'Đã chép Code.gs' : 'Sao chép Code.gs'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs leading-relaxed text-slate-700">
              <div className="rounded-lg border border-sky-200 bg-white p-3.5 space-y-1.5">
                <div className="font-semibold text-slate-900">Bước 1 — Nâng cấp Sheet cũ (giữ nguyên link /exec cũ)</div>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>Mở Google Sheet đang dùng → menu <strong>Tiện ích mở rộng → Apps Script</strong>.</li>
                  <li>Dán đè toàn bộ đoạn <code className="font-mono">Code.gs</code> mới vừa sao chép ở nút trên và bấm <strong>Lưu (Ctrl+S)</strong>.</li>
                  <li>Bấm <strong>Triển khai → Quản lý các bản triển khai (Manage deployments)</strong> → biểu tượng bút chì <strong>Chỉnh sửa</strong> → mục Phiên bản chọn <strong>Phiên bản mới (New version)</strong> → <strong>Triển khai</strong> (link <code className="font-mono">/exec</code> giữ nguyên 100%).</li>
                  <li>Quay lại Sheet, mở menu <strong>TaxCap Admin → 4. Cập nhật tiêu đề 18 cột</strong> để bổ sung 6 cột M → R mà không lệch dữ liệu khách cũ.</li>
                </ol>
              </div>

              <div className="rounded-lg border border-sky-200 bg-white p-3.5 space-y-1.5">
                <div className="font-semibold text-slate-900">Bước 2 — Hoặc tạo Google Sheet mới tinh</div>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>Truy cập <code className="font-mono">sheets.new</code> để tạo file Google Sheet mới (để quyền <strong>Riêng tư</strong>).</li>
                  <li>Vào <strong>Tiện ích mở rộng → Apps Script</strong>, dán <code className="font-mono">Code.gs</code> và bấm <strong>Lưu</strong>.</li>
                  <li>Chọn hàm <code className="font-mono">menuInitSheet</code> → bấm <strong>Chạy (Run)</strong> và cấp quyền để tạo bảng <strong>Users</strong> 18 cột.</li>
                  <li>Bấm <strong>Triển khai → Tùy chọn triển khai mới → Ứng dụng web</strong> (Thực thi: <strong>Tôi</strong> · Quyền truy cập: <strong>Bất kỳ ai</strong>) rồi dán URL <code className="font-mono">/exec</code> lên ô phía trên.</li>
                </ol>
              </div>

              <div className="rounded-lg border border-sky-200 bg-white p-3.5 space-y-1.5">
                <div className="font-semibold text-slate-900">Bước 3 — Đưa trang quản trị lên GitHub Pages (Miễn phí)</div>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>Đẩy mã nguồn lên nhánh <code className="font-mono">main</code> (dự án có sẵn <code className="font-mono">.github/workflows/deploy-pages.yml</code>).</li>
                  <li>Vào <strong>Settings → Pages</strong> → mục <strong>Source</strong> chọn <strong>GitHub Actions</strong>.</li>
                  <li>Chờ workflow chạy xanh (~1 phút) rồi mở link GitHub Pages, vào tab <strong>Quản lý User</strong> để kết nối.</li>
                </ol>
              </div>

              <div className="rounded-lg border border-sky-200 bg-white p-3.5 space-y-1.5">
                <div className="font-semibold text-slate-900">Bước 4 — Đóng gói Extension khóa cứng URL &amp; gửi khách</div>
                <ol className="list-decimal pl-4 space-y-1">
                  <li>Tạo mã kích hoạt bên dưới (chọn số máy + giới hạn MST nếu bán theo doanh nghiệp).</li>
                  <li>Sang tab <strong>Tải &amp; Cài Extension</strong> → tải <code className="font-mono">taxcap-suite-mv3.zip</code>: URL Apps Script sẽ được <strong>khóa cứng</strong> trong <code className="font-mono">config.js</code> và ẩn ô sửa URL ở máy khách.</li>
                  <li>Khách chỉ có nút <strong>Đăng xuất key</strong>; muốn chuyển sang máy tính mới phải liên hệ Admin bấm <strong>Reset máy</strong>.</li>
                </ol>
              </div>
            </div>

            {/* Bilingual 18-column schema reference */}
            <div className="rounded-lg border border-sky-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 bg-slate-50 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">
                  Cấu trúc 18 cột tiêu đề song ngữ (Anh – Việt) trong sheet Users (A → R)
                </span>
                <span className="text-[11px] text-slate-500">
                  Giữ nguyên 12 cột cũ A → L, nối thêm 6 cột mới M → R
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px bg-slate-100">
                {SHEET_HEADER_COLUMNS.map((col, idx) => (
                  <div key={col.key} className="bg-white px-3 py-2 text-[11px]">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-[10px] text-slate-400">{String.fromCharCode(65 + idx)}</span>
                      <code className="font-mono font-semibold text-slate-900">{col.key}</code>
                      <span className="font-medium text-sky-800">({col.viLabel})</span>
                    </div>
                    <p className="mt-0.5 text-slate-500 leading-snug">{col.description}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11.5px] text-emerald-900">
              <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>
                <strong>Hiệu năng &amp; chống lách bản quyền:</strong> Apps Script lưu cache riêng từng mã (<code className="font-mono">u_&lt;key&gt;</code>), tra đúng 1 dòng bằng <code className="font-mono">createTextFinder</code>, tự xóa cache ngay khi bạn sửa tay (<code className="font-mono">onEdit</code>) và trả về <code className="font-mono">serverNowMs</code> chống tua ngược đồng hồ máy tính.
              </span>
            </div>
          </div>
        )}
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Tổng mã kích hoạt</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">{summary.totalUsers}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Đang hoạt động</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">{summary.activeCount}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Đã khóa / Hết hạn</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {summary.lockedCount + summary.expiredCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Tổng lượt dùng (3 tab)</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-sky-700">{summary.totalSolvedAll}</div>
          <div className="mt-1 font-mono text-[10.5px] text-slate-500 tabular-nums">
            Cap: {summary.totalCaptchaAll} · HĐ: {summary.totalHddtAll} · HS: {summary.totalHosoAll}
          </div>
        </div>
      </div>

      {/* Create New User / License Key */}
      <form onSubmit={handleCreateUser} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-sky-700" />
            <span>Tạo mã kích hoạt mới</span>
          </h3>
          <span className="text-xs text-slate-500">Tự động sao chép mã sau khi tạo</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Tên người dùng / Khách</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ví dụ: Kế toán Minh Anh"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700">Mã kích hoạt</label>
            <div className="mt-1 flex gap-1.5">
              <input
                type="text"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value.toUpperCase())}
                className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setNewKey(generateLicenseKey())}
                className="shrink-0 rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Đổi mã
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Thời hạn</label>
            <select
              value={newDuration}
              onChange={(e) => setNewDuration(e.target.value as typeof newDuration)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="7">7 ngày</option>
              <option value="30">1 tháng (30 ngày)</option>
              <option value="90">3 tháng (90 ngày)</option>
              <option value="365">1 năm (365 ngày)</option>
              <option value="FOREVER">Vĩnh viễn</option>
              <option value="CUSTOM">Chọn ngày...</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Số máy tối đa</label>
            <select
              value={newMaxDevices}
              onChange={(e) => setNewMaxDevices(Number(e.target.value) || 1)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value={1}>1 máy</option>
              <option value={2}>2 máy</option>
              <option value={3}>3 máy</option>
              <option value={5}>5 máy</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 items-end">
          {newDuration === 'CUSTOM' && (
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700">Ngày hết hạn</label>
              <input
                type="date"
                value={newCustomDate}
                onChange={(e) => setNewCustomDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-xs text-slate-900"
              />
            </div>
          )}

          <div className={newDuration === 'CUSTOM' ? 'sm:col-span-2' : 'sm:col-span-3'}>
            <label htmlFor="new-max-mst-input" className="block text-xs font-medium text-slate-700">
              Giới hạn MST (0 = không giới hạn)
            </label>
            <input
              id="new-max-mst-input"
              type="number"
              min={0}
              value={newMaxMst}
              onChange={(e) => setNewMaxMst(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>

          <div className={newDuration === 'CUSTOM' ? 'sm:col-span-2' : 'sm:col-span-3'}>
            <label className="block text-xs font-medium text-slate-700">Giới hạn lượt/ngày (0 = KGH)</label>
            <input
              type="number"
              min={0}
              value={newDailyLimit}
              onChange={(e) => setNewDailyLimit(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900"
            />
          </div>

          <div className={newDuration === 'CUSTOM' ? 'sm:col-span-4' : 'sm:col-span-4'}>
            <label className="block text-xs font-medium text-slate-700">Ghi chú (Zalo / SĐT / Gói)</label>
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Ví dụ: Zalo 0901xxx - Gói 3 MST"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={creating || !connected}
              className="w-full whitespace-nowrap inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{creating ? 'Đang lưu...' : 'Tạo & Sao chép mã'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Users Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tên, mã, MST hoặc cấu hình máy..."
                className="rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs text-slate-900 w-64 focus:border-sky-600 focus:outline-none"
              />
            </div>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
              {(
                [
                  { id: 'all', label: 'Tất cả' },
                  { id: 'active', label: 'Đang bật' },
                  { id: 'locked', label: 'Đã khóa' },
                  { id: 'expired', label: 'Hết hạn' },
                ] as { id: StatusFilter; label: string }[]
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    statusFilter === pill.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
          </div>

          <span className="text-xs text-slate-500">Hiển thị {filteredUsers.length}/{users.length}</span>
        </div>

        {!connected ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nhập URL Google Apps Script và Mật khẩu Admin ở khung trên rồi bấm <strong>Kết nối</strong> để xem và quản lý danh sách người dùng.
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Chưa có mã kích hoạt nào khớp bộ lọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Người dùng &amp; Mã</th>
                  <th className="px-3 py-2.5 font-semibold">Trạng thái</th>
                  <th className="px-3 py-2.5 font-semibold">Hết hạn</th>
                  <th className="px-3 py-2.5 font-semibold">Thiết bị (Phần cứng)</th>
                  <th className="px-3 py-2.5 font-semibold">MST đã gắn</th>
                  <th className="px-3 py-2.5 font-semibold">Lượt dùng (3 tab)</th>
                  <th className="px-3 py-2.5 font-semibold">Dùng gần nhất</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Thao tác 1 chạm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const expired = isExpiredLicenseDate(u.expiresAt, todayKey);
                  const busy = actionBusyKey === u.licenseKey;
                  const usedTodayClean = u.usedDate === todayKey ? u.usedToday : 0;
                  const isEditingMst = editingMstKey === u.licenseKey;

                  return (
                    <tr key={u.licenseKey} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{u.userName || '—'}</div>
                        <div className="mt-0.5 flex items-center gap-1.5">
                          <code className="font-mono text-[11px] font-semibold text-sky-800 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200">
                            {u.licenseKey}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopyLicenseKey(u.licenseKey)}
                            aria-label={`Sao chép mã ${u.licenseKey}`}
                            className="text-slate-400 hover:text-slate-700"
                          >
                            {copiedUserKey === u.licenseKey ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        {u.note && <div className="mt-0.5 text-[11px] text-slate-500">{u.note}</div>}
                      </td>

                      <td className="px-3 py-3">
                        {u.status === 'LOCKED' ? (
                          <span className="inline-flex items-center rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 border border-rose-200">
                            Đã khóa
                          </span>
                        ) : expired ? (
                          <span className="inline-flex items-center rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-200">
                            Hết hạn
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 border border-emerald-200">
                            Đang bật
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {u.expiresAt === 'FOREVER' ? 'Vĩnh viễn' : u.expiresAt}
                      </td>

                      <td className="px-3 py-3 max-w-[240px]">
                        <div className="font-mono tabular-nums font-semibold text-slate-800">
                          {u.deviceCount}/{u.maxDevices} máy
                        </div>
                        {u.deviceLabels.length > 0 ? (
                          <div className="mt-1 space-y-0.5">
                            {u.deviceLabels.map((lbl, idx) => (
                              <div
                                key={`${u.licenseKey}-dev-${idx}`}
                                className="text-[10.5px] leading-snug text-slate-600 break-words"
                              >
                                {lbl}
                              </div>
                            ))}
                          </div>
                        ) : u.deviceIds.length > 0 ? (
                          <div className="mt-1 font-mono text-[10.5px] text-slate-500 break-all">
                            {u.deviceIds.join(', ')}
                          </div>
                        ) : (
                          <div className="mt-0.5 text-[10.5px] text-slate-400">Chưa gắn máy</div>
                        )}
                      </td>

                      <td className="px-3 py-3 max-w-[210px]">
                        {isEditingMst ? (
                          <div className="space-y-1.5 rounded-lg border border-sky-200 bg-sky-50/60 p-2">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10.5px] text-slate-600 whitespace-nowrap">Giới hạn:</span>
                              <input
                                type="number"
                                min={0}
                                value={editMaxMstDraft}
                                onChange={(e) => setEditMaxMstDraft(Math.max(0, Number(e.target.value) || 0))}
                                className="w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-900"
                              />
                              <span className="text-[10px] text-slate-500">(0=∞)</span>
                            </div>
                            <input
                              type="text"
                              value={editMstListDraft}
                              onChange={(e) => setEditMstListDraft(e.target.value)}
                              placeholder="0101234567, 0101234567-001"
                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-900"
                            />
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleSaveInlineMst(u)}
                                className="rounded bg-sky-700 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-sky-800"
                              >
                                Lưu MST
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMstKey('')}
                                className="rounded border border-slate-300 bg-white p-0.5 text-slate-500 hover:text-slate-800"
                                aria-label="Hủy sửa MST"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono tabular-nums font-semibold text-slate-800">
                                {u.mstList.length}/{u.maxMst > 0 ? u.maxMst : '∞'}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => openInlineMstEditor(u)}
                                className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-50"
                                title="Sửa giới hạn MST hoặc danh sách MST"
                              >
                                <Pencil className="h-2.5 w-2.5" />
                                <span>Sửa</span>
                              </button>
                            </div>
                            {u.mstList.length > 0 ? (
                              <div className="mt-1 font-mono text-[10.5px] leading-snug text-slate-600 break-words">
                                {u.mstList.join(', ')}
                              </div>
                            ) : (
                              <div className="mt-0.5 text-[10.5px] text-slate-400">Chưa gắn MST</div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        <div>
                          {u.dailyLimit > 0 ? `${usedTodayClean}/${u.dailyLimit}` : usedTodayClean} ·{' '}
                          <span className="font-semibold text-slate-900">{u.totalSolved}</span>
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-slate-500">
                          Cap: {u.captchaCount} · HĐ: {u.hddtCount} · HS: {u.hosoCount}
                        </div>
                      </td>

                      <td className="px-3 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {u.lastUsedAt || 'Chưa dùng'}
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleUpdateUser(
                                u,
                                { status: u.status === 'LOCKED' ? 'ACTIVE' : 'LOCKED' },
                                u.status === 'LOCKED' ? 'Đã mở khóa' : 'Đã khóa tài khoản',
                              )
                            }
                            className={`whitespace-nowrap inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                              u.status === 'LOCKED'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                            }`}
                          >
                            {u.status === 'LOCKED' ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                            <span>{u.status === 'LOCKED' ? 'Mở khóa' : 'Khóa'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              const base =
                                u.expiresAt !== 'FOREVER' && !expired ? u.expiresAt : todayKey;
                              const nextDate = addDaysToVnDateKey(30, base);
                              handleUpdateUser(u, { expiresAt: nextDate }, `Đã gia hạn tới ${nextDate}`);
                            }}
                            className="whitespace-nowrap inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <CalendarPlus className="h-3 w-3" />
                            <span>+30 ngày</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy || u.deviceCount === 0}
                            onClick={() =>
                              handleUpdateUser(u, { resetDevices: true }, 'Đã xóa danh sách thiết bị & cấu hình')
                            }
                            className="whitespace-nowrap inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Reset máy</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy || u.mstList.length === 0}
                            onClick={() =>
                              handleUpdateUser(u, { resetMst: true }, 'Đã xóa danh sách MST đã gắn')
                            }
                            className="whitespace-nowrap inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Reset MST</span>
                          </button>

                          {confirmDeleteKey === u.licenseKey ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeleteUser(u.licenseKey)}
                              className="whitespace-nowrap rounded-md bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700"
                            >
                              Xác nhận xóa
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`Xóa mã ${u.licenseKey}`}
                              onClick={() => setConfirmDeleteKey(u.licenseKey)}
                              className="rounded-md border border-slate-200 bg-white p-1 text-slate-400 hover:text-rose-600 hover:border-rose-200"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
