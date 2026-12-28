import React from 'react';
import { ArrowLeft, FileText } from 'lucide-react';

export type LegalDocument = 'privacy-policy' | 'terms-of-use' | 'payments-policy' | 'cookies-notice' | 'verification-standards';

interface LegalPageProps {
  document: LegalDocument;
  onBack: () => void;
  onNavigate: (view: string, role?: 'voter' | 'organizer' | 'rss_admin') => void;
}

const documents: Record<LegalDocument, { title: string; sections: { heading: string; body: string }[] }> = {
  'privacy-policy': {
    title: 'Privacy Policy',
    sections: [
      { heading: 'Operator and contact', body: 'SteezeVotes is operated by Rooted Steeze Studios (RSS), based in Ghana. For privacy questions, contact rootedsteezestudioss@gmail.com or WhatsApp +233 50 785 3143.' },
      { heading: 'Information we handle', body: 'Depending on how you use the platform, information may include your phone number for free-vote verification, voting and receipt records, payment references and status, and information organizers submit about contests and nominees.' },
      { heading: 'How information is used', body: 'Information is used to verify free votes, reconcile paid votes, issue receipts, display results, prevent fraud, respond to support requests, and operate and secure the platform.' },
      { heading: 'Sharing', body: 'Payment, messaging, hosting, and other service providers may process information needed to provide their services. Access should be limited to legitimate platform, security, payment, support, and legal needs.' },
      { heading: 'Security and retention', body: 'We use safeguards intended to protect platform records, but no online service can guarantee absolute security. Records may be retained for operational, dispute, accounting, security, or legal reasons and deleted or anonymised when no longer needed, subject to applicable requirements.' },
      { heading: 'Your choices and rights', body: 'You may contact us to ask about personal information associated with you or raise a privacy concern. Requests may require identity verification and may be subject to applicable law and legitimate retention requirements.' },
    ],
  },
  'terms-of-use': {
    title: 'Terms of Use',
    sections: [
      { heading: 'Using SteezeVotes', body: 'Use the platform lawfully, provide accurate information when requested, and do not manipulate votes, payments, receipts, results, or platform security.' },
      { heading: 'Contest types', body: 'Each contest is designated Free or Paid by its organizer. The published contest type and rules apply to that contest. Voting closes at the stated closing time, after which new votes are not accepted.' },
      { heading: 'Free voting', body: 'A free contest provides one free vote per eligible phone number for that contest. Phone verification by one-time code may be required. Free votes do not require payment and remain separate from any paid-vote option explicitly offered for a contest.' },
      { heading: 'Paid voting', body: 'Before confirming a paid vote, review the vote quantity, price, applicable fees, and total payable amount. A paid vote is subject to payment confirmation. Keep your receipt or payment reference for support.' },
      { heading: 'Disputes and results', body: 'A 48-hour dispute window applies after voting closes. Platform records may be reviewed if a dispute, payment issue, or suspected fraud is reported. Payouts may be delayed during a legitimate review.' },
      { heading: 'Misuse and availability', body: 'We may restrict access, suspend a contest, or hold a transaction for review where there is reasonable concern about fraud, abuse, security, or breach of these terms. We aim to keep the service available but cannot guarantee uninterrupted access.' },
    ],
  },
  'payments-policy': {
    title: 'Payments, Refunds & Disputes',
    sections: [
      { heading: 'Free contests', body: 'Free voting does not require payment. Do not pay anyone to cast a free vote through SteezeVotes.' },
      { heading: 'Paid votes and total price', body: 'Before paying, check the selected vote quantity, price or package price, any applicable processing fee, and the total amount payable. Payment processing is handled by the provider shown at checkout.' },
      { heading: 'Payment confirmation', body: 'A paid vote is subject to payment confirmation. If payment is pending, do not assume the vote has counted. Keep the transaction reference and check the receipt or status shown by SteezeVotes.' },
      { heading: 'Refund requests', body: 'If you believe you were charged incorrectly, paid but did not receive the expected votes, or see a duplicate transaction, contact support with your receipt or payment reference. We will review platform and payment-provider records. Refund eligibility depends on the facts, provider rules, and applicable law; this policy does not remove rights provided by law.' },
      { heading: 'Disputes and payout review', body: 'A 48-hour dispute window applies after a contest closes. During a legitimate review, payout may be delayed while records are checked. This is a dispute-review period, not a blanket promise that every payment is refundable.' },
      { heading: 'Contact support', body: 'Email rootedsteezestudioss@gmail.com or WhatsApp +233 50 785 3143. Include the contest name, date, amount, and transaction reference. Never send passwords or one-time verification codes.' },
    ],
  },
  'cookies-notice': {
    title: 'Cookies & Storage Notice',
    sections: [
      { heading: 'Why storage may be used', body: 'SteezeVotes may use browser storage or similar technologies to remember session state, maintain platform functionality, support security, and improve reliability.' },
      { heading: 'Essential storage', body: 'Some storage may be necessary for sign-in, session continuity, navigation, and security. Blocking it may prevent parts of the platform from working correctly.' },
      { heading: 'Managing browser storage', body: 'You can review or clear site data in your browser settings. Clearing essential site data may sign you out or remove locally stored preferences. The precise storage used may change as the platform evolves.' },
    ],
  },
  'verification-standards': {
    title: 'Verification Standards',
    sections: [
      { heading: 'Free-vote verification', body: 'Free votes require phone verification by one-time code where enabled. The free allowance is one verified free vote per phone number per free contest.' },
      { heading: 'Paid-vote verification', body: 'Paid votes are handled separately from free votes. Payment confirmation and platform records are used to reconcile purchased votes; the free-vote allowance does not cap purchased votes.' },
      { heading: 'Receipts and records', body: 'SteezeVotes provides digital receipt or transaction references for supported voting flows. Keep these details if you need to check a vote or report a payment issue.' },
      { heading: 'Contest status', body: 'Active contests accept votes until their published closing time. Closed contests no longer accept votes. Results and records may be reviewed if a dispute or unusual activity is reported.' },
      { heading: 'Limits of verification', body: 'Verification measures are designed to reduce abuse, but no system can guarantee that all fraud or errors will be prevented. Verification labels should be understood in the context of the checks actually performed.' },
      { heading: 'Report a concern', body: 'Contact rootedsteezestudioss@gmail.com or WhatsApp +233 50 785 3143 with contest and receipt details. Do not include passwords or one-time codes.' },
    ],
  },
};

