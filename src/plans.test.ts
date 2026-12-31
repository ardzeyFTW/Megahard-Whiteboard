import { describe, expect, it, beforeEach, vi } from 'vitest';
import { PLANS, currentPlan, currentPlanId, formatPlanPrice, setPlanId, yearlySavings } from './plans';

describe('plans', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    });
  });

  it('defaults to free local plan with limited sharing', () => {
    expect(currentPlanId()).toBe('free');
    const plan = currentPlan();
    expect(plan.monthlyPrice).toBe(0);
    expect(plan.maxEditors).toBe(2);
    expect(plan.maxViewers).toBe(3);
    expect(plan.cloudSync).toBe(false);
    expect(plan.broadcastMode).toBe(false);
    expect(plan.relayFanout).toBe(false);
    expect(plan.enterprisePdf).toBe(false);
  });

  it('persists selected plan in preferences', () => {
    setPlanId('pro');
    expect(currentPlanId()).toBe('pro');
    expect(currentPlan().cloudSync).toBe(true);
    expect(currentPlan().maxEditors).toBe(10);
    expect(currentPlan().maxViewers).toBe(100);
    expect(currentPlan().broadcastMode).toBe(true);
    expect(currentPlan().relayFanout).toBe(false);

    setPlanId('enterprise');
    expect(currentPlanId()).toBe('enterprise');
    expect(currentPlan().maxViewers).toBe(2000);
    expect(currentPlan().broadcastMode).toBe(true);
    expect(currentPlan().relayFanout).toBe(true);
    expect(currentPlan().enterprisePdf).toBe(true);
  });

  it('prices yearly plans with 2 months free', () => {
    expect(yearlySavings(PLANS.pro)).toBe(PLANS.pro.monthlyPrice * 2);
    expect(yearlySavings(PLANS.enterprise)).toBe(PLANS.enterprise.monthlyPrice * 2);
    expect(formatPlanPrice(PLANS.pro, 'monthly')).toBe('$6/mo');
    expect(formatPlanPrice(PLANS.pro, 'yearly')).toBe('$60/yr');
    expect(formatPlanPrice(PLANS.free, 'yearly')).toBe('$0');
  });
});
