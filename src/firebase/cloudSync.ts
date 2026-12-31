import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import type { BoardDoc, BoardMeta } from '../types';
import { listBoards, loadBoard, saveBoard } from '../db';
import { makeThumbnail } from '../render';
import type { PlanId } from '../plans';
import { getFirebaseDb } from './config';
import type { AuthUserSummary } from './auth';

export interface CloudQuota {
  maxBoards: number;
  maxBoardBytes: number;
  maxTotalBytes: number;
}

/**
 * Cloud sync limits matched with `firestore.rules`.
 * Free tier limits (5 boards, 500 KB/board, 2 MB/user) allow hundreds of free users
 * to sync lightweight boards inside Firebase Spark's 1 GiB free database quota at $0 cost.
 */
export const CLOUD_QUOTAS: Record<PlanId, CloudQuota> = {
  free: {
    maxBoards: 5,
    maxBoardBytes: 512_000, // 500 KB
    maxTotalBytes: 2_097_152, // 2 MB
  },
  pro: {
    maxBoards: 100,
    maxBoardBytes: 921_600, // 900 KB
    maxTotalBytes: 52_428_800, // 50 MB
  },
  enterprise: {
    maxBoards: 500,
    maxBoardBytes: 921_600, // 900 KB
    maxTotalBytes: 262_144_000, // 250 MB
  },
};

export interface CloudSyncPolicy {
  freeSyncEnabled: boolean;
  freePoolLimitBytes: number;
}

export const DEFAULT_SYNC_POLICY: CloudSyncPolicy = {
  freeSyncEnabled: true,
  freePoolLimitBytes: 850 * 1024 * 1024, // 850 MB safety cap under Spark's 1 GiB limit
};

export interface CloudUserProfile {
  email: string;
  displayName: string;
  plan: PlanId;
  usedBytes: number;
  boardCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface CloudBoardMeta {
  id: string;
  name: string;
  sizeBytes: number;
  createdAt: number;
  updatedAt: number;
}

export interface CloudStatus {
  profile: CloudUserProfile;
  quota: CloudQuota;
  policy: CloudSyncPolicy;
}

export interface SyncReport {
  pushed: number;
  pulled: number;
  evicted: number;
  skippedOversized: string[];
  skippedQuota: string[];
  blockedReason: string | null;
  usedBytes: number;
  boardCount: number;
  quota: CloudQuota;
  syncedIds: string[];
}

export const SYNC_COOLDOWN_MS = 10_000;
export const FREE_DAILY_WRITE_LIMIT = 40;
const WRITE_GUARD_KEY = 'alpha:cloudWriteGuard';

interface WriteGuardState {
  day: string;
  writes: number;
  lastSyncAt: number;
}

function utcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function readWriteGuard(nowMs: number): WriteGuardState {
  const day = utcDayKey(nowMs);
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(WRITE_GUARD_KEY) : null;
    if (!raw) return { day, writes: 0, lastSyncAt: 0 };
    const parsed = JSON.parse(raw) as Partial<WriteGuardState>;
    if (parsed.day !== day) return { day, writes: 0, lastSyncAt: typeof parsed.lastSyncAt === 'number' ? parsed.lastSyncAt : 0 };
    return {
      day,
      writes: typeof parsed.writes === 'number' && parsed.writes >= 0 ? parsed.writes : 0,
      lastSyncAt: typeof parsed.lastSyncAt === 'number' && parsed.lastSyncAt >= 0 ? parsed.lastSyncAt : 0,
    };
  } catch {
    return { day, writes: 0, lastSyncAt: 0 };
  }
}

