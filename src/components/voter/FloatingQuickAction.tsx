import React, { useState } from 'react';
import { MessageCircle, CheckCircle2, Trophy, HelpCircle, X, ShieldCheck } from 'lucide-react';

interface FloatingQuickActionProps {
  onOpenMyVotes: () => void;
  onOpenTrustModal: () => void;
  isDark?: boolean;
}

export const FloatingQuickAction: React.FC<FloatingQuickActionProps> = ({
  onOpenMyVotes,
  onOpenTrustModal,
  isDark = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [showSupportTemplates, setShowSupportTemplates] = useState(false);

  const supportCases = [
    { id: 'missing_votes', label: 'Payment made, votes missing', template: 'Payment made but votes are missing' },
    { id: 'payment_pending', label: 'Payment pending or deducted', template: 'My MoMo payment is pending or money was deducted' },
    { id: 'receipt', label: 'Receipt or vote lookup issue', template: 'I need help checking my votes or receipt' },
    { id: 'wrong_nominee', label: 'Votes credited to wrong nominee', template: 'I believe my votes were credited to the wrong nominee' },
    { id: 'technical', label: 'Website or technical problem', template: 'I am experiencing a technical problem on SteezeVotes' },
    { id: 'other', label: 'Other support request', template: 'I need assistance with SteezeVotes' },
  ];

  const handleWhatsAppSupport = (issue: string) => {
    const text = encodeURIComponent(`Hello Rooted Steeze Studios / SteezeVotes Support,\n\nIssue: ${issue}\n\nContest name/link: [Enter contest]\nNominee name/code: [Enter nominee if applicable]\nReceipt/reference code: [Enter code if available]\nPhone number used for voting: [Enter last 4 digits or number if requested by support]\nPayment amount and approximate time: [If applicable]\n\nWhat happened: [Briefly explain the issue]\n\nPlease help me investigate. I understand I should not share my MoMo PIN, OTP, or bank password.`);
    window.open(`https://wa.me/233507853143?text=${text}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed bottom-5 right-5 z-40 flex flex-col items-end gap-2">
      
      {/* Expanded Quick Menu */}
      {isOpen && (
        <div
          className="mb-2 p-3 rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg w-64 space-y-1.5 animate-in fade-in slide-in-from-bottom-2 duration-150"
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-rose-600" /> Quick Actions
            </span>
            <button
              onClick={() => setIsOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            onClick={() => {
              setIsOpen(false);
              onOpenMyVotes();
            }}
            className="w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2.5 transition-colors text-left hover:bg-slate-50 text-slate-700"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <div>
              <p className="font-semibold text-slate-900">Check My Votes &amp; Receipts</p>
              <p className="text-[10px] text-slate-500">Verify voter audit trail</p>
            </div>
          </button>

          <button
            onClick={() => setShowSupportTemplates((value) => !value)}
            className="w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2.5 transition-colors text-left hover:bg-slate-50 text-slate-700"
          >
            <MessageCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <div className="flex-1">
              <p className="font-semibold text-slate-900">WhatsApp Support Centre</p>
              <p className="text-[10px] text-slate-500">Choose an issue to prepare your message</p>
            </div>
          </button>
          {showSupportTemplates && (
            <div className="ml-2 pl-3 border-l-2 border-emerald-200 space-y-1">
              {supportCases.map((item) => (
                <button key={item.id} onClick={() => { setIsOpen(false); setShowSupportTemplates(false); handleWhatsAppSupport(item.template); }}
                  className="w-full text-left rounded-lg px-2.5 py-2 text-[11px] text-slate-700 hover:bg-emerald-50">
                  {item.label}
                </button>
              ))}
              <p className="px-2.5 py-1 text-[10px] text-slate-500">Never send your MoMo PIN or OTP.</p>
            </div>
          )}

          <button
            onClick={() => {
              setIsOpen(false);
              onOpenTrustModal();
            }}
            className="w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2.5 transition-colors text-left hover:bg-slate-50 text-slate-700"
          >
            <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
            <div>
              <p className="font-semibold text-slate-900">Trust &amp; Verification</p>
              <p className="text-[10px] text-slate-500">Security guarantee</p>
            </div>
          </button>
        </div>
      )}

      {/* Floating Trigger Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Toggle quick actions widget"
        className="group relative flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-slate-900 hover:bg-slate-800 text-white shadow-md border border-slate-700 transition-all duration-150 active:scale-95 text-xs font-medium"
      >
        <span className="relative flex h-2 w-2">
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
        </span>
        <span>{isOpen ? 'Close' : 'Quick Assist'}</span>
        <MessageCircle className="w-3.5 h-3.5" />
      </button>

    </div>
  );
};
