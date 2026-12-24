import { CORNER_NAMES, HEROES, HERO_COST, ITEMS, RACES, SPELL_CD, SPELL_COST, TEAM_COLORS, TIER_COST, spellRange, type HeroId, type ItemId, type RaceId } from "../shared/data";
import { Match } from "../shared/sim";
import type { ClientMsg, ServerMsg, Snapshot } from "../shared/protocol";
import { loadAtlas } from "./assets";
import { loadCharacters } from "./models";
import { lockLandscape, pointerOn, setLandscapePlay, watchOrientation } from "./orient";
import { Renderer } from "./render";

const app = document.querySelector<HTMLDivElement>("#app")!;

let ws: WebSocket | null = null;
let local: Match | null = null;
let localSlot = 0;
let snap: Snapshot | null = null;
let prevSnap: Snapshot | null = null;
let snapAt = 0;
let renderer: Renderer | null = null;
let rallyMode = false;
let armed: "attack" | "move" | "army" | "cast" | null = null;
let castSlot: 0 | 1 | 2 = 0;
let last = performance.now();
let acc = 0;
let status = "Connecting…";
let hudKey = "";
let techOpen = false;
let aiming: {
  kind: "cast" | "attack";
  slot: 0 | 1 | 2;
  pointer: number;
  startX: number;
  startY: number;
  dragged: boolean;
} | null = null;
let aimAt: { clientX: number; clientY: number } | null = null;

const POWER_ICON: Record<string, string> = {
  Cinderbolt: `<svg viewBox="0 0 32 32"><path d="M18 3 8 18h7l-1 11 12-17h-8z"/></svg>`,
  "Fire Nova": `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="5"/><path d="M16 4v5M16 23v5M4 16h5M23 16h5M7 7l3.5 3.5M21.5 21.5 25 25M25 7l-3.5 3.5M7 25l3.5-3.5"/></svg>`,
  "Ash Guard": `<svg viewBox="0 0 32 32"><path d="M16 4 6 8v8c0 7 4.5 11 10 13 5.5-2 10-6 10-13V8z"/></svg>`,
  Lunge: `<svg viewBox="0 0 32 32"><path d="M6 26 22 10M14 8h10v10"/></svg>`,
  Venom: `<svg viewBox="0 0 32 32"><path d="M16 4c6 8 9 12 9 17a9 9 0 1 1-18 0c0-5 3-9 9-17z"/></svg>`,
  Fade: `<svg viewBox="0 0 32 32"><path d="M8 16h16M18 10l6 6-6 6M6 10v12"/></svg>`,
  Mend: `<svg viewBox="0 0 32 32"><path d="M16 6v20M6 16h20"/></svg>`,
  Root: `<svg viewBox="0 0 32 32"><path d="M16 6v12M16 18c-4 2-6 6-6 9M16 18c4 2 6 6 6 9M10 12h12"/></svg>`,
  Bloom: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="3"/><path d="M16 5c3 4 3 7 0 9-3-2-3-5 0-9zM16 27c3-4 3-7 0-9-3 2-3 5 0 9zM5 16c4-3 7-3 9 0-2 3-5 3-9 0zM27 16c-4-3-7-3-9 0 2 3 5 3 9 0z"/></svg>`,
  Quake: `<svg viewBox="0 0 32 32"><path d="M4 20h6l3-8 4 14 3-10h8"/></svg>`,
  Challenge: `<svg viewBox="0 0 32 32"><path d="M8 12h10l6-5v18l-6-5H8z"/></svg>`,
  Fortify: `<svg viewBox="0 0 32 32"><path d="M7 26V12l4-4 5 4 5-4 4 4v14H7z"/></svg>`,
};
const ATTACK_ICON = `<svg viewBox="0 0 32 32"><path d="M7 25 20 8l4 4L11 29H7zM18 6l8 8"/></svg>`;

function send(msg: ClientMsg): void {
  if (local) {
    applyLocal(msg);
    return;
  }
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function applyLocal(msg: ClientMsg): void {
  if (!local) return;
  if (msg.t === "hero" || msg.t === "move" || msg.t === "steer" || msg.t === "attack" || msg.t === "attackHall" || msg.t === "smart" || msg.t === "order" || msg.t === "cast" || msg.t === "rally" || msg.t === "buy" || msg.t === "upgrade") {
    local.command(localSlot, msg);
  }
}

function connect(): Promise<void> {
  return new Promise((resolve) => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${proto}://${location.host}/ws`);
    const timer = window.setTimeout(() => {
      socket.close();
      resolve();
    }, 1800);
    socket.onopen = () => {
      window.clearTimeout(timer);
      ws = socket;
      status = "";
      resolve();
    };
    socket.onerror = () => {
      window.clearTimeout(timer);
      resolve();
    };
    socket.onmessage = (ev) => {
      const msg = JSON.parse(String(ev.data)) as ServerMsg;
      if (msg.t === "error") {
        status = msg.message;
        const err = document.querySelector(".error");
        if (err) err.textContent = status;
        else renderMenu();
      } else if (msg.t === "lobby") {
        renderLobby(msg);
      } else if (msg.t === "snap") {
        prevSnap = snap;
        snap = msg;
        snapAt = performance.now();
        if (!document.querySelector("#game")) renderGameShell();
        syncHud();
      } else if (msg.t === "welcome") {
        status = "";
      }
    };
    socket.onclose = () => {
      if (ws === socket) {
        ws = null;
        if (!local) {
          status = "Connection lost.";
          if (document.querySelector("#game")) showDisconnect();
          else renderMenu();
        }
      }
    };
  });
}

