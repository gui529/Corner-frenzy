import { CORNER_NAMES, HEROES, HERO_COST, ITEMS, RACES, TEAM_COLORS, TIER_COST, type HeroId, type ItemId, type RaceId } from "../shared/data";
import { Match } from "../shared/sim";
import type { ClientMsg, ServerMsg, Snapshot } from "../shared/protocol";
import { loadAtlas } from "./assets";
import { lockLandscape, pointerOn, watchOrientation } from "./orient";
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

function renderMenu(): void {
  app.innerHTML = `
    <main class="screen">
      <p class="lede">Four corners. Two captains each.</p>
      <h1 class="hero-title">Corner Frenzy</h1>
      <p class="lede">Barracks spill armies toward the middle. On a phone the match plays in landscape. Hold the left stick to move your hero, the way Wild Rift does. Tap an enemy to attack. Army orders the spawned units.</p>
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
      <canvas id="view"></canvas>
      <div class="topbar">
        <div class="pill"><b id="gold">0</b> gold · <span id="meta">Tier 0</span><div class="teams" id="teams"></div></div>
      </div>
      <div class="banner" id="banner"></div>
      <div class="hint" id="hint">Hold the left stick to move. Tap an enemy to attack.</div>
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
        <button id="rally">Rally</button>
        <button id="tech">Tech</button>
        <button id="shop-toggle">Shop</button>
      </div>
      <div class="skills">
        <div class="abilities" id="abilities"></div>
        <button class="attack" id="attack">Attack</button>
      </div>
      <div class="shop" id="shop" hidden></div>
      <div class="pick" id="pick" hidden></div>
      <div class="end" id="end" hidden></div>
    </div>`;
  const canvas = document.querySelector<HTMLCanvasElement>("#view")!;
  renderer?.resize(canvas);
  canvas.addEventListener("pointerdown", onPointer);
  document.querySelector("#minimap")!.addEventListener("pointerdown", (ev) => onMinimap(ev as PointerEvent));
  bindStick();
  document.querySelector("#attack")!.addEventListener("click", attackNearest);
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
  document.querySelector("#rally")!.addEventListener("click", () => {
    rallyMode = !rallyMode;
    clearArm();
    (document.querySelector("#rally") as HTMLButtonElement).textContent = rallyMode ? "Tap map" : "Rally";
    if (rallyMode) setHint("Rally: tap where new units should attack-move.");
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
  if (rally) rally.textContent = "Rally";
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

function attackNearest(): void {
  if (!snap) return;
  const me = snap.units.find((u) => u.owner === snap!.you && u.kind === "hero");
  if (!me) return;
  const team = Math.floor(snap.you / 2);
  const foe = snap.units
    .filter((u) => u.team !== team)
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
  if (foe) {
    send({ t: "attack", id: foe.id });
    setHint("Attacking the nearest enemy.");
    return;
  }
  const hall = snap.buildings
    .filter((b) => b.kind === "barracks" && b.alive && b.team !== team)
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
  if (hall) {
    send({ t: "attackHall", id: hall.id });
    setHint("Attacking the nearest barracks.");
    return;
  }
  setHint("No enemy in sight.");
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
    const hero = snap.hero ? HEROES[snap.hero] : null;
    if (hero) {
      document.querySelectorAll<HTMLButtonElement>("[data-cast]").forEach((btn, i) => {
        const small = btn.querySelector("small");
        if (small) small.textContent = snap!.cds[i] > 0 ? `${snap!.cds[i].toFixed(0)}s` : "Ready";
      });
    }
    return;
  }
  hudKey = key;
  const hero = snap.hero ? HEROES[snap.hero] : null;
  const abilities = document.querySelector("#abilities")!;
  abilities.innerHTML = hero
    ? hero.abilities.map((name, i) => `<button data-cast="${i}"><span>${name}</span><small>Ready</small></button>`).join("")
    : "";
  abilities.querySelectorAll<HTMLButtonElement>("[data-cast]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const me = snap?.units.find((u) => u.owner === snap!.you && u.kind === "hero");
      const hero = snap?.hero ? HEROES[snap.hero] : null;
      if (!me || !hero) return;
      const slot = Number(btn.dataset.cast) as 0 | 1 | 2;
      if (hero.aim[slot] === "none") {
        send({ t: "cast", slot, x: me.x, y: me.y });
        setHint(hero.tips[slot]);
        return;
      }
      castSlot = slot;
      arm("cast", hero.tips[slot]);
    });
  });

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
    if (btn) btn.textContent = "Rally";
    setHint("New units will attack-move to the rally point.");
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
    .filter((u) => Math.hypot(u.x - x, u.y - 18 - y) < 34)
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

async function boot(): Promise<void> {
  watchOrientation();
  const armLandscape = () => {
    void lockLandscape();
    window.removeEventListener("pointerdown", armLandscape);
  };
  window.addEventListener("pointerdown", armLandscape);
  app.innerHTML = `<main class="screen"><h1 class="hero-title">Corner Frenzy</h1><p class="lede" id="load">Loading sprites…</p></main>`;
  const atlas = await loadAtlas((n) => {
    const el = document.querySelector("#load");
    if (el) el.textContent = `Loading sprites… ${Math.round(n * 100)}%`;
  });
  renderer = new Renderer(atlas);
  await connect();
  renderMenu();
  requestAnimationFrame(frame);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) last = performance.now();
  });
}

boot().catch((err) => {
  app.innerHTML = `<main class="screen"><h1 class="hero-title">Could not load</h1><p class="lede">${String(err)}</p></main>`;
});
