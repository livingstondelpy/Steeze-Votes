import React, { useEffect, useState } from 'react';
import { 
  ShieldCheck, 
  AlertTriangle, 
  CheckCircle2, 
  XCircle, 
  Lock, 
  Unlock, 
  Scale, 
  DollarSign, 
  Users, 
  Trophy, 
  RefreshCw, 
  Search, 
  Eye, 
  Flame,
  FileCheck,
  Smartphone,
  ExternalLink,
  ChevronRight,
  TrendingUp,
  Percent,
  ArrowLeft,
  Menu,
  X,
  LogOut
} from 'lucide-react';
import { Contest, Nominee, OrganizerAccount, AnomalyAlert, Transaction, VoteRecord, PayoutRequest, PayoutStatus, AdminAuditLog } from '../../types';
import { store } from '../../lib/store';
import { supabase } from '../../lib/supabase';
import { auditPaymentIntegrity } from '../../lib/paymentReconciliation';
import { groupPaymentReviewLogs } from '../../lib/paymentReview';
import { getContestVotingState } from '../../lib/contestLifecycle';

interface RssAdminPortalProps {
  contests: Contest[];
  nominees: Nominee[];
  organizers: OrganizerAccount[];
  transactions: Transaction[];
  votes: VoteRecord[];
  anomalies: AnomalyAlert[];
  payoutRequests?: PayoutRequest[];
  auditLogs: AdminAuditLog[];
  onSelectContestForPreview: (contestId: string) => void;
  onBackToHome?: () => void;
  onLogout?: () => void;
  activeAdminTab?: 'overview' | 'review' | 'payouts' | 'anomalies' | 'disputes' | 'organizers' | 'settings' | 'audit' | 'technical';
  onTabChange?: (tab: 'overview' | 'review' | 'payouts' | 'anomalies' | 'disputes' | 'organizers' | 'settings' | 'audit' | 'technical') => void;
}