let frenzyReady = false;
let frameStarted = false;

function renderHall(): void {
  setLandscapePlay(false);
  document.title = "Online Games";
  app.innerHTML = `
    <main class="screen">
      <p class="lede">Pick a game. Each one is played online with a room code, or alone in practice.</p>
      <h1 class="hero-title">Online Games</h1>
      <div class="game-grid">
        <button class="game-card footmen" id="footmen" type="button">
          <small>4 corners · up to 8 players</small>
          <strong>Footmen Frenzy</strong>
          <span>Barracks spill armies toward the middle. Hold Attack, drag onto an enemy, then release.</span>
        </button>
        <button class="game-card cannons" id="cannons" type="button">
          <small>Being built · 4 sides</small>
          <strong>Cannon Shootout</strong>
          <span>Play 1 vs 1 vs 1 vs 1, or 2 vs 2 vs 2 vs 2. Aim, set the power, and sink the other sides.</span>
        </button>
      </div>
    </main>`;
  document.querySelector("#footmen")!.addEventListener("click", () => {
    void enterFootmen();
  });
  document.querySelector("#cannons")!.addEventListener("click", () => {
    location.href = "./cannon.html";
  });
}

async function enterFootmen(): Promise<void> {
  setLandscapePlay(true);
  document.title = "Corner Frenzy";
  if (frenzyReady) {
    renderMenu();
    return;
  }
  app.innerHTML = `<main class="screen"><h1 class="hero-title">Footmen Frenzy</h1><p class="lede" id="load">Loading sprites…</p></main>`;
  try {
    const atlas = await loadAtlas((n) => {
      const el = document.querySelector("#load");
      if (el) el.textContent = `Loading sprites… ${Math.round(n * 100)}%`;
    });
    const loadEl = document.querySelector("#load");
    if (loadEl) loadEl.textContent = "Loading models…";
    await loadCharacters((n) => {
      const el = document.querySelector("#load");
      if (el) el.textContent = `Loading models… ${Math.round(n * 100)}%`;
    });
    renderer = new Renderer(atlas);
    await connect();
    frenzyReady = true;
    const armLandscape = () => {
      void lockLandscape();
      window.removeEventListener("pointerdown", armLandscape);
    };
    window.addEventListener("pointerdown", armLandscape);
    if (!frameStarted) {
      frameStarted = true;
      requestAnimationFrame(frame);
    }
    renderMenu();
  } catch (err) {
    app.innerHTML = `<main class="screen"><h1 class="hero-title">Could not load Footmen Frenzy</h1><p class="lede">${String(err)}</p><button id="back-hall">All games</button></main>`;
    document.querySelector("#back-hall")!.addEventListener("click", () => renderHall());
  }
}

function renderMenu(): void {
  document.title = "Corner Frenzy";
  app.innerHTML = `
    <main class="screen menu-screen">
      <div class="menu-copy">
        <div class="menu-head">
          <div>
            <p class="lede">Four corners. Two captains each.</p>
            <h1 class="hero-title">Footmen Frenzy</h1>
          </div>
          <button id="all-games" type="button">All games</button>
        </div>
        <p class="lede">Barracks spawn armies that wait at the base. Call them to you, or send them to a rally point. Hold Attack, drag onto an enemy, then release.</p>
      </div>
      <div class="card">
        <label>Name</label>
        <input id="name" maxlength="16" value="Captain" autocomplete="nickname" />
        <div class="row" style="margin-top:8px">
          <button class="primary" id="practice">Practice vs computers</button>
        </div>
        <div class="row" style="margin-top:8px">
          <button id="create">Create room</button>
        </div>
        <div class="row" style="margin-top:8px">
          <input id="code" maxlength="4" placeholder="Room code" autocapitalize="characters" />
          <button id="join">Join</button>
        </div>
        <p class="error" id="status">${status || (ws ? "Online rooms are ready." : "Online server is offline. Practice still works on this device.")}</p>
      </div>
    </main>`;
  const name = () => (document.querySelector<HTMLInputElement>("#name")?.value || "Captain").trim();
  document.querySelector("#practice")!.addEventListener("click", () => startPractice(name()));
  document.querySelector("#create")!.addEventListener("click", () => {
    if (!ws) {
      status = "Online server is offline.";
      renderMenu();
      return;
    }
    send({ t: "create", name: name() });
  });
  document.querySelector("#join")!.addEventListener("click", () => {
    const code = document.querySelector<HTMLInputElement>("#code")!.value;
    if (!ws) {
      status = "Online server is offline.";
      renderMenu();
      return;
    }
    send({ t: "join", name: name(), code });
  });
  document.querySelector("#all-games")!.addEventListener("click", () => renderHall());
}

