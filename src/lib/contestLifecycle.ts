import type { Contest } from '../types';

export type ContestVotingState = 'open' | 'upcoming' | 'paused' | 'closed' | 'unavailable';

/**
 * Shared frontend definition of voting availability.
 * Server-side voting functions remain authoritative and must enforce the same schedule and locks.
 */
export function getContestVotingState(contest: Pick<Contest,
  'status' | 'startDate' | 'endDate' | 'adminFrozen' | 'isLockedForAudit' | 'escrowReleased' | 'payoutStatus'
>, now = Date.now()): ContestVotingState {
  if (contest.status === 'ended' || contest.status === 'settled' || contest.escrowReleased === true) {
    return 'closed';
  }

  // The scheduled end instant closes voting even when the contest is paused or frozen.
  // Keep drafts and pending-review contests unavailable rather than treating them as ended.
  if (contest.status === 'active' || contest.status === 'paused') {
    const endAt = Date.parse(contest.endDate);
    if (Number.isFinite(endAt) && now >= endAt) return 'closed';
  }

  if (contest.adminFrozen === true || contest.isLockedForAudit === true || contest.status === 'paused' ||
      contest.payoutStatus === 'processing' || contest.payoutStatus === 'paid' || contest.payoutStatus === 'held') {
    return 'paused';
  }

  if (contest.status !== 'active') return 'unavailable';

  const startAt = Date.parse(contest.startDate);
  if (Number.isFinite(startAt) && now < startAt) return 'upcoming';

  return 'open';
}
