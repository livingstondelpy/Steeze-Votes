import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getContestVotingState } from '../src/lib/contestLifecycle.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const now = Date.parse('2026-12-30T00:00:00.000Z');
const baseContest = {
  status: 'active' as const,
  startDate: '2026-12-29T00:00:00.000Z',
  endDate: '2026-12-31T00:00:00.000Z',
  adminFrozen: false,
  isLockedForAudit: false,
  escrowReleased: false,
  payoutStatus: undefined,
};

test('shared contest lifecycle distinguishes open, upcoming, closed and paused contests', () => {
  assert.equal(getContestVotingState(baseContest, now), 'open');
  assert.equal(getContestVotingState({ ...baseContest, startDate: '2026-12-31T00:00:00.000Z' }, now), 'upcoming');
  assert.equal(getContestVotingState({ ...baseContest, endDate: '2026-12-30T00:00:00.000Z' }, now), 'closed');
  assert.equal(getContestVotingState({ ...baseContest, status: 'paused', endDate: '2026-12-30T00:00:00.000Z' }, now), 'closed');
  assert.equal(getContestVotingState({ ...baseContest, adminFrozen: true, endDate: '2026-12-30T00:00:00.000Z' }, now), 'closed');
  assert.equal(getContestVotingState({ ...baseContest, status: 'paused' }, now), 'paused');
  assert.equal(getContestVotingState({ ...baseContest, adminFrozen: true }, now), 'paused');
  assert.equal(getContestVotingState({ ...baseContest, isLockedForAudit: true }, now), 'paused');
  assert.equal(getContestVotingState({ ...baseContest, escrowReleased: true }, now), 'closed');
});

test('contest visibility updates persist public-results visibility separately', () => {
  const store = read('../src/lib/store.ts');
  assert.match(store, /dbUpdates\.show_public_results\s*=\s*updates\.showPublicResults/);
  assert.match(store, /maxActiveContestsPerOrganizer:\s*4/);
  assert.match(store, /defaultCommissionRate \?\? 0\.10/);
  assert.doesNotMatch(store, /defaultCommissionRate \|\| 0\.10/);
});

