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
  // Prefer proxy-populated client IP headers; if X-Forwarded-For is used,
  // take the last hop appended by the platform rather than the first client-supplied value.
  const forwarded = req.headers.get("x-forwarded-for");
  const lastForwardedHop = forwarded?.split(",").map((value) => value.trim()).filter(Boolean).at(-1);
  return req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || lastForwardedHop || "unknown";
};
const phoneHashVariantsFor = async (db: any, phone: string) => {
  const local = "0" + phone.slice(3);
  const national = phone.slice(3);
  const variants = [...new Set([phone, "+" + phone, local, national, "+" + local])];
  const hashes = await Promise.all(variants.map(async (value) => {
    const { data, error } = await db.rpc("hash_phone", { p_phone: value });
    if (error || typeof data !== "string" || !data) throw new Error("Could not securely process the phone number.");
    return data;
  }));
  return [...new Set(hashes)];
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
    const accepted = response.ok && data?.status === "success" &&
      (String(data?.code) === "2000" || String(data?.code) === "200");
    if (!accepted) {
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

    // Keep the maintenance switch enforced on the server for new free-vote challenges
    // and vote casting. My Votes OTP remains available, and paid checkout verification
    // is intentionally handled by a separate endpoint so completed payments can reconcile.
    if (action === "request_free_vote_otp" || action === "verify_free_vote_otp") {
      const { data: platformSettings, error: platformSettingsError } = await db
        .from("platform_settings")
        .select("key,value")
        .in("key", ["maintenance_mode", "platform_live"]);
      if (platformSettingsError) {
        return reply(503, { success: false, message: "Platform status could not be verified. Free voting is temporarily unavailable." });
      }
      const platformSetting = (key: string) => (platformSettings ?? []).find((row: any) => row.key === key)?.value;
      const maintenanceMode = platformSetting("maintenance_mode") === true ||
        platformSetting("maintenance_mode") === "true" ||
        platformSetting("platform_live") === false ||
        platformSetting("platform_live") === "false";
      if (maintenanceMode) {
        return reply(503, { success: false, message: "Free voting is temporarily unavailable while SteezeVotes is under maintenance." });
      }
    }

    if (action === "request_free_vote_otp" || action === "request_my_votes_otp") {
      const purpose = action === "request_free_vote_otp" ? "free_vote" : "my_votes";
      const phone = normalizePhone(String(body.phone || ""));
      const contestId = purpose === "free_vote" ? String(body.contestId || "") : null;
      if (purpose === "free_vote" && !/^[0-9a-f-]{36}$/i.test(contestId || "")) {
        return reply(400, { success: false, message: "Choose a valid contest." });
      }
      if (purpose === "free_vote") {
        const { data: contest, error: contestError } = await db.from("contests")
          .select("id,contest_type,status,is_locked_for_audit,admin_frozen,start_date,end_date")
          .eq("id", contestId).maybeSingle();
        const now = Date.now();
        if (contestError || !contest || contest.contest_type !== "free" || contest.status !== "active" ||
            contest.is_locked_for_audit === true || contest.admin_frozen === true ||
            (contest.start_date && now < new Date(contest.start_date).getTime()) ||
            (contest.end_date && now >= new Date(contest.end_date).getTime())) {
          return reply(400, { success: false, message: "This free contest is paused, locked, or outside its voting period." });
        }
      }
      const phoneHash = await phoneHashFor(db, phone);
      if (purpose === "free_vote") {
        const { data: existingFreeVote, error: existingFreeVoteError } = await db.from("free_vote_records")
          .select("receipt_code").eq("contest_id", contestId).eq("phone_hash", phoneHash).maybeSingle();
        if (existingFreeVoteError) throw new Error("Could not check free-vote eligibility. Please try again.");
        if (existingFreeVote) {
          return reply(200, {
            success: false,
            code: "already_voted",
            message: "This phone number has already used its free vote for this contest.",
          });
        }
      }
      const ipHash = await keyedHash("ip:" + getClientIp(req));
      await reserveSend(db, purpose, phoneHash, ipHash, contestId);

      const otp = randomOtp();
      const challengeId = crypto.randomUUID();
      const otpHash = await keyedHash("otp:" + challengeId + ":" + phone + ":" + otp);
      const { error: challengeError } = await db.from("phone_otp_challenges").insert({
        id: challengeId, purpose, phone_hash: phoneHash, contest_id: contestId,
        otp_hash: otpHash, expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(), attempts: 0,
      });
      if (challengeError) throw new Error("The code could not be securely registered. Please try again.");
      try {
        await bmsSendOtp(phone, otp);
      } catch {
        await db.from("phone_otp_challenges").delete().eq("id", challengeId).is("verified_at", null);
        throw new Error("The SMS provider could not send the code. Please try again later.");
      }
      return reply(200, { success: true, challengeId, message: "Verification code sent. It expires in 5 minutes." });
    }

    if (action === "verify_free_vote_otp") {
      const phone = normalizePhone(String(body.phone || ""));
      const contestId = String(body.contestId || "");
      const nomineeId = String(body.nomineeId || "");
      const challengeId = String(body.challengeId || "");
      const code = String(body.code || "").trim();
      if (!/^\d{6}$/.test(code)) return reply(400, { success: false, message: "Enter the 6-digit code." });

      const phoneHash = await phoneHashFor(db, phone);
      const { data: existingFreeVote, error: existingFreeVoteError } = await db.from("free_vote_records")
        .select("receipt_code").eq("contest_id", contestId).eq("phone_hash", phoneHash).maybeSingle();
      if (existingFreeVoteError) throw new Error("Could not check free-vote eligibility. Please try again.");
      if (existingFreeVote) {
        return reply(200, {
          success: false,
          code: "already_voted",
          message: "This phone number has already used its free vote for this contest.",
        });
      }
      const expected = await keyedHash("otp:" + challengeId + ":" + phone + ":" + code);
      const { data: verification, error: verifyError } = await db.rpc("verify_phone_otp_challenge", {
        p_challenge_id: challengeId, p_purpose: "free_vote", p_phone_hash: phoneHash,
        p_contest_id: contestId, p_code_hash: expected,
      });
      const verified = typeof verification === "string" ? JSON.parse(verification) : verification;
      if (verifyError || !verified?.success) {
        const message = verified?.error === "attempt_limit"
          ? "Too many incorrect attempts. Request a new code."
          : verified?.error === "incorrect_code"
          ? "Incorrect code. Check the SMS and try again."
          : "The code expired, was already used, or is invalid. Request a new code.";
        return reply(verified?.error === "attempt_limit" ? 429 : 400, { success: false, message });
      }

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
        return reply(result?.error === "already_voted" ? 200 : 400, {
          success: false,
          code: result?.error || "vote_failed",
          message: messages[result?.error] || "The vote could not be recorded.",
        });
      }
      return reply(200, { success: true, receipt: {
        receiptCode: result.receipt_code, contestId, nomineeId, voteCount: 1, voteType: "free",
        createdAt: new Date().toISOString(), status: "recorded",
      } });
    }

    if (action === "verify_my_votes_otp") {
      const phone = normalizePhone(String(body.phone || ""));
      const challengeId = String(body.challengeId || "");
      const code = String(body.code || "").trim();
      if (!/^\d{6}$/.test(code)) return reply(400, { success: false, message: "Enter the 6-digit code." });
      const phoneHash = await phoneHashFor(db, phone);
      const phoneHashVariants = await phoneHashVariantsFor(db, phone);
      const expected = await keyedHash("otp:" + challengeId + ":" + phone + ":" + code);
      const { data: verification, error: verifyError } = await db.rpc("verify_phone_otp_challenge", {
        p_challenge_id: challengeId, p_purpose: "my_votes", p_phone_hash: phoneHash,
        p_contest_id: null, p_code_hash: expected,
      });
      const verified = typeof verification === "string" ? JSON.parse(verification) : verification;
      if (verifyError || !verified?.success) {
        const message = verified?.error === "attempt_limit"
          ? "Too many incorrect attempts. Request a new code."
          : verified?.error === "incorrect_code"
          ? "Incorrect code. Check the SMS and try again."
          : "The code expired, was already used, or is invalid. Request a new code.";
        return reply(verified?.error === "attempt_limit" ? 429 : 400, { success: false, message });
      }
      const token = randomHex(32);
      const tokenHash = await keyedHash("lookup-token:" + token);
      const { error: sessionError } = await db.from("my_votes_lookup_sessions").insert({
        token_hash: tokenHash, phone_hash: phoneHash, phone_hash_variants: phoneHashVariants,
        expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      });
      if (sessionError) throw new Error("Could not create a secure lookup session.");
      const { data: consumed, error: consumeError } = await db.from("phone_otp_challenges")
        .update({ consumed_at: new Date().toISOString() }).eq("id", challengeId)
        .is("consumed_at", null).select("id").maybeSingle();
      if (consumeError || !consumed) {
        await db.from("my_votes_lookup_sessions").delete().eq("token_hash", tokenHash);
        return reply(409, { success: false, message: "This code has already been used or is being verified." });
      }
      return reply(200, { success: true, lookupToken: token, message: "Phone verified. You can now check your votes." });
    }

    if (action === "lookup_my_votes_by_phone") {
      const token = String(body.lookupToken || "");
      if (!/^[a-f0-9]{64}$/i.test(token)) return reply(400, { success: false, message: "Verify your phone number first." });
      const tokenHash = await keyedHash("lookup-token:" + token);
      const { data: session, error } = await db.from("my_votes_lookup_sessions")
        .select("id,phone_hash,phone_hash_variants,expires_at,consumed_at").eq("token_hash", tokenHash).maybeSingle();
      if (error || !session || session.consumed_at || new Date(session.expires_at).getTime() <= Date.now()) {
        return reply(400, { success: false, message: "The verification session expired or was already used. Verify your phone again." });
      }
      const ipHash = await keyedHash("ip:" + getClientIp(req));
      const { data: quota, error: quotaError } = await db.rpc("reserve_my_votes_lookup", {
        p_identifier_hash: session.phone_hash, p_ip_hash: ipHash,
      });
      const quotaRow = Array.isArray(quota) ? quota[0] : quota;
      if (quotaError || !quotaRow?.allowed) {
        return reply(429, { success: false, message: "Too many lookup attempts. Please try again later." });
      }
      const { data: consumed, error: consumeError } = await db.from("my_votes_lookup_sessions")
        .update({ consumed_at: new Date().toISOString() }).eq("id", session.id).is("consumed_at", null)
        .gt("expires_at", new Date().toISOString()).select("id").maybeSingle();
      if (consumeError || !consumed) return reply(409, { success: false, message: "This lookup token has already been used." });

      const phoneHashes = Array.isArray(session.phone_hash_variants) && session.phone_hash_variants.length
        ? session.phone_hash_variants
        : [session.phone_hash];
      const [freeResult, paidResult] = await Promise.all([
        db.from("free_vote_records").select("receipt_code,voted_at,contests(title),nominees(name)")
          .in("phone_hash", phoneHashes).order("voted_at", { ascending: false }).limit(50),
        db.from("transactions").select("receipt_code,reference,paystack_reference,vote_count,created_at,status,contests(title),nominees(name)")
          .in("voter_phone_hash", phoneHashes).eq("status", "success")
          .order("created_at", { ascending: false }).limit(50),
      ]);
      if (freeResult.error || paidResult.error) throw new Error("Could not securely retrieve vote records.");
      const votes = [
        ...(freeResult.data || []).map((row: any) => ({
          contest: row.contests?.title || "Contest", nominee: row.nominees?.name || "Nominee",
          voteCount: 1, date: row.voted_at, status: "recorded",
        })),
        ...(paidResult.data || []).map((row: any) => ({
          contest: row.contests?.title || "Contest", nominee: row.nominees?.name || "Nominee",
          voteCount: Number(row.vote_count || 0), date: row.created_at, status: row.status,
        })),
      ].sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime());
      return reply(200, { success: true, votes });
    }

    if (action === "lookup_my_votes_by_reference") {
      const reference = String(body.reference || "").trim();
      if (reference.length < 6 || reference.length > 160) {
        return reply(400, { success: false, message: "Enter a valid receipt code or payment reference." });
      }
      const identifierHash = await keyedHash("lookup:" + reference.toUpperCase());
      const ipHash = await keyedHash("ip:" + getClientIp(req));
      const { data: quota, error: quotaError } = await db.rpc("reserve_my_votes_lookup", {
        p_identifier_hash: identifierHash, p_ip_hash: ipHash,
      });
      const quotaRow = Array.isArray(quota) ? quota[0] : quota;
      if (quotaError || !quotaRow?.allowed) {
        return reply(429, { success: false, message: "Too many lookup attempts. Please try again later." });
      }

      const { data: freeVote } = await db.from("free_vote_records")
        .select("receipt_code,voted_at,contests(title),nominees(name)")
        .eq("receipt_code", reference.toUpperCase()).maybeSingle();
      if (freeVote) {
        return reply(200, { success: true, votes: [{
          contest: freeVote.contests?.title || "Contest", nominee: freeVote.nominees?.name || "Nominee",
          voteCount: 1, date: freeVote.voted_at, status: "recorded",
        }] });
      }

      let paid: any = null;
      for (const field of ["receipt_code", "reference", "paystack_reference"]) {
        const { data } = await db.from("transactions")
          .select("receipt_code,reference,paystack_reference,vote_count,created_at,status,contests(title),nominees(name)")
          .eq(field, reference).eq("status", "success").maybeSingle();
        if (data) { paid = data; break; }
      }
      if (!paid) return reply(404, { success: false, message: "No vote record was found for that receipt or reference." });
      return reply(200, { success: true, votes: [{
        contest: paid.contests?.title || "Contest", nominee: paid.nominees?.name || "Nominee",
        voteCount: Number(paid.vote_count || 0), date: paid.created_at, status: paid.status,
      }] });
    }

    return reply(400, { success: false, message: "Unknown action." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed.";
    return reply(400, { success: false, message });
  }
});
