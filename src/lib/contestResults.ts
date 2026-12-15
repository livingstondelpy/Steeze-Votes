export interface ContestResultNominee {
  id: string;
  contestId: string;
  name: string;
  stageName?: string;
  nomineeCode?: string;
  voteCount: number;
  paidVoteCount: number;
  freeVoteCount: number;
}

export interface RankedContestNominee extends ContestResultNominee {
  rank: number;
}

export interface ContestResultsAudit {
  isFinal: boolean;
  totalVotes: number;
  totalPaidVotes: number;
  totalFreeVotes: number;
  rankedNominees: RankedContestNominee[];
  winners: RankedContestNominee[];
  tallyMismatches: number;
  invalidCounters: number;
  canCertify: boolean;
  warnings: string[];
}

export function auditContestResults(
  contestId: string,
  status: string,
  nominees: ContestResultNominee[],
): ContestResultsAudit {
  const isFinal = ["ended", "settled"].includes(String(status).toLowerCase());
  const scoped = nominees
    .filter((nominee) => nominee.contestId === contestId)
    .map((nominee) => ({
      ...nominee,
      voteCount: Number(nominee.voteCount),
      paidVoteCount: Number(nominee.paidVoteCount),
      freeVoteCount: Number(nominee.freeVoteCount),
    }))
    .sort((a, b) => b.voteCount - a.voteCount || (a.stageName || a.name).localeCompare(b.stageName || b.name));

  let tallyMismatches = 0;
  let invalidCounters = 0;
  for (const nominee of scoped) {
    if (![nominee.voteCount, nominee.paidVoteCount, nominee.freeVoteCount].every(Number.isSafeInteger) ||
        nominee.voteCount < 0 || nominee.paidVoteCount < 0 || nominee.freeVoteCount < 0) {
      invalidCounters += 1;
      continue;
    }
    if (nominee.voteCount !== nominee.paidVoteCount + nominee.freeVoteCount) {
      tallyMismatches += 1;
    }
  }

  let previousVotes: number | null = null;
  let previousRank = 0;
  const rankedNominees: RankedContestNominee[] = scoped.map((nominee, index) => {
    const rank = previousVotes === nominee.voteCount ? previousRank : index + 1;
    previousVotes = nominee.voteCount;
    previousRank = rank;
    return { ...nominee, rank };
  });
  const winners = rankedNominees.length > 0
    ? rankedNominees.filter((nominee) => nominee.rank === 1)
    : [];

  const warnings: string[] = [];
  if (!isFinal) warnings.push("Contest must be ended or settled before results can be certified.");
  if (rankedNominees.length === 0) warnings.push("No contestants are available for this contest.");
  if (tallyMismatches > 0) warnings.push(`${tallyMismatches} contestant tally/tally-split mismatch(es) found.`);
  if (invalidCounters > 0) warnings.push(`${invalidCounters} contestant record(s) contain invalid vote counters.`);

  const totalVotes = rankedNominees.reduce((sum, nominee) => sum + (Number.isFinite(nominee.voteCount) ? nominee.voteCount : 0), 0);
  const totalPaidVotes = rankedNominees.reduce((sum, nominee) => sum + (Number.isFinite(nominee.paidVoteCount) ? nominee.paidVoteCount : 0), 0);
  const totalFreeVotes = rankedNominees.reduce((sum, nominee) => sum + (Number.isFinite(nominee.freeVoteCount) ? nominee.freeVoteCount : 0), 0);

  return {
    isFinal,
    totalVotes,
    totalPaidVotes,
    totalFreeVotes,
    rankedNominees,
    winners,
    tallyMismatches,
    invalidCounters,
    canCertify: isFinal && rankedNominees.length > 0 && tallyMismatches === 0 && invalidCounters === 0,
    warnings,
  };
}