test('organizer logout ends the authenticated Supabase session', () => {
  const app = read('../src/App.tsx');
  assert.match(app, /const handleOrganizerLogout = async \(\) => \{/);
  assert.match(app, /await signOutUser\(\)/);
  assert.match(app, /onOrganizerLogout=\{handleOrganizerLogout\}/);
  assert.match(app, /onLogout=\{handleOrganizerLogout\}/);
});

test('payout availability is enforced in the organizer client and server function', () => {
  const store = read('../src/lib/store.ts');
  const request = read('../supabase/functions/request-organizer-payout/index.ts');
  const admin = read('../src/components/admin/RssAdminPortal.tsx');
  const organizer = read('../src/components/organizer/OrganizerPortal.tsx');
  assert.match(store, /if \(!this\.systemSettings\.paystackPayoutsEnabled\)/);
  assert.match(request, /paystack_payouts_enabled/);
  assert.match(admin, /handleTogglePaystackPayouts/);
  assert.match(organizer, /Payout requests are temporarily disabled by SteezeVotes Admin/);
});

test('public, organizer and admin payout wording does not contradict the configured 48-hour review', () => {
  const legal = read('../src/components/legal/LegalPage.tsx');
  const terms = read('../src/components/legal/OrganizerTermsModal.tsx');
  const admin = read('../src/components/admin/RssAdminPortal.tsx');
  assert.match(legal, /48-hour dispute window/);
  assert.match(terms, /48-hour dispute-review window/);
  assert.match(terms, /not automatic/);
  assert.doesNotMatch(terms, /charges a 10% commission|about 1\.95%|After that, your payout is sent/i);
  assert.doesNotMatch(admin, /Manage 24-hour post-contest payouts|Mark Escrow Settled|Suspend Payout/);
});

test('safe platform settings are readable through an explicit allowlist policy', () => {
  const migration = read('../supabase/migrations/20261230015000_public_safe_platform_controls.sql');
  assert.match(migration, /paystack_payouts_enabled/);
  assert.match(migration, /default_commission_rate/);
  assert.match(migration, /max_active_contests_per_organizer/);
});

test('Paystack transfer outcomes synchronize payout status and escrow state', () => {
  const webhook = read('../supabase/functions/paystack-transfer-webhook/index.ts');
  const reconcile = read('../supabase/functions/reconcile-organizer-payout/index.ts');
  assert.match(webhook, /payout_status: "paid", escrow_released: true/);
  assert.match(webhook, /payout_status: "held", escrow_released: false/);
  assert.match(reconcile, /syncContestPayoutState/);
  assert.match(reconcile, /payout_status: status/);
});

test('contestant management UI and database guard preserve published contest integrity', () => {
  const organizer = read('../src/components/organizer/OrganizerPortal.tsx');
  const guard = read('../supabase/migrations/20261230015500_guard_nominee_mutations.sql');
  assert.match(organizer, /canAddContestants/);
  assert.match(organizer, /Published contests keep their contestant list locked/);
  assert.match(guard, /New contestants can only be added before a contest goes live/);
  assert.match(guard, /A contestant with recorded votes cannot be deleted/);
});


test('Admin maintenance mode blocks new paid checkout and free-vote actions server-side', () => {
  const paid = read('../supabase/functions/initialize-paystack-vote/index.ts');
  const free = read('../supabase/functions/free-vote-otp/index.ts');
  assert.match(paid, /platform_settings[\s\S]*maintenance_mode[\s\S]*platform_live/);
  assert.match(paid, /No new payment was initiated/);
  assert.match(free, /request_free_vote_otp" \|\| action === "verify_free_vote_otp"/);
  assert.match(free, /Free voting is temporarily unavailable while SteezeVotes is under maintenance/);
});

test('Admin actions do not offer unsupported payout transitions and can freeze organizer-paused contests', () => {
  const admin = read('../src/components/admin/RssAdminPortal.tsx');
  const store = read('../src/lib/store.ts');
  assert.match(admin, /\(c\.status === 'active' \|\| c\.status === 'paused'\) && !isAdminFrozen && !isAuditLocked/);
  assert.match(admin, /payout\.status === 'pending'[\s\S]*?Hold \(Dispute\)/);
  assert.match(admin, /payout\.status === 'held'[\s\S]*?Re-Open Review/);
  assert.doesNotMatch(admin, /payout\.status !== 'held' \?/);
  assert.match(store, /Only pending\/held requests can be manually held or released/);
});

test('Admin reconciliation copy distinguishes the active payment verifier from the disabled admin shortcut', () => {
  const admin = read('../src/components/admin/RssAdminPortal.tsx');
  assert.match(admin, /standard checkout callback uses an active server-side Paystack verification endpoint/i);
  assert.match(admin, /Admin Reconciliation Disabled/);
  assert.doesNotMatch(admin, /unavailable until the server-side verification endpoint is configured/i);
});

test('Admin approve-and-publish makes the contest publicly listed without changing result visibility', () => {
  const store = read('../src/lib/store.ts');
  const approve = store.match(/async approveContest\(contestId: string\): Promise<void> \{[\s\S]*?\n  \}/)?.[0] || '';
  assert.match(approve, /status: 'active'/);
  assert.match(approve, /showPublic: true/);
  assert.doesNotMatch(approve, /showPublicResults/);
});


test('Admin audit lock action awaits persistence without overwriting the underlying contest status', () => {
  const store = read('../src/lib/store.ts');
  const admin = read('../src/components/admin/RssAdminPortal.tsx');
  const lockStart = store.indexOf('async toggleDisputeLock(');
  const lockEnd = store.indexOf('// Authentication is handled by src/lib/auth.ts', lockStart);
  const lock = lockStart >= 0 && lockEnd > lockStart ? store.slice(lockStart, lockEnd) : '';
  assert.match(lock, /await this\.updateContest\(contestId, \{ isLockedForAudit: true \}\)/);
  assert.match(lock, /await this\.updateContest\(contestId, \{ isLockedForAudit: false, status \}\)/);
  assert.doesNotMatch(lock, /status: 'paused'/);
  assert.match(admin, /await store\.toggleDisputeLock\(contestId\)/);
  assert.match(admin, /Lock for Audit/);
  assert.match(admin, /Unlock Audit/);
});


test('Unfreezing Admin state preserves an independent audit lock and organizer pause', () => {
  const store = read('../src/lib/store.ts');
  const start = store.indexOf('async unfreezeContest(');
  const end = store.indexOf('async suspendContest(', start);
  const unfreeze = start >= 0 && end > start ? store.slice(start, end) : '';
  assert.match(unfreeze, /select\('end_date,status'\)/);
  assert.match(unfreeze, /if \(status === 'active' && new Date\(endDate\)\.getTime\(\) <= Date\.now\(\)\) status = 'ended'/);
  assert.match(unfreeze, /await this\.updateContest\(contestId, \{ status, adminFrozen: false \}\)/);
  assert.doesNotMatch(unfreeze, /isLockedForAudit/);
});


test('Admin freeze and audit lock preserve an organizer pause instead of overwriting contest status', () => {
  const store = read('../src/lib/store.ts');
  const freezeStart = store.indexOf('async freezeContest(');
  const freezeEnd = store.indexOf('async unfreezeContest(', freezeStart);
  const freeze = store.slice(freezeStart, freezeEnd);
  const unfreezeStart = freezeEnd;
  const unfreezeEnd = store.indexOf('async suspendContest(', unfreezeStart);
  const unfreeze = store.slice(unfreezeStart, unfreezeEnd);
  const lockStart = store.indexOf('async toggleDisputeLock(');
  const lockEnd = store.indexOf('// Authentication is handled by src/lib/auth.ts', lockStart);
  const lock = store.slice(lockStart, lockEnd);
  assert.match(freeze, /updateContest\(contestId, \{ adminFrozen: true \}\)/);
  assert.doesNotMatch(freeze, /status: 'paused'/);
  assert.match(unfreeze, /select\('end_date,status'\)/);
  assert.match(unfreeze, /await this\.updateContest\(contestId, \{ status, adminFrozen: false \}\)/);
  assert.match(lock, /updateContest\(contestId, \{ isLockedForAudit: true \}\)/);
  assert.match(lock, /updateContest\(contestId, \{ isLockedForAudit: false, status \}\)/);
  assert.doesNotMatch(lock, /status: 'paused'/);
});

test('Approving a rejected contest clears the stored rejection reason', () => {
  const store = read('../src/lib/store.ts');
  assert.match(store, /hasOwnProperty\.call\(updates, 'rejectionReason'\)[\s\S]*dbUpdates\.rejection_reason = updates\.rejectionReason \?\? null/);
  const approve = store.match(/async approveContest\(contestId: string\): Promise<void> \{[\s\S]*?\n  \}/)?.[0] || '';
  assert.match(approve, /rejectionReason: undefined/);
});


test('Admin active-contest metric and status badge use the effective lifecycle state', () => {
  const admin = read('../src/components/admin/RssAdminPortal.tsx');
  assert.match(admin, /contests\.filter\(\(contest\) => \['open', 'upcoming'\]\.includes\(getContestVotingState\(contest\)\)\)\.length/);
  assert.match(admin, /votingState === 'open'[\s\S]*bg-emerald-100[\s\S]*votingState === 'upcoming'[\s\S]*bg-blue-100[\s\S]*votingState === 'paused'[\s\S]*bg-red-100/);
});


test('Admin closed status label respects scheduled end for an organizer-paused contest', () => {
  const admin = read('../src/components/admin/RssAdminPortal.tsx');
  assert.match(admin, /votingState === 'closed' \? \(c\.status === 'ended' \|\| c\.status === 'settled' \? c\.status\.toUpperCase\(\) : 'VOTING CLOSED'\)/);
});


test('Admin decisions are recorded with the authenticated actor in the production audit log', () => {
  const store = read('../src/lib/store.ts');
  assert.match(store, /private async recordAdminAuditLog\(/);
  assert.match(store, /await supabase\.auth\.getUser\(\)/);
  assert.match(store, /from\('audit_logs'\)[\s\S]*?insert\(/);
  assert.match(store, /recordAdminAuditLog\('admin\.contest\.approved_and_published'/);
  assert.match(store, /recordAdminAuditLog\('admin\.contest\.rejected'/);
  assert.match(store, /recordAdminAuditLog\('admin\.contest\.frozen'/);
  assert.match(store, /recordAdminAuditLog\('admin\.contest\.unfrozen'/);
  assert.match(store, /recordAdminAuditLog\('admin\.contest\.audit_locked'/);
  assert.match(store, /recordAdminAuditLog\('admin\.contest\.audit_unlocked'/);
  assert.match(store, /recordAdminAuditLog\('admin\.organizer\.status_changed'/);
  assert.match(store, /recordAdminAuditLog\('admin\.payout\.status_changed'/);
  assert.match(store, /recordAdminAuditLog\('admin\.platform_settings\.updated'/);
  assert.match(store, /recordAdminAuditLog\('admin\.anomaly\.resolved'/);
});
