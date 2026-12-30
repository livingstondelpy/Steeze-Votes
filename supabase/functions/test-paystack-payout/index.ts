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
    throw new Error(typeof json?.message === "string" ? json.message : "Paystack test request failed");
  }
  return json.data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const mode = Deno.env.get("PAYSTACK_MODE") ?? "test";
  const testSecret = Deno.env.get("PAYSTACK_TEST_SECRET_KEY");

  // This diagnostic endpoint must never call Paystack with a live key.
  if (mode !== "test") return reply(409, { error: "Payout diagnostics only run when PAYSTACK_MODE is test." });
  if (!supabaseUrl || !anonKey || !serviceKey || !testSecret || !testSecret.startsWith("sk_test_")) {
    return reply(503, { error: "Paystack test mode is not configured. Check PAYSTACK_MODE and PAYSTACK_TEST_SECRET_KEY." });
  }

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

  let payoutRequestId = "";
  try {
    const body = await req.json();
    payoutRequestId = String(body?.payoutRequestId ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payoutRequestId)) {
      return reply(400, { error: "A valid payout request ID is required" });
    }
  } catch {
    return reply(400, { error: "Invalid JSON body" });
  }

  const { data: payout, error: payoutError } = await db.from("payout_requests")
    .select("id, organizer_id, status").eq("id", payoutRequestId).maybeSingle();
  if (payoutError || !payout) return reply(404, { error: "Payout request not found" });
  if (payout.status !== "pending") return reply(409, { error: "Only a pending payout request can be used for this isolated test." });

  const { data: organizer, error: organizerError } = await db.from("organizers")
    .select("id, organization_name, momo_number, momo_network").eq("id", payout.organizer_id).maybeSingle();
  if (organizerError || !organizer) return reply(409, { error: "Organizer details could not be loaded." });
  if (!organizer.momo_number || !organizer.momo_network) return reply(409, { error: "Organizer MoMo details are incomplete." });

  const networkMap: Record<string, string> = { MTN: "MTN", Telecel: "VOD", AT: "ATL", AirtelTigo: "ATL" };
  const bankCode = networkMap[String(organizer.momo_network)];
  if (!bankCode) return reply(409, { error: "Unsupported MoMo network for the test." });

  try {
    const recipient = await paystack("/transferrecipient", {
      type: "mobile_money",
      name: organizer.organization_name || "SteezeVotes Test Recipient",
      account_number: organizer.momo_number.replace(/\s+/g, ""),
      bank_code: bankCode,
      currency: "GHS",
    }, testSecret);
    if (!recipient?.recipient_code) throw new Error("Paystack did not return a test recipient code.");

    const reference = `stz-test-${crypto.randomUUID()}`.toLowerCase();
    const transfer = await paystack("/transfer", {
      source: "balance",
      amount: 100,
      recipient: recipient.recipient_code,
      reference,
      reason: "SteezeVotes isolated Paystack test-mode diagnostic",
      currency: "GHS",
    }, testSecret);

    return reply(200, {
      success: true,
      mode: "test",
      testOnly: true,
      payoutRequestId,
      recipientCreated: true,
      transferInitiated: true,
      amountGhs: 1,
      reference,
      transferCode: transfer.transfer_code ?? null,
      providerStatus: transfer.status ?? "unknown",
      note: "This used the Paystack test secret key and a separate test reference. The real payout request and its status were not modified; no real money was transferred.",
    });
  } catch (error) {
    return reply(502, {
      success: false,
      mode: "test",
      testOnly: true,
      payoutRequestId,
      error: error instanceof Error ? error.message : "Paystack test request failed.",
      note: "The real payout request was not modified. No live key is used by this endpoint.",
    });
  }
});