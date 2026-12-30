import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-requested-with",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// A claimed payout must be at least this old before it can be returned to pending, so an authorization still in flight is never undone.
const MIN_AGE_BEFORE_RESET_MS = 10 * 60 * 1000;

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

async function syncContestPayoutState(
  db: any,
  contestId: string,
  status: "pending" | "processing" | "paid" | "held",
) {
  const patch = {
    payout_status: status,
    escrow_released: status === "paid",
  };
  const { error } = await db.from("contests").update(patch).eq("id", contestId);
  return error;
}

// Admin-only. Asks Paystack what really happened to one transfer that is stuck on "processing".
// It never creates a transfer and never marks a payout paid unless Paystack confirms the exact amount and currency.
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackMode = Deno.env.get("PAYSTACK_MODE") ?? "test";
  const secret = paystackMode === "test"
    ? Deno.env.get("PAYSTACK_TEST_SECRET_KEY")
    : paystackMode === "live"
      ? Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")
      : undefined;
  if (!supabaseUrl || !anonKey || !serviceKey || !secret) return reply(503, { error: "Payout reconciliation is not configured." });

  const authorization = req.headers.get("Authorization");
  if (!authorization) return reply(401, { error: "Authentication required" });
  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser();
  if (userError || !userData.user) return reply(401, { error: "Invalid session" });

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: role } = await db.from("user_roles").select("role").eq("user_id", userData.user.id).maybeSingle();
  if (role?.role !== "admin") return reply(403, { error: "Admin access required" });

  let payoutId = "";
  try {
    payoutId = String((await req.json())?.payoutRequestId ?? "");
  } catch {
    return reply(400, { error: "Invalid JSON body" });
  }
  if (!UUID_RE.test(payoutId)) return reply(400, { error: "A valid payout request ID is required" });

  const { data: payout, error: payoutError } = await db.from("payout_requests")
    .select("id,contest_id,status,paystack_transfer_reference,paystack_transfer_code,transfer_amount_pesewas,authorized_at")
    .eq("id", payoutId).maybeSingle();
  if (payoutError) return reply(503, { error: "Could not load the payout request." });
  if (!payout) return reply(404, { error: "Payout request not found" });
  if (payout.status !== "processing") {
    if (payout.status === "pending" || payout.status === "paid" || payout.status === "held") {
      const syncError = await syncContestPayoutState(db, payout.contest_id, payout.status);
      if (syncError) return reply(500, { error: "Contest payout state could not be synchronized; retry reconciliation." });
    }
    return reply(200, { success: true, outcome: "already_final", status: payout.status, message: `This payout is already ${payout.status}. Nothing to reconcile.` });
  }
  const reference = String(payout.paystack_transfer_reference ?? "");
  if (!reference) return reply(409, { error: "This payout has no transfer reference yet, so there is nothing to check with Paystack." });

  let response: Response;
  try {
    response = await fetch(`https://api.paystack.co/transfer/verify/${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
  } catch {
    return reply(503, { error: "Could not reach Paystack. Try again shortly.", retry: true });
  }
  let json: any = null;
  try { json = await response.json(); } catch { /* handled below */ }
  const now = new Date().toISOString();

  if (response.status === 404) {
    // Paystack has never heard of this reference: the transfer call never reached it.
    const claimedAt = payout.authorized_at ? Date.parse(payout.authorized_at) : NaN;
    if (!Number.isFinite(claimedAt) || Date.now() - claimedAt < MIN_AGE_BEFORE_RESET_MS) {
      return reply(409, { error: "Paystack has no transfer for this reference yet, but the request is very recent. Wait about 10 minutes and check again." });
    }
    const { data: reset } = await db.from("payout_requests").update({
      status: "pending",
      paystack_transfer_status: "not_found_reset",
      paystack_transfer_failure: "Paystack had no transfer for this reference. Returned to pending after admin reconciliation.",
      transfer_updated_at: now,
    }).eq("id", payout.id).eq("status", "processing").eq("paystack_transfer_reference", reference).select("id").maybeSingle();
    if (!reset) return reply(200, { success: true, outcome: "already_final", message: "The payout changed while checking. Refresh the dashboard." });
    const contestSyncError = await syncContestPayoutState(db, payout.contest_id, "pending");
    if (contestSyncError) return reply(500, { error: "Payout was returned to pending but contest payout state could not be synchronized." });
    await db.from("audit_logs").insert({
      actor_id: userData.user.id, action: "payout.reconciled_not_found", target_table: "payout_requests", target_id: payout.id,
      details: { transfer_reference: reference },
    });
    return reply(200, { success: true, outcome: "returned_to_pending", message: "Paystack has no transfer for this payout, so no money moved. It is back to pending and can be authorized again. The same reference is reused, so a double payment is not possible." });
  }
  if (response.status >= 500) return reply(503, { error: "Paystack is temporarily unavailable. Try again shortly.", retry: true });
  if (!response.ok || json?.status !== true || !json?.data) return reply(502, { error: "Paystack could not check this transfer." });

  const data = json.data;
  const providerStatus = String(data.status ?? "").toLowerCase();
  const expectedAmountPesewas = Number(payout.transfer_amount_pesewas);
  const amountMatches = Number.isSafeInteger(expectedAmountPesewas)
    && expectedAmountPesewas >= 100
    && Number(data.amount) === expectedAmountPesewas;
  const currencyMatches = String(data.currency ?? "").toUpperCase() === "GHS";
  const referenceMatches = String(data.reference ?? "").toLowerCase() === reference.toLowerCase();
  const codeMatches = !payout.paystack_transfer_code || !data.transfer_code || payout.paystack_transfer_code === data.transfer_code;
  if (!amountMatches || !currencyMatches || !referenceMatches || !codeMatches) {
    await db.from("audit_logs").insert({
      actor_id: userData.user.id, action: "payout.reconcile_mismatch", target_table: "payout_requests", target_id: payout.id,
      details: { transfer_reference: reference, provider_status: providerStatus, amountMatches, currencyMatches, referenceMatches, codeMatches },
    });
    return reply(409, { error: "Paystack's record does not match this payout (amount, currency or reference). Nothing was changed. Investigate before doing anything else." });
  }

  if (providerStatus === "success") {
    const { data: updated } = await db.from("payout_requests").update({
      status: "paid",
      paystack_transfer_code: data.transfer_code ?? payout.paystack_transfer_code ?? null,
      paystack_transfer_status: "success",
      momo_transaction_ref: data.transfer_code ?? reference,
      paystack_transfer_failure: null,
      processed_at: now,
      transfer_updated_at: now,
    }).eq("id", payout.id).eq("status", "processing").eq("paystack_transfer_reference", reference).select("id").maybeSingle();
    if (!updated) return reply(200, { success: true, outcome: "already_final", message: "The payout changed while checking. Refresh the dashboard." });
    const contestSyncError = await syncContestPayoutState(db, payout.contest_id, "paid");
    if (contestSyncError) return reply(500, { error: "Payout was recorded as paid but contest escrow state could not be synchronized." });
    await db.from("audit_logs").insert({
      actor_id: userData.user.id, action: "payout.reconciled_success", target_table: "payout_requests", target_id: payout.id,
      details: { transfer_reference: reference, transfer_code: data.transfer_code ?? null },
    });
    return reply(200, { success: true, outcome: "paid", message: "Paystack confirms this transfer succeeded. The payout is now marked paid." });
  }

  if (providerStatus === "failed" || providerStatus === "reversed") {
    const { data: updated } = await db.from("payout_requests").update({
      status: "held",
      paystack_transfer_code: data.transfer_code ?? payout.paystack_transfer_code ?? null,
      paystack_transfer_status: providerStatus,
      paystack_transfer_failure: String(data.reason ?? providerStatus).slice(0, 400),
      processed_at: null,
      transfer_updated_at: now,
    }).eq("id", payout.id).eq("status", "processing").eq("paystack_transfer_reference", reference).select("id").maybeSingle();
    if (!updated) return reply(200, { success: true, outcome: "already_final", message: "The payout changed while checking. Refresh the dashboard." });
    const contestSyncError = await syncContestPayoutState(db, payout.contest_id, "held");
    if (contestSyncError) return reply(500, { error: "Payout was held but contest escrow state could not be synchronized." });
    await db.from("audit_logs").insert({
      actor_id: userData.user.id, action: `payout.reconciled_${providerStatus}`, target_table: "payout_requests", target_id: payout.id,
      details: { transfer_reference: reference, reason: String(data.reason ?? "").slice(0, 300) },
    });
    return reply(200, { success: true, outcome: "held", message: `Paystack says this transfer ${providerStatus}. The payout is held and was not marked paid.` });
  }

  // pending, queued, otp or any other in-between state: keep waiting and record what Paystack says.
  await db.from("payout_requests").update({
    paystack_transfer_status: providerStatus || "pending",
    transfer_updated_at: now,
  }).eq("id", payout.id).eq("status", "processing").eq("paystack_transfer_reference", reference);
  const contestSyncError = await syncContestPayoutState(db, payout.contest_id, "processing");
  if (contestSyncError) return reply(500, { error: "Payout remains processing but contest payout state could not be synchronized." });
  return reply(200, { success: true, outcome: "still_processing", paystackStatus: providerStatus, message: `Paystack says this transfer is still ${providerStatus || "pending"}. Check again later.` });
});
