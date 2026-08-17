# /// script
# requires-python = ">=3.11"
# ///
"""Digest a Firefox/Chrome F12 console export for quality-lock debugging.

Usage: uv run scripts/parse-console-export.py <export.txt> [more files...]

Accepts the plain-text export Firefox produces via right-click in the
Console -> "Export Visible Messages To" -> File/Clipboard, or a Chrome
"Save as..." log. Prints:
  - all [qlock] lines (dedup-counted)
  - whether the script activated, patched a player, and rewrote manifests
  - manifest URLs seen (.mpd/.m3u8), so we know if requests bypass the hooks
  - errors/warnings that mention the player, media, or qlock
"""
import re
import sys
from collections import Counter
from pathlib import Path


def main(paths: list[str]) -> None:
    lines: list[str] = []
    for p in paths:
        lines += Path(p).read_text(errors="replace").splitlines()

    qlock = Counter()
    manifests = Counter()
    errors = Counter()
    for ln in lines:
        if "[qlock]" in ln:
            qlock[ln[ln.index("[qlock]"):].strip()] += 1
        for m in re.finditer(r"https?://\S+?\.(?:mpd|m3u8)\S*", ln):
            manifests[re.sub(r"\?.*", "?...", m.group(0))[:120]] += 1
        if re.search(r"(error|failed|exception)", ln, re.I) and re.search(
            r"(qlock|shaka|hls|manifest|media|video|player|drm|eme)", ln, re.I
        ):
            errors[ln.strip()[:200]] += 1

    print(f"parsed {len(lines)} lines from {len(paths)} file(s)\n")

    print("== [qlock] messages ==")
    if not qlock:
        print("  NONE — script did not run on this page (not installed/matched?)")
    for msg, n in qlock.most_common():
        print(f"  {n:>4}x  {msg}")

    active = any("active" in m for m in qlock)
    rewrote = any("removed" in m for m in qlock)
    patched = any("shaka" in m or "hls.js" in m for m in qlock)
    print("\n== verdict ==")
    print(f"  script active:        {active}")
    print(f"  player ABR patched:   {patched}")
    print(f"  manifests rewritten:  {rewrote}")
    if active and not rewrote:
        print("  -> hooks alive but no manifest passed through them:")
        print("     likely fetched from a Worker/ServiceWorker, or URLs lack .mpd/.m3u8")

    print("\n== manifest URLs seen in log ==")
    if not manifests:
        print("  none (players rarely log these; absence is not conclusive)")
    for url, n in manifests.most_common(10):
        print(f"  {n:>4}x  {url}")

    print("\n== relevant errors/warnings ==")
    if not errors:
        print("  none")
    for msg, n in errors.most_common(15):
        print(f"  {n:>4}x  {msg}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
