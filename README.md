# Online Games

A small collection of phone-friendly online browser games. The first screen is the game picker.

- **Footmen Frenzy** (Corner Frenzy) is playable now. It is a battle inspired by the Warcraft III custom map Footmen Frenzy. Four corners, two captains per corner, barracks that spawn armies on their own about every 6 seconds, heroes, gold from kills, and a last team standing.
- **Cannon Shootout** is the second game. Four sides fight around the water, either 1 vs 1 vs 1 vs 1 or 2 vs 2 vs 2 vs 2. Aim a cannon, set the power, and sink the other sides. The match page is `cannon.html`.

Art and names are original. The map uses painted terrain tiles, trees, and halls. Heroes and army units use the Gobkit Free Character Pack Vol.3, low-poly rigged models released under CC0. Team rings and a light team tint mark who owns each unit.

## Play

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:43173` and choose a game.

On a phone the match plays in landscape. The game picker, the Footmen Frenzy menu, and the room lobby stay in the phone's normal orientation. If the browser cannot lock rotation, the page turns sideways only after the match starts. Turn the phone sideways to hold it normally.

- **Practice vs computers** runs on this device, even if you are alone.
- **Create room** gives a 4-letter code. Friends join that code. A match holds up to 8 players, two per corner.
- Empty corners are filled by computer captains when the host starts.

The match HUD follows League of Legends: Wild Rift. The minimap sits top-left, the move stick sits bottom-left, and Attack plus the three powers sit in a circle on the bottom-right. Hold Attack to show the range circle, drag onto the enemy you want, then release to attack that target. A tap with no drag does not pick a target. Tap a power to cast it on the nearest valid target. Drag a power to aim, then release to cast. Drop the finger back on the button, or on the X, to cancel. Cooldowns darken the power buttons. Hold the stick on the left and drag to steer. Release the stick to stop. Moving cancels the hero's attack. On a keyboard, WASD or the arrow keys steer. Tap an enemy to attack. Stop and Hold still work. Spawned units wait at the barracks. Call sends the army to your hero, and Rally sends them to a point you tap. On either walk they attack enemies in the way. Army still sends a direct order to spawned units. Tech upgrades the barracks. Shops only sell while your hero stands nearby.

Armor follows the Warcraft III curve: each armor point reduces damage by about 6%. Heroes deal half damage to barracks, and ranged units deal less.

## Production

```bash
npm run build
npm start
```

The game server listens on `PORT`, or `43174` when `PORT` is unset, and serves the built client plus the match socket. `GET /healthz` is the health check.

## Render

Dungeon Tamers is hosted on Render as one Node web service: the same process serves the browser client and the online rooms. Corner Frenzy uses that same shape.

`render.yaml` describes the service. On Render, create a Web Service from this repository with:

- Build command: `npm ci --include=dev && npm run build`
- Start command: `npm start`
- Health check path: `/healthz`
- Plan: Free

Render sets `PORT`. The server binds `0.0.0.0`, and the browser opens the match socket on the same host with `wss` when the page is served over HTTPS. Pushes to the linked branch redeploy the service.

Online rooms live in that server's memory. A restart or a free-plan sleep clears open rooms, and players create a new room code.