function renderLobby(msg: Extract<ServerMsg, { t: "lobby" }>): void {
  const groups = [0, 1, 2, 3]
    .map((team) => {
      const buttons = [0, 1]
        .map((i) => {
          const slot = msg.slots[team * 2 + i];
          const label = slot.name ? `${slot.name}${slot.ready ? " · ready" : ""}` : "Open seat";
          return `<button class="slot" data-slot="${slot.slot}"><small>${CORNER_NAMES[team]}</small>${label}</button>`;
        })
        .join("");
      return buttons;
    })
    .join("");
  app.innerHTML = `
    <main class="screen">
      <h1 class="hero-title">Room ${msg.code}</h1>
      <p class="lede">Share this code. Two seats share a corner and fight as one team. Empty corners are filled by computers when the host starts.</p>
      <div class="slots">${groups}</div>
      <div class="row" style="margin-top:12px">
        <button id="ready">Ready</button>
        <button class="primary" id="start" ${msg.host && msg.canStart ? "" : "disabled"}>Start match</button>
      </div>
      <button id="leave" style="margin-top:8px;width:100%">Leave</button>
      <p class="error">${status}</p>
    </main>`;
  app.querySelectorAll<HTMLButtonElement>("[data-slot]").forEach((btn) => {
    btn.addEventListener("click", () => send({ t: "slot", slot: Number(btn.dataset.slot) }));
  });
  document.querySelector("#ready")!.addEventListener("click", () => send({ t: "ready", ready: true }));
  document.querySelector("#start")!.addEventListener("click", () => send({ t: "start" }));
  document.querySelector("#leave")!.addEventListener("click", () => {
    send({ t: "leave" });
    renderMenu();
  });
}

function startPractice(name: string): void {
  local = new Match([
    { slot: 0, name, bot: false },
    { slot: 2, name: "Computer 2", bot: true },
    { slot: 4, name: "Computer 3", bot: true },
    { slot: 6, name: "Computer 4", bot: true },
  ]);
  localSlot = 0;
  renderGameShell();
}

function renderGameShell(): void {
  hudKey = "";
  app.innerHTML = `
    <div id="game">
      <canvas id="world"></canvas>
      <canvas id="view"></canvas>
      <div class="topbar">
        <div class="pill"><b id="gold">0</b> gold · <span id="meta">Tier 0</span><div class="teams" id="teams"></div></div>
      </div>
      <div class="banner" id="banner"></div>
      <div class="hint" id="hint">Hold the stick to move. Hold Attack, drag onto an enemy, then release.</div>
      <canvas class="minimap" id="minimap" width="108" height="108"></canvas>
      <div class="stick" id="stick"><i id="knob"></i></div>
      <div class="hero-panel">
        <img id="portrait" alt="" />
        <div>
          <b id="hero-name">Hero</b>
          <div class="vitals" id="vitals">Choose a hero</div>
        </div>
      </div>
      <div class="orders">
        <button id="stop">Stop</button>
        <button id="hold">Hold</button>
        <button id="army">Army</button>
        <button id="call">Call</button>
        <button id="rally">Rally</button>
        <button id="tech">Tech</button>
        <button id="shop-toggle">Shop</button>
      </div>
      <div class="skills">
        <div class="abilities" id="abilities"></div>
        <button class="attack" id="attack" aria-label="Attack">${ATTACK_ICON}</button>
      </div>
      <button class="cancel" id="cancel" hidden aria-label="Cancel">✕</button>
      <div class="shop" id="shop" hidden></div>
      <div class="pick" id="pick" hidden></div>
      <div class="end" id="end" hidden></div>
    </div>`;
  const canvas = document.querySelector<HTMLCanvasElement>("#view")!;
  renderer?.resize(canvas);
  canvas.addEventListener("pointerdown", onPointer);
  document.querySelector("#minimap")!.addEventListener("pointerdown", (ev) => onMinimap(ev as PointerEvent));
  bindStick();
  bindAttack();
  document.querySelector("#cancel")!.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    endAim(true);
  });
  document.querySelector("#shop-toggle")!.addEventListener("click", () => {
    const shop = document.querySelector<HTMLDivElement>("#shop");
    if (!shop) return;
    shop.hidden = !shop.hidden;
  });
  document.querySelector("#stop")!.addEventListener("click", () => {
    send({ t: "steer", x: 0, y: 0 });
    send({ t: "order", who: armed === "army" ? "army" : "hero", kind: "stop" });
    clearArm();
    setHint("Stopped. Idle units attack enemies that come near.");
  });
  document.querySelector("#hold")!.addEventListener("click", () => {
    send({ t: "order", who: armed === "army" ? "army" : "hero", kind: "hold" });
    clearArm();
    setHint("Holding. Units attack in range and do not chase.");
  });
  document.querySelector("#army")!.addEventListener("click", () => arm("army", "Army: tap an enemy, an ally, or the ground."));
  document.querySelector("#call")!.addEventListener("click", () => {
    const hero = snap?.units.find((u) => u.owner === snap!.you && u.kind === "hero");
    if (!hero) {
      setHint("Your hero is down. The army stays at the base.");
      return;
    }
    send({ t: "smart", who: "army", x: hero.x, y: hero.y, id: hero.id });
    clearArm();
    setHint("Army coming to you. They attack enemies on the way.");
  });
  document.querySelector("#rally")!.addEventListener("click", () => {
    rallyMode = !rallyMode;
    clearArm();
    document.querySelector("#rally")?.classList.toggle("armed", rallyMode);
    if (rallyMode) setHint("Rally: tap a point. The army walks there and attacks enemies on the way.");
  });
  document.querySelector("#tech")!.addEventListener("click", openTech);
  window.addEventListener("resize", () => renderer?.resize(canvas));
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);
}

