import { WebSocketServer, type WebSocket } from "ws";
import { SNAP_HZ, TICK_HZ, seatCount, sideOf, type CannonMode } from "../shared/cannon/data";
import type { CannonClientMsg, CannonLobbySlot, CannonServerMsg } from "../shared/cannon/protocol";
import { CannonMatch } from "../shared/cannon/sim";

interface Client {
  id: string;
  ws: WebSocket;
  name: string;
  room: string | null;
  slot: number;
}

interface Seat {
  id: string | null;
  name: string;
  ready: boolean;
  bot: boolean;
}

interface Room {
  code: string;
  host: string;
  practice: boolean;
  mode: CannonMode;
  slots: Seat[];
  match: CannonMatch | null;
  started: boolean;
}

const clients = new Map<WebSocket, Client>();
const rooms = new Map<string, Room>();

function send(ws: WebSocket, msg: CannonServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function code(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 4; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return rooms.has(out) ? code() : out;
}

function parseMode(mode: unknown): CannonMode {
  return mode === "duo" ? "duo" : "solo";
}

function lobbyPayload(room: Room, client: Client): CannonServerMsg {
  const slots: CannonLobbySlot[] = room.slots.map((s, slot) => ({
    slot,
    side: sideOf(slot, room.mode),
    name: s.name,
    ready: s.ready,
    you: s.id === client.id,
    bot: s.bot,
  }));
  const humans = room.slots.filter((s) => s.id && !s.bot);
  const canStart = humans.length >= 1 && humans.every((s) => s.ready || s.id === room.host);
  return { t: "lobby", code: room.code, host: room.host === client.id, mode: room.mode, slots, canStart };
}

function broadcastLobby(room: Room): void {
  for (const c of clients.values()) {
    if (c.room === room.code) send(c.ws, lobbyPayload(room, c));
  }
}

function emptyRoom(practice: boolean, mode: CannonMode): Room {
  return {
    code: code(),
    host: "",
    practice,
    mode,
    slots: Array.from({ length: seatCount(mode) }, () => ({ id: null, name: "", ready: false, bot: false })),
    match: null,
    started: false,
  };
}

function leave(client: Client): void {
  if (!client.room) return;
  const room = rooms.get(client.room);
  client.room = null;
  if (!room) return;
  const slot = room.slots.find((s) => s.id === client.id);
  if (slot) {
    if (room.match && room.started) room.match.leaveSeat(client.slot);
    slot.id = null;
    slot.name = "";
    slot.ready = false;
    slot.bot = false;
  }
  const humans = room.slots.filter((s) => s.id);
  if (humans.length === 0) {
    rooms.delete(room.code);
    return;
  }
  if (room.host === client.id) room.host = humans[0].id!;
  if (!room.started) broadcastLobby(room);
}

function startRoom(room: Room): void {
  if (room.started) return;
  for (let i = 0; i < room.slots.length; i++) {
    if (!room.slots[i].id && !room.slots[i].bot) {
      room.slots[i] = {
        id: null,
        name: `Computer ${sideOf(i, room.mode) + 1}`,
        ready: true,
        bot: true,
      };
    }
  }
  const roster = room.slots.map((s, slot) => ({
    slot,
    name: s.name || (s.bot ? "Computer Gunner" : "Gunner"),
    bot: s.bot || !s.id,
  }));
  room.match = new CannonMatch(room.code, room.practice, room.mode, roster);
  room.started = true;
  for (const c of clients.values()) {
    if (c.room !== room.code) continue;
    c.slot = room.slots.findIndex((s) => s.id === c.id);
  }
}

function handle(client: Client, msg: CannonClientMsg): void {
  if (msg.t === "create" || msg.t === "practice") {
    leave(client);
    client.name = msg.name.slice(0, 16) || "Gunner";
    const room = emptyRoom(msg.t === "practice", parseMode(msg.mode));
    room.host = client.id;
    room.slots[0] = { id: client.id, name: client.name, ready: true, bot: false };
    rooms.set(room.code, room);
    client.room = room.code;
    client.slot = 0;
    send(client.ws, {
      t: "welcome",
      id: client.id,
      code: room.code,
      practice: room.practice,
      slot: 0,
      mode: room.mode,
    });
    if (room.practice) startRoom(room);
    else broadcastLobby(room);
    return;
  }
  if (msg.t === "join") {
    const room = rooms.get(msg.code.trim().toUpperCase());
    if (!room || room.started) {
      send(client.ws, { t: "error", message: "That room is closed or already fighting." });
      return;
    }
    const open = room.slots.findIndex((s) => !s.id && !s.bot);
    if (open < 0) {
      send(client.ws, { t: "error", message: "That room is full." });
      return;
    }
    leave(client);
    client.name = msg.name.slice(0, 16) || "Gunner";
    room.slots[open] = { id: client.id, name: client.name, ready: false, bot: false };
    client.room = room.code;
    client.slot = open;
    send(client.ws, {
      t: "welcome",
      id: client.id,
      code: room.code,
      practice: false,
      slot: open,
      mode: room.mode,
    });
    broadcastLobby(room);
    return;
  }

  const room = client.room ? rooms.get(client.room) : undefined;
  if (!room) return;
  if (msg.t === "leave") {
    leave(client);
    return;
  }
  if (!room.started) {
    if (msg.t === "slot") {
      if (msg.slot < 0 || msg.slot >= room.slots.length || room.slots[msg.slot].id) return;
      const cur = room.slots[client.slot];
      room.slots[client.slot] = { id: null, name: "", ready: false, bot: false };
      room.slots[msg.slot] = { id: client.id, name: client.name, ready: cur.ready, bot: false };
      client.slot = msg.slot;
      broadcastLobby(room);
    } else if (msg.t === "ready") {
      room.slots[client.slot].ready = msg.ready;
      broadcastLobby(room);
    } else if (msg.t === "start" && room.host === client.id) {
      const guestsReady = room.slots.every((s) => !s.id || s.id === room.host || s.ready);
      if (!guestsReady) {
        send(client.ws, { t: "error", message: "Every joined gunner must ready up first." });
        return;
      }
      startRoom(room);
    }
    return;
  }
  if (!room.match) return;
  if (msg.t === "aim") room.match.setAim(client.slot, msg.yaw, msg.pitch, msg.power);
  if (msg.t === "fire") room.match.fire(client.slot);
}

export function cannonRoomCount(): number {
  return rooms.size;
}

export function createCannonWss(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  wss.on("connection", (ws) => {
    const client: Client = {
      id: Math.random().toString(36).slice(2),
      ws,
      name: "",
      room: null,
      slot: -1,
    };
    clients.set(ws, client);
    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as CannonClientMsg;
        handle(client, msg);
      } catch {
        send(ws, { t: "error", message: "Bad message." });
      }
    });
    ws.on("close", () => {
      leave(client);
      clients.delete(ws);
    });
  });

  setInterval(() => {
    for (const room of rooms.values()) {
      if (room.match) room.match.step();
    }
  }, 1000 / TICK_HZ);

  setInterval(() => {
    for (const room of rooms.values()) {
      if (!room.match) continue;
      for (const c of clients.values()) {
        if (c.room === room.code && c.slot >= 0) send(c.ws, room.match.snapshot(c.slot));
      }
    }
  }, 1000 / SNAP_HZ);
  return wss;
}
