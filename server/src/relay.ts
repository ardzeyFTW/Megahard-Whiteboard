// Lightweight fan-out relay Durable Object for high-scale rooms (e.g. 500 viewers per shard).
// Subscribes to updates pushed from the authoritative Room DO and forwards them read-only to viewers.
import { DurableObject } from 'cloudflare:workers';
import * as encoding from 'lib0/encoding';
import * as sync from 'y-protocols/sync';
import {
  CLOSE_CODES,
  MAX_NAME,
  MSG_SYNC,
  type ClientMessage,
  type ErrorCode,
  type RoomStatus,
  type ServerMessage,
} from '../../src/sync/protocol';
import type { Env } from './room';

interface RelayAttachment {
  roomId: string;
  shardName: string;
  authed?: boolean;
}

const MAX_CONTROL_BYTES = 16 * 1024;

export class Relay extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected a WebSocket', { status: 426 });
    }
    const url = new URL(request.url);
    const roomId = url.searchParams.get('room') ?? '';
    const shardName = url.searchParams.get('shard') ?? '';
    if (!roomId || !shardName) {
      return new Response('Missing room or shard', { status: 400 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ roomId, shardName, authed: false } satisfies RelayAttachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    // Relayed viewers are strictly read-only; ignore binary sync/awareness frames from them.
    if (typeof message !== 'string') return;
    if (message.length > MAX_CONTROL_BYTES) return this.fail(ws, 'bad_request');
    const att = ws.deserializeAttachment() as RelayAttachment;
    if (att.authed) return;

    let msg: ClientMessage;
    try {
      msg = JSON.parse(message);
    } catch {
      return this.fail(ws, 'bad_request');
    }
    if (msg?.t !== 'hello') return;

    const name = typeof msg.name === 'string' ? msg.name.trim().slice(0, MAX_NAME) : '';
    if (typeof msg.secret !== 'string' || !name) return this.fail(ws, 'bad_request');

    const roomStub = this.env.ROOMS.get(this.env.ROOMS.idFromName(att.roomId));
    const check = await roomStub.verifyViewer(msg.secret);
    if (check !== 'ok') return this.fail(ws, check === 'forbidden' ? 'bad_secret' : check);

    ws.serializeAttachment({ ...att, authed: true } satisfies RelayAttachment);
    const count = this.authedSockets().length;
    const [status, snapshot] = await Promise.all([
      roomStub.registerRelay(att.shardName, count),
      roomStub.getDocSnapshot(),
    ]);

    this.send(ws, { t: 'welcome', role: 'view', color: 0, room: status });
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    sync.writeUpdate(encoder, snapshot);
    try {
      ws.send(encoding.toUint8Array(encoder));
    } catch {
      /* socket closing */
    }
  }

  async webSocketClose(ws: WebSocket) {
    await this.onLeave(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.onLeave(ws);
  }

  // ------------------------------------------------------------ called by Room DO

  async broadcastBinary(data: ArrayBuffer): Promise<void> {
    for (const ws of this.authedSockets()) {
      try {
        ws.send(data);
      } catch {
        /* socket closing */
      }
    }
  }

  async broadcastStatus(room: RoomStatus): Promise<void> {
    const payload = JSON.stringify({ t: 'status', room } satisfies ServerMessage);
    for (const ws of this.authedSockets()) {
      try {
        ws.send(payload);
      } catch {
        /* socket closing */
      }
    }
  }

  async closeAll(code: ErrorCode): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) {
      this.fail(ws, code);
    }
  }

  // ------------------------------------------------------------ helpers

  private authedSockets(leaving?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => {
      if (ws === leaving) return false;
      const att = ws.deserializeAttachment() as RelayAttachment | null;
      return Boolean(att?.authed);
    });
  }

  private async onLeave(ws: WebSocket) {
    const att = ws.deserializeAttachment() as RelayAttachment | null;
    try {
      ws.close(1000);
    } catch {
      /* already closed */
    }
    if (!att?.authed || !att.roomId || !att.shardName) return;
    const remaining = this.authedSockets(ws).length;
    const roomStub = this.env.ROOMS.get(this.env.ROOMS.idFromName(att.roomId));
    await roomStub.registerRelay(att.shardName, remaining).catch(() => {});
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket closing */
    }
  }

  private fail(ws: WebSocket, code: ErrorCode) {
    this.send(ws, { t: 'error', code });
    const att = (ws.deserializeAttachment() ?? { roomId: '', shardName: '' }) as RelayAttachment;
    ws.serializeAttachment({ ...att, authed: false } satisfies RelayAttachment);
    try {
      ws.close(CLOSE_CODES[code], code);
    } catch {
      /* already closed */
    }
  }
}
