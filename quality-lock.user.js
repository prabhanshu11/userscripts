// ==UserScript==
// @name         Streaming Quality Lock (no auto-downgrade)
// @namespace    prabhanshu
// @version      1.2
// @description  Pins video playback to top quality on popular streaming sites by disabling ABR and stripping low-bitrate renditions from the manifest.
// @match        *://*.hotstar.com/*
// @match        *://hotstar.com/*
// @match        *://*.jiohotstar.com/*
// @match        *://jiohotstar.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  // Keep every rendition whose bitrate is >= KEEP_RATIO * (max bitrate in manifest).
  // 1.0 = only the single best. 0.7 = best + anything within 30% of it (safer, still HD).
  const KEEP_RATIO = 0.7;
  // Never strip below this many renditions, so playback can't become impossible.
  const MIN_KEEP = 1;

  const log = (...a) => console.log('[qlock]', ...a);

  // ---------- 1. Manifest rewriting (the hard guarantee) ----------

  function filterDash(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) return null;

    let touched = 0;
    doc.querySelectorAll('AdaptationSet').forEach((as) => {
      const mime = (as.getAttribute('mimeType') || '') +
                   (as.querySelector('Representation')?.getAttribute('mimeType') || '');
      const ct = as.getAttribute('contentType') || '';
      if (!/video/.test(mime + ct)) return; // audio/text untouched

      const reps = [...as.querySelectorAll('Representation')]
        .map((r) => ({ el: r, bw: parseInt(r.getAttribute('bandwidth') || '0', 10) }))
        .filter((r) => r.bw > 0)
        .sort((a, b) => b.bw - a.bw);
      if (reps.length <= MIN_KEEP) return;

      const cutoff = reps[0].bw * KEEP_RATIO;
      const table = [];
      reps.forEach((r, i) => {
        const drop = i >= MIN_KEEP && r.bw < cutoff;
        const res = `${r.el.getAttribute('width') || '?'}x${r.el.getAttribute('height') || '?'}`;
        table.push(`${drop ? 'DROP' : 'KEEP'} ${res} @ ${(r.bw / 1e6).toFixed(2)} Mbps`);
        if (drop) { r.el.remove(); touched++; }
      });
      log('DASH renditions:\n  ' + table.join('\n  '));
    });

    if (!touched) return null;
    log(`DASH: removed ${touched} low-bitrate Representation(s)`);
    return new XMLSerializer().serializeToString(doc);
  }

  function filterHls(text) {
    if (!/#EXT-X-STREAM-INF/.test(text)) return null; // media playlist, not master
    const lines = text.split(/\r?\n/);
    const variants = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
        const m = /BANDWIDTH=(\d+)/.exec(lines[i]);
        variants.push({ i, bw: m ? +m[1] : 0 });
      }
    }
    if (variants.length <= MIN_KEEP) return null;

    const max = Math.max(...variants.map((v) => v.bw));
    const cutoff = max * KEEP_RATIO;
    const kept = variants.slice().sort((a, b) => b.bw - a.bw)
      .filter((v, idx) => idx < MIN_KEEP || v.bw >= cutoff);
    const keptIdx = new Set(kept.map((v) => v.i));

    const drop = new Set();
    let removed = 0;
    for (const v of variants) {
      if (keptIdx.has(v.i)) continue;
      drop.add(v.i);      // the #EXT-X-STREAM-INF line
      drop.add(v.i + 1);  // its URI line
      removed++;
    }
    if (!removed) return null;
    log(`HLS: removed ${removed} low-bitrate variant(s)`);
    return lines.filter((_, i) => !drop.has(i)).join('\n');
  }

  function rewrite(url, text) {
    try {
      if (/\.mpd(\?|$)/i.test(url) || /^\s*<\?xml|<MPD/.test(text)) return filterDash(text);
      if (/\.m3u8(\?|$)/i.test(url) || /^#EXTM3U/.test(text)) return filterHls(text);
    } catch (e) { log('rewrite failed', e); }
    return null;
  }

  const origFetch = window.fetch;
  window.fetch = async function (input, init) {
    const res = await origFetch.apply(this, arguments);
    const url = (typeof input === 'string' ? input : input?.url) || '';
    if (!/\.(mpd|m3u8)(\?|$)/i.test(url)) return res;
    try {
      const text = await res.clone().text();
      const out = rewrite(url, text);
      if (!out) return res;
      return new Response(out, { status: res.status, statusText: res.statusText, headers: res.headers });
    } catch (e) { return res; }
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__qurl = u; return origOpen.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    const url = this.__qurl || '';
    if (/\.(mpd|m3u8)(\?|$)/i.test(url)) {
      this.addEventListener('readystatechange', function () {
        if (this.readyState !== 4) return;
        try {
          const raw = this.responseType === '' || this.responseType === 'text' ? this.responseText : null;
          if (!raw) return;
          const out = rewrite(url, raw);
          if (!out) return;
          Object.defineProperty(this, 'responseText', { value: out, configurable: true });
          Object.defineProperty(this, 'response', { value: out, configurable: true });
        } catch (e) {}
      });
    }
    return origSend.apply(this, arguments);
  };

  // ---------- 2. Disable ABR on the player itself (belt & braces) ----------

  setInterval(() => {
    // Shaka Player
    try {
      const s = window.shaka;
      if (s && s.Player && !s.Player.__qpatched) {
        const cfg = s.Player.prototype.configure;
        s.Player.prototype.configure = function (...a) {
          const r = cfg.apply(this, a);
          try { cfg.call(this, { abr: { enabled: false } }); } catch (e) {}
          return r;
        };
        s.Player.__qpatched = true;
        log('shaka ABR disabled');
      }
    } catch (e) {}

    // hls.js — force top level
    try {
      const H = window.Hls;
      if (H && H.__qpatched !== true) {
        H.__qpatched = true;
        const OrigAttach = H.prototype.attachMedia;
        H.prototype.attachMedia = function (...a) {
          const r = OrigAttach.apply(this, a);
          try {
            this.autoLevelCapping = -1;
            this.on(H.Events.MANIFEST_PARSED, () => { this.currentLevel = this.levels.length - 1; });
          } catch (e) {}
          return r;
        };
        log('hls.js pinned to top level');
      }
    } catch (e) {}
  }, 1000);

  log('active — KEEP_RATIO=' + KEEP_RATIO);
})();
