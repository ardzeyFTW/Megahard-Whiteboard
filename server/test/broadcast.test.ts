// Tests for Broadcast / Lecture Mode (MSG_AWARENESS suppression) and Fan-Out Relay Durable Object shards.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, execSync, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as Y from 'yjs';
import * as sync from 'y-protocols/sync';
import { createRoom } from '../../src/sync/connection';
import { MSG_AWARENESS, MSG_SYNC, type CreatedRoom, type RoomStatus, type ServerMessage } from '../../src/sync/protocol';

const PORT = 8798;
const SERVER = `http://127.0.0.1:${PORT}`;
const WS_SERVER = `ws://127.0.0.1:${PORT}`;
const stateDir = join(__dirname, '..', '.wrangler', 'test-broadcast-state');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let server: ChildProcess | null = null;

async function startServer() {
  server = spawn(process.execPath, [
    'node_modules/wrangler/bin/wrangler.js', 'dev', '--ip', '127.0.0.1', '--port', String(PORT), '--persist-to', stateDir,
    '--var', 'GRACE_SECONDS:30', '--var', 'PICKUP_SECONDS:30', '--var', 'ROOMS_PER_HOUR:100',
    '--var', 'MAX_VIEWERS:20', '--var', 'BROADCAST_VIEWER_THRESHOLD:2',
  ], {
    cwd: join(__dirname, '..'),
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`wrangler dev didn't start:\n${output}`)), 60000);
    const onData = (d: Buffer) => {
      output += d.toString();
      if (/Ready on/i.test(output)) {
        clearTimeout(timer);
        resolve();
      }
    };
    server?.stdout?.on('data', onData);
    server?.stderr?.on('data', onData);
    server?.on('exit', (code) => reject(new Error(`wrangler dev exited (${code}):\n${output}`)));
  });
}

function stopServer() {
  if (!server?.pid) return;
  if (process.platform === 'win32') {
    const run = (cmd: string) => {
      try { execSync(cmd, { stdio: 'ignore' }); } catch { /* already gone */ }
    };
    run(`taskkill /pid ${server.pid} /T /F`);
    run(`powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"`);
  } else {
    server.kill('SIGTERM');
  }
  server = null;
}

interface RawClient {
  ws: WebSocket;
  texts: ServerMessage[];
  binaries: Uint8Array[];
  welcome: Extract<ServerMessage, { t: 'welcome' }>;
  close: () => void;
}

async function openRaw(room: CreatedRoom, secret: string, name: string, relayShard?: number): Promise<RawClient> {
  const qs = relayShard !== undefined ? `?relay=${relayShard}` : '';
  const ws = new WebSocket(`${WS_SERVER}/rooms/${room.roomId}/ws${qs}`);
  ws.binaryType = 'arraybuffer';
  const texts: ServerMessage[] = [];
  const binaries: Uint8Array[] = [];
  let welcomeResolve!: (m: Extract<ServerMessage, { t: 'welcome' }>) => void;
  let welcomeReject!: (err: Error) => void;
  const welcomePromise = new Promise<Extract<ServerMessage, { t: 'welcome' }>>((res, rej) => {
    welcomeResolve = res;
    welcomeReject = rej;
  });

  ws.addEventListener('message', (e) => {
    if (typeof e.data === 'string') {
      const msg = JSON.parse(e.data) as ServerMessage;
      texts.push(msg);
      if (msg.t === 'welcome') welcomeResolve(msg);
      if (msg.t === 'error') welcomeReject(new Error(`Server error: ${msg.code}`));
    } else {
      binaries.push(new Uint8Array(e.data as ArrayBuffer));
    }
  });
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ t: 'hello', secret, name }));
  });
  ws.addEventListener('error', () => welcomeReject(new Error('WebSocket error')));
  const welcome = await welcomePromise;
  return {
    ws,
    texts,
    binaries,
    welcome,
    close: () => {
      try { ws.close(); } catch { /* ignore */ }
    },
  };
}

function encodeAwareness(clientId: number, clock: number, state: Record<string, unknown>): Uint8Array {
  const inner = encoding.createEncoder();
  encoding.writeVarUint(inner, 1);
  encoding.writeVarUint(inner, clientId);
  encoding.writeVarUint(inner, clock);
  encoding.writeVarString(inner, JSON.stringify(state));

  const outer = encoding.createEncoder();
  encoding.writeVarUint(outer, MSG_AWARENESS);
  encoding.writeVarUint8Array(outer, encoding.toUint8Array(inner));
  return encoding.toUint8Array(outer);
}

function hasAwarenessFrom(client: RawClient, clientId: number): boolean {
  for (const buf of client.binaries) {
    const d = decoding.createDecoder(buf);
    if (decoding.readVarUint(d) !== MSG_AWARENESS) continue;
    const inner = decoding.createDecoder(decoding.readVarUint8Array(d));
    const n = decoding.readVarUint(inner);
    for (let i = 0; i < n; i++) {
      const id = decoding.readVarUint(inner);
      decoding.readVarUint(inner);
      decoding.readVarString(inner);
      if (id === clientId) return true;
    }
  }
  return false;
}