function arm(mode: "attack" | "move" | "army" | "cast", hint: string): void {
  armed = mode;
  rallyMode = false;
  const rally = document.querySelector("#rally");
  rally?.classList.remove("armed");
  document.querySelectorAll(".orders button, .abilities button, .attack").forEach((btn) => btn.classList.remove("armed"));
  const id = mode === "cast" ? `[data-cast="${castSlot}"]` : `#${mode}`;
  document.querySelector(id)?.classList.add("armed");
  setHint(hint);
}

function clearArm(): void {
  armed = null;
  document.querySelectorAll(".orders button, .abilities button, .attack").forEach((btn) => btn.classList.remove("armed"));
}

const keys = new Set<string>();
let stickX = 0;
let stickY = 0;
let lastSteer = "";

function pushSteer(x: number, y: number): void {
  const mag = Math.hypot(x, y);
  const nx = mag < 0.18 ? 0 : x / Math.max(1, mag);
  const ny = mag < 0.18 ? 0 : y / Math.max(1, mag);
  const key = `${nx.toFixed(2)},${ny.toFixed(2)}`;
  if (key === lastSteer) return;
  lastSteer = key;
  send({ t: "steer", x: nx, y: ny });
}

function keySteer(): void {
  let x = stickX;
  let y = stickY;
  if (keys.has("a") || keys.has("arrowleft")) x -= 1;
  if (keys.has("d") || keys.has("arrowright")) x += 1;
  if (keys.has("w") || keys.has("arrowup")) y -= 1;
  if (keys.has("s") || keys.has("arrowdown")) y += 1;
  pushSteer(x, y);
}

function bindStick(): void {
  const stick = document.querySelector<HTMLDivElement>("#stick");
  const knob = document.querySelector<HTMLElement>("#knob");
  if (!stick || !knob) return;
  let pointer = -1;
  const setKnob = (x: number, y: number) => {
    knob.style.transform = `translate(${x}px, ${y}px)`;
  };
  const aim = (ev: PointerEvent) => {
    const local = pointerOn(stick, ev.clientX, ev.clientY);
    const cx = stick.clientWidth / 2;
    const cy = stick.clientHeight / 2;
    let dx = local.x - cx;
    let dy = local.y - cy;
    const max = stick.clientWidth * 0.32;
    const mag = Math.hypot(dx, dy) || 1;
    if (mag > max) {
      dx = (dx / mag) * max;
      dy = (dy / mag) * max;
    }
    stickX = dx / max;
    stickY = dy / max;
    setKnob(dx, dy);
    keySteer();
  };
  stick.addEventListener("pointerdown", (ev) => {
    pointer = ev.pointerId;
    stick.setPointerCapture(ev.pointerId);
    aim(ev);
    ev.preventDefault();
  });
  stick.addEventListener("pointermove", (ev) => {
    if (ev.pointerId !== pointer) return;
    aim(ev);
  });
  const end = (ev: PointerEvent) => {
    if (ev.pointerId !== pointer) return;
    pointer = -1;
    stickX = 0;
    stickY = 0;
    setKnob(0, 0);
    keySteer();
  };
  stick.addEventListener("pointerup", end);
  stick.addEventListener("pointercancel", end);
}

function heroUnit(): Snapshot["units"][number] | undefined {
  return snap?.units.find((u) => u.owner === snap!.you && u.kind === "hero");
}

function overEl(el: HTMLElement, ev: PointerEvent): boolean {
  const p = pointerOn(el, ev.clientX, ev.clientY);
  return p.x >= 0 && p.y >= 0 && p.x <= el.clientWidth && p.y <= el.clientHeight;
}

function worldFromEvent(ev: PointerEvent): { x: number; y: number } | null {
  const canvas = document.querySelector<HTMLCanvasElement>("#view");
  if (!canvas || !renderer) return null;
  const local = pointerOn(canvas, ev.clientX, ev.clientY);
  return renderer.screenToWorld(canvas, local.x, local.y);
}

