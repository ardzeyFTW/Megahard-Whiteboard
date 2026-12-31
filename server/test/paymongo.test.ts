import { describe, expect, it } from 'vitest';
import {
  computeCheckoutAmount,
  parsePaidCheckoutEvent,
  verifyPaymongoSignature,
} from '../src/paymongo';

async function signForTest(secret: string, timestamp: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${timestamp}.${body}`)));
  return [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('PayMongo billing helpers', () => {
  it('computes PHP centavo pricing for Pro and Enterprise plans', () => {
    expect(computeCheckoutAmount('pro', 'monthly')).toEqual({
      unitAmount: 35_000,
      quantity: 1,
      totalAmount: 35_000,
      label: 'Alpha Whiteboard Cloud Pro (Monthly)',
    });
    expect(computeCheckoutAmount('pro', 'yearly', 5).totalAmount).toBe(350_000);
    expect(computeCheckoutAmount('enterprise', 'monthly', 3).totalAmount).toBe(285_000);
    expect(computeCheckoutAmount('enterprise', 'yearly', 2).totalAmount).toBe(1_900_000);
  });

  it('verifies valid Paymongo-Signature headers for test and live modes', async () => {
    const secret = 'whsk_test_secret_123';
    const body = '{"data":{"id":"evt_1"}}';
    const ts = '1700000000';
    const hex = await signForTest(secret, ts, body);

    expect(await verifyPaymongoSignature(body, `t=${ts},te=${hex},li=`, secret, false)).toBe(true);
    expect(await verifyPaymongoSignature(body, `t=${ts},te=,li=${hex}`, secret, true)).toBe(true);
    expect(await verifyPaymongoSignature(body + 'x', `t=${ts},te=${hex},li=`, secret, false)).toBe(false);
    expect(await verifyPaymongoSignature(body, `t=${ts},te=${hex},li=`, 'wrong_secret', false)).toBe(false);
    expect(await verifyPaymongoSignature(body, null, secret, false)).toBe(false);
  });

  it('parses valid checkout_session.payment.paid webhook payloads and ignores others', () => {
    const valid = {
      data: {
        attributes: {
          type: 'checkout_session.payment.paid',
          data: {
            id: 'cs_12345',
            attributes: {
              metadata: { uid: 'user_abc', plan: 'pro', cycle: 'monthly', seats: '1' },
            },
          },
        },
      },
    };
    expect(parsePaidCheckoutEvent(valid)).toEqual({
      uid: 'user_abc',
      plan: 'pro',
      cycle: 'monthly',
      seats: 1,
      sessionId: 'cs_12345',
    });

    const otherEvent = {
      data: { attributes: { type: 'payment.failed', data: { id: 'pay_1', attributes: { metadata: {} } } } },
    };
    expect(parsePaidCheckoutEvent(otherEvent)).toBeNull();
  });
});
