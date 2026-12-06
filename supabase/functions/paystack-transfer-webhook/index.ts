import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = { "Content-Type": "application/json" };

async function hmacSha512(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });
  const paystackMode = Deno.env.get("PAYSTACK_MODE") ?? "test";
  const secret = paystackMode === "test"
    ? Deno.env.get("PAYSTACK_TEST_SECRET_KEY")
    : paystackMode === "live"
      ? Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")
      : undefined;
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !url || !serviceKey) return reply(503, { error: "Webhook is not configured" });

  const raw = await req.text();
  const received = req.headers.get("x-paystack-signature") ?? "";
  const expected = await hmacSha512(secret, raw);
  if (!safeEqual(received, expected)) return reply(401, { error: "Invalid signature" });

  let event: any;
  try { event = JSON.parse(raw); } catch { return reply(400, { error: "Invalid JSON" }); }
  const eventType = String(event?.event ?? "");
  const data = event?.data ?? {};
  if (!["transfer.success", "transfer.failed", "transfer.reversed"].includes(eventType)) {
    return reply(200, { received: true, ignored: true });
  }
  const reference = String(data?.reference ?? "");
  if (!reference.startsWith("stz-payout-")) return reply(200, { received: true, ignored: true });

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const eventKey = await hmacSha512(secret, `${eventType}:${reference}:${String(data?.transfer_code ?? "")}:${raw}`);
  const { error: eventInsertError } = await db.from("paystack_webhook_events").insert({
    event_key: eventKey,
    event_type: eventType,
    transfer_code: data?.transfer_code ?? null,
    transfer_reference: reference,
    payload: event,
  });
  if (eventInsertError) {
    if (eventInsertError.code !== "23505") return reply(500, { error: "Could not persist webhook event" });
    const { data: priorEvent, error: priorError } = await db.from("paystack_webhook_events")
      .select("processed_at").eq("event_key", eventKey).maybeSingle();
    if (priorError) return reply(500, { error: "Could not inspect prior webhook event" });
    if (priorEvent?.processed_at) return reply(200, { received: true, duplicate: true });
    // An earlier attempt failed before completion; retry the idempotent database update.
    await db.from("paystack_webhook_events").update({ processing_error: null }).eq("event_key", eventKey);
  }

  const { data: payout, error: payoutError } = await db.from("payout_requests")
    .select("id, net_payout_ghs, transfer_amount_pesewas, paystack_transfer_code, status")
    .eq("paystack_transfer_reference", reference).maybeSingle();
  if (payoutError || !payout) {
    await db.from("paystack_webhook_events").update({ processing_error: "No payout matched reference" }).eq("event_key", eventKey);
    return reply(200, { received: true, matched: false });
  }
  if (Number(data?.amount) !== Number(payout.transfer_amount_pesewas) || String(data?.currency ?? "").toUpperCase() !== "GHS") {
    await db.from("paystack_webhook_events").update({ processing_error: "Amount or currency mismatch" }).eq("event_key", eventKey);
    return reply(200, { received: true, matched: true, rejected: "amount_currency_mismatch" });
  }
  if (payout.paystack_transfer_code && data?.transfer_code && payout.paystack_transfer_code !== data.transfer_code) {
    await db.from("paystack_webhook_events").update({ processing_error: "Transfer code mismatch" }).eq("event_key", eventKey);
    return reply(200, { received: true, matched: true, rejected: "transfer_code_mismatch" });
  }

  const statusMap: Record<string, string> = {
    "transfer.success": "paid",
    "transfer.failed": "held",
    "transfer.reversed": "held",
  };
  const providerStatus = String(data?.status ?? eventType.replace("transfer.", ""));

  // Never let an out-of-order success/failure event silently overwrite a held payout.
  // A reversal is the only provider event allowed to move an already-paid payout to held.
  if (payout.status === "held" && eventType !== "transfer.reversed") {
    await db.from("paystack_webhook_events").update({ processed_at: new Date().toISOString() }).eq("event_key", eventKey);
    return reply(200, { received: true, status: "held", ignored: "payout_requires_manual_reconciliation" });
  }
  if (payout.status === "paid" && eventType !== "transfer.reversed") {
    await db.from("paystack_webhook_events").update({ processed_at: new Date().toISOString() }).eq("event_key", eventKey);
    return reply(200, { received: true, status: "paid", ignored: "already_paid" });
  }

  const nextStatus = statusMap[eventType];
  // Compare-and-set the status so concurrent/out-of-order webhooks cannot overwrite
  // a state that changed after the payout was read above.
  const allowedPriorStatuses = eventType === "transfer.reversed" ? ["processing", "paid"] : ["processing"];
  const { data: updatedPayout, error: updateError } = await db.from("payout_requests").update({
    status: nextStatus,
    paystack_transfer_code: data?.transfer_code ?? payout.paystack_transfer_code,
    paystack_transfer_status: providerStatus,
    momo_transaction_ref: data?.transfer_code ?? reference,
    paystack_transfer_failure: eventType === "transfer.success" ? null : String(data?.reason ?? eventType).slice(0, 400),
    processed_at: eventType === "transfer.success" ? new Date().toISOString() : null,
    transfer_updated_at: new Date().toISOString(),
  }).eq("id", payout.id).eq("paystack_transfer_reference", reference)
    .in("status", allowedPriorStatuses).select("id").maybeSingle();
  if (updateError) {
    await db.from("paystack_webhook_events").update({ processing_error: updateError.message }).eq("event_key", eventKey);
    return reply(500, { error: "Failed to update payout" });
  }
  if (!updatedPayout) {
    // Another webhook already moved this payout to a terminal/held state.
    await db.from("paystack_webhook_events").update({ processed_at: new Date().toISOString(), processing_error: null }).eq("event_key", eventKey);
    return reply(200, { received: true, status: payout.status, ignored: "payout_state_changed_during_processing" });
  }

  await db.from("audit_logs").insert({
    actor_id: null,
    action: `payout.${eventType.replace(".", "_")}`,
    target_table: "payout_requests",
    target_id: payout.id,
    details: { reference, transfer_code: data?.transfer_code ?? null, provider_status: providerStatus },
  });
  await db.from("paystack_webhook_events").update({ processed_at: new Date().toISOString() }).eq("event_key", eventKey);
  return reply(200, { received: true, status: nextStatus });
});
