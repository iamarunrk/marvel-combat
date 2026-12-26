# RIFT | Independent play review · 26 December 2026

**Verdict.** All 12 original fighters were selectable and each of the 24 named specials landed in Chrome. There are **no playable Marvel or DC characters**. The historical index and illustrated film guides are separate nonfiction references. This review covers the production build at `1a95b2cd96` and a targeted retest at `eeac92ecc4`. No game files changed.

## What ran

Clean Git archives, Node 24.22.1, headless Google Chrome 159 on Linux, production server bound to 127.0.0.1. On the first build, `npm ci`, `npm run build`, `npm test` (24/24) and `npm run test:browser` passed, including CPU, pause, restart, local, private rooms and quick match.

- **Roster.** Selected Ronin, Vanta, Brass, Jade, Specter, Volt, Tide, Cinder, Orchid, Gale, Regent and Zero in 12 Local matches. Walked in, pressed T, waited out cooldown, then S+T. HUD names matched [roster](roster.md) and opponent health fell after each move. Earned and spent a full Ronin meter with Y. Separately ran 432 stationary simulation probes covering all 144 ordered pairings times two specials and a prefilled super. All connected, with three super pulses. These probes measure close-range function only.
- **Online.** Keyboard Volt hosted Neon Heights. Touch Tide joined by lowercase code with a different stage selected. Both received the host stage, correct You/Rival labels and 897 identical match snapshots through a 2–0 finish. Aftershock dealt 14 and Riptide 10. Escape left online time running. Two votes restarted play and closing the guest returned the host to selection.
- **Touch.** A four-finger Chrome emulation triggered both Ronins’ Crescent in one Local match, leaving each at 86 HP. Physical phones, gamepads, real GPUs, latency and packet loss remain untested.

## Regression checks

| Reproduce | First build | Updated build |
|---|---|---|
| Local, walk close, hold F, hold Ctrl, release F, release Ctrl, wait 1.2 s | Idle opponent fell from 85 to 70 HP after release | Stable at 90 HP. Keep [keyup](https://developer.mozilla.org/en-US/docs/Web/API/Element/keyup_event) independent of shortcut filtering. |
| Local 390×844, press near bottom of P1 Down | At (57,725), P2 Up received the touch. Controls overlapped by 6.28 CSS px. | P1 Down received the new edge tap. Gap 9.47 px. Also clear at 320, 375, 412, 430 and 768 px portrait widths. |
| Local Ronin mirror, win two rounds | Ambiguous winner and identical portraits | P1 · Ronin wins, distinct red and teal portraits |
| Starfall 1120×660, inspect Round 1 | Planet flare washed out round text | Backing restores legibility. Keep it through camera motion. |

## Next refinements

- **Move language.** Start Brass S+T and Ronin light together at one unit separation on tick 91. Tick 95 interrupts Shock Ram, costing Brass 5 HP with 81 cooldown ticks remaining. Replace “armored” in `src/catalog.js` with “rushing” to match [interrupt rules](combat.md).
- **Legibility.** Inspected Auto and High shots in all four arenas. Keep Ember Gate’s sun between fighters and Ashfall’s fires behind the floor line. Neon Heights cables pass through glove silhouettes. Lower their local contrast during strikes. At 844×390 touch controls cover the lower legs. Check sweeps at both edges with controls visible. Follow [Riot’s clarity examples](https://www.leagueoflegends.com/en-us/news/dev/clarity-in-league/), [camera framing examples](https://beatdowncity.com/2018/12/08/december-2018-dev-log-the-evolution-of-beatdown-citys-camera/) and [GDC’s illustrated 3D animation talk](https://www.gdcvault.com/play/1022031/Guilty-Gear-Xrd-s-Art). Test distinct block and edge cues as in [WB’s accessibility guide](https://support.wbgames.com/hc/en-us/articles/49627990032915-Mortal-Kombat-1-Accessibility-Features-A11Y). The [44 px target](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html) is enhanced guidance.
- **Performance.** First build, Ashfall Auto, 1120×660, one tab holding D+G over nine seconds. 379 [animation intervals](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) averaged 42 Hz, median 16.7 ms, p95 33.4 ms. Forced High ran very slowly on SwiftShader. Keep automatic software fallback and profile [real GPU costs](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) separately. On the update, install, build and the updated test suite passed. Chrome’s Auto match script transfer fell from 200,889 to 94,548 bytes. The separate GPU script (108,270 bytes) loaded only after choosing High on this VM.

## Film evidence spot check

[Framestore’s cocoon breakdown](https://www.framestore.com/work/spider-man-brand-new-day) dates Holland’s biological web change to *Brand New Day*. Earlier webbing used devices. [Iron Man 3’s VFX crew](https://www.fxguide.com/fxfeatured/iron-man-3-more-suits-to-play-with/) attributes independent flight to Mark 42 components. [Disney’s Sam Wilson interview](https://thewaltdisneycompany.com/news/captain-america-brave-new-world-cast/) distinguishes taking the shield from receiving serum. [D23’s Thor scenes](https://d23.com/celebrate-thors-10-year-mcu-anniversary-with-his-top-10-moments/) show lightning without Mjolnir. [Strange’s training and Stone](https://d23.com/doctor-stranges-maddening-journey-through-the-mcu/) and [the independently acting Cloak](https://www.framestore.com/work/doctor-strange) have separate evidence. [DC’s Batman profile](https://www.dc.com/characters/batman) establishes training and technology. Use [the specific film](https://www.dc.com/movies/the-batman-2022) to identify the screen incarnation. This sample checks selected power claims. The full archive remains outside this pass.
