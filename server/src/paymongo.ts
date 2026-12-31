// Phase 1 PayMongo billing helpers (Checkout Sessions + HMAC webhook verification).
// Pure Web Crypto so everything runs cleanly on Cloudflare Workers free tier.
import type { BillingCycle, PaidPlanId } from './firestoreAdmin';

export type CheckoutPlan = Exclude<PaidPlanId, 'free'>;

/** PHP prices in centavos (matches live site/index.html pricing). */
export const PAYMONGO_PRICES_CENTAVOS: Record<CheckoutPlan, Record<BillingCycle, number>> = {
  pro: {
    monthly: 35_000, // ₱350/mo
    yearly: 350_000, // ₱3,500/yr (2 months free)
  },
  enterprise: {
    monthly: 95_000, // ₱950/seat/mo
    yearly: 950_000, // ₱9,500/seat/yr (2 months free)
  },
};

export function computeCheckoutAmount(plan: CheckoutPlan, cycle: BillingCycle, seats = 1): {
  unitAmount: number;
  quantity: number;
  totalAmount: number;
  label: string;
} {
  const unitAmount = PAYMONGO_PRICES_CENTAVOS[plan][cycle];
  const quantity = plan === 'enterprise' ? Math.max(1, Math.min(500, Math.floor(seats || 1))) : 1;
  const planName = plan === 'pro' ? 'Alpha Whiteboard Cloud Pro' : 'Alpha Whiteboard Enterprise';
  const cycleLabel = cycle === 'yearly' ? 'Yearly' : 'Monthly';
  return {
    unitAmount,
    quantity,
    totalAmount: unitAmount * quantity,
    label: `${planName} (${cycleLabel})`,
  };
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function parsePaymongoSignatureHeader(header: string | null): { t: string; te: string; li: string } | null {
  if (!header) return null;
  let t = '';
  let te = '';
  let li = '';
  for (const part of header.split(',')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === 't') t = val;
    else if (key === 'te') te = val;
    else if (key === 'li') li = val;
  }
  if (!t || (!te && !li)) return null;
  return { t, te, li };
}

/**
 * Verify a `Paymongo-Signature` webhook header using HMAC-SHA256(`${t}.${rawBody}`).
 * Matches `li` in live mode and `te` in test mode.
 */
export async function verifyPaymongoSignature(
  rawBody: string,
  sigHeader: string | null,
  webhookSecret: string,
  liveMode?: boolean,
): Promise<boolean> {
  if (!webhookSecret) return false;
  const parsed = parsePaymongoSignatureHeader(sigHeader);
  if (!parsed) return false;

  const expectedHex = liveMode === true ? parsed.li : liveMode === false ? parsed.te : (parsed.li || parsed.te);
  if (!expectedHex) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${parsed.t}.${rawBody}`)));
  const computedHex = bytesToHex(mac);
  return timingSafeEqualHex(computedHex, expectedHex.toLowerCase());
}

export interface CreateCheckoutArgs {
  secretKey: string;
  uid: string;
  email?: string;
  plan: CheckoutPlan;
  cycle: BillingCycle;
  seats?: number;
  successUrl: string;
  cancelUrl: string;
}

export async function createPaymongoCheckout(args: CreateCheckoutArgs): Promise<{ checkoutUrl: string; sessionId: string }> {
  const { unitAmount, quantity, label } = computeCheckoutAmount(args.plan, args.cycle, args.seats);
  const auth = btoa(`${args.secretKey}:`);
  const body = {
    data: {
      attributes: {
        send_email_receipt: true,
        show_description: true,
        show_line_items: true,
        description: `${label} — Alpha Whiteboard`,
        payment_method_types: ['gcash', 'paymaya', 'qrph', 'card'],
        line_items: [
          {
            name: label,
            currency: 'PHP',
            amount: unitAmount,
            quantity,
          },
        ],
        billing: args.email ? { email: args.email } : undefined,
        success_url: args.successUrl,
        cancel_url: args.cancelUrl,
        metadata: {
          uid: args.uid,
          plan: args.plan,
          cycle: args.cycle,
          seats: String(quantity),
          billingProvider: 'paymongo',
        },
      },
    },
  };

  const res = await fetch('https://api.paymongo.com/v1/checkout_sessions', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`PayMongo checkout creation failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    data?: { id?: string; attributes?: { checkout_url?: string } };
  };
  const sessionId = data.data?.id;
  const checkoutUrl = data.data?.attributes?.checkout_url;
  if (!sessionId || !checkoutUrl) {
    throw new Error('PayMongo response missing checkout_url or session id.');
  }
  return { sessionId, checkoutUrl };
}

export interface PaidCheckoutEvent {
  uid: string;
  plan: CheckoutPlan;
  cycle: BillingCycle;
  seats: number;
  sessionId: string;
}

/**
 * Extract upgrade details from a PayMongo `checkout_session.payment.paid` webhook payload.
 * Returns `null` for non-matching or incomplete events.
 */
export function parsePaidCheckoutEvent(payload: unknown): PaidCheckoutEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const data = (payload as { data?: { attributes?: { type?: string; data?: { id?: string; attributes?: { metadata?: Record<string, unknown> } } } } }).data;
  const eventType = data?.attributes?.type;
  if (eventType !== 'checkout_session.payment.paid') return null;

  const session = data?.attributes?.data;
  const sessionId = typeof session?.id === 'string' ? session.id : '';
  const meta = session?.attributes?.metadata;
  if (!sessionId || !meta || typeof meta !== 'object') return null;

  const uid = typeof meta.uid === 'string' ? meta.uid.trim() : '';
  const plan = meta.plan;
  const cycle = meta.cycle;
  const seatsRaw = Number(meta.seats ?? 1);
  const seats = Number.isFinite(seatsRaw) && seatsRaw >= 1 ? Math.min(500, Math.floor(seatsRaw)) : 1;

  if (!uid) return null;
  if (plan !== 'pro' && plan !== 'enterprise') return null;
  if (cycle !== 'monthly' && cycle !== 'yearly') return null;

  return { uid, plan, cycle, seats, sessionId };
}
