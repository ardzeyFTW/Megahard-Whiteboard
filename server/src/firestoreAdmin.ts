// Minimal Firebase Auth verification & Firestore REST Admin client for Cloudflare Workers.
// Uses pure Web Crypto (RS256 service-account JWT) so no Node dependencies or Blaze plan are needed.

export type BillingProvider = 'paymongo' | 'paddle' | 'stripe';
export type PaidPlanId = 'free' | 'pro' | 'enterprise';
export type BillingCycle = 'monthly' | 'yearly';

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const enc = new TextEncoder();

function base64UrlEncode(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? enc.encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const stripped = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(stripped);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function mintAccessToken(sa: ServiceAccount): Promise<string> {
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64UrlEncode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: tokenUri,
    iat: nowSec,
    exp: nowSec + 3600,
  }));
  const unsigned = `${header}.${claims}`;

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned)));
  const jwt = `${unsigned}.${base64UrlEncode(sig)}`;

  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    throw new Error(`Google OAuth token exchange failed (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error('Google OAuth response missing access_token.');
  return data.access_token;
}

/**
 * Verify a Firebase Auth ID token using Google Identity Toolkit's `accounts:lookup` endpoint.
 * Returns `{ uid, email }` if valid, or `null` otherwise.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  apiKey: string,
): Promise<{ uid: string; email?: string } | null> {
  if (!idToken || !apiKey) return null;
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { users?: Array<{ localId?: string; email?: string }> };
  const user = data.users?.[0];
  if (!user?.localId) return null;
  return { uid: user.localId, email: user.email };
}

/**
 * Authoritatively update a user's subscription plan in Cloud Firestore and record
 * provider-agnostic billing metadata at `/users/{uid}/billing/current`.
 */
export async function setUserPlanInFirestore(
  serviceAccountJson: string,
  uid: string,
  plan: PaidPlanId,
  billing: {
    provider: BillingProvider;
    cycle: BillingCycle;
    seats: number;
    sessionId: string;
  },
): Promise<void> {
  const sa = JSON.parse(serviceAccountJson) as ServiceAccount;
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is missing required fields.');
  }
  const token = await mintAccessToken(sa);
  const nowMs = String(Date.now());
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/databases/(default)/documents`;
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  // Update ONLY `plan` and `updatedAt` on `/users/{uid}` to preserve the exact 7-field schema.
  const userUrl = `${base}/users/${encodeURIComponent(uid)}?updateMask.fieldPaths=plan&updateMask.fieldPaths=updatedAt`;
  const userRes = await fetch(userUrl, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      fields: {
        plan: { stringValue: plan },
        updatedAt: { integerValue: nowMs },
      },
    }),
  });
  if (!userRes.ok) {
    throw new Error(`Firestore user plan update failed (${userRes.status}): ${await userRes.text()}`);
  }

  // Record provider-agnostic billing details for future Stripe/Paddle coexistence.
  const billingUrl = `${base}/users/${encodeURIComponent(uid)}/billing/current`;
  const billingRes = await fetch(billingUrl, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      fields: {
        provider: { stringValue: billing.provider },
        cycle: { stringValue: billing.cycle },
        seats: { integerValue: String(billing.seats) },
        sessionId: { stringValue: billing.sessionId },
        updatedAt: { integerValue: nowMs },
      },
    }),
  });
  if (!billingRes.ok) {
    throw new Error(`Firestore billing metadata update failed (${billingRes.status}): ${await billingRes.text()}`);
  }
}
