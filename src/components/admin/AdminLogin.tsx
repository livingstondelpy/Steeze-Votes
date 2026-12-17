import PasswordInput from '../PasswordInput';
import React, { useState } from 'react';
import { Lock, ShieldCheck, AlertCircle, ArrowRight, RefreshCw } from 'lucide-react';
import { isSupabaseConfigured } from '../../lib/supabase';
import { signInAdmin } from '../../lib/auth';

interface AdminLoginProps {
  onLoginSuccess: () => void;
  onBackToHome?: () => void;
}

export const AdminLogin: React.FC<AdminLoginProps> = ({ onLoginSuccess, onBackToHome }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (!isSupabaseConfigured()) {
        setError('Secure authentication is not configured. Please contact the platform administrator.');
        return;
      }
      const result = await signInAdmin(email, password);
      if (result.success) {
        onLoginSuccess();
      } else {
        setError(result.message);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-8 sm:py-12 bg-slate-50">
      <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">RSS Admin Supervisory Log In</h1>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">Authorized Rooted Steeze Studios administrators only.</p>
        </div>

        {error && (
          <div role="alert" className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Admin Email Address</label>
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@yourdomain.com" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white font-mono text-slate-900" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Admin Password</label>
            <PasswordInput required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" className="w-full min-h-[44px] px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white font-mono text-slate-900" />
          </div>
          <button type="submit" disabled={loading} className="w-full min-h-[44px] py-3 bg-slate-900 hover:bg-black text-white font-bold text-xs rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
            {loading ? <><RefreshCw className="w-4 h-4 animate-spin" /> Signing in…</> : <>Sign In to Admin Portal <ArrowRight className="w-4 h-4" /></>}
          </button>
        </form>

        <div className="text-xs text-slate-500 flex items-center justify-center gap-2">
          <Lock className="w-3.5 h-3.5" />
          Passwords are managed securely through Supabase.
        </div>

        {onBackToHome && (
          <div className="text-center pt-2 border-t border-slate-100">
            <button type="button" onClick={onBackToHome} className="min-h-[44px] text-xs text-slate-500 hover:text-slate-800 font-medium inline-flex items-center justify-center">← Back to SteezeVotes Public Home</button>
          </div>
        )}
      </div>
    </div>
  );
};
