import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import ThemeToggle from '../components/ThemeToggle';
import {
  Eye,
  EyeOff,
  Loader2,
  ArrowLeft,
  KeyRound,
  Mail,
  CheckCircle2,
  RotateCw,
  ShieldCheck,
} from 'lucide-react';

interface LoginPageProps {
  initialMode?: 'login' | 'forgot';
}

export default function LoginPage({ initialMode = 'login' }: LoginPageProps) {
  const { login } = useAuth();
  const navigate = useNavigate();

  // Mode: 'login' | 'forgot' | 'verify' | 'success'
  const [mode, setMode] = useState<'login' | 'forgot' | 'verify' | 'success'>(initialMode);

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forgot password flow state
  const [identifier, setIdentifier] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Metadata returned by server
  const [maskedEmail, setMaskedEmail] = useState('');
  const [targetUsername, setTargetUsername] = useState('');

  // UI state
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  // Standard Login handler
  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    setLoading(true);
    try {
      await login(username.trim(), password);
      navigate('/');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  // Step 1: Send OTP to user's registered email
  const handleRequestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    if (!identifier.trim()) {
      setError('Please enter your username or registered email');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/api/auth/forgot-password', {
        identifier: identifier.trim(),
      });

      setMaskedEmail(res.maskedEmail || '');
      setTargetUsername(res.username || identifier.trim());
      setInfoMessage(res.message || 'Verification code sent to your email.');
      setMode('verify');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to send verification code');
    } finally {
      setLoading(false);
    }
  };

  // Step 1b: Resend OTP
  const handleResendOtp = async () => {
    setError('');
    setInfoMessage('');
    setResending(true);
    try {
      const res = await api.post('/api/auth/forgot-password', {
        identifier: targetUsername || identifier.trim(),
      });
      setInfoMessage(res.message || 'A fresh verification code has been sent to your email.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to resend code');
    } finally {
      setResending(false);
    }
  };

  // Step 2: Verify OTP and submit New Password
  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');

    const cleanCode = resetCode.trim();
    if (!cleanCode || cleanCode.length !== 6) {
      setError('Please enter the complete 6-digit verification code.');
      return;
    }

    if (!newPassword || newPassword.length < 4) {
      setError('New password must be at least 4 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('New password and confirm password do not match.');
      return;
    }

    setLoading(true);
    try {
      await api.post('/api/auth/reset-password', {
        username: targetUsername || identifier.trim(),
        code: cleanCode,
        newPassword,
      });

      setMode('success');
      // Pre-fill username for quick login
      if (targetUsername) {
        setUsername(targetUsername);
      }
      setPassword('');
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setLoading(false);
    }
  };

  const switchToLogin = () => {
    setMode('login');
    setError('');
    setInfoMessage('');
  };

  const switchToForgot = () => {
    setMode('forgot');
    setError('');
    setInfoMessage('');
    if (username.trim()) {
      setIdentifier(username.trim());
    }
  };

  const inputCls =
  'w-full rounded-xl border border-yellow-200/80 bg-yellow-100/80 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-500 backdrop-blur-md transition-all focus:border-yellow-300 focus:bg-yellow-50/95 focus:outline-none focus:ring-2 focus:ring-yellow-300/50';
const labelCls = 'mb-1.5 block text-xs font-semibold text-white/90';
const primaryBtn =
  'flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/30 bg-blue-500/70 py-3 font-semibold text-white shadow-lg shadow-blue-500/30 backdrop-blur-md transition-all hover:bg-blue-500/90 active:scale-[0.99] disabled:opacity-50';
const backBtn =
  'inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-white/70 transition-colors hover:text-white sm:text-sm';
const eyeBtn =
  'absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 transition-colors hover:text-slate-800';

