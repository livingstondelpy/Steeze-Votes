import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "https://steezevotes.vercel.app",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}
function feeFor(amount: number) {
  return Math.max(0.20, Math.round(amount * 0.0195 * 100) / 100);
}
async function paystackVerify(reference: string, secret: string) {
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${secret}` },
  });
  const json = await response.json();
  if (!response.ok || json?.status !== true || !json?.data) {
    throw new Error("Paystack could not verify this reference.");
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

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // Return an existing verified record rather than crediting a reference twice.
  const { data: existing, error: existingError } = await db.from("transactions")
    .select("id, reference, contest_id, nominee_id, vote_count, amount_ghs, fee_ghs, total_charged_ghs, organizer_revenue_ghs, rss_commission_ghs, receipt_code, paystack_reference, status")
    .eq("paystack_reference", reference).maybeSingle();
  if (existingError) return reply(503, { error: "Could not inspect existing payment records." });
  if (existing?.status === "success") return reply(200, { success: true, alreadyProcessed: true, message: "Payment was already verified.", transaction: existing });

  let payment: any;
  try { payment = await paystackVerify(reference, secret); }
  catch (error) { return reply(400, { error: error instanceof Error ? error.message : "Payment verification failed." }); }
  if (payment.status !== "success" || String(payment.currency ?? "").toUpperCase() !== "GHS") {
    return reply(402, { error: "Paystack has not confirmed a successful GHS payment." });
  }
  if (String(payment.reference ?? "") !== reference) return reply(400, { error: "Payment reference mismatch." });

  const metadata = payment.metadata ?? {};
  const contestId = String(metadata.contestId ?? metadata.contest_id ?? "");
  const nomineeId = String(metadata.nomineeId ?? metadata.nominee_id ?? "");
  const voteCount = Number(metadata.voteCount ?? metadata.vote_count);
  const voterPhone = String(metadata.voterPhone ?? metadata.voter_phone ?? "");
  const networkRaw = String(metadata.momoNetwork ?? metadata.momo_network ?? "");
  const networkMap: Record<string, string> = { MTN: "MTN", Telecel: "Telecel", AT: "AT" };
  const momoNetwork = networkMap[networkRaw];
  const amountGhs = Number(metadata.amountGhs ?? metadata.amount_ghs);
  const metadataTotal = Number(metadata.totalChargedGhs ?? metadata.total_charged_ghs);

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contestId) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nomineeId) ||
      !Number.isInteger(voteCount) || voteCount < 1 || voteCount > 100000 ||
      !Number.isFinite(amountGhs) || amountGhs <= 0 || !momoNetwork ||
      voterPhone.replace(/\D/g, "").length < 9) {
    return reply(400, { error: "Payment metadata is incomplete or invalid. No votes were credited; support review is required." });
  }

  const { data: contest, error: contestError } = await db.from("contests")
    .select("id,status,contest_type,price_per_vote").eq("id", contestId).maybeSingle();
  if (contestError || !contest || contest.status !== "active" || contest.contest_type !== "paid") {
    return reply(409, { error: "Contest is not eligible to receive paid votes." });
  }
  const { data: nominee, error: nomineeError } = await db.from("nominees")
    .select("id,contest_id,status").eq("id", nomineeId).maybeSingle();
  if (nomineeError || !nominee || nominee.contest_id !== contestId || (nominee.status && nominee.status.toLowerCase() !== "approved" && nominee.status.toLowerCase() !== "active")) {
    return reply(409, { error: "Nominee is not eligible for this contest." });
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
    if (tierError) return reply(503, { error: "Could not validate configured vote pricing." });
    tier = data;
  }
  const expectedAmount = tier ? Number(tier.price_ghs) : Math.round(unitPrice * voteCount * 100) / 100;
  if (!Number.isFinite(expectedAmount) || expectedAmount <= 0 || Math.abs(amountGhs - expectedAmount) > 0.01) {
    return reply(409, { error: "Payment amount does not match the server-configured bundle or vote price." });
  }
  const feeGhs = feeFor(amountGhs);
  const expectedTotal = Math.round((amountGhs + feeGhs) * 100) / 100;
  const providerAmountGhs = Number(payment.amount) / 100;
  if (Math.abs(providerAmountGhs - expectedTotal) > 0.01 ||
      (Number.isFinite(metadataTotal) && Math.abs(metadataTotal - expectedTotal) > 0.01)) {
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
    const { data: concurrent } = await db.from("transactions")
      .select("id,reference,contest_id,nominee_id,vote_count,amount_ghs,fee_ghs,total_charged_ghs,organizer_revenue_ghs,rss_commission_ghs,receipt_code,paystack_reference,status")
      .eq("paystack_reference", reference).maybeSingle();
    if (concurrent?.status === "success") return reply(200, { success: true, alreadyProcessed: true, message: "Payment was already verified.", transaction: concurrent });
    return reply(409, { error: "Payment was verified but votes could not be credited safely. Contact support; do not pay again.", detail: creditError.message });
  }
  if (!credited?.success) {
    const { data: concurrent } = await db.from("transactions")
      .select("id,reference,contest_id,nominee_id,vote_count,amount_ghs,fee_ghs,total_charged_ghs,organizer_revenue_ghs,rss_commission_ghs,receipt_code,paystack_reference,status")
      .eq("paystack_reference", reference).maybeSingle();
    if (concurrent?.status === "success") return reply(200, { success: true, alreadyProcessed: true, message: "Payment was already verified.", transaction: concurrent });
    return reply(409, { error: String(credited?.error ?? "Payment could not be credited safely.") });
  }

  const { data: transaction } = await db.from("transactions")
    .select("id,reference,contest_id,nominee_id,vote_count,amount_ghs,fee_ghs,total_charged_ghs,organizer_revenue_ghs,rss_commission_ghs,receipt_code,paystack_reference,status")
    .eq("paystack_reference", reference).maybeSingle();
  return reply(200, { success: true, message: "Payment verified and votes credited.", transaction });
});
