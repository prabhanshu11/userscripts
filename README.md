# userscripts

Browser userscripts (Violentmonkey / Tampermonkey).

## quality-lock.user.js

Stops popular streaming sites from silently downgrading your video quality when
your connection dips. You get top quality or buffering — never a blur.

**How it works** (two layers):

1. **Manifest surgery** — intercepts `fetch`/`XMLHttpRequest` at document-start
   and strips low-bitrate video renditions from DASH (`.mpd`) and HLS (`.m3u8`)
   manifests before the player ever sees them. The player *can't* downgrade to
   a rendition it doesn't know exists.
2. **Player ABR disable** — if the site uses Shaka Player or hls.js, adaptive
   bitrate switching is disabled / pinned to the top level as belt-and-braces.

**Tuning** — top of the script:

- `KEEP_RATIO` (default `0.7`): keep renditions within 30% of the max bitrate.
  Set `1.0` for "only the single best".
- `MIN_KEEP` (default `1`): never strip below this many renditions.

**Install**: Violentmonkey dashboard → create new script → paste → save.
Adjust the `@match` lines for the sites you use.

**Debugging**: the script logs to the console with a `[qlock]` prefix.
`scripts/parse-console-export.py` digests a full F12 console export into a
short diagnostic summary.

## License

MIT
