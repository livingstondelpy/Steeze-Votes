import { 
  Contest, 
  Nominee, 
  VoteRecord, 
  Transaction, 
  OrganizerTransaction,
  OrganizerAccount, 
  Anomaly, 
  MomoNetwork, 
  BundleTier, 
  PlatformSettings, 
  PayoutRequest, 
  PayoutStatus,
  AdminAuditLog
} from '../types';
import { supabase, isSupabaseConfigured } from './supabase';
import { formatRpcVoteError } from './rpcErrors';

const isProductionRuntime = () => (import.meta as any).env?.PROD === true;

// Simple deterministic hash for phone privacy and 1-free-vote enforcement
export function hashPhoneNumber(phone?: string): string {
  const clean = (phone || '').replace(/[^0-9]/g, '');
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    const char = clean.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0;
  }
  return `hash_${Math.abs(hash).toString(16)}`;
}

export function maskPhoneNumber(phone?: string): string {
  const clean = (phone || '').replace(/[^0-9]/g, '');
  if (clean.length >= 9) {
    const prefix = clean.slice(0, 3);
    const suffix = clean.slice(-3);
    return `+233 ${prefix} *** ${suffix}`;
  }
  return phone || '';
}

export function generateReceiptCode(): string {
  const randomNum = Math.floor(100000 + Math.random() * 900000);
  return `STZ-GH-${randomNum}`;
}

export { calculatePaystackFee } from './paystackFees';
import { calculatePaystackFee } from './paystackFees';

// No demo or seed records are bundled. Operational data is loaded from Supabase only.

// Local state container with localStorage persistence
class AppStore {
  organizers: OrganizerAccount[] = [];
  contests: Contest[] = [];
  nominees: Nominee[] = [];
  votes: VoteRecord[] = [];
  transactions: Transaction[] = [];
  anomalies: Anomaly[] = [];
  payoutRequests: PayoutRequest[] = [];
  auditLogs: AdminAuditLog[] = [];
  systemSettings: PlatformSettings = {
    maxActiveContestsPerOrganizer: 4,
    maintenanceMode: false,
    defaultCommissionRate: 0.10, // matches backend platform_settings.default_commission_rate
    paystackPayoutsEnabled: false,
  };
  lowDataMode: boolean = false;
  listeners: Set<() => void> = new Set();
  loadState: 'loading' | 'ready' | 'error' = 'loading';
  loadError: string | null = null;

  constructor() {
    this.loadLocalPreferences();
  }

  private async recordAdminAuditLog(
    action: string,
    targetTable: string | null,
    targetId: string | null = null,
    details: Record<string, unknown> = {},
  ): Promise<void> {
    if (!isSupabaseConfigured()) return;

    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      throw new Error('The change was saved, but its audit record could not be written because the Admin session could not be verified. Do not repeat the action; refresh the Admin Portal.');
    }

    const { data: entry, error: auditError } = await supabase
      .from('audit_logs')
      .insert({
        actor_id: authData.user.id,
        action,
        target_table: targetTable,
        target_id: targetId,
        details,
      })
      .select('*')
      .maybeSingle();

    if (auditError || !entry) {
      throw new Error(`The change was saved, but its audit record could not be written. Do not repeat the action; refresh the Admin Portal. ${auditError?.message || 'No audit entry was returned.'}`);
    }

