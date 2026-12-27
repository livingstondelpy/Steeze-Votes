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
                {orgLoading ? <><span className="h-4 w-4 rounded-full border-2 border-slate-400 border-t-transparent animate-spin" /> Signing in...</> : <>Sign In <ArrowRight className="w-4 h-4" /></>}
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
                {orgLoading ? <><span className="h-4 w-4 rounded-full border-2 border-slate-400 border-t-transparent animate-spin" /> Opening Google...</> : <><svg aria-hidden="true" viewBox="0 0 48 48" className="h-[18px] w-[18px]" focusable="false"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15Z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.4H5.8v5.3A20 20 0 0 0 24 44Z"/><path fill="#FBBC05" d="M12.6 27.6a12 12 0 0 1 0-7.2v-5.3H5.8a20 20 0 0 0 0 17.8l6.8-5.3Z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.3C14.2 15.6 18.7 12 24 12Z"/></svg> Continue with Google</>}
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
