import { armorFactor, WORLD } from "../shared/data";
import { Match } from "../shared/sim";

function assert(cond: unknown, message: string): void {
  if (!cond) throw new Error(message);
}

function started(): Match {
  const match = new Match([
    { slot: 0, name: "A", bot: false },
    { slot: 2, name: "B", bot: false },
  ]);
  match.command(0, { t: "hero", hero: "iron" });
  match.command(2, { t: "hero", hero: "shade" });
  for (let i = 0; i < 8; i++) match.step();
  assert(match.phase === "play", "match should enter play");
  return match;
}

function hero(match: Match, slot: number) {
  const unit = match.units.find((u) => u.owner === slot && u.kind === "hero" && !u.dead);
  assert(unit, `missing hero ${slot}`);
  return unit!;
}

assert(Math.abs(armorFactor(0) - 1) < 1e-6, "zero armor takes full damage");
assert(Math.abs(armorFactor(2) - 1 / 1.12) < 1e-6, "2 armor uses the Warcraft III curve");

{
  const match = started();
  const a = hero(match, 0);
  const b = hero(match, 2);
  a.x = 500;
  a.y = 700;
  b.x = 546;
  b.y = 700;
  b.order = "hold";
  const hp = b.hp;
  match.command(0, { t: "order", who: "hero", kind: "move", x: 760, y: 700 });
  for (let i = 0; i < 45; i++) match.step();
  assert(a.x > 600, "move order should walk the hero past a blocking enemy");
  assert(b.hp === hp, "a move order must ignore an enemy standing beside the path");
}

{
  const match = started();
  const a = hero(match, 0);
  const b = hero(match, 2);
  a.x = 500;
  a.y = 700;
  b.x = 620;
  b.y = 700;
  b.order = "hold";
  const hp = b.hp;
  match.command(0, { t: "order", who: "hero", kind: "attackMove", x: 760, y: 700 });
  for (let i = 0; i < 50; i++) match.step();
  assert(b.hp < hp, "attack-move should engage an enemy on the way");
}

{
  const match = started();
  const a = hero(match, 0);
  const b = hero(match, 2);
  a.x = 500;
  a.y = 700;
  b.x = 528;
  b.y = 700;
  const hp = b.hp;
  match.command(0, { t: "smart", who: "hero", x: b.x, y: b.y, id: b.id });
  for (let i = 0; i < 24; i++) match.step();
  assert(b.hp < hp, "a smart command on an enemy should attack");
}

{
  const match = started();
  const owner = match.players.find((p) => p.slot === 0)!;
  assert(owner.spawnCd > 2, "opening spawn should wait longer than before");
  let ticks = 0;
  while (!match.units.some((u) => u.owner === 0 && u.kind === "unit") && ticks < 200) {
    match.step();
    ticks++;
  }
  assert(ticks >= 40, "first unit should take at least 2 seconds");
  assert(owner.spawnCd > 5.5, "later units should wait about 6.4 seconds");
}

{
  const match = started();
  const owner = match.players.find((p) => p.slot === 0)!;
  owner.spawnCd = 0;
  match.step();
  const unit = match.units.find((u) => u.owner === 0 && u.kind === "unit");
  const hall = match.buildings.find((b) => b.kind === "barracks" && b.slot === 0);
  assert(unit && hall, "a unit should spawn at the barracks");
  assert(unit!.order === "hold", "a new unit should wait at the base");
  const spawnedX = unit!.x;
  const spawnedY = unit!.y;
  for (let i = 0; i < 40; i++) match.step();
  assert(Math.hypot(unit!.x - spawnedX, unit!.y - spawnedY) < 8, "a waiting unit should stay at the base");
  assert(Math.hypot(unit!.x - WORLD / 2, unit!.y - WORLD / 2) > 200, "a new unit should not walk to the middle");
}

{
  const match = started();
  const owner = match.players.find((p) => p.slot === 0)!;
  owner.spawnCd = 0;
  match.step();
  const unit = match.units.find((u) => u.owner === 0 && u.kind === "unit")!;
  const captain = hero(match, 0);
  const foe = hero(match, 2);
  unit.x = 500;
  unit.y = 700;
  captain.x = 760;
  captain.y = 700;
  captain.order = "hold";
  foe.x = 620;
  foe.y = 700;
  foe.order = "hold";
  const hp = foe.hp;
  match.command(0, { t: "smart", who: "army", x: captain.x, y: captain.y, id: captain.id });
  for (let i = 0; i < 50; i++) match.step();
  assert(foe.hp < hp, "called units should attack an enemy on the way to the hero");
}

{
  const match = started();
  const owner = match.players.find((p) => p.slot === 0)!;
  owner.spawnCd = 0;
  match.step();
  const unit = match.units.find((u) => u.owner === 0 && u.kind === "unit")!;
  const foe = hero(match, 2);
  unit.x = 500;
  unit.y = 700;
  foe.x = 620;
  foe.y = 700;
  foe.order = "hold";
  const hp = foe.hp;
  match.command(0, { t: "rally", x: 760, y: 700 });
  for (let i = 0; i < 50; i++) match.step();
  assert(foe.hp < hp, "rally should send the army through enemies on the way");
}

{
  const match = started();
  const owner = match.players.find((p) => p.slot === 0)!;
  owner.spawnCd = 0;
  match.step();
  const captain = hero(match, 0);
  const startX = captain.x;
  const startY = captain.y;
  match.command(0, { t: "steer", x: 1, y: 0 });
  for (let i = 0; i < 20; i++) match.step();
  assert(Math.hypot(captain.x - startX, captain.y - startY) > 30, "a spawned footman must not pin the hero at the barracks");
}

{
  const match = started();
  const owner = match.players.find((p) => p.slot === 0)!;
  for (let n = 0; n < 4; n++) {
    owner.spawnCd = 0;
    match.step();
  }
  const army = match.units.filter((u) => u.owner === 0 && u.kind === "unit");
  assert(army.length === 4, "four footmen should spawn");
  const spots = new Set(army.map((u) => `${Math.round(u.x)},${Math.round(u.y)}`));
  assert(spots.size === 4, "spawned footmen should not stack on one point");
  match.command(0, { t: "rally", x: 620, y: 620 });
  for (let i = 0; i < 160; i++) match.step();
  for (const unit of army) {
    assert(Math.hypot(unit.x - 620, unit.y - 620) < 70, "a rallied army should arrive near the rally point");
  }
}

console.log("orders ok");
