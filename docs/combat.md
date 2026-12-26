# RIFT combat and online rooms

Use ESM, Node 22.12+ or 24 and npm dependency `ws` 8.x on the server. The shared module has no imports. Run `node --test` from the project root. The live integration test takes about 22 seconds.

## Local matches

```js
import { IDS, INPUT, createMatch, step } from './src/shared/combat.js'
const match = createMatch(IDS[0], IDS[11], { cpu: 2, seed: 42 })
// Once per 1/60 s, even during intro, hitstop and KO
step(match, [INPUT.right | INPUT.light, 0])
for (const event of match.events) consume(event)
```

Use a fixed-step accumulator and consume events after **each** step, including catch-up steps. Save positions before stepping for interpolation. The function mutates and returns the same match, replaces `events` and increments `tick` on every call. Stop at `over`. The full local state survives a JSON round trip. Use the same initial seed and masks to replay. Invalid IDs throw. CPU 0 (default) means two humans. Levels 1–3 override P2 input, sample the preceding state every 22–25, 12–15 or 6–9 combat ticks and vary defense, initiative and hit confirms. All levels use ordinary fighter stats.

| Input | Mask | Handling |
| --- | ---: | --- |
| left / right | 1 / 2 | Absolute world directions. Hold to walk or back away. |
| up / down | 4 / 8 | Press to jump, hold down to crouch. Air steering and one airborne normal. |
| light / heavy / kick | 16 / 32 / 64 | Hold to repeat. Down + kick sweeps. |
| guard | 128 | Hold on ground. Add down for low guard. |
| special / super | 256 / 512 | Hold to trigger when available. Ground only. |
| down + special | 264 | Secondary skill. Shares special cooldown. Ground only. |
| dash | 1024 | Press with direction. Defaults forward. |

Press buffers last nine combat ticks and accept taps during hitstop. Dash travels for nine ticks with five recovery ticks. Backdash evades on ticks 0–3. Fighters face each other automatically while free. A jump can switch sides. Roots are foot centers, x in [-5,5], y above floor, facing +1 right and -1 left.

## Timing and HUD

- `match` exposes `players, phase, round, timer, winner, wins, tick, events, projectiles, pause, phaseTick`. Player numbers are 0 and 1. `phaseTick` counts elapsed unfrozen ticks in the current phase. `pause` is remaining hitstop in ticks. Hitstop freezes timers, fighters and projectiles for 1–5 steps.
- `intro` lasts 90 ticks. Round one emits `round` at tick 1 and `fight` at 90. Gameplay begins at 91. `timer` counts down 99 seconds rounded up. At timeout the higher HP wins. A double KO or equal HP timeout gives no point.
- `ko` lasts 115 ticks. `winner` is the round winner here and the match winner in `over`, otherwise -1. A draw is -1. The first to two wins or the leader after three rounds wins. A tied final score is a draw. Energy carries over. New rounds replace the fighters and restore HP.
- Fighters expose `id, x, y, facing, hp, energy, action, progress, combo, actionTick, cooldown, low`. HP and energy range from 0 to 100. `actionTick` starts at 0. `progress` is normalized, looping on sustained stances. `low` flags crouching, low guard or a sweep. `combo` counts hits scored while the opponent remains in hitstun. `cooldown` is the remaining shared special/skill lockout in combat ticks, 85 at activation. Super spends 100 energy on activation.
- Actions are `idle walk back jump crouch dash light heavy kick guard special skill super hit block ko win`. For animation, sample progress directly when the action changes. Interpolate only within the same action and round. A repeated action can restart at tick 0.

## Frame data

Release and length are in combat ticks. Melee is active on release and the next two ticks, once per pulse. The rest is recovery. Base damage below is per pulse. Reach measures initial root separation including advance against a stationary target.