    const auditEntry: AdminAuditLog = {
      id: entry.id,
      actorId: entry.actor_id || undefined,
      action: entry.action || action,
      targetTable: entry.target_table || undefined,
      targetId: entry.target_id || undefined,
      details: entry.details && typeof entry.details === 'object' ? entry.details : undefined,
      createdAt: entry.created_at || new Date().toISOString(),
    };
    this.auditLogs = [auditEntry, ...this.auditLogs.filter((item) => item.id !== auditEntry.id)].slice(0, 500);
    this.saveState();
    this.notify();
  }

  async initSupabaseSync() {
    await this.retryLoad();
    if (this.loadState === 'error') return;
    await Promise.all([this.fetchPlatformSettings(), this.fetchAdminOperationalData()]);
  }

  async retryLoad(): Promise<void> {
    this.loadState = 'loading';
    this.loadError = null;
    this.contests = [];
    this.nominees = [];
    this.notify();
    try {
      const results = await Promise.allSettled([
        this.fetchContestsFromSupabase(),
        this.fetchNomineesFromSupabase(),
      ]);
      const failedResult = results.find((result) => result.status === 'rejected');
      if (failedResult?.status === 'rejected') throw failedResult.reason;
      this.loadState = 'ready';
      this.loadError = null;
    } catch (err) {
      this.contests = [];
      this.nominees = [];
      this.loadState = 'error';
      this.loadError = err instanceof Error ? err.message : 'Could not load contests. Please try again.';
    }
    this.notify();
  }

  async fetchPlatformSettings(): Promise<void> {
    if (!isSupabaseConfigured()) return;
    try {
      // Production schema uses platform_settings with JSONB values.
      const { data, error } = await supabase.from('platform_settings').select('key, value');
      if (error) throw error;
      if (data) {
        data.forEach((row: any) => {
          const value = row.value;
          if (row.key === 'default_commission_rate' || row.key === 'rss_fee_percentage') {
            const parsed = typeof value === 'number' ? value : Number(value);
            if (Number.isFinite(parsed)) {
              this.systemSettings.defaultCommissionRate =
                row.key === 'rss_fee_percentage' && parsed > 1 ? parsed / 100 : parsed;
            }
          } else if (row.key === 'max_active_contests_per_organizer') {
            const parsed = Number(value);
            if (Number.isFinite(parsed) && parsed >= 1) {
              this.systemSettings.maxActiveContestsPerOrganizer = parsed;
            }
          } else if (row.key === 'paystack_payouts_enabled') {
            this.systemSettings.paystackPayoutsEnabled = value === true || value === 'true';
          } else if (row.key === 'maintenance_mode' || row.key === 'platform_live') {
            const enabled = value === true || value === 'true';
            this.systemSettings.maintenanceMode = row.key === 'platform_live' ? !enabled : enabled;
          }
        });
        this.notify();
      }
    } catch (err) {
      console.warn('Failed to load platform_settings from Supabase:', err);
    }
  }

  async fetchAdminOperationalData(): Promise<void> {
    if (!isSupabaseConfigured()) return;

    const results = await Promise.allSettled([
      supabase.from('organizers').select('*').order('created_at', { ascending: false }).limit(500),
      supabase.from('transactions').select('*, contests(title), nominees(name)').order('created_at', { ascending: false }).limit(1000),
      supabase.from('payout_requests').select('*, contests(title), organizers(organization_name)').order('requested_at', { ascending: false }).limit(500),
      supabase.from('anomalies').select('*, contests(title), nominees(name)').order('created_at', { ascending: false }).limit(500),
      supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(500),
    ]);

    const [orgResult, txResult, payoutResult, anomalyResult, auditResult] = results;
    if (orgResult.status === 'fulfilled' && !orgResult.value.error && orgResult.value.data) {
      this.organizers = orgResult.value.data.map((o: any): OrganizerAccount => ({
        id: o.id,
        email: o.email || '',
        organizationName: o.organization_name || 'Organizer',
        contactPhone: o.contact_phone || '',
        momoNumber: o.momo_number || '',
        momoNetwork: o.momo_network || 'MTN',
        status: o.status || 'pending',
        profilePictureUrl: o.profile_picture_url || undefined,
        bio: o.bio || undefined,
        createdAt: o.created_at || new Date().toISOString(),
      }));
    } else if (orgResult.status === 'rejected' || (orgResult.status === 'fulfilled' && orgResult.value.error)) {
      console.warn('Admin organizer sync failed:', orgResult.status === 'rejected' ? orgResult.reason : orgResult.value.error);
    }

    if (txResult.status === 'fulfilled' && !txResult.value.error && txResult.value.data) {
      this.transactions = txResult.value.data.map((t: any): Transaction => ({
        id: t.id,
        reference: t.reference || t.paystack_reference || t.receipt_code || t.id,
        contestId: t.contest_id,
        nomineeId: t.nominee_id,
        nomineeName: t.nominees?.name || undefined,
        voteCount: Number(t.vote_count || 0),
        amountGhs: Number(t.amount_ghs || 0),
        feeGhs: Number(t.fee_ghs || 0),
        totalChargedGhs: Number(t.total_charged_ghs || 0),
        organizerRevenueGhs: Number(t.organizer_revenue_ghs || 0),
        rssCommissionGhs: Number(t.rss_commission_ghs || 0),
        // Never load or expose encrypted/raw voter phone data in the admin UI model.
        momoNetwork: t.momo_network || 'MTN',
        status: t.status || 'pending',
        receiptCode: t.receipt_code || '',
        paystackReference: t.paystack_reference || undefined,
        createdAt: t.created_at || new Date().toISOString(),
      }));
    } else if (txResult.status === 'rejected' || (txResult.status === 'fulfilled' && txResult.value.error)) {
      console.warn('Admin transaction sync failed:', txResult.status === 'rejected' ? txResult.reason : txResult.value.error);
    }

    if (payoutResult.status === 'fulfilled' && !payoutResult.value.error && payoutResult.value.data) {
      this.payoutRequests = payoutResult.value.data.map((p: any): PayoutRequest => ({
        id: p.id,
        contestId: p.contest_id,
        contestTitle: p.contests?.title || 'Contest',
        organizerId: p.organizer_id,
        organizerName: p.organizers?.organization_name || 'Organizer',
        momoNetwork: p.momo_network || 'MTN',
        momoNumber: p.momo_number || '',
        grossRevenueGhs: Number(p.gross_revenue_ghs || 0),
        rssFeeGhs: Number(p.rss_fee_ghs || 0),
        netPayoutGhs: Number(p.net_payout_ghs || 0),
        status: p.status || 'pending',
        momoTransactionRef: p.momo_transaction_ref || undefined,
        requestedAt: p.requested_at || new Date().toISOString(),
        processedAt: p.processed_at || undefined,
        adminNotes: p.admin_notes || undefined,
      }));
    } else if (payoutResult.status === 'rejected' || (payoutResult.status === 'fulfilled' && payoutResult.value.error)) {
      console.warn('Admin payout sync failed:', payoutResult.status === 'rejected' ? payoutResult.reason : payoutResult.value.error);
    }

    if (anomalyResult.status === 'fulfilled' && !anomalyResult.value.error && anomalyResult.value.data) {
      this.anomalies = anomalyResult.value.data.map((a: any): Anomaly => ({
        id: a.id,
        contestId: a.contest_id,
        contestTitle: a.contests?.title || undefined,
        nomineeId: a.nominee_id || undefined,
        nomineeName: a.nominees?.name || undefined,
        reason: a.reason || 'Flagged for review',
        severity: a.severity || 'medium',
        detectedAt: a.created_at || new Date().toISOString(),
        resolved: Boolean(a.reviewed),
        actionTaken: a.admin_notes || undefined,
      }));
    } else if (anomalyResult.status === 'rejected' || (anomalyResult.status === 'fulfilled' && anomalyResult.value.error)) {
      console.warn('Admin anomaly sync failed:', anomalyResult.status === 'rejected' ? anomalyResult.reason : anomalyResult.value.error);
    }

    if (auditResult.status === 'fulfilled' && !auditResult.value.error && auditResult.value.data) {
      this.auditLogs = auditResult.value.data.map((entry: any): AdminAuditLog => ({
        id: entry.id,
        actorId: entry.actor_id || undefined,
        action: entry.action || 'Admin action',
        targetTable: entry.target_table || undefined,
        targetId: entry.target_id || undefined,
        details: entry.details && typeof entry.details === 'object' ? entry.details : undefined,
        createdAt: entry.created_at || new Date().toISOString(),
      }));
    } else if (auditResult.status === 'rejected' || (auditResult.status === 'fulfilled' && auditResult.value.error)) {
      console.warn('Admin audit log sync failed:', auditResult.status === 'rejected' ? auditResult.reason : auditResult.value.error);
    }

    this.saveState();
    this.notify();
  }

  async fetchContestsFromSupabase(): Promise<void> {
    try {
      if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
      const { data, error } = await supabase
        .from('contests')
        .select('*, bundle_tiers(*), organizers(organization_name)')
        .order('banner_order', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      if (!data) throw new Error('No contest data was returned.');
      {
        this.contests = data.map((c: any) => ({
          id: c.id,
          slug: c.slug,
          organizerId: c.organizer_id,
          organizerName: c.organizers?.organization_name || 'Event Organizer',
          title: c.title,
          description: c.description || '',
          category: c.category || 'General',
          bannerUrl: c.banner_url || '',
          sponsorLogoUrl: c.sponsor_logo_url || '',
          sponsorName: c.sponsor_name || '',
          startDate: c.start_date,
          endDate: c.end_date,
          contestType: c.contest_type,
          codePrefix: c.code_prefix,
          pricePerVote: c.contest_type === 'free' ? null : (c.price_per_vote !== null ? Number(c.price_per_vote) : null),
          bundleTiers: (c.bundle_tiers || []).map((b: any) => ({
            id: b.id,
            contestId: b.contest_id,
            votes: b.votes,
            priceGhs: Number(b.price_ghs),
            originalPriceGhs: b.original_price_ghs ? Number(b.original_price_ghs) : undefined,
            discountPercentage: b.discount_percentage,
            badge: b.badge,
            popular: b.popular,
            label: b.label || `${b.votes} Votes`,
            createdAt: b.created_at,
          })),
          showPublic: c.show_public ?? true,
          showPublicResults: c.show_public_results ?? true,
          collectVoterContacts: c.collect_voter_contacts ?? false,
          status: c.status,
          escrowReleased: c.escrow_released ?? false,
          isLockedForAudit: c.is_locked_for_audit ?? false,
          adminFrozen: c.admin_frozen ?? false,
          payoutStatus: c.payout_status,
          termsAndConditions: c.terms_and_conditions,
          bannerOrder: c.banner_order,
          featured: c.featured,
          disputeDeadline: c.dispute_deadline,
          rejectionReason: c.rejection_reason,
          createdAt: c.created_at,
          updatedAt: c.updated_at,
        }));
        this.saveState();
      }
    } catch (err) {
      this.contests = [];
      this.loadState = 'error';
      this.loadError = err instanceof Error ? err.message : 'Could not load contests. Please try again.';
      this.notify();
      console.warn('Failed to load contests from Supabase:', err);
      throw err;
    }
  }

  async fetchNomineesFromSupabase(contestId?: string): Promise<void> {
    try {
      if (!isSupabaseConfigured()) throw new Error('Supabase is not configured.');
      let query = supabase.from('nominees').select('*');
      if (contestId) {
        query = query.eq('contest_id', contestId);
      }
      const { data, error } = await query;
      if (error) throw error;
      if (!data) throw new Error('No nominee data was returned.');
      {
        const mapped = data.map((n: any) => ({
          id: n.id,
          contestId: n.contest_id,
          name: n.name,
          stageName: n.stage_name || undefined,
          photoUrl: n.photo_url || '',
          bio: n.bio || '',
          votingCode: n.voting_code,
          nomineeCode: n.voting_code,
          category: n.category || 'General',
          status: n.status || 'active',
          voteCount: n.vote_count || 0,
          paidVoteCount: n.paid_vote_count || 0,
          freeVoteCount: n.free_vote_count || 0,
          totalAmountGhs: n.total_amount_ghs ? Number(n.total_amount_ghs) : undefined,
          createdAt: n.created_at,
        }));

        if (contestId) {
          this.nominees = [
            ...this.nominees.filter((item) => item.contestId !== contestId),
            ...mapped,
          ];
        } else {
          this.nominees = mapped;
        }
        this.saveState();
      }
    } catch (err) {
      this.nominees = [];
      this.loadState = 'error';
      this.loadError = err instanceof Error ? err.message : 'Could not load nominees. Please try again.';
      this.notify();
      console.warn('Failed to load nominees from Supabase:', err);
      throw err;
    }
  }

  /**
   * Fetch organizer transactions using the safe public.organizer_transactions_view (Excludes voter_phone)
   */
  async fetchOrganizerTransactions(contestId: string): Promise<OrganizerTransaction[]> {
    if (isSupabaseConfigured()) {
      try {
        const { data, error } = await supabase
          .from('organizer_transactions_view')
          .select('*')
          .eq('contest_id', contestId)
          .order('created_at', { ascending: false });

        if (!error && data) {
          return data.map((row: any) => ({
            id: row.id,
            contestId: row.contest_id,
            nomineeId: row.nominee_id,
            nomineeName: row.nominee_name,
            voteCount: row.vote_count,
            amountGhs: Number(row.amount_ghs),
            organizerRevenueGhs: Number(row.organizer_revenue_ghs),
            status: row.status,
            createdAt: row.created_at,
            reference: row.reference,
            receiptCode: row.receipt_code,
          }));
        }
      } catch (err) {
        console.warn('Failed to query organizer_transactions_view:', err);
      }
    }

    // Fallback: Return in-memory transactions stripped of voterPhone
    return this.transactions
      .filter((t) => t.contestId === contestId)
      .map((t) => ({
        id: t.id,
        contestId: t.contestId,
        nomineeId: t.nomineeId,
        nomineeName: t.nomineeName,
        voteCount: t.voteCount,
        amountGhs: t.amountGhs,
        organizerRevenueGhs: t.organizerRevenueGhs,
        status: t.status,
        createdAt: t.createdAt,
        reference: t.reference,
        receiptCode: t.receiptCode,
      }));
  }

  private loadLocalPreferences() {
    // Operational records are never restored from browser storage or seed fixtures.
    this.organizers = [];
    this.contests = [];
    this.nominees = [];
    this.votes = [];
    this.transactions = [];
    this.anomalies = [];
    this.payoutRequests = [];
    this.auditLogs = [];
    try {
      this.lowDataMode = localStorage.getItem('steeze_low_data') === 'true';
      // Production settings and operational records must come from Supabase, never stale browser storage.
      if (!isProductionRuntime()) {
        const savedSettings = localStorage.getItem('steeze_settings');
        if (savedSettings) this.systemSettings = { ...this.systemSettings, ...JSON.parse(savedSettings) };
      }
      // Remove legacy demo data previously persisted in this browser.
      [
        'steeze_organizers', 'steeze_contests', 'steeze_nominees', 'steeze_votes',
        'steeze_transactions', 'steeze_anomalies', 'steeze_payout_requests'
      ].forEach((key) => localStorage.removeItem(key));
    } catch {
      this.organizers = [];
      this.contests = [];
      this.nominees = [];
      this.votes = [];
      this.transactions = [];
      this.anomalies = [];
      this.payoutRequests = [];
      this.auditLogs = [];
    }
  }

  private saveState() {
    try {
      // Operational data can include voter contact information and financial records.
      // Persist it only in development/demo mode; production is Supabase-backed.
      if (!isProductionRuntime()) {
        localStorage.setItem('steeze_organizers', JSON.stringify(this.organizers));
        localStorage.setItem('steeze_contests', JSON.stringify(this.contests));
        localStorage.setItem('steeze_nominees', JSON.stringify(this.nominees));
        localStorage.setItem('steeze_votes', JSON.stringify(this.votes));
        localStorage.setItem('steeze_transactions', JSON.stringify(this.transactions));
        localStorage.setItem('steeze_anomalies', JSON.stringify(this.anomalies));
        localStorage.setItem('steeze_payout_requests', JSON.stringify(this.payoutRequests));
        localStorage.setItem('steeze_settings', JSON.stringify(this.systemSettings));
      }
      localStorage.setItem('steeze_low_data', String(this.lowDataMode));
    } catch (e) {
      console.warn('Storage save failed:', e);
    }
    this.notify();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  setLowDataMode(val: boolean) {
    this.lowDataMode = val;
    this.saveState();
  }

  // All free-vote OTP work is performed by the trusted Edge Function.
  async sendOtp(phone: string, contestId: string): Promise<{ success: boolean; message: string; challengeId?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, message: 'Secure SMS verification is unavailable. Please try again later.' };
    }
    const { data, error } = await supabase.functions.invoke('free-vote-otp', {
      body: { action: 'request_free_vote_otp', phone, contestId },
    });
    if (error || !data?.success || !data?.challengeId) {
      return { success: false, message: data?.message || error?.message || 'Could not send a verification code.' };
    }
    return { success: true, message: data.message || 'Verification code sent.', challengeId: data.challengeId };
  }

  async verifyAndCastFreeVote(
    phone: string,
    contestId: string,
    nomineeId: string,
    otpCode: string,
    consentedMarketing: boolean,
    challengeId?: string
  ): Promise<{ success: boolean; message: string; receipt?: VoteRecord }> {
    if (!isSupabaseConfigured()) {
      return { success: false, message: 'Secure free voting is unavailable. No vote was recorded.' };
    }
    if (!challengeId) {
      return { success: false, message: 'Request a new verification code before voting.' };
    }
    const { data, error } = await supabase.functions.invoke('free-vote-otp', {
      body: { action: 'verify_free_vote_otp', phone, contestId, nomineeId, code: otpCode, challengeId },
    });
    if (error || !data?.success || !data?.receipt) {
      return { success: false, message: data?.message || error?.message || 'The free vote could not be verified.' };
    }

    const contest = this.contests.find((c) => c.id === contestId);
    const nominee = this.nominees.find((n) => n.id === nomineeId);
    const serverReceipt = data.receipt;
    const receipt: VoteRecord = {
      id: serverReceipt.receiptCode,
      contestId,
      contestTitle: contest?.title || 'Contest',
      nomineeId,
      nomineeName: nominee ? (nominee.stageName || nominee.name) : 'Contestant',
      voteType: 'free',
      voteCount: 1,
      voterPhoneHashed: '',
      voterPhoneMasked: maskPhoneNumber(phone),
      voterPhoneRaw: undefined,
      consentedMarketing: Boolean(consentedMarketing),
      receiptCode: serverReceipt.receiptCode,
      amountPaidGhs: 0,
      feeGhs: 0,
      createdAt: serverReceipt.createdAt || new Date().toISOString(),
    };
    return { success: true, message: data.message || 'Free vote recorded successfully.', receipt };
  }

  async processPaidVote(params: {
    contestId: string;
    nomineeId: string;
    voteCount: number;
    amountGhs: number;
    voterPhone: string;
    momoNetwork: MomoNetwork;
    consentedMarketing: boolean;
    paystackReference?: string;
  }): Promise<{ success: boolean; message: string; receipt?: VoteRecord; transaction?: Transaction }> {
    const { contestId, nomineeId, voteCount, amountGhs, voterPhone, momoNetwork, consentedMarketing, paystackReference } = params;
    if (isProductionRuntime() && !isSupabaseConfigured()) {
      return { success: false, message: 'Secure payment verification is unavailable. No votes were credited; please try again later and do not retry a payment that may already have completed.' };
    }
    const cleanPhone = (voterPhone || '').replace(/[^0-9]/g, '');

    const contest = this.contests.find((c) => c.id === contestId);
    const nominee = this.nominees.find((n) => n.id === nomineeId);

    if (!contest || !nominee) {
      return { success: false, message: 'Invalid contest or nominee.' };
    }

    if (contest.status !== 'active') {
      return { success: false, message: 'Voting is currently paused or has ended for this contest.' };
    }

    // Production paid votes must only be recorded after server-side Paystack verification.
    // Never create a successful transaction or increment tallies from browser-supplied values.
    if (isSupabaseConfigured()) {
      if (!paystackReference) {
        return { success: false, message: 'Payment reference is missing. No votes were credited.' };
      }
      const { data, error } = await supabase.functions.invoke('verify-paystack-vote', {
        body: { reference: paystackReference },
      });
      if (error || !data?.success) {
        return {
          success: false,
          message: data?.message || error?.message || 'Payment verification is not available. No votes were credited; please contact support before retrying.',
        };
      }
      const row = data.transaction;
      if (!row?.id || row.status !== 'success') {
        return { success: false, message: 'Payment was verified but the receipt is not yet available. Do not pay again; contact support.' };
      }
      const verifiedTx: Transaction = {
        id: row.id,
        reference: row.reference,
        contestId: row.contest_id,
        nomineeId: row.nominee_id,
        nomineeName: nominee.stageName || nominee.name,
        voteCount: Number(row.vote_count),
        amountGhs: Number(row.amount_ghs),
        feeGhs: Number(row.fee_ghs),
        totalChargedGhs: Number(row.total_charged_ghs),
        organizerRevenueGhs: Number(row.organizer_revenue_ghs),
        rssCommissionGhs: Number(row.rss_commission_ghs),
        voterPhone: cleanPhone,
        momoNetwork,
        status: 'success',
        receiptCode: row.receipt_code,
        paystackReference: row.paystack_reference,
        createdAt: new Date().toISOString(),
      };
      const verifiedVote: VoteRecord = {
        id: `vote-paid-${row.id}`,
        contestId,
        contestTitle: contest.title,
        nomineeId,
        nomineeName: nominee.stageName || nominee.name,
        voteType: 'paid',
        voteCount: verifiedTx.voteCount,
        voterPhoneHashed: hashPhoneNumber(cleanPhone),
        voterPhoneMasked: maskPhoneNumber(cleanPhone),
        voterPhoneRaw: consentedMarketing ? `+233${cleanPhone.slice(-9)}` : undefined,
        consentedMarketing,
        receiptCode: verifiedTx.receiptCode,
        transactionId: verifiedTx.id,
        amountPaidGhs: verifiedTx.amountGhs,
        feeGhs: verifiedTx.feeGhs,
        momoNetwork,
        createdAt: new Date().toISOString(),
      };
      if (!this.transactions.some((tx) => tx.paystackReference === paystackReference)) this.transactions.unshift(verifiedTx);
      if (!this.votes.some((vote) => vote.transactionId === verifiedTx.id)) this.votes.unshift(verifiedVote);
      nominee.voteCount = Math.max(nominee.voteCount || 0, Number(row.vote_count));
      nominee.paidVoteCount = Math.max(nominee.paidVoteCount || 0, Number(row.vote_count));
      this.saveState();
      this.notify();
      return {
        success: true,
        message: `${verifiedTx.voteCount} votes successfully verified and credited.`,
        transaction: verifiedTx,
        receipt: verifiedVote,
      };
    }

    const feeGhs = calculatePaystackFee(amountGhs);
    const totalCharged = +(amountGhs + feeGhs).toFixed(2);
    
    // Commission from platform_settings (default_commission_rate = 0.10)
    const commissionRate = this.systemSettings.defaultCommissionRate ?? 0.10;
    const rssCommission = +(amountGhs * commissionRate).toFixed(2);
    const organizerRevenue = +(amountGhs * (1 - commissionRate)).toFixed(2);

    const receiptCode = generateReceiptCode();
    const reference = paystackReference || `PAYSTACK-${receiptCode}-${Date.now()}`;

    // If Supabase is configured, call confirm_paystack_vote RPC
    if (isSupabaseConfigured()) {
      try {
        const { error: rpcError } = await supabase.rpc('confirm_paystack_vote', {
          p_paystack_reference: reference,
        });

        if (rpcError) {
          console.warn('confirm_paystack_vote RPC notice:', rpcError.message);
        }
      } catch (err) {
        console.warn('Supabase confirm_paystack_vote RPC execution warning:', err);
      }
    }

    const newTx: Transaction = {
      id: `tx-${Date.now()}`,
      reference,
      contestId,
      nomineeId,
      nomineeName: nominee.stageName || nominee.name,
      voteCount,
      amountGhs,
      feeGhs,
      totalChargedGhs: totalCharged,
      organizerRevenueGhs: organizerRevenue,
      rssCommissionGhs: rssCommission,
      voterPhone: cleanPhone,
      momoNetwork,
      status: 'success',
      receiptCode,
      paystackReference,
      createdAt: new Date().toISOString(),
    };

    const newVote: VoteRecord = {
      id: `vote-paid-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      contestId,
      contestTitle: contest.title,
      nomineeId,
      nomineeName: nominee.stageName || nominee.name,
      voteType: 'paid',
      voteCount,
      voterPhoneHashed: hashPhoneNumber(cleanPhone),
      voterPhoneMasked: maskPhoneNumber(cleanPhone),
      voterPhoneRaw: consentedMarketing ? `+233${cleanPhone.slice(-9)}` : undefined,
      consentedMarketing,
      receiptCode,
      transactionId: newTx.id,
      amountPaidGhs: amountGhs,
      feeGhs,
      momoNetwork,
      createdAt: new Date().toISOString(),
    };

    // Update Nominee tallies
    nominee.voteCount += voteCount;
    nominee.paidVoteCount += voteCount;
    nominee.totalAmountGhs = (nominee.totalAmountGhs || 0) + amountGhs;

    // Anomaly detection: check if > 3 bulk paid votes cast in last 60 seconds for same nominee
    const oneMinAgo = Date.now() - 60000;
    const recentVotesForNominee = this.votes.filter(
      (v) => v.nomineeId === nomineeId && v.voteType === 'paid' && new Date(v.createdAt).getTime() > oneMinAgo
    );
    if (recentVotesForNominee.length >= 3) {
      this.anomalies.unshift({
        id: `anom-${Date.now()}`,
        contestId,
        contestTitle: contest.title,
        nomineeId,
        nomineeName: nominee.stageName || nominee.name,
        reason: `Rapid vote burst: 4+ paid transactions in under 60 seconds on ${nominee.stageName || nominee.name}.`,
        severity: 'high',
        detectedAt: new Date().toISOString(),
        resolved: false,
      });
      newVote.flaggedAnomaly = true;
    }

    this.transactions.unshift(newTx);
    this.votes.unshift(newVote);
    this.saveState();

    return {
      success: true,
      message: `${voteCount} votes successfully cast for ${nominee.stageName || nominee.name}!`,
      receipt: newVote,
      transaction: newTx,
    };
  }

  // Voter "My Votes" search
  getVotesByPhone(phone: string, contestId?: string): VoteRecord[] {
    const cleanPhone = (phone || '').replace(/[^0-9]/g, '');
    const phoneHash = hashPhoneNumber(cleanPhone);
    return this.votes.filter((v) => {
      const matchesPhone = v.voterPhoneHashed === phoneHash;
      if (contestId) {
        return matchesPhone && v.contestId === contestId;
      }
      return matchesPhone;
    });
  }

  /**
   * Look up votes using RPC get_my_votes(p_phone) when Supabase is connected
   */
  async lookupVotesByPhoneOrReceipt(query: string): Promise<VoteRecord[]> {
    const cleanPhone = (query || '').replace(/[^0-9]/g, '');
    if (isSupabaseConfigured() && cleanPhone.length >= 9) {
      try {
        const fullPhone = cleanPhone.startsWith('233') ? `+${cleanPhone}` : `+233${cleanPhone.slice(-9)}`;
        const { data, error } = await supabase.rpc('get_my_votes', { p_phone: fullPhone });
        if (!error && Array.isArray(data) && data.length > 0) {
          return data.map((row: any) => ({
            id: row.id || `vote-rpc-${Date.now()}-${Math.random()}`,
            contestId: row.contest_id,
            contestTitle: row.contest_title || 'Contest',
            nomineeId: row.nominee_id,
            nomineeName: row.nominee_name || 'Contestant',
            voteType: row.vote_type || 'paid',
            voteCount: row.vote_count || 1,
            receiptCode: row.receipt_code || '',
            amountPaidGhs: Number(row.amount_ghs || 0),
            feeGhs: Number(row.fee_ghs || 0),
            createdAt: row.created_at || new Date().toISOString(),
          }));
        }
      } catch (err) {
        console.warn('get_my_votes RPC error:', err);
      }
    }

    // Local in-memory / localStorage fallback
    const cleanQuery = (query || '').trim().toUpperCase();
    const phoneHash = cleanPhone ? hashPhoneNumber(cleanPhone) : '';

    return this.votes.filter((v) => {
      if (v.receiptCode && v.receiptCode.toUpperCase().includes(cleanQuery)) return true;
      if (cleanPhone && (v.voterPhoneHashed === phoneHash || (v.voterPhoneRaw && v.voterPhoneRaw.includes(cleanPhone)))) return true;
      return false;
    });
  }

  // Organizer contest creation & management
  async createContest(contestData: Omit<Contest, 'id' | 'createdAt' | 'updatedAt' | 'escrowReleased'>): Promise<Contest> {
    if (!isSupabaseConfigured()) throw new Error('Contest creation requires the connected Supabase database.');

    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) throw new Error('Please sign in with your organizer account before creating a contest.');
    if (authData.user.id !== contestData.organizerId) throw new Error('The signed-in organizer does not match this contest owner.');

    const safePricePerVote = contestData.contestType === 'free' ? null : contestData.pricePerVote;
    const { data: row, error: contestError } = await supabase.from('contests').insert({
      slug: contestData.slug || undefined,
      organizer_id: authData.user.id,
      title: contestData.title,
      description: contestData.description || null,
      category: contestData.category || 'General',
      banner_url: contestData.bannerUrl || null,
      sponsor_logo_url: contestData.sponsorLogoUrl || null,
      sponsor_name: contestData.sponsorName || null,
      start_date: contestData.startDate,
      end_date: contestData.endDate,
      contest_type: contestData.contestType,
      code_prefix: contestData.codePrefix || 'STZ',
      price_per_vote: safePricePerVote,
      show_public: contestData.showPublic ?? true,
      show_public_results: contestData.showPublicResults ?? true,
      collect_voter_contacts: contestData.collectVoterContacts ?? false,
      status: contestData.status || 'pending_review',
      escrow_released: false,
      terms_and_conditions: contestData.termsAndConditions || null,
      banner_order: contestData.bannerOrder || 1,
      featured: contestData.featured || false,
    }).select('*').single();

    if (contestError || !row) {
      console.error('Failed to insert contest into Supabase:', contestError);
      throw new Error(contestError?.message || 'Contest could not be saved to the database.');
    }

    let savedBundles: any[] = [];
    if (contestData.contestType === 'paid' && contestData.bundleTiers?.length) {
      const bundleRows = contestData.bundleTiers.map((b) => ({
        contest_id: row.id, votes: b.votes, price_ghs: b.priceGhs,
        original_price_ghs: b.originalPriceGhs ?? null,
        discount_percentage: b.discountPercentage ?? 0, badge: b.badge || null,
        popular: b.popular || false, label: b.label || `${b.votes} Votes`,
      }));
      const { data, error } = await supabase.from('bundle_tiers').insert(bundleRows).select('*');
      if (error) {
        console.error('Failed to save vote bundles:', error);
        throw new Error(`Contest was saved, but its vote bundles could not be saved: ${error.message}`);
      }
      savedBundles = data || [];
    }

    const newContest: Contest = {
      ...contestData, id: row.id, slug: row.slug || contestData.slug,
      organizerId: row.organizer_id, title: row.title, description: row.description || '',
      category: row.category, bannerUrl: row.banner_url || '',
      sponsorLogoUrl: row.sponsor_logo_url || '', sponsorName: row.sponsor_name || '',
      startDate: row.start_date, endDate: row.end_date, contestType: row.contest_type,
      codePrefix: row.code_prefix,
      pricePerVote: row.contest_type === 'free' || row.price_per_vote == null ? null : Number(row.price_per_vote),
      bundleTiers: savedBundles.map((b: any) => ({
        id: b.id, contestId: b.contest_id, votes: b.votes, priceGhs: Number(b.price_ghs),
        originalPriceGhs: b.original_price_ghs == null ? undefined : Number(b.original_price_ghs),
        discountPercentage: b.discount_percentage, badge: b.badge, popular: b.popular,
        label: b.label || `${b.votes} Votes`, createdAt: b.created_at,
      })),
      showPublic: row.show_public, showPublicResults: row.show_public_results,
      collectVoterContacts: row.collect_voter_contacts, status: row.status,
      escrowReleased: row.escrow_released,
      isLockedForAudit: row.is_locked_for_audit ?? false,
      adminFrozen: row.admin_frozen ?? false,
      payoutStatus: row.payout_status,
      featured: row.featured,
      bannerOrder: row.banner_order,
      disputeDeadline: row.dispute_deadline,
      rejectionReason: row.rejection_reason,
      createdAt: row.created_at, updatedAt: row.updated_at,
    };
    this.contests = [newContest, ...this.contests.filter((c) => c.id !== newContest.id)];
    this.saveState();
    this.notify();
    return newContest;
  }

  async updateContest(contestId: string, updates: Partial<Contest>) {
    if (isProductionRuntime() && !isSupabaseConfigured()) {
      throw new Error('Database configuration is required to update contests.');
    }
    if (isSupabaseConfigured()) {
      const dbUpdates: Record<string, unknown> = {};
      if (updates.title !== undefined) dbUpdates.title = updates.title;
      if (updates.description !== undefined) dbUpdates.description = updates.description;
      if (updates.status !== undefined) dbUpdates.status = updates.status;
      if (updates.showPublic !== undefined) dbUpdates.show_public = updates.showPublic;
      if (updates.showPublicResults !== undefined) dbUpdates.show_public_results = updates.showPublicResults;
      if (updates.isLockedForAudit !== undefined) dbUpdates.is_locked_for_audit = updates.isLockedForAudit;
      if (updates.adminFrozen !== undefined) dbUpdates.admin_frozen = updates.adminFrozen;
      if (updates.escrowReleased !== undefined) dbUpdates.escrow_released = updates.escrowReleased;
      if (updates.payoutStatus !== undefined) dbUpdates.payout_status = updates.payoutStatus;
      if (updates.termsAndConditions !== undefined) dbUpdates.terms_and_conditions = updates.termsAndConditions;
      if (updates.bannerOrder !== undefined) dbUpdates.banner_order = updates.bannerOrder;
      if (updates.featured !== undefined) dbUpdates.featured = updates.featured;
      if (Object.prototype.hasOwnProperty.call(updates, 'rejectionReason')) dbUpdates.rejection_reason = updates.rejectionReason ?? null;

      if (Object.keys(dbUpdates).length > 0) {
        const { data, error } = await supabase.from('contests').update(dbUpdates).eq('id', contestId).select('id').maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Contest update was not saved. Check admin permissions and refresh the page.');
      }
    }

    this.contests = this.contests.map((c) =>
      c.id === contestId ? { ...c, ...updates, updatedAt: new Date().toISOString() } : c
    );
    this.saveState();
    this.notify();
  }

  async addNominee(
    contestId: string,
    nomineeData: Omit<Nominee, 'id' | 'contestId' | 'voteCount' | 'paidVoteCount' | 'freeVoteCount' | 'createdAt'>
  ): Promise<Nominee> {
    if (!isSupabaseConfigured()) throw new Error('Adding nominees requires the connected Supabase database.');
    const votingCode = nomineeData.votingCode || nomineeData.nomineeCode || `NOM-${Math.floor(100 + Math.random() * 900)}`;
    const { data: row, error } = await supabase.from('nominees').insert({
      contest_id: contestId, name: nomineeData.name, stage_name: nomineeData.stageName || null,
      photo_url: nomineeData.photoUrl || null, bio: nomineeData.bio || null,
      voting_code: votingCode, category: nomineeData.category || 'General',
      status: nomineeData.status || 'active',
    }).select('*').single();
    if (error || !row) {
      console.error('Failed to save nominee to Supabase:', error);
      throw new Error(error?.message || 'Nominee could not be saved to the database.');
    }
    const newNominee: Nominee = {
      ...nomineeData, id: row.id, contestId: row.contest_id,
      votingCode: row.voting_code, nomineeCode: row.voting_code,
      category: row.category || 'General', status: row.status || 'active',
      voteCount: Number(row.vote_count || 0), paidVoteCount: Number(row.paid_vote_count || 0),
      freeVoteCount: Number(row.free_vote_count || 0), totalAmountGhs: Number(row.total_amount_ghs || 0),
      createdAt: row.created_at,
    };
    this.nominees = [...this.nominees.filter((n) => n.id !== newNominee.id), newNominee];
    this.saveState();
    this.notify();
    return newNominee;
  }

  async deleteNominee(nomineeId: string): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Deleting contestants requires the connected Supabase database.');
    const { data, error } = await supabase.from('nominees').delete().eq('id', nomineeId).select('id').maybeSingle();
    if (error) throw new Error(error.message || 'Contestant could not be deleted.');
    if (!data) throw new Error('Contestant was not deleted. Confirm you manage this contest and try again.');
    this.nominees = this.nominees.filter((n) => n.id !== nomineeId);
    this.saveState();
    this.notify();
  }

  // Admin Settings & Content Moderation
  async updateSystemSettings(updates: Partial<PlatformSettings>): Promise<void> {
    if (isProductionRuntime() && !isSupabaseConfigured()) {
      throw new Error('Database configuration is required to save platform settings.');
    }
    if (isSupabaseConfigured()) {
      // One security-definer RPC applies all requested setting changes in a single
      // transaction. The cap and every organizer's enforced limit cannot partially save.
      const settingValues: Record<string, unknown> = {};
      if (updates.defaultCommissionRate !== undefined) {
        settingValues.default_commission_rate = updates.defaultCommissionRate;
      }
      if (updates.maxActiveContestsPerOrganizer !== undefined) {
        settingValues.max_active_contests_per_organizer = updates.maxActiveContestsPerOrganizer;
      }
      if (updates.paystackPayoutsEnabled !== undefined) {
        settingValues.paystack_payouts_enabled = updates.paystackPayoutsEnabled;
      }
      if (updates.maintenanceMode !== undefined) {
        settingValues.maintenance_mode = updates.maintenanceMode;
      }

      if (Object.keys(settingValues).length > 0) {
        const { error } = await supabase.rpc('admin_update_platform_settings', {
          p_updates: settingValues,
        });
        if (error) {
          throw new Error(error.message || 'Could not save platform settings. No changes were applied.');
        }
      }
    }

    // Do not update local state until the database transaction has succeeded.
    this.systemSettings = { ...this.systemSettings, ...updates };
    this.saveState();
    this.notify();

    const changedSettings: Record<string, unknown> = {};
    if (updates.defaultCommissionRate !== undefined) changedSettings.default_commission_rate = updates.defaultCommissionRate;
    if (updates.maxActiveContestsPerOrganizer !== undefined) changedSettings.max_active_contests_per_organizer = updates.maxActiveContestsPerOrganizer;
    if (updates.paystackPayoutsEnabled !== undefined) changedSettings.paystack_payouts_enabled = updates.paystackPayoutsEnabled;
    if (updates.maintenanceMode !== undefined) changedSettings.maintenance_mode = updates.maintenanceMode;
    if (Object.keys(changedSettings).length > 0) {
      await this.recordAdminAuditLog('admin.platform_settings.updated', 'platform_settings', null, { changes: changedSettings });
    }
  }

  async approveContest(contestId: string): Promise<void> {
    // This Admin action is explicitly “Approve & Publish”; keep public results visibility independent.
    await this.updateContest(contestId, { status: 'active', showPublic: true, rejectionReason: undefined });
    await this.recordAdminAuditLog('admin.contest.approved_and_published', 'contests', contestId, {
      status: 'active', show_public: true, public_results_changed: false,
    });
  }

  async rejectContest(contestId: string, reason: string): Promise<void> {
    await this.updateContest(contestId, { status: 'draft', showPublic: false, rejectionReason: reason });
    await this.recordAdminAuditLog('admin.contest.rejected', 'contests', contestId, {
      status: 'draft', show_public: false, rejection_reason_provided: Boolean(reason.trim()),
    });
  }

  async updateOrganizerStatus(organizerId: string, status: OrganizerAccount['status']): Promise<void> {
    if (isProductionRuntime() && !isSupabaseConfigured()) {
      throw new Error('Database configuration is required to update organizer status.');
    }
    if (isSupabaseConfigured()) {
      const { data, error } = await supabase
        .from('organizers')
        .update({ status })
        .eq('id', organizerId)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Organizer status was not saved. Check admin permissions and refresh the page.');
    }
    this.organizers = this.organizers.map((o) => o.id === organizerId ? { ...o, status } : o);
    this.saveState();
    this.notify();
    await this.recordAdminAuditLog('admin.organizer.status_changed', 'organizers', organizerId, { status });
  }

  async updateOrganizerProfile(organizerId: string, updates: { profilePictureUrl?: string; bio?: string }): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Profile updates require the connected Supabase database.');
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) throw new Error('Please sign in before updating your organizer profile.');
    if (authData.user.id !== organizerId) throw new Error('You can only update your own organizer profile.');

    const payload: Record<string, unknown> = {};
    if (updates.profilePictureUrl !== undefined) payload.profile_picture_url = updates.profilePictureUrl || null;
    if (updates.bio !== undefined) payload.bio = updates.bio || null;
    const { data, error } = await supabase.from('organizers').update(payload).eq('id', organizerId).select('id').maybeSingle();
    if (error) throw new Error(error.message || 'Organizer profile could not be saved.');
    if (!data) throw new Error('Organizer profile was not saved. Check account permissions and try again.');

    this.organizers = this.organizers.map((o) => o.id === organizerId ? { ...o, ...updates } : o);
    this.saveState();
    this.notify();
  }

  async updateNominee(nomineeId: string, updates: Partial<Nominee>): Promise<void> {
    if (!isSupabaseConfigured()) throw new Error('Contestant updates require the connected Supabase database.');
    const nominee = this.nominees.find((n) => n.id === nomineeId);
    if (!nominee) throw new Error('Contestant not found. Refresh the page and try again.');

    const payload: Record<string, unknown> = {};
    if (updates.name !== undefined) payload.name = updates.name;
    if (updates.stageName !== undefined) payload.stage_name = updates.stageName || null;
    if (updates.bio !== undefined) payload.bio = updates.bio || null;
    if (updates.photoUrl !== undefined) payload.photo_url = updates.photoUrl || null;
    if (updates.category !== undefined) payload.category = updates.category;
    if (updates.status !== undefined) payload.status = updates.status;

    const { data, error } = await supabase.from('nominees').update(payload).eq('id', nomineeId).select('id').maybeSingle();
    if (error) throw new Error(error.message || 'Contestant information could not be saved.');
    if (!data) throw new Error('Contestant information was not saved. Confirm you manage this contest and try again.');

    this.nominees = this.nominees.map((n) => n.id === nomineeId ? { ...n, ...updates } : n);
    this.saveState();
    this.notify();
  }

  reconcilePayment(_transactionId: string): { success: boolean; message: string } {
    // Never credit votes from a client-supplied reference. A trusted server-side Paystack
    // verification endpoint must verify the transaction before this operation can be enabled.
    return {
      success: false,
      message: 'Payment reconciliation is disabled until server-side Paystack verification is configured. No votes were credited.',
    };
  }


  // Anomaly & Admin Controls
  async resolveAnomaly(anomalyId: string, actionTaken: string): Promise<void> {
    if (isProductionRuntime() && !isSupabaseConfigured()) {
      throw new Error('Database configuration is required to resolve anomalies.');
    }
    if (isSupabaseConfigured()) {
      const { data: userData } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from('anomalies')
        .update({
          reviewed: true,
          reviewed_by: userData.user?.id || null,
          reviewed_at: new Date().toISOString(),
          admin_notes: actionTaken,
        })
        .eq('id', anomalyId)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('The alert was not updated. Check your admin permissions and refresh the page.');
    }

    this.anomalies = this.anomalies.map((a) =>
      a.id === anomalyId ? { ...a, resolved: true, actionTaken } : a
    );
    this.saveState();
    this.notify();
    await this.recordAdminAuditLog('admin.anomaly.resolved', 'anomalies', anomalyId, {
      investigation_note_provided: Boolean(actionTaken.trim()),
    });
  }

  async freezeContest(contestId: string): Promise<void> {
    // Keep the underlying contest status intact; the shared lifecycle derives "paused" from this flag.
    await this.updateContest(contestId, { adminFrozen: true });
    await this.recordAdminAuditLog('admin.contest.frozen', 'contests', contestId, { admin_frozen: true });
  }

  async unfreezeContest(contestId: string): Promise<void> {
    const contest = this.contests.find((item) => item.id === contestId);
    if (!contest) throw new Error('Contest could not be found. Refresh and try again.');

    // Verify the stored schedule and status, but preserve an organizer pause or an independent audit lock.
    let endDate = contest.endDate;
    let status = contest.status;
    if (isSupabaseConfigured()) {
      const { data, error } = await supabase
        .from('contests')
        .select('end_date,status')
        .eq('id', contestId)
        .maybeSingle();
      if (error) throw new Error(error.message || 'Could not verify the contest state.');
      if (!data) throw new Error('Contest could not be found. Refresh and try again.');
      endDate = data.end_date;
      status = data.status;
    }

    if (status === 'active' && new Date(endDate).getTime() <= Date.now()) status = 'ended';
    await this.updateContest(contestId, { status, adminFrozen: false });
    await this.recordAdminAuditLog('admin.contest.unfrozen', 'contests', contestId, { admin_frozen: false, status });
  }

  async suspendContest(contestId: string): Promise<void> {
    // An audit lock blocks voting through the shared lifecycle without overwriting the underlying status.
    await this.updateContest(contestId, { isLockedForAudit: true });
    await this.recordAdminAuditLog('admin.contest.audit_locked', 'contests', contestId, { is_locked_for_audit: true });
  }

  // Payout Management Methods
  async requestPayout(contestId: string, _organizerId: string): Promise<{ success: boolean; message: string; payout?: PayoutRequest }> {
    if (!this.systemSettings.paystackPayoutsEnabled) {
      throw new Error('Payout requests are temporarily disabled by SteezeVotes Admin. Your recorded earnings remain unchanged.');
    }
    if (!isSupabaseConfigured()) {
      throw new Error('Secure payout requests require the connected Supabase backend. Local-only payout requests are disabled.');
    }
    const { data, error } = await supabase.functions.invoke('request-organizer-payout', {
      body: { contestId },
    });
    if (error) throw new Error(error.message || 'Could not submit the payout request.');
    if (!data?.success || !data?.payout) throw new Error(data?.message || data?.error || 'Payout request was not saved.');
    await this.fetchAdminOperationalData();
    return { success: true, message: data.message, payout: {
      id: data.payout.id,
      contestId: data.payout.contest_id,
      contestTitle: this.contests.find((c) => c.id === data.payout.contest_id)?.title || '',
      organizerId: data.payout.organizer_id,
      organizerName: this.organizers.find((o) => o.id === data.payout.organizer_id)?.organizationName || '',
      grossRevenueGhs: Number(data.payout.gross_revenue_ghs),
      rssFeeGhs: Number(data.payout.rss_fee_ghs),
      netPayoutGhs: Number(data.payout.net_payout_ghs),
      status: data.payout.status,
      momoNetwork: data.payout.momo_network,
      momoNumber: data.payout.momo_number,
      requestedAt: data.payout.requested_at,
      adminNotes: 'Submitted by organizer; awaiting single-admin review and dispute-window checks.',
    } as PayoutRequest };
  }

  async authorizePayout(payoutId: string): Promise<{ success: boolean; status: string; message: string }> {
    if (!isSupabaseConfigured()) throw new Error('Secure payout processing requires the connected Supabase backend.');
    const { data, error } = await supabase.functions.invoke('authorize-organizer-payout', {
      body: { payoutRequestId: payoutId },
    });
    if (error) throw new Error(error.message || 'Could not contact the payout service.');
    if (!data?.success) throw new Error(data?.message || data?.error || 'Payout authorization was not completed.');
    await this.fetchAdminOperationalData();
    return data as { success: boolean; status: string; message: string };
  }

  async testPaystackPayout(payoutId: string): Promise<{ success: boolean; message: string; reference?: string; providerStatus?: string }> {
    if (!isSupabaseConfigured()) throw new Error('Secure payout testing requires the connected Supabase backend.');
    const { data, error } = await supabase.functions.invoke('test-paystack-payout', {
      body: { payoutRequestId: payoutId },
    });
    if (error) {
      const context = (error as any)?.context;
      let detail = error.message || 'Could not contact the Paystack test service.';
      try {
        if (context && typeof context.json === 'function') {
          const body = await context.json();
          detail = body?.error || body?.message || detail;
        }
      } catch { /* Keep the SDK error when the response body is unavailable. */ }
      throw new Error(detail);
    }
    if (!data?.success) throw new Error(data?.error || data?.message || 'Paystack test transfer was not completed.');
    return {
      success: true,
      message: data.note || 'Paystack test transfer initiated. No real money was transferred.',
      reference: data.reference,
      providerStatus: data.providerStatus,
    };
  }

  async updatePayoutStatus(
    payoutId: string,
    status: PayoutStatus,
    _momoTransactionRef?: string,
    adminNotes?: string
  ): Promise<void> {
    if (isProductionRuntime() && !isSupabaseConfigured()) {
      throw new Error('Database configuration is required to update payouts.');
    }
    if (status === 'paid' || status === 'processing') {
      throw new Error('Payouts can only enter Processing through the secure Paystack authorization service, and Paid status is set only by a verified Paystack webhook.');
    }
    const payout = this.payoutRequests.find((p) => p.id === payoutId);
    if (!payout) throw new Error('Payout request not found.');
    if (!['held', 'pending'].includes(status)) throw new Error('Unsupported manual payout status change.');

    if (isSupabaseConfigured()) {
      const updates: Record<string, unknown> = {
        status,
        admin_notes: adminNotes ?? payout.adminNotes ?? null,
        held_for_dispute: status === 'held',
        processed_at: null,
      };
      const { data, error } = await supabase
        .from('payout_requests')
        .update(updates)
        .eq('id', payoutId)
        .in('status', ['pending', 'held'])
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('Payout status was not saved. Only pending/held requests can be manually held or released.');
    }

    this.payoutRequests = this.payoutRequests.map((p) => p.id === payoutId
      ? { ...p, status, adminNotes: adminNotes ?? p.adminNotes, processedAt: undefined }
      : p
    );
    await this.updateContest(payout.contestId, { payoutStatus: status });
    this.saveState();
    this.notify();
    await this.recordAdminAuditLog('admin.payout.status_changed', 'payout_requests', payoutId, {
      from_status: payout.status, to_status: status, held_for_dispute: status === 'held',
    });
  }

  async toggleDisputeLock(contestId: string): Promise<{ success: boolean; isLocked: boolean }> {
    const contest = this.contests.find((c) => c.id === contestId);
    if (!contest) throw new Error('Contest could not be found. Refresh and try again.');

    const newLockState = !contest.isLockedForAudit;
    if (newLockState) {
      // Keep the underlying status intact so audit unlock can preserve a pre-existing organizer pause.
      await this.updateContest(contestId, { isLockedForAudit: true });
      await this.recordAdminAuditLog('admin.contest.audit_locked', 'contests', contestId, { is_locked_for_audit: true });
      return { success: true, isLocked: true };
    }

    // An audit lock is an independent guard; clear only that guard and preserve other lifecycle state.
    let endDate = contest.endDate;
    let status = contest.status;
    if (isSupabaseConfigured()) {
      const { data, error } = await supabase
        .from('contests')
        .select('end_date,status')
        .eq('id', contestId)
        .maybeSingle();
      if (error) throw new Error(error.message || 'Could not verify the contest state.');
      if (!data) throw new Error('Contest could not be found. Refresh and try again.');
      endDate = data.end_date;
      status = data.status;
    }

    if (status === 'active' && new Date(endDate).getTime() <= Date.now()) status = 'ended';
    await this.updateContest(contestId, { isLockedForAudit: false, status });
    await this.recordAdminAuditLog('admin.contest.audit_unlocked', 'contests', contestId, {
      is_locked_for_audit: false, status,
    });
    return { success: true, isLocked: false };
  }

  // Authentication is handled by src/lib/auth.ts.

  // Clear the browser cache only; Supabase records are not deleted.
  resetToDefaults() {
    this.organizers = [];
    this.contests = [];
    this.nominees = [];
    this.votes = [];
    this.transactions = [];
    this.anomalies = [];
    this.payoutRequests = [];
    this.auditLogs = [];
    try {
      ['steeze_organizers','steeze_contests','steeze_nominees','steeze_votes','steeze_transactions','steeze_anomalies','steeze_payout_requests']
        .forEach((key) => localStorage.removeItem(key));
    } catch {}
    this.saveState();
    this.notify();
  }
}

export const store = new AppStore();
