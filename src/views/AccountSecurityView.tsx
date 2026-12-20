import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Link2,
  Copy,
  Trash2,
  Download,
  LogOut,
  MailCheck,
  CheckCircle2,
  AlertTriangle,
  ArchiveRestore,
  Monitor,
} from 'lucide-react';
import { AuthSessionSummary, AuthUser, StudentParentLinkInfo } from '../types/auth';
import {
  claimLegacyRecords,
  createStudentInviteCode,
  deleteMyAccount,
  exportMyAccountData,
  getStudentLinks,
  listMySessions,
  requestEmailVerification,
  revokeAllSessions,
  revokeParentStudentLink,
  verifyEmailToken,
} from '../lib/authClient';
import { formatDateTimeTh } from '../lib/storageEngine';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SelfPasswordPanel } from '../components/AdminPasswordModals';
import {
  CLIENT_BUILD_INFO,
  ServerSystemVersionInfo,
  fetchServerSystemVersion,
} from '../lib/appVersion';

interface AccountSecurityViewProps {
  user: AuthUser;
  legacyLocalRecordSummary: { historyCount: number; wrongCount: number } | null;
  legacyPayload?: { history: unknown[]; wrongBook: Record<string, unknown> } | null;
  onUserUpdated: (next: AuthUser) => void;
  onLoggedOut: () => void;
  onLegacyClaimed: () => void;
}

