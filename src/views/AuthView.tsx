import React, { useState } from 'react';
import {
  ShieldCheck,
  LogIn,
  UserPlus,
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  Crown,
  MailCheck,
  RefreshCw,
  LogOut,
  Eye,
  EyeOff,
} from 'lucide-react';
import { AuthUser } from '../types/auth';
import {
  PersistentAuthResult,
  claimOwnerSuperAdminBootstrap,
  loginWithEmailPassword,
  logoutSession,
  registerWithEmailPassword,
  reloadEmailVerificationStatus,
  resendVerificationEmail,
  sendFirebasePasswordReset,
  signInWithGooglePersistent,
} from '../lib/authClient';
import { DEPLOYMENT_OWNER_EMAIL } from '../lib/firebaseClient';
import { APP_BRAND_NAME } from '../lib/appVersion';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { GradePicker } from '../components/GradeCountdownCard';
import { savePendingGrade, type GradeLevel } from '../lib/gradePlanClient';

interface AuthViewProps {
  initialPendingState?: PersistentAuthResult | null;
  onAuthenticated: (user: AuthUser) => void;
}

type AuthTab = 'login' | 'register' | 'recovery';

/** Password input with show/hide toggle (eye button, Thai aria-labels). */
const PasswordField: React.FC<{
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  inputClassName: string;
}> = ({ value, onChange, autoComplete, inputClassName }) => {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        required
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="••••••••"
        className={`${inputClassName} pr-11`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
        aria-pressed={visible}
        title={visible ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
        className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
      >
        {visible ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
      </button>
    </div>
  );
};

export const AuthView: React.FC<AuthViewProps> = ({
  initialPendingState,
  onAuthenticated,
}) => {
  const [tab, setTab] = useState<AuthTab>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(initialPendingState?.message ?? null);

  // Pending gate states (Email Verification OR One-Time Owner SUPER_ADMIN Bootstrap)
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState<string | null>(
    initialPendingState?.requiresEmailVerification ? initialPendingState.firebaseEmail ?? '' : null
  );
  const [pendingOwnerBootstrapEmail, setPendingOwnerBootstrapEmail] = useState<string | null>(
    initialPendingState?.needsOwnerBootstrap ? initialPendingState.firebaseEmail ?? DEPLOYMENT_OWNER_EMAIL : null
  );

  // Login form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);

  // Register form (strictly STUDENT or PARENT — ADMIN/SUPER_ADMIN cannot self-register)
  const [regRole, setRegRole] = useState<'STUDENT' | 'PARENT'>('STUDENT');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [parentalConsent, setParentalConsent] = useState(false);
  const [regGrade, setRegGrade] = useState<GradeLevel | null>(null);

  // Recovery form
  const [resetEmail, setResetEmail] = useState('');

  const handleAuthResult = (res: PersistentAuthResult) => {
    if (res.user) {
      setPendingVerifyEmail(null);
      setPendingOwnerBootstrapEmail(null);
      onAuthenticated(res.user);
      return;
    }
    if (res.needsOwnerBootstrap) {
      setPendingOwnerBootstrapEmail(res.firebaseEmail ?? DEPLOYMENT_OWNER_EMAIL);
      setPendingVerifyEmail(null);
      if (res.message) setNotice(res.message);
      return;
    }
    if (res.requiresEmailVerification) {
      setPendingVerifyEmail(res.firebaseEmail ?? regEmail ?? loginEmail);
      setPendingOwnerBootstrapEmail(null);
      if (res.message) setNotice(res.message);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await loginWithEmailPassword({
        identifier: loginEmail,
        password: loginPassword,
        rememberMe,
      });
      handleAuthResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleUserLogin = async (autoClaimOwner = false) => {
    if (tab === 'register' && regRole === 'STUDENT' && !regGrade && !autoClaimOwner) {
      setError('กรุณาเลือกระดับชั้น ป.4 ป.5 หรือ ป.6 ก่อนสมัคร');
      return;
    }
    if (tab === 'register' && regRole === 'STUDENT' && regGrade) savePendingGrade(regGrade);
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await signInWithGooglePersistent({
        role: tab === 'register' ? regRole : 'STUDENT',
        rememberMe,
        parentalConsentAccepted: tab === 'register' ? (regRole === 'PARENT' ? true : parentalConsent) : true,
        gradeLevel: tab === 'register' && regRole === 'STUDENT' ? regGrade ?? undefined : undefined,
        autoClaimOwnerBootstrap: autoClaimOwner,
      });
      handleAuthResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบด้วย Google ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regRole === 'STUDENT' && !regGrade) {
      setError('กรุณาเลือกระดับชั้น ป.4 ป.5 หรือ ป.6 ก่อนสมัคร');
      return;
    }
    if (regRole === 'STUDENT' && regGrade) savePendingGrade(regGrade);
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await registerWithEmailPassword({
        username: regUsername,
        email: regEmail,
        displayName: regDisplayName || regUsername,
        password: regPassword,
        role: regRole,
        parentalConsentAccepted: regRole === 'PARENT' ? true : parentalConsent,
        gradeLevel: regRole === 'STUDENT' ? regGrade ?? undefined : undefined,
      });
      handleAuthResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สมัครสมาชิกไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmOwnerBootstrap = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const superUser = await claimOwnerSuperAdminBootstrap();
      setPendingOwnerBootstrapEmail(null);
      onAuthenticated(superUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ตั้งค่า SUPER_ADMIN ไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await reloadEmailVerificationStatus();
      if (res.user) {
        handleAuthResult(res);
      } else if (res.needsOwnerBootstrap) {
        handleAuthResult(res);
      } else {
        setError(
          'บัญชีนี้ยังไม่ได้รับการยืนยันอีเมล และยังไม่ได้รับอนุมัติจากผู้ดูแลระบบ กรุณาคลิกลิงก์ในอีเมล หรือแจ้งผู้ดูแลระบบ (ADMIN) กดอนุมัติในหน้า Admin Center แล้วกดปุ่มนี้อีกครั้ง'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ตรวจสอบสถานะอีเมลไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerification = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await resendVerificationEmail();
      setNotice('ส่งลิงก์ยืนยันอีเมลใหม่เรียบร้อยแล้ว กรุณาตรวจสอบกล่องจดหมาย (และโฟลเดอร์ Spam)');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งอีเมลยืนยันไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    setBusy(true);
    try {
      await logoutSession();
      setPendingVerifyEmail(null);
      setPendingOwnerBootstrapEmail(null);
      setError(null);
      setNotice(null);
    } finally {
      setBusy(false);
    }
  };

  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const msg = await sendFirebasePasswordReset(resetEmail);
      setNotice(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งคำขอรีเซ็ตรหัสผ่านไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  // GATE 1: Verified Deployment Owner One-Time SUPER_ADMIN Provisioning
  if (pendingOwnerBootstrapEmail) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
        <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 text-[#0F4C81]">
            <Crown className="h-6 w-6 shrink-0" />
            <h1 className="text-lg font-bold text-slate-900">
              ตั้งค่า SUPER_ADMIN คนแรกของระบบ (One-Time Provisioning)
            </h1>
          </div>

          <p className="text-xs leading-relaxed text-slate-600">
            ยืนยันตัวตนเจ้าของระบบสำเร็จแล้วด้วยบัญชี Google ที่ผ่านการยืนยันอีเมล:{' '}
            <span className="font-mono font-semibold text-slate-900">
              {pendingOwnerBootstrapEmail}
            </span>
          </p>

          <div className="rounded-lg border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900 space-y-1">
            <div className="font-semibold">การป้องกันความปลอดภัยบน Cloud Firestore:</div>
            <p>
              • บันทึกสิทธิ์ <span className="font-mono font-semibold">SUPER_ADMIN</span> ลงคอลเลกชัน{' '}
              <span className="font-mono">/admins</span> และล็อก <span className="font-mono">/system_config/bootstrap</span> ถาวรในธุรกรรมเดียว (Atomic Batch)
            </p>
            <p>• ปิดเส้นทางการตั้งค่าผู้ดูแลระบบคนแรกโดยสมบูรณ์หลังเสร็จสิ้น ไม่มีรหัสผ่านฝังในโค้ด</p>
            <p>• ข้อมูลบัญชีและผลการเรียนคงอยู่ถาวรแม้ Cloud Run รีสตาร์ทหรือ Deploy ใหม่</p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirmOwnerBootstrap()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
          >
            <Crown className="h-4 w-4" />
            {busy ? 'กำลังสร้างสิทธิ์ SUPER_ADMIN และล็อกระบบ...' : 'ยืนยันเปิดใช้งาน SUPER_ADMIN ถาวร'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSwitchAccount()}
            className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            เปลี่ยนบัญชีอื่น
          </button>
        </div>
      </div>
    );
  }

  // GATE 2: Email Verification OR Admin Approval Required (Email/Password signups)
  if (pendingVerifyEmail !== null) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2.5 text-[#0F4C81]">
            <MailCheck className="h-6 w-6 shrink-0" />
            <h1 className="text-lg font-bold text-slate-900">
              รอการยืนยันอีเมล หรือรอแอดมินอนุมัติ
            </h1>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            บัญชี{' '}
            <span className="font-mono font-semibold text-slate-900">
              {pendingVerifyEmail || 'ของคุณ'}
            </span>{' '}
            ถูกสร้างไว้ในสถานะ <span className="font-semibold text-amber-700">รออนุมัติ</span> แล้ว สามารถเปิดใช้งานได้ 2 วิธี:
          </p>

          <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs text-slate-700 space-y-1.5">
            <div>
              <span className="font-semibold text-[#0F4C81]">วิธีที่ 1 (ยืนยันเอง):</span>{' '}
              เปิดกล่องจดหมายอีเมลของคุณ (หรือโฟลเดอร์ Spam) แล้วคลิกลิงก์ยืนยัน
            </div>
            <div>
              <span className="font-semibold text-[#0F4C81]">วิธีที่ 2 (ให้แอดมินอนุมัติ):</span>{' '}
              หากใช้อีเมลที่ไม่ได้เปิดรับจดหมาย แจ้งผู้ดูแลระบบ (ADMIN / SUPER_ADMIN) กดปุ่ม{' '}
              <span className="font-semibold text-emerald-700">อนุมัติเข้าใช้งาน</span> ในหน้า Admin Center ได้เลย
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCheckEmailVerified()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
            ตรวจสอบสถานะอนุมัติ / ยืนยันอีเมล → เข้าสู่ระบบ
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResendVerification()}
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              ส่งลิงก์อีเมลอีกครั้ง
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSwitchAccount()}
              className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              เปลี่ยนบัญชี
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="text-center">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F4C81] text-white">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">
            {APP_BRAND_NAME}
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            ระบบยืนยันตัวตนและฐานข้อมูล Cloud Firestore ถาวร แยกข้อมูลนักเรียนรายบุคคล และจัดการสิทธิ์ผู้ปกครอง/ผู้ดูแลระบบ
          </p>
        </div>

        {/* Auth Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          {/* Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
                setNotice(null);
              }}
              className={`min-h-[36px] rounded-md px-2 py-1.5 ${
                tab === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              เข้าสู่ระบบ
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
                setNotice(null);
              }}
              className={`min-h-[36px] rounded-md px-2 py-1.5 ${
                tab === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              สมัครสมาชิก
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('recovery');
                setError(null);
                setNotice(null);
              }}
              className={`min-h-[36px] rounded-md px-2 py-1.5 ${
                tab === 'recovery' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              รีเซ็ตรหัสผ่าน
            </button>
          </div>

          {error && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* TAB 1: LOGIN */}
          {tab === 'login' && (
            <div className="mt-5 space-y-4">
              {/* Primary Recommended: Google Sign-In (Basic Identity Only — Zero Drive/Sheets Scopes) */}
              <div className="flex flex-col items-center gap-1.5 rounded-lg border border-slate-100 bg-slate-50/70 p-3.5">
                <GoogleSignInButton
                  onClick={() => void handleGoogleUserLogin(false)}
                  disabled={busy}
                  label="Sign in with Google"
                />
                <span className="text-center text-[11px] text-slate-500">
                  สำหรับนักเรียน ผู้ปกครอง และเจ้าของระบบ · ใช้ยืนยันตัวตนพื้นฐานเท่านั้น ไม่ขอสิทธิ์ Drive หรือ Sheets
                </span>
              </div>

              <div className="relative py-1 text-center text-xs text-slate-400">
                <span className="bg-white px-2">หรือเข้าสู่ระบบด้วยอีเมลและรหัสผ่าน</span>
              </div>

              <form onSubmit={handlePasswordLogin} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">อีเมล</label>
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="student@example.com"
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">รหัสผ่าน</label>
                  <PasswordField
                    value={loginPassword}
                    onChange={setLoginPassword}
                    autoComplete="current-password"
                    inputClassName="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#0F4C81]"
                  />
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  จดจำการเข้าสู่ระบบบนอุปกรณ์นี้ (Firebase Persistent Session)
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  <LogIn className="h-4 w-4" />
                  {busy ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบด้วยอีเมล'}
                </button>
              </form>

              {/* Verified Deployment Owner First-Time SUPER_ADMIN Setup Shortcut */}
              <div className="border-t border-slate-100 pt-3 text-center">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGoogleUserLogin(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0F4C81]"
                >
                  <Crown className="h-3.5 w-3.5" />
                  เจ้าของระบบตั้งค่า SUPER_ADMIN ครั้งแรก (Verified Google Owner)
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: REGISTER */}
          {tab === 'register' && (
            <form onSubmit={handleRegister} className="mt-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">ประเภทบัญชี</label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  {(
                    [
                      { key: 'STUDENT', label: 'นักเรียน (STUDENT)' },
                      { key: 'PARENT', label: 'ผู้ปกครอง (PARENT)' },
                    ] as const
                  ).map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setRegRole(r.key)}
                      className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        regRole === r.key
                          ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  บทบาท ADMIN / SUPER_ADMIN ไม่สามารถสมัครเองได้ (ป้องกันด้วย Firestore Security Rules)
                </p>
              </div>

              {regRole === 'STUDENT' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    ระดับชั้นของเด็ก <span className="text-rose-600">*</span> (บังคับเลือก)
                  </label>
                  <div className="mt-1.5">
                    <GradePicker value={regGrade} onChange={setRegGrade} disabled={busy} />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    ใช้คำนวณวันนับถอยหลังสอบเข้า ม.1 แผนฝึกประจำวัน และระดับข้อ Daily Pretest
                  </p>
                </div>
              )}

              {regRole === 'STUDENT' && (
                <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={parentalConsent}
                    onChange={(e) => setParentalConsent(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    ยืนยันความยินยอมจากผู้ปกครอง (Parental Consent) และนโยบายเก็บข้อมูลเท่าที่จำเป็นเพื่อการเรียนรู้เท่านั้น
                  </span>
                </label>
              )}

              <div className="flex flex-col items-center gap-1.5 rounded-lg border border-slate-100 bg-slate-50/70 p-3">
                <GoogleSignInButton
                  onClick={() => void handleGoogleUserLogin(false)}
                  disabled={busy || (regRole === 'STUDENT' && (!parentalConsent || !regGrade))}
                  label={`สมัครด้วย Google (${regRole})`}
                />
              </div>

              <div className="relative py-0.5 text-center text-xs text-slate-400">
                <span className="bg-white px-2">หรือสมัครด้วยอีเมลและรหัสผ่าน</span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ชื่อผู้ใช้</label>
                  <input
                    required
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="student_m1"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">ชื่อที่แสดง</label>
                  <input
                    required
                    value={regDisplayName}
                    onChange={(e) => setRegDisplayName(e.target.value)}
                    placeholder="น้องภูมิ ป.6"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">อีเมล</label>
                <input
                  required
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  รหัสผ่าน (อย่างน้อย 6 ตัวอักษร ตั้งแบบจำง่ายได้)
                </label>
                <PasswordField
                  value={regPassword}
                  onChange={setRegPassword}
                  autoComplete="new-password"
                  inputClassName="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={busy || (regRole === 'STUDENT' && !regGrade)}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
              >
                <UserPlus className="h-4 w-4" />
                {busy ? 'กำลังสร้างบัญชี...' : 'สมัครสมาชิกด้วยอีเมล'}
              </button>
            </form>
          )}

          {/* TAB 3: FIREBASE PASSWORD RECOVERY */}
          {tab === 'recovery' && (
            <form onSubmit={handleSendPasswordReset} className="mt-5 space-y-3.5">
              <p className="text-xs text-slate-600">
                กรอกอีเมลที่ลงทะเบียนไว้ ระบบ Firebase Authentication จะส่งลิงก์ตั้งรหัสผ่านใหม่ที่ปลอดภัยไปยังกล่องจดหมายของคุณทันที (รองรับบัญชีที่ย้ายมาจากระบบเดิมด้วย)
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700">อีเมลบัญชีของคุณ</label>
                <input
                  required
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="email@example.com"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" />
                {busy ? 'กำลังส่งลิงก์...' : 'ส่งลิงก์ตั้งรหัสผ่านใหม่ทางอีเมล'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
