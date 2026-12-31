// Product tiers, pricing, and feature/sharing limits.
// Local usage is always free; paid tiers cover multi-device cloud sync, higher sharing limits, and Enterprise PDF export.
import { readPrefs, writePrefs } from './prefs';
import { MAX_EDITORS } from './sync/protocol';

export type PlanId = 'free' | 'pro' | 'enterprise';
export type BillingCycle = 'monthly' | 'yearly';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyPrice: number;
  /** Yearly price with 2 months free (10x monthly). */
  yearlyPrice: number;
  maxEditors: number;
  maxViewers: number;
  cloudSync: boolean;
  broadcastMode: boolean;
  relayFanout: boolean;
  enterprisePdf: boolean;
  features: string[];
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: 'free',
    name: 'Local (Free)',
    tagline: 'Free forever on your own device. No account required.',
    monthlyPrice: 0,
    yearlyPrice: 0,
    maxEditors: 2,
    maxViewers: 3,
    cloudSync: false,
    broadcastMode: false,
    relayFanout: false,
    enterprisePdf: false,
    features: [
      'Unlimited local boards (browser & desktop app)',
      'Works 100% offline with .mh backups & PNG export',
      'Limited live sharing (up to 2 editors, 3 viewers)',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Cloud Pro',
    tagline: 'Multi-device cloud sync and instant team sharing.',
    monthlyPrice: 6,
    yearlyPrice: 60,
    maxEditors: MAX_EDITORS,
    maxViewers: 100,
    cloudSync: true,
    broadcastMode: true,
    relayFanout: false,
    enterprisePdf: false,
    features: [
      'Everything in Local (Free)',
      'Multi-device cloud sync & persistent rooms',
      'Hosted sharing (no server setup, up to 10 editors & 100 viewers)',
      'Broadcast / lecture mode for large rooms',
    ],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    tagline: 'Custom branding, formatted PDFs, and team controls.',
    monthlyPrice: 17,
    yearlyPrice: 170,
    maxEditors: MAX_EDITORS,
    maxViewers: 2000,
    cloudSync: true,
    broadcastMode: true,
    relayFanout: true,
    enterprisePdf: true,
    features: [
      'Everything in Cloud Pro',
      'High-scale fan-out relays (up to 2,000+ concurrent viewers)',
      'Formatted PDF export (A4, Letter, Legal, 16:9)',
      'Company headers, footers & repeating watermarks',
      'Commercial license & priority support',
    ],
  },
};

export const PLAN_ORDER: PlanId[] = ['free', 'pro', 'enterprise'];

export function isPlanId(v: unknown): v is PlanId {
  return v === 'free' || v === 'pro' || v === 'enterprise';
}

export function currentPlanId(): PlanId {
  const saved = readPrefs().plan;
  return isPlanId(saved) ? saved : 'free';
}

export function currentPlan(): PlanDefinition {
  return PLANS[currentPlanId()];
}

export function setPlanId(plan: PlanId): void {
  writePrefs({ plan });
}

export function formatPlanPrice(plan: PlanDefinition, cycle: BillingCycle): string {
  if (plan.monthlyPrice === 0) return '$0';
  if (cycle === 'yearly') return `$${plan.yearlyPrice}/yr`;
  return `$${plan.monthlyPrice}/mo`;
}

export function yearlySavings(plan: PlanDefinition): number {
  return plan.monthlyPrice * 12 - plan.yearlyPrice;
}
