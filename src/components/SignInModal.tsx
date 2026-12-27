import PasswordInput from './PasswordInput';
import React, { useState } from 'react';
import { X, Smartphone, UserCheck, ShieldCheck, ArrowRight, Lock, AlertCircle } from 'lucide-react';
import { signInOrganizer } from '../lib/auth';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { OrganizerAccount } from '../types';

interface SignInModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToMyVotes: (phone?: string) => void;
  onNavigateToOrganizer: () => void;
  onOrganizerLogin?: (org: OrganizerAccount) => void;
}

export const SignInModal: React.FC<SignInModalProps> = ({
  isOpen,
  onClose,
  onNavigateToMyVotes,
  onNavigateToOrganizer,
  onOrganizerLogin,
}) => {
  const [tab, setTab] = useState<'voter' | 'organizer'>('voter');
  const [phone, setPhone] = useState('');
  const [orgEmail, setOrgEmail] = useState('');
  const [orgPassword, setOrgPassword] = useState('');
  const [orgLoading, setOrgLoading] = useState(false);
  const [orgError, setOrgError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleVoterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onClose();
    onNavigateToMyVotes(phone);
  };

  const handleOrgSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrgError(null);
    setOrgLoading(true);
    try {
      const res = await signInOrganizer(orgEmail, orgPassword);
      if (res.success && res.organizer) {
        if (onOrganizerLogin) onOrganizerLogin(res.organizer);
        onClose();
        onNavigateToOrganizer();
      } else {
        setOrgError(res.message);
      }
    } catch {
      setOrgError('We could not sign you in. Please try again.');
    } finally {
      setOrgLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setOrgError(null);
    if (!isSupabaseConfigured()) {
      setOrgError('Google sign-in is unavailable. Please use email and password.');
      return;
    }
    setOrgLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/organizer?google=callback` },
      });
      if (error) throw error;
    } catch {
      setOrgError('Could not open Google sign-in. Please try again.');
      setOrgLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div 
        className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full max-h-[90dvh] overflow-y-auto my-auto text-slate-900 animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center font-bold text-sm">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Sign In to SteezeVotes</h2>
              <p className="text-xs text-slate-500">Access your voting history or manage your contest</p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors flex items-center justify-center active:scale-98"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Toggle */}
        <div className="p-2 bg-slate-50 border-b border-slate-100 flex gap-1.5 text-xs font-semibold">
          <button
            onClick={() => setTab('voter')}
            className={`min-h-[44px] flex-1 py-2.5 rounded-xl transition-colors flex items-center justify-center gap-1.5 ${
              tab === 'voter' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            I am a Voter
          </button>
          <button
            onClick={() => setTab('organizer')}
            className={`min-h-[44px] flex-1 py-2.5 rounded-xl transition-colors flex items-center justify-center gap-1.5 ${
              tab === 'organizer' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <UserCheck className="w-4 h-4" />
            Event Organizer
          </button>
        </div>

        {/* Form Body */}
        <div className="p-5 sm:p-6">
          {tab === 'voter' ? (
            <form onSubmit={handleVoterSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Enter your Ghana Mobile Number
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                    +233
                  </span>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="24 123 4567"
                    className="w-full min-h-[44px] pl-14 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white transition-all font-mono"
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  No password required. We check your phone number to load your verified ballots and receipts.
                </p>
              </div>

              <button
                type="submit"
                className="w-full min-h-[44px] py-3 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs transition-colors shadow-2xs flex items-center justify-center gap-2 active:scale-98"
              >
                Look Up My Votes
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleOrgSubmit} className="space-y-4">
              {orgError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{orgError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Organizer Email
                </label>
                <input
                  type="email"
                  required
                  value={orgEmail}
                  onChange={(e) => setOrgEmail(e.target.value)}
                  placeholder="events@yourbrand.com"
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white transition-all font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <PasswordInput
                  required
                  value={orgPassword}
                  onChange={(e) => setOrgPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-rose-500 focus:bg-white transition-all font-mono"
                />
              </div>

              <button
                type="submit"
                disabled={orgLoading}
                className="w-full min-h-[44px] py-3 bg-slate-900 hover:bg-black text-white font-semibold rounded-xl text-xs transition-colors shadow-2xs flex items-center justify-center gap-2 active:scale-98 disabled:opacity-60"
              >
                {orgLoading ? 'Signing in...' : 'Log In to Organizer Studio'}
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="relative py-1 text-center text-[11px] text-slate-400">
                <span className="bg-white px-3">or</span>
              </div>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={orgLoading}
                className="w-full min-h-[44px] py-3 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 hover:shadow-md text-slate-800 font-semibold text-xs rounded-xl transition-all duration-200 flex items-center justify-center gap-2.5 disabled:opacity-50 shadow-sm"
              >
                {orgLoading ? <><span className="h-4 w-4 rounded-full border-2 border-slate-400 border-t-transparent animate-spin" /> Opening Google...</> : <>{<svg aria-hidden=\"true\" viewBox=\"0 0 48 48\" className=\"w-[18px] h-[18px] shrink-0\"><path fill=\"#EA4335\" d=\"M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.45 13.72 17.74 9.5 24 9.5Z\"/><path fill=\"#4285F4\" d=\"M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.73 7.18l7.63 5.91c4.45-4.11 7.14-10.17 7.14-17.56Z\"/><path fill=\"#FBBC05\" d=\"M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.13.76-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.55 2.56 10.78l7.97-6.19Z\"/><path fill=\"#34A853\" d=\"M24 48c6.48 0 11.93-2.13 15.9-5.89l-7.63-5.91c-2.12 1.42-4.84 2.27-8.27 2.27-6.26 0-11.55-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z\"/></svg>} Continue with Google</>}
              </button>
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => { onClose(); onNavigateToOrganizer(); }}
                  className="min-h-[44px] text-xs text-rose-600 hover:text-rose-700 font-semibold inline-flex items-center justify-center"
                >
                  Create an organizer account
                </button>
              </div>
            </form>
          )}
        </div>

      </div>
    </div>
  );
};