| Move / ID | Release | Length | Damage | Effect |
| --- | --- | ---: | ---: | --- |
| light | 4 | 17 | 5 | Jab, reach 1.30 |
| heavy | 13 | 39 | 14 | Overhead, reach 1.95 |
| kick | 8 | 28 | 9 | Mid or sweep, reach 1.77 |
| 0 ronin | 9 | 34 | 15 | Rushing slash, reach 3.22 |
| 1 vanta | 12 | 40 | 16 | Slow void orb, long stun |
| 2 brass | 16 | 46 | 21 | Piston smash, reach 2.79, strong push |
| 3 jade | 7,14 | 35 | 9 | Double kick, reach 2.44 |
| 4 specter | 11 | 39 | 13 | Phasing lunge, reach 3.38, evades ticks 3–9 |
| 5 volt | 8 | 35 | 11 | Fast high bolt, duckable |
| 6 tide | 14 | 43 | 15 | Low wave |
| 7 cinder | 18 | 48 | 20 | Low ground eruption, reach 2.85 |
| 8 orchid | 10,15,20 | 45 | 6 | Three thorns |
| 9 gale | 11 | 38 | 14 | Rising gust, can pass over distant targets |
| 10 regent | 13 | 41 | 17 | Tall sunburst, reach 2.61 |
| 11 zero | 10 | 39 | 13 | Ice lance, 24 ticks of hitstun |
| super | 14,21,28 | 58 | 13 | Same family, longer melee reach or faster shots, evades ticks 0–5 |

On a confirmed melee hit, cancel light into kick or heavy, any normal into special or skill, and a normal or final melee special or skill hit into super. Try light → kick → special → super with Ronin at full meter. Slow follow-ups can leave a gap. A blocked strike must recover. Recovery punishes add 2 base damage. Combo damage drops 9 percentage points per prior hit to a 55% floor.

Stand guard against heavy and airborne attacks. Crouch guard against sweeps, Tide's wave and Cinder's eruption. Both stop mids and supers. Normal blocks cost no health. Special, skill and super chip cannot kill. Dodge high shots with crouch or jump over low attacks. Blocking earns meter. Non-super hits grant the attacker damage + 4 energy and the defender the actual damage.

## Secondary skills

Use `INPUT.down | INPUT.special`. The nine-tick press buffer retains the chord even if both buttons lift during hitstop or late recovery. Hold to repeat. In the online input handler, latch both buttons when a message contains the full chord, even if down was already held. Before updating `c.mask`, alongside the usual tap handling, use the following check.

```js
const chord = B.down | B.special
if ((msg.mask & chord) === chord && (c.mask & chord) !== chord) c.taps |= chord
```

All skills are interruptible. They start at `actionTick` 0, release a single pulse at 12 and end when the counter reaches 40. The shared 85-tick cooldown starts on activation. Melee contact sets `connected` on hit or block. Only unblocked melee hits open a super cancel. The table gives release y, damage and either projectile velocity or root reach after any listed travel. Unmarked hits are mids.

| ID | Skill | y | Damage | Behavior |
| --- | --- | ---: | ---: | --- |
| ronin | Crescent | .76 | 12 | Shot .165, rises .025/tick |
| vanta | Gravity Well | 1.1 | 11 | Radius 3.3 on either side, pulls to about .96 separation |
| brass | Shock Ram | 1.18 | 16 | Travel 1.95, reach 1.1, strong shove |
| jade | Mantis Fan | 1.55 | 12 | Shot .18, duckable |
| specter | Phase Rift | .35 | 11 | Shot .24, low |
| volt | Aftershock | 1.1 | 14 | Travel 1.7, reach 1.3, overhead |
| tide | Riptide | 1.13 | 10 | Shot .20, pulls up to 3 toward current caster position |
| cinder | Molten Shot | 1 | 17 | Shot .125, strong shove |
| orchid | Briar Trap | .35 | 13 | Low spike under target up to 2.45 ahead |
| gale | Cyclone | 1.1 | 13 | Reach 1.8, catches jumps and sets target vy to .12 |
| regent | Solar Disc | 1.18 | 14 | Shot .21, pierces once and stops on guard |
| zero | Frost Step | .35 | 12 | Travel 1.55, reach 1.26, low |

Pulls and launches apply only on unblocked hits. Stand guard against Aftershock. Use crouch guard against Phase Rift, Briar Trap and Frost Step. The Solar Disc gains `pierced: true` after a hit. Keep rendering it to the arena edge. It can no longer deal damage.

## Effects

Each event has `{type,player,x,y,tick}`. Use simulation tick for ordering. Several events may share a tick. Global events can have player -1, so check before indexing. Positions use world coordinates.

