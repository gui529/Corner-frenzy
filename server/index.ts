import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import { TICK_HZ, SNAP_HZ } from "../games/footmen-frenzy/shared/data";
import { Match } from "../games/footmen-frenzy/shared/sim";
import type { ClientMsg, LobbySlot, ServerMsg } from "../games/footmen-frenzy/shared/protocol";
import { cannonRoomCount, createCannonWss } from "../games/cannon-shootout/server/cannon";

const PORT = Number(process.env.PORT || 43174);
const HOST = process.env.HOST || "0.0.0.0";
const DIST = join(process.cwd(), "dist");
const startedAt = Date.now();

interface Client {
  id: string;
  ws: WebSocket;
  name: string;
  room: string | null;
  slot: number;
}

interface Room {
  code: string;
  host: string;
  practice: boolean;
  slots: { id: string | null; name: string; ready: boolean; bot: boolean }[];
  match: Match | null;
  started: boolean;
}

const clients = new Map<WebSocket, Client>();
const rooms = new Map<string, Room>();

function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function code(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 4; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return rooms.has(out) ? code() : out;
}

function lobbyPayload(room: Room, client: Client): ServerMsg {
  const slots: LobbySlot[] = room.slots.map((s, slot) => ({
    slot,
    name: s.name,
    ready: s.ready,
    you: s.id === client.id,
    bot: s.bot,
  }));
  const humans = room.slots.filter((s) => s.id && !s.bot);
  const canStart = humans.length >= 1 && humans.every((s) => s.ready || s.id === room.host);
  return { t: "lobby", code: room.code, host: room.host === client.id, slots, canStart };
}

function broadcastLobby(room: Room): void {
  for (const c of clients.values()) {
    if (c.room === room.code) send(c.ws, lobbyPayload(room, c));
  }
}

function emptyRoom(practice: boolean): Room {
  return {
    code: code(),
    host: "",
    practice,
    slots: Array.from({ length: 8 }, () => ({ id: null, name: "", ready: false, bot: false })),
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
    if (room.match && room.started) room.match.eliminate(client.slot);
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
  // Fill empty corners with one computer player so the four-way fight still happens.
  for (let team = 0; team < 4; team++) {
    const a = room.slots[team * 2];
    const b = room.slots[team * 2 + 1];
    if (!a.id && !b.id) {
      a.bot = true;
      a.name = `Computer ${team + 1}`;
      a.ready = true;
    }
  }
  const roster = room.slots
    .map((s, slot) => ({ slot, name: s.name, bot: s.bot, id: s.id }))
    .filter((s) => s.id || s.bot);
  room.match = new Match(roster.map(({ slot, name, bot }) => ({ slot, name, bot })));
  room.started = true;
  for (const c of clients.values()) {
    if (c.room !== room.code) continue;
    const idx = room.slots.findIndex((s) => s.id === c.id);
    c.slot = idx;
  }
}

function handle(client: Client, msg: ClientMsg): void {
  if (msg.t === "create" || msg.t === "practice") {
    leave(client);
    client.name = msg.name.slice(0, 16) || "Captain";
    const room = emptyRoom(msg.t === "practice");
    room.host = client.id;
    room.slots[0] = { id: client.id, name: client.name, ready: true, bot: false };
    rooms.set(room.code, room);
    client.room = room.code;
    client.slot = 0;
    send(client.ws, { t: "welcome", id: client.id, code: room.code, practice: room.practice });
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
    client.name = msg.name.slice(0, 16) || "Captain";
    room.slots[open] = { id: client.id, name: client.name, ready: false, bot: false };
    client.room = room.code;
    client.slot = open;
    send(client.ws, { t: "welcome", id: client.id, code: room.code, practice: false });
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
      if (msg.slot < 0 || msg.slot > 7 || room.slots[msg.slot].id) return;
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
        send(client.ws, { t: "error", message: "Every joined player must ready up first." });
        return;
      }
      startRoom(room);
    }
    return;
  }
  if (room.match) room.match.command(client.slot, msg);
}

const mime: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
};

const server = createServer((req, res) => {
  const url = req.url?.split("?")[0] || "/";
  if (url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      ok: true,
      rooms: rooms.size,
      cannonRooms: cannonRoomCount(),
      players: clients.size,
      uptime: Math.round((Date.now() - startedAt) / 1000),
    }));
    return;
  }
  if (!existsSync(DIST)) {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("Corner Frenzy server");
    return;
  }
  let file = normalize(join(DIST, url === "/" ? "index.html" : url));
  if (!file.startsWith(DIST)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(DIST, "index.html");
  res.writeHead(200, { "content-type": mime[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});

const wss = new WebSocketServer({ noServer: true });
const cannonWss = createCannonWss();
server.on("upgrade", (req, socket, head) => {
  const path = req.url?.split("?")[0];
  if (path === "/ws") {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
    return;
  }
  if (path === "/cannon-ws") {
    cannonWss.handleUpgrade(req, socket, head, (ws) => cannonWss.emit("connection", ws, req));
    return;
  }
  socket.destroy();
});
wss.on("connection", (ws) => {
  const client: Client = { id: Math.random().toString(36).slice(2), ws, name: "", room: null, slot: -1 };
  clients.set(ws, client);
  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as ClientMsg;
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

server.listen(PORT, HOST, () => {
  console.log(`Corner Frenzy on http://${HOST}:${PORT}`);
});
