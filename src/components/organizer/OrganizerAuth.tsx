import PasswordInput from '../PasswordInput';
import React, { useEffect, useState } from 'react';
import { UserCheck, Lock, AlertCircle, ArrowRight, CheckCircle2, ShieldCheck, FileText, RefreshCw } from 'lucide-react';
import { OrganizerAccount, MomoNetwork } from '../../types';
import { checkPasswordSecurity, MIN_PASSWORD_LENGTH, MAX_PASSWORD_BYTES, passwordPolicyStatus, passwordSecurityMessage } from '../../lib/passwordSecurity';
import { signInOrganizer, signUpOrganizer, completeOrganizerProfile } from '../../lib/auth';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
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
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset' | 'complete' | 'google-complete'>(() => { const params = new URLSearchParams(window.location.search); return params.get('google') === 'callback' ? 'google-complete' : params.get('complete') === '1' ? 'complete' : params.get('reset') === '1' ? 'reset' : initialMode; });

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

  const googleCallbackUrl = window.location.origin + '/organizer?google=callback';
  const googleSignupTokenKey = 'steezevotes_google_signup_token';
  const clearGoogleSignupAuthorization = () => {
    try {
      window.sessionStorage.removeItem(googleSignupTokenKey);
      window.sessionStorage.removeItem('steezevotes_google_signup_email');
    } catch {
      // Continue if browser storage is unavailable; the server still validates the signed token.
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setSuccessMsg(null);
    if (!isSupabaseConfigured()) {
      setError('Google sign-in is unavailable because Supabase is not configured.');
      return;
    }
    setLoading(true);
    try {
      const emailHint = loginEmail.trim().toLowerCase();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: googleCallbackUrl,
          ...(emailHint ? { queryParams: { login_hint: emailHint } } : {}),
        },
      });
      if (oauthError) throw oauthError;
    } catch (err: any) {
      setError(err?.message || 'Could not start Google sign-in. Please try again.');
      setLoading(false);
    }
  };

  const handleGoogleSignup = async () => {
    setError(null);
    setSuccessMsg(null);
    if (!agreedToTerms) {
      setError('You must agree to the Organizer Terms & Conditions before signing up with Google.');
      return;
    }
    if (!isSupabaseConfigured()) {
      setError('Google sign-up is unavailable because Supabase is not configured.');
      return;
    }
    setLoading(true);
    try {
      // Google supplies the verified email after authentication, so do not ask users to type it first.
      // The callback runs the shared rate-limit preflight before any organizer profile is created.
      try {
        window.sessionStorage.setItem('steezevotes-google-signup-terms', 'true');
      } catch {
        throw new Error('This browser could not retain the signup state. Enable session storage and try again.');
      }
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: googleCallbackUrl },
      });
      if (oauthError) throw oauthError;
    } catch (err: any) {
      clearGoogleSignupAuthorization();
      setError(err?.message || 'Could not start Google sign-up. Please try again.');
      setLoading(false);
    }
  };

  // Handle the return from Supabase/Google without assuming that an OAuth identity owns
  // any organizer profile merely because its email matches.
  useEffect(() => {
    if (mode !== 'google-complete') return;
    let active = true;
    const inspectGoogleSession = async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, error: authError } = await supabase.auth.getUser();
        const user = data.user;
        if (authError || !user || !user.email) {
          throw new Error('Google sign-in did not complete. Try again, or open the original invitation if this email has an unfinished invite.');
        }
        let expectedSignupEmail = '';
        let hasSignupAuthorization = false;
        try {
          expectedSignupEmail = (window.sessionStorage.getItem('steezevotes_google_signup_email') || '').trim().toLowerCase();
          hasSignupAuthorization = Boolean(window.sessionStorage.getItem(googleSignupTokenKey));
        } catch {
          // Backend validation remains authoritative if session storage is unavailable.
        }
        if (hasSignupAuthorization && expectedSignupEmail && expectedSignupEmail !== user.email.trim().toLowerCase()) {
          clearGoogleSignupAuthorization();
          window.history.replaceState({}, document.title, '/organizer');
          if (active) {
            setMode('signup');
            setError('The Google account you selected has a different email from the one used to start sign-up. Please restart Google sign-up using the matching account. No organizer profile was changed.');
          }
          return;
        }
        const { data: roleRows, error: roleError } = await supabase
          .from('user_roles').select('role').eq('user_id', user.id);
        if (roleError) throw new Error('Could not verify account permissions. Please try again.');
        const roles = (roleRows ?? []).map((row: { role: string }) => row.role);
        if (roles.includes('admin')) {
          window.history.replaceState({}, document.title, '/organizer');
          setMode('login');
          setError('This Google account has administrator permissions. Use the administrator portal; no organizer profile changes were made.');
          return;
        }

        const { data: profile, error: profileError } = await supabase
          .from('organizers').select('*').eq('id', user.id).maybeSingle();
        if (profileError) throw new Error('Could not load your organizer profile. Please try again.');

        if (profile?.status === 'approved') {
          const organizer: OrganizerAccount = {
            id: profile.id,
            email: profile.email,
            organizationName: profile.organization_name,
            contactPhone: profile.contact_phone,
            momoNumber: profile.momo_number,
            momoNetwork: profile.momo_network as MomoNetwork,
            status: profile.status,
            profilePictureUrl: profile.profile_picture_url || undefined,
            bio: profile.bio || undefined,
            createdAt: profile.created_at,
          };
          if (!active) return;
          clearGoogleSignupAuthorization();
          window.history.replaceState({}, document.title, '/organizer');
          onLoginSuccess(organizer);
          return;
        }

        if (profile?.status === 'suspended') {
          clearGoogleSignupAuthorization();
          await supabase.auth.signOut();
          if (active) {
            window.history.replaceState({}, document.title, '/organizer');
            setMode('login');
            setError('Your organizer account is suspended. Please contact Rooted Steeze Studios support.');
          }
          return;
        }

        if (profile && (
          profile.status !== 'pending' ||
          profile.organization_name !== 'Pending email verification' ||
          (profile.contact_phone ?? '').trim() !== '' ||
          (profile.momo_number ?? '').trim() !== ''
        )) {
          clearGoogleSignupAuthorization();
          if (active) setError('This account already has an organizer profile that cannot be completed through Google sign-up. Use the original invitation or contact support.');
          return;
        }

        // New Google registration is allowed only when the user deliberately started
        // the signup flow and accepted organizer terms. The backend applies the shared
        // IP/email rate limit before any organizer profile is created.
        if (!profile && !hasSignupAuthorization) {
          let acceptedSignupTerms = false;
          try { acceptedSignupTerms = window.sessionStorage.getItem('steezevotes-google-signup-terms') === 'true'; } catch {}
          if (!acceptedSignupTerms) {
            await supabase.auth.signOut();
            if (active) {
              window.history.replaceState({}, document.title, '/organizer');
              setMode('signup');
              setError('To create an organizer account, choose Sign up with Google and accept the Organizer Terms first.');
            }
            return;
          }
          const { data: authorization, error: authorizationError } = await supabase.functions.invoke(
            'authorize-google-organizer-signup',
            { body: { email: user.email.trim().toLowerCase(), agreedToTerms: true } },
          );
          if (authorizationError || !authorization?.success || typeof authorization.authorizationToken !== 'string') {
            let detail: any = null;
            try {
              const context = (authorizationError as any)?.context;
              if (context && typeof context.clone === 'function') detail = await context.clone().json();
              else if (context && typeof context.json === 'function') detail = await context.json();
            } catch {}
            throw new Error(detail?.error || authorization?.error || authorizationError?.message || 'Google signup security checks failed.');
          }
          try {
            window.sessionStorage.setItem(googleSignupTokenKey, authorization.authorizationToken);
            window.sessionStorage.setItem('steezevotes_google_signup_email', user.email.trim().toLowerCase());
          } catch {
            throw new Error('This browser could not securely retain signup authorization. Please enable session storage and try again.');
          }
          hasSignupAuthorization = true;
        }

        if (!active) return;
        setSignupEmail(user.email);
        try { window.sessionStorage.setItem('steezevotes-organizer-signup-email', user.email); } catch {}
      } catch (err: any) {
        if (active) {
          setError(err?.message || 'Could not verify the Google session. Please try again.');
          setMode('login');
          clearGoogleSignupAuthorization();
          window.history.replaceState({}, document.title, '/organizer');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void inspectGoogleSession();
    return () => { active = false; };
  }, [mode]);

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

    if (mode !== 'google-complete') {
      if (signupPassword !== resetPasswordConfirm) {
        setError('The passwords do not match. Please re-enter them.');
        return;
      }
      const policy = passwordPolicyStatus(signupPassword);
      if (policy !== 'safe') {
        setError(passwordSecurityMessage(policy));
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'google-complete') {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        const user = authData.user;
        if (authError || !user?.email) {
          throw new Error('Your Google session has expired. Sign in with Google again.');
        }

        let authorizationToken = '';
        try { authorizationToken = window.sessionStorage.getItem(googleSignupTokenKey) || ''; } catch {}
        if (!authorizationToken) {
          // A user who reached the completion screen from the login button gets the same
          // rate-limited preflight before any organizer profile can be created or updated.
          const { data: authorization, error: authorizationError } = await supabase.functions.invoke(
            'authorize-google-organizer-signup',
            { body: { email: user.email.trim().toLowerCase(), agreedToTerms: true } },
          );
          if (authorizationError) {
            let detail: any = null;
            try {
              const context = (authorizationError as any).context;
              if (context && typeof context.clone === 'function') detail = await context.clone().json();
              else if (context && typeof context.json === 'function') detail = await context.json();
            } catch { /* Use the SDK message. */ }
            throw new Error(detail?.error || authorizationError.message || 'Google signup security checks failed.');
          }
          if (!authorization?.success || typeof authorization.authorizationToken !== 'string') {
            throw new Error(authorization?.error || 'Google signup security checks failed.');
          }
          authorizationToken = authorization.authorizationToken;
          try {
            window.sessionStorage.setItem(googleSignupTokenKey, authorizationToken);
            window.sessionStorage.setItem('steezevotes_google_signup_email', user.email.trim().toLowerCase());
          } catch {
            throw new Error('This browser could not securely retain the signup authorization. Please try again.');
          }
        }

        const { data: googleResult, error: googleError } = await supabase.functions.invoke(
          'complete-google-organizer-profile',
          {
            body: {
              authorizationToken,
              organizationName: signupOrgName.trim(),
              contactPhone: signupPhone.trim(),
              momoNumber: signupMomoNumber.trim(),
              momoNetwork: signupMomoNetwork,
              agreedToTerms,
            },
          },
        );
        if (googleError) {
          let detail: any = null;
          try {
            const context = (googleError as any).context;
            if (context && typeof context.clone === 'function') detail = await context.clone().json();
            else if (context && typeof context.json === 'function') detail = await context.json();
          } catch { /* Use the SDK message. */ }
          throw new Error(detail?.error || googleError.message || 'Could not complete Google organizer registration.');
        }
        if (!googleResult?.success) {
          throw new Error(googleResult?.error || 'Could not complete Google organizer registration.');
        }

        clearGoogleSignupAuthorization();
        await supabase.auth.signOut();
        setSignupPassword('');
        setResetPasswordConfirm('');
        setMode('login');
        window.history.replaceState({}, document.title, '/organizer');
        setSuccessMsg(googleResult.message || 'Your organizer profile is approved. Sign in with Google to open Organizer Studio.');
        return;
      }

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
            Organizer Studio
          </h1>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Manage your contests and payouts.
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
            Log In
          </button>
          <button
            onClick={() => { setMode('signup'); setError(null); setSuccessMsg(null); }}
            className={`min-h-[44px] flex-1 py-2.5 rounded-lg transition-all flex items-center justify-center ${
              mode === 'signup' ? 'bg-rose-600 text-white shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Sign Up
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
                Email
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
                  Log In <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <div className="relative py-1 text-center text-[11px] text-slate-400">
              <span className="bg-white px-3">or</span>
            </div>
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="w-full min-h-[44px] py-3 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 hover:shadow-md text-slate-800 font-semibold text-xs rounded-xl transition-all duration-200 flex items-center justify-center gap-2.5 disabled:opacity-50 shadow-sm"
            >
              {loading ? <><span className="h-4 w-4 rounded-full border-2 border-slate-400 border-t-transparent animate-spin" /> Opening Google...</> : <>{<svg aria-hidden=\"true\" viewBox=\"0 0 48 48\" className=\"w-[18px] h-[18px] shrink-0\"><path fill=\"#EA4335\" d=\"M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.45 13.72 17.74 9.5 24 9.5Z\"/><path fill=\"#4285F4\" d=\"M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.73 7.18l7.63 5.91c4.45-4.11 7.14-10.17 7.14-17.56Z\"/><path fill=\"#FBBC05\" d=\"M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.55 2.56 10.78l7.97-6.19Z\"/><path fill=\"#34A853\" d=\"M24 48c6.48 0 11.93-2.13 15.9-5.89l-7.63-5.91c-2.12 1.42-4.84 2.27-8.27 2.27-6.26 0-11.55-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z\"/></svg>} Continue with Google</>}
            </button>

          </form>
        )}

        {/* MODE 2: REQUEST EMAIL INVITATION */}
        {mode === 'signup' && (
          <form onSubmit={handleSignupSubmit} className="space-y-4">
            <p className="text-sm text-slate-600">Create an account with Google or verify your email.</p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Contact email</label>
              <input type="email" required value={signupEmail} onChange={(e) => { const value = e.target.value; setSignupEmail(value); try { window.sessionStorage.setItem("steezevotes-organizer-signup-email", value); } catch { /* Continue if browser storage is unavailable. */ } }} placeholder="events@yourbrand.com" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white transition-all font-mono text-slate-900" />
            </div>
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" required checked={agreedToTerms} onChange={(e) => { const checked = e.target.checked; setAgreedToTerms(checked); try { window.sessionStorage.setItem("steezevotes-organizer-signup-terms", String(checked)); } catch { /* Continue if browser storage is unavailable. */ } }} className="mt-0.5 rounded text-rose-600 focus:ring-rose-500 w-4 h-4" />
                <span className="text-xs text-slate-700 leading-snug">I agree to the <strong className="font-bold text-slate-900">Organizer Terms &amp; Conditions</strong>.</span>
              </label>
              <div className="pl-7">
                <button type="button" onClick={() => setShowTermsModal(true)} className="min-h-[32px] text-[11px] font-semibold text-rose-600 hover:underline inline-flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Read Full Terms &amp; Conditions</button>
              </div>
            </div>
            <button
              type="button"
              onClick={handleGoogleSignup}
              disabled={loading || !agreedToTerms}
              className="w-full min-h-[44px] py-3 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 hover:shadow-md text-slate-800 font-semibold text-xs rounded-xl transition-all duration-200 flex items-center justify-center gap-2.5 disabled:opacity-50 shadow-sm"
            >
              {loading ? <><span className="h-4 w-4 rounded-full border-2 border-slate-400 border-t-transparent animate-spin" /> Preparing secure signup...</> : <>{<svg aria-hidden=\"true\" viewBox=\"0 0 48 48\" className=\"w-[18px] h-[18px] shrink-0\"><path fill=\"#EA4335\" d=\"M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.45 13.72 17.74 9.5 24 9.5Z\"/><path fill=\"#4285F4\" d=\"M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.73 7.18l7.63 5.91c4.45-4.11 7.14-10.17 7.14-17.56Z\"/><path fill=\"#FBBC05\" d=\"M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.55 2.56 10.78l7.97-6.19Z\"/><path fill=\"#34A853\" d=\"M24 48c6.48 0 11.93-2.13 15.9-5.89l-7.63-5.91c-2.12 1.42-4.84 2.27-8.27 2.27-6.26 0-11.55-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z\"/></svg>} Sign up with Google</>}
            </button>
            <div className="text-center text-[11px] text-slate-400">or</div>
            <button type="submit" disabled={loading} className="w-full min-h-[44px] py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl transition-colors shadow-2xs flex items-center justify-center gap-2 disabled:opacity-50">
              {loading ? 'Requesting Invitation...' : <>Send verification link <ArrowRight className="w-4 h-4" /></>}
            </button>
          </form>
        )}

        {/* MODE 3: COMPLETE PROFILE AFTER EMAIL VERIFICATION */}
        {(mode === 'complete' || mode === 'google-complete') && (
          <form onSubmit={handleCompleteProfileSubmit} className="space-y-4">
            <p className="text-sm text-slate-600">{mode === 'google-complete' ? 'Add your organization and payout details to finish setup.' : 'Complete your details to finish registration.'}</p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Organization name</label>
              <input type="text" required minLength={2} maxLength={100} value={signupOrgName} onChange={(e) => setSignupOrgName(e.target.value)} placeholder="e.g. Echo House Events Ghana" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Phone number</label>
              <input type="tel" required value={signupPhone} onChange={(e) => setSignupPhone(e.target.value)} placeholder="+233 24 123 4567" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">MoMo network</label>
              <select value={signupMomoNetwork} onChange={(e) => setSignupMomoNetwork(e.target.value as MomoNetwork)} className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900">
                <option value="MTN">MTN Mobile Money</option><option value="Telecel">Telecel Cash</option><option value="AT">AT Money</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">MoMo number</label>
              <input type="tel" required value={signupMomoNumber} onChange={(e) => setSignupMomoNumber(e.target.value)} placeholder="+233 24 123 4567" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
            </div>
            {mode === 'complete' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Create Password</label>
                  <PasswordInput showStrength required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_BYTES} autoComplete="new-password" value={signupPassword} onChange={(e) => setSignupPassword(e.target.value)} placeholder="Uppercase, lowercase, number and symbol" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Confirm Password</label>
                  <PasswordInput required minLength={MIN_PASSWORD_LENGTH} maxLength={MAX_PASSWORD_BYTES} autoComplete="new-password" value={resetPasswordConfirm} onChange={(e) => setResetPasswordConfirm(e.target.value)} placeholder="Re-enter password" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900" />
                </div>
              </>
            )}
            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input type="checkbox" required checked={agreedToTerms} onChange={(e) => setAgreedToTerms(e.target.checked)} className="mt-0.5 rounded text-rose-600 w-4 h-4" />
                <span className="text-xs text-slate-700">I agree to the SteezeVotes Organizer Terms &amp; Conditions.</span>
              </label>
            </div>
            <button type="submit" disabled={loading} className="w-full min-h-[44px] py-3 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl disabled:opacity-50">
              {loading ? (mode === 'google-complete' ? 'Verifying Google signup...' : 'Securing Account...') : (mode === 'google-complete' ? 'Finish registration' : 'Finish registration')}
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
                Email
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
