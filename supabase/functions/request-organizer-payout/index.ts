import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "https://steezevotes.vercel.app",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers });
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed" });
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return reply(503, { error: "Payout request service is not configured." });
  const authorization = req.headers.get("Authorization");
  if (!authorization) return reply(401, { error: "Sign in as the organizer first." });
  const auth = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: authError } = await auth.auth.getUser();
  if (authError || !userData.user) return reply(401, { error: "Organizer session is invalid. Sign in again." });
  let contestId = "";
  try { contestId = String((await req.json())?.contestId ?? ""); } catch { return reply(400, { error: "Invalid request body." }); }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contestId)) {
    return reply(400, { error: "A valid contest is required." });
  }
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: payoutSetting, error: payoutSettingError } = await db.from("platform_settings").select("value").eq("key", "paystack_payouts_enabled").maybeSingle();
  if (payoutSettingError) return reply(503, { error: "Could not verify payout availability. Try again later." });
  if (!(payoutSetting?.value === true || payoutSetting?.value === "true")) {
    return reply(409, { error: "Payout requests are temporarily disabled by SteezeVotes Admin. Your recorded earnings remain unchanged." });
  }
  const { data: organizer, error: orgError } = await db.from("organizers").select("id,organization_name,status,momo_number,momo_network").eq("id", userData.user.id).maybeSingle();
  if (orgError || !organizer || organizer.status !== "approved") return reply(403, { error: "An approved organizer account is required." });
  if (!organizer.momo_number || !organizer.momo_network || organizer.momo_number.replace(/\D/g, "").length < 9) {
    return reply(409, { error: "Add valid MoMo details to your organizer profile before requesting payout." });
  }
  const { data: contest, error: contestError } = await db.from("contests").select("id,title,organizer_id,status,end_date,dispute_hold_until,dispute_deadline,is_locked_for_audit,admin_frozen,escrow_released").eq("id", contestId).maybeSingle();
  if (contestError || !contest || contest.organizer_id !== userData.user.id) return reply(404, { error: "Contest not found for this organizer." });
  const endedByTime = contest.end_date && Date.parse(contest.end_date) <= Date.now();
  if (!endedByTime && !["ended", "settled"].includes(String(contest.status))) return reply(409, { error: "Payouts can only be requested after voting has ended." });
  if (contest.is_locked_for_audit) return reply(409, { error: "This contest is locked for audit." });
  if (contest.admin_frozen) return reply(409, { error: "This contest is frozen by an administrator." });
  if (contest.escrow_released) return reply(409, { error: "Escrow has already been released for this contest." });
  const { data: existing, error: existingError } = await db.from("payout_requests").select("id,status").eq("contest_id", contestId).in("status", ["pending", "processing", "paid", "held"]).limit(1).maybeSingle();
  if (existingError) return reply(503, { error: "Could not check existing payout requests." });
  if (existing) return reply(409, { error: `A payout request already exists with status ${existing.status} for this contest. Review or resolve the existing request instead of creating another.` });
  const { data: txs, error: txError } = await db.from("transactions").select("amount_ghs,organizer_revenue_ghs,rss_commission_ghs").eq("contest_id", contestId).eq("status", "success");
  if (txError) return reply(503, { error: "Could not calculate verified revenue." });
  const totals = (txs ?? []).reduce((acc: { gross: number; net: number; fee: number }, tx: any) => {
    acc.gross += Number(tx.amount_ghs || 0);
    acc.net += Number(tx.organizer_revenue_ghs || 0);
    acc.fee += Number(tx.rss_commission_ghs || 0);
    return acc;
  }, { gross: 0, net: 0, fee: 0 });
  const gross = Math.round(totals.gross * 100) / 100;
  const net = Math.round(totals.net * 100) / 100;
  const fee = Math.round(totals.fee * 100) / 100;
  if (net < 1) return reply(409, { error: "There is not enough verified organizer revenue to request a payout." });
  const { data: payout, error: insertError } = await db.from("payout_requests").insert({
    contest_id: contestId,
    organizer_id: userData.user.id,
    gross_revenue_ghs: gross,
    rss_fee_ghs: fee,
    net_payout_ghs: net,
    status: "pending",
    momo_network: organizer.momo_network,
    momo_number: organizer.momo_number,
    held_for_dispute: false,
    admin_notes: "Submitted by organizer; awaiting single-admin review and dispute-window checks.",
  }).select("id,contest_id,organizer_id,gross_revenue_ghs,rss_fee_ghs,net_payout_ghs,status,momo_network,momo_number,requested_at").single();
  if (insertError || !payout) return reply(409, { error: "Could not create the payout request. Refresh and check whether a request already exists." });
  await db.from("contests").update({ payout_status: "pending" }).eq("id", contestId);
  await db.from("audit_logs").insert({ actor_id: userData.user.id, action: "payout.requested", target_table: "payout_requests", target_id: payout.id, details: { contest_id: contestId, gross_revenue_ghs: gross, rss_fee_ghs: fee, net_payout_ghs: net } });
  return reply(200, { success: true, payout, message: `Payout request for GH₵${net.toFixed(2)} submitted. It will remain pending until reviewed and the dispute window has passed.` });
});
