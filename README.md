# RIFT

A browser fighting game with [12 original fighters](docs/roster.md) and four arenas. Take on a CPU opponent, share a keyboard or play online. The Marvel and DC research in `docs/` is separate from the playable roster.

![Ronin and Zero in Ashfall](docs/screens/ashfall.webp)

[Fighter select](docs/screens/rift.webp) · [Ember Gate](docs/screens/temple.webp) · [Neon Heights](docs/screens/neon.webp) · [Starfall](docs/screens/star.webp)

## Run locally

Use Node 22.12+ or 24 and npm.

```sh
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). The same port handles the game and multiplayer. For production, run `npm run build` and then `npm start`. Set `PORT` and `HOST` as needed. Production serves only the files in `dist/`. The reference index works separately by opening [docs/characters.html](docs/characters.html) in a browser.

## Play

Choose **VS CPU**, **Local**, or **Online**. Select a portrait for P1, then another for the opponent. The arrow above the side label marks the active selection. Select a name to edit that side directly. Choose the arena at lower left and CPU difficulty at lower right. The shuffle button randomizes the active fighter. Keyboard selection supports WASD or arrows, Q to switch sides, R to randomize, C for controls, and Enter to fight.

In **Online**, pick a fighter and choose **Play online**. Quick match pairs two waiting players. A private room provides a six-character code and a shareable link. The host selects the stage. Both players have to finish loading and both must vote for a rematch. Opening the online menu during a fight leaves the clock running.

| Move | P1 | P2 | Standard gamepad |
|---|---|---|---|
| Move, jump, crouch | A D W S | ← → ↑ ↓ | Left stick or D-pad |
| Light, heavy, kick | F G H | J K L | X Y A |
| Guard | R | U | B |
| Special | T | I | RB |
| Second special | S + T | ↓ + I | Down + RB |
| Super | Y | O | RT |
| Dash | Space | Shift | LB |
| Match menu | Esc or P | Esc or P | Start |

Both key sets control your own fighter when playing solo or online. Touch controls appear on touch devices and can be toggled in Settings. Landscape gives the most room for combat.

- Hold crouch and kick for a sweep. Crouch and guard together to stop sweeps, low waves and ground eruptions. Stand guard against overheads.
- Try a light hit, kick, special, then a super with a full meter. A blocked hit stops the chain. Specials have a cooldown.
- The first fighter to win two rounds wins. After three rounds the leader wins, or the match ends in a draw.

Full timing, rules and message formats are in [the combat reference](docs/combat.md). See [the independent play review](docs/review.md) for measured results and limitations.

## Hosting and rendering

Run a single long-lived Node server with WebSocket upgrades forwarded to `/ws`. Serve HTTPS and preserve the incoming Host on the proxy. If the proxy rewrites Host, set PUBLIC_ORIGIN to the exact HTTPS origin without a trailing slash. Rooms are held in memory and close on restart. A static-only host cannot run online matches. Shared previews may require access for both players. The server owns the 60 Hz simulation and sends 30 updates per second. Guests join without creating accounts. There is no persistent ranking or reconnect after a dropped session.

Ashfall uses [Rocks Ground 01](https://polyhaven.com/a/rocks_ground_01) by Rob Tuytel and a cropped [The Sky Is On Fire](https://polyhaven.com/a/the_sky_is_on_fire) by Greg Zaal from Poly Haven, both CC0. The menu uses compressed portraits rendered from the same articulated models that fight in the arena. WebGL 2 uses physically based materials, procedural stages, animated effects and adaptive resolution. High enables shadow maps and favors image quality. Auto uses the WebAssembly 3D rasterizer on recognized software WebGL devices, with a pre-rendered background and dynamic 3D actors. It also handles unavailable WebGL 2. The rasterizer compiles automatically during dev and production builds. Use Settings to show frame rate, draw calls and render scale. Actual performance depends on hardware and browser.

## Verification and asset generation

```sh
npm test
npm run build
npm run test:browser
```

Browser tests need Chrome or Chromium. Set `CHROME_PATH` if auto-detection fails. The tests start a private loopback server on port 5271 and drive two browser contexts through selection, local combat, room setup, a complete match, rematch and disconnect. For a longer server check, `node scripts/endurance.js` exercises all 144 ordered pairs with two local WebSocket clients. It accepts an optional UTC end time as an ISO timestamp to repeat the cycle until then.

`npm run art` regenerates all portraits and arena plates in Chrome. Supply fighter IDs or stage numbers to limit the run, for example `npm run art -- ronin zero 0`. Run `node scripts/atmosphere.js` for the selection background. The shipped WebP files keep these steps optional.

## References

- [Character archive](docs/characters.html) with a CSV export. The archive adapts [FiveThirtyEight’s 2014 comics data](https://github.com/fivethirtyeight/data/tree/master/comic-characters) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Run `python3 scripts/reference-index.py` to rebuild. This historical snapshot includes variants and excludes the DC test row.
- [Illustrated character directory](docs/character-guide.md), [Spider-Man screen timeline](docs/spider-man-screen.md), and [equipment histories for five heroes](docs/hero-equipment.md).
- [Comics, powers and combat research](docs/research.md), [screen continuity guide](docs/multiverse.md), and [Avengers and DC catalog](docs/screen-guide.md).
- Three.js for 3D rendering, Lucide for interface icons, and self-hosted Anton, Barlow and Barlow Condensed fonts from Fontsource. Sounds are synthesized in the browser. No external art or music requests are made during play.