export const RssAdminPortal: React.FC<RssAdminPortalProps> = ({
  contests,
  nominees,
  organizers,
  transactions,
  votes,
  anomalies,
  payoutRequests = [],
  auditLogs,
  onSelectContestForPreview,
  onBackToHome,
  onLogout,
  activeAdminTab: propActiveAdminTab,
  onTabChange,
}) => {
  const [localActiveAdminTab, setLocalActiveAdminTab] = useState<'overview' | 'review' | 'payouts' | 'anomalies' | 'disputes' | 'organizers' | 'settings' | 'audit' | 'technical'>('overview');
  const activeAdminTab = propActiveAdminTab || localActiveAdminTab;

  const setActiveAdminTab = (tab: 'overview' | 'review' | 'payouts' | 'anomalies' | 'disputes' | 'organizers' | 'settings' | 'audit' | 'technical') => {
    setLocalActiveAdminTab(tab);
    if (onTabChange) {
      onTabChange(tab);
    }
  };

  const [isAdminDrawerOpen, setIsAdminDrawerOpen] = useState(false);
  const [anomalyResolutionNote, setAnomalyResolutionNote] = useState('');
  const [selectedAnomalyId, setSelectedAnomalyId] = useState<string | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState<{ [key: string]: string }>({});
  const [reconcileTxId, setReconcileTxId] = useState('');
  const [reconcileMsg, setReconcileMsg] = useState<{ success: boolean; message: string } | null>(null);
  // Isolated, in-browser payout simulation. This never calls Supabase or Paystack.
  const [payoutSimulationScenario, setPayoutSimulationScenario] = useState<'success' | 'failure' | 'reversal' | 'delay' | 'duplicate'>('success');
  const [payoutSimulationLog, setPayoutSimulationLog] = useState<string[]>([]);
  const [monitoringSnapshot, setMonitoringSnapshot] = useState<any>(null);
  const [monitoringLoading, setMonitoringLoading] = useState(false);
  const [monitoringError, setMonitoringError] = useState<string | null>(null);
  const [monitoringRefreshToken, setMonitoringRefreshToken] = useState(0);
  const runPayoutSimulation = () => {
    const now = new Date().toLocaleString();
    const scenarioMessages: Record<typeof payoutSimulationScenario, string[]> = {
      success: ['SIMULATED: provider success event received.', 'Expected control: mark paid only after a verified provider webhook. This simulation did not mark any real payout paid.'],
      failure: ['SIMULATED: provider transfer.failed event received.', 'Expected control: payout remains held/needs review; no paid status.'],
      reversal: ['SIMULATED: provider transfer.reversed event received.', 'Expected control: payout is held for investigation; do not count it as a completed disbursement.'],
      delay: ['SIMULATED: provider response delayed / no final event received.', 'Expected control: payout remains processing or pending reconciliation; never infer success from a timeout.'],
      duplicate: ['SIMULATED: the same provider event was delivered twice.', 'Expected control: idempotency prevents duplicate processing and a second balance/status mutation.'],
    };
    setPayoutSimulationLog((previous) => [
      ...scenarioMessages[payoutSimulationScenario].map((message) => now + ' | ' + message),
      ...previous,
    ].slice(0, 10));
  };


  useEffect(() => {
    if (activeAdminTab !== 'technical') return;
    let cancelled = false;
    const loadMonitoring = async () => {
      setMonitoringLoading(true);
      setMonitoringError(null);
      try {
        const { data: authData, error: authError } = await supabase.auth.getSession();
        if (authError || !authData.session?.access_token) {
          throw new Error('Your admin session has expired. Sign in again to load monitoring data.');
        }
        const response = await fetch('/api/admin/monitoring', {
          method: 'GET',
          headers: { Authorization: `Bearer ${authData.session.access_token}` },
          cache: 'no-store',
        });
        let payload: any = null;
        try { payload = await response.json(); } catch { /* handled below */ }
        if (!response.ok) throw new Error(payload?.error || 'Monitoring endpoint could not be reached.');
        if (!cancelled) setMonitoringSnapshot(payload);
      } catch (error: any) {
        if (!cancelled) {
          setMonitoringSnapshot(null);
          setMonitoringError(error?.message || 'Monitoring status could not be loaded.');
        }
      } finally {
        if (!cancelled) setMonitoringLoading(false);
      }
    };
    void loadMonitoring();
    return () => { cancelled = true; };
  }, [activeAdminTab, monitoringRefreshToken]);

  // Payout management state
  const [payoutFilter, setPayoutFilter] = useState<'all' | 'pending' | 'processing' | 'paid' | 'held'>('all');
  const [payoutRefInputs, setPayoutRefInputs] = useState<{ [id: string]: string }>({});
  const [payoutNoteInputs, setPayoutNoteInputs] = useState<{ [id: string]: string }>({});

  // System settings state from store
  const systemSettings = store.systemSettings;
  const [commissionRateInput, setCommissionRateInput] = useState(String(Number(systemSettings.defaultCommissionRate ?? 0.10) * 100));
  const [activeLimitInput, setActiveLimitInput] = useState(String(systemSettings.maxActiveContestsPerOrganizer ?? 4));

  useEffect(() => {
    setCommissionRateInput(String(Number(systemSettings.defaultCommissionRate ?? 0.10) * 100));
    setActiveLimitInput(String(systemSettings.maxActiveContestsPerOrganizer ?? 4));
  }, [systemSettings.defaultCommissionRate, systemSettings.maxActiveContestsPerOrganizer]);

  const saveSystemSetting = async (updates: Parameters<typeof store.updateSystemSettings>[0]) => {
    try {
      await store.updateSystemSettings(updates);
    } catch (error: any) {
      window.alert(error?.message || 'The setting could not be saved. Please try again.');
      setCommissionRateInput(String(Number(store.systemSettings.defaultCommissionRate ?? 0.10) * 100));
      setActiveLimitInput(String(store.systemSettings.maxActiveContestsPerOrganizer ?? 4));
    }
  };

  const handleToggleMaintenance = async () => {
    await saveSystemSetting({ maintenanceMode: !store.systemSettings.maintenanceMode });
  };

  const handleTogglePaystackPayouts = async () => {
    const enabling = !store.systemSettings.paystackPayoutsEnabled;
    if (enabling && !window.confirm('Enable organizer payout requests? This does not send money. Every transfer will still require a separate authorized admin action and final Paystack confirmation.')) return;
    await saveSystemSetting({ paystackPayoutsEnabled: enabling });
  };

  // Pending contests review queue
  const pendingContests = contests.filter((c) => c.status === 'pending_review');

  // Payout calculations
  const pendingPayouts = payoutRequests.filter((p) => p.status === 'pending');
  const totalDisbursedGhs = payoutRequests
    .filter((p) => p.status === 'paid')
    .reduce((sum, p) => sum + p.netPayoutGhs, 0);
  const totalPendingPayoutsGhs = pendingPayouts.reduce((sum, p) => sum + p.netPayoutGhs, 0);

  const handleUpdatePayout = async (payoutId: string, status: PayoutStatus) => {
    const note = (payoutNoteInputs[payoutId] || '').trim() || undefined;
    try {
      if (status === 'processing') {
        if (!window.confirm('Authorize this payout and initiate a real Paystack MoMo transfer? Confirm the organizer, network, number and amount before proceeding.')) return;
        const result = await store.authorizePayout(payoutId);
        window.alert(result.message || 'Paystack transfer initiated. Final status will be confirmed by webhook.');
        return;
      }
      if (status === 'paid') {
        window.alert('Paid status is set only after a verified Paystack transfer webhook.');
        return;
      }
      await store.updatePayoutStatus(payoutId, status, undefined, note);
      window.alert(`Payout request updated to "${status.toUpperCase()}".`);
    } catch (error: any) {
      window.alert(error?.message || 'Could not save the payout update. Please retry.');
    }
  };

  // Platform wide metrics calculation
  const totalPlatformPaidGmv = transactions
    .filter((t) => t.status === 'success')
    .reduce((sum, t) => sum + t.amountGhs, 0);

  const commissionRate = Number(systemSettings.defaultCommissionRate ?? 0.10);
  const totalRssCommissionGhs = +transactions.filter((t) => t.status === 'success').reduce((sum, t) => sum + Number(t.rssCommissionGhs || 0), 0).toFixed(2);
  const totalOrganizerPayoutsGhs = +transactions.filter((t) => t.status === 'success').reduce((sum, t) => sum + Number(t.organizerRevenueGhs || 0), 0).toFixed(2);
  const totalPlatformVotes = nominees.reduce((sum, nominee) => sum + Number(nominee.voteCount || 0), 0);
  const unresolvedAnomalies = anomalies.filter((a) => !a.resolved);

  // Read-only record-level consistency audit. It never calls Paystack or mutates live records.
  const paymentReviewGroups = groupPaymentReviewLogs(auditLogs);
  const paymentAudit = auditPaymentIntegrity(transactions, nominees);
  const paymentAuditStatus = paymentAudit.issues.some((issue) => issue.code !== 'transaction_window_truncated')
    ? 'ATTENTION'
    : paymentAudit.loadedTransactionCount === 0
      ? 'NOT RUN'
      : paymentAudit.completeEnoughForNomineeComparison
        ? 'NO LOCAL MISMATCHES'
        : 'PARTIAL SAMPLE';

  const handleResolveAnomaly = async (anomalyId: string) => {
    const note = selectedAnomalyId === anomalyId ? anomalyResolutionNote.trim() : '';
    if (!note) {
      window.alert('Add an investigation note before resolving this alert.');
      return;
    }
    try {
      await store.resolveAnomaly(anomalyId, note);
      setAnomalyResolutionNote('');
      setSelectedAnomalyId(null);
    } catch (error: any) {
      window.alert(error?.message || 'Could not save the alert resolution. Please retry.');
    }
  };

  const reportAdminActionError = (error: any) => {
    window.alert(error?.message || 'The action could not be saved. Please refresh and try again.');
  };

  const handleFreezeContest = async (contestId: string) => {
    try { await store.freezeContest(contestId); } catch (error) { reportAdminActionError(error); }
  };

  const handleUnfreezeContest = async (contestId: string) => {
    try { await store.unfreezeContest(contestId); } catch (error) { reportAdminActionError(error); }
  };

  const handleToggleAuditLock = async (contestId: string, currentlyLocked: boolean) => {
    const message = currentlyLocked
      ? 'Unlock this contest for audit review? Any separate Admin freeze will remain in effect.'
      : 'Lock this contest for audit? Voting will be paused until the audit lock is removed.';
    if (!window.confirm(message)) return;
    try {
      await store.toggleDisputeLock(contestId);
    } catch (error) {
      reportAdminActionError(error);
    }
  };

  const handleApproveContest = async (contestId: string) => {
    try { await store.approveContest(contestId); } catch (error) { reportAdminActionError(error); }
  };

  const handleRejectContest = async (contestId: string) => {
    const reason = (rejectReasonInput[contestId] || '').trim();
    if (!reason) {
      window.alert('Enter a reason for rejecting this contest.');
      return;
    }
    try { await store.rejectContest(contestId, reason); } catch (error) { reportAdminActionError(error); }
  };

  const handleManualReconcile = (e: React.FormEvent) => {
    e.preventDefault();
    setReconcileMsg({
      success: false,
      message: 'The normal checkout verification endpoint is active. This separate admin reconciliation action remains disabled until an audited admin workflow is implemented. No votes were credited. Never mark a payment successful from a reference alone.',
    });
  };

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 py-6 sm:py-8 pb-28 sm:pb-32 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="space-y-1">
            {onBackToHome && (
              <button
                onClick={onBackToHome}
                className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors mb-1"
              >
                <ArrowLeft className="w-4 h-4" /> Back to Home
              </button>
            )}
            <div className="flex items-center gap-2">
              <span className="text-xl font-bold text-slate-900 tracking-tight">
                SteezeVotes Admin Portal
              </span>
              <span className="text-[10px] font-bold bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                Super Admin Access
              </span>
            </div>
            <p className="text-xs text-slate-500">
              SteezeVotes administration: review contest submissions, reconcile payments, manage payouts, monitor integrity alerts, and configure platform settings.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {onLogout && (
              <button
                onClick={onLogout}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors shadow-2xs inline-flex items-center justify-center active:scale-98"
              >
                Log Out Admin
              </button>
            )}
          </div>
        </div>

        {/* Breadcrumb navigation */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 px-1 text-xs sm:text-sm text-slate-500">
          <button
            type="button"
            onClick={onBackToHome}
            disabled={!onBackToHome}
            className="min-h-[36px] inline-flex items-center font-medium hover:text-slate-900 disabled:cursor-default disabled:hover:text-slate-500"
          >
            Home
          </button>
          <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setActiveAdminTab('overview')}
            className="min-h-[36px] inline-flex items-center font-medium hover:text-slate-900"
          >
            Admin Portal
          </button>
          {activeAdminTab !== 'overview' && (
            <>
              <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span aria-current="page" className="min-h-[36px] inline-flex items-center font-semibold text-slate-900">
                {{
                  review: 'Contest Review',
                  payouts: 'Payouts',
                  anomalies: 'Integrity Alerts',
                  disputes: 'Disputes',
                  organizers: 'Organizers',
                  settings: 'Platform Settings',
                  audit: 'Audit Log',
                  technical: 'Technical Monitoring',
                }[activeAdminTab]}
              </span>
            </>
          )}
        </nav>

        {/* Navigation Tabs & In-Portal Admin Hamburger Menu */}
        <div className="flex items-center justify-between gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar scroll-smooth flex-nowrap flex-1">
            <button
              onClick={() => setActiveAdminTab('overview')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'overview'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <TrendingUp className="w-4 h-4" /> Platform Overview
            </button>

            <button
              onClick={() => setActiveAdminTab('review')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'review'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <FileCheck className="w-4 h-4" />
              Review Queue
              {pendingContests.length > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${activeAdminTab === 'review' ? 'bg-white text-rose-600' : 'bg-rose-100 text-rose-800'}`}>
                  {pendingContests.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveAdminTab('payouts')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'payouts'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <DollarSign className="w-4 h-4" />
              Payout Requests
              {pendingPayouts.length > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${activeAdminTab === 'payouts' ? 'bg-white text-rose-600' : 'bg-emerald-100 text-emerald-800'}`}>
                  {pendingPayouts.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveAdminTab('anomalies')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'anomalies'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
              Fraud &amp; Spikes
              {unresolvedAnomalies.length > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${activeAdminTab === 'anomalies' ? 'bg-white text-rose-600' : 'bg-rose-100 text-rose-800'}`}>
                  {unresolvedAnomalies.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveAdminTab('disputes')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'disputes'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Scale className="w-4 h-4" /> Escrow &amp; Contests
            </button>

            <button
              onClick={() => setActiveAdminTab('organizers')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'organizers'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Users className="w-4 h-4" /> Organizers &amp; MoMo
            </button>

            <button
              onClick={() => setActiveAdminTab('settings')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'settings'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Lock className="w-4 h-4" /> Platform Controls
            </button>

            <button
              onClick={() => setActiveAdminTab('audit')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'audit'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <ShieldCheck className="w-4 h-4" /> Audit &amp; Logs
              {paymentReviewGroups.length > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${activeAdminTab === 'audit' ? 'bg-white text-rose-600' : 'bg-amber-100 text-amber-900'}`}>
                  {paymentReviewGroups.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveAdminTab('technical')}
              className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                activeAdminTab === 'technical'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <AlertTriangle className="w-4 h-4" /> Technical Setup
            </button>
          </div>

          {/* Dedicated In-Portal Admin Hamburger Menu Button */}
          <button
            onClick={() => setIsAdminDrawerOpen(!isAdminDrawerOpen)}
            className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 shrink-0 relative shadow-2xs"
            title="Open Admin Features Menu"
            aria-label="Toggle Admin Features Menu"
          >
            <Menu className="w-4 h-4" />
            <span className="hidden sm:inline">Admin Menu</span>
            {(pendingContests.length + pendingPayouts.length + unresolvedAnomalies.length + paymentReviewGroups.length) > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {pendingContests.length + pendingPayouts.length + unresolvedAnomalies.length + paymentReviewGroups.length}
              </span>
            )}
          </button>
        </div>

        {/* Admin In-Portal Drawer / Hamburger Sheet */}
        {isAdminDrawerOpen && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex justify-end animate-fade-in"
            onClick={() => setIsAdminDrawerOpen(false)}
          >
            <div 
              className="w-full max-w-sm bg-slate-950 text-white h-full min-h-0 shadow-2xl p-6 flex flex-col justify-start gap-6 overflow-y-auto overscroll-contain border-l border-slate-800"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-6 shrink-0">
                <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shadow-xs">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white">Super Admin Menu</h3>
                      <p className="text-[11px] text-slate-400">Rooted Steeze Studios</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsAdminDrawerOpen(false)}
                    className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Admin Features List */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 py-1">
                    Administrative Modules
                  </div>

                  <button
                    onClick={() => {
                      setActiveAdminTab('overview');
                      setIsAdminDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeAdminTab === 'overview' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <TrendingUp className="w-4 h-4 text-rose-400" />
                      <div className="text-left">
                        <span className="block font-bold">1. Platform Overview</span>
                        <span className="block text-[10px] text-slate-400 font-normal">GMV, gross volume, reconciliation</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveAdminTab('review');
                      setIsAdminDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeAdminTab === 'review' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <FileCheck className="w-4 h-4 text-amber-400" />
                      <div className="text-left">
                        <span className="block font-bold">2. Contest Review Queue</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Approve / reject pending submissions</span>
                      </div>
                    </div>
                    {pendingContests.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-xs font-bold">
                        {pendingContests.length}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => {
                      setActiveAdminTab('payouts');
                      setIsAdminDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeAdminTab === 'payouts' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <DollarSign className="w-4 h-4 text-emerald-400" />
                      <div className="text-left">
                        <span className="block font-bold">3. Mobile Money Payouts</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Organizer withdrawal requests</span>
                      </div>
                    </div>
                    {pendingPayouts.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-xs font-bold">
                        {pendingPayouts.length}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => {
                      setActiveAdminTab('anomalies');
                      setIsAdminDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeAdminTab === 'anomalies' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <AlertTriangle className="w-4 h-4 text-rose-400" />
                      <div className="text-left">
                        <span className="block font-bold">4. Fraud &amp; Spike Alerts</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Velocity triggers &amp; anomaly audits</span>
                      </div>
                    </div>
                    {unresolvedAnomalies.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-xs font-bold">
                        {unresolvedAnomalies.length}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => {
                      setActiveAdminTab('disputes');
                      setIsAdminDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeAdminTab === 'disputes' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Scale className="w-4 h-4 text-amber-400" />
                      <div className="text-left">
                        <span className="block font-bold">5. Escrow &amp; Contest Controls</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Freeze, lock, dispute resolution</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveAdminTab('organizers');
                      setIsAdminDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeAdminTab === 'organizers' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Users className="w-4 h-4 text-cyan-400" />
                      <div className="text-left">
                        <span className="block font-bold">6. Organizers &amp; MoMo</span>
                        <span className="block text-[10px] text-slate-400 font-normal">KYC, phone records &amp; fee splits</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveAdminTab('settings');
                      setIsAdminDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeAdminTab === 'settings' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Lock className="w-4 h-4 text-purple-400" />
                      <div className="text-left">
                        <span className="block font-bold">7. System Settings</span>
                        <span className="block text-[10px] text-slate-400 font-normal">Commission rates &amp; platform caps</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>

                  <button
                    onClick={() => {
                      setActiveAdminTab('audit');
                      setIsAdminDrawerOpen(false);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-3 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors ${
                      activeAdminTab === 'audit' ? 'bg-rose-600 text-white shadow-xs' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      <div className="text-left">
                        <span className="block font-bold">8. Audit &amp; Verification</span>
                        <span className="block text-[10px] text-slate-400 font-normal">SHA-256 cryptographic proof log</span>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </button>
                </div>
              </div>

              {/* Bottom Actions */}
              <div className="pt-4 border-t border-slate-800 space-y-2 mt-auto shrink-0">
                {onBackToHome && (
                  <button
                    onClick={() => {
                      setIsAdminDrawerOpen(false);
                      onBackToHome();
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back to Public Voter Site
                  </button>
                )}

                {onLogout && (
                  <button
                    onClick={() => {
                      setIsAdminDrawerOpen(false);
                      onLogout();
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-2xs"
                  >
                    <LogOut className="w-4 h-4" />
                    Log Out Super Admin
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {activeAdminTab === 'technical' && (
          <div className="space-y-6">
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Technical Setup &amp; System Health</h2>
                  <p className="text-sm text-slate-500 mt-1">Operational signals available to this admin session. This page does not claim to detect build or deployment failures unless a deployment monitor is connected.</p>
                </div>
                <button onClick={() => window.location.reload()} className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"><RefreshCw className="w-4 h-4" /> Refresh checks</button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              <div className="bg-white p-5 rounded-2xl border border-slate-200">
                <div className="flex items-center gap-2 mb-3"><RefreshCw className="w-5 h-5 text-slate-500" /><h3 className="font-bold text-slate-900">Database / app data</h3></div>
                <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${store.loadState === 'ready' ? 'bg-emerald-100 text-emerald-800' : store.loadState === 'error' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}`}>{store.loadState.toUpperCase()}</span>
                <p className="text-sm text-slate-600 mt-3">{store.loadState === 'ready' ? 'Contest and contestant data finished loading in this session.' : store.loadState === 'error' ? (store.loadError || 'Data loading failed. Check Supabase connectivity and policies.') : 'Data loading is still in progress.'}</p>
              </div>
              <div className="bg-white p-5 rounded-2xl border border-slate-200">
                <div className="flex items-center gap-2 mb-3"><ShieldCheck className="w-5 h-5 text-slate-500" /><h3 className="font-bold text-slate-900">Admin operational signals</h3></div>
                <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${unresolvedAnomalies.length ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{unresolvedAnomalies.length ? 'ATTENTION' : 'NO OPEN ANOMALIES'}</span>
                <p className="text-sm text-slate-600 mt-3">{unresolvedAnomalies.length} unresolved voting anomaly alert(s); {pendingContests.length} contest(s) awaiting review; {pendingPayouts.length} payout(s) awaiting action.</p>
              </div>
              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1"><Scale className="w-5 h-5 text-slate-600" /><h3 className="font-bold text-slate-900">Payment Integrity Reconciliation</h3></div>
                    <p className="text-sm text-slate-600">Read-only checks against transaction and contestant records already loaded into this admin session.</p>
                  </div>
                  <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-bold ${paymentAuditStatus === 'ATTENTION' ? 'bg-rose-100 text-rose-800' : paymentAuditStatus === 'NO LOCAL MISMATCHES' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{paymentAuditStatus}</span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Rows loaded</p><p className="text-lg font-bold text-slate-900 tabular-nums">{paymentAudit.loadedTransactionCount.toLocaleString()}</p></div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Successful payments</p><p className="text-lg font-bold text-slate-900 tabular-nums">{paymentAudit.successfulTransactionCount.toLocaleString()}</p></div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Successful vote credits (tx rows)</p><p className="text-lg font-bold text-slate-900 tabular-nums">{paymentAudit.successfulVoteCount.toLocaleString()}</p></div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3"><p className="text-[11px] text-slate-500">Successful charges (GH₵)</p><p className="text-lg font-bold text-slate-900 tabular-nums">{paymentAudit.successfulChargeAmountGhs.toFixed(2)}</p></div>
                </div>
                {paymentAudit.issues.length > 0 ? (
                  <div className="space-y-2">
                    {paymentAudit.issues.map((issue) => (
                      <div key={issue.code} className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                        <p className="text-xs font-bold text-amber-950">{issue.code.replaceAll('_', ' ').toUpperCase()} · {issue.count}</p>
                        <p className="text-xs text-amber-900 mt-1">{issue.message}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">No local consistency mismatches were found in the loaded records.</p>
                )}
                <p className="text-[11px] text-slate-500">Scope: local database row consistency only. This panel does not independently verify Paystack, query older records beyond the current 1,000-row admin limit, or prove that a failed credit can be safely retried.</p>
              </div>
              <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1"><AlertTriangle className="w-5 h-5 text-amber-600" /><h3 className="font-bold text-slate-900">Deployment / build monitoring</h3></div>
                    <p className="text-sm text-slate-600">Read-only GitHub Actions and Vercel deployment status for this project.</p>
                  </div>
                  <button type="button" onClick={() => setMonitoringRefreshToken((value) => value + 1)} disabled={monitoringLoading} className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-2"><RefreshCw className={`w-3.5 h-3.5 ${monitoringLoading ? 'animate-spin' : ''}`} />Refresh</button>
                </div>
                {monitoringLoading && <p className="text-sm text-slate-500">Checking connected monitoring sources…</p>}
                {monitoringError && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{monitoringError} The links below remain available for manual checks.</div>}
                {monitoringSnapshot && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-bold text-slate-900">GitHub Actions</h4><span className={`px-2 py-1 rounded-full text-[10px] font-bold ${monitoringSnapshot.github?.status === 'connected' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{String(monitoringSnapshot.github?.status || 'unknown').toUpperCase()}</span></div>
                      {monitoringSnapshot.github?.message && <p className="text-xs text-slate-600">{monitoringSnapshot.github.message}</p>}
                      {(monitoringSnapshot.github?.runs || []).map((run: any, index: number) => <div key={run.url || `${run.name}-${index}`} className="border-t border-slate-100 pt-2">
                        <div className="flex items-start justify-between gap-2"><p className="text-xs font-semibold text-slate-800">{run.name} #{run.runNumber}</p><span className={`text-[10px] font-bold ${run.conclusion === 'success' ? 'text-emerald-700' : run.status === 'in_progress' || run.status === 'queued' ? 'text-amber-700' : 'text-rose-700'}`}>{run.conclusion || run.status}</span></div>
                        <p className="text-[11px] text-slate-500 mt-1">{run.branch} · {run.commit}</p>
                        {run.url && <a href={run.url} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-rose-700 hover:underline">Open workflow run</a>}
                      </div>)}
                      {monitoringSnapshot.github?.status === 'connected' && !(monitoringSnapshot.github?.runs || []).length && <p className="text-xs text-slate-500">No workflow runs were returned for the integration branch.</p>}
                    </div>
                    <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-bold text-slate-900">Vercel deployments</h4><span className={`px-2 py-1 rounded-full text-[10px] font-bold ${monitoringSnapshot.vercel?.status === 'connected' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{String(monitoringSnapshot.vercel?.status || 'unknown').toUpperCase()}</span></div>
                      {monitoringSnapshot.vercel?.message && <p className="text-xs text-slate-600">{monitoringSnapshot.vercel.message}</p>}
                      {(monitoringSnapshot.vercel?.deployments || []).map((deployment: any, index: number) => <div key={deployment.url || `${deployment.commit}-${index}`} className="border-t border-slate-100 pt-2">
                        <div className="flex items-start justify-between gap-2"><p className="text-xs font-semibold text-slate-800">{deployment.target} · {deployment.branch || 'branch unavailable'}</p><span className={`text-[10px] font-bold ${deployment.state === 'READY' ? 'text-emerald-700' : deployment.state === 'BUILDING' || deployment.state === 'QUEUED' ? 'text-amber-700' : 'text-rose-700'}`}>{deployment.state}</span></div>
                        <p className="text-[11px] text-slate-500 mt-1">{deployment.commit}</p>
                        {deployment.url && <a href={deployment.url} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-rose-700 hover:underline">Open deployment</a>}
                      </div>)}
                      {monitoringSnapshot.vercel?.status === 'connected' && !(monitoringSnapshot.vercel?.deployments || []).length && <p className="text-xs text-slate-500">No deployments were returned by Vercel.</p>}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-3">
                  <a href={monitoringSnapshot?.githubActionsUrl || 'https://github.com/livingstondelpy/Steeze-Votes/actions'} target="_blank" rel="noreferrer" className="text-xs font-semibold text-rose-700 hover:underline">GitHub Actions dashboard</a>
                  <a href={monitoringSnapshot?.vercelDeploymentsUrl || 'https://vercel.com/livingstondelpys-projects/steezevotes'} target="_blank" rel="noreferrer" className="text-xs font-semibold text-rose-700 hover:underline">Vercel deployments</a>
                  <a href={monitoringSnapshot?.runtimeLogsUrl || 'https://vercel.com/livingstondelpys-projects/steezevotes/logs'} target="_blank" rel="noreferrer" className="text-xs font-semibold text-rose-700 hover:underline">Runtime logs</a>
                </div>
                <p className="text-[11px] text-slate-500">Runtime exceptions currently open in Vercel Logs rather than being streamed into this panel. Monitoring API calls are read-only and require server-side GITHUB_MONITOR_TOKEN and VERCEL_MONITOR_TOKEN secrets.</p>
                {monitoringSnapshot?.checkedAt && <p className="text-[10px] text-slate-400">Last checked {new Date(monitoringSnapshot.checkedAt).toLocaleString()}</p>}
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-amber-300 space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-slate-900">Payout Workflow Simulation</h3>
                  <span className="inline-flex px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">SIMULATION ONLY</span>
                </div>
                <p className="text-sm text-slate-600 mt-2">Exercise expected payout safeguards without calling Paystack, changing payout records, or moving money. Results below are instructional checks, not proof that the live provider integration passed.</p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <label className="flex-1 text-xs font-semibold text-slate-700">
                  Scenario
                  <select value={payoutSimulationScenario} onChange={(event) => setPayoutSimulationScenario(event.target.value as typeof payoutSimulationScenario)} className="mt-1 block w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                    <option value="success">Provider success event</option>
                    <option value="failure">Provider failure</option>
                    <option value="reversal">Transfer reversal</option>
                    <option value="delay">Delayed / missing response</option>
                    <option value="duplicate">Duplicate webhook delivery</option>
                  </select>
                </label>
                <div className="flex items-end">
                  <button type="button" onClick={runPayoutSimulation} className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">Run scenario</button>
                </div>
                <div className="flex items-end">
                  <button type="button" onClick={() => setPayoutSimulationLog([])} className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold">Clear log</button>
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                <p className="text-xs font-bold text-slate-800">Simulation log (session only)</p>
                {payoutSimulationLog.length === 0 ? <p className="text-xs text-slate-500">No scenarios run yet.</p> : payoutSimulationLog.map((entry, index) => <p key={index} className="text-xs text-slate-700 break-words">{entry}</p>)}
              </div>
              <p className="text-[11px] text-slate-500">Important: this panel demonstrates expected outcomes only. It does not execute or verify the production payout functions.</p>
            </div>
            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <h3 className="font-bold text-slate-900 mb-3">Recent audit activity</h3>
              {auditLogs.length === 0 ? <p className="text-sm text-slate-500">No audit records are currently available to display.</p> : <div className="space-y-2">{auditLogs.slice(0, 10).map((entry) => <div key={entry.id} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 border-b border-slate-100 pb-2"><div><p className="text-sm font-semibold text-slate-800">{entry.action}</p><p className="text-xs text-slate-500">{entry.targetTable || 'Platform'}{entry.targetId ? ` • ${entry.targetId}` : ''}</p></div><time className="text-xs text-slate-500">{entry.createdAt ? new Date(entry.createdAt).toLocaleString() : 'Time unavailable'}</time></div>)}</div>}
            </div>
            {store.loadState === 'error' && <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-sm text-rose-800"><strong>Action required:</strong> {store.loadError || 'App data failed to load.'} Review the Supabase project status, environment variables and database policies before relying on the platform.</div>}
          </div>
        )}

        {/* TAB 1: OVERVIEW */}
        {activeAdminTab === 'overview' && (
          <div className="space-y-6">
            
            {/* Top Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Gross Volume (GMV)</span>
                <p className="text-xl sm:text-2xl font-bold text-slate-900">GHS {totalPlatformPaidGmv.toFixed(2)}</p>
                <p className="text-[11px] text-slate-500 truncate">{transactions.length} total transactions</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">RSS Commission Recorded</span>
                <p className="text-xl sm:text-2xl font-bold text-amber-600">GHS {totalRssCommissionGhs.toFixed(2)}</p>
                <p className="text-[11px] text-slate-500 truncate">Recorded on completed paid-vote transactions</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Votes Recorded</span>
                <p className="text-xl sm:text-2xl font-bold text-slate-900">{totalPlatformVotes.toLocaleString()}</p>
                <p className="text-[11px] text-slate-500 truncate">Across {nominees.length} registered contestants</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Active Contests</span>
                <p className="text-xl sm:text-2xl font-bold text-slate-900">{contests.filter((contest) => ['open', 'upcoming'].includes(getContestVotingState(contest))).length}</p>
                <p className="text-[11px] text-slate-500 truncate">{contests.length} total contests • {organizers.length} organizers</p>
              </div>

            </div>

            {/* Contests Management Overview Table */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  Platform Contests Status
                </h3>
                <span className="text-xs text-slate-500 font-medium">{contests.length} total registered</span>
              </div>

              <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
                <table className="w-full text-left text-xs min-w-[640px]">
                  <thead className="bg-gray-50 border-b border-gray-200 text-gray-600 font-semibold">
                    <tr>
                      <th className="p-3">Contest Title</th>
                      <th className="p-3">Organizer</th>
                      <th className="p-3">Category</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Gross Sales</th>
                      <th className="p-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {contests.map((c) => {
                      const cTxs = transactions.filter((t) => t.contestId === c.id && t.status === 'success');
                      const gmv = cTxs.reduce((sum, t) => sum + t.amountGhs, 0);
                      const isAdminFrozen = c.adminFrozen === true;
                      const isAuditLocked = c.isLockedForAudit === true;
                      const votingState = getContestVotingState(c);
                      const displayedStatus = votingState === 'closed' ? (c.status === 'ended' || c.status === 'settled' ? c.status.toUpperCase() : 'VOTING CLOSED') : isAdminFrozen ? 'ADMIN FROZEN' : isAuditLocked ? 'AUDIT LOCKED' : votingState === 'upcoming' ? 'SCHEDULED' : votingState === 'paused' ? 'VOTING PAUSED' : c.status.toUpperCase();

                      return (
                        <tr key={c.id} className="hover:bg-gray-50">
                          <td className="p-3">
                            <span className="font-bold text-gray-900 block">{c.title}</span>
                            <span className="text-[10px] text-gray-400 font-mono">ID: {c.id}</span>
                          </td>
                          <td className="p-3 font-medium text-gray-800">{c.organizerName}</td>
                          <td className="p-3 text-gray-600">{c.category}</td>
                          <td className="p-3">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              votingState === 'open'
                                ? 'bg-emerald-100 text-emerald-800'
                                : votingState === 'upcoming'
                                ? 'bg-blue-100 text-blue-800'
                                : votingState === 'paused'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-gray-100 text-gray-800'
                            }`}>
                              {displayedStatus}
                            </span>
                          </td>
                          <td className="p-3 font-bold text-gray-900">GHS {gmv.toFixed(2)}</td>
                          <td className="p-3 space-x-2 whitespace-nowrap">
                            <button
                              onClick={() => onSelectContestForPreview(c.id)}
                              className="text-amber-700 hover:text-amber-800 font-semibold"
                            >
                              Preview
                            </button>
                            {(c.status === 'active' || c.status === 'paused') && !isAdminFrozen && !isAuditLocked ? (
                              <button
                                onClick={() => handleFreezeContest(c.id)}
                                className="text-red-600 hover:text-red-700 font-semibold"
                              >
                                Freeze
                              </button>
                            ) : isAdminFrozen ? (
                              <button
                                onClick={() => handleUnfreezeContest(c.id)}
                                className="text-emerald-600 hover:text-emerald-700 font-semibold"
                              >
                                Unfreeze
                              </button>
                            ) : null}
                            {isAuditLocked ? (
                              <button
                                type="button"
                                onClick={() => void handleToggleAuditLock(c.id, true)}
                                title="Remove the audit lock. Any separate Admin freeze remains in effect."
                                className="text-indigo-700 hover:text-indigo-800 font-semibold"
                              >
                                Unlock Audit
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleToggleAuditLock(c.id, false)}
                                title="Pause voting and lock changes while an audit is underway."
                                className="text-slate-700 hover:text-slate-900 font-semibold"
                              >
                                Lock for Audit
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

          </div>
        )}

        {/* TAB 2: ANOMALIES */}
        {activeAdminTab === 'anomalies' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Fraud & Velocity Alerts</h2>
              <p className="text-xs text-slate-500 mt-0.5">Automated surveillance detecting abnormal voting bursts, suspicious IP clusters, or OTP velocity.</p>
            </div>

            {anomalies.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
                <p className="text-sm font-bold text-slate-900">No anomalies detected</p>
                <p className="text-xs text-slate-500">All voting velocity patterns are within normal statistical boundaries.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {anomalies.map((a) => (
                  <div
                    key={a.id}
                    className={`p-4 sm:p-5 rounded-2xl border ${
                      a.resolved
                        ? 'bg-slate-50 border-slate-200 opacity-75'
                        : 'bg-amber-50/60 border-amber-300'
                    } space-y-3`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            a.severity === 'high' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {a.severity.toUpperCase()} SEVERITY
                          </span>
                          <span className="text-xs font-bold text-slate-900">{a.nomineeName || 'Contestant alert'}</span>
                        </div>
                        <p className="text-xs text-slate-700 mt-1.5">{a.reason}</p>
                      </div>

                      <span className="text-[11px] text-slate-500 font-mono">
                        {new Date(a.detectedAt || Date.now()).toLocaleTimeString('en-GB')}
                      </span>
                    </div>

                    {!a.resolved ? (
                      <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
                        <input
                          type="text"
                          placeholder="Add investigation resolution note..."
                          value={selectedAnomalyId === a.id ? anomalyResolutionNote : ''}
                          onChange={(e) => {
                            setSelectedAnomalyId(a.id);
                            setAnomalyResolutionNote(e.target.value);
                          }}
                          className="min-h-[44px] flex-1 px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-amber-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleResolveAnomaly(a.id)}
                          disabled={selectedAnomalyId !== a.id || !anomalyResolutionNote.trim()}
                          className="min-h-[44px] px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-xs rounded-xl shadow-2xs inline-flex items-center justify-center active:scale-98"
                        >
                          Mark Resolved
                        </button>
                      </div>
                    ) : (
                      <div className="text-xs text-emerald-800 bg-emerald-50 p-2.5 rounded-xl border border-emerald-200">
                        <strong>Resolved:</strong> {a.actionTaken || 'Verified legitimate activity.'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: REVIEW QUEUE */}
        {activeAdminTab === 'review' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Pending Contest Review Queue</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Content Moderation: Review organizer contest titles, flyers, descriptions, and code prefixes before approving them live to voters.
              </p>
            </div>

            {pendingContests.length === 0 ? (
              <div className="text-center py-12 bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto" />
                <h3 className="text-sm font-bold text-slate-900">Review Queue Empty</h3>
                <p className="text-xs text-slate-500">All published contests have been reviewed and approved.</p>
              </div>
            ) : (
              <div className="space-y-6">
                {pendingContests.map((c) => (
                  <div key={c.id} className="p-4 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                    <div className="flex flex-col md:flex-row md:items-start gap-4">
                      {/* Banner Flyer in 4:5 Ratio */}
                      <div className="w-full sm:w-36 md:w-40 aspect-[4/5] rounded-xl bg-slate-200 border border-slate-300 overflow-hidden shrink-0 relative shadow-2xs">
                        <img src={c.bannerUrl} alt={c.title} className="w-full h-full object-cover" />
                      </div>

                      <div className="flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                            c.contestType === 'free' || c.pricePerVote === null ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {c.contestType === 'free' || c.pricePerVote === null ? '100% Free Voting' : `Paid (GHS ${c.pricePerVote.toFixed(2)}/vote)`}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-bold">
                            Prefix: {c.codePrefix || 'N/A'}
                          </span>
                          <span className="text-xs font-semibold text-slate-500">{c.category}</span>
                        </div>

                        <h3 className="text-base font-bold text-slate-900">{c.title}</h3>
                        <p className="text-xs text-slate-700 leading-relaxed line-clamp-2">{c.description}</p>
                        <p className="text-xs text-slate-500">Organizer: <strong className="text-slate-900">{c.organizerName}</strong></p>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        <input
                          type="text"
                          placeholder="Reason if rejecting..."
                          value={rejectReasonInput[c.id] || ''}
                          onChange={(e) => setRejectReasonInput({ ...rejectReasonInput, [c.id]: e.target.value })}
                          className="min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs w-full sm:w-64 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                        />
                        <button
                          onClick={() => handleRejectContest(c.id)}
                          className="min-h-[44px] px-4 py-2 bg-red-100 hover:bg-red-200 text-red-700 font-semibold text-xs rounded-xl transition-colors shrink-0 inline-flex items-center justify-center active:scale-98"
                        >
                          Reject
                        </button>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                        <button
                          onClick={() => onSelectContestForPreview(c.id)}
                          className="min-h-[44px] px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold text-xs rounded-xl transition-colors inline-flex items-center justify-center active:scale-98"
                        >
                          Preview Contest
                        </button>
                        <button
                          onClick={() => handleApproveContest(c.id)}
                          title="Publishes the contest; voting follows its scheduled start and end times and remains subject to admin locks."
                          className="min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs rounded-xl shadow-2xs transition-colors inline-flex items-center justify-center gap-1.5 active:scale-98"
                        >
                          <CheckCircle2 className="w-4 h-4" /> Approve &amp; Publish
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: SYSTEM SETTINGS & MAINTENANCE MODE */}
        {activeAdminTab === 'settings' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Platform Controls &amp; Settings</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Adjust contest caps, configure payout-request availability, toggle maintenance mode, and review payment incidents.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              {/* Platform Commission Rate */}
              <div className="p-4 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700">
                    <Percent className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">RSS Platform Commission</h3>
                    <p className="text-xs text-slate-500">Percentage retained by RSS from completed paid-vote revenue.</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    aria-label="RSS platform commission percentage"
                    value={commissionRateInput}
                    onChange={(e) => setCommissionRateInput(e.target.value)}
                    onBlur={() => {
                      const percentage = Number(commissionRateInput);
                      if (commissionRateInput.trim() !== '' && Number.isFinite(percentage) && percentage >= 0 && percentage <= 100) {
                        void saveSystemSetting({ defaultCommissionRate: percentage / 100 });
                      } else {
                        setCommissionRateInput(String(Number(systemSettings.defaultCommissionRate ?? 0.10) * 100));
                      }
                    }}
                    className="w-28 min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  />
                  <span className="text-xs text-slate-600">Commission (%)</span>
                </div>
              </div>

              {/* Max Active Contests Cap Setting */}
              <div className="p-4 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-amber-100 text-amber-700">
                    <Trophy className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Max Active or Pending Contests per Organizer</h3>
                    <p className="text-xs text-slate-500">Platform-wide cap on simultaneous live contests per organizer account.</p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={activeLimitInput}
                    onChange={(e) => setActiveLimitInput(e.target.value)}
                    onBlur={() => {
                      const val = Number(activeLimitInput);
                      if (activeLimitInput.trim() !== '' && Number.isInteger(val) && val >= 1 && val <= 50) {
                        void saveSystemSetting({ maxActiveContestsPerOrganizer: val });
                      } else {
                        setActiveLimitInput(String(systemSettings.maxActiveContestsPerOrganizer ?? 4));
                      }
                    }}
                    className="w-24 min-h-[44px] px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                  />
                  <span className="text-xs text-slate-600">Active or Pending Contest Limit</span>
                </div>
              </div>

              {/* Paystack payout availability */}
              <div className="p-4 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Organizer Payout Requests</h3>
                    <p className="text-xs text-slate-500">Controls whether organizers can submit payout requests. Enabling this does not initiate a transfer.</p>
                  </div>
                  <button type="button" onClick={() => void handleTogglePaystackPayouts()} className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold ${systemSettings.paystackPayoutsEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}`}>
                    {systemSettings.paystackPayoutsEnabled ? 'Requests Enabled' : 'Requests Disabled'}
                  </button>
                </div>
                <p className="text-xs text-slate-500">Transfers remain subject to the 48-hour dispute window, eligibility checks, audit/freeze controls, admin authorization and Paystack confirmation.</p>
              </div>

              {/* Maintenance Mode Kill Switch */}
              <div className="p-4 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className={`p-2 rounded-xl ${systemSettings.maintenanceMode ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      <Lock className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">Platform Maintenance Kill Switch</h3>
                      <p className="text-xs text-slate-500">Locks public site and displays maintenance notice.</p>
                    </div>
                  </div>

                  <button
                    onClick={() => { void handleToggleMaintenance(); }}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-2xs inline-flex items-center justify-center active:scale-98 ${
                      systemSettings.maintenanceMode
                        ? 'bg-red-600 text-white hover:bg-red-700'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                    }`}
                  >
                    {systemSettings.maintenanceMode ? 'MAINTENANCE ACTIVE' : 'SYSTEMS NORMAL'}
                  </button>
                </div>

                <p className="text-xs text-slate-600 bg-white p-3 rounded-xl border border-slate-200">
                  Status: {systemSettings.maintenanceMode ? (
                    <strong className="text-red-700">ENABLED — Public site displays maintenance screen. Admin panel remains accessible.</strong>
                  ) : (
                    <strong className="text-emerald-700">DISABLED — Public site is fully operational for voters &amp; organizers.</strong>
                  )}
                </p>
              </div>
            </div>

            {/* Manual Payment Reconciliation Tool */}
            <div className="p-4 sm:p-6 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-4">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-5 h-5 text-amber-700" />
                <h3 className="text-sm font-bold text-amber-950">Paystack Transaction Reconciliation Tool</h3>
              </div>
              <p className="text-xs text-amber-900 leading-relaxed">
                If a voter reports a payment issue, reconciliation must verify the reference against Paystack on the server before any votes can be credited. The standard checkout callback uses an active server-side Paystack verification endpoint. This separate admin reconciliation shortcut remains disabled until a dedicated, audited admin workflow is implemented.
              </p>

              <form onSubmit={handleManualReconcile} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  placeholder="Payment reference (admin reconciliation disabled)"
                  value={reconcileTxId}
                  onChange={(e) => setReconcileTxId(e.target.value)}
                  className="min-h-[44px] flex-1 px-4 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono focus:ring-2 focus:ring-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 bg-slate-300 text-slate-600 font-bold text-xs rounded-xl shadow-2xs inline-flex items-center justify-center cursor-not-allowed"
                  disabled
                >
                  Admin Reconciliation Disabled
                </button>
              </form>

              {reconcileMsg && (
                <div className={`p-3 rounded-xl text-xs font-medium ${
                  reconcileMsg.success ? 'bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-red-100 text-red-900 border border-red-300'
                }`}>
                  {reconcileMsg.message}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: PAYOUT REQUESTS & SETTLEMENTS */}
        {activeAdminTab === 'payouts' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-2xs">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Mobile Money Payout Requests</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review eligible organizer payouts to registered MTN, Telecel, and AT Money wallets through Paystack. Each request retains its recorded commission and net amount; final status requires provider confirmation.
                </p>
              </div>

              {/* Status Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth flex-nowrap py-1">
                {(['all', 'pending', 'processing', 'paid', 'held'] as const).map((filter) => {
                  const count = filter === 'all' 
                    ? payoutRequests.length 
                    : payoutRequests.filter((p) => p.status === filter).length;

                  return (
                    <button
                      key={filter}
                      onClick={() => setPayoutFilter(filter)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center justify-center gap-1.5 ${
                        payoutFilter === filter
                          ? 'bg-amber-500 text-white shadow-2xs'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      <span className="capitalize">{filter}</span>
                      <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                        payoutFilter === filter ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-800'
                      }`}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Payout Summary Metrics */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Total Gross GMV</span>
                <p className="text-xl sm:text-2xl font-bold text-slate-900">GHS {totalPlatformPaidGmv.toFixed(2)}</p>
                <p className="text-[11px] text-slate-500 truncate">From all completed votes</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">RSS Commission</span>
                <p className="text-xl sm:text-2xl font-bold text-amber-600">GHS {totalRssCommissionGhs.toFixed(2)}</p>
                <p className="text-[11px] text-slate-500 truncate">Platform revenue</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Total Disbursed</span>
                <p className="text-xl sm:text-2xl font-bold text-emerald-600">GHS {totalDisbursedGhs.toFixed(2)}</p>
                <p className="text-[11px] text-slate-500 truncate">Completed transfers</p>
              </div>

              <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Pending Escrow</span>
                <p className="text-xl sm:text-2xl font-bold text-amber-700">GHS {totalPendingPayoutsGhs.toFixed(2)}</p>
                <p className="text-[11px] text-slate-500 truncate">{pendingPayouts.length} request(s) awaiting</p>
              </div>
            </div>

            {/* Payout Requests List */}
            <div className="space-y-4">
              {payoutRequests
                .filter((p) => payoutFilter === 'all' || p.status === payoutFilter)
                .length === 0 ? (
                <div className="bg-white p-8 sm:p-10 rounded-2xl border border-slate-200 text-center space-y-2">
                  <DollarSign className="w-10 h-10 text-slate-300 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700">No payout requests in this filter</p>
                  <p className="text-xs text-slate-400">
                    Organizers can request a payout after voting closes. Requests remain subject to eligibility checks and review.
                  </p>
                </div>
              ) : (
                payoutRequests
                  .filter((p) => payoutFilter === 'all' || p.status === payoutFilter)
                  .map((payout) => {
                    const contest = contests.find((c) => c.id === payout.contestId);
                    const organizer = organizers.find((o) => o.id === payout.organizerId);
                    const payoutCommissionRate = payout.grossRevenueGhs > 0 ? payout.rssFeeGhs / payout.grossRevenueGhs : commissionRate;

                    return (
                      <div
                        key={payout.id}
                        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4"
                      >
                        {/* Header row */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-base font-bold text-slate-900">{payout.contestTitle}</h3>
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                                payout.status === 'paid'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : payout.status === 'processing'
                                  ? 'bg-blue-100 text-blue-800'
                                  : payout.status === 'held'
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}>
                                {payout.status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              Organizer: <strong className="text-slate-800">{payout.organizerName}</strong> • Requested on {new Date(payout.requestedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            {contest && (
                              <button
                                onClick={() => onSelectContestForPreview(contest.id)}
                                className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-1 transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" /> View Contest
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Breakdown and Wallet Info Grid */}
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 sm:p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
                          <div>
                            <span className="text-slate-500 block text-[11px]">Gross GMV:</span>
                            <span className="font-mono font-bold text-slate-900 text-sm">GHS {payout.grossRevenueGhs.toFixed(2)}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[11px]">RSS Fee ({(payoutCommissionRate * 100).toFixed(1)}%):</span>
                            <span className="font-mono font-bold text-slate-700 text-sm">GHS {payout.rssFeeGhs.toFixed(2)}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[11px]">Net Payout ({((1 - payoutCommissionRate) * 100).toFixed(1)}%):</span>
                            <span className="font-mono font-bold text-emerald-600 text-sm sm:text-base">GHS {payout.netPayoutGhs.toFixed(2)}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[11px]">Destination Wallet:</span>
                            <span className="font-bold text-slate-900 flex items-center gap-1 mt-0.5 truncate">
                              <Smartphone className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              {payout.momoNetwork} • {payout.momoNumber}
                            </span>
                          </div>
                        </div>

                        {/* Payout Details & Controls */}
                        <div className="space-y-3 pt-1">
                          {payout.status === 'paid' ? (
                            <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-900">
                              <div className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>
                                  Disbursed on {payout.processedAt ? new Date(payout.processedAt).toLocaleDateString('en-GB') : 'Recently'} • MoMo Ref: <strong className="font-mono">{payout.momoTransactionRef || 'N/A'}</strong>
                                </span>
                              </div>
                              {payout.adminNotes && (
                                <span className="text-[11px] text-emerald-700 italic">Notes: {payout.adminNotes}</span>
                              )}
                            </div>
                          ) : (
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3">
                              <div className="flex-1 flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  placeholder="Internal admin note (optional)"
                                  value={payoutNoteInputs[payout.id] || payout.adminNotes || ''}
                                  onChange={(e) =>
                                    setPayoutNoteInputs((prev) => ({ ...prev, [payout.id]: e.target.value }))
                                  }
                                  className="min-h-[44px] flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-amber-500"
                                />
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {payout.status === 'pending' && (
                                  <button
                                    onClick={() => handleUpdatePayout(payout.id, 'processing')}
                                    disabled={!systemSettings.paystackPayoutsEnabled}
                                    title={!systemSettings.paystackPayoutsEnabled ? 'Payout requests are disabled in platform settings.' : 'Authorize a real Paystack transfer after verifying the payout details.'}
                                    className="min-h-[44px] px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center active:scale-98"
                                  >
                                    Authorize & Send MoMo
                                  </button>
                                )}

                                {payout.status === 'pending' && (
                                  <button
                                    onClick={async () => {
                                      if (!window.confirm('Run an isolated GH₵1 Paystack TEST transfer using test credentials only? This does not authorize or change the organizer payout and cannot send real money.')) return;
                                      try {
                                        const result = await store.testPaystackPayout(payout.id);
                                        window.alert('TEST MODE RESULT\n' + result.message + '\nReference: ' + (result.reference || 'not returned') + '\nProvider status: ' + (result.providerStatus || 'unknown'));
                                      } catch (error: any) {
                                        window.alert('Paystack test failed: ' + (error?.message || 'Unknown test error'));
                                      }
                                    }}
                                    className="min-h-[44px] px-3.5 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center active:scale-98"
                                    title="Runs a separate GH₵1 test transfer using the Paystack test key. Does not alter this payout request."
                                  >
                                    Test Paystack (GH₵1)
                                  </button>
                                )}

                                {payout.status === 'processing' && (
                                  <span className="min-h-[44px] px-3.5 py-2 bg-blue-50 text-blue-700 border border-blue-200 font-semibold rounded-xl text-xs inline-flex items-center">
                                    Awaiting Paystack confirmation
                                  </span>
                                )}

                                {payout.status === 'pending' ? (
                                  <button
                                    onClick={() => handleUpdatePayout(payout.id, 'held')}
                                    className="min-h-[44px] px-3.5 py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center active:scale-98"
                                  >
                                    Hold (Dispute)
                                  </button>
                                ) : payout.status === 'held' ? (
                                  <button
                                    onClick={() => handleUpdatePayout(payout.id, 'pending')}
                                    className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition-colors inline-flex items-center justify-center active:scale-98"
                                  >
                                    Re-Open Review
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        )}

        {/* TAB 3: DISPUTES & ESCROW */}
        {activeAdminTab === 'disputes' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Escrow Holds & Dispute Control</h2>
              <p className="text-xs text-slate-500 mt-0.5">The 48-hour dispute-review window applies after voting closes. Payouts remain subject to eligibility checks, admin authorization and Paystack confirmation.</p>
            </div>

            <div className="divide-y divide-slate-100">
              {contests.map((c) => {
                const cTxs = transactions.filter((t) => t.contestId === c.id && t.status === 'success');
                const gmv = cTxs.reduce((sum, t) => sum + t.amountGhs, 0);
                const organizerPayout = cTxs.reduce((sum, transaction) => sum + Number(transaction.organizerRevenueGhs || 0), 0);

                return (
                  <div key={c.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{c.title}</h4>
                      <p className="text-xs text-slate-500">Organizer: {c.organizerName} • Net Escrow: <strong className="text-emerald-700">GHS {organizerPayout.toFixed(2)}</strong></p>
                    </div>

                    <p className="max-w-sm text-xs text-slate-500 sm:text-right">Payouts are managed in the Payout Requests queue. Contest suspension and audit locks are managed from contest controls. This panel does not mark transfers as paid.</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: ORGANIZERS & WALLETS */}
        {activeAdminTab === 'organizers' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Registered Organizers & MoMo Wallets</h2>
              <p className="text-xs text-slate-500 mt-0.5">Registered Mobile Money payout destinations across MTN, Telecel, and AT Money.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {organizers.map((org) => (
                <div key={org.id} className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900">{org.organizationName}</h4>
                    <span className="text-xs font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                      {org.status === 'approved' ? 'Approved' : org.status === 'suspended' ? 'Suspended' : 'Pending Review'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">Contact: {org.email} • {org.contactPhone}</p>
                  <div className="p-3 bg-white rounded-xl border border-slate-200 text-xs font-mono">
                    <span className="text-slate-400 block text-[10px] uppercase">MoMo Payout Wallet</span>
                    <span className="font-bold text-slate-900">{org.momoNetwork} MoMo: {org.momoNumber}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {org.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={async () => {
                          try { await store.updateOrganizerStatus(org.id, 'approved'); }
                          catch (error: any) { window.alert(error?.message || 'Could not approve organizer.'); }
                        }}
                        className="min-h-[40px] px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                      >
                        {org.status === 'suspended' ? 'Reinstate Organizer' : 'Approve Organizer'}
                      </button>
                    )}
                    {org.status === 'approved' && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm('Suspend this organizer and prevent further organizer activity?')) return;
                          try { await store.updateOrganizerStatus(org.id, 'suspended'); }
                          catch (error: any) { window.alert(error?.message || 'Could not suspend organizer.'); }
                        }}
                        className="min-h-[40px] px-3 py-2 rounded-lg bg-red-100 hover:bg-red-200 text-red-700 text-xs font-semibold"
                      >
                        Suspend Organizer
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 5: AUDIT LEDGER */}
        {activeAdminTab === 'audit' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-6">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Master Audit &amp; Verification Log</h2>
              <p className="text-xs text-slate-500 mt-0.5">Administrative actions recorded in the production audit log, including actor, target, and timestamp.</p>
            </div>

            <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Paid but not credited</h3>
                  <p className="text-xs text-slate-600 mt-0.5">Provider-confirmed payments that need admin attention. One visible entry per reference.</p>
                </div>
                <span className="text-xs font-bold rounded-full bg-amber-100 text-amber-900 px-2.5 py-1">
                  {paymentReviewGroups.length} pending
                </span>
              </div>

              {paymentReviewGroups.length === 0 ? (
                <p className="text-xs text-slate-600 py-2">No payment references are awaiting review.</p>
              ) : (
                <div className="space-y-2">
                  {paymentReviewGroups.slice(0, 100).map((group) => {
                    const latestDetails = group.latest.details || {};
                    const paidAt = typeof latestDetails.paidAt === 'string' ? latestDetails.paidAt : '';
                    const reason = group.reasons.join(' / ') || 'Payment requires manual review.';
                    const actionLabels = group.actions.map((action) =>
                      action === 'payment.paid_not_credited'
                        ? 'Paid but not credited'
                        : action === 'payment.webhook_review_required'
                          ? 'Webhook review required'
                          : action
                    );
                    return (
                      <div key={group.reference} className="bg-white border border-amber-100 rounded-lg p-3 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 break-all">{group.reference}</p>
                            <p className="text-[11px] text-slate-600 mt-1">{reason}</p>
                          </div>
                          <p className="text-[10px] text-slate-500 whitespace-nowrap">
                            {new Date(group.latest.createdAt).toLocaleString('en-GB')}
                          </p>
                        </div>
                        {paidAt && (
                          <p className="text-[11px] text-slate-600">Paystack paid at: {new Date(paidAt).toLocaleString('en-GB')}</p>
                        )}
                        <div className="flex flex-wrap gap-1.5">
                          {actionLabels.map((label) => (
                            <span key={label} className="text-[10px] font-semibold rounded-md bg-slate-100 text-slate-700 px-2 py-1">
                              {label}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
              <table className="w-full text-left text-xs min-w-[640px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="p-3">Action</th>
                    <th className="p-3">Target</th>
                    <th className="p-3">Target ID</th>
                    <th className="p-3">Details</th>
                    <th className="p-3">Actor ID</th>
                    <th className="p-3">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                  {auditLogs.slice(0, 100).map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50 align-top">
                      <td className="p-3 font-bold text-amber-700 whitespace-nowrap">{entry.action}</td>
                      <td className="p-3 font-sans text-slate-900">{entry.targetTable || '—'}</td>
                      <td className="p-3 text-slate-600 break-all">{entry.targetId || '—'}</td>
                      <td className="p-3 font-sans text-slate-700 whitespace-normal break-words max-w-xs">{entry.details ? JSON.stringify(entry.details) : '—'}</td>
                      <td className="p-3 text-slate-600 break-all">{entry.actorId || 'System'}</td>
                      <td className="p-3 text-slate-500 font-sans whitespace-nowrap">{new Date(entry.createdAt).toLocaleString('en-GB')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
