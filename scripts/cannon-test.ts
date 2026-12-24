import { WebSocket } from "ws";
import { HIT_DAMAGE, SHIP_HP, aimToward, seatCount, sideAnchor, sideOf } from "../shared/cannon/data";
import { CannonMatch, practiceRoster } from "../shared/cannon/sim";
import type { CannonServerMsg } from "../shared/cannon/protocol";

function assert(cond: unknown, message: string): void {
  if (!cond) throw new Error(message);
}

function sinkSide(match: CannonMatch, shooter: number, targetSide: number): void {
  const target = sideAnchor(targetSide);
  const aim = aimToward(shooter, match.mode, target.x, target.z);
  const pitch = 0.5;
  const power = Math.min(36, Math.max(16, Math.sqrt((aim.dist * 14) / Math.sin(2 * pitch))));
  match.setAim(shooter, aim.yaw, pitch, power);
  match.guns[shooter].reload = 0;
  let guard = 0;
  while (match.sides[targetSide].hp > 0 && match.phase === "play" && guard < 30 * 40) {
    match.fire(shooter);
    for (let i = 0; i < 70; i++) match.step();
    guard += 70;
  }
}

function testPracticeFill(): void {
  for (const mode of ["solo", "duo"] as const) {
    const roster = practiceRoster(mode, "Ada");
    assert(roster.length === seatCount(mode), `${mode} practice fills every seat`);
    assert(roster[0].bot === false, "practice keeps the human on seat 0");
    assert(roster.slice(1).every((r) => r.bot), "practice fills empty seats with computers");
    const match = new CannonMatch("PRAC", true, mode, roster);
    assert(match.sides.length === 4, "four sides sit around the water");
    assert(match.guns.length === seatCount(mode), "every seat has a gunner");
  }
}

function testFriendlyFireAndLastSide(): void {
  const match = new CannonMatch("AUTH", false, "duo", [
    { slot: 0, name: "Ada", bot: false },
    { slot: 1, name: "Bea", bot: false },
    { slot: 2, name: "Cyd", bot: false },
    { slot: 3, name: "Dot", bot: false },
    { slot: 4, name: "Eve", bot: false },
    { slot: 5, name: "Fay", bot: false },
    { slot: 6, name: "Gus", bot: false },
    { slot: 7, name: "Hal", bot: false },
  ]);
  match.dropBall(0, 0, 2.2, -22);
  match.step();
  assert(match.sides[0].hp === SHIP_HP, "teammates cannot damage their own ship");

  sinkSide(match, 0, 2);
  assert(match.sides[2].hp === 0, "server sinks the targeted side");
  assert(match.phase === "play", "one sunk side does not end a four-side battle");
  sinkSide(match, 0, 1);
  sinkSide(match, 1, 3);
  assert(match.sides.filter((s) => s.hp > 0).length === 1, "last side standing remains");
  assert(match.winner === 0, "server names the winning side");
}

function testDuoSharedHull(): void {
  const match = new CannonMatch("DUO", false, "duo", practiceRoster("duo", "Ada").map((r, slot) => ({
    ...r,
    bot: false,
    name: `P${slot}`,
  })));
  const before = match.sides[2].hp;
  const target = sideAnchor(2);
  const aim0 = aimToward(0, "duo", target.x, target.z);
  const power0 = Math.min(36, Math.max(16, Math.sqrt((aim0.dist * 14) / Math.sin(1))));
  match.guns[0].reload = 0;
  match.setAim(0, aim0.yaw, 0.5, power0);
  match.fire(0);
  for (let i = 0; i < 80; i++) match.step();
  const afterFirst = match.sides[2].hp;
  assert(afterFirst < before, "first gunner on a side can damage an enemy");
  const aim1 = aimToward(1, "duo", target.x, target.z);
  const power1 = Math.min(36, Math.max(16, Math.sqrt((aim1.dist * 14) / Math.sin(1))));
  match.setAim(1, aim1.yaw, 0.5, power1);
  match.guns[1].reload = 0;
  match.fire(1);
  for (let i = 0; i < 80; i++) match.step();
  assert(match.sides[2].hp < afterFirst, "second gunner on the same side can also fire");
  assert(HIT_DAMAGE > 0, "damage is applied by the server sim");
}

function testLocalPractice(): void {
  const match = new CannonMatch("TEST", true, "solo", practiceRoster("solo", "Ada"));
  match.setAim(0, 0, 0.5, 27);
  let guard = 0;
  while (match.phase === "play" && guard < 30 * 120) {
    if (guard % 70 === 0) match.fire(0);
    match.step();
    guard += 1;
  }
  assert(match.phase === "over", "practice match should finish");
  assert(match.sides.some((s) => s.hp < SHIP_HP), "someone should take damage");
}

function waitMsg(ws: WebSocket, pred: (msg: CannonServerMsg) => boolean, ms = 4000): Promise<CannonServerMsg> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for cannon message")), ms);
    const onMsg = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(String(raw)) as CannonServerMsg;
      if (!pred(msg)) return;
      clearTimeout(timer);
      ws.off("message", onMsg);
      resolve(msg);
    };
    ws.on("message", onMsg);
  });
}

async function open(port: string): Promise<WebSocket> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/cannon-ws`);
  await new Promise<void>((resolve, reject) => {
    ws.on("open", () => resolve());
    ws.on("error", reject);
  });
  return ws;
}

async function testOnlineIfUp(): Promise<void> {
  const port = process.env.CANNON_TEST_PORT;
  if (!port) return;
  const a = await open(port);
  const b = await open(port);
  a.send(JSON.stringify({ t: "create", name: "Ada", mode: "duo" }));
  const welcome = (await waitMsg(a, (m) => m.t === "welcome")) as Extract<CannonServerMsg, { t: "welcome" }>;
  assert(welcome.mode === "duo", "host chooses the 8-player mode");
  b.send(JSON.stringify({ t: "join", name: "Bea", code: welcome.code }));
  const joined = (await waitMsg(b, (m) => m.t === "welcome")) as Extract<CannonServerMsg, { t: "welcome" }>;
  assert(joined.slot === 1, "a friend joins a side that still has an open seat");
  b.send(JSON.stringify({ t: "ready", ready: true }));
  await waitMsg(a, (m) => m.t === "lobby" && m.canStart && m.slots.length === 8);
  a.send(JSON.stringify({ t: "start" }));
  const play = (await waitMsg(a, (m) => m.t === "snap" && m.phase === "play")) as Extract<
    CannonServerMsg,
    { t: "snap" }
  >;
  assert(play.sides.length === 4, "online snapshot has four sides");
  assert(play.guns.length === 8, "8-player rooms seat two gunners on each side");
  a.close();
  b.close();
}

testPracticeFill();
testFriendlyFireAndLastSide();
testDuoSharedHull();
testLocalPractice();
await testOnlineIfUp();
console.log("cannon-test ok");
