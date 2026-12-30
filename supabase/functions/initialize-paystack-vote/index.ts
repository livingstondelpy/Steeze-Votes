import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const appOrigin = Deno.env.get("APP_ORIGIN") ?? "https://steezevotes.vercel.app";
// Only this project's own Vercel preview addresses may be used as a return address, so test payments can come back to a preview.
const PREVIEW_ORIGIN_RE = /^https:\/\/steezevotes(-[a-z0-9-]+)?-livingstondelpys-projects\.vercel\.app$/;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-requested-with",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers });
}
function feeFor(amount: number) {
  return Math.max(0.20, Math.round(amount * 0.0195 * 100) / 100);
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackMode = Deno.env.get("PAYSTACK_MODE") ?? "test";
  const secret = paystackMode === "test"
    ? Deno.env.get("PAYSTACK_TEST_SECRET_KEY")
    : paystackMode === "live"
      ? Deno.env.get("PAYSTACK_LIVE_SECRET_KEY")
      : undefined;
  if (!url || !serviceKey || !secret) return reply(503, { error: "Paystack checkout is not configured." });

  let body: any;
  try { body = await req.json(); } catch { return reply(400, { error: "Invalid request body." }); }
  const contestId = String(body?.contestId ?? "");
  const nomineeId = String(body?.nomineeId ?? "");
  const voteCount = Number(body?.voteCount);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const phone = String(body?.phone ?? "").replace(/\D/g, "");
  const networkRaw = String(body?.momoNetwork ?? "").trim();
  const networkKey = networkRaw.toLowerCase().replace(/[()\s_-]/g, "");
  const networkMap: Record<string, string> = {
    mtn: "MTN",
    telecel: "Telecel",
    vodafone: "Telecel",
    vod: "Telecel",
    at: "AT",
    airteltigo: "AT",
    airteltigomoney: "AT",
    tigo: "AT",
  };
  const momoNetwork = networkMap[networkKey];
  const phoneLocal = phone.startsWith("233") ? "0" + phone.slice(3) : phone;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const invalidFields: string[] = [];
  if (!uuid.test(contestId)) invalidFields.push("contest");
  if (!uuid.test(nomineeId)) invalidFields.push("nominee");
  if (!Number.isInteger(voteCount) || voteCount < 1 || voteCount > 100000) invalidFields.push("vote quantity");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalidFields.push("email");
  if (!/^0\d{9}$/.test(phoneLocal)) invalidFields.push("Ghanaian MoMo number");
  if (!momoNetwork) invalidFields.push("mobile money network");
  if (invalidFields.length) {
    return reply(400, { error: "Some payment details are missing or invalid.", details: invalidFields });
  }

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // The Admin maintenance kill switch must block new charges server-side, not only in the UI.
  const { data: platformSettings, error: platformSettingsError } = await db
    .from("platform_settings")
    .select("key,value")
    .in("key", ["maintenance_mode", "platform_live"]);
  if (platformSettingsError) {
    return reply(503, { error: "Platform status could not be verified. New checkouts are temporarily unavailable." });
  }
  const platformSetting = (key: string) => (platformSettings ?? []).find((row: any) => row.key === key)?.value;
  const maintenanceMode = platformSetting("maintenance_mode") === true ||
    platformSetting("maintenance_mode") === "true" ||
    platformSetting("platform_live") === false ||
    platformSetting("platform_live") === "false";
  if (maintenanceMode) {
    return reply(503, { error: "SteezeVotes is temporarily under maintenance. No new payment was initiated." });
  }

  const { data: contest, error: contestError } = await db.from("contests")
    .select("id,title,status,contest_type,price_per_vote,start_date,end_date,is_locked_for_audit,admin_frozen,escrow_released,payout_status").eq("id", contestId).maybeSingle();
  if (contestError || !contest || contest.status !== "active" || contest.contest_type !== "paid") {
    return reply(409, { error: "This paid contest is not currently accepting votes." });
  }
  // Contests are not switched to "ended" automatically, so the dates must be enforced here.
  const nowMs = Date.now();
  const startMs = Date.parse(String(contest.start_date));
  const endMs = Date.parse(String(contest.end_date));
  if (Number.isFinite(startMs) && nowMs < startMs) {
    return reply(409, { error: "Voting has not started yet for this contest." });
  }
  if (Number.isFinite(endMs) && nowMs >= endMs) {
    return reply(409, { error: "Voting has ended for this contest." });
  }

  // Match verification safeguards before opening a paid checkout. Once a contest
  // is frozen, locked, settled, or has a payout request, do not initiate a new charge.
  if (contest.is_locked_for_audit === true || contest.admin_frozen === true ||
      contest.escrow_released === true ||
      ["processing", "paid", "held"].includes(String(contest.payout_status ?? "").toLowerCase())) {
    return reply(409, { error: "Voting is temporarily unavailable while this contest is under review or payout processing." });
  }
  const { count: payoutRequestCount, error: payoutCountError } = await db
    .from("payout_requests")
    .select("id", { count: "exact", head: true })
    .eq("contest_id", contestId);
  if (payoutCountError) {
    return reply(503, { error: "Could not safely check payout status. Please retry shortly." });
  }
  if (Number(payoutRequestCount ?? 0) > 0) {
    return reply(409, { error: "Voting is closed while this contest has a payout request under review." });
  }
  const { data: nominee, error: nomineeError } = await db.from("nominees")
    .select("id,contest_id,name,stage_name,status").eq("id", nomineeId).maybeSingle();
  if (nomineeError || !nominee || nominee.contest_id !== contestId ||
      (nominee.status && !["approved", "active"].includes(String(nominee.status).toLowerCase()))) {
    return reply(409, { error: "This nominee is not eligible to receive votes." });
  }

  // Prefer the exact active bundle configured by the organizer; otherwise use the server-side per-vote rate.
  const customVotes = body?.customVotes === true;
  const unitPrice = Number(contest.price_per_vote);
  let tier: any = null;
  if (!customVotes) {
    const { data, error: tierError } = await db.from("bundle_tiers")
      .select("votes,price_ghs").eq("contest_id", contestId).eq("votes", voteCount).eq("is_active", true)
      .limit(1).maybeSingle();
    if (tierError) return reply(503, { error: "Could not validate contest vote pricing." });
    tier = data;
  }
  const amountGhs = tier ? Number(tier.price_ghs) : unitPrice * voteCount;
  if (!Number.isFinite(amountGhs) || amountGhs <= 0 || (!tier && (!Number.isFinite(unitPrice) || unitPrice <= 0))) {
    return reply(409, { error: "This vote bundle does not have a valid server-side price." });
  }
  const feeGhs = feeFor(amountGhs);
  const totalGhs = Math.round((amountGhs + feeGhs) * 100) / 100;
  const reference = `STZV-${crypto.randomUUID().replaceAll("-", "")}`;
  const metadata = {
    contestId, nomineeId, voteCount, voterPhone: phoneLocal, momoNetwork,
    amountGhs: Math.round(amountGhs * 100) / 100,
    totalChargedGhs: totalGhs,
    customVotes,
    platform: "steeze-votes",
  };

  const requestedOrigin = String(body?.returnOrigin ?? "").trim().replace(/\/$/, "");
  const returnOrigin = PREVIEW_ORIGIN_RE.test(requestedOrigin) ? requestedOrigin : appOrigin.replace(/\/$/, "");

  const response = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      amount: Math.round(totalGhs * 100),
      currency: "GHS",
      reference,
      callback_url: `${returnOrigin}/?paystack=verify`,
      channels: ["mobile_money"],
      metadata,
      mobile_money: { phone: phoneLocal, provider: momoNetwork === "MTN" ? "mtn" : momoNetwork === "Telecel" ? "vod" : "atl" },
    }),
  });
  let result: any;
  try { result = await response.json(); } catch { return reply(502, { error: "Paystack returned an unreadable response." }); }
  if (!response.ok || result?.status !== true || !result?.data?.authorization_url) {
    return reply(502, { error: typeof result?.message === "string" ? result.message : "Could not start Paystack checkout." });
  }
  return reply(200, {
    success: true,
    reference,
    authorizationUrl: result.data.authorization_url,
    accessCode: result.data.access_code,
    amountGhs,
    feeGhs,
    totalChargedGhs: totalGhs,
  });
});