function paintPowers(): void {
  if (!snap?.hero) return;
  const me = heroUnit();
  document.querySelectorAll<HTMLButtonElement>("[data-cast]").forEach((btn, i) => {
    const slot = i as 0 | 1 | 2;
    const left = snap!.cds[slot] ?? 0;
    const cd = btn.querySelector<HTMLElement>(".cd");
    btn.style.setProperty("--cd", String(left > 0 ? left / SPELL_CD[slot] : 0));
    btn.classList.toggle("cooling", left > 0);
    btn.classList.toggle("dry", !!me && me.mana < SPELL_COST[slot]);
    if (cd) cd.textContent = left > 0 ? String(Math.ceil(left)) : "";
  });
}

function showCancel(on: boolean): void {
  const cancel = document.querySelector<HTMLButtonElement>("#cancel");
  if (cancel) cancel.hidden = !on;
}

function clearAimDraw(): void {
  if (renderer) renderer.aim = null;
  showCancel(false);
  document.querySelectorAll(".abilities button, .attack").forEach((btn) => btn.classList.remove("armed"));
}

function endAim(cancel: boolean): void {
  aiming = null;
  aimAt = null;
  clearAimDraw();
  if (cancel) setHint("Cancelled.");
}

function updateAim(ev: { clientX: number; clientY: number }): void {
  if (!aiming || !snap?.hero || !renderer) return;
  aimAt = { clientX: ev.clientX, clientY: ev.clientY };
  const me = heroUnit();
  if (!me) return;
  const moved = Math.hypot(ev.clientX - aiming.startX, ev.clientY - aiming.startY);
  if (moved > 14) aiming.dragged = true;
  const canvas = document.querySelector<HTMLCanvasElement>("#view");
  if (!canvas) return;
  const local = pointerOn(canvas, ev.clientX, ev.clientY);
  const world = renderer.screenToWorld(canvas, local.x, local.y);
  const hero = HEROES[snap.hero];
  if (aiming.kind === "attack") {
    const range = Math.max(hero.acquire, hero.range + 40);
    if (!aiming.dragged) {
      renderer.aim = { x: me.x, y: me.y, range, tone: "attack", line: false };
      return;
    }
    const hit = pickUnit(world.x, world.y);
    const team = Math.floor(snap.you / 2);
    const foe = hit && hit.team !== team ? hit : undefined;
    renderer.aim = { x: foe?.x ?? world.x, y: foe?.y ?? world.y, range, tone: "attack", line: true };
    return;
  }
  const aim = hero.aim[aiming.slot];
  const range = spellRange(snap.hero, aiming.slot);
  if (aim === "none") {
    renderer.aim = { x: me.x, y: me.y, range, tone: "self" };
    return;
  }
  const hit = pickUnit(world.x, world.y);
  const team = Math.floor(snap.you / 2);
  const valid = hit && (aim === "enemy" ? hit.team !== team : hit.team === team) ? hit : undefined;
  renderer.aim = { x: valid?.x ?? world.x, y: valid?.y ?? world.y, range, tone: aim };
}

function nearestValid(aim: "enemy" | "ally", fromX: number, fromY: number, maxDist: number): Snapshot["units"][number] | undefined {
  if (!snap) return undefined;
  const team = Math.floor(snap.you / 2);
  return snap.units
    .filter((u) => (aim === "enemy" ? u.team !== team : u.team === team))
    .sort((a, b) => Math.hypot(a.x - fromX, a.y - fromY) - Math.hypot(b.x - fromX, b.y - fromY))
    .find((u) => Math.hypot(u.x - fromX, u.y - fromY) <= maxDist);
}

function releaseAim(ev: PointerEvent): void {
  if (!aiming || !snap?.hero) {
    endAim(false);
    return;
  }
  const me = heroUnit();
  const hero = HEROES[snap.hero];
  const button = aiming.kind === "attack"
    ? document.querySelector<HTMLElement>("#attack")
    : document.querySelector<HTMLElement>(`[data-cast="${aiming.slot}"]`);
  const cancel = document.querySelector<HTMLElement>("#cancel");
  const dragged = aiming.dragged;
  const kind = aiming.kind;
  const slot = aiming.slot;
  const backOnButton = !!button && overEl(button, ev);
  const onCancel = !!cancel && !cancel.hidden && overEl(cancel, ev);
  aiming = null;
  aimAt = null;
  clearAimDraw();
  if (!me || onCancel || (dragged && backOnButton)) {
    setHint("Cancelled.");
    return;
  }
  if (kind === "attack") {
    if (!dragged) {
      setHint("Hold Attack, drag onto the enemy you want, then release.");
      return;
    }
    const world = worldFromEvent(ev);
    if (!world) return;
    const hit = pickUnit(world.x, world.y);
    const team = Math.floor(snap.you / 2);
    const hall = snap.buildings.find((b) => b.kind === "barracks" && b.alive && Math.hypot(b.x - world.x, b.y - world.y) < 58);
    if (hit && hit.team !== team) {
      send({ t: "attack", id: hit.id });
      setHint("Attacking that enemy.");
    } else if (hall && hall.team !== team) {
      send({ t: "attackHall", id: hall.id });
      setHint("Attacking that barracks.");
    } else {
      setHint("Drag onto the enemy you want.");
    }
    return;
  }
  if (hero.aim[slot] === "none") {
    send({ t: "cast", slot, x: me.x, y: me.y });
    setHint(hero.tips[slot]);
    return;
  }
  const world = worldFromEvent(ev) ?? { x: me.x, y: me.y };
  const aim = hero.aim[slot];
  const tapped = !dragged || (!!button && overEl(button, ev));
  let target = tapped ? nearestValid(aim, me.x, me.y, 4000) : nearestValid(aim, world.x, world.y, 78);
  if (!target) {
    setHint(aim === "ally" ? "No ally to cast on." : "No enemy to cast on.");
    return;
  }
  send({ t: "cast", slot, x: target.x, y: target.y, id: target.id });
  setHint(hero.tips[slot]);
}

