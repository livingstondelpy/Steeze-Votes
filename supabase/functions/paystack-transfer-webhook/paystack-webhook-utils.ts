export type WebhookEventKind = "charge_success" | "transfer" | "ignore";

export function classifyPaystackWebhookEvent(eventType: string): WebhookEventKind {
  if (eventType === "charge.success") return "charge_success";
  if (["transfer.success", "transfer.failed", "transfer.reversed"].includes(eventType)) {
    return "transfer";
  }
  return "ignore";
}

export const TRANSFER_STATUS_MAP: Record<string, "paid" | "held"> = {
  "transfer.success": "paid",
  "transfer.failed": "held",
  "transfer.reversed": "held",
};

export function isSteezeVotesChargeReference(reference: string): boolean {
  return /^STZV-[a-f0-9]{32}$/i.test(String(reference ?? "").trim());
}

export async function hmacSha512(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

export async function validatePaystackWebhookSignature(
  secret: string,
  rawBody: string,
  receivedSignature: string,
): Promise<boolean> {
  if (!secret || !receivedSignature) return false;
  const expectedSignature = await hmacSha512(secret, rawBody);
  return safeEqual(receivedSignature, expectedSignature);
}

export interface VoteVerificationCall {
  status: number;
  body: Record<string, unknown>;
}

/** Route webhook charges through the exact same verifier used by the browser. */
export async function callCanonicalVoteVerifier(input: {
  supabaseUrl: string;
  serviceRoleKey: string;
  reference: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}): Promise<VoteVerificationCall> {
  const fetcher = input.fetcher ?? fetch;
  const url = `${input.supabaseUrl.replace(/\/+$/, "")}/functions/v1/verify-paystack-vote`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs ?? 6500);

  try {
    const response = await fetcher(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": input.serviceRoleKey,
        "Authorization": `Bearer ${input.serviceRoleKey}`,
      },
      body: JSON.stringify({ reference: input.reference }),
      signal: controller.signal,
    });

    let body: Record<string, unknown>;
    try {
      const parsed = await response.json();
      body = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
    } catch {
      return { status: 503, body: { error: "Unreadable verifier response.", retry: true } };
    }

    return { status: response.status, body };
  } catch {
    return { status: 503, body: { error: "Verifier unavailable.", retry: true } };
  } finally {
    clearTimeout(timeout);
  }
}

export type TransferWebhookValidationError = "amount_currency_mismatch" | "transfer_status_mismatch";

/** Validate Paystack's transfer webhook values before applying a payout state change. */
export function validatePaystackTransferWebhook(input: {
  eventType: string;
  expectedAmountPesewas: unknown;
  amount: unknown;
  currency: unknown;
  status: unknown;
}): TransferWebhookValidationError | null {
  const expectedAmountPesewas = Number(input.expectedAmountPesewas);
  const receivedAmountPesewas = Number(input.amount);
  if (
    !Number.isSafeInteger(expectedAmountPesewas) || expectedAmountPesewas < 100 ||
    !Number.isSafeInteger(receivedAmountPesewas) || receivedAmountPesewas < 100 ||
    receivedAmountPesewas !== expectedAmountPesewas ||
    String(input.currency ?? "").toUpperCase() !== "GHS"
  ) {
    return "amount_currency_mismatch";
  }

  const expectedStatus = input.eventType.startsWith("transfer.")
    ? input.eventType.slice("transfer.".length).toLowerCase()
    : "";
  if (!expectedStatus || String(input.status ?? "").toLowerCase() !== expectedStatus) {
    return "transfer_status_mismatch";
  }
  return null;
}
