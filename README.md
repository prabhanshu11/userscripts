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

## Netflix — use Netflix Plus instead

quality-lock.user.js **cannot** work on Netflix: manifests travel over Netflix's
encrypted MSL protocol (not plain `.mpd`/`.m3u8`), so there is nothing to
intercept and rewrite. Additionally, Linux browsers are capped at 720p by
default — unlocking Full HD requires injecting playback profiles into the
player, not just pinning bitrate.

Use the actively-maintained [Netflix Plus](https://greasyfork.org/en/scripts/478739-netflix-plus)
userscript instead. It covers both layers quality-lock provides:

1. **Profile injection** — unlocks 1080p (and higher where supported) on
   browsers Netflix caps at 720p, by patching the player's codec/profile list.
2. **Bitrate lock** — its *"Only use best bitrate available"* menu setting
   keeps only the top stream, so the player can't downgrade (same
   quality-or-buffering trade as quality-lock).

**Install**: open the script URL in a browser with Violentmonkey, accept the
install dialog, then on netflix.com open the Violentmonkey menu → Netflix Plus
settings → enable *Only use best bitrate available*.

**Working config on Linux Firefox (verified 2026-08-29)**:

- *Only use best bitrate available*: ON
- *Always use HDR or Dolby Vision* and *Enable Dolby and HE-AAC 5.1 Audio*: **OFF**
  — Linux browsers get Widevine L3 (no HDR) and Firefox can't decode DD+;
  leaving these on yields **error E100** ("title not available to watch instantly").
- Toggles apply only on the **next page load** — go back to Netflix Home,
  `Ctrl+Shift+R`, reopen the title.
- If the script shows **struck-through** in the Violentmonkey popup, it failed
  to inject (Netflix CSP): set VM Settings → Advanced → Injection mode → Auto,
  then hard-reload.

**Verify**: Netflix's `Ctrl+Alt+Shift+D` debug overlay collides with Firefox
shortcuts (worse with Dvorak). Instead, F12 console while playing:

```js
const v = document.querySelector('video'); `${v.videoWidth}x${v.videoHeight}`
```

`1920x1080` = Full HD (may climb for ~30s after playback starts).

**Trust caveat**: Netflix Plus swaps Netflix's `cadmium-playercore.js` for a
modified copy fetched from the author's CDN (cloudmoe.com) — third-party code
running with your Netflix session. Accepted trade-off; it's the only maintained
way to get Full HD on Linux browsers (noted 2026-08-29).

## License

MIT
