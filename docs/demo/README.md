# Control Room demo recording

Records the README hero by driving the real, unmodified `public/` UI against a scripted fake API (`server.mjs`, `fixtures.mjs`) with Playwright and system Chrome. The only change is the brand, which reads "Stardust Software Factory" at serve time.
Proof media comes from `media/`. Run `cd docs/demo && npm install && npm run record` to write `docs/assets/demo.mp4` and `demo.gif`; add `-- --mobile` for `demo-mobile.mp4` and `demo-mobile.gif`, or `-- --render` to re-encode the last capture.

The capture plays close to real time. A second pass in Chrome turns it into the final cut: a title card, captions with a progress tracker, a short ripple each time the task lands in a new column, a camera that zooms in on the new-task box and the proof, a separate chapter for the usage and velocity charts, and a closing card. The steps, captions, ripples and camera shots are listed at the top of the rendering section of `record.mjs`. To check captions without a full render, `node record.mjs --stills=12,30` composes just those seconds from the last recording. The desktop cut is 1920×1200 and the phone cut is 1080×1920, so both work as social posts. The GIFs are smaller copies for the README.
`npm run shots` writes the static screenshots `usage.png`, `velocity.png`, `routing.png` (four weeks of invented history) and `phone.png`.
`node server.mjs` serves the fake factory on port 4173 for manual poking (`/__demo/goto?scene=needs`).
