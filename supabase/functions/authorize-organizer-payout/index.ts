import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-requested-with",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

async function paystack(path: string, payload: unknown, secret: string) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await response.json();
  if (!response.ok || json?.status !== true) {
    throw new Error(typeof json?.message === "string" ? json.message : "Paystack request failed");
  }
  return json.data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackMode = Deno.env.get("PAYSTACK_MODE") ?? "test";
  const paystackSecret = paystackMode === "test"
    ? Deno.env.get("PAYSTACK_TEST_SECRET_KEY")
    : paystackMode === "live"
      ? Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")
      : undefined;
  if (paystackMode !== "test" && paystackMode !== "live") {
    return reply(503, { error: "PAYSTACK_MODE must be set to test or live." });
  }
  if (!supabaseUrl || !anonKey || !serviceKey || !paystackSecret) {
    return reply(503, { error: "Payout service is not configured for the selected Paystack mode." });
  }
  if (paystackMode === "test" && !paystackSecret.startsWith("sk_test_")) {
    return reply(503, { error: "Test mode requires a Paystack test secret key." });
  }
  if (paystackMode === "live" && !paystackSecret.startsWith("sk_live_")) {
    return reply(503, { error: "Live mode requires a Paystack live secret key." });
  }

  const authorization = req.headers.get("Authorization");
  if (!authorization) return reply(401, { error: "Authentication required" });

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser();
  if (userError || !userData.user) return reply(401, { error: "Invalid session" });

  const db = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: role } = await db.from("user_roles")
    .select("role").eq("user_id", userData.user.id).maybeSingle();
  if (role?.role !== "admin") return reply(403, { error: "Admin access required" });

  let payoutId: string;
  try {
    const body = await req.json();
    payoutId = String(body?.payoutRequestId ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payoutId)) {
      return reply(400, { error: "A valid payout request ID is required" });
    }
  } catch {
    return reply(400, { error: "Invalid JSON body" });
  }

  const { data: enabledSetting } = await db.from("platform_settings")
    .select("value").eq("key", "paystack_payouts_enabled").maybeSingle();
  if (enabledSetting?.value !== true) {
    return reply(409, { error: "Automated payouts are disabled until Paystack live/test configuration is verified." });
  }

  const { data: payout, error: payoutError } = await db.from("payout_requests")
    .select("*").eq("id", payoutId).maybeSingle();
  if (payoutError || !payout) return reply(404, { error: "Payout request not found" });
  if (payout.status !== "pending") return reply(409, { error: "Only pending payout requests can be authorized." });
  if (payout.held_for_dispute) return reply(409, { error: "This payout is held for a dispute." });

  const { data: contest, error: contestError } = await db.from("contests")
    .select("id, organizer_id, status, dispute_deadline, dispute_hold_until, escrow_released, is_locked_for_audit, admin_frozen")
    .eq("id", payout.contest_id).maybeSingle();
  if (contestError || !contest) return reply(409, { error: "Contest eligibility could not be verified." });
  if (contest.organizer_id !== payout.organizer_id) return reply(409, { error: "Payout organizer does not match contest owner." });
  if (!["ended", "settled"].includes(contest.status)) return reply(409, { error: "Contest must be ended before payout." });
  if (contest.is_locked_for_audit) return reply(409, { error: "Contest is locked for audit." });
  if (contest.admin_frozen) return reply(409, { error: "Contest is frozen by an administrator." });
  if (contest.escrow_released) return reply(409, { error: "Escrow has already been released for this contest." });
  const holdUntil = contest.dispute_hold_until ?? contest.dispute_deadline;
  if (holdUntil && Date.parse(holdUntil) > Date.now()) return reply(409, { error: "The dispute window has not expired." });

  const { data: organizer, error: orgError } = await db.from("organizers")
    .select("id, organization_name, status, momo_number, momo_network, paystack_recipient_code")
    .eq("id", payout.organizer_id).maybeSingle();
  if (orgError || !organizer || organizer.status !== "approved") {
    return reply(409, { error: "Organizer must be approved before payout." });
  }
  if (!organizer.momo_number || !organizer.momo_network) return reply(409, { error: "Organizer MoMo details are incomplete." });
  if (organizer.momo_number.replace(/\D/g, "").length < 9) return reply(409, { error: "Organizer MoMo number is invalid." });

  const amountGhs = Number(payout.net_payout_ghs);
  if (!Number.isFinite(amountGhs) || amountGhs <= 0 || Math.round(amountGhs * 100) < 100) {
    return reply(409, { error: "Payout amount must be at least GH₵1.00." });
  }
  const amountPesewas = Math.round(amountGhs * 100);
  if (Math.abs(amountGhs - Number(payout.net_payout_ghs)) > 0.001) {
    return reply(409, { error: "Payout amount is invalid." });
  }

  // Validate the request against successful, server-recorded transactions and prior payouts.
  const { data: txs, error: txError } = await db.from("transactions")
    .select("organizer_revenue_ghs").eq("contest_id", payout.contest_id).eq("status", "success");
  if (txError) return reply(503, { error: "Verified revenue could not be loaded." });
  const { data: previous, error: prevError } = await db.from("payout_requests")
    .select("net_payout_ghs,status").eq("contest_id", payout.contest_id).neq("id", payout.id)
    .in("status", ["processing", "paid"]);
  if (prevError) return reply(503, { error: "Prior payouts could not be verified." });
  const verifiedRevenue = (txs ?? []).reduce((sum: number, tx: any) => sum + Number(tx.organizer_revenue_ghs || 0), 0);
  const alreadyCommitted = (previous ?? []).reduce((sum: number, p: any) => sum + Number(p.net_payout_ghs || 0), 0);
  const available = Math.round((verifiedRevenue - alreadyCommitted) * 100) / 100;
  if (amountGhs > available + 0.001) return reply(409, { error: "Requested payout exceeds verified available organizer revenue." });

  // Claim the request before any provider call. Concurrent clicks cannot claim it twice.
  const transferReference = `stz-payout-${payout.id.replaceAll("-", "")}`.toLowerCase();
  const { data: claimed, error: claimError } = await db.from("payout_requests")
    .update({
      status: "processing",
      authorized_by: userData.user.id,
      authorized_at: new Date().toISOString(),
      paystack_transfer_reference: transferReference,
      transfer_amount_pesewas: amountPesewas,
      paystack_transfer_status: "initiating",
      paystack_transfer_failure: null,
    })
    .eq("id", payout.id).eq("status", "pending").select("id").maybeSingle();
  if (claimError || !claimed) return reply(409, { error: "Payout was already claimed or changed. Refresh the dashboard." });

  try {
    let recipientCode = organizer.paystack_recipient_code as string | null;
    if (!recipientCode) {
      const networkMap: Record<string, string> = { MTN: "MTN", Telecel: "VOD", AT: "ATL", AirtelTigo: "ATL" };
      const bankCode = networkMap[String(organizer.momo_network)];
      if (!bankCode) throw new Error("Unsupported MoMo network.");
      const recipient = await paystack("/transferrecipient", {
        type: "mobile_money",
        name: organizer.organization_name,
        account_number: organizer.momo_number.replace(/\s+/g, ""),
        bank_code: bankCode,
        currency: "GHS",
      }, paystackSecret);
      recipientCode = recipient.recipient_code;
      if (!recipientCode) throw new Error("Paystack did not return a recipient code.");
      await db.from("organizers").update({ paystack_recipient_code: recipientCode }).eq("id", organizer.id);
    }

    const transfer = await paystack("/transfer", {
      source: "balance",
      amount: amountPesewas,
      recipient: recipientCode,
      reference: transferReference,
      reason: `Steeze Votes organizer payout ${payout.id}`,
      currency: "GHS",
    }, paystackSecret);

    await db.from("payout_requests").update({
      paystack_transfer_code: transfer.transfer_code ?? null,
      paystack_transfer_status: transfer.status ?? "pending",
      momo_transaction_ref: transfer.transfer_code ?? transferReference,
      transfer_updated_at: new Date().toISOString(),
    }).eq("id", payout.id).eq("paystack_transfer_reference", transferReference).eq("paystack_transfer_status", "initiating");

    await db.from("audit_logs").insert({
      actor_id: userData.user.id,
      action: "payout.transfer_initiated",
      target_table: "payout_requests",
      target_id: payout.id,
      details: { amount_ghs: amountGhs, amount_pesewas: amountPesewas, network: organizer.momo_network, transfer_reference: transferReference, provider_status: transfer.status ?? "pending" },
    });
    return reply(200, { success: true, mode: paystackMode, testOnly: paystackMode === "test", status: "processing", reference: transferReference, message: paystackMode === "test" ? "Paystack test transfer initiated. No real money moves in test mode; the payout remains processing until reconciliation confirms the provider result." : "Transfer initiated. The payout remains processing until Paystack confirms its final outcome." });
  } catch (error) {
    // Keep the request processing with the same reference: never generate a new reference after a timeout.
    const message = error instanceof Error ? error.message : "Provider response was inconclusive.";
    await db.from("payout_requests").update({
      paystack_transfer_status: "unknown",
      paystack_transfer_failure: message.slice(0, 400),
      transfer_updated_at: new Date().toISOString(),
    }).eq("id", payout.id).eq("paystack_transfer_reference", transferReference).eq("paystack_transfer_status", "initiating");
    await db.from("audit_logs").insert({
      actor_id: userData.user.id,
      action: "payout.transfer_inconclusive",
      target_table: "payout_requests",
      target_id: payout.id,
      details: { transfer_reference: transferReference, error: message.slice(0, 300) },
    });
    return reply(202, { success: false, status: "processing", reference: transferReference, message: "Paystack did not return a conclusive result. Do not retry with a new reference; reconcile this transfer first." });
  }
});
