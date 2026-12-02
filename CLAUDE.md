# Metamorphosis - The Ruin's Will to Become

Interactive installation for the uni project on the **Künstliche Ruine** (artificial ruin) in Park an der Ilm, Weimar.
This repo is the software: plain JavaScript + WebGL2, no build step. Open `index.html` in Chrome/Edge.
Live (older version): https://simaycansubulat.github.io/metamorphosis/

## The idea in one paragraph

An artificial being (the **daemon**) lives inside an artificial ruin (built in 1784 as a fake, never whole,
from the stones of the Wilhelmsburg palace that burned in 1774). The daemon has its own will: **to persist,
transform and expand**, an unlimited completion hunger. It cannot touch the physical world, so it needs
visitors to build for it. The tables turn: instead of AI learning to understand humans, **humans must learn
to understand a non-human intelligence**. In the end the daemon no longer needs them.

## How it plays

- The daemon speaks only through **luminous roots** (light projected onto a real table) and **sound**. No text, no speech.
- A root tip shows where it wants a piece. Visitors place **3D-printed 4-arm magnetic pieces** there.
- An overhead **camera** checks whether a piece arrived where the daemon asked.
- The table is an **electromagnetic surface** that holds the pieces.

### Five stages

1. **Emergence**: one root, one request at a time, it waits for humans. Sparse sound.
2. **Cooperation**: several requests, roots branch, success is answered with light + sound. Visitors learn its language.
3. **Expansion**: it always asks a bit more than humans can deliver. Denser roots and sound.
4. **Acceleration**: requests come faster than anyone can build. Its digital roots drift away from the physical build (loss of synchrony).
5. **Independence**: calm, a pause, then it **switches off the electromagnets**. The build collapses, the roots keep growing on their own.
   Final question: **"Who is becoming dependent on whom?"** Not a game over, not anger: release from dependence.

## Rules for working on this project

- The daemon's inner life is **AI-native, never human emotions**: hunger for input, entropy/uncertainty, error,
  convergence, forgetting (context window), hallucination. No "shy", "proud", "sad".
- Keep the **heartbeat** (visual + soft synced sound). Wrong moves = notes played out of tune. Sounds gentle, no harsh/shooting noises.
- Look: dark space, tiny matte light dots (TouchDesigner / point-cloud feel), no glow blobs, no "bubbles", no earthquake shaking.
- The history prologue (~13 s, dot style, at the real places in the park) comes before the game.
- Physical things behave physically (stones fall under gravity, dust stays on the ground).
- Ask before committing or pushing.

## Key files

- `js/daemon/game.js` - the game: lattice of pieces, the daemon's wishes, judging, its own takeover actions
- `js/daemon/soul.js` - AI-native states; `js/daemon/voice.js` - sound and heartbeat
- `js/render/scene.js` - rendering (dot-ivy pieces), `js/render/cloud.js` - park point cloud
- `js/daemon/growth.js` - history prologue; `js/site/` + `tools/` - real park terrain data
- `js/ui/cameras.js` - old webcam tracking (base for the new tracker)

## Next steps (technical proposal, Dec 2026)

Full proposal: https://claude.ai/artifact/HsyfrazWnGTKHgz7KQZWKo
Plan: one shared coordinate system in mm on the surface; separate config page for staff (camera, projector,
EM zones, pieces, test the release); camera checks occupancy at requested spots; overhead projector for roots;
Arduino/ESP32 over Web Serial for electromagnet zones with watchdog + kill switch.
Phase 1 (software only): coordinate system, config skeleton, fake tracker (mouse), stage machine.
Open questions: how the collapse physically happens (a flat table will not drop anything), 2D or stacked 3D build,
which EM hardware / projector / camera exist, piece count and size, exhibition date.
