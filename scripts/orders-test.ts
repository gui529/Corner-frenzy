import { armorFactor } from "../shared/data";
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

console.log("orders ok");
