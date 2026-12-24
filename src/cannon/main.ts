import {
  DEFAULT_AIM,
  PITCH_MAX,
  PITCH_MIN,
  POWER_MAX,
  POWER_MIN,
  SIDE_COLORS,
  SIDE_NAMES,
  YAW_MAX,
  YAW_MIN,
  clamp,
  sideOf,
  type CannonMode,
} from "../../shared/cannon/data";
import type { CannonClientMsg, CannonLobbySlot, CannonServerMsg } from "../../shared/cannon/protocol";
import { CannonMatch, practiceRoster } from "../../shared/cannon/sim";
import { lockLandscape, pointerOn, setLandscapePlay, watchOrientation } from "./orient";
import { CannonScene } from "./scene";

const app = document.querySelector<HTMLDivElement>("#app")!;

let ws: WebSocket | null = null;
let local: CannonMatch | null = null;
let scene: CannonScene | null = null;
let name = "Gunner";
let status = "Ready when you are.";
let error = "";
let lobby: {
  code: string;
  host: boolean;
  mode: CannonMode;
  slots: CannonLobbySlot[];
  canStart: boolean;
} | null = null;
let you = 0;
let mode: CannonMode = "solo";
let practice = false;
let code = "";
let phase: "menu" | "lobby" | "play" | "over" = "menu";
let seated = false;
let yaw: number = DEFAULT_AIM.yaw;
let pitch: number = DEFAULT_AIM.pitch;
let power: number = DEFAULT_AIM.power;
let lastSnap: Extract<CannonServerMsg, { t: "snap" }> | null = null;
let last = performance.now();
let acc = 0;
let hudKey = "";
let loadFrac = 0;
let loading = true;
let stickDrag: { id: number } | null = null;
let powerDrag: { id: number } | null = null;