function bindPower(btn: HTMLButtonElement): void {
  btn.addEventListener("pointerdown", (ev) => {
    if (!snap?.hero) return;
    const me = heroUnit();
    const slot = Number(btn.dataset.cast) as 0 | 1 | 2;
    if (!me) {
      setHint("Your hero is down.");
      return;
    }
    if ((snap.cds[slot] ?? 0) > 0) {
      setHint("That power is still cooling down.");
      return;
    }
    if (me.mana < SPELL_COST[slot]) {
      setHint("Not enough mana.");
      return;
    }
    aiming = { kind: "cast", slot, pointer: ev.pointerId, startX: ev.clientX, startY: ev.clientY, dragged: false };
    btn.classList.add("armed");
    btn.setPointerCapture(ev.pointerId);
    showCancel(true);
    updateAim(ev);
    setHint("Release to cast. Drag to aim, or drop on the X to cancel.");
    ev.preventDefault();
    ev.stopPropagation();
  });
  btn.addEventListener("pointermove", (ev) => {
    if (!aiming || aiming.pointer !== ev.pointerId || aiming.kind !== "cast") return;
    updateAim(ev);
  });
  const finish = (ev: PointerEvent) => {
    if (!aiming || aiming.pointer !== ev.pointerId || aiming.kind !== "cast") return;
    releaseAim(ev);
  };
  btn.addEventListener("pointerup", finish);
  btn.addEventListener("pointercancel", () => endAim(true));
}

function bindAttack(): void {
  const btn = document.querySelector<HTMLButtonElement>("#attack");
  if (!btn) return;
  btn.addEventListener("pointerdown", (ev) => {
    if (!heroUnit()) {
      setHint("Your hero is down.");
      return;
    }
    aiming = { kind: "attack", slot: 0, pointer: ev.pointerId, startX: ev.clientX, startY: ev.clientY, dragged: false };
    btn.classList.add("armed");
    btn.setPointerCapture(ev.pointerId);
    showCancel(true);
    updateAim(ev);
    setHint("Hold to see the circle. Drag onto an enemy, then release.");
    ev.preventDefault();
  });
  btn.addEventListener("pointermove", (ev) => {
    if (!aiming || aiming.pointer !== ev.pointerId || aiming.kind !== "attack") return;
    updateAim(ev);
  });
  btn.addEventListener("pointerup", (ev) => {
    if (!aiming || aiming.pointer !== ev.pointerId || aiming.kind !== "attack") return;
    releaseAim(ev);
  });
  btn.addEventListener("pointercancel", () => endAim(true));
}

function onKey(ev: KeyboardEvent): void {
  if (!document.querySelector("#game")) return;
  const key = ev.key.toLowerCase();
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
    if (ev.type === "keydown") keys.add(key);
    else keys.delete(key);
    keySteer();
    ev.preventDefault();
    return;
  }
  if (ev.type !== "keydown" || ev.repeat) return;
  if (key === "q") arm("attack", "Attack: tap an enemy, a barracks, or the ground to attack-move.");
  else if (key === " ") document.querySelector<HTMLButtonElement>("#stop")?.click();
  else if (key === "h") document.querySelector<HTMLButtonElement>("#hold")?.click();
}

