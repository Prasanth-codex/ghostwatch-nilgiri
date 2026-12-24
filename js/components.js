/* Canopy — composite components shared by the dashboard and the observation sheet. */
(function () {
  const C = window.Canopy, D = window.CANOPY;
  const sp = (id) => D.SPECIES[id] || { common: id, sci: '', sil: 'bird' };
  C.sp = sp;
  C.obsById = (id) => D.OBS.find((o) => o.id === id);
  C.fmtClock = (start, s) => {
    const t = start[0] * 3600 + start[1] * 60 + start[2] + s;
    const h = Math.floor(t / 3600) % 24, m = Math.floor(t / 60) % 60, sec = Math.floor(t % 60);
    return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':');
  };

  /* ---------- counts: always taken from the records on screen, never typed in ---------- */
  C.openQueue = () => D.QUEUE.filter((q) => !['Confirmed', 'Dismissed'].includes(q.status));
  C.headline = () => {
    if (D.HEADLINE) return D.HEADLINE;                      // worked out by js/uploads.js for a visitor's own files
    const n = (s) => D.OBS.filter((o) => o.status === s).length;
    return {
      species_confirmed: new Set(D.OBS.filter((o) => o.status === 'known').map((o) => o.sp)).size,
      possible_unknowns: Object.values(D.CLUSTERS).filter((c) => !['Confirmed', 'Dismissed'].includes(c.status)).length,
      ambiguous: n('ambiguous'), noise_filtered: n('noise'), noise_share: D.OBS.length ? Math.round(n('noise') / D.OBS.length * 100) : 0,
    };
  };

  /* ---------- app shell ---------- */
  C.mountShell = (active, topbarHTML) => {
    const B = C.backend || {}, P = B.profile || {};
    const ROLE = { guest: 'Changes aren’t saved', field: 'Field researcher', taxonomist: 'Taxonomist', forest: 'Forest department', student: 'Student', coordinator: 'Station coordinator' };
    const name = P.full_name || 'Signed in';
    const me = { name, initials: name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?',
      line: [ROLE[P.role] || '', P.region && D.SITES[P.region] ? D.SITES[P.region].name : '', P.approved === false ? 'pending approval' : ''].filter(Boolean).join(' · ') };
    const n = D.NAV || { recordings: Object.keys(D.REC).length, camera: Object.keys(D.FRAMES).length, clusters: Object.keys(D.CLUSTERS).length, queue: C.openQueue().length };
    const nav = [
      ['dashboard', 'Dashboard', 'dashboard', 'dashboard.html', ''],
      ['recordings', 'Recordings', 'mic', 'analysis.html#p-audio', n.recordings],
      ['camera', 'Camera Traps', 'camera', 'analysis.html#p-camera', n.camera],
      ['clusters', 'Unknown Clusters', 'cluster', 'analysis.html#p-clusters', n.clusters, true],
      ['queue', 'Investigation Queue', 'queue', 'analysis.html#p-queue', n.queue],
      ['ghost', 'Ghost Population', 'eyeoff', 'ghost.html', ''],
    ];
    document.getElementById('side').innerHTML = `
      <a class="wordmark" href="dashboard.html">GhostWatch AI<small>Nilgiri Biosphere · field station</small></a>
      <nav aria-label="Main">
        <span class="sc navlabel">Survey</span>
        ${nav.map(([k, l, ic, href, n, rust]) => `<a href="${href}" title="${l}" aria-label="${l}${n ? `, ${n}` : ''}" ${k === active ? 'aria-current="page"' : ''}>${C.icon(ic)}<span>${l}</span><span class="count ${rust ? 'count--rust' : ''}">${n}</span></a>`).join('')}
      </nav>
      <div class="side__foot">
        <div class="side__user"><span class="av">${C.esc(me.initials)}</span><div><b>${C.esc(me.name)}</b><small>${C.esc(me.line)}</small></div></div>
        <div class="side__tools">${C.themeButton()}<button class="theme-toggle" type="button" data-sheet title="Keyboard shortcuts" aria-label="Keyboard shortcuts">${C.icon('keyboard')}<span class="lbl">Shortcuts</span></button></div>
        <button type="button" class="btn-text" data-signout style="font-size:12px;font-weight:400;justify-self:start">Sign out</button>
      </div>`;
    document.getElementById('topbar').innerHTML = topbarHTML;
    if (B.bannerHTML) document.getElementById('topbar').insertAdjacentHTML('afterend', B.bannerHTML());
    document.querySelector('[data-signout]').onclick = () => (B.signOut ? B.signOut() : (location.href = 'login.html'));
    // shortcut sheet
    const sheet = document.createElement('div');
    sheet.className = 'sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'Keyboard shortcuts');
    sheet.innerHTML = `<div class="sheet__card"><h2>Reviewer shortcuts</h2><dl>
      <dt><kbd>J</kbd> <kbd>K</kbd></dt><dd>Next / previous observation</dd>
      <dt><kbd>Space</kbd></dt><dd>Play or pause the recording</dd>
      <dt><kbd>N</kbd></dt><dd>Mark as noise</dd>
      <dt><kbd>U</kbd></dt><dd>Mark as possible unknown</dd>
      <dt><kbd>Enter</kbd></dt><dd>Open observation sheet</dd>
      <dt><kbd>Esc</kbd></dt><dd>Close panel or filter</dd>
      <dt><kbd>?</kbd></dt><dd>Show this list</dd></dl>
      <p style="margin:14px 0 0"><button class="btn btn--sm" type="button" data-close-sheet>Close</button></p></div>`;
    document.body.appendChild(sheet);
    C.toggleSheet = (on) => sheet.classList.toggle('open', on);
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-sheet]')) C.toggleSheet(true);
      if (e.target.closest('[data-close-sheet]') || e.target === sheet) C.toggleSheet(false);
    });
  };

  /* ---------- upload dialog: analyse with the Canopy analysis service ---------- */
  const CFG = window.CANOPY_CONFIG || {};
  // the service's address: js/config.js, or the local one while developing on localhost
  // (on localhost, localStorage 'canopy-analysis' can point at a service under test)
  const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const LOCAL_URL = LOCAL ? localStorage.getItem('canopy-analysis') || 'http://localhost:7860' : '';
  C.analysisUrl = (LOCAL_URL || CFG.analysisUrl || '').replace(/\/+$/, '');
  const AUDIO_RE = /\.(wav|flac|mp3|ogg|m4a|aac|wma)$/i, IMAGE_RE = /\.(jpe?g|png|webp|bmp|tiff?)$/i;
  const LIMIT_MB = { audio: 200, image: 50 };
  const OTHER = { blank: 'Empty frame', human: 'Person', vehicle: 'Vehicle', noise: 'Noise only' };
  const mb = (f) => `${(f.size / 1048576).toFixed(1)} MB`;

  const fetchJSON = async (url, opts = {}, ms = 120000) => {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { ...opts, signal: ctl.signal });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(typeof body.detail === 'string' ? body.detail : `the service answered ${r.status}`);
      return body;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('the analysis took too long; try a shorter clip');
      if (e instanceof TypeError) throw new Error('the analysis service could not be reached');
      throw e;
    } finally { clearTimeout(t); }
  };

  // The tunnel gets a new address each time the service restarts, so a page opened before that holds a dead one.
  // Read the address the site uses now. -> true if it changed
  const refreshAddress = async () => {
    if (LOCAL) {      // no service on this computer: use the public one
      const pub = (CFG.analysisUrl || '').replace(/\/+$/, '');
      if (!pub || C.analysisUrl === pub) return false;
      C.analysisUrl = pub; return true;
    }
    try {
      const r = await fetch(`js/config.js?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      const m = r.ok && (await r.text()).match(/^\s*analysisUrl:\s*'(https:[^']+)'/m), url = m && m[1].replace(/\/+$/, '');
      if (!url || url === C.analysisUrl) return false;
      C.analysisUrl = url; return true;
    } catch (e) { return false; }
  };

  // The service may be loading its models (wait up to ~2 minutes) or simply be offline: it runs on
  // a laptop behind a tunnel, so a dead tunnel answers 404/502/530 or not at all. Give up on that quickly.
  const serviceReady = async (onWait) => {
    let down = 0;
    for (let i = 0; i < 40; i++) {
      let h = null;
      try { h = await fetchJSON(`${C.analysisUrl}/health`, {}, 15000); } catch (e) { h = null; }
      if (h && h.ready) return true;
      if (h && h.error) throw new Error(`the models failed to load (${h.error})`);
      if (!h && await refreshAddress()) { down = 0; continue; }
      down = h && h.ok ? 0 : down + 1;   // h.ok without ready: up and still loading models
      if (down >= 3) throw new Error('the analysis service is offline right now; please try again later');
      onWait(i); await new Promise((res) => setTimeout(res, 3000));
    }
    throw new Error('the analysis service is still starting; try again in a minute');
  };

  C.fetchJSON = fetchJSON;

  // Phones record AAC (.m4a, sometimes labelled .mp3), which the service can't open. The browser can, so it sends a WAV.
  const converted = new WeakSet();
  const needsConverting = async (f) => {
    const b = new Uint8Array(await f.slice(0, 12).arrayBuffer()), text = String.fromCharCode(...b);
    return text.slice(4, 8) === 'ftyp' || (b[0] === 0xff && (b[1] & 0xf6) === 0xf0);   // MP4 container, or raw AAC
  };
  const toWav = async (f) => {
    let audio;
    try { audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await f.arrayBuffer()); }
    catch (e) { throw new Error('this browser could not open the recording; try WAV or MP3'); }
    const n = audio.length, k = audio.numberOfChannels, v = new DataView(new ArrayBuffer(44 + n * 2)), ch = [...Array(k).keys()].map((c) => audio.getChannelData(c));
    const str = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 48000, true); v.setUint32(28, 96000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { let s = 0; for (const c of ch) s += c[i]; v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s / k)) * 32767, true); }
    converted.add(f);
    return new Blob([v.buffer], { type: 'audio/wav' });
  };

  const resultHTML = (r) => {
    const t = r.top;
    if (!t) return `<div class="upres__head">${C.tag(r.status === 'noise' ? 'noise' : 'unknown')}<b>${r.status === 'noise' ? 'No clear call' : 'Unidentified'}</b></div>${(r.notes || []).map((n) => `<div class="upres__note">${C.esc(n)}</div>`).join('')}`;
    const status = OTHER[r.status] ? 'noise' : r.status;
    const label = OTHER[r.status] || C.STATUS[status];
    const sci = t.scientific && t.scientific.toLowerCase() !== (t.common || '').toLowerCase() ? `<i>${C.esc(t.scientific)}</i>` : '';
    const unsure = r.status === 'unknown';      // a guess too weak to use must not look like the answer
    const alts = (r.candidates || []).slice(unsure ? 0 : 1, 4).map((c) => `${C.esc(c.common)} ${c.confidence.toFixed(2)}`).join(' · ');
    return `<div class="upres__head"><span class="tag tag--${status}"><i></i>${label}</span>
        ${unsure ? `<b>${r.kind === 'audio' ? 'Unidentified sound' : 'Unidentified animal'}</b>` : `<b>${C.esc(t.common)}</b>${sci}<span class="mono">${t.confidence.toFixed(2)}</span>`}</div>
      <div class="upres__meta mono">${r.kind === 'audio' ? `${(r.detections || []).length} detection${(r.detections || []).length === 1 ? '' : 's'}` : `${(r.detections || []).length} box${(r.detections || []).length === 1 ? '' : 'es'}`} · ${r.source === 'wider-search' ? 'wider search' : r.kind === 'audio' ? 'BirdNET · Nilgiri species list' : 'SpeciesNet + local examples'} · ${r.seconds}s</div>
      ${alts ? `<div class="upres__meta">${unsure ? 'Closest guesses, too weak to use' : 'Also possible'}: ${alts}</div>` : ''}
      ${((r.others || {}).species || []).length ? `<div class="upres__meta">Also in this clip: ${r.others.species.slice(0, 4).map((s) => `${C.esc(s.common)} ${s.confidence.toFixed(2)}${s.overlaps ? ' (overlapping)' : ''}`).join(' · ')}</div>` : ''}
      ${(r.others || {}).animals ? `<div class="upres__meta">${r.others.animals} animals in this photo</div>` : ''}
      ${((r.evidence || {}).quality || []).length ? `<div class="upres__note upres__note--warn">File quality: ${C.esc(r.evidence.quality.join(', '))}</div>` : ''}
      ${(r.notes || []).map((n) => `<div class="upres__note">${C.esc(n)}</div>`).join('')}
      <div class="upres__ext" aria-live="polite"></div>`;
  };

  const extHTML = (x) => {
    const g = x.gbif || {}, w = x.wikipedia;
    const parts = [];
    if (g.matched) parts.push(`<div class="upres__meta">GBIF: <b>${(g.records_near_site || 0).toLocaleString()}</b> records within ~50 km · ${(g.records_in_india || 0).toLocaleString()} in India${g.iucn ? ` · IUCN ${C.esc(g.iucn)}` : ''} · <a href="${C.esc(g.url)}" target="_blank" rel="noopener">open</a></div>`);
    if (x.out_of_range) parts.push(`<div class="upres__note upres__note--warn">${C.esc(x.out_of_range)}</div>`);
    if (w && w.summary) parts.push(`<div class="upres__wiki">${w.image ? `<img src="${C.esc(w.image)}" alt="" loading="lazy">` : ''}<p>${C.esc(w.summary.length > 260 ? w.summary.slice(0, 257) + '…' : w.summary)} ${w.url ? `<a href="${C.esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a>` : ''}</p></div>`);
    if ((x.errors || []).length) parts.push(`<div class="upres__meta">${C.esc(x.errors.join(' · '))}</div>`);
    return parts.join('');
  };

  C.openUpload = (siteId) => {
    const B = C.backend || {};
    let dlg = document.getElementById('upload-dlg');
    if (!dlg) { dlg = document.createElement('div'); dlg.id = 'upload-dlg'; dlg.className = 'sheet'; dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', 'Upload and analyse'); document.body.appendChild(dlg); }
    const opener = document.activeElement;
    const site = siteId && siteId !== 'all' ? siteId : (B.profile && B.profile.region) || 'avalanche';
    const canAnalyse = !!C.analysisUrl;
    dlg.innerHTML = `<form class="sheet__card upform">
      <h2 style="margin:0">Upload and analyse</h2>
      <label class="field"><span class="label">Site</span><select class="select" name="site">${Object.entries(D.SITES).map(([k, s]) => `<option value="${k}" ${k === site ? 'selected' : ''}>${s.name}</option>`).join('')}</select></label>
      <label class="field"><span class="label">Recordings or camera-trap images</span><input class="input" style="padding-top:8px" type="file" name="files" multiple accept="audio/*,.wav,.flac,.mp3,.ogg,.m4a,.aac,image/jpeg,image/png,image/webp" required>
        <span class="hint">WAV, FLAC, MP3, OGG or phone recordings (M4A) up to 200 MB each · JPEG, PNG or WebP up to 50 MB.
        ${canAnalyse ? 'Each file is identified by BirdNET (calls) or SpeciesNet (photos), then checked against GBIF records and Wikipedia.' : 'Analysis is not connected: set <code>analysisUrl</code> in <code>js/config.js</code>.'}
        ${C.uploads ? ' Results are kept in this browser only.' : ''}</span></label>
      <ul class="uplist uplist--results" aria-live="polite"></ul>
      <div style="display:flex;gap:8px"><button class="btn btn--primary" type="submit">${C.icon('upload')}${canAnalyse ? 'Analyse' : 'Upload'}</button><button class="btn" type="button" data-close-upload>Close</button></div>
    </form>`;
    dlg.classList.add('open');
    if (canAnalyse) fetch(`${C.analysisUrl}/health`).catch(() => {});      // a sleeping service wakes while the visitor picks a file
    const form = dlg.querySelector('form'), list = dlg.querySelector('.uplist');
    const close = () => { dlg.classList.remove('open'); if (opener && opener.focus) opener.focus(); };
    dlg.querySelector('[data-close-upload]').onclick = close;
    dlg.onclick = (e) => { if (e.target === dlg) close(); };
    dlg.onkeydown = (e) => {      // keyboard users stay inside the dialog until they close it
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      const all = [...dlg.querySelectorAll('select, input, button, a[href]')].filter((x) => !x.disabled && x.offsetParent), first = all[0], last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    form.site.focus();

    form.onsubmit = async (e) => {
      e.preventDefault();
      const files = [...form.files.files]; if (!files.length) return;
      if (!canAnalyse && !B.enabled) { list.innerHTML = `<li>Analysis and storage are both off. Set <code>analysisUrl</code> (and optionally Supabase) in <code>js/config.js</code>.</li>`; return; }
      const btn = form.querySelector('[type=submit]'); btn.disabled = true;
      const s = D.SITES[form.site.value];
      list.innerHTML = files.map((f, i) => `<li data-i="${i}"><div class="upres__file"><span>${C.esc(f.name)}</span><span class="mono">${mb(f)} · waiting</span></div><div class="upres"></div></li>`).join('');
      const row = (i) => list.querySelector(`[data-i="${i}"]`);
      const say = (i, msg, bad) => { const m = row(i).querySelector('.mono'); m.textContent = `${mb(files[i])} · ${msg}`; m.classList.toggle('upres__err', !!bad); };
      let ok = 0; const saved = [];
      try {
        if (canAnalyse) await serviceReady((n) => say(0, n ? `starting the analysis service… ${n * 3}s` : 'waking the analysis service…'));
        for (let i = 0; i < files.length; i++) {
          const f = files[i], kind = AUDIO_RE.test(f.name) ? 'audio' : IMAGE_RE.test(f.name) ? 'image' : null;
          if (!kind) { say(i, 'not an audio file or image', true); continue; }
          if (!f.size) { say(i, 'the file is empty', true); continue; }
          if (f.size > LIMIT_MB[kind] * 1048576) { say(i, `larger than ${LIMIT_MB[kind]} MB`, true); continue; }
          if (canAnalyse) {
            say(i, 'analysing…');
            row(i).scrollIntoView({ block: 'nearest' });
            try {
              const fd = new FormData();
              fd.append('file', kind === 'audio' && await needsConverting(f) ? await toWav(f) : f, kind === 'audio' && converted.has(f) ? f.name.replace(/\.\w+$/, '') + '.wav' : f.name); fd.append('lat', s.lat); fd.append('lon', s.lon); fd.append('external', 'false');
              const r = await fetchJSON(`${C.analysisUrl}/analyze`, { method: 'POST', body: fd }, kind === 'audio' ? 600000 : 120000);
              say(i, 'analysed'); ok++;
              let upId = null;
              if (C.uploads) {
                try { upId = await C.uploads.add(r, f, form.site.value, kind); saved.push(upId); }
                catch (err) { say(i, 'analysed, but this browser could not keep the result', true); }
              }
              const box = row(i).querySelector('.upres'); box.innerHTML = resultHTML(r);
              if (r.top && r.top.scientific && r.status !== 'unknown' && !OTHER[r.status]) {   // internet look-up afterwards, without blocking the next file
                const ext = box.querySelector('.upres__ext'); ext.innerHTML = '<div class="upres__meta">Checking GBIF and Wikipedia…</div>';
                fetchJSON(`${C.analysisUrl}/lookup?${new URLSearchParams({ name: r.top.scientific, lat: s.lat, lon: s.lon })}`, {}, 30000)
                  .then((x) => { ext.innerHTML = extHTML(x); return upId && C.uploads.setExternal(upId, x); })
                  .catch((err) => { ext.innerHTML = `<div class="upres__meta">Internet look-up unavailable (${C.esc(err.message)}).</div>`; });
              }
            } catch (err) { say(i, err.message, true); continue; }
          }
          if (B.enabled && !canAnalyse) {   // analysed files stay in this browser, as the sign-up terms say
            const done = await B.upload(form.site.value, [f], (_, state, msg) => { if (state === 'failed') say(i, `analysed, not stored: ${msg || 'failed'}`, true); });
            if (done.length) { say(i, canAnalyse ? 'analysed and stored' : 'stored'); if (!canAnalyse) ok++; }
          }
        }
        if (saved.length) {
          const li = document.createElement('li');
          li.innerHTML = '<div class="upres__meta">Comparing with your other uploads…</div>'; list.appendChild(li);
          let grouped = true;
          try { await C.uploads.recluster(); } catch (err) { grouped = false; }
          li.innerHTML = `<a class="btn btn--primary btn--sm" href="analysis.html" data-see-uploads>See on the dashboard</a>${grouped ? '' : '<div class="upres__note">Saved, but similar files could not be grouped just now.</div>'}`;
          li.querySelector('a').onclick = (ev) => { ev.preventDefault(); C.uploads.show('uploads', `analysis.html?sel=${saved[saved.length - 1]}`); };
          li.scrollIntoView({ block: 'nearest' });
        }
        C.toast(`${ok} of ${files.length} file${files.length > 1 ? 's' : ''} ${canAnalyse ? 'analysed' : 'uploaded'} for ${s.name}.`);
      } catch (err) {
        say(0, err.message, true);
      } finally { btn.disabled = false; }
    };
  };
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-upload]'); if (b) C.openUpload(b.dataset.upload); });

  /* ==========================================================================
     SPECTROGRAM PANEL
     ========================================================================== */
  C.mountSpectro = (host, rec, opts = {}) => {
    const st = { zoom: 1, showNoise: true, pos: 0, playing: null, sel: opts.selected || null, raf: 0 };
    const H = opts.height || 220;
    const start = rec.start, site = D.SITES[rec.site];
    host.innerHTML = `
      <div class="spec">
        <div class="spec__meta">
          <span><b>${rec.id}</b></span><span>${site.name} · ${rec.image ? 'file' : 'recorder'} ${rec.recorder} (${rec.device})</span>
          <span>${rec.date} · ${C.fmtClock(start, 0)}–${C.fmtClock(start, rec.duration)} IST</span><span>${rec.sr} · 0–${rec.fmax} kHz</span>
        </div>
        <div class="spec__frame">
          <div class="spec__yaxis" style="--h:${H}px"></div>
          <div class="spec__scroll"><div class="spec__inner">
            <canvas class="spec__wave" aria-hidden="true"></canvas>
            <div class="spec__plot" style="height:${H}px"><canvas class="spec__img" role="img" aria-label="${rec.image ? 'Real spectrogram' : 'Illustrated spectrogram'} of ${rec.id} with detected calls boxed"></canvas><div class="spec__overlay"></div><div class="spec__playhead" style="left:0"></div></div>
            <div class="spec__xaxis"></div>
          </div></div>
        </div>
        <div class="spec__controls">
          <button class="btn btn--icon" type="button" data-play aria-label="Play recording" title="Play (Space)">${C.icon('play')}</button>
          <span class="spec__time" aria-live="off">00:00.0 / 00:${String(rec.duration).padStart(2, '0')}.0</span>
          <span class="spec__zoom"><button class="btn btn--icon btn--sm" type="button" data-zoom="-1" aria-label="Zoom out">${C.icon('zoomOut')}</button><span class="lvl">1×</span><button class="btn btn--icon btn--sm" type="button" data-zoom="1" aria-label="Zoom in">${C.icon('zoomIn')}</button></span>
          <label class="switch" ${rec.image ? 'hidden' : ''}><input type="checkbox" checked data-noise> Show noise</label>
          <span class="spec__legend" ${opts.legend === false ? 'hidden' : ''}>
            <span><i style="--c:var(--known)"></i>Known</span><span><i style="--c:#7C3AED"></i>Overlapping</span>
            <span><i style="--c:var(--unknown)"></i>Possible unknown</span><span><i style="--c:var(--ambig)"></i>Ambiguous</span><span><i class="hatch"></i>Noise</span>
          </span>
        </div>
      </div>`;
    const $ = (s) => host.querySelector(s);
    const spec = $('.spec'), scroll = $('.spec__scroll'), inner = $('.spec__inner'), img = $('.spec__img'), wave = $('.spec__wave');
    const overlay = $('.spec__overlay'), head = $('.spec__playhead'), timeEl = $('.spec__time'), plot = $('.spec__plot');

    // y axis
    const yax = $('.spec__yaxis');
    let yh = `<span class="wlab" style="top:20px">amp</span>`;
    for (let f = 0; f <= rec.fmax; f += 2) yh += `<span style="top:${40 + (1 - f / rec.fmax) * H}px">${f}</span>`;
    yax.innerHTML = yh + `<span class="unit" style="bottom:3px">kHz</span>`;

    const pct = (v, max) => (v / max * 100).toFixed(3) + '%';
    function drawOverlay() {
      let h = '';
      (rec.noise || []).forEach((n) => {
        h += `<div class="nz ${n.band ? 'nz--band' : ''}" style="left:${pct(n.t0, rec.duration)};width:${pct(n.t1 - n.t0, rec.duration)};top:${pct(rec.fmax - n.f1, rec.fmax)};height:${pct(n.f1 - n.f0, rec.fmax)}"><span>${n.label}</span></div>`;
      });
      (rec.events || []).forEach((e) => {
        const s = e.label ? { common: e.label, sil: 'bird' } : sp(e.sp), cls = e.tint === 2 ? 'box--t2' : 'box--' + e.status;
        const pos = e.labelPos === 'below' ? 'box--below' : e.labelPos === 'right' ? 'box--right' : '';
        h += `<div class="box ${cls} ${pos} ${st.sel === e.id ? 'is-sel' : ''}" data-ev="${e.id}" ${e.obs ? `data-obs="${e.obs}"` : ''} title="${C.esc(s.common)} · ${e.conf.toFixed(2)}" style="left:${pct(e.t0, rec.duration)};width:${pct(e.t1 - e.t0, rec.duration)};top:${pct(rec.fmax - e.f1, rec.fmax)};height:${pct(e.f1 - e.f0, rec.fmax)}">
          <span class="box__lab">${C.sil(s.sil)}${C.esc(s.common)} <span>${e.conf.toFixed(2)}</span></span></div>`;
      });
      overlay.innerHTML = h;
      overlay.querySelectorAll('.box').forEach((b) => b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        st.sel = b.dataset.ev; drawOverlay();
        if (b.dataset.obs && opts.onSelectObs) opts.onSelectObs(b.dataset.obs);
      }));
    }
    function drawAxis(w) {
      const step = st.zoom >= 4 ? 1 : st.zoom >= 2 ? 2 : 5;
      let h = '';
      for (let s = 0; s <= rec.duration; s += step) h += `<span style="left:${pct(s, rec.duration)}">${s === 0 || s % 10 === 0 ? C.fmtClock(start, s) : '+' + s + 's'}</span>`;
      $('.spec__xaxis').innerHTML = h;
    }
    function render() {
      const w = Math.max(200, scroll.clientWidth) * st.zoom;
      inner.style.width = w + 'px'; scroll.classList.toggle('z1', st.zoom === 1);
      C.Spec.draw(img, rec, { width: w, height: H, denoise: !st.showNoise, res: st.zoom > 1 ? .5 : .6 });
      C.Spec.wave(wave, rec, { width: w, denoise: !st.showNoise });
      spec.classList.toggle('hide-noise', !st.showNoise);
      drawOverlay(); drawAxis(w); setHead();
    }
    function setHead() {
      head.style.left = pct(st.pos, rec.duration);
      const f = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(1).padStart(4, '0')}`;
      timeEl.textContent = `${f(st.pos)} / ${f(rec.duration)}  ·  ${C.fmtClock(start, st.pos)}`;
    }
    function tick() {
      if (!st.playing) return;
      st.pos = st.playing.from + (st.playing.ctx.currentTime - st.playing.start);
      if (st.pos >= rec.duration) { st.pos = 0; stop(); setHead(); return; }
      setHead();
      // keep playhead in view when zoomed
      const x = st.pos / rec.duration * inner.clientWidth;
      if (x > scroll.scrollLeft + scroll.clientWidth - 40 || x < scroll.scrollLeft) scroll.scrollLeft = x - 40;
      st.raf = requestAnimationFrame(tick);
    }
    function play() {
      if (st.playing) return;
      st.playing = C.Spec.play(rec, st.pos);
      if (!st.playing.ctx) { st.playing = null; return; }
      $('[data-play]').innerHTML = C.icon('pause'); $('[data-play]').setAttribute('aria-label', 'Pause recording');
      st.raf = requestAnimationFrame(tick);
    }
    function stop() {
      if (st.playing) st.playing.stop();
      st.playing = null; cancelAnimationFrame(st.raf);
      $('[data-play]').innerHTML = C.icon('play'); $('[data-play]').setAttribute('aria-label', 'Play recording');
    }
    const api = {
      toggle() { st.playing ? stop() : play(); },
      select(evId) { st.sel = evId; drawOverlay(); const e = rec.events.find((x) => x.id === evId); if (e && !st.playing) { st.pos = Math.max(0, e.t0 - .3); setHead(); } },
      destroy() { stop(); ro.disconnect(); document.removeEventListener('canopy:theme', render); },
      rec,
    };
    $('[data-play]').onclick = api.toggle;
    $('[data-noise]').onchange = (e) => { st.showNoise = e.target.checked; render(); };
    host.querySelectorAll('[data-zoom]').forEach((b) => (b.onclick = () => {
      const z = Math.min(8, Math.max(1, st.zoom * (b.dataset.zoom === '1' ? 2 : .5)));
      if (z === st.zoom) return; st.zoom = z; $('.lvl').textContent = z + '×'; render();
      if (st.sel) { const e = rec.events.find((x) => x.id === st.sel); if (e) scroll.scrollLeft = e.t0 / rec.duration * inner.clientWidth - 60; }
    }));
    plot.addEventListener('click', (e) => {
      const r = plot.getBoundingClientRect();
      st.pos = Math.max(0, Math.min(rec.duration, (e.clientX - r.left) / r.width * rec.duration));
      const was = !!st.playing; stop(); setHead(); if (was) play();
    });
    let lastW = 0;
    const ro = new ResizeObserver(() => { if (Math.abs(scroll.clientWidth - lastW) > 4) { lastW = scroll.clientWidth; render(); } });
    ro.observe(scroll);
    document.addEventListener('canopy:theme', render);
    if (st.sel) api.select(st.sel);
    return api;
  };

  /* small spectrogram from a synthetic call (for comparisons and samples) */
  C.miniSpec = (canvas, kind, f0, f1, seed = 3, dur = 3) => {
    const rec = { duration: dur, fmax: 8, seed, events: [{ kind, t0: .2, t1: dur - .2, f0, f1 }], noise: [] };
    C.Spec.draw(canvas, rec, { width: canvas.clientWidth || 160, height: canvas.clientHeight || 70, res: .8, gain: 2.4 });
    return rec;
  };
  const KIND = { nlt: 'laugh', u12: 'laugh', mwt: 'whistle', nfc: 'trill', nlp: 'pipit', pfp: 'pipit', rtin: 'frog', u07: 'frog', wbs: 'sholakili' };

  /* ==========================================================================
     PREDICTION CONFIDENCE (evidence breakdown)
     ========================================================================== */
  C.renderConfidence = (host, o, opts = {}) => {
    const s = sp(o.sp), site = D.SITES[o.site];
    const row = (label, ev, missingText) => ev
      ? `<div class="ev-row"><dt>${label}</dt><dd><span class="pred"><span>${C.esc(ev.label)}${ev.lowq ? ' ' + C.lowq() : ''}</span></span>${C.conf(ev.conf, ev.conf >= .75 ? 'known' : ev.conf >= .5 ? 'ambiguous' : 'unknown', true)}</dd></div>`
      : `<div class="ev-row"><dt>${label}</dt><dd><span class="missing">${C.icon('eyeoff')}${missingText}</span></dd></div>`;
    const conflict = o.conflict ? `<div class="conflict" role="note"><strong>${C.icon('flag')}Conflict between sources</strong>
        <div class="vs"><span class="muted">Audio</span><span>${C.esc(o.audio.label)}</span><span class="mono">${o.audio.conf.toFixed(2)}</span>
        <span class="muted">Image</span><span>${C.esc(o.image.label)}</span><span class="mono">${o.image.conf.toFixed(2)}</span></div></div>` : '';
    const tax = o.tax.map(([n, c], i) => {
      const q = n === '?';
      return `${i && !o.upload ? '<em class="arr">→</em>' : ''}<span class="${q ? 'q' : c >= .8 ? 'sure' : ''}" title="confidence ${c.toFixed(2)}">${q ? '?' : n}<small>${q ? 'unknown sp.' : c.toFixed(2)}</small></span>`;
    }).join('');
    let compare = '';
    if (o.whyNot && o.whyNot.thisF) {
      const ref = sp(o.whyNot.sp);
      compare = `<div class="compare"><h4>Why not ${C.esc(ref.common)}?</h4>
        <div class="compare__pair">
          <figure><canvas data-c="this"></canvas><figcaption><b>This call</b> · ${o.whyNot.thisF[0]}–${o.whyNot.thisF[1]} kHz</figcaption></figure>
          <figure><canvas data-c="ref"></canvas><figcaption><b>Reference</b> · <i>${C.esc(ref.sci)}</i> · ${o.whyNot.refF[0]}–${o.whyNot.refF[1]} kHz</figcaption></figure>
        </div><p class="mono muted" style="margin:6px 0 0;font-size:11px">Δ ${o.whyNot.delta}</p></div>`;
    } else if (o.whyNot) {
      compare = `<div class="compare"><h4>Why not ${C.esc(sp(o.whyNot.sp).common)}?</h4><p class="mono muted" style="margin:0;font-size:11.5px">Ruled out by ${C.esc(o.whyNot.delta)}.</p></div>`;
    }
    const quality = (o.lowq || []).length ? ` ${C.lowq()}` : '';
    host.innerHTML = `<div class="evid">
      <div class="evid__subject">
        <h3>${C.sil(s.sil)}${C.esc(s.common)}</h3><div>${C.tag(o.status)}${quality}</div>
        <span class="sci">${C.esc(s.sci)}</span>
        <span class="id">${o.id} · ${o.date} ${o.time} IST · ${site.name}</span>
      </div>
      ${conflict}
      <dl class="ev-rows">
        ${row('Audio', o.audio, 'No audio for this observation')}
        ${row('Image', o.image, 'No image for this observation')}
        ${o.upload && o.habitat.text && o.habitat.conf == null ? `<div class="ev-row"><dt>Location</dt><dd><span class="pred"><span>${C.esc(o.habitat.text)}</span></span></dd></div>` : (o.upload ? o.habitat.text : o.habitat.conf) ? `<div class="ev-row"><dt>${o.upload ? 'Location' : 'Habitat'}</dt><dd><span class="pred"><span>${C.esc(o.habitat.text)}</span></span>${C.conf(o.habitat.conf, o.habitat.conf >= .75 ? 'known' : o.habitat.conf >= .5 ? 'ambiguous' : 'unknown', true)}</dd></div>` : row('Habitat', null, o.status === 'noise' ? 'Not used for noise' : 'Not checked for this file')}
        <div class="ev-row ev-row--combined"><dt>${o.upload ? 'Result' : 'Combined'}</dt><dd><span class="pred"><span>${C.esc(s.common)}</span></span>${C.conf(o.conf, o.status, true)}</dd></div>
        ${opts.compact ? '' : `<div class="ev-row ev-row--unc"><dt>Uncertainty</dt><dd>${C.conf(o.uncertainty, 'noise', true)}</dd></div>`}
      </dl>
      <p class="evid__explain">${o.explain}</p>
      <div data-next hidden></div>
      ${opts.compact ? '' : compare}
      ${o.tax.length ? `<div><div class="sc" style="margin-bottom:6px;font-size:11.5px">${o.upload ? 'What the model considered' : 'How far the model is sure'}</div><div class="tax">${tax}</div></div>` : ''}
    </div>`;
    if (window.showAdvice) {
      const evs = o.upload && o.rec && D.REC[o.rec] ? D.REC[o.rec].events : [], f = o.upload && o.frame && D.FRAMES[o.frame];
      showAdvice(host.querySelector('[data-next]'), adviceFor(o, { sensitive: s.sensitive, overlap: evs.some((e) => e.tint === 2), animals: f ? f.animals : 0 }));
    }
    if (!opts.compact && o.whyNot && o.whyNot.thisF) {
      const k = KIND[o.sp] || 'laugh', rk = KIND[o.whyNot.sp] || k;
      requestAnimationFrame(() => {
        C.miniSpec(host.querySelector('[data-c="this"]'), k, o.whyNot.thisF[0], o.whyNot.thisF[1], 7);
        C.miniSpec(host.querySelector('[data-c="ref"]'), rk, o.whyNot.refF[0], o.whyNot.refF[1], 9);
      });
    }
  };

  /* ==========================================================================
     CAMERA-TRAP FRAME CARD
     ========================================================================== */
  C.frameCard = (f, selected) => {
    const s = D.SITES[f.site];
    return `<button class="frame ${selected ? 'is-sel' : ''}" type="button" data-frame="${f.id}" data-obs="${f.obs}" aria-label="${C.esc(f.label)} at ${s.name}, ${f.time}">
      <div class="frame__img">${C.frameSVG(f, f.id.replace(/\W/g, ''))}</div>
      <div class="frame__cap"><b>${C.esc(f.label)}</b>${C.conf(f.conf, f.status)}</div>
      <div class="frame__sub">${C.tag(f.status)}${f.lowq ? C.lowq() : ''}<span>${f.animals ? `${f.animals} animals · ` : ''}${f.cam} · ${s.name}</span></div>
      ${f.match ? `<span class="match" data-match="${f.match.obs}">${C.icon('link')}Matched with audio ${f.match.time}</span>` : ''}
    </button>`;
  };

  /* ==========================================================================
     CLUSTER DRAWER
     ========================================================================== */
  C.openCluster = (id, hooks = {}) => {
    const c = D.CLUSTERS[id]; if (!c) return;
    const up = !!c.upload;
    let scrim = document.querySelector('.scrim'), dr = document.querySelector('.drawer');
    if (!dr) {
      scrim = document.createElement('div'); scrim.className = 'scrim';
      dr = document.createElement('aside'); dr.className = 'drawer'; dr.setAttribute('role', 'dialog'); dr.setAttribute('aria-modal', 'true');
      document.body.append(scrim, dr);
      scrim.onclick = () => C.closeCluster();
    }
    const dismissed = c.status === 'Dismissed';
    const kind = c.taxa.startsWith('Amphibia') ? 'frog' : c.taxa.startsWith('Aves') ? 'laugh' : c.taxa.startsWith('Insecta') ? 'pipit' : 'whistle';
    const [f0, f1] = up ? [0, 0] : c.freq.split(' ')[0].split('–').map(Number);
    dr.setAttribute('aria-label', `Cluster ${id}`);
    dr.innerHTML = `
      <div class="drawer__head">
        <div><span class="sc" style="font-size:11.5px">Unknown biological cluster</span><h2>${id}</h2></div>
        <button class="btn btn--icon" type="button" data-x aria-label="Close">${C.icon('close')}</button>
        <div style="grid-column:1/-1;display:flex;gap:8px;align-items:center;flex-wrap:wrap">${dismissed ? C.tag('noise') : C.tag('unknown')}<span class="rstat rstat--${{ New: 'new', 'Under review': 'review', Confirmed: 'confirmed', Dismissed: 'dismissed' }[c.status]}">${c.status}</span><span class="mono muted" style="font-size:11px">${c.taxa}</span></div>
      </div>
      <div class="drawer__body">
        <div>
          <p style="margin:0 0 8px;font-family:var(--f-serif);font-size:17px;line-height:1.35">${up ? `${c.detections} uploads that ${c.kind === 'audio' ? 'sound' : 'look'} alike. Average similarity <span class="mono">${c.gconf.toFixed(2)}</span>${c.guess ? `; the model’s closest guess is <i>${C.esc(c.guess)}</i>` : ''}` : `Probably <i>${C.esc(c.group)}</i> — ${c.level}-level confidence <span class="mono">${c.gconf.toFixed(2)}</span>`}</p>
          ${C.conf(c.gconf, c.gconf >= .6 ? 'unknown' : 'ambiguous', true)}
        </div>
        <div>
          <div class="sc" style="margin-bottom:6px;font-size:11.5px">${up ? (c.kind === 'audio' ? 'Spectrograms' : 'Photos') : 'Sample spectrograms'}</div>
          <div class="samples">${up ? c.samples.map((s) => `<figure><a href="observation.html?id=${s.id}"><img class="${c.kind === 'audio' ? 'is-spec' : ''}" src="${s.src}" alt=""></a><figcaption>${C.esc(s.cap)}</figcaption></figure>`).join('') : [0, 1, 2].map((i) => `<figure><canvas data-s="${i}"></canvas><figcaption>${['UB-02 · 04:52', 'BT-02 · 19:52', 'AV-03 · 22:15'][i]}</figcaption></figure>`).join('')}</div>
        </div>
        <div ${up ? 'hidden' : ''}>
          <div class="sc" style="margin-bottom:6px;font-size:11.5px">Photos</div>
          <p class="missing" style="margin:0;align-items:flex-start">${C.icon('eyeoff')}<span>${C.esc(c.note)}</span></p>
        </div>
        <dl class="kv">
          <dt>Detections</dt><dd>${c.detections} times</dd>
          <dt>Sites</dt><dd>${c.sites.map((s) => D.SITES[s].name).join(', ')}</dd>
          <dt>Active hours</dt><dd>${c.hours}${up ? '' : ' IST'}</dd>
          <dt>Frequency</dt><dd>${c.freq}</dd>
          <dt>First / last</dt><dd>${c.first} / ${c.last}</dd>
          <dt>Nearest ${up ? 'known upload' : 'match'}</dt><dd>${c.nearest ? `<i style="font-family:var(--f-serif)">${C.esc(c.nearest[0])}</i> · similarity ${c.nearest[1].toFixed(2)}` : 'No known species uploaded yet to compare with'}</dd>
        </dl>
        <div class="namebox" id="namebox">
          <label class="field"><span class="label">Provisional name</span><input class="input" id="pname" placeholder="e.g. Raorchestes sp. ‘Upper Bhavani’"></label>
          <span class="hint muted" style="font-size:12px">${up ? 'Saved in this browser with the files in this group.' : 'Stays provisional until a taxonomist confirms it. Everyone on the queue sees the change.'}</span>
          <div style="display:flex;gap:8px"><button class="btn btn--primary btn--sm" type="button" data-save>Save name</button><button class="btn btn--sm" type="button" data-cancel>Cancel</button></div>
        </div>
      </div>
      <div class="drawer__foot">
        <button class="btn btn--primary" type="button" data-name>Name this cluster</button>
        <button class="btn" type="button" data-noise>Mark as noise</button>
        <button class="btn-text" type="button" data-filter style="margin-left:auto">Show its observations</button>
      </div>`;
    requestAnimationFrame(() => {
      scrim.classList.add('open'); dr.classList.add('open');
      dr.querySelectorAll('[data-s]').forEach((cv, i) => C.miniSpec(cv, kind, f0 + i * .05, f1 - i * .05, 20 + i * 7 + id.length, 2.4));
      dr.querySelector('[data-x]').focus();
    });
    dr.querySelector('[data-x]').onclick = () => C.closeCluster();
    dr.querySelector('[data-name]').onclick = () => { dr.querySelector('#namebox').classList.add('open'); dr.querySelector('#pname').focus(); };
    dr.querySelector('[data-cancel]').onclick = () => dr.querySelector('#namebox').classList.remove('open');
    dr.querySelector('[data-save]').onclick = () => {
      const v = dr.querySelector('#pname').value.trim(); if (!v) { dr.querySelector('#pname').focus(); return; }
      const B = C.backend;
      B.proposeName(id, v).then(() => { C.closeCluster(); hooks.onNamed && hooks.onNamed(); C.toast(up ? `Named ${id} “${C.esc(v)}” · saved in this browser` : `Proposed “${C.esc(v)}” for ${id} · a taxonomist confirms it${B.demo ? ' (demo, not saved)' : ''}`); })
        .catch((err) => C.toast(B.explain(err)));
    };
    dr.querySelector('[data-noise]').onclick = async () => {
      try { hooks.onNoise && (await hooks.onNoise(id)); } catch (err) { C.toast(C.backend.explain(err)); return; }
      C.closeCluster(); C.toast(`Marked ${id} as noise · dismissed from the queue`, { label: 'Undo', fn: () => hooks.onUndo && hooks.onUndo(id) });
    };
    dr.querySelector('[data-filter]').onclick = () => { C.closeCluster(); hooks.onFilter && hooks.onFilter(id); };
    hooks.onOpen && hooks.onOpen(id);
  };
  C.closeCluster = () => {
    document.querySelector('.drawer')?.classList.remove('open');
    document.querySelector('.scrim')?.classList.remove('open');
    document.dispatchEvent(new CustomEvent('canopy:drawerclose'));
  };
})();
