# Dusk Velocity GP

[![make.fun bounty](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/walterhayes1918-lab/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/walterhayes1918-lab/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000)

A 3D sunset grand-prix racer for the
[best-racing-game-20261202-2000](https://make.fun/bounty/best-racing-game-20261202-2000)
bounty on make.fun. Original game, art, sounds and name — built with Three.js
(vendored under `game/vendor/`), everything else written from scratch.

## The game

Chase the sun around a full grand-prix circuit: a long start straight, a fast
sweeper, a tight hairpin and an S-curve section, with red/white curbs, barriers,
trees, a grandstand and a checkered start gantry under a sunset sky. Three laps
against three AI rivals — Azure, Crimson and Violet — with checkpoints that make
every lap count: crossing the line without passing all eight gates doesn't count.

- **Drive:** WASD / arrow keys to steer, accelerate and brake · Space handbrake
  (drift!) · R reset to track · P pause · M mute · Enter to start
- **Feel:** chase camera with speed FOV kick, body lean on steering, drift smoke,
  brake lights, off-track slowdown, wall bounce, engine hum tied to speed
- **Race:** 3-2-1-GO countdown, live position (P1–P4), lap timer with
  current/last/best laps, race timer, finish screen with positions and lap times

## Play it

```sh
node serve.ts        # then open http://localhost:8080
```

No build step, no network request — `game/` is plain static files and plays
offline in desktop Chrome.

## Screenshots

Deterministic staged states for screenshots:

- `?shot=start&seed=1` — the grid under the gantry, title screen
- `?shot=race&seed=1` — lap 2, mid-pack racing with the HUD
- `?shot=corner&seed=1` — drifting through the hairpin
- `?shot=finish&seed=1` — the victory screen with results

## Hand-in

`main.ts` (Node 22, stdlib only) copies `game/` and `screenshots/` to
`/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes `/output/dossier.json` with
the kit's `buildDossier` from `vendor/makefun-game.ts`.

## License

MIT — see [LICENSE](LICENSE).
