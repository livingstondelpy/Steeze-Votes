import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { evaluatePaymentWindow, paymentProtectionReviewReason } from "./payment-eligibility.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-requested-with",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const TX_COLUMNS = "id, reference, contest_id, nominee_id, vote_count, amount_ghs, fee_ghs, total_charged_ghs, organizer_revenue_ghs, rss_commission_ghs, receipt_code, paystack_reference, status";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}
function feeFor(amount: number) {
  const baseAmount = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) return 0;
  const totalCharge = Math.ceil((baseAmount / (1 - 0.0195) + 0.01) * 100) / 100;
  return Math.round((totalCharge - baseAmount) * 100) / 100;
}



async function sendPaymentConfirmationSms(
  db: any,
  phone: string,
  transaction: any,
  contestTitle: string,
  nomineeName: string,
) {
  try {
    if (Deno.env.get("SMS_ENABLED") !== "true") return;
    const apiKey = Deno.env.get("BMS_API_KEY");
    const sender = Deno.env.get("BMS_SENDER_ID");
    if (!apiKey || !sender) {
      await db.from("audit_logs").insert({
        actor_id: null,
        action: "sms.payment_confirmation_failed",
        target_table: "transactions",
        target_id: transaction.id,
        details: { provider: "BMS", reason: "SMS enabled but BMS credentials are not configured." },
      });
      return;
    }

    const digits = String(phone ?? "").replace(/\D/g, "");
    const localPhone = digits.startsWith("233")
      ? "0" + digits.slice(3)
      : digits.startsWith("0")
        ? digits
        : digits.length === 9
          ? "0" + digits
          : "";
    if (!/^0\d{9}$/.test(localPhone)) {
      await db.from("audit_logs").insert({
        actor_id: null,
        action: "sms.payment_confirmation_failed",
        target_table: "transactions",
        target_id: transaction.id,
        details: { provider: "BMS", reason: "Invalid Ghanaian recipient number." },
      });
      return;
    }

    const amount = Number(transaction.total_charged_ghs ?? 0).toFixed(2);
    const receipt = String(transaction.receipt_code ?? transaction.reference ?? "pending").slice(0, 24);
    const votes = Math.max(1, Number(transaction.vote_count ?? 1));
    // ASCII-only wording plus a capped nominee name keeps this transactional
    // confirmation within a single standard 160-character GSM SMS segment.
    const safeNominee = String(nomineeName || "your nominee")
      .replace(/[^A-Za-z0-9 .'-]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 28) || "your nominee";
    const message = ("SteezeVotes: Vote confirmed! " + votes + " vote(s) for " + safeNominee +
      ". Paid GHS " + amount + ". Receipt: " + receipt + ".").slice(0, 150);

    // The timeout bounds provider latency; this task is also scheduled in the background.
    const response = await fetch(
      "https://api.mnotify.com/api/sms/quick?key=" + encodeURIComponent(apiKey),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: [localPhone],
          sender,
          message,
          is_schedule: false,
          schedule_date: "",
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    let payload: any = null;
    try { payload = await response.json(); } catch { /* provider response was not JSON */ }
    const accepted = response.ok && payload?.status === "success" &&
      (String(payload?.code) === "2000" || String(payload?.code) === "200");
    await db.from("audit_logs").insert({
      actor_id: null,
      action: accepted ? "sms.payment_confirmation_sent" : "sms.payment_confirmation_failed",
      target_table: "transactions",
      target_id: transaction.id,
      details: accepted
        ? { provider: "BMS", campaignId: payload?.summary?._id ?? payload?._id ?? null }
        : {
          provider: "BMS",
          httpStatus: response.status,
          providerCode: payload?.code ?? null,
          reason: String(payload?.message ?? payload?.error ?? "BMS rejected the SMS request."),
        },
    });
  } catch (error) {
    try {
      await db.from("audit_logs").insert({
        actor_id: null,
        action: "sms.payment_confirmation_failed",
        target_table: "transactions",
        target_id: transaction.id,
        details: {
          provider: "BMS",
          reason: error instanceof Error ? error.message : "SMS provider request failed.",
        },
      });
    } catch {
      // SMS and SMS audit failures must never affect payment verification or vote crediting.
    }
  }
}

function scheduleBackground(work: Promise<unknown>) {
  const safeWork = work.catch(() => undefined);
  try {
    EdgeRuntime.waitUntil(safeWork);
  } catch {
    // The request still must not wait on SMS; the work remains safely detached as a fallback.
    void safeWork;
  }
}

async function flagForReview(
  db: any,
  reference: string,
  reason: string,
  details: Record<string, unknown> = {},
) {
  try {
    const { data: existing } = await db.from("audit_logs")
      .select("id,action,details")
      .in("action", ["payment.paid_not_credited", "payment.webhook_review_required"])
      .contains("details", { reference })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const oldDetails = existing?.details && typeof existing.details === "object"
      ? existing.details
      : {};
    const oldActions = Array.isArray(oldDetails.reviewActions)
      ? oldDetails.reviewActions.filter((value: unknown) => typeof value === "string")
      : [];
    const reviewActions = [...new Set([
      ...oldActions,
      ...(existing?.action ? [existing.action] : []),
      "payment.paid_not_credited",
    ])];

    const nextDetails = {
      ...oldDetails,
      ...details,
      reference,
      reason,
      reviewActions,
      updatedAt: new Date().toISOString(),
    };
    if (existing?.id) {
      await db.from("audit_logs").update({
        action: "payment.paid_not_credited",
        target_table: "transactions",
        target_id: null,
        details: nextDetails,
      }).eq("id", existing.id);
    } else {
      await db.from("audit_logs").insert({
        actor_id: null,
        action: "payment.paid_not_credited",
        target_table: "transactions",
        target_id: null,
        details: nextDetails,
      });
    }
  } catch {
    // Review logging must never block a verified-payment safety response.
  }
}

async function resolvePaymentReview(db: any, reference: string) {
  try {
    const { data: entries } = await db.from("audit_logs")
      .select("id,action,details")
      .in("action", ["payment.paid_not_credited", "payment.webhook_review_required"])
      .contains("details", { reference })
      .limit(10);
    for (const entry of entries ?? []) {
      const previousDetails = entry.details && typeof entry.details === "object" ? entry.details : {};
      await db.from("audit_logs").update({
        action: "payment.review_resolved",
        details: { ...previousDetails, resolvedAt: new Date().toISOString() },
      }).eq("id", entry.id);
    }
  } catch {
    // Stale review entries are non-critical and must not hold up payment responses.
  }
}

class PaystackLookupError extends Error {
  transient: boolean;
  constructor(message: string, transient: boolean) {
    super(message);
    this.transient = transient;
  }
}

async function paystackVerify(reference: string, secret: string) {
  let response: Response;
  try {
    response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
  } catch {
    throw new PaystackLookupError("Could not reach Paystack to verify this payment. Try again shortly.", true);
  }
  let json: any = null;
  try { json = await response.json(); } catch { /* handled below */ }
  if (response.status >= 500) throw new PaystackLookupError("Paystack is temporarily unavailable. Try again shortly.", true);
  if (!response.ok || json?.status !== true || !json?.data) {
    throw new PaystackLookupError("Paystack could not verify this reference.", false);
  }
  return json.data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackMode = Deno.env.get("PAYSTACK_MODE") ?? "test";
  const secret = paystackMode === "test"
    ? Deno.env.get("PAYSTACK_TEST_SECRET_KEY")
    : paystackMode === "live"
      ? Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")
      : undefined;
  if (!url || !serviceKey || !secret) return reply(503, { error: "Payment verification is not configured." });

  let reference = "";
  try {
    const body = await req.json();
    reference = String(body?.reference ?? "").trim();
    if (!reference || reference.length > 150) return reply(400, { error: "A valid Paystack reference is required." });
  } catch {
    return reply(400, { error: "Invalid JSON body." });
  }
  if (!reference.startsWith("STZV-")) return reply(400, { error: "This is not a SteezeVotes payment reference." });

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Return an existing verified record rather than crediting a reference twice.
  const { data: existing, error: existingError } = await db.from("transactions")
    .select(TX_COLUMNS).eq("paystack_reference", reference).maybeSingle();
  if (existingError) return reply(503, { error: "Could not inspect existing payment records." });
  if (existing?.status === "success") {
    scheduleBackground(resolvePaymentReview(db, reference));
    return reply(200, { success: true, alreadyProcessed: true, message: "Payment was already verified.", transaction: existing });
  }

  let payment: any;
  try { payment = await paystackVerify(reference, secret); }
  catch (error) {
    if (error instanceof PaystackLookupError && error.transient) return reply(503, { error: error.message, retry: true });
    return reply(400, { error: error instanceof Error ? error.message : "Payment verification failed." });
  }
  if (payment.status !== "success" || String(payment.currency ?? "").toUpperCase() !== "GHS") {
    return reply(402, { error: "Paystack has not confirmed a successful GHS payment." });
  }
  if (String(payment.reference ?? "") !== reference) return reply(400, { error: "Payment reference mismatch." });

  const metadata = payment.metadata ?? {};
  if (metadata.platform !== "steeze-votes") return reply(400, { error: "This payment does not belong to SteezeVotes." });
  const contestId = String(metadata.contestId ?? metadata.contest_id ?? "");
  const nomineeId = String(metadata.nomineeId ?? metadata.nominee_id ?? "");
  const voteCount = Number(metadata.voteCount ?? metadata.vote_count);
  const voterPhone = String(metadata.voterPhone ?? metadata.voter_phone ?? "");
  const networkRaw = String(metadata.momoNetwork ?? metadata.momo_network ?? "");
  const networkMap: Record<string, string> = { MTN: "MTN", Telecel: "Telecel", AT: "AT" };
  const momoNetwork = networkMap[networkRaw];
  const amountGhs = Number(metadata.amountGhs ?? metadata.amount_ghs);
  const metadataTotal = Number(metadata.totalChargedGhs ?? metadata.total_charged_ghs);

  if (!UUID_RE.test(contestId) || !UUID_RE.test(nomineeId) ||
      !Number.isInteger(voteCount) || voteCount < 1 || voteCount > 100000 ||
      !Number.isFinite(amountGhs) || amountGhs <= 0 || !momoNetwork ||
      voterPhone.replace(/\D/g, "").length < 9) {
    await flagForReview(db, reference, "incomplete_metadata");
    return reply(400, { error: "Payment metadata is incomplete or invalid. No votes were credited; support review is required." });
  }

  const { data: contest, error: contestError } = await db.from("contests")
    .select("id,title,status,contest_type,price_per_vote,start_date,end_date,is_locked_for_audit,admin_frozen,escrow_released,payout_status").eq("id", contestId).maybeSingle();
  if (contestError) return reply(503, { error: "Could not check the contest. Try again shortly.", retry: true });

  if (!contest || contest.contest_type !== "paid") {
    await flagForReview(db, reference, "contest_not_eligible", {
      contestId,
      contestStatus: contest?.status ?? null,
    });
    return reply(409, {
      error: "This payment does not belong to an eligible paid contest. If you were charged, support will review it.",
    });
  }

  const statusProtectionReason = paymentProtectionReviewReason({
    contestStatus: String(contest.status ?? ""),
    isLockedForAudit: contest.is_locked_for_audit === true,
    adminFrozen: contest.admin_frozen === true,
    payoutRequestExists: false,
    escrowReleased: contest.escrow_released === true,
    payoutStatus: String(contest.payout_status ?? "pending"),
  });
  if (statusProtectionReason === "contest_not_active") {
    await flagForReview(db, reference, statusProtectionReason, { contestId, contestStatus: contest.status, paidAt: payment.paid_at });
    return reply(409, { error: "Payment was received after the contest was paused, closed, or moved out of active status. No votes were credited automatically; admin review is required." });
  }

  const paymentWindow = evaluatePaymentWindow({
    paidAt: payment.paid_at,
    startDate: contest.start_date,
    endDate: contest.end_date,
  });
  if (!paymentWindow.eligible) {
    const reason = paymentWindow.reason;
    await flagForReview(db, reference, reason, {
      contestId,
      paidAt: payment.paid_at ?? null,
      startDate: contest.start_date,
      endDate: contest.end_date,
      contestStatus: contest.status,
    });
    const message = reason === "paid_before_start"
      ? "Payment was made before voting opened. No votes were credited; support will review this payment."
      : reason === "paid_after_deadline"
        ? "Payment was made after voting closed. No votes were credited; support will review this payment."
        : "Paystack did not provide a valid payment timestamp or the voting period is invalid. No votes were credited; support will review this payment.";
    return reply(409, { error: message });
  }

  const { count: payoutRequestCount, error: payoutCountError } = await db
    .from("payout_requests")
    .select("id", { count: "exact", head: true })
    .eq("contest_id", contestId);
  if (payoutCountError) {
    await flagForReview(db, reference, "payout_check_failed", {
      contestId,
      paidAt: payment.paid_at,
      detail: payoutCountError.message,
    });
    return reply(503, {
      error: "Could not safely confirm whether a payout has already been requested. No votes were credited yet; retry shortly.",
      retry: true,
    });
  }

  const protectionReason = paymentProtectionReviewReason({
    contestStatus: String(contest.status ?? ""),
    isLockedForAudit: contest.is_locked_for_audit === true,
    adminFrozen: contest.admin_frozen === true,
    payoutRequestExists: Number(payoutRequestCount ?? 0) > 0,
    escrowReleased: contest.escrow_released === true,
    payoutStatus: String(contest.payout_status ?? "pending"),
  });
  if (protectionReason) {
    await flagForReview(db, reference, protectionReason, {
      contestId,
      paidAt: payment.paid_at,
      contestStatus: contest.status,
      payoutRequestCount: Number(payoutRequestCount ?? 0),
      escrowReleased: contest.escrow_released === true,
      payoutStatus: contest.payout_status ?? "pending",
    });
    return reply(409, {
      error: "Payment was received, but the contest is frozen, locked, or has entered payout processing. No votes were credited automatically; admin review is required.",
    });
  }

  const { data: nominee, error: nomineeError } = await db.from("nominees")
    .select("id,contest_id,name,status").eq("id", nomineeId).maybeSingle();
  if (nomineeError) return reply(503, { error: "Could not check the contestant. Try again shortly.", retry: true });
  if (!nominee || nominee.contest_id !== contestId || (nominee.status && nominee.status.toLowerCase() !== "approved" && nominee.status.toLowerCase() !== "active")) {
    await flagForReview(db, reference, "nominee_not_eligible", { contestId, nomineeId });
    return reply(409, { error: "Contestant is not eligible for this contest. If you were charged, support will review this payment." });
  }

  // Match the exact server-configured active bundle first, including organizer-configured discounts.
  // If no bundle exists for this quantity, calculate from the server-side per-vote price.
  const customVotes = metadata.customVotes === true;
  const unitPrice = Number(contest.price_per_vote);
  let tier: any = null;
  if (!customVotes) {
    const { data, error: tierError } = await db.from("bundle_tiers")
      .select("votes,price_ghs").eq("contest_id", contestId).eq("votes", voteCount).eq("is_active", true)
      .limit(1).maybeSingle();
    if (tierError) return reply(503, { error: "Could not validate configured vote pricing.", retry: true });
    tier = data;
  }
  const expectedAmount = tier ? Number(tier.price_ghs) : Math.round(unitPrice * voteCount * 100) / 100;
  if (!Number.isFinite(expectedAmount) || expectedAmount <= 0 || Math.abs(amountGhs - expectedAmount) > 0.01) {
    await flagForReview(db, reference, "amount_mismatch", { expectedAmount, amountGhs });
    return reply(409, { error: "Payment amount does not match the server-configured bundle or vote price." });
  }
  const feeGhs = feeFor(amountGhs);
  const expectedTotal = Math.round((amountGhs + feeGhs) * 100) / 100;
  const providerAmountGhs = Number(payment.amount) / 100;
  if (Math.abs(providerAmountGhs - expectedTotal) > 0.01 ||
      (Number.isFinite(metadataTotal) && Math.abs(metadataTotal - expectedTotal) > 0.01)) {
    await flagForReview(db, reference, "provider_amount_mismatch", { expectedTotal, providerAmountGhs });
    return reply(409, { error: "Paystack amount does not match the expected charge. No votes were credited." });
  }

  const deterministicReference = `STZ-${reference}`;
  // The database RPC inserts the transaction and increments nominee totals in one transaction.
  const { data: credited, error: creditError } = await db.rpc("confirm_paystack_vote", {
    p_reference: deterministicReference,
    p_paystack_reference: reference,
    p_contest_id: contestId,
    p_nominee_id: nomineeId,
    p_vote_count: voteCount,
    p_amount_ghs: amountGhs,
    p_fee_ghs: feeGhs,
    p_phone: voterPhone,
    p_momo_network: momoNetwork,
  });
  if (creditError) {
    // A concurrent verifier may have committed the same reference first.
    const { data: concurrent } = await db.from("transactions").select(TX_COLUMNS).eq("paystack_reference", reference).maybeSingle();
    if (concurrent?.status === "success") {
      scheduleBackground(resolvePaymentReview(db, reference));
      return reply(200, { success: true, alreadyProcessed: true, message: "Payment was already verified.", transaction: concurrent });
    }
    await flagForReview(db, reference, "credit_failed", { detail: creditError.message });
    // A database fault is not the voter's mistake and can be retried safely, so ask the app and Paystack to try again.
    return reply(503, { error: "Payment was verified but votes could not be saved yet. Do not pay again. We will retry automatically.", retry: true });
  }
  if (!credited?.success) {
    const { data: concurrent } = await db.from("transactions").select(TX_COLUMNS).eq("paystack_reference", reference).maybeSingle();
    if (concurrent?.status === "success") {
      scheduleBackground(resolvePaymentReview(db, reference));
      return reply(200, { success: true, alreadyProcessed: true, message: "Payment was already verified.", transaction: concurrent });
    }
    await flagForReview(db, reference, "credit_rejected", { detail: String(credited?.error ?? "") });
    return reply(409, { error: String(credited?.error ?? "Payment could not be credited safely.") });
  }

  const { data: transaction } = await db.from("transactions").select(TX_COLUMNS).eq("paystack_reference", reference).maybeSingle();
  scheduleBackground(resolvePaymentReview(db, reference));
  if (transaction) {
    scheduleBackground(sendPaymentConfirmationSms(
      db,
      voterPhone,
      transaction,
      String(contest.title ?? "your contest"),
      String(nominee.name ?? "your nominee"),
    ));
  }
  return reply(200, { success: true, message: "Payment verified and votes credited.", transaction });
});