function saveWriteGuard(state: WriteGuardState): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(WRITE_GUARD_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function checkWriteGuard(args: {
  plan: PlanId;
  nowMs?: number;
  plannedWrites?: number;
}): { ok: true; remainingFreeWrites: number } | { ok: false; reason: string } {
  const nowMs = args.nowMs ?? Date.now();
  const state = readWriteGuard(nowMs);
  if (state.lastSyncAt > 0 && nowMs - state.lastSyncAt < SYNC_COOLDOWN_MS) {
    const waitSec = Math.ceil((SYNC_COOLDOWN_MS - (nowMs - state.lastSyncAt)) / 1000);
    return { ok: false, reason: `Please wait ${waitSec}s before syncing again.` };
  }
  const remainingFreeWrites = Math.max(0, FREE_DAILY_WRITE_LIMIT - state.writes);
  if (args.plan === 'free' && state.writes + (args.plannedWrites ?? 1) > FREE_DAILY_WRITE_LIMIT) {
    return {
      ok: false,
      reason: 'Daily free sync limit reached to keep cloud usage safe. Your boards are still saved locally and sync resets tomorrow.',
    };
  }
  return { ok: true, remainingFreeWrites };
}

export function recordCloudWrites(count: number, nowMs = Date.now(), markSync = true): void {
  const state = readWriteGuard(nowMs);
  state.writes += Math.max(0, count);
  if (markSync) state.lastSyncAt = nowMs;
  saveWriteGuard(state);
}

/**
 * Determine which oldest cloud boards to remove (cloud-only, keeping local copies)
 * so the target board can fit inside the user's cloud quota.
 */
export function planEvictionsForBoard(args: {
  cloudBoards: CloudBoardMeta[];
  targetId: string;
  newBoardBytes: number;
  quota: CloudQuota;
}): { canFit: boolean; evictIds: string[] } {
  const { cloudBoards, targetId, newBoardBytes, quota } = args;
  if (newBoardBytes > quota.maxBoardBytes || newBoardBytes > quota.maxTotalBytes) {
    return { canFit: false, evictIds: [] };
  }
  const remaining = cloudBoards
    .filter((b) => b.id !== targetId)
    .sort((a, b) => a.updatedAt - b.updatedAt || a.createdAt - b.createdAt || a.id.localeCompare(b.id));

  let totalBytes = remaining.reduce((sum, b) => sum + b.sizeBytes, 0);
  const evictIds: string[] = [];

  while (remaining.length > 0 && (remaining.length + 1 > quota.maxBoards || totalBytes + newBoardBytes > quota.maxTotalBytes)) {
    const oldest = remaining.shift()!;
    totalBytes -= oldest.sizeBytes;
    evictIds.push(oldest.id);
  }

  if (remaining.length + 1 > quota.maxBoards || totalBytes + newBoardBytes > quota.maxTotalBytes) {
    return { canFit: false, evictIds: [] };
  }
  return { canFit: true, evictIds };
}

function utf8Bytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).byteLength;
  return str.length;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 10 ? 0 : 1)} MB`;
}

export function serializeBoardForCloud(board: BoardDoc): { payload: string; sizeBytes: number } {
  const payload = JSON.stringify(board);
  return { payload, sizeBytes: utf8Bytes(payload) };
}

export function deserializeBoardFromCloud(payload: string): BoardDoc {
  const parsed = JSON.parse(payload) as BoardDoc;
  if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string' || !Array.isArray(parsed.elements)) {
    throw new Error('Cloud board payload is invalid.');
  }
  return parsed;
}

export function validateCloudQuota(args: {
  plan: PlanId;
  policy: CloudSyncPolicy;
  currentBoardCount: number;
  currentUsedBytes: number;
  existingBoardBytes?: number;
  newBoardBytes: number;
}): { ok: true } | { ok: false; reason: string } {
  const { plan, policy, currentBoardCount, currentUsedBytes, existingBoardBytes, newBoardBytes } = args;
  const quota = CLOUD_QUOTAS[plan];

  if (plan === 'free' && !policy.freeSyncEnabled) {
    return {
      ok: false,
      reason: 'Free cloud sync is temporarily paused because the free shared pool is full. Local saving still works offline.',
    };
  }
  if (newBoardBytes > quota.maxBoardBytes) {
    return {
      ok: false,
      reason: `Board is too large for ${plan} cloud sync (${formatBytes(newBoardBytes)} > ${formatBytes(quota.maxBoardBytes)} max). Local saving still works.`,
    };
  }
  const isNewBoard = existingBoardBytes === undefined;
  if (isNewBoard && currentBoardCount + 1 > quota.maxBoards) {
    return {
      ok: false,
      reason: `Cloud board limit reached (${quota.maxBoards} boards max on ${plan}).`,
    };
  }
  const nextTotalBytes = currentUsedBytes - (existingBoardBytes ?? 0) + newBoardBytes;
  if (nextTotalBytes > quota.maxTotalBytes) {
    return {
      ok: false,
      reason: `Cloud storage quota reached (${formatBytes(nextTotalBytes)} > ${formatBytes(quota.maxTotalBytes)} max on ${plan}).`,
    };
  }
  return { ok: true };
}

export function planSyncMerge(
  localMetas: Pick<BoardMeta, 'id' | 'updatedAt'>[],
  cloudMetas: Pick<CloudBoardMeta, 'id' | 'updatedAt'>[],
): { toPush: string[]; toPull: string[] } {
  const cloudById = new Map(cloudMetas.map((m) => [m.id, m]));
  const localById = new Map(localMetas.map((m) => [m.id, m]));
  const toPush: string[] = [];
  const toPull: string[] = [];

  for (const local of localMetas) {
    const cloud = cloudById.get(local.id);
    if (!cloud || local.updatedAt > cloud.updatedAt) {
      toPush.push(local.id);
    }
  }
  for (const cloud of cloudMetas) {
    const local = localById.get(cloud.id);
    if (!local || cloud.updatedAt > local.updatedAt) {
      toPull.push(cloud.id);
    }
  }
  return { toPush, toPull };
}

export async function getCloudPolicy(): Promise<CloudSyncPolicy> {
  const db = getFirebaseDb();
  if (!db) return DEFAULT_SYNC_POLICY;
  try {
    const snap = await getDoc(doc(db, 'config', 'syncPolicy'));
    if (!snap.exists()) return DEFAULT_SYNC_POLICY;
    const data = snap.data();
    return {
      freeSyncEnabled: data.freeSyncEnabled !== false,
      freePoolLimitBytes:
        typeof data.freePoolLimitBytes === 'number' && data.freePoolLimitBytes > 0
          ? data.freePoolLimitBytes
          : DEFAULT_SYNC_POLICY.freePoolLimitBytes,
    };
  } catch {
    return DEFAULT_SYNC_POLICY;
  }
}

export async function ensureUserProfile(user: AuthUserSummary): Promise<CloudUserProfile> {
  const db = getFirebaseDb();
  if (!db) throw new Error('Cloud database is not configured in this build.');
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  const now = Date.now();
  if (snap.exists()) {
    const data = snap.data() as CloudUserProfile;
    const nextEmail = user.email.slice(0, 320);
    const nextName = user.displayName.slice(0, 120);
    if (data.email !== nextEmail || data.displayName !== nextName) {
      await updateDoc(ref, {
        email: nextEmail,
        displayName: nextName,
        updatedAt: now,
      });
      return { ...data, email: nextEmail, displayName: nextName, updatedAt: now };
    }
    return data;
  }
  const profile: CloudUserProfile = {
    email: user.email.slice(0, 320),
    displayName: user.displayName.slice(0, 120),
    plan: 'free',
    usedBytes: 0,
    boardCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(ref, profile);
  return profile;
}

export async function getCloudStatus(user: AuthUserSummary): Promise<CloudStatus> {
  const [profile, policy] = await Promise.all([ensureUserProfile(user), getCloudPolicy()]);
  return {
    profile,
    quota: CLOUD_QUOTAS[profile.plan] ?? CLOUD_QUOTAS.free,
    policy,
  };
}

export async function listCloudBoardIds(user: AuthUserSummary): Promise<Set<string>> {
  const db = getFirebaseDb();
  if (!db) return new Set();
  const snap = await getDocs(collection(db, 'users', user.uid, 'boards'));
  const ids = new Set<string>();
  snap.forEach((d) => ids.add(d.id));
  return ids;
}

export async function syncAllBoards(user: AuthUserSummary): Promise<SyncReport> {
  const db = getFirebaseDb();
  if (!db) throw new Error('Cloud database is not configured in this build.');

  const [{ profile, quota, policy }, localMetas, cloudSnap] = await Promise.all([
    getCloudStatus(user),
    listBoards(),
    getDocs(collection(db, 'users', user.uid, 'boards')),
  ]);

  let cloudMetas: CloudBoardMeta[] = [];
  const cloudSizeById = new Map<string, number>();
  const cloudCreatedById = new Map<string, number>();
  cloudSnap.forEach((d) => {
    const data = d.data();
    const sizeBytes = typeof data.sizeBytes === 'number' ? data.sizeBytes : 0;
    const createdAt = typeof data.createdAt === 'number' ? data.createdAt : 0;
    cloudMetas.push({
      id: d.id,
      name: typeof data.name === 'string' ? data.name : 'Untitled',
      sizeBytes,
      createdAt,
      updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : 0,
    });
    cloudSizeById.set(d.id, sizeBytes);
    if (createdAt > 0) cloudCreatedById.set(d.id, createdAt);
  });

  const { toPush, toPull } = planSyncMerge(localMetas, cloudMetas);
  const localById = new Map(localMetas.map((m) => [m.id, m]));
  let usedBytes = cloudMetas.reduce((sum, m) => sum + m.sizeBytes, 0);
  let boardCount = cloudMetas.length;
  let pushed = 0;
  let pulled = 0;
  let evicted = 0;
  let writesUsed = 0;
  const skippedOversized: string[] = [];
  const skippedQuota: string[] = [];
  let blockedReason: string | null = null;

  // 1. Pull newer cloud boards to local IndexedDB.
  for (const id of toPull) {
    const cloudDoc = cloudSnap.docs.find((d) => d.id === id);
    const payload = cloudDoc?.data()?.payload;
    if (typeof payload !== 'string') continue;
    try {
      const board = deserializeBoardFromCloud(payload);
      await saveBoard(board, await makeThumbnail(board));
      pulled++;
    } catch {
      // Skip malformed cloud record without breaking the rest of sync.
    }
  }

  // 2. Check billing/abuse failsafe before writing to Firestore.
  if (toPush.length > 0) {
    const guard = checkWriteGuard({ plan: profile.plan, plannedWrites: 1 });
    if (!guard.ok) {
      blockedReason = guard.reason;
      return {
        pushed,
        pulled,
        evicted,
        skippedOversized,
        skippedQuota,
        blockedReason,
        usedBytes: Math.min(usedBytes, quota.maxTotalBytes),
        boardCount: Math.min(boardCount, quota.maxBoards),
        quota,
        syncedIds: cloudMetas.map((m) => m.id),
      };
    }
  }

  // 3. Push newer local boards (newest first), auto-evicting oldest cloud copies when needed.
  const orderedPush = [...toPush].sort((a, b) => (localById.get(b)?.updatedAt ?? 0) - (localById.get(a)?.updatedAt ?? 0));
  for (const id of orderedPush) {
    const board = await loadBoard(id);
    if (!board) continue;
    const { payload, sizeBytes } = serializeBoardForCloud(board);
    const existingBytes = cloudSizeById.get(id);

    if (profile.plan === 'free' && !policy.freeSyncEnabled) {
      blockedReason = 'Free cloud sync is temporarily paused while the free pool resets. Your local boards are still safe offline.';
      break;
    }

    if (sizeBytes > quota.maxBoardBytes) {
      skippedOversized.push(board.name);
      continue;
    }

    const evictPlan = planEvictionsForBoard({
      cloudBoards: cloudMetas,
      targetId: id,
      newBoardBytes: sizeBytes,
      quota,
    });
    if (!evictPlan.canFit) {
      skippedQuota.push(board.name);
      continue;
    }

    const writesNeeded = evictPlan.evictIds.length + 1;
    const guardCheck = checkWriteGuard({ plan: profile.plan, plannedWrites: writesUsed + writesNeeded });
    if (!guardCheck.ok && writesUsed > 0) {
      blockedReason = guardCheck.reason;
      break;
    }

    // Remove oldest boards from cloud ONLY (local IndexedDB copies stay untouched).
    for (const evictId of evictPlan.evictIds) {
      await deleteDoc(doc(db, 'users', user.uid, 'boards', evictId));
      cloudMetas = cloudMetas.filter((m) => m.id !== evictId);
      cloudSizeById.delete(evictId);
      cloudCreatedById.delete(evictId);
      evicted++;
      writesUsed++;
    }

    const now = Date.now();
    const cleanName = (board.name.trim() || 'Untitled').slice(0, 120);
    const createdAt = cloudCreatedById.get(board.id) ?? Math.max(1, Math.floor(board.createdAt || now));
    const updatedAt = Math.max(1, Math.floor(board.updatedAt || now));
    await setDoc(doc(db, 'users', user.uid, 'boards', board.id), {
      id: board.id,
      name: cleanName,
      payload,
      sizeBytes,
      createdAt,
      updatedAt,
    });
    writesUsed++;

    const nextMeta: CloudBoardMeta = { id: board.id, name: cleanName, sizeBytes, createdAt, updatedAt };
    cloudMetas = [...cloudMetas.filter((m) => m.id !== board.id), nextMeta];
    cloudSizeById.set(board.id, sizeBytes);
    cloudCreatedById.set(board.id, createdAt);
    pushed++;
    if (existingBytes === undefined) boardCount = cloudMetas.length;
    usedBytes = cloudMetas.reduce((sum, m) => sum + m.sizeBytes, 0);
  }

  // 4. Reconcile user usage summary (bounded by Firestore Security Rules).
  usedBytes = cloudMetas.reduce((sum, m) => sum + m.sizeBytes, 0);
  boardCount = cloudMetas.length;
  const boundedUsed = Math.min(usedBytes, quota.maxTotalBytes);
  const boundedCount = Math.min(boardCount, quota.maxBoards);
  if (writesUsed > 0) {
    await updateDoc(doc(db, 'users', user.uid), {
      usedBytes: boundedUsed,
      boardCount: boundedCount,
      updatedAt: Date.now(),
    });
    writesUsed++;
    recordCloudWrites(writesUsed);
  } else {
    recordCloudWrites(0);
  }

  return {
    pushed,
    pulled,
    evicted,
    skippedOversized,
    skippedQuota,
    blockedReason,
    usedBytes: boundedUsed,
    boardCount: boundedCount,
    quota,
    syncedIds: cloudMetas.map((m) => m.id),
  };
}

export async function deleteCloudBoard(user: AuthUserSummary, boardId: string): Promise<void> {
  const db = getFirebaseDb();
  if (!db) return;
  const boardRef = doc(db, 'users', user.uid, 'boards', boardId);
  const snap = await getDoc(boardRef);
  if (!snap.exists()) return;
  const removedBytes = typeof snap.data()?.sizeBytes === 'number' ? snap.data().sizeBytes : 0;
  await deleteDoc(boardRef);
  const userRef = doc(db, 'users', user.uid);
  const userSnap = await getDoc(userRef);
  if (userSnap.exists()) {
    const data = userSnap.data() as CloudUserProfile;
    await updateDoc(userRef, {
      usedBytes: Math.max(0, (data.usedBytes ?? 0) - removedBytes),
      boardCount: Math.max(0, (data.boardCount ?? 0) - 1),
      updatedAt: Date.now(),
    });
  }
}
