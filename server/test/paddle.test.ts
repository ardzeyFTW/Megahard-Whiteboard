import { describe, expect, it } from 'vitest';
import {
  parsePaddleWebhookEvent,
  verifyPaddleSignature,
} from '../src/paddle';

async function signPaddleForTest(secret: string, ts: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}:${body}`)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('Paddle Billing webhook helpers', () => {
  it('verifies valid Paddle-Signature headers and rejects tampered/invalid ones', async () => {
    const secret = 'pdl_ntfset_test_secret';
    const body = '{"event_type":"subscription.activated","data":{"id":"sub_1"}}';
    const ts = '1700000000';
    const h1 = await signPaddleForTest(secret, ts, body);

    expect(await verifyPaddleSignature(body, `ts=${ts};h1=${h1}`, secret)).toBe(true);
    expect(await verifyPaddleSignature(body + ' ', `ts=${ts};h1=${h1}`, secret)).toBe(false);
    expect(await verifyPaddleSignature(body, `ts=${ts};h1=${h1}`, 'wrong')).toBe(false);
    expect(await verifyPaddleSignature(body, null, secret)).toBe(false);
  });

  it('parses activation, completion, and cancellation events accurately', () => {
    const activated = {
      event_type: 'subscription.activated',
      data: {
        id: 'sub_123',
        status: 'active',
        custom_data: { uid: 'u1', plan: 'pro', cycle: 'monthly', seats: '1' },
      },
    };
    expect(parsePaddleWebhookEvent(activated)).toEqual({
      uid: 'u1',
      plan: 'pro',
      cycle: 'monthly',
      seats: 1,
      sessionId: 'sub_123',
    });

    const completed = {
      event_type: 'transaction.completed',
      data: {
        id: 'txn_456',
        custom_data: { uid: 'u2', plan: 'enterprise', cycle: 'yearly', seats: '4' },
      },
    };
    expect(parsePaddleWebhookEvent(completed)).toEqual({
      uid: 'u2',
      plan: 'enterprise',
      cycle: 'yearly',
      seats: 4,
      sessionId: 'txn_456',
    });

    const canceled = {
      event_type: 'subscription.canceled',
      data: {
        id: 'sub_123',
        status: 'canceled',
        custom_data: { uid: 'u1', plan: 'pro', cycle: 'monthly' },
      },
    };
    expect(parsePaddleWebhookEvent(canceled)).toEqual({
      uid: 'u1',
      plan: 'free',
      cycle: 'monthly',
      seats: 1,
      sessionId: 'sub_123',
    });

    expect(parsePaddleWebhookEvent({ event_type: 'customer.created', data: { id: 'ctm_1' } })).toBeNull();
  });
});