function syncHud(): void {
  if (!snap) return;
  const gold = document.querySelector("#gold");
  if (!gold) return;
  gold.textContent = String(Math.floor(snap.gold));
  document.querySelector("#meta")!.textContent = `Tier ${snap.tier}${snap.race ? " · " + snap.race : ""} · Lv ${snap.level}${snap.respawn > 0 ? ` · revive ${Math.ceil(snap.respawn)}s` : ""}`;
  const heroUnit = snap.units.find((u) => u.owner === snap!.you && u.kind === "hero");
  const heroDef = snap.hero ? HEROES[snap.hero] : null;
  const portrait = document.querySelector<HTMLImageElement>("#portrait");
  if (portrait && heroDef) portrait.src = `./sprites/${heroDef.sprite}.png`;
  const heroName = document.querySelector("#hero-name");
  if (heroName) heroName.textContent = heroDef ? `${heroDef.name} · Lv ${snap.level}` : "Hero";
  document.querySelector("#vitals")!.textContent = heroUnit
    ? `HP ${Math.ceil(heroUnit.hp)}/${heroUnit.mhp} · Mana ${Math.ceil(heroUnit.mana)}/${heroUnit.mmana}`
    : snap.respawn > 0
      ? `Reviving in ${Math.ceil(snap.respawn)}s`
      : "Hero down";
  document.querySelector("#teams")!.innerHTML = snap.buildings
    .filter((b) => b.kind === "barracks")
    .map((b) => `<i class="${b.alive ? "up" : ""}" style="background:${TEAM_COLORS[b.slot]}" title="Barracks"></i>`)
    .join("");
  document.querySelector("#banner")!.textContent = snap.phase === "play" ? snap.message : "";
  const end = document.querySelector<HTMLDivElement>("#end")!;
  if (snap.phase === "over") {
    const team = snap.winner;
    if (!end.hidden && end.dataset.shown === "1") return;
    end.dataset.shown = "1";
    end.hidden = false;
    end.innerHTML = `<div class="card"><h2>${team === null ? "No team remains" : `${CORNER_NAMES[team]} wins`}</h2><p class="lede">${snap.message}</p><button class="primary" id="again">Back to menu</button></div>`;
    document.querySelector("#again")!.addEventListener("click", () => {
      local = null;
      snap = null;
      renderMenu();
    });
  } else {
    end.hidden = true;
    delete end.dataset.shown;
  }
  const pick = document.querySelector<HTMLDivElement>("#pick")!;
  if (snap.phase === "pick" && !snap.hero) {
    pick.hidden = false;
    if (!pick.dataset.mode) {
      pick.dataset.mode = "hero";
      pick.innerHTML = `<div class="card"><h2>Choose a hero · ${HERO_COST} gold</h2><div class="heroes">${(Object.keys(HEROES) as HeroId[])
        .map((id) => `<button data-hero="${id}"><b>${HEROES[id].name}</b><br /><small>${HEROES[id].role}</small></button>`)
        .join("")}</div></div>`;
      pick.querySelectorAll<HTMLButtonElement>("[data-hero]").forEach((btn) => {
        btn.addEventListener("click", () => send({ t: "hero", hero: btn.dataset.hero as HeroId }));
      });
    }
  } else if (!techOpen) {
    pick.hidden = true;
    delete pick.dataset.mode;
  }

  const key = `${snap.hero ?? ""}|${snap.phase}`;
  if (key === hudKey) {
    paintPowers();
    return;
  }
  hudKey = key;
  const hero = snap.hero ? HEROES[snap.hero] : null;
  const abilities = document.querySelector("#abilities")!;
  abilities.innerHTML = hero
    ? hero.abilities.map((name, i) => `<button data-cast="${i}" aria-label="${name}">${POWER_ICON[name] ?? ""}<i class="sweep"></i><b class="cd"></b></button>`).join("")
    : "";
  abilities.querySelectorAll<HTMLButtonElement>("[data-cast]").forEach((btn) => bindPower(btn));
  paintPowers();

  const shop = document.querySelector("#shop")!;
  shop.innerHTML = (Object.keys(ITEMS) as ItemId[])
    .map((id) => `<button data-item="${id}">${ITEMS[id].name}<br /><small>${ITEMS[id].cost}g</small></button>`)
    .join("");
  shop.querySelectorAll<HTMLButtonElement>("[data-item]").forEach((btn) => {
    btn.addEventListener("click", () => send({ t: "buy", item: btn.dataset.item as ItemId }));
  });
}

function openTech(): void {
  if (!snap) return;
  techOpen = true;
  const pick = document.querySelector<HTMLDivElement>("#pick")!;
  pick.hidden = false;
  const next = Math.min(3, snap.tier + 1);
  pick.innerHTML = `<div class="card">
    <h2>Barracks</h2>
    <p class="lede">Current race: ${snap.race ?? "not chosen"}. Upgrades apply to the next units that spawn.</p>
    <div class="heroes">${(Object.keys(RACES) as RaceId[])
      .map((id) => `<button data-race="${id}"><b>${RACES[id].name}</b><br /><small>${RACES[id].blurb}</small></button>`)
      .join("")}</div>
    <div class="row" style="margin-top:8px">
      <button id="up-tier">Tier ${next} · ${TIER_COST[next]}g</button>
      <button id="up-atk">Attack ${snap.attack}/3</button>
      <button id="up-arm">Armor ${snap.armor}/3</button>
    </div>
    <button id="close-tech" style="width:100%;margin-top:8px">Close</button>
  </div>`;
  pick.querySelectorAll<HTMLButtonElement>("[data-race]").forEach((btn) => {
    btn.addEventListener("click", () => send({ t: "upgrade", what: "race", race: btn.dataset.race as RaceId }));
  });
  document.querySelector("#up-tier")!.addEventListener("click", () => send({ t: "upgrade", what: "tier" }));
  document.querySelector("#up-atk")!.addEventListener("click", () => send({ t: "upgrade", what: "attack" }));
  document.querySelector("#up-arm")!.addEventListener("click", () => send({ t: "upgrade", what: "armor" }));
  document.querySelector("#close-tech")!.addEventListener("click", () => {
    techOpen = false;
    pick.hidden = true;
  });
}