return (
  <div
    className="relative flex min-h-screen flex-col items-center justify-end bg-slate-950 bg-cover bg-center bg-no-repeat p-4 pb-6"
    style={{ backgroundImage: "url('/rsbplant_bg.png')" }}
  >
    <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
      <ThemeToggle showLabel />
    </div>

    {/* Glass card */}
    <div className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-white/15 bg-slate-900/40 p-6 shadow-[0_8px_32px_0_rgba(0,0,0,0.5)] ring-1 ring-inset ring-white/10 backdrop-blur-2xl backdrop-saturate-150 sm:p-7">
      {/* Glass sheen */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/10 via-transparent to-black/20" />
      <div className="pointer-events-none absolute -left-24 -top-24 h-48 w-48 rounded-full bg-white/10 blur-3xl" />

      <div className="relative">
        {/* Logo & title (compact, inside the card) */}
        <div className="mb-5 text-center">
          <div className="mx-auto mb-3 inline-block rounded-xl border border-white/30 bg-white/90 p-2 shadow-lg shadow-black/20">
            <img src="/logo.png" alt="RSB Logo" className="h-10 w-auto object-contain sm:h-12" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white drop-shadow-sm">RSB Dispatch</h1>
          <p className="mt-1 text-xs font-medium text-white/70">
            {mode === 'login' && 'Sign in to your account'}
            {mode === 'forgot' && 'Reset your account password'}
            {mode === 'verify' && 'Verify code & set new password'}
            {mode === 'success' && 'Password updated successfully'}
          </p>
        </div>

        {/* Notifications */}
        {error && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-400/30 bg-red-500/20 p-3 text-sm text-red-100">
            <span className="mt-0.5 text-base font-bold leading-none">⚠️</span>
            <span className="flex-1">{error}</span>
          </div>
        )}
        {infoMessage && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-white/20 bg-white/10 p-3 text-sm text-white/90">
            <span className="mt-0.5 text-base leading-none">ℹ️</span>
            <span className="flex-1">{infoMessage}</span>
          </div>
        )}

        {/* ───────── LOGIN ───────── */}
        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className={labelCls}>Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoFocus
                className={inputCls}
                placeholder="Enter username"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-xs font-semibold text-white/90">Password</label>
                <button
                  type="button"
                  onClick={switchToForgot}
                  className="text-xs font-semibold text-blue-300 transition-colors hover:text-white hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className={`${inputCls} pr-12`}
                  placeholder="Enter password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className={eyeBtn}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading} className={`${primaryBtn} mt-2`}>
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Sign In'
              )}
            </button>
          </form>
        )}

        {/* ───────── FORGOT ───────── */}
        {mode === 'forgot' && (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl border border-white/20 bg-white/10 p-3">
              <Mail className="h-5 w-5 shrink-0 text-yellow-200" />
              <p className="text-xs leading-relaxed text-white/80">
                Enter your RSB username or registered email. We will send a 6-digit OTP code to verify your identity.
              </p>
            </div>

            <div>
              <label className={labelCls}>Username or Registered Email</label>
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
                autoFocus
                className={inputCls}
                placeholder="e.g. 10004327 or user@rsbglobal.com"
              />
            </div>

            <button type="submit" disabled={loading} className={primaryBtn}>
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Sending Code...
                </>
              ) : (
                <>
                  <Mail className="h-4 w-4" />
                  Send Verification Code
                </>
              )}
            </button>

            <div className="pt-1 text-center">
              <button type="button" onClick={switchToLogin} className={backBtn}>
                <ArrowLeft className="h-4 w-4" />
                Back to Sign In
              </button>
            </div>
          </form>
        )}

        {/* ───────── VERIFY & RESET ───────── */}
        {mode === 'verify' && (
          <form onSubmit={handleResetSubmit} className="space-y-3.5">
            {maskedEmail && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/20 bg-white/10 p-3 text-xs text-white/80">
                <div className="flex items-center gap-2 overflow-hidden">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-yellow-200" />
                  <span className="truncate">
                    Code sent to: <strong className="font-mono text-yellow-200">{maskedEmail}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={resending}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-semibold text-blue-300 hover:text-white disabled:opacity-50"
                  title="Resend verification code"
                >
                  <RotateCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
                  Resend
                </button>
              </div>
            )}

            <div>
              <label className={labelCls}>6-Digit Verification Code</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value.replace(/[^0-9]/g, ''))}
                required
                autoFocus
                placeholder="000000"
                className={`${inputCls} text-center font-mono text-2xl tracking-[0.4em]`}
              />
              <p className="mt-1 text-center text-[11px] text-white/60">
                Valid for 15 minutes. Check your spam folder if not received.
              </p>
            </div>

            <div>
              <label className={labelCls}>New Password</label>
              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={4}
                  className={`${inputCls} pr-12`}
                  placeholder="Enter new password"
                />
                <button type="button" onClick={() => setShowNewPassword(!showNewPassword)} className={eyeBtn}>
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className={labelCls}>Confirm New Password</label>
              <div className="relative">
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={4}
                  className={`${inputCls} pr-12`}
                  placeholder="Re-enter new password"
                />
                <button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)} className={eyeBtn}>
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading} className={`${primaryBtn} mt-2`}>
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  Updating Password...
                </>
              ) : (
                <>
                  <KeyRound className="h-4 w-4" />
                  Reset Password
                </>
              )}
            </button>

            <div className="pt-1 text-center">
              <button type="button" onClick={switchToLogin} className={backBtn}>
                <ArrowLeft className="h-4 w-4" />
                Cancel & Back to Sign In
              </button>
            </div>
          </form>
        )}

        {/* ───────── SUCCESS ───────── */}
        {mode === 'success' && (
          <div className="space-y-5 py-2 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-white/30 bg-white/10 text-emerald-300 shadow-lg shadow-black/20">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Password Reset Complete!</h3>
              <p className="mt-2 text-xs leading-relaxed text-white/70 sm:text-sm">
                Your password has been successfully updated. You can now sign in with your new password.
              </p>
            </div>
            <button type="button" onClick={switchToLogin} className={primaryBtn}>
              Sign In Now
            </button>
          </div>
        )}

        <p className="mt-5 text-center text-[11px] font-medium text-white/60">
          RSB Group — Dispatch Management System
        </p>
      </div>
    </div>
  </div>
);
}