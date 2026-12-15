import { test } from "node:test";
import assert from "node:assert/strict";
import { auditContestResults } from "../src/lib/contestResults.ts";

const person = (id: string, votes: number, paid = votes, free = 0, contestId = "contest-1") => ({
  id,
  contestId,
  name: id,
  stageName: id,
  nomineeCode: id.toUpperCase(),
  voteCount: votes,
  paidVoteCount: paid,
  freeVoteCount: free,
});

test("live or paused contest cannot be certified as final", () => {
  const result = auditContestResults("contest-1", "active", [person("a", 10)]);
  assert.equal(result.isFinal, false);
  assert.equal(result.canCertify, false);
});

test("ended clean contest is eligible for certificate checks", () => {
  const result = auditContestResults("contest-1", "ended", [person("a", 10), person("b", 5)]);
  assert.equal(result.canCertify, true);
  assert.equal(result.totalVotes, 15);
  assert.equal(result.winners[0].id, "a");
});

test("ties share first rank and subsequent ranks use competition ranking", () => {
  const result = auditContestResults("contest-1", "settled", [
    person("a", 10), person("b", 10), person("c", 4),
  ]);
  assert.deepEqual(result.winners.map(x => x.id), ["a", "b"]);
  assert.deepEqual(result.rankedNominees.map(x => x.rank), [1, 1, 3]);
});

test("vote counters must equal paid plus free counters", () => {
  const result = auditContestResults("contest-1", "ended", [
    person("a", 10, 7, 2),
  ]);
  assert.equal(result.tallyMismatches, 1);
  assert.equal(result.canCertify, false);
});

test("negative and fractional counters are rejected", () => {
  const result = auditContestResults("contest-1", "ended", [
    person("a", -1, -1, 0),
    person("b", 3.5, 3, 0),
  ]);
  assert.equal(result.invalidCounters, 2);
  assert.equal(result.canCertify, false);
});

test("only nominees for the selected contest are included", () => {
  const result = auditContestResults("contest-1", "ended", [
    person("a", 10),
    person("foreign-contest-nominee", 100, 100, 0, "contest-2"),
  ]);
  assert.equal(result.rankedNominees.length, 1);
  assert.equal(result.totalVotes, 10);
});