function send(msg: CannonClientMsg): void {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function socketUrl(): string {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/cannon-ws`;
}

function modeLabel(value: CannonMode): string {
  return value === "duo" ? "2 vs 2 vs 2 vs 2" : "1 vs 1 vs 1 vs 1";
}

function connect(): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      ws = new WebSocket(socketUrl());
    } catch (err) {
      reject(err);
      return;
    }
    const timer = window.setTimeout(() => reject(new Error("timeout")), 2500);
    ws.onopen = () => {
      window.clearTimeout(timer);
      resolve();
    };
    ws.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error("socket"));
    };
    ws.onmessage = (ev) => onServer(JSON.parse(String(ev.data)) as CannonServerMsg);
    ws.onclose = () => {
      if (phase === "play" || phase === "lobby") {
        status = "Disconnected from the gun deck.";
        error = "The match socket closed.";
        renderMenu();
      }
    };
  });
}

function onServer(msg: CannonServerMsg): void {
  if (msg.t === "error") {
    error = msg.message;
    paint();
    return;
  }
  if (msg.t === "welcome") {
    you = msg.slot;
    practice = msg.practice;
    code = msg.code;
    mode = msg.mode;
    error = "";
    seated = true;
    scene?.setYou(you, mode);
    return;
  }
  if (msg.t === "lobby") {
    lobby = msg;
    mode = msg.mode;
    phase = "lobby";
    paint();
    return;
  }
  if (msg.t === "snap") {
    if (!seated) return;
    lastSnap = msg;
    you = msg.you;
    practice = msg.practice;
    code = msg.code;
    mode = msg.mode;
    const mine = msg.guns.find((g) => g.slot === you);
    if (mine && !stickDrag) {
      yaw = mine.yaw;
      pitch = mine.pitch;
      power = mine.power;
    }
    phase = msg.phase === "over" ? "over" : "play";
    scene?.setYou(you, mode);
    if (!document.getElementById("game")) paint();
    else updateHud();
  }
}

function paint(): void {
  if (loading) {
    app.innerHTML = `<div class="screen"><h1 class="hero-title">Cannon Shootout</h1><p class="lede">Hauling powder and pirate timber… ${Math.round(loadFrac * 100)}%</p></div>`;
    return;
  }
  if (phase === "play" || phase === "over") {
    renderGame();
    return;
  }
  if (phase === "lobby" && lobby) {
    renderLobby();
    return;
  }
  renderMenu();
}

function leaveHarbor(): void {
  seated = false;
  send({ t: "leave" });
  local = null;
  lastSnap = null;
  lobby = null;
  status = "Ready when you are.";
  error = "";
  renderMenu();
}

function renderMenu(): void {
  setLandscapePlay(false);
  phase = "menu";
  seated = false;
  lobby = null;
  lastSnap = null;
  local = null;
  app.innerHTML = `
    <div class="screen">
      <h1 class="hero-title">Cannon Shootout</h1>
      <p class="lede">Four sides sit around the water. Aim your cannon, set the powder, and sink the other ships. Last side standing wins. The server decides every hit.</p>
      <div class="card">
        <label>Your name</label>
        <input id="name" maxlength="16" value="${escapeHtml(name)}" />
        <div class="row" style="margin-top:10px">
          <button class="primary" id="practice-solo">Practice 1 vs 1 vs 1 vs 1</button>
          <button class="primary" id="practice-duo">Practice 2 vs 2 vs 2 vs 2</button>
        </div>
        <div class="row" style="margin-top:8px">
          <button id="create-solo">Create 4-player room</button>
          <button id="create-duo">Create 8-player room</button>
        </div>
        <div class="row" style="margin-top:8px">
          <input id="code" maxlength="4" placeholder="Room code" />
          <button id="join">Join room</button>
        </div>
        <p class="error">${escapeHtml(error)}</p>
        <p class="lede">${escapeHtml(status)}</p>
        <div class="row" style="margin-top:8px">
          <button id="all-games" type="button">All games</button>
        </div>
      </div>
      <p class="credit">Ships, cannons, and islands from the Kenney Pirate Kit, CC0. Credit Kenney (kenney.nl). The battle plays in landscape on a phone.</p>
    </div>`;
  const nameEl = document.querySelector<HTMLInputElement>("#name")!;
  nameEl.oninput = () => {
    name = nameEl.value;
  };
  document.querySelector("#practice-solo")!.addEventListener("click", () => startPractice("solo"));
  document.querySelector("#practice-duo")!.addEventListener("click", () => startPractice("duo"));
  document.querySelector("#create-solo")!.addEventListener("click", () => startOnline("create", "solo"));
  document.querySelector("#create-duo")!.addEventListener("click", () => startOnline("create", "duo"));
  document.querySelector("#join")!.addEventListener("click", () => startOnline("join"));
  document.querySelector("#all-games")!.addEventListener("click", () => {
    location.href = "./";
  });
}

function renderLobby(): void {
  if (!lobby) return;
  setLandscapePlay(false);
  const sides = [0, 1, 2, 3]
    .map((side) => {
      const seats = lobby!.slots.filter((s) => s.side === side);
      return `<div class="card"><b style="color:${SIDE_COLORS[side]}">${SIDE_NAMES[side]} side</b>
        <div class="slots" style="margin-top:8px">
          ${seats
            .map(
              (s) =>
                `<button class="slot" data-slot="${s.slot}"><b>${escapeHtml(s.name || "Open berth")}</b><small>${s.you ? "You" : s.bot ? "Computer" : s.ready ? "Ready" : s.name ? "Waiting" : "Tap to sit"}</small></button>`,
            )
            .join("")}
        </div></div>`;
    })
    .join("");
  app.innerHTML = `
    <div class="screen">
      <h1 class="hero-title">Room ${escapeHtml(lobby.code)}</h1>
      <p class="lede">${modeLabel(lobby.mode)}. Share this code. A friend joins a side that still has an open seat. Empty seats fill with computer gunners when the host starts.</p>
      ${sides}
      <div class="row" style="margin-top:12px">
        ${lobby.host ? `<button class="primary" id="start" ${lobby.canStart ? "" : "disabled"}>Start battle</button>` : `<button class="primary" id="ready">Ready</button>`}
        <button id="leave">Leave</button>
      </div>
      <p class="error">${escapeHtml(error)}</p>
    </div>`;
  document.querySelector("#leave")!.addEventListener("click", () => {
    leaveHarbor();
  });
  document.querySelector("#ready")?.addEventListener("click", () => send({ t: "ready", ready: true }));
  document.querySelector("#start")?.addEventListener("click", () => send({ t: "start" }));
  for (const btn of document.querySelectorAll<HTMLButtonElement>("[data-slot]")) {
    btn.addEventListener("click", () => send({ t: "slot", slot: Number(btn.dataset.slot) }));
  }
}

function renderGame(): void {
  setLandscapePlay(true);
  void lockLandscape();
  app.innerHTML = `
    <div id="game">
      <canvas id="view"></canvas>
      <div class="hud-top" id="hud-sides"></div>
      <div class="hint" id="hint">Drag the stick to aim. Raise powder on the gold bar. Tap Fire.</div>
      <div class="stick" id="stick"><i></i></div>
      <div class="power-wrap"><span id="power-label">Powder</span><div class="power" id="power"><i></i></div></div>
      <button class="fire" id="fire">FIRE</button>
      <div class="end" id="end" hidden>
        <div class="card">
          <h2 id="end-title">Battle over</h2>
          <p class="lede" id="end-copy"></p>
          <button class="primary" id="again">Back to harbor</button>
        </div>
      </div>
    </div>`;
  const canvas = document.querySelector<HTMLCanvasElement>("#view")!;
  if (!scene) scene = new CannonScene(canvas);
  else {
    canvas.replaceWith(scene.renderer.domElement);
    scene.renderer.domElement.id = "view";
  }
  scene.setYou(you, mode);
  scene.resize();
  bindControls();
  hudKey = "";
  updateHud();
  document.querySelector("#again")!.addEventListener("click", () => {
    leaveHarbor();
  });
}

function bindControls(): void {
  const stick = document.querySelector<HTMLElement>("#stick")!;
  const knob = stick.querySelector("i")!;
  const powerEl = document.querySelector<HTMLElement>("#power")!;
  const fire = document.querySelector<HTMLButtonElement>("#fire")!;

  const setStick = (clientX: number, clientY: number) => {
    const p = pointerOn(stick, clientX, clientY);
    const cx = stick.clientWidth / 2;
    const cy = stick.clientHeight / 2;
    let dx = p.x - cx;
    let dy = p.y - cy;
    const max = cx - 18;
    const len = Math.hypot(dx, dy) || 1;
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    yaw = clamp((dx / max) * YAW_MAX, YAW_MIN, YAW_MAX);
    pitch = clamp(DEFAULT_AIM.pitch - (dy / max) * 0.32, PITCH_MIN, PITCH_MAX);
    pushAim();
  };

  stick.onpointerdown = (ev) => {
    stick.setPointerCapture(ev.pointerId);
    stickDrag = { id: ev.pointerId };
    setStick(ev.clientX, ev.clientY);
  };
  stick.onpointermove = (ev) => {
    if (stickDrag?.id === ev.pointerId) setStick(ev.clientX, ev.clientY);
  };
  const endStick = (ev: PointerEvent) => {
    if (stickDrag?.id !== ev.pointerId) return;
    stickDrag = null;
    knob.style.transform = "";
  };
  stick.onpointerup = endStick;
  stick.onpointercancel = endStick;

  const setPower = (clientX: number, clientY: number) => {
    const p = pointerOn(powerEl, clientX, clientY);
    const t = 1 - clamp(p.y / Math.max(1, powerEl.clientHeight), 0, 1);
    power = POWER_MIN + t * (POWER_MAX - POWER_MIN);
    pushAim();
    paintPower();
  };
  powerEl.onpointerdown = (ev) => {
    powerEl.setPointerCapture(ev.pointerId);
    powerDrag = { id: ev.pointerId };
    setPower(ev.clientX, ev.clientY);
  };
  powerEl.onpointermove = (ev) => {
    if (powerDrag?.id === ev.pointerId) setPower(ev.clientX, ev.clientY);
  };
  powerEl.onpointerup = () => {
    powerDrag = null;
  };

  fire.onclick = () => fireShot();
  paintPower();
}

function paintPower(): void {
  const powerEl = document.querySelector<HTMLElement>("#power");
  const knob = powerEl?.querySelector("i");
  const label = document.querySelector("#power-label");
  if (!powerEl || !knob) return;
  const t = (power - POWER_MIN) / (POWER_MAX - POWER_MIN);
  knob.style.bottom = `${8 + t * (powerEl.clientHeight - 28)}px`;
  if (label) label.textContent = `Powder ${Math.round(power)}`;
}

function pushAim(): void {
  if (local) local.setAim(you, yaw, pitch, power);
  else send({ t: "aim", yaw, pitch, power });
}

function fireShot(): void {
  pushAim();
  if (local) local.fire(you);
  else send({ t: "fire" });
}

function updateHud(): void {
  const snap = lastSnap;
  if (!snap) return;
  const mine = snap.guns.find((g) => g.slot === you);
  const mySide = sideOf(you, snap.mode);
  const key = `${snap.sides.map((s) => s.hp).join(",")}|${snap.phase}|${mine?.reload.toFixed(1)}`;
  const hud = document.querySelector("#hud-sides");
  if (hud && key !== hudKey) {
    hudKey = key;
    hud.innerHTML =
      snap.sides
        .map((s) => {
          const mineSide = s.side === mySide;
          return `<div class="hp ${mineSide ? "" : "foe"} ${s.alive ? "" : "down"}"><b style="color:${SIDE_COLORS[s.side]}">${s.name}${mineSide ? " · you" : ""} · ${Math.ceil(s.hp)}</b><div class="bar"><i style="width:${(s.hp / s.mhp) * 100}%;background:${SIDE_COLORS[s.side]}"></i></div></div>`;
        })
        .join("") +
      `<div class="room-pill"><b>${practice ? "SOLO" : escapeHtml(code || "ROOM")}</b><div>${practice ? "Practice" : modeLabel(snap.mode)}</div></div>`;
    const fire = document.querySelector<HTMLButtonElement>("#fire");
    if (fire && mine) fire.disabled = snap.phase !== "play" || mine.reload > 0 || !snap.sides[mySide]?.alive;
    const hint = document.querySelector("#hint");
    if (hint && mine) {
      hint.textContent =
        mine.reload > 0.05 ? `Reloading ${mine.reload.toFixed(1)}s` : "Drag the stick to aim. Raise powder. Tap Fire.";
    }
  }
  const end = document.querySelector<HTMLElement>("#end");
  if (end && snap.phase === "over") {
    end.hidden = false;
    const title = document.querySelector("#end-title");
    const copy = document.querySelector("#end-copy");
    const won = snap.winner === mySide;
    const draw = snap.winner === null;
    if (title) title.textContent = draw ? "No side held the water" : won ? "Your side holds the water" : "Your ship went down";
    if (copy) {
      copy.textContent = draw
        ? "Time ran out with more than one hull still afloat."
        : won
          ? "The server scored the last sink. Last side standing."
          : `${SIDE_NAMES[snap.winner ?? 0]} is the last side standing.`;
    }
  }
}

async function startPractice(nextMode: CannonMode): Promise<void> {
  error = "";
  mode = nextMode;
  try {
    if (!ws || ws.readyState !== WebSocket.OPEN) await connect();
    send({ t: "practice", name, mode: nextMode });
    status = "Computer gunners are loading powder.";
  } catch {
    local = new CannonMatch("SOLO", true, nextMode, practiceRoster(nextMode, name));
    you = 0;
    practice = true;
    code = "SOLO";
    seated = true;
    phase = "play";
    lastSnap = local.snapshot(0) as Extract<CannonServerMsg, { t: "snap" }>;
    paint();
  }
}

async function startOnline(kind: "create" | "join", nextMode: CannonMode = "solo"): Promise<void> {
  error = "";
  try {
    if (!ws || ws.readyState !== WebSocket.OPEN) await connect();
    if (kind === "create") send({ t: "create", name, mode: nextMode });
    else {
      const room = document.querySelector<HTMLInputElement>("#code")?.value.trim().toUpperCase() || "";
      send({ t: "join", name, code: room });
    }
  } catch {
    error = "Could not reach the cannon server.";
    paint();
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (local && (phase === "play" || phase === "over")) {
    acc += dt;
    while (acc >= 1 / 30) {
      local.step();
      acc -= 1 / 30;
    }
    lastSnap = local.snapshot(you) as Extract<CannonServerMsg, { t: "snap" }>;
    phase = local.phase === "over" ? "over" : "play";
    if (!document.getElementById("game")) paint();
    else updateHud();
  }
  if (scene && lastSnap && (phase === "play" || phase === "over")) {
    scene.draw(lastSnap.sides, lastSnap.guns, lastSnap.balls, lastSnap.fx, { yaw, pitch, power }, dt);
  }
  requestAnimationFrame(frame);
}

window.addEventListener("resize", () => scene?.resize());
window.addEventListener("keydown", (ev) => {
  if (phase !== "play") return;
  if (ev.key === "ArrowLeft") yaw = clamp(yaw - 0.04, YAW_MIN, YAW_MAX);
  if (ev.key === "ArrowRight") yaw = clamp(yaw + 0.04, YAW_MIN, YAW_MAX);
  if (ev.key === "ArrowUp") pitch = clamp(pitch + 0.03, PITCH_MIN, PITCH_MAX);
  if (ev.key === "ArrowDown") pitch = clamp(pitch - 0.03, PITCH_MIN, PITCH_MAX);
  if (ev.key === "-" || ev.key === "_") power = clamp(power - 1, POWER_MIN, POWER_MAX);
  if (ev.key === "=" || ev.key === "+") power = clamp(power + 1, POWER_MIN, POWER_MAX);
  if (ev.key === " " || ev.key === "Enter") {
    ev.preventDefault();
    fireShot();
  }
  pushAim();
  paintPower();
});

watchOrientation();
paint();
scene = null;
const boot = new CannonScene(document.createElement("canvas"));
boot
  .load((n) => {
    loadFrac = n;
    paint();
  })
  .then(() => {
    scene = boot;
    loading = false;
    paint();
  })
  .catch((err: unknown) => {
    loading = false;
    error = err instanceof Error ? err.message : "Could not load pirate models.";
    paint();
  });
requestAnimationFrame(frame);
