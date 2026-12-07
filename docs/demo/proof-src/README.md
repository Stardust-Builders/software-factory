# Proof media source

Standalone static replicas of the Spaces connect screen ("One Connect button per app"), used as demo proof.

- `before.html`: one universal copy-paste prompt.
- `after.html`: one Connect button per app; the video drives it with a fake cursor via `setTime(ms)`.

Regenerate `../media/connect-before.png`, `connect-after.png`, `connect-after.mp4`:

```
cd docs/demo/proof-src && npm install && npm run generate
```

Needs Google Chrome installed (Playwright `channel: "chrome"`). Fonts (Geist, Newsreader) and brand logos are vendored in `fonts/` and `logos/`. The fonts are under the SIL Open Font License 1.1 (`fonts/OFL-*.txt`). The logos are trademarks of their owners and appear only to identify their apps.
