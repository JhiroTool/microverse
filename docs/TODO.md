# To-do list

Working list for the "more playable" work. Tick items as they land.

## Done

- [x] Scan the project and read the architecture, engine and studio code.
- [x] Install dependencies (`npm install`).
- [x] First-steps guide: domain rules, saved state, card, hook, screen wiring.
- [x] Unit tests for the guide steps; typecheck and lint pass.
- [x] Hide the guide card once it is finished or hidden for a world, and auto-hide it after the fourth step.

## Goal worlds (challenge mode)

- [x] Decide the first four goals and their targets.
- [x] Add `src/domain/challenges/` — goal types, goal list, checker.
- [x] Add database change script 010 with the goal columns on the world row.
- [x] Keep old worlds as "Sandbox" during migration.
- [x] Add the goal picker to the world create screen.
- [x] Add a goal banner in the studio: target, progress, days left.
- [x] Check the goal at the deadline. Read-only, no ecology change.
- [x] Add the end-of-goal summary with 0–3 stars.
- [x] Save the result and show a badge in the world library row.
- [x] Unit tests for each goal checker and for the end state.

## Goal open points

- [ ] Device check the goal picker, banner and summary layout.
- [ ] Confirm the four targets are fair with real play (not yet tuned).
- [x] Decide whether archives should keep a goal: no. A world archive imports as Sandbox and the release notes say so.

## Balance pass

- [x] Measure how long small worlds survive with the current rules (`tests/performance/goalBalance.perf.test.ts`).
- [x] Tune goal targets so a careful player can win but can also lose.
- [x] Re-run the performance workloads.

### Measured result (temperate, seed 424242)

Without water care every size loses all plants and animals by day 5–10; plant
health collapses on day 1–2. With rain care, plants recover and grow (24 × 24:
230 plants on day 20; 64 × 64: 958), but:

- plant species fall to 1 by day 4–5 (grass likely wins);
- all predators are gone by day 4, and all animals by day 7–9.

Balance and Rich Ground were therefore unwinnable. They now use a 3-day
deadline with targets that the measurements support (2 predators + 8 prey,
3 plant species). Green Again and Deep Roots were already winnable with care.

- [x] Improve survival with rules 2, including plant maintenance, nutrient cycling, and better access to food. The watered reference worlds retain animals through day 20.
- [x] Tune longer-term plant diversity and predator survival across more seeds (competition/attempts balancing, prey-supported predator carrying capacity, and hunting/movement tuning); real-play tuning still open.

## Verification before we call it done

- [x] `npm run typecheck`
- [x] `npm run lint`
- [x] `npm test` (full suite)
- [x] `npx expo export --platform android`
- [ ] Device check: guide card, goal card, haptics, small screen layout.
- [x] Update `docs/FEATURE_STATUS.md`, `docs/KNOWN_LIMITATIONS.md` and `docs/RELEASE_NOTES.md`.

## Release (1.1.0)

- [x] Bump the version to 1.1.0 and the Android version code to 2.
- [x] Build the release APK with a local Gradle build.
- [x] Publish the APK on the GitHub release.

## Later (not now)

- [x] Recent weather, births, deaths, and local extinctions in the Studio.
- [x] Faster watch speed for long observations (`25×`).
- [x] Full view, square, and landscape photography with lighting and weather.
