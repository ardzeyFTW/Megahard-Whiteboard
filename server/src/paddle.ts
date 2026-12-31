// Paddle Billing webhook helpers (signature verification + event parsing).
// Uses pure Web Crypto so it runs cleanly on Cloudflare Workers free tier.
import type { BillingCycle, PaidPlanId } from './firestoreAdmin';

export interface PaddleSignatureParts {
  ts: string;
  h1: string[];
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function parsePaddleSignatureHeader(header: string | null): PaddleSignatureParts | null {
  if (!header) return null;
  let ts = '';
  const h1: string[] = [];
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === 'ts') ts = val;
    else if (key === 'h1' && val) h1.push(val.toLowerCase());
  }
  if (!ts || h1.length === 0) return null;
  return { ts, h1 };
}

/**
 * Verify a `Paddle-Signature` header using HMAC-SHA256(`${ts}:${rawBody}`).
 */
export async function verifyPaddleSignature(
  rawBody: string,
  sigHeader: string | null,
  webhookSecret: string,
): Promise<boolean> {
  if (!webhookSecret) return false;
  const parsed = parsePaddleSignatureHeader(sigHeader);
  if (!parsed) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${parsed.ts}:${rawBody}`)));
  const computedHex = bytesToHex(mac);
  return parsed.h1.some((candidate) => timingSafeEqualHex(computedHex, candidate));
}

export interface PaddleWebhookUpdate {
  uid: string;
  plan: PaidPlanId;
  cycle: BillingCycle;
  seats: number;
  sessionId: string;
}

interface PaddleEventEnvelope {
  event_type?: string;
  data?: {
    id?: string;
    status?: string;
    custom_data?: Record<string, unknown>;
    items?: Array<{ quantity?: number }>;
  };
}

/**
 * Extract subscription plan updates from Paddle webhook events.
 * Supports `subscription.activated`, `subscription.updated` (when active),
 * `transaction.completed`, and `subscription.canceled` (downgrades to `free`).
 */
export function parsePaddleWebhookEvent(payload: unknown): PaddleWebhookUpdate | null {
  if (!payload || typeof payload !== 'object') return null;
  const env = payload as PaddleEventEnvelope;
  const eventType = env.event_type;
  const data = env.data;
  if (!eventType || !data || typeof data !== 'object') return null;

  const sessionId = typeof data.id === 'string' ? data.id : '';
  const meta = data.custom_data;
  if (!sessionId || !meta || typeof meta !== 'object') return null;

  const uid = typeof meta.uid === 'string' ? meta.uid.trim() : '';
  if (!uid) return null;

  const cycle: BillingCycle = meta.cycle === 'yearly' ? 'yearly' : 'monthly';
  const itemQty = data.items?.[0]?.quantity;
  const seatsRaw = Number(meta.seats ?? itemQty ?? 1);
  const seats = Number.isFinite(seatsRaw) && seatsRaw >= 1 ? Math.min(500, Math.floor(seatsRaw)) : 1;

  if (eventType === 'subscription.canceled') {
    return { uid, plan: 'free', cycle, seats: 1, sessionId };
  }

  if (
    eventType === 'subscription.activated' ||
    eventType === 'transaction.completed' ||
    (eventType === 'subscription.updated' && data.status === 'active')
  ) {
    const plan = meta.plan;
    if (plan !== 'pro' && plan !== 'enterprise') return null;
    return { uid, plan, cycle, seats, sessionId };
  }

  return null;
}