export const AccountSecurityView: React.FC<AccountSecurityViewProps> = ({
  user,
  legacyLocalRecordSummary,
  legacyPayload,
  onUserUpdated,
  onLoggedOut,
  onLegacyClaimed,
}) => {
  const [sessions, setSessions] = useState<AuthSessionSummary[]>([]);
  const [links, setLinks] = useState<StudentParentLinkInfo[]>([]);
  const [inviteCode, setInviteCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [issuedVerifyToken, setIssuedVerifyToken] = useState<string | null>(null);
  const [ownershipConfirmed, setOwnershipConfirmed] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deletePhrase, setDeletePhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    details?: string[];
    confirmLabel: string;
    danger?: boolean;
    action: () => void | Promise<void>;
  } | null>(null);

  const [serverVersion, setServerVersion] = useState<ServerSystemVersionInfo | null>(null);

  const loadAccountData = async () => {
    try {
      const [sesRes, sysVer] = await Promise.all([
        listMySessions(),
        fetchServerSystemVersion(),
      ]);
      setSessions(sesRes.sessions);
      setServerVersion(sysVer);
      if (user.role === 'STUDENT') {
        const linkRes = await getStudentLinks();
        setLinks(linkRes.links);
      }
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    void loadAccountData();
  }, [user.id, user.role]);

  const executeGenerateInvite = async () => {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await createStudentInviteCode();
      setInviteCode({ code: res.code, expiresAt: res.expiresAt });
      setMessage('สร้างรหัสเชิญผู้ปกครองแบบใช้ครั้งเดียวสำเร็จ (หมดอายุใน 15 นาที)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สร้างรหัสเชิญไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateInvite = () => {
    setPendingConfirm({
      title: 'ยืนยันการสร้างรหัสเชิญผู้ปกครอง',
      description:
        'ระบบจะสร้างรหัสเชิญแบบใช้ได้ครั้งเดียว (หมดอายุใน 15 นาที) และรหัสเชิญเก่าที่ยังไม่ถูกใช้จะถูกยกเลิกทันที',
      details: [
        `บัญชีนักเรียน: ${user.displayName} (@${user.username})`,
        inviteCode
          ? `รหัสเดิมที่แสดงอยู่ (${inviteCode.code}) จะถูกแทนที่ด้วยรหัสใหม่`
          : 'ผู้ปกครองจะสามารถดูรายงานและช่วยตั้งเป้าหมายได้หลังยืนยันรหัส',
      ],
      confirmLabel: 'ยืนยันสร้างรหัสเชิญ',
      action: () => executeGenerateInvite(),
    });
  };

  const executeRevokeLink = async (linkId: string) => {
    setError(null);
    setBusy(true);
    try {
      await revokeParentStudentLink(linkId);
      setLinks((prev) => prev.filter((l) => l.id !== linkId));
      setMessage('ยกเลิกการเชื่อมต่อผู้ปกครองเรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ยกเลิกการเชื่อมต่อไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeLink = (link: StudentParentLinkInfo) => {
    setPendingConfirm({
      title: 'ยืนยันการยกเลิกเชื่อมต่อผู้ปกครอง',
      description:
        'หากยกเลิกการเชื่อมต่อ ผู้ปกครองบัญชีนี้จะไม่สามารถดูความก้าวหน้าและตั้งเป้าหมายการเรียนของคุณได้อีก',
      details: [`ผู้ปกครอง: ${link.parentName}`, `อีเมล: ${link.parentEmail}`],
      confirmLabel: 'ยืนยันยกเลิกการเชื่อมต่อ',
      danger: true,
      action: () => executeRevokeLink(link.id),
    });
  };

  const handleRequestEmailVerify = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await requestEmailVerification();
      if (res.emailVerificationToken) {
        setIssuedVerifyToken(res.emailVerificationToken);
        setVerifyTokenInput(res.emailVerificationToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ขอรหัสยืนยันไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmEmailVerify = async () => {
    if (!verifyTokenInput.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await verifyEmailToken(verifyTokenInput.trim());
      onUserUpdated({ ...user, emailVerified: true });
      setIssuedVerifyToken(null);
      setMessage('ยืนยันอีเมลเรียบร้อยแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ยืนยันอีเมลไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const executeClaimLegacy = async () => {
    if (!ownershipConfirmed || !legacyPayload) return;
    setError(null);
    setBusy(true);
    try {
      const res = await claimLegacyRecords({
        ownershipConfirmed: true,
        history: legacyPayload.history,
        wrongBook: legacyPayload.wrongBook,
      });
      setMessage(
        `โอนย้ายประวัติการสอบเดิมเข้าบัญชีของคุณแล้ว (Backup ID: ${res.backupId}, ประวัติรวม ${res.mergedHistoryCount} รายการ)`
      );
      onLegacyClaimed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โอนย้ายข้อมูลเดิมไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleClaimLegacy = () => {
    if (!ownershipConfirmed || !legacyPayload || !legacyLocalRecordSummary) return;
    setPendingConfirm({
      title: 'ยืนยันการเพิ่มและโอนย้ายประวัติการสอบเดิม',
      description:
        'ระบบจะสำรองข้อมูลเดิมและรวมประวัติการสอบจากเครื่องนี้เข้าสู่บัญชีคลาวด์ของคุณ',
      details: [
        `บัญชีปลายทาง: ${user.displayName} (@${user.username})`,
        `ประวัติการสอบ: ${legacyLocalRecordSummary.historyCount} ชุด · สมุดข้อผิด ${legacyLocalRecordSummary.wrongCount} ข้อ`,
      ],
      confirmLabel: 'ยืนยันโอนย้ายข้อมูล',
      action: () => executeClaimLegacy(),
    });
  };

  const handleExportData = async () => {
    setError(null);
    setBusy(true);
    try {
      const data = await exportMyAccountData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `SMART_M1_Account_Export_${user.username}_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage('ส่งออกข้อมูลส่วนบุคคล (JSON) สำเร็จแล้ว');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งออกข้อมูลไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const executeRevokeAll = async () => {
    setBusy(true);
    try {
      await revokeAllSessions();
      onLoggedOut();
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeAll = () => {
    setPendingConfirm({
      title: 'ยืนยันการยกเลิกเซสชันทุกอุปกรณ์',
      description:
        'ระบบจะออกจากระบบในทุกอุปกรณ์รวมถึงอุปกรณ์นี้ทันที คุณจะต้องเข้าสู่ระบบใหม่อีกครั้ง',
      details: [`จำนวนเซสชันที่ใช้งานอยู่: ${sessions.length} อุปกรณ์`],
      confirmLabel: 'ยืนยันยกเลิกทุกเซสชัน',
      danger: true,
      action: () => executeRevokeAll(),
    });
  };

  const executeDeleteAccount = async () => {
    setError(null);
    setBusy(true);
    try {
      await deleteMyAccount({
        password: deletePassword || undefined,
        confirmPhrase: deletePhrase || undefined,
      });
      onLoggedOut();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ลบบัญชีไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = (e: React.FormEvent) => {
    e.preventDefault();
    setPendingConfirm({
      title: 'ยืนยันการลบบัญชีและข้อมูลทั้งหมดถาวร',
      description:
        'การดำเนินการนี้ไม่สามารถย้อนกลับได้ โปรไฟล์ ประวัติการสอบ สมุดข้อผิด และการเชื่อมต่อทั้งหมดจะถูกลบอย่างถาวร',
      details: [`บัญชีที่จะลบ: ${user.displayName} (@${user.username})`, `อีเมล: ${user.email}`],
      confirmLabel: 'ยืนยันลบบัญชีถาวร',
      danger: true,
      action: () => executeDeleteAccount(),
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          บัญชีผู้ใช้ ความปลอดภัย และการเชื่อมต่อ (Account & Privacy)
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          จัดการเซสชัน รหัสเชิญผู้ปกครอง การโอนย้ายประวัติเดิมอย่างปลอดภัย การส่งออกข้อมูล และการลบบัญชีตามหลักคุ้มครองข้อมูลส่วนบุคคล
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* Account Identity Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-[#0F4C81]" />
            <h2 className="text-base font-semibold text-slate-900">ข้อมูลตัวตนและสิทธิ์บัญชี</h2>
          </div>
          <span className="rounded-md bg-sky-50 px-2.5 py-1 font-mono text-xs font-bold text-[#0F4C81]">
            {user.role}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <div className="text-slate-500">Immutable User ID</div>
            <div className="mt-1 truncate font-mono font-semibold text-slate-900">{user.id}</div>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <div className="text-slate-500">ชื่อผู้ใช้ / อีเมล</div>
            <div className="mt-1 font-semibold text-slate-900">{user.username}</div>
            <div className="text-slate-600">{user.email}</div>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <div className="text-slate-500">การยืนยันอีเมล</div>
            <div className="mt-1 font-semibold">
              {user.emailVerified ? (
                <span className="text-emerald-700">ยืนยันแล้ว</span>
              ) : (
                <span className="text-amber-700">ยังไม่ยืนยัน</span>
              )}
            </div>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <div className="text-slate-500">ความยินยอมผู้ปกครอง (PDPA)</div>
            <div className="mt-1 font-semibold text-slate-900">
              {user.parentalConsentAccepted
                ? `ยินยอมแล้ว (${formatDateTimeTh(user.parentalConsentAt)})`
                : 'ไม่ระบุ'}
            </div>
          </div>
        </div>

        {!user.emailVerified && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs">
            <div className="font-semibold text-amber-900">ยืนยันอีเมลของคุณ</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRequestEmailVerify()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-50"
              >
                <MailCheck className="h-3.5 w-3.5" />
                สร้างรหัสยืนยันอีเมล
              </button>
              {issuedVerifyToken && (
                <>
                  <input
                    value={verifyTokenInput}
                    onChange={(e) => setVerifyTokenInput(e.target.value)}
                    className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmEmailVerify()}
                    className="min-h-[36px] rounded-lg bg-[#0F4C81] px-3.5 py-1.5 font-semibold text-white"
                  >
                    ยืนยันทันที
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Password Management (Create/Link or Edit Own Password) */}
      <SelfPasswordPanel
        onSuccess={(msg) => {
          setError(null);
          setMessage(msg);
        }}
      />

      {/* Legacy Record Verified Ownership Claim (only shown when pre-auth local history exists) */}
      {legacyLocalRecordSummary && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-6">
          <div className="flex items-center gap-2 text-sky-900">
            <ArchiveRestore className="h-5 w-5" />
            <h2 className="text-base font-semibold">
              พบข้อมูลการสอบเดิมในอุปกรณ์นี้ (Legacy Records Ownership Claim)
            </h2>
          </div>
          <p className="mt-1.5 text-xs text-slate-700">
            พบประวัติการสอบ {legacyLocalRecordSummary.historyCount} ชุด และสมุดข้อผิด{' '}
            {legacyLocalRecordSummary.wrongCount} ข้อ จากเวอร์ชันก่อนหน้า ระบบจะไม่ผูกข้อมูลเดิมอัตโนมัติจนกว่าคุณจะยืนยันความเป็นเจ้าของ (และจะสร้าง Backup บนเซิร์ฟเวอร์ก่อนโอนย้าย)
          </p>
          <label className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-800">
            <input
              type="checkbox"
              checked={ownershipConfirmed}
              onChange={(e) => setOwnershipConfirmed(e.target.checked)}
            />
            ข้าพเจ้ายืนยันว่าประวัติการสอบเดิมบนเครื่องนี้เป็นของบัญชี {user.username} ({user.id})
          </label>
          <button
            type="button"
            disabled={!ownershipConfirmed || busy}
            onClick={() => void handleClaimLegacy()}
            className="mt-3 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40"
          >
            สำรองข้อมูลและโอนย้ายเข้าบัญชีของฉัน
          </button>
        </div>
      )}

      {/* Student-Side Parent Linking (Single-Use Expiring Invite Code + Revoke) */}
      {user.role === 'STUDENT' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Link2 className="h-5 w-5 text-[#0F4C81]" />
                <h2 className="text-base font-semibold text-slate-900">
                  เชื่อมต่อบัญชีผู้ปกครอง (Single-Use Expiring Invite Code)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                สร้างรหัสเชิญแบบใช้ได้ครั้งเดียว (หมดอายุภายใน 15 นาที) เพื่อให้ผู้ปกครองติดตามความก้าวหน้าและตั้งเป้าหมายการเรียนของคุณ
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGenerateInvite()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
            >
              <Link2 className="h-4 w-4" />
              สร้างรหัสเชิญผู้ปกครอง (15 นาที)
            </button>
          </div>

          {inviteCode && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3">
              <div>
                <div className="text-xs font-semibold text-sky-900">รหัสเชิญสำหรับส่งให้ผู้ปกครอง</div>
                <div className="mt-1 font-mono text-xl font-bold tracking-widest text-[#0F4C81]">
                  {inviteCode.code}
                </div>
                <div className="text-[11px] text-slate-600">
                  ใช้ได้ 1 ครั้ง · หมดอายุ {formatDateTimeTh(inviteCode.expiresAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(inviteCode.code)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F4C81]"
              >
                <Copy className="h-3.5 w-3.5" /> คัดลอกรหัส
              </button>
            </div>
          )}

          <div className="mt-4 border-t border-slate-100 pt-4">
            <div className="text-xs font-semibold text-slate-700">
              ผู้ปกครองที่เชื่อมต่ออยู่ ({links.length})
            </div>
            {links.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">ยังไม่มีผู้ปกครองเชื่อมต่อกับบัญชีนี้</p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100 text-xs">
                {links.map((l) => (
                  <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div>
                      <div className="font-semibold text-slate-900">{l.parentName}</div>
                      <div className="text-slate-500">
                        {l.parentEmail} · เชื่อมต่อเมื่อ {formatDateTimeTh(l.linkedAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRevokeLink(l)}
                      className="rounded-lg border border-red-200 px-3 py-1.5 font-medium text-red-700 hover:bg-red-50"
                    >
                      ยกเลิกการเชื่อมต่อ
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active Sessions & Revocation */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Monitor className="h-5 w-5 text-[#0F4C81]" />
            <h2 className="text-base font-semibold text-slate-900">
              เซสชันที่ใช้งานอยู่ ({sessions.length})
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleRevokeAll()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            ยกเลิกเซสชันทุกอุปกรณ์
          </button>
        </div>
        <div className="mt-3 divide-y divide-slate-100 text-xs">
          {sessions.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <div className="font-mono font-semibold text-slate-900">
                  {s.id.slice(0, 14)}… {s.current ? '(อุปกรณ์ปัจจุบัน)' : ''}
                </div>
                <div className="text-slate-500">
                  IP: {s.ipAddress || '-'} · Remember Me: {s.rememberMe ? '30 วัน' : '12 ชม.'} ·
                  หมดอายุ {formatDateTimeTh(s.expiresAt)}
                </div>
              </div>
              <span className="text-slate-500">ล่าสุด {formatDateTimeTh(s.lastSeenAt)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Data Protection: Export & Account Deletion */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">
            ส่งออกข้อมูลส่วนบุคคล (Data Export)
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            ดาวน์โหลดข้อมูลโปรไฟล์ ประวัติการสอบ สมุดข้อผิด และรายการเชื่อมต่อทั้งหมดของบัญชีคุณในรูปแบบ JSON
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExportData()}
            className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4 text-[#0F4C81]" />
            ดาวน์โหลดข้อมูลของฉัน (JSON)
          </button>
        </div>

        <form
          onSubmit={handleDeleteAccount}
          className="rounded-xl border border-red-200 bg-white p-6"
        >
          <h2 className="text-base font-semibold text-red-700">ลบบัญชีถาวร (Account Deletion)</h2>
          <p className="mt-1 text-xs text-slate-600">
            ลบข้อมูลส่วนบุคคล ประวัติการสอบ การเชื่อมต่อผู้ปกครอง และยกเลิกทุกเซสชันอย่างถาวร
          </p>
          <div className="mt-3">
            {user.authProvider === 'google' ? (
              <input
                required
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="พิมพ์ DELETE_MY_ACCOUNT เพื่อยืนยัน"
                className="min-h-[40px] w-full rounded-lg border border-red-200 px-3 py-1.5 font-mono text-xs"
              />
            ) : (
              <input
                required
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="กรอกรหัสผ่านปัจจุบันเพื่อยืนยันการลบบัญชี"
                className="min-h-[40px] w-full rounded-lg border border-red-200 px-3 py-1.5 text-xs"
              />
            )}
          </div>
          <button
            type="submit"
            disabled={busy}
            className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
            ยืนยันลบบัญชีและข้อมูลทั้งหมด
          </button>
        </form>
      </div>

      {/* App Build & Question Bank Version Summary (P1-VERSION) */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            ข้อมูลเวอร์ชันระบบและคลังข้อสอบ
          </h2>
          <span className="font-mono text-xs text-slate-600 tabular-nums">
            v.{serverVersion?.appVersion ?? CLIENT_BUILD_INFO.appVersion}{' '}
            {serverVersion?.appRevision ?? CLIENT_BUILD_INFO.appRevision} ·{' '}
            {serverVersion?.runtimeEnv ?? CLIENT_BUILD_INFO.deployEnv}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500">เวอร์ชันแอป / Rev / สภาพแวดล้อม</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              v.{serverVersion?.appVersion ?? CLIENT_BUILD_INFO.appVersion}{' '}
              {serverVersion?.appRevision ?? CLIENT_BUILD_INFO.appRevision} (
              {serverVersion?.runtimeEnv ?? CLIENT_BUILD_INFO.deployEnv})
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Schema: v.{serverVersion?.schemaVersion ?? CLIENT_BUILD_INFO.schemaVersion} · Commit:{' '}
              {(serverVersion?.commitSha || CLIENT_BUILD_INFO.commitSha)
                ? (serverVersion?.commitSha || CLIENT_BUILD_INFO.commitSha).slice(0, 10)
                : 'ไม่ระบุในสภาพแวดล้อมนี้'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500">เวลา Build / เซิร์ฟเวอร์เริ่มทำงาน</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-900">
              {CLIENT_BUILD_INFO.buildTime ? formatDateTimeTh(CLIENT_BUILD_INFO.buildTime) : '-'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Server: {serverVersion?.startedAt ? formatDateTimeTh(serverVersion.startedAt) : '-'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500">เวอร์ชันคลังข้อสอบ (Live DB)</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-900">
              {serverVersion ? serverVersion.questionBank.bankVersion : 'กำลังตรวจสอบ...'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              ใช้งานจริง {serverVersion?.questionBank.activeCount ?? '-'} / ทั้งหมด{' '}
              {serverVersion?.questionBank.total ?? '-'} ข้อ
            </div>
          </div>

          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500">สถานะคลัง (Published / Draft / Retired)</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-900">
              Published {serverVersion?.questionBank.publishedCount ?? '-'} · Draft{' '}
              {serverVersion?.questionBank.draftCount ?? '-'} · Retired{' '}
              {serverVersion?.questionBank.retiredCount ?? '-'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              Approved {serverVersion?.questionBank.approvedCount ?? '-'} · Review{' '}
              {serverVersion?.questionBank.reviewRequiredCount ?? '-'}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        details={pendingConfirm?.details}
        confirmLabel={pendingConfirm?.confirmLabel}
        danger={pendingConfirm?.danger}
        onConfirm={() => {
          const fn = pendingConfirm?.action;
          setPendingConfirm(null);
          if (fn) void fn();
        }}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
};
