import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: cors });

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const randomHex = (length: number) => {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return hex(bytes);
};
const randomOtp = () => {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(100000 + (bytes[0] % 900000));
};
const normalizePhone = (input: string) => {
  const digits = (input || "").replace(/\D/g, "");
  if (digits.startsWith("233") && digits.length === 12) return digits;
  if (digits.startsWith("0") && digits.length === 10) return "233" + digits.slice(1);
  if (digits.length === 9) return "233" + digits;
  throw new Error("Enter a valid Ghanaian mobile number.");
};
const keyedHash = async (value: string) => {
  const secret = Deno.env.get("OTP_HASH_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret) throw new Error("OTP security configuration is missing.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
};
const getClientIp = (req: Request) => {
  // Use edge-populated headers only. Never accept an IP supplied in the JSON body.
  return req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "unknown";
};
const phoneHashFor = async (db: any, phone: string) => {
  const { data, error } = await db.rpc("hash_phone", { p_phone: phone });
  if (error || typeof data !== "string" || !data) throw new Error("Could not securely process the phone number.");
  return data;
};
const getDb = () => {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Server configuration is missing.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};
const bmsSendOtp = async (phone: string, code: string) => {
  const key = Deno.env.get("BMS_API_KEY");
  const sender = Deno.env.get("BMS_OTP_SENDER_ID");
  if (!key || !sender) throw new Error("SMS OTP is not configured. Sender ID approval may still be pending.");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch("https://api.mnotify.com/api/send/otp?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ recipient: phone, sender, code }),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.status === "error" || data.code === "error") {
      throw new Error("The SMS provider could not accept the OTP. Please try again later.");
    }
  } finally {
    clearTimeout(timeout);
  }
};
const reserveSend = async (db: any, purpose: string, phoneHash: string, ipHash: string, contestId: string | null) => {
  const { data, error } = await db.rpc("reserve_phone_otp_send", {
    p_purpose: purpose, p_phone_hash: phoneHash, p_ip_hash: ipHash, p_contest_id: contestId,
  });
  if (error) throw new Error("Could not securely reserve an OTP request.");
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.allowed) {
    const messages: Record<string, string> = {
      resend_cooldown: "Please wait at least 60 seconds before requesting another code.",
      phone_daily_limit: "The daily SMS limit for this phone number has been reached.",
      phone_contest_daily_limit: "The daily SMS limit for this phone number and contest has been reached.",
      ip_daily_limit: "Too many SMS requests from this network today.",
    };
    throw new Error(messages[row?.reason] || "OTP requests are temporarily limited.");
  }
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { success: false, message: "Method not allowed." });

  try {
    const body = await req.json();
    const action = String(body?.action || "");
    const db = getDb();

    if (action === "request_free_vote_otp" || action === "request_my_votes_otp") {
      const purpose = action === "request_free_vote_otp" ? "free_vote" : "my_votes";
      const phone = normalizePhone(String(body.phone || ""));
      const contestId = purpose === "free_vote" ? String(body.contestId || "") : null;
      if (purpose === "free_vote" && !/^[0-9a-f-]{36}$/i.test(contestId || "")) {
        return reply(400, { success: false, message: "Choose a valid contest." });
      }
      const phoneHash = await phoneHashFor(db, phone);
      const ipHash = await keyedHash("ip:" + getClientIp(req));
      await reserveSend(db, purpose, phoneHash, ipHash, contestId);

      const otp = randomOtp();
      const challengeId = crypto.randomUUID();
      const otpHash = await keyedHash("otp:" + challengeId + ":" + phone + ":" + otp);
      await bmsSendOtp(phone, otp);
      const { error } = await db.from("phone_otp_challenges").insert({
        id: challengeId, purpose, phone_hash: phoneHash, contest_id: contestId,
        otp_hash: otpHash, expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(), attempts: 0,
      });
      if (error) throw new Error("The code could not be securely registered. Please request a new code.");
      return reply(200, { success: true, challengeId, message: "Verification code sent. It expires in 5 minutes." });
    }

    if (action === "verify_free_vote_otp") {
      const phone = normalizePhone(String(body.phone || ""));
      const contestId = String(body.contestId || "");
      const nomineeId = String(body.nomineeId || "");
      const challengeId = String(body.challengeId || "");
      const code = String(body.code || "").trim();
      if (!/^\d{6}$/.test(code)) return reply(400, { success: false, message: "Enter the 6-digit code." });

      const phoneHash = await keyedHash("phone:" + phone);
      const { data: challenge, error } = await db.from("phone_otp_challenges")
        .select("id,purpose,phone_hash,contest_id,otp_hash,expires_at,attempts,verified_at,consumed_at")
        .eq("id", challengeId).maybeSingle();
      if (error || !challenge || challenge.purpose !== "free_vote" || challenge.phone_hash !== phoneHash ||
          challenge.contest_id !== contestId || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) {
        return reply(400, { success: false, message: "The code expired or is invalid. Request a new code." });
      }
      if (challenge.attempts >= 5) return reply(429, { success: false, message: "Too many incorrect attempts. Request a new code." });

      const expected = await keyedHash("otp:" + challengeId + ":" + phone + ":" + code);
      if (expected !== challenge.otp_hash) {
        await db.from("phone_otp_challenges").update({ attempts: challenge.attempts + 1 })
          .eq("id", challengeId).eq("attempts", challenge.attempts);
        return reply(400, { success: false, message: "Incorrect code. Check the SMS and try again." });
      }

      const { data: verified, error: verifyError } = await db.from("phone_otp_challenges")
        .update({ verified_at: new Date().toISOString() })
        .eq("id", challengeId).eq("attempts", challenge.attempts)
        .is("verified_at", null).is("consumed_at", null).select("id").maybeSingle();
      if (verifyError || !verified) return reply(409, { success: false, message: "This code has already been used or is being verified." });

      const receiptCode = "STZ-F-" + randomHex(16).toUpperCase();
      const { data: vote, error: voteError } = await db.rpc("cast_free_vote", {
        p_contest_id: contestId, p_nominee_id: nomineeId, p_phone: "+" + phone,
        p_otp_challenge_id: challengeId, p_receipt_code: receiptCode,
      });
      if (voteError) return reply(400, { success: false, message: "The free vote could not be recorded. Please try again." });
      const result = typeof vote === "string" ? JSON.parse(vote) : vote;
      if (!result?.success) {
        const messages: Record<string, string> = {
          already_voted: "This phone number has already used its free vote for this contest.",
          contest_not_eligible: "Voting is paused, locked, or has ended for this contest.",
          nominee_not_eligible: "This nominee is not eligible for voting.",
          otp_not_verified: "Verify your phone number before voting.",
          otp_already_used: "This code has already been used.",
        };
        return reply(400, { success: false, message: messages[result?.error] || "The vote could not be recorded." });
      }
      return reply(200, { success: true, receipt: {
        receiptCode: result.receipt_code, contestId, nomineeId, voteCount: 1, voteType: "free",
        createdAt: new Date().toISOString(), status: "recorded",
      } });
    }

    return reply(400, { success: false, message: "Unknown action." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed.";
    return reply(400, { success: false, message });
  }
});
