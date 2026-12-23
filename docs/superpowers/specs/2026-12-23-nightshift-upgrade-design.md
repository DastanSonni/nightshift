# NIGHTSHIFT upgrade: design and stages

Goal: a better looking, better driving, more professional game that stays an arcade racer.
Approved on 2026-12-23. Existing modes, cars, tracks and features all stay.

## Approaches considered

- Rewrite around a new engine core: rejected, the simulation is already separate from rendering and tested.
- Build on the current structure (chosen): new systems read `Simulation` and never reach into its physics.

## Stages

1. **Fixes** (Critical and High findings), a test for each piece of logic.
   Space held over the finish restarts the race; saves with unknown values stop the game from starting;
   airborne pitch is pushed the wrong way; difficulty barely changes rival pace; loading can wait forever;
   auto quality overwrites the player's choice and cannot tell a 30 Hz screen from a slow GPU;
   blurry picture and covered car on phones. Also: pause on focus loss in the countdown, touge record from a gap win.
2. **Driving and camera**: calmer steering at speed, landings, collisions, camera near walls.
3. **Rivals**: slipstream, overtaking, defending, four distinct styles, the same nitro and damage rules as the player.
4. **Replay**: 30 samples a second, quantised, length capped (about 1.3 MB for 5 minutes and 6 cars).
   Chase, side, top and cinematic cameras, slow motion, seeking. Kept only until the results screen is left.
5. **Ghost**: best lap per track and weather, saved under its own key; live gap in seconds; can be turned off.
6. **Challenges**: 8 to 10, with rewards and saved results.
7. **Photo mode** from pause: free camera, weather, time (dusk, midnight, before dawn), effects, HUD toggle.
8. **Visuals**: light, paint, smoke, marks, nitro. Constraint: High must not get slower than it was.
9. **Interface**: results, win and loss screens, car stats, mobile layout. English stays.
10. **Final check** of every mode, quality level and memory.

## Baseline (Intel UHD, 1280x720, Tokyo in rain, 6 cars, median frame)

low 6.9 ms, medium 13.9 ms, high 20.8 ms, ultra 27.8 ms. JS heap 52 to 91 MB over four loads, not growing.

## Rules

One commit or more per stage on `upgrade`; tests and build pass at every commit. `main` is not pushed: a push deploys the public site.