function decodeTextFromSync(client: RawClient, key: string): string | undefined {
  const doc = new Y.Doc();
  for (const buf of client.binaries) {
    const d = decoding.createDecoder(buf);
    if (decoding.readVarUint(d) !== MSG_SYNC) continue;
    const reply = encoding.createEncoder();
    sync.readSyncMessage(d, reply, doc, null);
  }
  return doc.getMap<string>('meta').get(key);
}

async function waitFor(fn: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await sleep(25);
  }
  throw new Error('Timed out waiting');
}

function lastStatus(client: RawClient): RoomStatus | undefined {
  for (let i = client.texts.length - 1; i >= 0; i--) {
    const m = client.texts[i];
    if (m.t === 'status') return m.room;
  }
  return client.welcome.room;
}

beforeAll(async () => {
  rmSync(stateDir, { recursive: true, force: true });
  await startServer();
}, 70000);

afterAll(stopServer);

describe('broadcast mode & fan-out relay', () => {
  it('activates broadcast mode at threshold, drops viewer awareness fan-out, skips viewer resend_presence, and still delivers host awareness', async () => {
    const room = await createRoom(SERVER);
    const host = await openRaw(room, room.hostKey, 'Host');
    const v1 = await openRaw(room, room.viewSecret, 'Viewer 1');
    // Below threshold (1 viewer < 2)
    expect(v1.welcome.room.broadcastMode).toBe(false);

    // Clear recorded messages before viewer 2 triggers threshold (2 viewers >= 2)
    host.texts.length = 0;
    v1.texts.length = 0;
    v1.binaries.length = 0;

    const v2 = await openRaw(room, room.viewSecret, 'Viewer 2');
    expect(v2.welcome.room.broadcastMode).toBe(true);
    await waitFor(() => lastStatus(host)?.broadcastMode === true);
    await sleep(100);

    // Host should have received resend_presence; v1 (viewer) should NOT in broadcast mode.
    expect(host.texts.some((m) => m.t === 'resend_presence')).toBe(true);
    expect(v1.texts.some((m) => m.t === 'resend_presence')).toBe(false);

    // Viewer 1 sends awareness -> should be dropped (not fanned out to v2 or host).
    v1.ws.send(encodeAwareness(101, 1, { user: { name: 'Viewer 1' } }));
    await sleep(150);
    expect(hasAwarenessFrom(v2, 101)).toBe(false);
    expect(hasAwarenessFrom(host, 101)).toBe(false);

    // Host sends awareness -> MUST still reach all viewers in broadcast mode.
    host.ws.send(encodeAwareness(999, 1, { user: { name: 'Host' } }));
    await waitFor(() => hasAwarenessFrom(v1, 999) && hasAwarenessFrom(v2, 999));

    host.close();
    v1.close();
    v2.close();
  }, 30000);

  it('connects relayed viewers via ?relay=0, counts them in RoomStatus, delivers snapshot + live updates + host awareness', async () => {
    const room = await createRoom(SERVER);
    const host = await openRaw(room, room.hostKey, 'Host');

    // Host writes initial state into the room Yjs doc.
    const hostDoc = new Y.Doc();
    hostDoc.getMap<string>('meta').set('title', 'Lecture 1');
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    sync.writeUpdate(enc, Y.encodeStateAsUpdate(hostDoc));
    host.ws.send(encoding.toUint8Array(enc));
    await sleep(100);

    // Relayed viewer joins shard 0.
    const relayed = await openRaw(room, room.viewSecret, 'Student R1', 0);
    expect(relayed.welcome.role).toBe('view');
    expect(relayed.welcome.room.viewers).toBe(1);
    await waitFor(() => lastStatus(host)?.viewers === 1);
    await waitFor(() => decodeTextFromSync(relayed, 'title') === 'Lecture 1');

    // Host sends a live update -> forwarded to relayed viewer.
    hostDoc.getMap<string>('meta').set('slide', 'Page 2');
    const enc2 = encoding.createEncoder();
    encoding.writeVarUint(enc2, MSG_SYNC);
    sync.writeUpdate(enc2, Y.encodeStateAsUpdate(hostDoc));
    host.ws.send(encoding.toUint8Array(enc2));
    await waitFor(() => decodeTextFromSync(relayed, 'slide') === 'Page 2');

    // Host sends awareness -> forwarded to relayed viewer.
    host.ws.send(encodeAwareness(777, 1, { user: { name: 'Host' } }));
    await waitFor(() => hasAwarenessFrom(relayed, 777));

    // When relayed viewer disconnects, RoomStatus count returns to 0.
    relayed.close();
    await waitFor(() => lastStatus(host)?.viewers === 0);

    host.close();
  }, 30000);
});
