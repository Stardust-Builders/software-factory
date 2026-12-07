# Control Room demo recording

Records the README hero by driving the real, unmodified `public/` UI against a scripted fake API (`server.mjs`, `fixtures.mjs`) with Playwright and system Chrome. The only change is the brand, which reads "Stardust Software Factory" at serve time.
Proof media comes from `media/`. Run `cd docs/demo && npm install && npm run record` to write `docs/assets/demo.mp4` and `demo.gif`; add `-- --mobile` for `demo-mobile.mp4` and `demo-mobile.gif`, or `-- --render` to re-encode the last capture.
`npm run shots` writes the static screenshots `usage.png`, `velocity.png`, `routing.png` (four weeks of invented history) and `phone.png`.
`node server.mjs` serves the fake factory on port 4173 for manual poking (`/__demo/goto?scene=needs`).
