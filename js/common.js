/* Canopy — shared helpers: theme, icons, silhouettes, tags, topo, spectrogram engine, scene drawing.
   Loaded in <head> so the theme is set before first paint. */
(function () {
  const C = (window.Canopy = {});

  /* ---------- seeded random ---------- */
  C.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  C.gauss = (r) => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

  /* ---------- theme ---------- */
  (function () {
    let t = null;
    try { t = localStorage.getItem('canopy-theme'); } catch (e) {}
    if (!t) t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = t;
  })();
  C.theme = () => document.documentElement.dataset.theme;
  C.setTheme = (t) => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('canopy-theme', t); } catch (e) {}
    document.dispatchEvent(new CustomEvent('canopy:theme', { detail: t }));
  };
  C.toggleTheme = () => C.setTheme(C.theme() === 'dark' ? 'light' : 'dark');
  C.cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  C.hexRgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  C.themeButton = () =>
    `<button class="theme-toggle" type="button" data-theme-toggle>${C.icon('moon')}<span class="lbl">Night mode</span></button>`;
  document.addEventListener('click', (e) => { if (e.target.closest('[data-theme-toggle]')) C.toggleTheme(); });

  /* ---------- thin-line icons (slightly irregular, hand-inked) ---------- */
  const I = {
    dashboard: '<path d="M3.2 3.4h5.9l-.1 5.7H3.3zM11 3.3h5.8v3.6l-5.7.1zM11.1 8.9l5.7-.1v7.9H11zM3.3 11.1h5.8l-.1 5.6H3.2z"/>',
    mic: '<path d="M10 2.8c1.5 0 2.5 1.1 2.5 2.6v4.1c0 1.5-1 2.6-2.5 2.6S7.5 11 7.5 9.5V5.4C7.5 3.9 8.5 2.8 10 2.8z"/><path d="M4.9 9.2c.1 2.9 2.2 5 5.1 5s5-2.1 5.1-5M10 14.3v2.9M7.3 17.3h5.4"/>',
    camera: '<path d="M2.8 6.2h3l1.3-2.1h5.8l1.3 2.1h3l-.1 9.6H2.9z"/><circle cx="10" cy="10.9" r="3"/>',
    cluster: '<circle cx="5.6" cy="6.6" r="1.2"/><circle cx="8.8" cy="4.8" r="1"/><circle cx="8.3" cy="8.7" r="1.1"/><path d="M11.6 11.1c1.7-1.4 4.5-1 5.2 1 .8 2.1-1 4.2-3.4 4.1-2.5-.1-3.7-3.4-1.8-5.1z" stroke-dasharray="1.7 1.5"/>',
    queue: '<path d="M7.2 5.1h9.6M7.2 10h9.4M7.3 14.9h6.6"/><path d="M3.4 4.3l.9-.6v2.7M3.2 9.1c.4-.6 1.6-.5 1.6.3 0 .6-1.6 1.3-1.6 1.9h1.7M3.2 14.1c.5-.5 1.6-.4 1.6.3s-.8.7-.8.7.9 0 .9.8-1.3.9-1.8.4"/>',
    atlas: '<path d="M3 4.3c2.3-.7 4.6-.5 7 .9 2.4-1.4 4.7-1.6 7-.9v11.4c-2.3-.7-4.6-.5-7 .9-2.4-1.4-4.7-1.6-7-.9z"/><path d="M10 5.3v11.2"/>',
    report: '<path d="M5 2.9h7.2l3 3v11.2H5z"/><path d="M12 3v3.1h3.1M7.4 10h5.3M7.4 12.7h5.3M7.4 7.4h2.6"/>',
    search: '<circle cx="8.6" cy="8.5" r="5"/><path d="M12.3 12.3l4.5 4.6"/>',
    calendar: '<path d="M3.3 5h13.4v11.7H3.3z"/><path d="M3.4 8.4h13.2M6.8 3.2v3.3M13.2 3.2v3.3"/>',
    play: '<path d="M6.4 4.2l9.3 5.8-9.3 5.8z"/>',
    pause: '<path d="M7.1 4.5v11M12.9 4.5v11"/>',
    zoomIn: '<circle cx="8.6" cy="8.5" r="5"/><path d="M12.3 12.3l4.5 4.6M6.4 8.5h4.4M8.6 6.3v4.4"/>',
    zoomOut: '<circle cx="8.6" cy="8.5" r="5"/><path d="M12.3 12.3l4.5 4.6M6.4 8.5h4.4"/>',
    link: '<path d="M8.4 11.6l3.2-3.2"/><path d="M9.6 6.3l1.5-1.5c1.4-1.4 3.4-1.4 4.6-.2 1.2 1.2 1.2 3.2-.2 4.6l-1.5 1.5M10.4 13.7l-1.5 1.5c-1.4 1.4-3.4 1.4-4.6.2-1.2-1.2-1.2-3.2.2-4.6l1.5-1.5"/>',
    close: '<path d="M5 5.1l10 9.9M15 5L5.1 15"/>',
    flag: '<path d="M4.5 17.3V3.2M4.6 3.6c3.4-1.4 5.6 1.4 9.6.1l-1.4 4.4 1.4 3.7c-4 1.3-6.2-1.5-9.6-.1"/>',
    moon: '<path d="M15.6 12.4A6.4 6.4 0 0 1 7.5 4.3a6.4 6.4 0 1 0 8.1 8.1z"/>',
    sync: '<path d="M15.8 8.2A6 6 0 0 0 4.6 7M4.2 11.8A6 6 0 0 0 15.4 13"/><path d="M4.3 3.9l.3 3.2 3.1-.4M15.7 16.1l-.3-3.2-3.1.4"/>',
    download: '<path d="M10 3v9.3M6.4 8.9l3.6 3.6 3.6-3.6M3.6 14.2v2.6h12.8v-2.6"/>',
    upload: '<path d="M10 12.6V3.4M6.4 6.9L10 3.3l3.6 3.6M3.6 14.2v2.6h12.8v-2.6"/>',
    keyboard: '<path d="M2.6 5.4h14.8v9.4H2.6z"/><path d="M5.2 8.2h.1M7.9 8.2H8M10.6 8.2h.1M13.3 8.2h.1M6.5 11.8h7"/>',
    arrow: '<path d="M3.5 10h12.4M11.8 5.9l4.1 4.1-4.1 4.1"/>',
    left: '<path d="M12.5 4.5L7 10l5.5 5.5"/>',
    right: '<path d="M7.5 4.5L13 10l-5.5 5.5"/>',
    pin: '<path d="M10 17.2s5-4.8 5-8.8a5 5 0 0 0-10 0c0 4 5 8.8 5 8.8z"/><circle cx="10" cy="8.4" r="1.8"/>',
    note: '<path d="M4 16.4l.7-3.1 9-9c.7-.7 1.7-.7 2.3 0 .6.6.6 1.6 0 2.3l-9 9z"/>',
    eyeoff: '<path d="M3 10c1.8-3 4.2-4.5 7-4.5s5.2 1.5 7 4.5c-1.8 3-4.2 4.5-7 4.5S4.8 13 3 10z"/><path d="M4 16L16 4"/>',
  };
  C.icon = (n, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 20 20" aria-hidden="true">${I[n] || ''}</svg>`;

  /* ---------- species silhouettes (small ink) ---------- */
  const S = {
    bird: '<ellipse cx="15.5" cy="10.6" rx="6.4" ry="4" transform="rotate(-16 15.5 10.6)"/><circle cx="9.9" cy="7.5" r="2.8"/><path d="M7.4 7.1L4 8l3.5.6z"/><path d="M20.3 12.1l7.4 3.3-.5 1.2-8.2-2.5z"/><path d="M14 14.1l-.7 4.4h.9l.6-4.2zM16.4 14l.3 4.4h.9l-.3-4.5z"/>',
    frog: '<ellipse cx="14.5" cy="12" rx="7.2" ry="4.4"/><ellipse cx="21.2" cy="9.6" rx="4" ry="3"/><circle cx="21.6" cy="7.1" r="1.6"/><path d="M8.5 12.6c-3.2.3-5 2.4-5.8 4.6h5.5l2.4-2.6zM18.4 14.6l.8 3h3.6l-.3-.9-2.5-.2-.6-2.4z"/>',
    bovid: '<path d="M5.2 8.4c2.4-1.5 8.6-1.8 13.6-1.3l3.4-2.1 3 .2 2 2.5-.9 1.4-2.4-.3-1.3 2.4c-.4 1.6-1.4 2.4-2.4 2.7l-.4 4.9h-1.3l-.3-4.4c-2.2.2-4.7.2-6.9 0l-1 4.4H9l-.2-4.6C7.1 12.6 6.3 11.6 6 10.4l-1.6 2.6-.4-.4z"/><path d="M23.3 5c.5-1.7 1.8-2.7 3.4-3-.9.7-1.6 1.7-2 3z"/>',
    deer: '<path d="M5.6 9c2.4-1.3 8.2-1.6 12.8-1.1l3.2-2.4 2.7.3 2 2.4-.9 1.3-2.3-.3-1.6 2.6c-.4 1.4-1.2 2.1-2.2 2.4l-.4 4.6h-1.2l-.3-4.2c-2.1.2-4.5.2-6.6 0l-.9 4.2H8.8l-.2-4.4C7.2 13 6.6 12 6.3 10.8L5 12.4l-.4-.3z"/><path d="M22.3 5.6l-.8-3.6M21.9 3.8l-1.8-1.6M22.8 5.4l2.2-3.3M24.2 3.3l1.6-.3" stroke="currentColor" stroke-width=".9" fill="none"/>',
    cat: '<path d="M4 10.8c3-1.6 10.5-1.9 15-1.3l2.6-2.2 1.2 1.2 1.6-.9.9 2.5-1 1.4-2.3.6c-.6 1-1.5 1.6-2.6 1.8l-.5 3.7h-1.1l-.4-3.3c-2.6.2-5.2.2-7.6-.1l-.9 3.4H7.8l-.2-3.7C6 13.4 4.9 12.4 4 10.8z"/><path d="M4.4 11.3C2.6 11.6 1.4 13 1.6 15.2" stroke="currentColor" stroke-width="1" fill="none" stroke-linecap="round"/>',
    insect: '<ellipse cx="15" cy="11.5" rx="7" ry="2.6"/><circle cx="23" cy="10.4" r="1.8"/><path d="M24 9.2c2.2-3.6 4.6-5.4 7-6M9.6 12.6l-4.8 4.6M13 13.4l-.8 4.4M17 13.4l1.6 4M10.2 10.2C7.6 6 6 5.2 3.6 5" stroke="currentColor" stroke-width=".8" fill="none"/>',
    noise: '<path d="M2 10.5c1.3-3.5 2.4 3.6 3.7 0s2.4-6.4 3.7-1.8 2.4 5.2 3.7 1.1 2.4-3.2 3.7-.4 2.4 3.8 3.7 1 2.4-1.8 3.7-.2 2.4 1.2 3.7.3"/>',
  };
  C.sil = (k, cls = '') => `<svg class="sil ${k === 'noise' ? 'sil--noise' : ''} ${cls}" viewBox="0 0 32 20" aria-hidden="true">${S[k] || S.bird}</svg>`;

  /* ---------- status tags & confidence ---------- */
  C.STATUS = { known: 'Known', unknown: 'Possible unknown', ambiguous: 'Ambiguous', noise: 'Noise' };
  C.tag = (s) => `<span class="tag tag--${s}"><i></i>${C.STATUS[s]}</span>`;
  C.lowq = () => `<span class="tag tag--lowq"><i></i>Low quality</span>`;
  C.conf = (v, s = 'known', wide = false) =>
    `<span class="conf conf--${s}${wide ? ' conf--wide' : ''}" title="Confidence ${v.toFixed(2)}"><span class="conf__n">${v.toFixed(2)}</span><span class="conf__bar"><span style="width:${Math.round(v * 100)}%"></span></span></span>`;
  C.esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- toast ---------- */
  let toastEl, toastT;
  C.toast = (msg, action) => {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.innerHTML = `<span>${msg}</span>` + (action ? `<button type="button">${action.label}</button>` : '');
    if (action) toastEl.querySelector('button').onclick = () => { action.fn(); toastEl.classList.remove('show'); };
    toastEl.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 4200);
  };

  /* ---------- topographic contour texture (needs d3) ---------- */
  C.topo = (svg, seed = 7, opts = {}) => {
    if (!window.d3 || !svg) return;
    const W = opts.w || 400, H = opts.h || 300, gw = 100, gh = Math.round(gw * H / W);
    const r = C.rng(seed), bumps = [];
    for (let i = 0; i < (opts.n || 7); i++) bumps.push([r() * gw, r() * gh, 8 + r() * 22, (r() > .25 ? 1 : -.5) * (40 + r() * 80)]);
    const v = new Float64Array(gw * gh);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      let h = 0; for (const [bx, by, s, a] of bumps) h += a * Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (2 * s * s));
      v[y * gw + x] = h + 6 * Math.sin(x * .13 + y * .07);
    }
    const ext = d3.extent(v), th = d3.range(ext[0], ext[1], (ext[1] - ext[0]) / (opts.levels || 16));
    const path = d3.geoPath(d3.geoIdentity().scale(W / gw));
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    svg.innerHTML = d3.contours().size([gw, gh]).thresholds(th)(v)
      .filter((c) => c.coordinates.length).map((c, i) => `<path d="${path(c)}" fill="none" stroke="currentColor" stroke-width="${i % 5 === 0 ? 1.1 : .6}" vector-effect="non-scaling-stroke"/>`).join('');
  };

  /* ==========================================================================
     SPECTROGRAM ENGINE
     A recording = { duration (s), fmax (kHz), seed, events[], noise[] }.
     Events become syllables (time–frequency contours) that are rasterised,
     and the same syllables drive Web Audio playback, so sound and picture agree.
     ========================================================================== */
  const GEN = {
    laugh(ev, r, out) { // rising-falling chevrons in a rapid series
      let t = ev.t0;
      while (t < ev.t1 - .12) {
        const d = .11 + r() * .07, span = ev.f1 - ev.f0;
        const top = ev.f1 - r() * .25 * span, bot = ev.f0 + r() * .2 * span;
        out.push({ ev, t0: t, t1: t + d, pts: [[0, bot + (top - bot) * .55], [.3, top], [1, bot]], amp: .75 + r() * .25, bw: .085, harm: [[2, .22]] });
        t += d + .045 + r() * .09;
        if (r() < .12) t += .25;
      }
    },
    whistle(ev, r, out) { // rambling, wandering whistles
      let t = ev.t0;
      while (t < ev.t1 - .3) {
        const d = .32 + r() * .5, n = 5, pts = [];
        for (let i = 0; i < n; i++) pts.push([i / (n - 1), ev.f0 + (.15 + r() * .75) * (ev.f1 - ev.f0)]);
        out.push({ ev, t0: t, t1: t + d, pts, amp: .8 + r() * .2, bw: .07, harm: [[2, .18]] });
        t += d + .12 + r() * .3;
      }
    },
    trill(ev, r, out) { // descending sweet phrases of quick notes
      let t = ev.t0;
      while (t < ev.t1 - .2) {
        const notes = 6 + Math.floor(r() * 5); let f = ev.f1 - r() * .3;
        for (let i = 0; i < notes && t < ev.t1; i++) {
          const d = .05 + r() * .03;
          out.push({ ev, t0: t, t1: t + d, pts: [[0, f + .25], [1, f - .35]], amp: .65 + r() * .25, bw: .09, harm: [] });
          f -= (ev.f1 - ev.f0) / (notes + 1); t += d + .025;
        }
        t += .25 + r() * .35;
      }
    },
    pipit(ev, r, out) { // short buzzy notes
      let t = ev.t0;
      while (t < ev.t1 - .1) {
        const d = .12 + r() * .06, pts = [], base = ev.f0 + r() * .4 * (ev.f1 - ev.f0);
        for (let i = 0; i <= 8; i++) pts.push([i / 8, base + (i % 2 ? .55 : 0) * (ev.f1 - ev.f0) * (.6 + r() * .4)]);
        out.push({ ev, t0: t, t1: t + d, pts, amp: .6 + r() * .2, bw: .11, harm: [] });
        t += d + .16 + r() * .15;
      }
    },
    frog(ev, r, out) { // bush frog: metallic 'tink' pulses in groups
      let t = ev.t0;
      while (t < ev.t1 - .3) {
        const n = 3 + Math.floor(r() * 4), fc = ev.f0 + (.3 + r() * .4) * (ev.f1 - ev.f0);
        for (let i = 0; i < n; i++) {
          const d = .028;
          out.push({ ev, t0: t, t1: t + d, pts: [[0, fc + .25], [1, fc - .15]], amp: .95, bw: .22, harm: [[2, .3]] });
          t += .11 + r() * .03;
        }
        t += .6 + r() * .7;
      }
    },
    sholakili(ev, r, out) { // short scratchy phrases, wide range
      let t = ev.t0;
      while (t < ev.t1 - .2) {
        const k = 3 + Math.floor(r() * 4);
        for (let i = 0; i < k; i++) {
          const d = .07 + r() * .08, a = ev.f0 + r() * (ev.f1 - ev.f0), b = ev.f0 + r() * (ev.f1 - ev.f0);
          out.push({ ev, t0: t, t1: t + d, pts: [[0, a], [1, b]], amp: .7, bw: .08, harm: [] });
          t += d + .03;
        }
        t += .5 + r() * .5;
      }
    },
  };

  const Spec = (C.Spec = {});
  Spec.syllables = (rec) => {
    if (rec._syl) return rec._syl;
    const r = C.rng(rec.seed || 1), out = [];
    (rec.events || []).forEach((ev) => GEN[ev.kind] && GEN[ev.kind](ev, r, out));
    return (rec._syl = out);
  };
  const interp = (pts, u) => {
    for (let i = 1; i < pts.length; i++) if (u <= pts[i][0]) {
      const [u0, f0] = pts[i - 1], [u1, f1] = pts[i], k = (u - u0) / (u1 - u0 || 1);
      const s = k * k * (3 - 2 * k); return f0 + (f1 - f0) * s;
    }
    return pts[pts.length - 1][1];
  };

  /* raster intensity field W×H (H rows: top = fmax) */
  Spec.field = (rec, W, H, opts = {}) => {
    const I = new Float32Array(W * H), r = C.rng((rec.seed || 1) * 31 + 5), dur = rec.duration, fmax = rec.fmax;
    const tx = (t) => t / dur * W, fy = (f) => (1 - f / fmax) * H;
    const floor = opts.denoise ? .55 : 1;
    for (let y = 0; y < H; y++) {
      const f = (1 - y / H) * fmax, base = (.035 + .11 * Math.exp(-f / .7)) * floor;
      for (let x = 0; x < W; x++) I[y * W + x] = base + r() * .05 * floor;
    }
    if (!opts.denoise) (rec.noise || []).forEach((n) => {
      const x0 = Math.max(0, Math.floor(tx(n.t0))), x1 = Math.min(W, Math.ceil(tx(n.t1)));
      const y0 = Math.max(0, Math.floor(fy(n.f1))), y1 = Math.min(H, Math.ceil(fy(n.f0)));
      for (let x = x0; x < x1; x++) {
        const t = x / W * dur;
        if (n.kind === 'rain') {
          const drops = r() < .55 ? 1 + Math.floor(r() * 2) : 0;
          for (let y = y0; y < y1; y++) I[y * W + x] += .1 + r() * .12;
          for (let k = 0; k < drops; k++) {
            const a = .25 + r() * .45, ya = y0 + Math.floor(r() * (y1 - y0) * .5);
            for (let y = ya; y < y1; y++) I[y * W + x] += a * (.4 + .6 * (y - ya) / (y1 - ya + 1));
          }
        } else if (n.kind === 'wind') {
          const m = .55 + .45 * Math.sin(t * 1.7) * Math.sin(t * .63 + 1);
          for (let y = y0; y < y1; y++) { const f = (1 - y / H) * fmax; I[y * W + x] += .75 * m * Math.exp(-f / .45) * (.7 + r() * .6); }
        } else if (n.kind === 'insect') {
          const pulse = .65 + .35 * Math.sin(t * 2 * Math.PI * 23);
          for (let y = y0; y < y1; y++) {
            const u = (y - y0) / (y1 - y0), edge = Math.sin(Math.PI * u);
            I[y * W + x] += .32 * pulse * edge * (.6 + r() * .8);
          }
        } else if (n.kind === 'vehicle') {
          const k = (t - n.t0) / (n.t1 - n.t0), env = Math.sin(Math.PI * Math.min(1, k)), fb = .16 + .07 * k;
          for (let h = 1; h <= 9; h++) {
            const yc = fy(fb * h); if (yc < y0 || yc > y1) continue;
            for (let dy = -2; dy <= 2; dy++) { const y = Math.round(yc + dy); if (y >= 0 && y < H) I[y * W + x] += .5 * env / Math.sqrt(h) * Math.exp(-dy * dy / 2); }
          }
          for (let y = y0; y < y1; y++) { const f = (1 - y / H) * fmax; I[y * W + x] += .35 * env * Math.exp(-f / .5) * r(); }
        } else if (n.kind === 'hum') {
          for (let h = 1; h <= 6; h++) { const y = Math.round(fy(.05 * h * 3)); if (y >= 0 && y < H) I[y * W + x] += .3; }
        }
      }
    });
    Spec.syllables(rec).forEach((s) => {
      const x0 = Math.max(0, Math.floor(tx(s.t0))), x1 = Math.min(W - 1, Math.ceil(tx(s.t1)));
      const harms = [[1, 1], ...s.harm];
      const gain = opts.only && s.ev !== opts.only ? .0 : 1;
      if (!gain) return;
      for (let x = x0; x <= x1; x++) {
        const u = Math.min(1, Math.max(0, (x / W * dur - s.t0) / (s.t1 - s.t0)));
        const fc = interp(s.pts, u), env = Math.pow(Math.sin(Math.PI * Math.max(.04, Math.min(.96, u))), .6);
        for (const [h, a] of harms) {
          const fh = fc * h; if (fh >= fmax) continue;
          const yc = fy(fh), sig = Math.max(.9, s.bw * Math.sqrt(h) / fmax * H);
          const ya = Math.max(0, Math.floor(yc - 3 * sig)), yb = Math.min(H - 1, Math.ceil(yc + 3 * sig));
          for (let y = ya; y <= yb; y++) I[y * W + x] += s.amp * a * env * Math.exp(-.5 * ((y - yc) / sig) ** 2);
        }
      }
    });
    return I;
  };

  /* draw into a canvas. mode: 'paper' (themed) | 'overlay' (white on transparent) */
  Spec.draw = (canvas, rec, opts = {}) => {
    const cssW = opts.width || canvas.clientWidth || 600, cssH = opts.height || canvas.clientHeight || 200;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(60, Math.round(cssW * (opts.res || .5))), H = Math.max(40, Math.round(cssH * (opts.res || .5)));
    const I = Spec.field(rec, W, H, opts);
    const off = document.createElement('canvas'); off.width = W; off.height = H;
    const octx = off.getContext('2d'), img = octx.createImageData(W, H), d = img.data;
    const bg = C.hexRgb(opts.bg || C.cssVar('--spec-bg') || '#F5F6F8'), ink = C.hexRgb(opts.ink || C.cssVar('--spec-ink') || '#111827');
    const gain = opts.gain || 2.1;
    for (let i = 0; i < W * H; i++) {
      const v = Math.min(1, 1 - Math.exp(-I[i] * gain)), p = i * 4;
      if (opts.mode === 'overlay') { d[p] = 244; d[p + 1] = 241; d[p + 2] = 234; d[p + 3] = Math.round(Math.max(0, v - .1) * 290); }
      else { const k = Math.pow(v, .85); d[p] = bg[0] + (ink[0] - bg[0]) * k; d[p + 1] = bg[1] + (ink[1] - bg[1]) * k; d[p + 2] = bg[2] + (ink[2] - bg[2]) * k; d[p + 3] = 255; }
    }
    octx.putImageData(img, 0, 0);
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    canvas.style.height = cssH + 'px';
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
    return I;
  };

  /* waveform from column energy */
  Spec.wave = (canvas, rec, opts = {}) => {
    const cssW = opts.width || canvas.clientWidth, cssH = canvas.clientHeight || 40;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    const W = Math.round(cssW / 2), H = 48, I = Spec.field(rec, W, H, opts);
    const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr); ctx.clearRect(0, 0, cssW, cssH);
    const r = C.rng(rec.seed * 7 + 3);
    ctx.strokeStyle = C.cssVar('--ink-2'); ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x < W; x++) {
      let e = 0; for (let y = 0; y < H; y++) e += I[y * W + x];
      const a = Math.min(1, Math.max(.02, (e / H - .05) * 2.6)) * (.55 + .45 * r());
      const px = x * 2 + .5, h = a * (cssH / 2 - 2);
      ctx.moveTo(px, cssH / 2 - h); ctx.lineTo(px, cssH / 2 + h);
    }
    ctx.stroke();
    ctx.strokeStyle = C.cssVar('--rule-mid'); ctx.beginPath(); ctx.moveTo(0, cssH / 2); ctx.lineTo(cssW, cssH / 2); ctx.stroke();
  };

  /* Web Audio playback of the syllables (calls only; noise is silent by design) */
  let actx = null;
  Spec.play = (rec, from = 0) => {
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return { stop() {} }; }
    if (actx.state === 'suspended') actx.resume();
    const t0 = actx.currentTime + .05, nodes = [], master = actx.createGain();
    master.gain.value = .05; master.connect(actx.destination);
    Spec.syllables(rec).forEach((s) => {
      if (s.t0 < from) return;
      const st = t0 + (s.t0 - from), dur = s.t1 - s.t0;
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine';
      s.pts.forEach(([u, f], i) => { const tt = st + u * dur; i === 0 ? o.frequency.setValueAtTime(f * 1000, tt) : o.frequency.linearRampToValueAtTime(f * 1000, tt); });
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(s.amp, st + Math.min(.015, dur / 3)); g.gain.linearRampToValueAtTime(0, st + dur);
      o.connect(g).connect(master); o.start(st); o.stop(st + dur + .03); nodes.push(o);
    });
    return { ctx: actx, start: t0, from, stop() { nodes.forEach((n) => { try { n.stop(); } catch (e) {} }); master.disconnect(); } };
  };

  /* ==========================================================================
     SCENES — camera-trap frames and auth photographs, drawn as SVG
     ========================================================================== */
  const ridge = (r, w, yb, amp, f1, f2) => {
    const p1 = r() * 6, p2 = r() * 6, pts = [];
    for (let x = 0; x <= w; x += w / 60) pts.push([x, yb - amp * (.55 * Math.sin(x * f1 + p1) + .3 * Math.sin(x * f2 + p2) + .15 * Math.sin(x * f2 * 2.7 + p1))]);
    return pts;
  };
  const ridgePath = (pts, w, h) => 'M0 ' + h + ' L' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L') + ` L${w} ${h} Z`;
  const clump = (r, cx, cy, s, fill, n = 9) => {
    let o = '';
    for (let i = 0; i < n; i++) o += `<circle cx="${(cx + (r() - .5) * s * 2.4).toFixed(1)}" cy="${(cy + (r() - .5) * s * .9).toFixed(1)}" r="${(s * (.35 + r() * .45)).toFixed(1)}" fill="${fill}"/>`;
    return o;
  };

  /* simple quadruped, bird, cat drawn from primitives */
  function animal(kind, x, y, w, h, fill, opts = {}) {
    const dir = opts.dir || 1, cx = x + w / 2;
    const L = w * .78, bodyH = h * .42, leg = h * .36, by = y + h - leg - bodyH / 2;
    const X = (dx) => cx + dir * dx;
    let s = '';
    if (kind === 'bird') {
      const bx = cx, byy = y + h * .58;
      s += `<ellipse cx="${bx}" cy="${byy}" rx="${w * .32}" ry="${h * .24}" transform="rotate(${-14 * dir} ${bx} ${byy})" fill="${fill}"/>`;
      s += `<circle cx="${X(w * .3)}" cy="${y + h * .36}" r="${h * .15}" fill="${fill}"/>`;
      s += `<path d="M${X(w * .42)} ${y + h * .33} L${X(w * .56)} ${y + h * .38} L${X(w * .42)} ${y + h * .41}Z" fill="${fill}"/>`;
      s += `<path d="M${X(-w * .26)} ${byy} L${X(-w * .5)} ${byy + h * .14} L${X(-w * .46)} ${byy + h * .2} L${X(-w * .2)} ${byy + h * .12}Z" fill="${fill}"/>`;
      s += `<path d="M${X(-w * .02)} ${byy + h * .2} l${-dir * 2} ${h * .22} M${X(w * .1)} ${byy + h * .2} l0 ${h * .22}" stroke="${fill}" stroke-width="1.2"/>`;
      return s;
    }
    if (kind === 'cat') {
      const cy2 = y + h * .52;
      s += `<ellipse cx="${cx}" cy="${cy2}" rx="${w * .36}" ry="${h * .17}" fill="${fill}"/>`;
      s += `<circle cx="${X(w * .4)}" cy="${cy2 - h * .1}" r="${h * .14}" fill="${fill}"/>`;
      s += `<path d="M${X(w * .35)} ${cy2 - h * .22} l${dir * 3} ${-h * .08} l${dir * 3} ${h * .06}Z" fill="${fill}"/>`;
      [-.26, -.14, .18, .28].forEach((k) => (s += `<rect x="${X(w * k) - w * .025}" y="${cy2}" width="${w * .05}" height="${h * .38}" fill="${fill}"/>`));
      s += `<path d="M${X(-w * .34)} ${cy2 - 2} C${X(-w * .52)} ${cy2 + h * .1} ${X(-w * .52)} ${cy2 + h * .38} ${X(-w * .42)} ${cy2 + h * .42}" stroke="${fill}" stroke-width="${h * .05}" fill="none" stroke-linecap="round"/>`;
      if (opts.spots) for (let i = 0; i < 16; i++) s += `<circle cx="${cx + (Math.sin(i * 2.1) * w * .3)}" cy="${cy2 + Math.cos(i * 1.7) * h * .1}" r="1.2" fill="${opts.spots}"/>`;
      return s;
    }
    // quadruped
    s += `<ellipse cx="${cx}" cy="${by}" rx="${L / 2}" ry="${bodyH / 2}" fill="${fill}"/>`;
    if (opts.hump) s += `<ellipse cx="${X(L * .2)}" cy="${by - bodyH * .36}" rx="${L * .26}" ry="${bodyH * .42}" fill="${fill}"/>`;
    const lw = opts.stout ? 1.5 : 1; [-.36, -.26, .24, .34].forEach((k) => (s += `<path d="M${X(L * k) - L * .035 * lw} ${by} L${X(L * k) + L * .035 * lw} ${by} L${X(L * k) + L * .022 * lw} ${y + h} L${X(L * k) - L * .022 * lw} ${y + h}Z" fill="${fill}"/>`));
    const drop = opts.headLow ? bodyH * .55 : 0, nx = X(L * .62), ny = by - bodyH * .55 + drop;
    s += `<path d="M${X(L * .28)} ${by - bodyH * (opts.headLow ? .62 : .45)} L${nx} ${ny - bodyH * .25} L${X(L * .68)} ${ny + bodyH * .3} L${X(L * .3)} ${by + bodyH * .3}Z" fill="${fill}"/>`;
    const hx = X(L * .7), hy = ny + bodyH * .12;
    s += `<ellipse cx="${hx}" cy="${hy}" rx="${L * .12}" ry="${bodyH * .26}" transform="rotate(${32 * dir} ${hx} ${hy})" fill="${fill}"/>`;
    if (opts.horns === 'gaur') s += `<path d="M${X(L * .66)} ${hy - bodyH * .22} q${dir * -L * .02} ${-bodyH * .35} ${dir * L * .1} ${-bodyH * .4}" stroke="${fill}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
    if (opts.horns === 'tahr') s += `<path d="M${X(L * .66)} ${hy - bodyH * .2} q${dir * -L * .05} ${-bodyH * .4} ${dir * -L * .16} ${-bodyH * .25}" stroke="${fill}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    if (opts.horns === 'antler') s += `<path d="M${X(L * .66)} ${hy - bodyH * .2} l${dir * -L * .05} ${-bodyH * .7} m${dir * L * .01} ${bodyH * .3} l${dir * -L * .08} ${-bodyH * .2} m${dir * L * .05} ${-bodyH * .25} l${dir * L * .06} ${-bodyH * .22}" stroke="${fill}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
    s += `<path d="M${X(-L * .49)} ${by - bodyH * .2} q${dir * -L * .06} ${bodyH * .3} ${dir * -L * .03} ${bodyH * .7}" stroke="${fill}" stroke-width="1.5" fill="none"/>`;
    if (opts.eyes) s += `<circle cx="${X(L * .74)}" cy="${hy - bodyH * .08}" r="${Math.max(1.4, L * .014)}" fill="${opts.eyes}"/>`;
    if (opts.socks) [-.36, -.26, .24, .34].forEach((k) => (s += `<rect x="${X(L * k) - L * .022 * lw}" y="${y + h - leg * .38}" width="${L * .044 * lw}" height="${leg * .38}" fill="${opts.socks}"/>`));
    return s;
  }
  C.animal = animal;

  /* camera-trap frame (320×200) */
  C.frameSVG = (f, uid) => {
    const r = C.rng(f.seed || 3), W = 320, H = 200, id = 'f' + (uid || Math.floor(r() * 1e6));
    const ir = f.scene === 'ir';
    let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${C.esc(f.alt || 'Camera-trap frame')}">`;
    s += `<defs>
      <filter id="${id}g" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${ir ? 1.1 : .9}" numOctaves="2" seed="${f.seed || 2}"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 ${ir ? .5 : .22} 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
      <filter id="${id}b"><feGaussianBlur stdDeviation="${f.blur ? 2.6 : 0}"/></filter>
      <filter id="${id}m" x="-20%" y="-100%" width="140%" height="300%"><feGaussianBlur stdDeviation="6"/></filter>
      <radialGradient id="${id}v" cx="50%" cy="48%" r="70%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="${ir ? .75 : .32}"/></radialGradient>
      <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ir ? '#1a1d1a' : f.scene === 'dawn' ? '#d8dad2' : '#cfd3c9'}"/><stop offset="1" stop-color="${ir ? '#2c302c' : '#b9bfb2'}"/></linearGradient>
    </defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${id}s)"/>`;
    const pal = ir ? ['#3b403b', '#555b54', '#757c73', '#9ca398'] : ['#a5ac9f', '#8a9384', '#707a6c', '#59634f'];
    s += `<path d="${ridgePath(ridge(r, W, 92, 14, .02, .05), W, H)}" fill="${pal[0]}"/>`;
    s += `<path d="${ridgePath(ridge(r, W, 118, 12, .025, .07), W, H)}" fill="${pal[1]}"/>`;
    for (let i = 0; i < 4; i++) s += clump(r, r() * W, 104 + r() * 14, 9 + r() * 6, ir ? '#6c736a' : '#4e5a4b', 10);
    if (f.scene === 'dawn') s += `<rect x="-20" y="88" width="360" height="36" fill="#eef0ea" opacity=".45" filter="url(#${id}m)"/>`;
    s += `<path d="${ridgePath(ridge(r, W, 150, 6, .03, .09), W, H)}" fill="${pal[2]}"/>`;
    // grass blades
    let g = '';
    for (let i = 0; i < 160; i++) { const x = r() * W, yb = 150 + r() * 40, hh = 5 + r() * 12; g += `M${x.toFixed(1)} ${yb.toFixed(1)} q${(r() - .5) * 4} ${-hh / 2} ${(r() - .5) * 6} ${-hh}`; }
    s += `<path d="${g}" stroke="${pal[3]}" stroke-width=".8" fill="none" opacity=".9"/>`;
    // subject
    if (f.animal && f.box) {
      const [bx, by, bw, bh] = f.box;
      const fill = ir ? '#c3cabf' : '#2a2f28';
      const opt = { dir: f.dir || 1 };
      if (f.animal === 'gaur') Object.assign(opt, { hump: true, horns: 'gaur', headLow: true, stout: true, socks: ir ? '#e6ebe2' : '#cfcab8' });
      if (f.animal === 'tahr') Object.assign(opt, { horns: 'tahr' });
      if (f.animal === 'sambar') Object.assign(opt, { horns: 'antler' });
      if (ir) opt.eyes = '#ffffff';
      const kind = ['bird', 'cat'].includes(f.animal) ? f.animal : 'quad';
      if (f.animal === 'leopard') opt.spots = ir ? '#8a9187' : '#151815';
      s += `<g filter="url(#${id}b)" opacity="${f.blur ? .85 : 1}">${animal(kind === 'quad' ? 'quad' : kind, bx + bw * .06, by + bh * .08, bw * .88, bh * .9, fill, opt)}</g>`;
      if (f.occluded) s += `<path d="M${bx + bw * .46} ${H} L${bx + bw * .5} 40 L${bx + bw * .6} 40 L${bx + bw * .64} ${H}Z" fill="${ir ? '#4c524b' : '#3a4136'}"/>` + clump(r, bx + bw * .55, 58, 22, ir ? '#5d645b' : '#425040', 14);
    }
    s += `<rect width="${W}" height="${H}" filter="url(#${id}g)" fill="#808080"/>`;
    s += `<rect width="${W}" height="${H}" fill="url(#${id}v)"/>`;
    if (!ir) s += `<rect width="${W}" height="${H}" fill="#1f2937" opacity=".04"/>`;
    // detection box
    if (f.box && f.showBox !== false) {
      const [bx, by, bw, bh] = f.box, col = { known: '#2563EB', unknown: '#B5562E', ambiguous: '#C9A24A', noise: '#8A8A82' }[f.status];
      const stroke = ir && f.status === 'known' ? '#93C5FD' : col, txt = f.status === 'ambiguous' || f.status === 'noise' ? '#1C1F1A' : '#F4F1EA';
      const label = `${f.label}  ${f.conf.toFixed(2)}`, lw = label.length * 5.4 + 10;
      const ly = by - 13 < 2 ? by + bh + 1 : by - 13;
      s += `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="${stroke}" stroke-width="1.6" ${f.status === 'ambiguous' ? 'stroke-dasharray="5 3"' : ''}/>`;
      s += `<rect x="${bx - .8}" y="${ly}" width="${lw}" height="12" fill="${ir && f.status === 'known' ? '#2563EB' : col}"/>`;
      s += `<text x="${bx + 4}" y="${ly + 8.6}" font-family="IBM Plex Mono, monospace" font-size="8.4" fill="${txt}">${C.esc(label)}</text>`;
    }
    // camera data band
    s += `<rect y="${H - 14}" width="${W}" height="14" fill="#0c0d0c" opacity=".82"/>`;
    s += `<text y="${H - 4.2}" font-family="IBM Plex Mono, monospace" font-size="7.6" fill="#e9e6dc"><tspan x="6">${f.cam}</tspan><tspan x="96">${f.date}  ${f.time}</tspan><tspan x="${W - 6}" text-anchor="end">${f.temp}  ${ir ? 'IR' : 'DAY'}</tspan></text>`;
    s += '</svg>';
    return s;
  };

  /* login photograph: shola folds and grassland in mist (Mukurthi) */
  C.landscapeSVG = () => {
    const r = C.rng(42), W = 1100, H = 1300;
    let s = `<svg class="scene" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Montane grassland with shola forest in the valley folds, under mist">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c3c7bf"/><stop offset=".45" stop-color="#d9dbd4"/><stop offset="1" stop-color="#cfd2c8"/></linearGradient>
      <filter id="mist" x="-20%" y="-150%" width="140%" height="400%"><feGaussianBlur stdDeviation="28"/></filter>
      <filter id="soft"><feGaussianBlur stdDeviation="1.1"/></filter>
      <filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .16 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
      <radialGradient id="vig" cx="50%" cy="42%" r="75%"><stop offset="60%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".35"/></radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>`;
    const layers = [
      { yb: 430, amp: 40, f: [.004, .011], fill: '#b4b9ae', shola: '#9ea596', mist: .55 },
      { yb: 560, amp: 60, f: [.005, .013], fill: '#9fa699', shola: '#7e877a', mist: .5 },
      { yb: 700, amp: 80, f: [.0045, .012], fill: '#899283', shola: '#5f6a5d', mist: .42 },
      { yb: 870, amp: 95, f: [.004, .01], fill: '#76806f', shola: '#46523f', mist: .3 },
      { yb: 1080, amp: 120, f: [.0035, .009], fill: '#65705e', shola: '#333f31', mist: 0 },
    ];
    layers.forEach((L, li) => {
      const pts = ridge(r, W, L.yb, L.amp, L.f[0], L.f[1]);
      s += `<path d="${ridgePath(pts, W, H)}" fill="${L.fill}"/>`;
      // shola sits in the folds: find local minima-ish (highest y) points and pack tree crowns below the ridge
      for (let i = 2; i < pts.length - 2; i++) {
        if (pts[i][1] > pts[i - 1][1] && pts[i][1] >= pts[i + 1][1]) {
          const [x, y] = pts[i], sz = 3.5 + li * 2.2, depth = 26 + li * 26, spread = 40 + li * 30;
          for (let k = 0; k < 10 + li * 6; k++) { const dx = (r() - .5) * spread * 2, dy = 6 + r() * depth * (1 - Math.abs(dx) / spread / 1.3); s += clump(r, x + dx, y + dy, sz, L.shola, 7); }
        }
      }
      if (li >= 3) { // grass texture
        let g = '';
        for (let i = 0; i < 260 + li * 120; i++) {
          const x = r() * W, yb = L.yb + 40 + r() * (H - L.yb), hh = 6 + r() * (10 + li * 6);
          g += `M${x.toFixed(0)} ${yb.toFixed(0)}q${((r() - .5) * 4).toFixed(1)} ${(-hh / 2).toFixed(1)} ${((r() - .3) * 7).toFixed(1)} ${(-hh).toFixed(1)}`;
        }
        s += `<path d="${g}" stroke="${li === 4 ? '#525c4b' : '#68725f'}" stroke-width="${li === 4 ? 1.1 : .8}" fill="none" opacity=".7"/>`;
      }
      if (L.mist) s += `<rect x="-200" y="${L.yb - 30}" width="${W + 400}" height="${90 + li * 10}" fill="#eef0ea" opacity="${L.mist}" filter="url(#mist)"/>`;
    });
    // a lone shola tree in foreground, wind-pruned
    s += `<path d="M802 1036 l3 -70 l5 0 l4 70z" fill="#2b3529"/>` + clump(r, 790, 962, 12, '#2e3a2d', 14) + clump(r, 820, 950, 12, '#2a3529', 12);
    s += `<rect width="${W}" height="${H}" filter="url(#grain)" fill="#808080"/>`;
    s += `<rect width="${W}" height="${H}" fill="url(#vig)"/>`;
    s += `<rect width="${W}" height="${H}" fill="#1f2937" opacity=".04"/></svg>`;
    return s;
  };

  /* sign-up photograph: infrared camera-trap frame of a gaur at night */
  C.irSceneSVG = () => {
    const r = C.rng(19), W = 1100, H = 1300;
    let s = `<svg class="scene" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Infrared camera-trap image of an Indian gaur at night">
    <defs>
      <radialGradient id="flash" cx="50%" cy="60%" r="65%"><stop offset="0" stop-color="#7b8278"/><stop offset=".6" stop-color="#3a3f39"/><stop offset="1" stop-color="#0d0f0d"/></radialGradient>
      <filter id="g2" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.2" numOctaves="2" seed="9"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 .42 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
      <filter id="sb"><feGaussianBlur stdDeviation="3.2"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#flash)"/>`;
    // background shola trunks & foliage (bright in IR)
    for (let i = 0; i < 9; i++) { const x = r() * W, w = 14 + r() * 30; s += `<path d="M${x} 0 L${x + w * .8} 0 L${x + w} ${520 + r() * 200} L${x - w * .2} ${560 + r() * 200}Z" fill="#2e332d" opacity=".9"/>`; }
    for (let i = 0; i < 90; i++) s += clump(r, r() * W, 60 + r() * 520, 8 + r() * 14, i % 3 ? '#5a6158' : '#727a6f', 12);
    s += `<path d="${ridgePath(ridge(r, W, 860, 30, .006, .02), W, H)}" fill="#545b52"/>`;
    let g = '';
    for (let i = 0; i < 900; i++) { const x = r() * W, yb = 820 + r() * 480, hh = 10 + r() * 34; g += `M${x.toFixed(0)} ${yb.toFixed(0)}q${((r() - .5) * 6).toFixed(1)} ${(-hh / 2).toFixed(1)} ${((r() - .4) * 12).toFixed(1)} ${(-hh).toFixed(1)}`; }
    s += `<path d="${g}" stroke="#a3ab9f" stroke-width="1.3" fill="none" opacity=".55"/>`;
    s += `<g filter="url(#sb)">${animal('quad', 230, 600, 640, 360, '#8e968b', { hump: true, horns: 'gaur', headLow: true, stout: true, eyes: '#ffffff', socks: '#dfe5da', dir: 1 })}</g>`;
    s += `<rect width="${W}" height="${H}" filter="url(#g2)" fill="#808080"/>`;
    s += `<rect y="${H - 54}" width="${W}" height="54" fill="#070807" opacity=".85"/>`;
    s += `<text y="${H - 20}" font-family="IBM Plex Mono, monospace" font-size="22" fill="#e9e6dc" letter-spacing="1"><tspan x="120">CT-BT-01</tspan><tspan x="550" text-anchor="middle">19/12/2026  03:18:30</tspan><tspan x="${W - 120}" text-anchor="end">8°C  IR</tspan></text>`;
    s += '</svg>';
    return s;
  };
})();
