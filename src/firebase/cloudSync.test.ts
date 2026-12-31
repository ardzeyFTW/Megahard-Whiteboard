import { describe, expect, it, beforeEach, vi } from 'vitest';
import {
  CLOUD_QUOTAS,
  DEFAULT_SYNC_POLICY,
  FREE_DAILY_WRITE_LIMIT,
  SYNC_COOLDOWN_MS,
  checkWriteGuard,
  deserializeBoardFromCloud,
  planEvictionsForBoard,
  planSyncMerge,
  recordCloudWrites,
  serializeBoardForCloud,
  validateCloudQuota,
  type CloudBoardMeta,
} from './cloudSync';
import type { BoardDoc } from '../types';

function makeBoard(overrides: Partial<BoardDoc> = {}): BoardDoc {
  return {
    version: 1,
    id: 'b1',
    name: 'Test Board',
    createdAt: 1000,
    updatedAt: 2000,
    background: { color: '#ffffff', pattern: 'dots' },
    elements: [],
    assets: {},
    camera: { x: 0, y: 0, zoom: 1 },
    ...overrides,
  };
}

describe('cloudSync helpers', () => {
  it('round-trips board payload serialization with UTF-8 byte count', () => {
    const board = makeBoard({ name: 'Math Notes ✨' });
    const { payload, sizeBytes } = serializeBoardForCloud(board);
    expect(sizeBytes).toBeGreaterThanOrEqual(payload.length);
    const restored = deserializeBoardFromCloud(payload);
    expect(restored.id).toBe(board.id);
    expect(restored.name).toBe(board.name);
    expect(restored.updatedAt).toBe(board.updatedAt);
  });

  it('rejects oversized boards on free plan', () => {
    const res = validateCloudQuota({
      plan: 'free',
      policy: DEFAULT_SYNC_POLICY,
      currentBoardCount: 0,
      currentUsedBytes: 0,
      newBoardBytes: CLOUD_QUOTAS.free.maxBoardBytes + 1,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.reason).toContain('too large');
  });

  it('rejects exceeding free board count and total bytes caps', () => {
    const countRes = validateCloudQuota({
      plan: 'free',
      policy: DEFAULT_SYNC_POLICY,
      currentBoardCount: CLOUD_QUOTAS.free.maxBoards,
      currentUsedBytes: 10_000,
      newBoardBytes: 1_000,
    });
    expect(countRes.ok).toBe(false);

    const bytesRes = validateCloudQuota({
      plan: 'free',
      policy: DEFAULT_SYNC_POLICY,
      currentBoardCount: 1,
      currentUsedBytes: CLOUD_QUOTAS.free.maxTotalBytes - 500,
      newBoardBytes: 1_000,
    });
    expect(bytesRes.ok).toBe(false);
  });

  it('allows updating an existing board without incrementing board count', () => {
    const res = validateCloudQuota({
      plan: 'free',
      policy: DEFAULT_SYNC_POLICY,
      currentBoardCount: CLOUD_QUOTAS.free.maxBoards,
      currentUsedBytes: 500_000,
      existingBoardBytes: 100_000,
      newBoardBytes: 120_000,
    });
    expect(res.ok).toBe(true);
  });

  it('blocks free writes when global free pool kill switch is off, while allowing pro', () => {
    const pausedPolicy = { freeSyncEnabled: false, freePoolLimitBytes: 1000 };
    expect(
      validateCloudQuota({
        plan: 'free',
        policy: pausedPolicy,
        currentBoardCount: 0,
        currentUsedBytes: 0,
        newBoardBytes: 1_000,
      }).ok,
    ).toBe(false);
    expect(
      validateCloudQuota({
        plan: 'pro',
        policy: pausedPolicy,
        currentBoardCount: 0,
        currentUsedBytes: 0,
        newBoardBytes: 600_000,
      }).ok,
    ).toBe(true);
  });

  it('plans merge pushes and pulls by newest updatedAt without deleting local boards', () => {
    const merge = planSyncMerge(
      [
        { id: 'local-only', updatedAt: 100 },
        { id: 'local-newer', updatedAt: 500 },
        { id: 'cloud-newer', updatedAt: 100 },
        { id: 'same', updatedAt: 300 },
      ],
      [
        { id: 'cloud-only', updatedAt: 200 },
        { id: 'local-newer', updatedAt: 200 },
        { id: 'cloud-newer', updatedAt: 400 },
        { id: 'same', updatedAt: 300 },
      ],
    );
    expect(merge.toPush).toEqual(['local-only', 'local-newer']);
    expect(merge.toPull).toEqual(['cloud-only', 'cloud-newer']);
  });
});

function makeCloudMeta(id: string, updatedAt: number, sizeBytes: number): CloudBoardMeta {
  return { id, name: id, updatedAt, createdAt: updatedAt, sizeBytes };
}

describe('cloudSync auto-eviction & billing failsafe', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
      clear: () => { store.clear(); },
    });
  });

  it('evicts oldest board when at maxBoards limit', () => {
    const quota = { maxBoards: 3, maxBoardBytes: 500, maxTotalBytes: 2000 };
    const cloudBoards = [
      makeCloudMeta('old', 100, 200),
      makeCloudMeta('mid', 200, 200),
      makeCloudMeta('new', 300, 200),
    ];
    const res = planEvictionsForBoard({ cloudBoards, targetId: 'latest', newBoardBytes: 200, quota });
    expect(res).toEqual({ canFit: true, evictIds: ['old'] });
  });

  it('evicts multiple oldest boards when needed to fit maxTotalBytes', () => {
    const quota = { maxBoards: 5, maxBoardBytes: 500, maxTotalBytes: 600 };
    const cloudBoards = [
      makeCloudMeta('oldest', 100, 200),
      makeCloudMeta('second', 200, 200),
      makeCloudMeta('newest', 300, 150),
    ];
    const res = planEvictionsForBoard({ cloudBoards, targetId: 'big-new', newBoardBytes: 400, quota });
    expect(res).toEqual({ canFit: true, evictIds: ['oldest', 'second'] });
  });

  it('never evicts targetId itself when updating an existing board', () => {
    const quota = { maxBoards: 2, maxBoardBytes: 500, maxTotalBytes: 1000 };
    const cloudBoards = [
      makeCloudMeta('a', 100, 200),
      makeCloudMeta('b', 200, 200),
    ];
    const res = planEvictionsForBoard({ cloudBoards, targetId: 'a', newBoardBytes: 250, quota });
    expect(res).toEqual({ canFit: true, evictIds: [] });
  });

  it('returns canFit false when a single board exceeds maxBoardBytes', () => {
    const quota = { maxBoards: 5, maxBoardBytes: 500, maxTotalBytes: 2000 };
    const res = planEvictionsForBoard({ cloudBoards: [], targetId: 'huge', newBoardBytes: 501, quota });
    expect(res).toEqual({ canFit: false, evictIds: [] });
  });

  it('enforces cooldown and daily write limit on free tier', () => {
    const t0 = Date.UTC(2026, 0, 1, 12, 0, 0);
    expect(checkWriteGuard({ plan: 'free', nowMs: t0, plannedWrites: 1 }).ok).toBe(true);
    recordCloudWrites(5, t0, true);
    expect(checkWriteGuard({ plan: 'free', nowMs: t0 + 1000, plannedWrites: 1 }).ok).toBe(false);
    expect(checkWriteGuard({ plan: 'free', nowMs: t0 + SYNC_COOLDOWN_MS + 1, plannedWrites: 1 }).ok).toBe(true);

    recordCloudWrites(FREE_DAILY_WRITE_LIMIT, t0 + SYNC_COOLDOWN_MS + 1, false);
    const over = checkWriteGuard({ plan: 'free', nowMs: t0 + SYNC_COOLDOWN_MS * 3, plannedWrites: 1 });
    expect(over.ok).toBe(false);
  });
});
