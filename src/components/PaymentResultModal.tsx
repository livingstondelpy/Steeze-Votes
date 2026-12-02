import React from 'react';
import { CheckCircle2, AlertCircle, LoaderCircle, MessageCircle, ArrowLeft, X } from 'lucide-react';

export type PaymentResultState = 'checking' | 'success' | 'pending' | 'failed' | 'error';

interface PaymentResultModalProps {
  state: PaymentResultState;
  reference: string;
  receiptCode: string;
  voteCount: number | null;
  onBackToContest: () => void;
  onClose: () => void;
}

export const PaymentResultModal: React.FC<PaymentResultModalProps> = ({
  state,
  reference,
  receiptCode,
  voteCount,
  onBackToContest,
  onClose,
}) => {
  const supportMessage = encodeURIComponent(
    `Hello SteezeVotes support, please help me check this payment. Reference: ${reference || 'Not available'}`
  );
  const supportUrl = `https://wa.me/233507853143?text=${supportMessage}`;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 p-4" role="dialog" aria-modal="true" aria-labelledby="payment-result-title">
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl">
        {state !== 'checking' && (
          <button type="button" onClick={onClose} aria-label="Close payment result" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        )}

        {state === 'checking' && (
          <div className="py-5 text-center">
            <LoaderCircle className="mx-auto h-10 w-10 animate-spin text-rose-600" />
            <h2 id="payment-result-title" className="mt-4 text-xl font-bold">Checking payment</h2>
            <p className="mt-2 text-sm text-slate-600">Please wait while we check your payment. Do not pay again.</p>
            {reference && <p className="mt-4 break-all text-xs text-slate-500">Reference: {reference}</p>}
          </div>
        )}

        {state === 'success' && (
          <div className="py-3 text-center">
            <CheckCircle2 className="mx-auto h-11 w-11 text-emerald-600" />
            <h2 id="payment-result-title" className="mt-4 text-xl font-bold">Payment confirmed</h2>
            <p className="mt-2 text-sm text-slate-600">Your votes have been credited.</p>
            {voteCount !== null && <p className="mt-3 text-sm font-semibold">Votes credited: {voteCount.toLocaleString()}</p>}
            {receiptCode && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left">
                <p className="text-xs text-slate-500">Receipt code</p>
                <p className="mt-1 break-all text-sm font-bold">{receiptCode}</p>
              </div>
            )}
            {reference && <p className="mt-3 break-all text-xs text-slate-500">Payment reference: {reference}</p>}
            <button type="button" onClick={onBackToContest} className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-700">
              <ArrowLeft className="h-4 w-4" /> Back to contest
            </button>
          </div>
        )}

        {state === 'pending' && (
          <div className="py-3 text-center">
            <AlertCircle className="mx-auto h-11 w-11 text-amber-600" />
            <h2 id="payment-result-title" className="mt-4 text-xl font-bold">Not confirmed yet</h2>
            <p className="mt-2 text-sm text-slate-600">We have not confirmed this payment yet. Please do not pay again. Contact support and share this reference.</p>
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left">
              <p className="text-xs text-slate-500">Payment reference</p>
              <p className="mt-1 break-all text-sm font-bold">{reference || 'Not available'}</p>
            </div>
            <a href={supportUrl} target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700">
              <MessageCircle className="h-4 w-4" /> Chat with support on WhatsApp
            </a>
          </div>
        )}

        {state === 'failed' && (
          <div className="py-3 text-center">
            <AlertCircle className="mx-auto h-11 w-11 text-rose-600" />
            <h2 id="payment-result-title" className="mt-4 text-xl font-bold">Payment not confirmed</h2>
            <p className="mt-2 text-sm text-slate-600">Paystack did not confirm this payment, so no votes were added. If money left your account, contact support and share this reference.</p>
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left">
              <p className="text-xs text-slate-500">Payment reference</p>
              <p className="mt-1 break-all text-sm font-bold">{reference || 'Not available'}</p>
            </div>
            <button type="button" onClick={onBackToContest} className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-3 text-sm font-semibold text-white hover:bg-rose-700">
              <ArrowLeft className="h-4 w-4" /> Back to contest
            </button>
            <a href={supportUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700">
              <MessageCircle className="h-4 w-4" /> Chat with support on WhatsApp
            </a>
          </div>
        )}

        {state === 'error' && (
          <div className="py-3 text-center">
            <AlertCircle className="mx-auto h-11 w-11 text-rose-600" />
            <h2 id="payment-result-title" className="mt-4 text-xl font-bold">We could not check this payment</h2>
            <p className="mt-2 text-sm text-slate-600">Please do not pay again. Contact support and share your payment reference.</p>
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-left">
              <p className="text-xs text-slate-500">Payment reference</p>
              <p className="mt-1 break-all text-sm font-bold">{reference || 'Not available'}</p>
            </div>
            <a href={supportUrl} target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700">
              <MessageCircle className="h-4 w-4" /> Chat with support on WhatsApp
            </a>
          </div>
        )}
      </div>
    </div>
  );
};