export const LegalPage: React.FC<LegalPageProps> = ({ document, onBack, onNavigate }) => {
  const page = documents[document];
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-6 sm:py-8 pb-28 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <button onClick={onBack} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
        <header className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-3">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-600"><FileText className="w-4 h-4" /> SteezeVotes • Official Policy</div>
          <h1 className="text-2xl sm:text-3xl font-bold">{page.title}</h1>
          <p className="text-xs text-slate-500">Last reviewed: 28 December 2026</p>
        </header>
        {page.sections.map((section) => (
          <section key={section.heading} className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 space-y-2">
            <h2 className="text-base font-bold">{section.heading}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{section.body}</p>
          </section>
        ))}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
          <p className="text-xs text-slate-500 mb-3">Related policies</p>
          <div className="flex flex-wrap gap-3 text-xs font-semibold">
            <button onClick={() => onNavigate('privacy-policy', 'voter')} className="text-rose-600">Privacy Policy</button>
            <button onClick={() => onNavigate('terms-of-use', 'voter')} className="text-rose-600">Terms of Use</button>
            <button onClick={() => onNavigate('payments-policy', 'voter')} className="text-rose-600">Payments &amp; Refunds</button>
            <button onClick={() => onNavigate('cookies-notice', 'voter')} className="text-rose-600">Cookies &amp; Storage</button>
            <button onClick={() => onNavigate('verification-standards', 'voter')} className="text-rose-600">Verification Standards</button>
          </div>
        </div>
      </div>
    </div>
  );
};
