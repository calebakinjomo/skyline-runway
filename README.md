# Skyline Runway

[![Make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![Rank](https://make.fun/badge/best-flight-game-20261219-1200/calebakinjomo/skyline-runway/rank.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![Reward](https://make.fun/badge/best-flight-game-20261219-1200/calebakinjomo/skyline-runway/reward.svg)](https://make.fun/c/best-flight-game-20261219-1200)

A bush-pilot flight game for the [Make the best flight game](https://make.fun/c/best-flight-game-20261219-1200) bounty. One battered little bush plane, one long green valley, and a fuel gauge that never stops falling.

## The game

You fly the *Kite*, a cream-and-orange bush plane, out of Alder Strip and down the Alder valley. The valley is fully procedural and seeded, so it is the same valley every time: rolling hills, a river winding through it, a road, a small town with lit windows, and two grass strips — Alder at home, Farfield on the far side of town.

**Three legs, one sortie:**

1. **Takeoff** — throttle up on Alder Strip, hold the nose up past 55 kt, and climb above 300 ft.
2. **The rings** — thread six glowing orange rings down the valley, in order.
3. **Farfield** — put her down soft on the far strip before the fuel runs out.

Or pick **Free Flight** and just fly: rings still pay 50 points, strip landings still pay by softness, and any strip refuels you.

**Flying has discipline in it.** Below 55 kt the wing stalls and the nose drops. Past 165 kt the airframe takes damage. Banking turns the plane. Climbing bleeds speed. A steady north-westerly with gusts pushes you around. Landings are judged: soft is free, hard costs airframe, fast or flat costs the plane. Fuel drains with throttle and only comes back on a strip.

## Controls

| Input | Does |
| --- | --- |
| ↑ / ↓ | Pitch up / down |
| ← / → or A / D | Roll and turn |
| W / S or Shift / Ctrl | Throttle up / down |
| Mouse (click canvas to grab) | Steer with pointer position |
| P | Pause |
| R | Restart |
| M | Sound on / off |

The HUD shows airspeed, altitude, vertical speed, a compass strip, throttle, fuel and airframe gauges, an artificial horizon, the mission objective, score and time. Engine hum and wind are synthesised live with WebAudio — no audio files.

## Play it

Serve `game/` from any static server and open `game/index.html` in desktop Chrome. No network requests: every script is a file under `game/` (Three.js is vendored as `game/vendor/three.module.min.js`).

```sh
cd game && python3 -m http.server 8080
```

Screenshot scenes can be staged deterministically with `?shot=cover`, `?shot=rings`, `?shot=takeoff` or `?shot=landing`.

## Structure

- `game/index.html` — the page, HUD markup, title and end screens
- `game/styles.css` — HUD and screen styles
- `game/src/main.js` — boot, game loop, chase camera, screenshot staging
- `game/src/flight.js` — the flight model (stall, overspeed, wind, landings)
- `game/src/terrain.js` — seeded valley: hills, river, road, town, runways, rings
- `game/src/aircraft.js` — the bush plane, built from primitives
- `game/src/hud.js` — instruments, compass, artificial horizon
- `game/src/missions.js` — the three-leg sortie and scoring
- `game/src/audio.js` — synthesised engine and wind
- `game/src/input.js` — keyboard and mouse controls
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to `/output` and writes `dossier.json`

## License

MIT — see [LICENSE](LICENSE).
