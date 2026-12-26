import PasswordInput from '../PasswordInput';
import React, { useState } from 'react';
import { UserCheck, Lock, AlertCircle, ArrowRight, CheckCircle2, ShieldCheck, FileText, RefreshCw } from 'lucide-react';
import { OrganizerAccount, MomoNetwork } from '../../types';
import { checkPasswordSecurity, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES, passwordPolicyStatus, passwordSecurityMessage } from '../../lib/passwordSecurity';
import { signInOrganizer, signUpOrganizer, completeOrganizerProfile } from '../../lib/auth';
import { supabase } from '../../lib/supabase';
import { OrganizerTermsModal } from '../legal/OrganizerTermsModal';

interface OrganizerAuthProps {
  onLoginSuccess: (organizer: OrganizerAccount) => void;
  onBackToHome?: () => void;
  initialMode?: 'login' | 'signup';
}

export const OrganizerAuth: React.FC<OrganizerAuthProps> = ({
  onLoginSuccess,
  onBackToHome,
  initialMode = 'login',
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset' | 'complete'>(() => { const params = new URLSearchParams(window.location.search); return params.get('complete') === '1' ? 'complete' : params.get('reset') === '1' ? 'reset' : initialMode; });

  // Login State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Signup State
  const [signupOrgName, setSignupOrgName] = useState('');
  const [signupEmail, setSignupEmail] = useState(() => { try { return window.sessionStorage.getItem('steezevotes-organizer-signup-email') ?? ''; } catch { return ''; } });
  const [signupPassword, setSignupPassword] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupMomoNumber, setSignupMomoNumber] = useState('');
  const [signupMomoNetwork, setSignupMomoNetwork] = useState<MomoNetwork>('MTN');
  const [agreedToTerms, setAgreedToTerms] = useState(() => { try { return window.sessionStorage.getItem('steezevotes-organizer-signup-terms') === 'true'; } catch { return false; } });

  // Forgot Password State
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState('');

  // Status & Errors
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const result = await signInOrganizer(loginEmail, loginPassword);
      if (result.success && result.organizer && result.organizer.status === 'approved') {
        onLoginSuccess(result.organizer);
      } else if (result.success) {
        setSuccessMsg(result.message || 'Your organizer account is awaiting approval.');
      } else {
        setError(result.message);
      }
    } catch (err: any) {
      setError(err?.message || 'Organizer sign-in failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!agreedToTerms) {
      setError('You must agree to the Organizer Terms & Conditions to request an invitation.');
      return;
    }
    setLoading(true);
    try {
      const result = await signUpOrganizer({ email: signupEmail, agreedToTerms });
      if (result.success) {
        setSuccessMsg((result.message || 'If registration can proceed, an invitation email will be sent.') + ' Keep this email address saved. Check Spam/Junk too. If the message does not arrive, wait before retrying because the email service may temporarily limit repeated sends.');
      } else {
        setError(result.message);
      }
    } catch (err: any) {
      setError(err?.message || 'Organizer registration could not be started. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (!agreedToTerms) {
      setError('You must agree to the Organizer Terms & Conditions to complete registration.');
      return;
    }
    if (signupPassword !== resetPasswordConfirm) {
      setError('The passwords do not match. Please re-enter them.');
      return;
    }
    const policy = passwordPolicyStatus(signupPassword);
    if (policy !== 'safe') {
      setError(passwordSecurityMessage(policy));
      return;
    }
    setLoading(true);
    try {
      const result = await completeOrganizerProfile({
        password: signupPassword,
        organizationName: signupOrgName,
        contactPhone: signupPhone,
        momoNumber: signupMomoNumber,
        momoNetwork: signupMomoNetwork,
        agreedToTerms,
      });
      if (result.success) {
        setSuccessMsg(result.message);
        setSignupPassword('');
        setResetPasswordConfirm('');
        setMode('login');
        window.history.replaceState({}, document.title, '/organizer');
      } else {
        setError(result.message);
      }
    } catch (err: any) {
      setError(err?.message || 'Could not complete organizer registration. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(forgotEmail.trim().toLowerCase(), {
        redirectTo: `${window.location.origin}/organizer?reset=1`,
      });
      if (error) throw error;
      setSuccessMsg('If an account exists for that email, a password-reset link has been sent. Check your inbox.');
    } catch (err: any) {
      setError(err?.message || 'Could not request a password reset. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSetNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    const resetPolicy = passwordPolicyStatus(resetPassword);
    if (resetPolicy !== 'safe') {
      setError(passwordSecurityMessage(resetPolicy));
      return;
    }
    if (resetPassword !== resetPasswordConfirm) {
      setError('The passwords do not match. Please re-enter them.');
      return;
    }
    setLoading(true);
    try {
      const passwordCheck = await checkPasswordSecurity(resetPassword);
      if (passwordCheck.status !== 'safe') {
        setError(passwordSecurityMessage(passwordCheck.status));
        return;
      }

      const { error } = await supabase.auth.updateUser({ password: resetPassword });
      if (error) throw error;
      await supabase.auth.signOut();
      window.history.replaceState({}, document.title, '/organizer');
      setResetPassword('');
      setResetPasswordConfirm('');
      setMode('login');
      setSuccessMsg('Password updated successfully. Sign in with your new password. Organizer accounts are approved automatically after the required registration checks pass.');
    } catch (err: any) {
      setError(err?.message || 'Could not update your password. Request a new reset link and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-8 sm:py-12 bg-slate-50">
      <div className="max-w-lg w-full bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden p-6 sm:p-8 space-y-6">
        
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center mx-auto shadow-2xs">
            <UserCheck className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Organizer Studio Portal
          </h1>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Host contests, track votes, and manage MoMo payouts in Ghana.
          </p>
        </div>

        {/* Tab Toggle */}
        <div className="p-1.5 bg-slate-100 rounded-xl flex gap-1 text-xs font-semibold">
          <button
            onClick={() => { setMode('login'); setError(null); setSuccessMsg(null); }}
            className={`min-h-[44px] flex-1 py-2.5 rounded-lg transition-all flex items-center justify-center ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Organizer Log In
          </button>
          <button
            onClick={() => { setMode('signup'); setError(null); setSuccessMsg(null); }}
            className={`min-h-[44px] flex-1 py-2.5 rounded-lg transition-all flex items-center justify-center ${
              mode === 'signup' ? 'bg-rose-600 text-white shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Host a Contest (Sign Up)
          </button>
        </div>

        {/* Status Alerts */}
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* MODE 1: LOGIN */}
        {mode === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Organizer Account Email
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="events@yourbrand.com"
                className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white transition-all font-mono text-slate-900"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => { setMode('forgot'); setError(null); setSuccessMsg(null); }}
                  className="min-h-[36px] text-[11px] font-semibold text-rose-600 hover:underline inline-flex items-center"
                >
                  Forgot Password?
                </button>
              </div>
              <PasswordInput
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                minLength={8}
                placeholder="••••••••"
                className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white transition-all font-mono text-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] py-3 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl transition-colors shadow-2xs flex items-center justify-center gap-2 disabled:opacity-50 active:scale-98"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> Logging In...
                </>
              ) : (
                <>
                  Log In to Organizer Studio <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

          </form>
        )}

        {/* MODE 2: REQUEST EMAIL INVITATION */}
        {mode === 'signup' && (
          <form onSubmit={handleSignupSubmit} className="space-y-4">
            <p className="text-sm text-slate-600">First, verify that you own your email address. You will set your password and submit your organization and MoMo details after opening the invitation link.</p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Official Contact Email</label>
              <input type="email" required value={signupEmail} onChange={(e) => { const value = e.target.value; setSignupEmail(value); try { window.sessionStorage.setItem("steezevotes-organizer-signup-email", value); } catch { /* Continue if browser storage is unavailable. */ } }} placeholder="events@yourbrand.com" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white transition-all font-mono text-slate-900" />
            </div>
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" required checked={agreedToTerms} onChange={(e) => { const checked = e.target.checked; setAgreedToTerms(checked); try { window.sessionStorage.setItem("steezevotes-organizer-signup-terms", String(checked)); } catch { /* Continue if browser storage is unavailable. */ } }} className="mt-0.5 rounded text-rose-600 focus:ring-rose-500 w-4 h-4" />
                <span className="text-xs text-slate-700 leading-snug">I agree to the <strong className="font-bold text-slate-900">SteezeVotes Organizer Terms &amp; Conditions</strong>, including the 48-hour dispute window and fraud policies.</span>
              </label>
              <div className="pl-7">
                <button type="button" onClick={() => setShowTermsModal(true)} className="min-h-[32px] text-[11px] font-semibold text-rose-600 hover:underline inline-flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Read Full Terms &amp; Conditions</button>
              </div>
            </div>
            <button type="submit" disabled={loading} className="w-full min-h-[44px] py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl transition-colors shadow-2xs flex items-center justify-center gap-2 disabled:opacity-50">
              {loading ? 'Requesting Invitation...' : <>Send Verification Invitation <ArrowRight className="w-4 h-4" /></>}
            </button>
          </form>
        )}

        {/* MODE 3: COMPLETE PROFILE AFTER EMAIL VERIFICATION */}
        {mode === 'complete' && (
          <form onSubmit={handleCompleteProfileSubmit} className="space-y-4">
            <p className="text-sm text-slate-600">Your email invitation has opened. Set your password and complete your organizer profile. Complete your details to finish registration. Your account will be approved automatically after the required registration checks pass.</p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Business / Organization Name</label>
              <input type="text" required minLength={2} maxLength={100} value={signupOrgName} onChange={(e) => setSignupOrgName(e.target.value)} placeholder="e.g. Echo House Events Ghana" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Contact Phone Number</label>
              <input type="tel" required value={signupPhone} onChange={(e) => setSignupPhone(e.target.value)} placeholder="+233 24 123 4567" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Primary Payout MoMo Network</label>
              <select value={signupMomoNetwork} onChange={(e) => setSignupMomoNetwork(e.target.value as MomoNetwork)} className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900">
                <option value="MTN">MTN Mobile Money</option><option value="Telecel">Telecel Cash</option><option value="AT">AT Money</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">MoMo Number for Payouts</label>
              <input type="tel" required value={signupMomoNumber} onChange={(e) => setSignupMomoNumber(e.target.value)} placeholder="+233 24 123 4567" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Create Password</label>
              <PasswordInput showStrength required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_BYTES} autoComplete="new-password" value={signupPassword} onChange={(e) => setSignupPassword(e.target.value)} placeholder="Uppercase, lowercase, number and symbol" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm Password</label>
              <PasswordInput required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_BYTES} autoComplete="new-password" value={resetPasswordConfirm} onChange={(e) => setResetPasswordConfirm(e.target.value)} placeholder="Re-enter password" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" required checked={agreedToTerms} onChange={(e) => setAgreedToTerms(e.target.checked)} className="mt-0.5 rounded text-rose-600 w-4 h-4" />
                <span className="text-xs text-slate-700">I agree to the SteezeVotes Organizer Terms &amp; Conditions.</span>
              </label>
            </div>
            <button type="submit" disabled={loading} className="w-full min-h-[44px] py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl disabled:opacity-50">
              {loading ? 'Securing Account...' : 'Complete Organizer Registration'}
            </button>
          </form>
        )}

        {/* MODE 4: SET NEW PASSWORD AFTER EMAIL RECOVERY */}
        {mode === 'reset' && (
          <form onSubmit={handleSetNewPassword} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">New Password</label>
              <PasswordInput showStrength required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_BYTES} autoComplete="new-password" value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} placeholder={`${MIN_PASSWORD_LENGTH}+ characters, up to ${MAX_PASSWORD_BYTES} UTF-8 bytes`} className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm New Password</label>
              <PasswordInput required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_BYTES} autoComplete="new-password" value={resetPasswordConfirm} onChange={(e) => setResetPasswordConfirm(e.target.value)} placeholder="Re-enter new password" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <button type="submit" disabled={loading} className="w-full min-h-[44px] py-3 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl disabled:opacity-50">
              {loading ? 'Updating Password…' : 'Save New Password'}
            </button>
          </form>
        )}

        {/* MODE 3: FORGOT PASSWORD */}
        {mode === 'forgot' && (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Enter your Organizer Account Email
              </label>
              <input
                type="email"
                required
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                placeholder="events@yourbrand.com"
                className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white transition-all font-mono text-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] py-3 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl transition-colors shadow-2xs flex items-center justify-center gap-2 disabled:opacity-50 active:scale-98"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> Sending Link...
                </>
              ) : (
                <>
                  Send Reset Link <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => { setMode('login'); setError(null); setSuccessMsg(null); }}
                className="min-h-[44px] text-xs text-rose-600 hover:underline font-semibold inline-flex items-center justify-center"
              >
                ← Back to Log In
              </button>
            </div>
          </form>
        )}

        {onBackToHome && (
          <div className="text-center pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onBackToHome}
              className="min-h-[44px] text-xs text-slate-500 hover:text-slate-800 font-medium inline-flex items-center justify-center"
            >
              Back to SteezeVotes Public Home
            </button>
          </div>
        )}

      </div>

      {/* Terms Modal */}
      <OrganizerTermsModal
        isOpen={showTermsModal}
        onClose={() => setShowTermsModal(false)}
        onAccept={() => {
          setAgreedToTerms(true);
          setShowTermsModal(false);
        }}
      />
    </div>
  );
};