function onMinimap(ev: PointerEvent): void {
  if (!snap) return;
  const mini = ev.currentTarget as HTMLCanvasElement;
  const local = pointerOn(mini, ev.clientX, ev.clientY);
  const x = (local.x / mini.clientWidth) * 72 * 32;
  const y = (local.y / mini.clientHeight) * 72 * 32;
  issueAt(x, y);
  ev.stopPropagation();
}

function onPointer(ev: PointerEvent): void {
  if (!snap || !renderer) return;
  const canvas = ev.currentTarget as HTMLCanvasElement;
  const local = pointerOn(canvas, ev.clientX, ev.clientY);
  const world = renderer.screenToWorld(canvas, local.x, local.y);
  issueAt(world.x, world.y);
}

function issueAt(x: number, y: number): void {
  if (!snap) return;
  if (rallyMode) {
    send({ t: "rally", x, y });
    rallyMode = false;
    const btn = document.querySelector("#rally");
    btn?.classList.remove("armed");
    setHint("Army walking to the rally point. They attack enemies on the way.");
    return;
  }
  const hit = pickUnit(x, y);
  const hall = snap.buildings.find((b) => b.kind === "barracks" && b.alive && Math.hypot(b.x - x, b.y - y) < 58);
  if (armed === "cast") {
    send({ t: "cast", slot: castSlot, x, y, id: hit?.id });
    clearArm();
    setHint("Spell ordered.");
    return;
  }
  const who = armed === "army" ? "army" : "hero";
  if (armed === "attack") {
    if (hit && hit.team !== Math.floor(snap.you / 2)) send({ t: "smart", who: "hero", x, y, id: hit.id });
    else if (hall && hall.team !== Math.floor(snap.you / 2)) send({ t: "order", who: "hero", kind: "attackMove", x, y, hall: hall.id });
    else send({ t: "order", who: "hero", kind: "attackMove", x, y });
    clearArm();
    setHint(hit || hall ? "Attacking that target." : "Attack-moving. The hero will fight enemies on the way.");
    return;
  }
  if (who === "hero" && !hit && !(hall && hall.team !== Math.floor(snap.you / 2))) {
    setHint("Hold the left stick to move.");
    return;
  }
  send({
    t: "smart",
    who,
    x,
    y,
    id: hit?.id,
    hall: !hit && hall && hall.team !== Math.floor(snap.you / 2) ? hall.id : undefined,
  });
  clearArm();
  if (hit && hit.team !== Math.floor(snap.you / 2)) setHint(who === "army" ? "Army attacking." : "Attacking.");
  else if (hit) setHint(who === "army" ? "Army following." : "Following.");
  else if (hall && hall.team !== Math.floor(snap.you / 2)) setHint("Attacking the barracks.");
  else setHint("Army moving.");
}

function pickUnit(x: number, y: number): Snapshot["units"][number] | undefined {
  if (!snap) return undefined;
  const direct = snap.units
    .filter((u) => hitsUnit(u, x, y))
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
  if (direct) return direct;
  return snap.units
    .filter((u) => Math.hypot(u.x - x, u.y - 18 - y) < 48)
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
}

function hitsUnit(u: Snapshot["units"][number], x: number, y: number): boolean {
  const h = u.kind === "hero" ? 78 : 60;
  const w = u.kind === "hero" ? 58 : 48;
  return x >= u.x - w / 2 && x <= u.x + w / 2 && y >= u.y - h && y <= u.y + 18;
}

function setHint(text: string): void {
  const hint = document.querySelector("#hint");
  if (hint) hint.textContent = text;
}

function frame(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (local) {
    acc += dt;
    let steps = 0;
    while (acc >= 1 / 20 && steps < 4) {
      local.step();
      acc -= 1 / 20;
      steps += 1;
    }
    prevSnap = snap;
    snap = local.snapshot(localSlot);
    snapAt = now;
    syncHud();
  }
  const canvas = document.querySelector<HTMLCanvasElement>("#view");
  if (canvas && renderer && snap) {
    const alpha = local ? 1 : Math.min(1, (now - snapAt) / 125);
    const drawn = renderer.interpolate(prevSnap, snap, alpha);
    renderer.follow(drawn, dt);
    if (aiming && aimAt) updateAim(aimAt);
    renderer.draw(canvas, drawn);
    const mini = document.querySelector<HTMLCanvasElement>("#minimap");
    if (mini) renderer.drawMinimap(mini, snap);
  }
  requestAnimationFrame(frame);
}

function showDisconnect(): void {
  const end = document.querySelector<HTMLDivElement>("#end");
  if (!end) {
    renderMenu();
    return;
  }
  end.hidden = false;
  end.innerHTML = `<div class="card"><h2>Disconnected</h2><p class="lede">The match connection closed.</p><button class="primary" id="again">Back to menu</button></div>`;
  document.querySelector("#again")!.addEventListener("click", () => renderMenu());
}

function boot(): void {
  watchOrientation();
  renderHall();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) last = performance.now();
  });
}

boot();
