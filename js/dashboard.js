/* Canopy — dashboard: linked views over one filter state. */
Canopy.ready.then(function () {
  const C = window.Canopy, D = window.CANOPY, B = C.backend, $ = (s) => document.querySelector(s);

  /* ---------- state ---------- */
  const st = { site: 'all', modality: 'both', status: null, cluster: null, hour: null, species: null, q: '', sel: 'OBS-1219-0415', range: '13–19 Dec 2026' };
  const overrides = {}; // reviewer status changes, by obs id
  const statusOf = (o) => overrides[o.id] || o.status;
  const subs = [];
  const set = (patch) => { Object.assign(st, patch); subs.forEach((f) => f(patch)); };

  const hasAudio = (o) => o.source === 'audio' || o.source === 'both';
  const hasImage = (o) => o.source === 'image' || o.source === 'both';

  /* ---------- one view per menu item; the first section listed is the main one ---------- */
  const VIEWS = {
    'p-audio': { nav: 'recordings', title: 'Recordings', show: ['p-audio', 'p-results', 'p-conf'], only: hasAudio },
    'p-camera': { nav: 'camera', title: 'Camera traps', show: ['p-camera', 'p-results', 'p-conf'], only: hasImage },
    'p-clusters': { nav: 'clusters', title: 'Unknown clusters', show: ['p-clusters', 'p-results', 'p-conf'] },
    'p-queue': { nav: 'queue', title: 'Investigation queue', show: ['p-queue', 'p-results', 'p-conf'] },
    'p-results': { nav: '', title: 'Observations', show: ['p-results', 'p-conf'] },
  };
  const EVERYTHING = { nav: '', title: document.querySelector('.page-head h1').textContent, show: null };
  let view = EVERYTHING;
  const matches = (o, ignore = {}) => {
    if (view.only && !view.only(o)) return false;
    if (st.site !== 'all' && o.site !== st.site) return false;
    if (st.modality === 'audio' && !hasAudio(o)) return false;
    if (st.modality === 'image' && !hasImage(o)) return false;
    if (!ignore.status && st.status && statusOf(o) !== st.status) return false;
    if (st.cluster && o.cluster !== st.cluster) return false;
    if (st.species && o.sp !== st.species) return false;
    if (st.hour !== null && parseInt(o.time, 10) !== st.hour) return false;
    if (st.q) {
      const s = C.sp(o.sp), hay = `${o.id} ${s.common} ${s.sci} ${D.SITES[o.site].name} ${o.cluster || ''} ${o.rec || ''} ${(D.REC[o.rec] || {}).recorder || ''} ${(D.FRAMES[o.frame] || {}).cam || ''} ${o.file || ''}`.toLowerCase();
      if (!hay.includes(st.q.toLowerCase())) return false;
    }
    return true;
  };
  const visible = () => D.OBS.filter((o) => matches(o));

  /* ---------- shell ---------- */
  C.mountShell('', `
    <div class="ctl"><span class="sc">Site</span>
      <select class="select" id="f-site" aria-label="Site"><option value="all">All sites</option>${Object.entries(D.SITES).map(([k, s]) => `<option value="${k}">${s.name}</option>`).join('')}</select></div>
    <div class="ctl"><span class="sc">Modality</span><div class="seg" role="group" aria-label="Modality">
      <button type="button" data-mod="audio" aria-pressed="false">Audio</button><button type="button" data-mod="image" aria-pressed="false">Image</button><button type="button" data-mod="both" aria-pressed="true">Both</button></div></div>
    <label class="search">${C.icon('search')}<span class="visually-hidden">Search</span><input class="input" id="f-q" type="search" placeholder="Species, cluster ID, recorder, observation…"></label>
    <button class="btn btn--sm" type="button" data-upload="">${C.icon('upload')}Upload</button>
`);

  $('#f-site').onchange = (e) => set({ site: e.target.value });
  document.querySelectorAll('[data-mod]').forEach((b) => (b.onclick = () => set({ modality: b.dataset.mod })));
  $('#f-q').oninput = (e) => set({ q: e.target.value.trim() });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-sync]')) C.toast('Recorder sync runs from the field app. Upload the SD card files here instead.'); });
  $('#export > button').textContent = 'Export';
  $('#export > button').insertAdjacentHTML('afterbegin', C.icon('download'));
  $('#today').textContent = (D.POINTS ? new Date() : new Date('2026-12-19T12:00:00+05:30')).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' · Nilgiri Biosphere';

  /* ---------- filter chips ---------- */
  function renderFilters() {
    document.querySelectorAll('[data-mod]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mod === st.modality)));
    $('#f-site').value = st.site;
    const chips = [];
    if (st.site !== 'all') chips.push(['site', `Site = ${D.SITES[st.site].name}`]);
    if (st.modality !== 'both') chips.push(['modality', `Modality = ${st.modality}`]);
    if (st.status) chips.push(['status', `Status = ${C.STATUS[st.status]}`]);
    if (st.cluster) chips.push(['cluster', `Cluster = ${st.cluster}`]);
    if (st.species) chips.push(['species', `Species = ${C.sp(st.species).common}`]);
    if (st.hour !== null) chips.push(['hour', `Hour = ${String(st.hour).padStart(2, '0')}:00–${String(st.hour).padStart(2, '0')}:59`]);
    if (st.q) chips.push(['q', `Search = “${C.esc(st.q)}”`]);
    $('#filterbar').hidden = !chips.length;
    $('#filterbar').innerHTML = chips.length ? '<span>Filtered by</span>' + chips.map(([k, l]) => `<span class="chip">${l}<button type="button" data-clear="${k}" aria-label="Remove filter">${C.icon('close')}</button></span>`).join('') + '<button class="btn-text" type="button" data-clear="all" style="font-size:12px">Clear all</button>' : '';
    $('#filterbar').querySelectorAll('[data-clear]').forEach((b) => (b.onclick = () => {
      const k = b.dataset.clear;
      if (k === 'all') set({ site: 'all', modality: 'both', status: null, cluster: null, species: null, hour: null, q: '' }), ($('#f-q').value = '');
      else { if (k === 'q') $('#f-q').value = ''; set({ [k]: k === 'site' ? 'all' : k === 'modality' ? 'both' : k === 'hour' ? null : k === 'q' ? '' : null }); }
    }));
  }

  /* ==========================================================================
     01 · Species recognition results
     ========================================================================== */
  let showAll = false;
  function renderResults() {
    const base = D.OBS.filter((o) => matches(o, { status: true }));
    const filtered = st.site !== 'all' || st.modality !== 'both' || st.cluster || st.species || st.hour !== null || st.q;
    const count = (s) => base.filter((o) => statusOf(o) === s).length;
    const figs = filtered
      ? [['known', count('known'), 'Known', 'in this filter', 'var(--known)'], ['unknown', count('unknown'), 'Possible unknowns', 'in this filter', 'var(--unknown)'], ['ambiguous', count('ambiguous'), 'Ambiguous', 'need a look', 'var(--ambig)'], ['noise', count('noise'), 'Noise', 'filtered out', 'var(--noise)']]
      : (() => { const h = C.headline();
        return [['known', h.species_confirmed, 'Species recognised', D.POINTS ? 'in your uploads' : 'in the sample season', 'var(--known)'], ['unknown', h.possible_unknowns, 'Possible unknowns', D.POINTS ? 'groups and single files' : 'clusters to investigate', 'var(--unknown)'], ['ambiguous', h.ambiguous, 'Ambiguous', 'need a look', 'var(--ambig)'], ['noise', h.noise_filtered.toLocaleString('en-IN'), 'Noise filtered', D.POINTS ? 'no animal or no call' : `${h.noise_share}% of observations`, 'var(--noise)']]; })();
    $('#figures').innerHTML = figs.map(([s, n, l, d, c]) => `<button class="figure" type="button" ${s ? `data-status="${s}" aria-pressed="${st.status === s}"` : 'data-status=""'} style="--c:${c}" title="${s ? 'Filter by ' + l.toLowerCase() : 'Show all'}"><span class="n">${n}</span><span class="l">${l}</span><span class="d">${d}</span></button>`).join('');
    $('#figures').querySelectorAll('.figure').forEach((b) => (b.onclick = () => set({ status: b.dataset.status && st.status !== b.dataset.status ? b.dataset.status : null })));

    const all = visible(), rows = showAll ? all : all.slice(0, 6);
    $('#results-sub').textContent = 'newest first';
    if (!rows.length) {
      const siteName = st.site !== 'all' ? D.SITES[st.site].name : null;
      $('#idtable').innerHTML = `<tbody><tr><td colspan="5" style="cursor:default;background:none;padding:14px 0"><div class="empty"><p>${siteName && !D.OBS.some((o) => o.site === st.site) ? `No recordings from ${siteName} yet. Upload a batch or sync a recorder.` : 'Nothing matches these filters or this search. Clear them to see everything.'}</p><div class="row"><button class="btn btn--sm" type="button" data-clear-all>Clear filters</button>${siteName ? `<button class="btn btn--sm" type="button" data-upload="${st.site}">${C.icon('upload')}Upload batch</button>` : ''}</div></div></td></tr></tbody>`;
      $('#idtable [data-clear-all]').onclick = () => { $('#f-q').value = ''; set({ site: 'all', modality: 'both', status: null, cluster: null, species: null, hour: null, q: '' }); };
      $('#tbl-count').textContent = '';
      return;
    }
    $('#idtable').innerHTML = `<thead><tr><th>Time</th><th>Species</th><th>Confidence</th><th>Status</th><th><span class="visually-hidden">Open</span></th></tr></thead><tbody>` +
      rows.map((o) => {
        const s = C.sp(o.sp), stt = statusOf(o);
        const src = o.source === 'both' ? 'audio + image' : o.source;
        return `<tr data-obs="${o.id}" aria-selected="${o.id === st.sel}" tabindex="-1">
          <td class="t">${o.time}<small>${o.date}</small></td>
          <td><div class="sp">${C.sil(s.sil)}<div style="min-width:0"><b>${C.esc(s.common)}</b><span class="where">${D.SITES[o.site].name} · ${src}</span></div></div></td>
          <td>${C.conf(o.conf, stt)}</td>
          <td>${C.tag(stt)}</td>
          <td><a class="go" href="observation.html?id=${o.id}" aria-label="Open ${o.id}">${C.icon('arrow')}</a></td></tr>`;
      }).join('') + '</tbody>';
    $('#idtable').querySelectorAll('tbody tr').forEach((tr) => (tr.onclick = (e) => { if (!e.target.closest('a')) select(tr.dataset.obs); }));
    $('#tbl-count').innerHTML = `${rows.length} of ${all.length}` + (all.length > 6 ? ` · <button class="btn-text" type="button" id="more-rows" style="font-size:11.5px">${showAll ? 'Show fewer' : 'Show all ' + all.length}</button>` : '');
    $('#more-rows') && ($('#more-rows').onclick = () => { showAll = !showAll; renderResults(); });
  }

  function select(id, opts = {}) {
    if (!id) return;
    set({ sel: id });
    if (opts.scroll) document.querySelector(`#idtable tr[data-obs="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  /* ==========================================================================
     06 · Prediction confidence
     ========================================================================== */
  function renderConf() {
    const o = C.obsById(st.sel);
    if (!o) { $('#conf').innerHTML = '<div class="empty"><p>Select an observation in the table to see how the prediction was made.</p></div>'; return; }
    C.renderConfidence($('#conf'), { ...o, status: statusOf(o) }, { compact: true });
    $('#conf-open').href = `observation.html?id=${o.id}`;
  }

  /* ==========================================================================
     02 · Acoustic signals
     ========================================================================== */
  let spec = null, specRec = null;
  function renderAudio() {
    const o = C.obsById(st.sel);
    let rec = o && o.rec ? D.REC[o.rec] : null, note = '';
    if (!rec) {
      // fall back to the newest recording in the current filter
      const fall = D.OBS.find((x) => x.rec && matches(x));
      rec = fall ? D.REC[fall.rec] : null;
      if (o && !o.rec) note = `No audio for ${o.id}. Showing the latest recording in view.`;
    }
    if (st.modality === 'image') {
      spec && spec.destroy(); spec = null; specRec = null;
      $('#spectro').innerHTML = `<div class="empty"><p>Audio is hidden by the modality filter. Switch to Audio or Both to see spectrograms.</p><div class="row"><button class="btn btn--sm" type="button" data-mod-both>Show both</button></div></div>`;
      $('[data-mod-both]').onclick = () => set({ modality: 'both' });
      $('#audio-sub').textContent = ''; return;
    }
    if (!rec) {
      spec && spec.destroy(); spec = null; specRec = null;
      const name = st.site !== 'all' ? D.SITES[st.site].name : 'these filters';
      $('#spectro').innerHTML = `<div class="empty"><p>No recordings from ${name} yet. Upload a batch or sync a recorder.</p><div class="row"><button class="btn btn--sm" type="button" data-upload="${st.site}">${C.icon('upload')}Upload batch</button><button class="btn btn--sm" type="button" data-sync>${C.icon('sync')}Sync recorder</button></div></div>`;
      $('#audio-sub').textContent = ''; return;
    }
    const evId = o && o.rec === rec.id ? o.ev : null;
    $('#audio-sub').textContent = note || `${rec.events.length} calls · ${rec.noise.length} noise regions`;
    if (specRec === rec.id && spec) { spec.select(evId); return; }
    spec && spec.destroy();
    specRec = rec.id;
    spec = C.mountSpectro($('#spectro'), rec, { height: 210, legend: false, selected: evId, onSelectObs: (id) => select(id, { scroll: true }) });
  }

  /* ==========================================================================
     03 · Camera traps
     ========================================================================== */
  function renderCamera() {
    const frames = Object.values(D.FRAMES).filter((f) => {
      const o = C.obsById(f.obs);
      if (st.site !== 'all' && f.site !== st.site) return false;
      if (st.status && (o ? statusOf(o) : f.status) !== st.status) return false;
      if (st.species && o && o.sp !== st.species) return false;
      if (st.cluster) return false;
      if (st.hour !== null && parseInt(f.time, 10) !== st.hour) return false;
      return true;
    });
    $('#cam-sub').textContent = D.POINTS ? `${frames.length} uploaded` : `${frames.filter((f) => f.match).length} matched with audio`;
    if (st.modality === 'audio') { $('#strip').innerHTML = `<div class="empty"><p>Images are hidden by the modality filter.</p><div class="row"><button class="btn btn--sm" type="button" data-mod-both>Show both</button></div></div>`; $('[data-mod-both]').onclick = () => set({ modality: 'both' }); return; }
    if (!frames.length) {
      const name = st.site !== 'all' ? D.SITES[st.site].name : null;
      $('#strip').innerHTML = `<div class="empty"><p>${st.cluster ? `No camera-trap frames for ${st.cluster}. Clusters here are acoustic only so far.` : name ? `No camera-trap frames from ${name} in this range. Check that the cards were collected on the last visit.` : 'No frames match these filters.'}</p></div>`;
      return;
    }
    $('#strip').innerHTML = `<div class="strip">${(view.nav === 'camera' ? frames : frames.slice(0, 5)).map((f) => C.frameCard(f, f.obs === st.sel)).join('')}</div>`;
    $('#strip').querySelectorAll('.frame').forEach((b) => (b.onclick = (e) => {
      const m = e.target.closest('[data-match]');
      select(m ? m.dataset.match : b.dataset.obs, { scroll: true });
    }));
  }

  /* ==========================================================================
     04 · Unknown clusters (embedding map)
     ========================================================================== */
  const W = 760, H = 430;
  const samplePts = D.POINTS ? null : (() => {
    const r = C.rng(99), out = [], siteKeys = ['avalanche', 'mukurthi', 'upperbhavani', 'bangitappal', 'doddabetta'];
    D.KNOWN_CLUSTERS.forEach(([spk, [cx, cy], n]) => { for (let i = 0; i < n; i++) out.push({ x: cx + C.gauss(r) * 3.6, y: cy + C.gauss(r) * 3.2, s: 'known', sp: spk, site: siteKeys[Math.floor(r() * 5)] }); });
    Object.values(D.CLUSTERS).forEach((c) => { for (let i = 0; i < c.n; i++) out.push({ x: c.center[0] + C.gauss(r) * 2.6, y: c.center[1] + C.gauss(r) * 2.4, s: c.status === 'Dismissed' ? 'noise' : 'unknown', cl: c.id, site: c.sites[Math.floor(r() * c.sites.length)] }); });
    D.NOISE_CLOUDS.forEach(([lab, [cx, cy]]) => { for (let i = 0; i < 26; i++) out.push({ x: cx + C.gauss(r) * 3.4, y: cy + C.gauss(r) * 3.4, s: 'noise', nz: lab, site: siteKeys[Math.floor(r() * 4)] }); });
    for (let i = 0; i < 30; i++) { const a = D.KNOWN_CLUSTERS[Math.floor(r() * 8)][1]; out.push({ x: a[0] + C.gauss(r) * 7, y: a[1] + C.gauss(r) * 7, s: 'ambiguous', site: siteKeys[Math.floor(r() * 5)] }); }
    return out.map((p) => ({ ...p, x: Math.max(2, Math.min(98, p.x)), y: Math.max(3, Math.min(97, p.y)) }));
  })();
  function renderScatter() {
    const x = (v) => v / 100 * W, y = (v) => v / 100 * H, pts = D.POINTS || samplePts, big = D.POINTS ? 2.6 : 1;
    const col = { known: 'var(--lichen)', unknown: 'var(--unknown)', ambiguous: 'var(--ambig)', noise: 'var(--noise)' };
    const dim = (p) => (st.site !== 'all' && p.site !== st.site) || (st.status && p.s !== st.status) || (st.cluster && p.cl !== st.cluster) || (st.species && p.sp !== st.species);
    let g = '';
    // faint grid like graph paper
    for (let i = 1; i < 10; i++) g += `<line x1="${x(i * 10)}" y1="0" x2="${x(i * 10)}" y2="${H}" stroke="var(--rule-soft)" stroke-width=".5"/><line x1="0" y1="${y(i * 10)}" x2="${W}" y2="${y(i * 10)}" stroke="var(--rule-soft)" stroke-width=".5"/>`;
    pts.forEach((p) => {
      const k = p.s === 'known' ? (st.species === p.sp ? 'var(--known)' : col.known) : col[p.s];
      g += `<circle class="dot" cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="${(p.s === 'unknown' ? 2.6 : 2.1) * big}" ${p.id ? `data-pt="${p.id}" style="cursor:pointer"` : ''} fill="${k}" opacity="${dim(p) ? .12 : p.s === 'known' ? .85 : .9}">${p.title ? `<title>${C.esc(p.title)}</title>` : ''}</circle>`;
    });
    // known labels
    D.KNOWN_CLUSTERS.forEach(([spk, [cx, cy]]) => { g += `<text class="klabel" data-sp="${spk}" x="${x(cx) + 14}" y="${y(cy) - 12}">${C.esc(C.sp(spk).common)}</text>`; });
    D.NOISE_CLOUDS.forEach(([lab, [cx, cy]]) => { g += `<text class="nlabel" x="${x(cx)}" y="${y(cy) - 16}" text-anchor="middle">${lab}</text>`; });
    // unknown hulls
    Object.values(D.CLUSTERS).forEach((c) => {
      const P = pts.filter((p) => p.cl === c.id).map((p) => [x(p.x), y(p.y)]);
      if (!P.length) return;
      // small groups of uploads: draw around a ring at each dot, so two or three dots still get an outline
      const hull = d3.polygonHull(c.upload ? P.flatMap(([a, b]) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [a + 12 * Math.cos(k * Math.PI / 4), b + 12 * Math.sin(k * Math.PI / 4)])) : P); if (!hull) return;
      const [cx, cy] = d3.polygonCentroid(hull);
      const pad = hull.map(([hx, hy]) => { const dx = hx - cx, dy = hy - cy, d = Math.hypot(dx, dy) || 1; return [hx + dx / d * 9, hy + dy / d * 9]; });
      const line = d3.line().curve(d3.curveCatmullRomClosed.alpha(.6));
      const top = Math.min(...pad.map((p) => p[1]));
      g += `<g class="hull ${c.status === 'Dismissed' ? 'is-dismissed' : ''} ${st.cluster === c.id ? 'is-sel' : ''}" data-cl="${c.id}" tabindex="0" role="button" aria-label="Cluster ${c.id}, ${c.group}"><path d="${line(pad)}"/><text x="${cx}" y="${top - 6}" text-anchor="middle">${C.esc(c.name || c.id)}</text></g>`;
    });
    $('#scatter').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Embedding map: each dot is an observation">${g}</svg>`;
    $('#scatter').querySelectorAll('[data-pt]').forEach((d) => (d.onclick = () => select(d.dataset.pt, { scroll: true })));
    $('#scatter').querySelectorAll('.hull').forEach((h) => { h.onclick = () => openCluster(h.dataset.cl); h.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCluster(h.dataset.cl); } }; });
    $('#scatter').querySelectorAll('.klabel').forEach((t) => (t.onclick = () => set({ species: st.species === t.dataset.sp ? null : t.dataset.sp })));
  }
  function openCluster(id) {
    C.openCluster(id, {
      onFilter: (cid) => { set({ cluster: cid, status: null }); document.getElementById('p-results').scrollIntoView({ behavior: 'smooth' }); },
      onNoise: (cid) => B.setQueueStatus(cid, 'Dismissed').then(() => set({})), onUndo: (cid) => B.setQueueStatus(cid, 'New').then(() => { set({}); C.toast('Restored.'); }),
      onNamed: () => set({}),
    });
  }

  /* ==========================================================================
     07 · Investigation queue
     ========================================================================== */
  const queueOverride = {};
  /* measured on labelled public files, see ml/calibrate.py */
  function renderAccuracy() {
    const A = window.ACCURACY, p = A.photos, s = A.sounds, pc = (v) => `${Math.round(v * 100)}%`, of = (o) => `${o.right} of ${o.n}`;
    $('#acc-sub').textContent = `${p.files + p.unfamiliar.n} photos and ${s.files + s.unfamiliar.n} recordings from iNaturalist with community-agreed names, scored on people whose files the model never saw`;
    const row = (t, a, b, c, d) => `<tr><td>${t}</td><td class="num">${a}</td><td class="num"><b>${b}</b></td><td class="num">${c}</td><td class="num"><b>${d}</b></td></tr>`;
    const bins = (k, name) => `<div><h3>${name}</h3><table class="tbl"><thead><tr><th>When it says</th><th class="num">It was right</th><th class="num">Files</th></tr></thead><tbody>${[...k.reliability].reverse().map((b) => `<tr><td>${pc(b.said)}</td><td class="num"><b>${pc(b.true)}</b></td><td class="num">${b.n}</td></tr>`).join('')}</tbody></table></div>`;
    $('#accuracy').innerHTML = `<div class="acc__main"><table class="tbl"><thead><tr><th>Check</th><th class="num">Photos, standard model</th><th class="num">Photos, here</th><th class="num">Sounds, standard model</th><th class="num">Sounds, here</th></tr></thead><tbody>
      ${row('Best guess is the right species', pc(p.top1.before), pc(p.top1.after), pc(s.top1), pc(s.top1))}
      ${row('Marked “known”, and right', of(p.known.before), of(p.known.after), of(s.known.before), of(s.known.after))}
      ${row('Unfamiliar species wrongly marked “known”', `${p.unfamiliar.accepted_before} of ${p.unfamiliar.n}`, `${p.unfamiliar.accepted} of ${p.unfamiliar.n}`, `${s.unfamiliar.accepted_before} of ${s.unfamiliar.n}`, `${s.unfamiliar.accepted} of ${s.unfamiliar.n}`)}
      ${row('Local species hidden from the model, wrongly marked “known”', '–', `${p.hidden.accepted} of ${p.hidden.n}`, `${s.hidden.accepted_before} of ${s.hidden.n}`, `${s.hidden.accepted} of ${s.hidden.n}`)}
      ${row('Grouped files that belong with their group', pc(p.groups.before.purity), pc(p.groups.after.purity), pc(s.groups.before.purity), pc(s.groups.after.purity))}
      ${row('Files that found a group', pc(p.groups.before.grouped), pc(p.groups.after.grouped), pc(s.groups.before.grouped), pc(s.groups.after.grouped))}
      </tbody></table><p class="acc__note">${p.species} photo species and ${s.species} sound species from South India. These are clear pictures and recordings chosen by people, so real camera traps and recorders will do worse. Photo confidence below 70% is cautious on purpose, to keep unknown animals from being named.</p></div>
      ${bins(p, 'Photo confidence')}${bins(s, 'Sound confidence')}`;
  }
  if (window.ACCURACY && $('#accuracy')) renderAccuracy();

  function renderQueue() {
    const rows = D.QUEUE.filter((q) => (st.site === 'all' || q.siteIds.includes(st.site)) && !['Confirmed', 'Dismissed'].includes(queueOverride[q.id] || q.status)).slice(0, view.nav === 'queue' ? 50 : 5);
    const rs = (s) => ({ New: 'new', 'Under review': 'review', Confirmed: 'confirmed', Dismissed: 'dismissed' }[s]);
    if (!rows.length) { $('#queue').innerHTML = '<p class="muted" style="margin:0;font-size:13px">Nothing waiting at this site. New clusters show up here as they recur.</p>'; return; }
    $('#queue').innerHTML = rows.map((q, i) => {
      const stt = queueOverride[q.id] || q.status;
      return `<button type="button" class="qrow ${st.cluster === q.id || st.sel === q.id ? 'is-hl' : ''}" data-q="${q.id}" data-kind="${q.kind}">
        <span class="rank">${i + 1}</span>
        <span class="qmain"><span class="qtop"><b class="qid ${q.kind === 'cluster' ? 'rust' : ''}">${C.esc(q.name || q.id)}</b><i>${C.esc(q.group)}</i></span><span class="reason">${C.esc(q.reason)}</span>
          <span class="qmeta"><span class="rstat rstat--${rs(stt)}">${stt}</span>${q.who ? `<span>${C.esc(q.who[1])}</span>` : '<span>Unassigned</span>'}</span></span>
        <span class="qnov">${q.novelty == null ? '' : `${C.conf(q.novelty, q.novelty >= .6 ? 'unknown' : 'ambiguous')}<small>novelty</small>`}</span></button>`;
    }).join('');
    $('#queue').querySelectorAll('.qrow').forEach((b) => (b.onclick = () => {
      if (b.dataset.kind === 'cluster' && D.CLUSTERS[b.dataset.q]) openCluster(b.dataset.q);
      else { select(b.dataset.q); document.getElementById('p-results').scrollIntoView({ behavior: 'smooth' }); }
    }));
  }
  /* the ranked list as a printable page; the browser's print window saves it as a PDF */
  function printReport() {
    const rows = D.QUEUE.map((q) => ({ ...q, status: queueOverride[q.id] || q.status })).filter((q) => (st.site === 'all' || q.siteIds.includes(st.site)) && !['Confirmed', 'Dismissed'].includes(q.status));
    const el = document.querySelector('.report') || document.body.appendChild(Object.assign(document.createElement('section'), { className: 'report' }));
    el.innerHTML = `<h1>Investigation priorities</h1>
      <p>GhostWatch AI · ${st.site === 'all' ? 'All sites' : D.SITES[st.site].name} · ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <p><b>${D.POINTS ? 'Source: files uploaded and analysed in this browser.' : 'Source: sample season. This is invented example data, not a field record.'}</b></p>
      <table><thead><tr><th>#</th><th>Item</th><th>Likely group</th><th>Times found</th><th>Sites</th><th>Status</th><th>Reviewer</th><th>Why it matters</th></tr></thead><tbody>${rows.map((q, i) =>
        `<tr><td>${i + 1}</td><td>${C.esc(q.name || q.id)}</td><td>${C.esc(q.group)}</td><td>${q.heard}</td><td>${q.siteIds.map((s) => C.esc(D.SITES[s] ? D.SITES[s].name : s)).join(', ')}</td><td>${C.esc(q.status)}</td><td>${q.who ? C.esc(q.who[1]) : 'Not assigned'}</td><td>${C.esc(q.reason)}</td></tr>`).join('') || '<tr><td colspan="8">Nothing is waiting for review.</td></tr>'}</tbody></table>
      <p>Species names suggested by a model are not confirmed until a person has reviewed them.</p>`;
    window.print();
  }
  const menu = $('#export');
  menu.querySelector(':scope > button').onclick = (e) => { e.stopPropagation(); menu.classList.toggle('open'); menu.querySelector(':scope > button').setAttribute('aria-expanded', menu.classList.contains('open')); };
  document.addEventListener('click', () => menu.classList.remove('open'));
  menu.querySelectorAll('[data-export]').forEach((b) => (b.onclick = () => {
    menu.classList.remove('open');
    if (b.dataset.export === 'csv') {
      const head = ['rank', 'id', 'likely_group', 'novelty', 'times_heard', 'sites', 'ecological_fit', 'status', 'reviewer', 'reason', 'source'];
      const source = D.POINTS ? 'uploaded files' : 'SAMPLE SEASON (invented example data)';
      const rows = D.QUEUE.filter((q) => (st.site === 'all' || q.siteIds.includes(st.site)) && !['Confirmed', 'Dismissed'].includes(queueOverride[q.id] || q.status)).map((q, i) => [i + 1, q.id, q.group, q.novelty ?? '', q.heard, q.sites, q.fit, queueOverride[q.id] || q.status, q.who ? q.who[1] : '', q.reason, source]);
      const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `ghostwatch-investigation-priorities-${D.POINTS ? new Date().toISOString().slice(0, 10) : '2026-12-19'}.csv`; a.click();
      C.toast(`Exported ${rows.length} rows as CSV`);
    } else printReport();
  }));

  /* ---------- keyboard: J/K, Space, N, U, Enter, Esc, ? ---------- */
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    const rows = visible(), i = rows.findIndex((o) => o.id === st.sel);
    const k = e.key.toLowerCase();
    if (k === 'j' || k === 'k') { e.preventDefault(); const n = rows[Math.max(0, Math.min(rows.length - 1, (i < 0 ? 0 : i + (k === 'j' ? 1 : -1))))]; if (n) { if (!showAll && rows.indexOf(n) >= 6) showAll = true; select(n.id, { scroll: true }); } }
    else if (e.key === ' ') { if (e.target.closest('button, a, [role=button]')) return; e.preventDefault(); spec && spec.toggle(); }
    else if (k === 'n' || k === 'u') {
      const o = C.obsById(st.sel); if (!o) return;
      const prev = overrides[o.id], to = k === 'n' ? 'noise' : 'unknown';
      const before = statusOf(o);
      const revert = () => { if (prev) overrides[o.id] = prev; else delete overrides[o.id]; set({}); };
      overrides[o.id] = to; set({});
      B.setStatus(o.id, to).then(() => {
        C.toast(`${o.id} marked as ${C.STATUS[to].toLowerCase()}${o.upload ? ' · saved in this browser' : B.demo ? ' (demo, not saved)' : ''}`, { label: 'Undo', fn: () => { revert(); B.setStatus(o.id, before).catch((err) => C.toast(B.explain(err))); } });
      }).catch((err) => { revert(); C.toast(B.explain(err)); });
    }
    else if (e.key === 'Enter' && st.sel && !e.target.closest('button, a, [role=button]')) location.href = `observation.html?id=${st.sel}`;
    else if (e.key === 'Escape') { if (document.querySelector('.drawer.open')) C.closeCluster(); else if (document.querySelector('.sheet.open')) C.toggleSheet(false); }
    else if (e.key === '?') C.toggleSheet(true);
  });

  /* ---------- wire up ---------- */
  if (D.POINTS && D.OBS.length) st.sel = (D.OBS.find((o) => o.id === new URLSearchParams(location.search).get('sel')) || D.OBS[0]).id;
  subs.push(() => { const v = visible(); if (v.length && !v.some((o) => o.id === st.sel)) st.sel = v[0].id; renderFilters(); renderResults(); renderConf(); renderAudio(); renderCamera(); renderScatter(); renderQueue(); });

  function openView() {
    view = VIEWS[location.hash.slice(1)] || EVERYTHING;
    document.querySelectorAll('.grid > .panel').forEach((p) => {
      const at = view.show ? view.show.indexOf(p.id) : 0, main = view.show && view.show.length === 3 && at === 0;
      p.hidden = at < 0; p.style.order = main ? -1 : ''; p.style.gridColumn = main ? '1 / -1' : '';
      p.style.scrollMarginTop = view.show && at === 0 ? '100vh' : '';   // the browser's own jump to #section then stops at the page top
    });
    document.querySelector('.page-head h1').textContent = view.title;
    document.title = `${view.show ? view.title : 'Explore'} · GhostWatch AI`;
    document.querySelector('.seg[aria-label="Modality"]').closest('.ctl').hidden = !!view.only;
    document.querySelectorAll('#side nav a').forEach((a) => { if (view.nav && a.hash === location.hash && a.pathname === location.pathname) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    showAll = false;
    set({ modality: 'both', status: null, cluster: null });
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', openView);
  // choosing the item you are already on goes back to its top
  document.querySelector('#side nav').addEventListener('click', (e) => { const a = e.target.closest('a'); if (a && a.href === location.href) { e.preventDefault(); openView(); } });
  openView();
});
