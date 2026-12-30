import { createTitleCardImage } from '../../lib/titleCardImage';
import React, { useState } from 'react';
import { 
  X, 
  Smartphone, 
  ShieldCheck, 
  CheckCircle2, 
  AlertCircle, 
  Sparkles, 
  ArrowRight,
  RefreshCw,
  Lock,
  Tag
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { Nominee, Contest, MomoNetwork, VoteRecord, Transaction } from '../../types';
import { store, calculatePaystackFee } from '../../lib/store';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';

interface PaidVoteModalProps {
  nominee: Nominee;
  contest: Contest;
  onClose: () => void;
  onSuccess: (receipt: VoteRecord, tx: Transaction) => void;
  onOpenTrustModal: () => void;
  isDark?: boolean;
}

export const PaidVoteModal: React.FC<PaidVoteModalProps> = ({
  nominee,
  contest,
  onClose,
  onSuccess,
  onOpenTrustModal,
  isDark = true,
}) => {
  // Simple quantity-first voting: no bulky bundle grid.
  const [customVoteCount, setCustomVoteCount] = useState<number>(1);

  // Step 2: Voter Verification & MoMo provider
  const [momoNetwork, setMomoNetwork] = useState<MomoNetwork>('MTN');
  const [voterPhone, setVoterPhone] = useState('');
  const [voterEmail, setVoterEmail] = useState('');
  const [consentedMarketing, setConsentedMarketing] = useState(false);
  
  // Checkout flow state: 1: bundle, 2: momo details, 3: ussd prompt / approval
  const [step, setStep] = useState<'bundle' | 'checkout' | 'processing'>('bundle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Price is derived from the organizer's server-configured per-vote rate.
  const unitRate = Number(contest.pricePerVote || 1);
  const activeVotes = Math.min(100000, Math.max(1, Number(customVoteCount) || 1));
  const priceGhs = +(activeVotes * unitRate).toFixed(2);
  const serviceChargeGhs = calculatePaystackFee(priceGhs);
  const totalChargedGhs = +(priceGhs + serviceChargeGhs).toFixed(2);

  const handleGoToCheckout = () => {
    setError(null);
    if (!Number.isInteger(customVoteCount) || customVoteCount < 1 || customVoteCount > 100000) {
      setError('Choose a vote quantity between 1 and 100,000.');
      return;
    }
    setStep('checkout');
  };

  const handleInitiatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const clean = voterPhone.replace(/[^0-9]/g, '');
    if (clean.length < 9) {
      setError('Please enter a valid 9 or 10-digit Ghanaian mobile number (e.g., 0244123456).');
      return;
    }

    if (!isSupabaseConfigured() && (import.meta as any).env?.PROD === true) {
      setError('Secure Paystack checkout is unavailable because the platform connection is not configured. No payment was started.');
      return;
    }

    if (isSupabaseConfigured()) {
      if (!voterEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(voterEmail.trim())) {
        setError('Enter a valid email address for your Paystack payment receipt.');
        return;
      }
      setLoading(true);
      try {
        const { data, error: initError } = await supabase.functions.invoke('initialize-paystack-vote', {
          body: {
            contestId: contest.id,
            nomineeId: nominee.id,
            voteCount: activeVotes,
            customVotes: true,
            email: voterEmail.trim(),
            phone: clean,
            momoNetwork,
            returnOrigin: window.location.origin,
          },
        });
        if (initError || !data?.success || !data?.authorizationUrl) {
          // Supabase FunctionsHttpError keeps the Edge Function response in context.
          // Read its JSON body so validation failures are visible instead of the generic 400.
          let serverError: any = null;
          const responseContext = (initError as any)?.context;
          if (responseContext && typeof responseContext.clone === 'function') {
            try { serverError = await responseContext.clone().json(); } catch { /* response may not be JSON */ }
          }
          const details = Array.isArray(serverError?.details) ? serverError.details.join(', ') : '';
          const message = data?.error || data?.message || serverError?.error || serverError?.message;
          throw new Error([message || initError?.message || 'Could not start Paystack checkout.', details].filter(Boolean).join(': '));
        }
        window.location.assign(data.authorizationUrl);
        return;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Could not start secure checkout.';
        setError(message);
        setLoading(false);
        return;
      }
    }

    setStep('processing');
  };

  const handleSimulateMoMoApproval = () => {
    setLoading(true);
    setError(null);

    setTimeout(async () => {
      try {
        const result = await store.processPaidVote({
          contestId: contest.id,
          nomineeId: nominee.id,
          voteCount: activeVotes,
          amountGhs: priceGhs,
          voterPhone,
          momoNetwork,
          consentedMarketing,
        });

        setLoading(false);

        if (!result.success || !result.receipt || !result.transaction) {
          setError(result.message);
          setStep('checkout');
          return;
        }

        // Confetti burst
        confetti({
          particleCount: 120,
          spread: 90,
          origin: { y: 0.6 },
          colors: ['#e11d48', '#dc2626', '#10b981', '#f59e0b'],
        });

        onSuccess(result.receipt, result.transaction);
        onClose();
      } catch (err: unknown) {
        setLoading(false);
        const errObj = err as { message?: string };
        setError(errObj.message || 'Payment verification failed. Please try again.');
        setStep('checkout');
      }
    }, 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div 
        className="rounded-2xl bg-white text-slate-900 p-5 sm:p-7 max-w-lg w-full max-h-[90dvh] overflow-y-auto my-auto border border-slate-200 shadow-xl relative animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-600 flex items-center justify-center text-white shadow-2xs">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[11px] font-medium text-slate-500 block">
                Official Ballot Checkout
              </span>
              <h3 className="text-sm font-semibold text-slate-900 truncate max-w-[260px] sm:max-w-xs">
                Vote For {nominee.stageName || nominee.name}
              </h3>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contestant Context Pill */}
        <div className="mt-3.5 p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src={nominee.photoUrl || createTitleCardImage(nominee.stageName || nominee.name, 'CONTESTANT')}
              onError={(event) => { const image = event.currentTarget; if (image.dataset.fallbackApplied) return; image.dataset.fallbackApplied = 'true'; image.src = createTitleCardImage(nominee.stageName || nominee.name, 'CONTESTANT'); }}
              alt={nominee.name}
              className="w-9 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
            />
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 text-xs truncate">
                {nominee.stageName || nominee.name}
              </p>
              <p className="text-[10px] text-slate-500 font-mono">
                Contestant code: <strong className="text-slate-800">{nominee.nomineeCode}</strong>
              </p>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-white text-slate-600 border border-slate-200">
            {contest.category}
          </span>
        </div>

        {error && (
          <div className="mt-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: CLEAN VOTE QUANTITY SELECTOR */}
        {step === 'bundle' && (
          <div className="mt-5 space-y-4">
            <div className="text-center space-y-1">
              <p className="text-xs font-semibold text-slate-900">How many votes would you like?</p>
              <p className="text-[11px] text-slate-500">GHS {unitRate.toFixed(2)} per vote</p>
            </div>

            <div className="mx-auto flex items-center justify-center gap-5 max-w-xs">
              <button type="button" aria-label="Decrease vote quantity" disabled={customVoteCount <= 1}
                onClick={() => setCustomVoteCount((count) => Math.max(1, count - 1))}
                className="h-12 w-12 rounded-full border border-slate-300 bg-white text-slate-800 text-2xl font-semibold disabled:opacity-35 disabled:cursor-not-allowed hover:bg-slate-50">−</button>
              <input type="number" inputMode="numeric" min="1" max="100000" step="1"
                value={customVoteCount}
                onChange={(e) => setCustomVoteCount(Math.min(100000, Math.max(1, parseInt(e.target.value, 10) || 1)))}
                aria-label="Number of votes"
                className="w-28 text-center text-3xl font-bold tabular-nums text-slate-900 border-0 border-b-2 border-slate-300 focus:border-rose-600 focus:ring-0 bg-transparent" />
              <button type="button" aria-label="Increase vote quantity" disabled={customVoteCount >= 100000}
                onClick={() => setCustomVoteCount((count) => Math.min(100000, count + 1))}
                className="h-12 w-12 rounded-full bg-rose-600 text-white text-2xl font-semibold disabled:opacity-35 disabled:cursor-not-allowed hover:bg-rose-700">+</button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>{activeVotes.toLocaleString()} {activeVotes === 1 ? 'vote' : 'votes'}</span>
                <span>GHS {priceGhs.toFixed(2)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>SteezeVotes service charge (3%, min. GHS 0.30)</span>
                <span>GHS {serviceChargeGhs.toFixed(2)}</span>
              </div>
              <div className="border-t border-slate-200 pt-3 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Total to pay</span>
                <span className="text-xl font-bold text-rose-600 tabular-nums">GHS {totalChargedGhs.toFixed(2)}</span>
              </div>
            </div>

            <button type="button" onClick={handleGoToCheckout}
              className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm shadow-2xs transition-colors flex items-center justify-center gap-2">
              Continue to Payment <ArrowRight className="w-4 h-4" />
            </button>
            <p className="text-center text-[10px] text-slate-500">Your payment is verified securely before votes are credited.</p>
          </div>
        )}

        {/* STEP 2: VOTER VERIFICATION & MOMO */}
        {step === 'checkout' && (
          <form onSubmit={handleInitiatePayment} className="mt-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-900">
                Mobile Money &amp; Voter Details
              </label>
              <button
                type="button"
                onClick={() => setStep('bundle')}
                className="text-xs text-rose-600 hover:underline"
              >
                Change Vote Quantity
              </button>
            </div>

            {/* Network Selector */}
            <div className="space-y-1">
              <span className="text-[11px] text-slate-500">Select Provider / Network:</span>
              <div className="grid grid-cols-3 gap-2">
                {(['MTN', 'Telecel', 'AT'] as MomoNetwork[]).map((net) => (
                  <button
                    key={net}
                    type="button"
                    onClick={() => setMomoNetwork(net)}
                    className={`py-1.5 px-2.5 rounded-lg border text-xs font-medium transition-colors ${
                      momoNetwork === net
                        ? 'bg-rose-50 border-rose-600 text-rose-700'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {net === 'MTN' ? 'MTN MoMo' : net === 'Telecel' ? 'Telecel Cash' : 'AT Money'}
                  </button>
                ))}
              </div>
            </div>

            {/* Email required by Paystack for transaction initialization */}
            <div className="space-y-1">
              <label className="text-[11px] text-slate-600 block">Email Address (for payment receipt):</label>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={voterEmail}
                onChange={(e) => setVoterEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 text-xs sm:text-sm focus:outline-none focus:border-rose-500 focus:bg-white"
              />
            </div>

            {/* Voter Phone Input */}
            <div className="space-y-1">
              <label className="text-[11px] text-slate-600 block">
                Ghanaian Mobile Number (for USSD approval prompt):
              </label>
              <div className="relative">
                <input
                  type="tel"
                  required
                  placeholder="024 123 4567"
                  value={voterPhone}
                  onChange={(e) => setVoterPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-mono text-xs sm:text-sm focus:outline-none focus:border-rose-500 focus:bg-white pl-9"
                />
                <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              </div>
            </div>

            {/* Price Breakdown */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>{activeVotes} Verified Vote(s):</span>
                <span className="text-slate-900 font-mono">GHC {priceGhs.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>SteezeVotes Service Charge (3%, min. GHS 0.30):</span>
                <span className="text-slate-700 font-mono">GHC {serviceChargeGhs.toFixed(2)}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-200 font-semibold">
                <span className="text-slate-900">Total Deducted:</span>
                <span className="text-rose-600 font-mono text-sm">GHC {totalChargedGhs.toFixed(2)}</span>
              </div>
            </div>

            {/* Consent Checkbox */}
            <label className="flex items-start gap-2 text-[11px] text-slate-500 cursor-pointer">
              <input
                type="checkbox"
                checked={consentedMarketing}
                onChange={(e) => setConsentedMarketing(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-0"
              />
              <span>Send me official digital receipt confirmation and contest winner results via SMS.</span>
            </label>

            {/* Action Buttons */}
            <div className="pt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep('bundle')}
                className="py-2 px-3.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-700 text-xs font-medium"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 py-2 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium text-xs shadow-2xs transition-colors flex items-center justify-center gap-1.5 active:scale-98 disabled:opacity-60"
              >
                <Lock className="w-3.5 h-3.5" /> {loading ? 'Connecting to Paystack…' : `Continue to Pay GHC ${totalChargedGhs.toFixed(2)}`}
              </button>
            </div>
          </form>
        )}

        {/* STEP 3: USSD PROMPT SIMULATION / INSTANT CONFIRMATION */}
        {step === 'processing' && (
          <div className="mt-4 space-y-3.5 text-center py-2">
            <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 mx-auto flex items-center justify-center animate-pulse">
              <Smartphone className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-slate-900">
                USSD Approval Prompt Sent
              </h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                Check phone <strong className="text-slate-900 font-mono">{voterPhone}</strong> for an authorization prompt from{' '}
                <strong className="text-rose-600">{momoNetwork} Mobile Money</strong>.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-left space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Total Amount:</span>
                <span className="text-slate-900 font-semibold font-mono">GHC {totalChargedGhs.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Recipient:</span>
                <span className="text-slate-700">Rooted Steeze Studios / SteezeVotes</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Ballot Allocation:</span>
                <span className="text-rose-600 font-semibold">{activeVotes} Votes for {nominee.stageName || nominee.name}</span>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <button
                type="button"
                disabled={loading}
                onClick={handleSimulateMoMoApproval}
                className="w-full py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-xs transition-colors flex items-center justify-center gap-1.5 shadow-2xs active:scale-98 disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Verifying Mobile Money PIN...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" /> Simulate PIN Entered &amp; Confirm Vote
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Cancel or try another number
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