- `round` adds `round`. `fight` opens play. Both use player -1.
- `jump` and `dash` mark takeoff. Dash includes `dir` (-1 or 1).
- `special`, `skill` and `super` begin windup with pulse 0. `swing` fires once per release, including normals. All carry `move, ranged, pulse`. Pulse indices start at zero. Windups can be interrupted.
- `hit` and `block` use the attacker as player. They include the same attack fields plus `target, damage, combo, punish`. Resolve the effect from `players[event.player].id` and `event.move`. A projectile can land after its owner changes action.
- `projectiles[]` contains `{id,player,x,y,vx,vy,move,pulse}`. IDs increase across rounds within a match. Velocities are world units per combat tick. A point-blank shot can spawn and hit in the same tick, so drive bursts from events.
- `ko` includes `winner, timeout`. `over` includes `winner`. Player equals winner for both, including -1 for draws.

## Online protocol

```js
import { attachRooms } from './server/rooms.js'
const disposeRooms = attachRooms(httpServer)
// During shutdown, call disposeRooms() before httpServer.close()
```

Use one long-lived server process for all participants. Rooms and the quick queue live in memory. Route WebSocket upgrades at `/ws` to this server and use WSS behind HTTPS. By default the browser Origin must match the Host header with HTTP or HTTPS. Clients without Origin are accepted by default. For a separate UI origin or rewritten Host pass `{origins: ['https://play.example.com']}` as the second argument to require an exact listed origin. Other upgrade paths are available to HMR.

Send one JSON object per text message. Choose a fighter locally before connecting. The following exchange starts a friend match.

```js
// Host on open
send({ type: 'host', id: 'ronin', stage: 2 })
// Guest on a separate socket after receiving the code from the host
send({ type: 'join', id: 'zero', code: 'A3FT7L' })
// Each client after rendering every start, including rematches
send({ type: 'ready' })
// During play, send on change and release on blur
send({ type: 'input', mask: 18 })
send({ type: 'input', mask: 0 })
```

| Client type | Fields | Result |
| --- | --- | --- |
| host | id, stage | Creates six-character friend code. |
| join | id, code | Case-insensitive. Host keeps stage. |
| quick | id, stage | Pairs with first waiting quick player. Their stage wins. |
| ready | none | Idempotent. Both clients must send after every start. |
| input | mask | Integer 0–2047. Server holds latest, latching short attack, jump and dash presses between steps. |
| rematch | none | Vote once after over. Both votes reset the match, keeping seats, IDs and stage. |
| leave | none | Dissolves the room or cancels queue. Socket may be reused. |

Stage is 0–3, default 0. IDs must be strings from IDS. Quick codes are null. No client-supplied state, clock or player index is used.

| Server type | Fields | Client behavior |
| --- | --- | --- |
| waiting | code, stage | Show friend code or quick search. Only the first player waits. |
| start | player, code, stage, match | Cache seat and stage. Clear interpolation, inputs, votes and effects. Render tick 0, then send ready. |
| state | match | Render the authoritative public fields above. Consume every event once. Final over state ends streaming. |
| votes | votes | Boolean pair in seat order. Both true is followed by start. |
| left | reason | Clear room. Reasons are self, opponent or ready_timeout. |
| error | reason | Correct and retry. Reasons are json, type, fighter, stage, not_found, full, busy, mask or not_over. |

Until both ready signals arrive there are no steps or state broadcasts. After 45 seconds the room dissolves and unready peers close with 4001. The ready peer may queue again. The optional server setting `readyTimeoutMs` adjusts this deadline. Inputs before the sender's ready are ignored. Resend held controls after ready. A disconnect ends the room immediately on detection. There is no automatic reconnection.

The server runs at 60 Hz and sends snapshots every two ticks, including all intervening events in order. The last state may arrive after one tick. Snapshots omit private simulation fields and round positions and progress to three decimals. Interpolate snapshots locally and never step a network snapshot.

Limits per socket are 512 bytes per message, 120 tokens/s with a 150-token burst, one token per input and ten per control. Rate excess closes with 1008. Binary messages close with 1003. Backlog above 64 KiB drops the peer. Ping checks run every 15 seconds. Unseated, waiting and post-match sockets expire after roughly 1, 5 and 2 minutes respectively (4002). Capacity is 512 sockets per process.

Implementation references include [fixed timestep scheduling](https://gafferongames.com/post/fix_your_timestep/), [ws server options](https://github.com/websockets/ws/blob/master/doc/ws.md), [ws heartbeat handling](https://github.com/websockets/ws#how-to-detect-and-close-broken-connections) and [OWASP WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
