import { myServer } from '../sync/config';
import { getFirebaseAuth } from './config';

export type PaidPlanChoice = 'pro' | 'enterprise';
export type BillingCycleChoice = 'monthly' | 'yearly';

interface PaddleGlobal {
  Environment: { set: (env: 'sandbox' | 'production') => void };
  Initialize: (opts: { token: string }) => void;
  Checkout: {
    open: (opts: {
      items: Array<{ priceId: string; quantity: number }>;
      customer?: { email?: string };
      customData?: Record<string, string>;
      settings?: {
        variant?: 'one-page' | 'multi-page';
        theme?: 'light' | 'dark';
      };
    }) => void;
  };
}

declare global {
  interface Window {
    Paddle?: PaddleGlobal;
  }
}

function getPaddlePriceId(plan: PaidPlanChoice, cycle: BillingCycleChoice): string {
  const env = import.meta.env;
  if (plan === 'pro') {
    return (cycle === 'yearly' ? env.VITE_PADDLE_PRICE_PRO_YEARLY : env.VITE_PADDLE_PRICE_PRO_MONTHLY)?.trim() ?? '';
  }
  return (cycle === 'yearly' ? env.VITE_PADDLE_PRICE_ENT_YEARLY : env.VITE_PADDLE_PRICE_ENT_MONTHLY)?.trim() ?? '';
}

export function isPaddleConfigured(): boolean {
  const token = import.meta.env.VITE_PADDLE_CLIENT_TOKEN?.trim();
  const proMonthly = import.meta.env.VITE_PADDLE_PRICE_PRO_MONTHLY?.trim();
  return Boolean(token && proMonthly);
}

let paddleLoadPromise: Promise<PaddleGlobal> | null = null;
let paddleInitialized = false;

function loadPaddleScript(): Promise<PaddleGlobal> {
  if (window.Paddle) return Promise.resolve(window.Paddle);
  if (paddleLoadPromise) return paddleLoadPromise;
  paddleLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.paddle.com/paddle/v2/paddle.js';
    script.async = true;
    script.onload = () => {
      if (window.Paddle) resolve(window.Paddle);
      else reject(new Error('Paddle.js failed to initialize.'));
    };
    script.onerror = () => {
      paddleLoadPromise = null;
      reject(new Error('Could not load Paddle checkout script. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });
  return paddleLoadPromise;
}

/**
 * Open a Paddle Billing v2 checkout overlay for the signed-in user.
 * Automatically selects Sandbox when the client token starts with `test_`.
 */
export async function startPaddleCheckout(
  plan: PaidPlanChoice,
  cycle: BillingCycleChoice,
  seats = 1,
): Promise<void> {
  const token = import.meta.env.VITE_PADDLE_CLIENT_TOKEN?.trim();
  const priceId = getPaddlePriceId(plan, cycle);
  if (!token || !priceId) {
    throw new Error('Paddle checkout is not configured in this build yet.');
  }
  const auth = getFirebaseAuth();
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Please sign in first to upgrade.');
  }
  const paddle = await loadPaddleScript();
  if (!paddleInitialized) {
    if (token.startsWith('test_')) paddle.Environment.set('sandbox');
    paddle.Initialize({ token });
    paddleInitialized = true;
  }
  const quantity = plan === 'enterprise' ? Math.max(1, Math.min(500, Math.floor(seats || 1))) : 1;
  const theme = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  paddle.Checkout.open({
    items: [{ priceId, quantity }],
    customer: user.email ? { email: user.email } : undefined,
    customData: {
      uid: user.uid,
      plan,
      cycle,
      seats: String(quantity),
      billingProvider: 'paddle',
    },
    settings: {
      variant: 'one-page',
      theme,
    },
  });
}

/**
 * Start a Phase 1 PayMongo hosted Checkout Session (GCash, Maya, QRPh, Card)
 * via the Cloudflare Worker and redirect the user to the payment page.
 */
export async function startPaymongoCheckout(
  plan: PaidPlanChoice,
  cycle: BillingCycleChoice,
  seats = 1,
): Promise<void> {
  const server = myServer();
  if (!server) {
    throw new Error('Billing server is not configured in this build yet.');
  }
  const auth = getFirebaseAuth();
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Please sign in first to upgrade.');
  }
  const idToken = await user.getIdToken();
  const endpoint = `${server.replace(/\/+$/, '')}/billing/paymongo/checkout`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ plan, cycle, seats }),
  });
  const data = (await res.json().catch(() => ({}))) as { checkoutUrl?: string; error?: string };
  if (!res.ok || !data.checkoutUrl) {
    throw new Error(data.error || `Could not start checkout (${res.status}).`);
  }
  location.href = data.checkoutUrl;
}
