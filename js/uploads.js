/* Canopy — the visitor's own uploads as dashboard data.

   Each analysed file is kept in this browser (IndexedDB): the service's answer, its spectrogram or a
   thumbnail, and a small fingerprint. Nothing is stored on the server. The dashboard then shows either
   "your uploads" (all real) or the built-in sample season, never a mix of the two. */
(function () {
  const C = window.Canopy, B = C.backend, U = (C.uploads = {});
  const VIEW = 'canopy-view', KEEP_AUDIO_MB = 25;
  // poached or persecuted animals: the page then warns against sharing the place
  const SENSITIVE = /^(panthera (pardus|tigris)|elephas maximus|melursus ursinus|manis crassicaudata|loris lydekkerianus|nilgiritragus hylocrius)\b/i;
  const OTHER = { blank: 'Empty frame', human: 'Person', vehicle: 'Vehicle', noise: 'Noise only' };
  let rows = [], groups = { points: [], clusters: [] };

  /* ---------- storage ---------- */
  const open = () => new Promise((res, rej) => {
    const q = indexedDB.open(B.session ? `canopy-uploads-${B.session.user.id}` : 'canopy-uploads', 1)   /* each account has its own */;
    q.onupgradeneeded = () => { q.result.createObjectStore('files', { keyPath: 'id' }); q.result.createObjectStore('meta'); };
    q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
  });
  const run = async (store, mode, fn) => {
    const db = await open();
    try {
      return await new Promise((res, rej) => {
        const tx = db.transaction(store, mode), r = fn(tx.objectStore(store));
        tx.oncomplete = () => res(r && r.result); tx.onerror = tx.onabort = () => rej(tx.error);
      });
    } finally { db.close(); }
  };
  const save = (row) => run('files', 'readwrite', (s) => s.put(row));
  const saveGroups = () => run('meta', 'readwrite', (s) => s.put(groups, 'groups'));
  const find = (id) => rows.find((r) => r.id === id);
  U.has = (id) => !!find(id);

  /* ---------- adding results ---------- */
  const thumb = async (file) => {
    const bmp = await createImageBitmap(file), k = Math.min(1, 640 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height); bmp.close();
    return { src: cv.toDataURL('image/jpeg', .8), w: cv.width, h: cv.height };
  };
  U.add = async (result, file, site, kind) => {
    // same file at the same site = same observation, so uploading it twice doesn't count it twice
    const id = `UP-${(result.sha256 || Math.random().toString(16).slice(2)).slice(0, 10)}-${site.slice(0, 3)}`.toUpperCase();
    const old = find(id) || {};
    const row = { id, site, kind, name: file.name, size: file.size, added: old.added || Date.now(), result, ext: old.ext || null, review: old.review || null, notes: old.notes || [], group: old.group || null,
      thumb: kind === 'image' ? await thumb(file).catch(() => null) : null,
      blob: kind === 'audio' && file.size <= KEEP_AUDIO_MB * 1048576 ? new Blob([await file.arrayBuffer()], { type: file.type }) : null };
    await save(row);
    rows = [row, ...rows.filter((r) => r.id !== id)];
    return id;
  };
  U.setExternal = (id, ext) => { const r = find(id); if (!r) return; r.ext = ext; return save(r); };

  /* ---------- meaning of a row ---------- */
  const statusOf = (r) => r.review || (OTHER[r.result.status] ? 'noise' : r.result.status);
  // reviewers have the last word: a file they called known or noise is no longer an unfamiliar one
  const unfamiliar = (r) => (r.review ? r.review === 'unknown' : !!r.result.unfamiliar);
  const labelOf = (r) => {
    const t = r.result.top, st = statusOf(r);
    if (st === 'noise') return OTHER[r.result.status] || 'Marked as noise';
    if (!t || st === 'unknown') return r.kind === 'audio' ? 'Unidentified sound' : 'Unidentified animal';
    return t.common.charAt(0).toUpperCase() + t.common.slice(1);
  };
  const when = (r) => new Date(r.result.recorded_at || r.added);

  // files analysed before the fingerprints changed can't be compared with new ones: they carry no model name
  const groupable = (r) => statusOf(r) !== 'noise' && r.result.evidence && r.result.evidence.embedding && r.result.evidence.fingerprint;
  U.recluster = async () => {
    const items = rows.filter(groupable)
      .map((r) => ({ id: r.id, kind: r.kind, embedding: r.result.evidence.embedding, unfamiliar: unfamiliar(r), label: unfamiliar(r) || statusOf(r) !== 'known' ? '' : labelOf(r) }));
    if (items.length) {
      groups = await C.fetchJSON(`${C.analysisUrl}/cluster`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: items.slice(0, 1000) }) }, 30000);
    } else groups = { points: [], clusters: [] };
    await saveGroups();
  };

  /* ---------- rows -> the dashboard's data shape (see js/data.js) ---------- */
  const short = (s) => (s.length > 18 ? s.slice(0, 16) + '…' : s);
  const pad = (n) => String(n).padStart(2, '0');
  const day = (d, y) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) });
  const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const gapText = (ms) => (ms < 5400000 ? `${Math.max(1, Math.round(ms / 60000))} minutes` : `${Math.round(ms / 3600000)} hours`);
  const poor = (r) => (r.result.evidence || {}).quality || [];
  const explain = (r, f) => {
    const x = r.result, n = (x.detections || []).length, t = x.top, out = [];
    if (r.kind === 'audio') out.push(n ? `BirdNET matched ${n} moment${n > 1 ? 's' : ''} in this ${Math.round((x.evidence || {}).duration_s || 0)}-second clip.` : 'BirdNET matched no species in this clip.');
    else out.push(n ? `MegaDetector found ${n} subject${n > 1 ? 's' : ''}; SpeciesNet then named what is inside the box.` : 'MegaDetector found no animal, person or vehicle.');
    if (t && statusOf(r) === 'unknown') out.push(`The closest guess is ${t.common} at ${t.confidence.toFixed(2)}, too weak to use.`);
    out.push(...(x.notes || []));
    if (t && t.measured) out.push(`In tests, answers scored like this were right about ${Math.round(t.confidence * 100)}% of the time.`);
    const also = (x.others || {}).species || [], together = also.filter((s) => s.overlaps);
    if (together.length) out.push(`Overlapping calls: ${together.map((s) => `${s.common} (${s.confidence.toFixed(2)})`).join(', ')} in the same 3 seconds.`);
    if (also.length > together.length) out.push(`Also heard in this clip: ${also.filter((s) => !s.overlaps).map((s) => `${s.common} (${s.confidence.toFixed(2)})`).join(', ')}.`);
    if ((x.others || {}).animals) out.push(`${x.others.animals} animals are visible in this photo.`);
    if (poor(r).length) out.push(`File quality: ${poor(r).join(', ')}.`);
    if (r.ext && r.ext.out_of_range) out.push(r.ext.out_of_range);
    if (f && f.conflict) {
      const p = find(f.partner), a = r.result.top, b = p.result.top;
      const names = `The ${r.kind === 'image' ? 'photo' : 'recording'} says ${a.common} (${a.confidence.toFixed(2)}); the ${p.kind === 'image' ? 'photo' : 'recording'} ${p.name}, ${gapText(f.gap)} apart, says ${b.common} (${b.confidence.toFixed(2)}).`;
      out.push(f.winner ? `${names} The ${find(f.winner).kind === 'image' ? 'photo' : 'recording'} is clearly stronger, so ${find(f.winner).result.top.common} is used${f.conf < find(f.winner).result.top.confidence ? ', with less confidence' : ''}.` : `${names} Neither is clearly stronger, so no name is accepted until a person has checked.`);
    } else if (f) {
      const p = find(f.partner), what = p.kind === 'image' ? 'photo' : 'recording';
      out.push(f.gap === null ? `A ${what} from this site (${p.name}) shows the same species. The files don’t both carry a time, so the confidence was not raised.`
        : `A ${what} from this site (${p.name}), ${gapText(f.gap)} apart, shows the same species. Together: ${f.conf.toFixed(2)}, against ${r.result.top.confidence.toFixed(2)} alone.${f.status === 'ambiguous' && statusOf(r) === 'ambiguous' && statusOf(p) === 'ambiguous' ? ' Neither was sure by itself, so a person should still check.' : ''}`);
    }
    if (!f && t && !OTHER[x.status]) out.push(r.kind === 'audio' ? 'No matching photo from this site, so this rests on sound and location.' : 'No matching recording from this site, so this rests on the photo and location.');
    if (r.review) out.push(`A reviewer marked this as ${C.STATUS[r.review].toLowerCase()}; the model said ${(OTHER[x.status] || C.STATUS[x.status]).toLowerCase()}.`);
    return out.map(C.esc).join(' ');
  };

  // a second species drawn over the same seconds as a stronger one
  const overlapping = (all, e) => all.some((o) => o.key !== e.key && o.confidence > e.confidence && o.confidence >= .4 && e.confidence >= .4 && o.t0 < e.t1 && e.t0 < o.t1);

  function build(D) {
    const list = rows.slice().sort((a, b) => when(b) - when(a)), real = {}, live = new Map(rows.map((r) => [r.id, r]));
    // groups as last computed, minus anything reviewed since
    const clusters = groups.clusters.map((c) => ({ ...c, rows: c.members.map((m) => live.get(m)).filter((r) => r && statusOf(r) !== 'noise' && unfamiliar(r)) })).filter((c) => c.rows.length > 1);
    const clusterOf = {}; clusters.forEach((c) => c.rows.forEach((r) => (clusterOf[r.id] = c.id)));
    const SPECIES = {}, REC = {}, FRAMES = {};
    const pairs = window.fuseSources(rows.filter((r) => r.result.top).map((r) => ({ id: r.id, kind: r.kind, site: r.site, sci: r.result.top.scientific, group: r.result.top.group || null, poor: poor(r).length > 0, conf: r.result.top.confidence, status: statusOf(r), reviewed: !!r.review,
      at: r.result.recorded_at ? +new Date(r.result.recorded_at) : null, outOfArea: !!(r.result.out_of_area || (r.ext && r.ext.out_of_range)) })));

    const OBS = list.map((r) => {
      const x = r.result, t = x.top, ev = x.evidence || {}, both = pairs[r.id], mate = both && find(both.partner).result.top, st = both ? both.status : statusOf(r), d = when(r), own = t ? t.confidence : 0, conf = both ? both.conf : own, decided = both && both.conflict && both.winner ? find(both.winner) : null, label = labelOf(decided || r), t1 = decided ? decided.result.top : t;
      const spId = `${r.kind}:${st === 'unknown' ? 'unknown' : st === 'noise' ? 'noise-' + x.status : t1.key}`;
      SPECIES[spId] = { sensitive: st !== 'unknown' && st !== 'noise' && SENSITIVE.test(t1.scientific || ''), common: label, sci: st === 'known' || st === 'ambiguous' ? t1.scientific || '' : '', sil: st === 'noise' ? 'noise' : t1 && t1.group === 'aves' ? 'bird' : r.kind === 'image' ? 'paw' : st === 'unknown' ? 'noise' : 'bird' };
      const o = { id: r.id, upload: true, file: r.name, date: day(d), fullDate: day(d, true), time: clock(d), timeLabel: x.recorded_at ? 'Recorded' : 'Uploaded',
        site: r.site, sp: spId, status: st, modelStatus: x.status, source: both ? 'both' : r.kind, kind: r.kind, partner: both ? both.partner : null, conflict: !!(both && both.conflict), decided: !!decided, lookalike: r.kind === 'image' && x.status === 'ambiguous' && !!x.unfamiliar && !x.out_of_area && !!(t && t.species_level), lowq: poor(r), conf, cluster: clusterOf[r.id] || null, outOfRange: !!(x.out_of_area || (r.ext && r.ext.out_of_range)),
        audio: r.kind === 'audio' ? { label: t ? t.common : label, conf: own } : mate ? { label: mate.common, conf: mate.confidence } : null, image: r.kind === 'image' ? { label: t ? t.common : label, conf: own } : mate ? { label: mate.common, conf: mate.confidence } : null,
        habitat: x.habitat ? { text: x.habitat.text, conf: x.habitat.score } : { text: '', conf: 0 }, uncertainty: 1 - conf, explain: explain(r, both), whyNot: null,
        tax: (x.candidates || []).map((c) => [C.esc(c.common), c.confidence]), notes: r.notes,
        model: both ? 'BirdNET 2.4, MegaDetector + SpeciesNet' : r.kind === 'audio' ? 'BirdNET 2.4' : 'MegaDetector + SpeciesNet' };
      if (r.kind === 'audio' && ev.spectrogram) {
        o.rec = `REC-${r.id.slice(3)}`; const s0 = ev.segment_start_s, h = new Date(d.getTime() + s0 * 1000);
        // very weak guesses only clutter the picture; the best match is always drawn
        const evs = ev.events.filter((e) => e.confidence >= .3 || (t && e.key === t.key)).map((e, i) => ({ id: `e${i}`, label: e.common, key: e.key, status: t && e.key === t.key ? st : 'ambiguous', tint: overlapping(ev.events, e) ? 2 : 0, labelPos: overlapping(ev.events, e) ? 'below' : '', conf: e.confidence, t0: e.t0, t1: e.t1, f0: e.f0, f1: e.f1, obs: r.id }));
        const mine = evs.filter((e) => t && e.key === t.key).sort((a, b) => b.conf - a.conf)[0];
        o.ev = mine ? mine.id : null;
        REC[o.rec] = { id: o.rec, site: r.site, recorder: C.esc(r.name), device: `from ${Math.round(s0)} s of ${Math.round(ev.duration_s)} s`, sr: 'analysed at 48 kHz', date: day(d, true), start: [h.getHours(), h.getMinutes(), h.getSeconds()],
          duration: Math.max(1, ev.segment_s), fmax: ev.fmax_khz, events: evs, noise: [], image: ev.spectrogram, peaks: ev.peaks, blob: r.blob, offset: s0 };
      }
      if (r.kind === 'image' && r.thumb) {
        o.frame = `IMG-${r.id.slice(3)}`;
        FRAMES[o.frame] = { id: o.frame, site: r.site, cam: 'Upload', date: day(d, true), time: clock(d), temp: '', scene: 'day', label: labelOf(r), status: st, conf: own, lowq: poor(r).length > 0, animals: (x.others || {}).animals || 0, obs: r.id, photo: r.thumb.src, pw: r.thumb.w, ph: r.thumb.h, boxes: (x.detections || []).map((b) => b.bbox).filter(Boolean) };
      }
      real[r.id] = o;
      return o;
    });
    // a combined observation shows both files: its own, and the one that backs it up
    OBS.filter((o) => o.partner).forEach((o) => {
      const p = real[o.partner];
      if (o.kind === 'audio') o.frame = p.frame; else { o.rec = p.rec; o.ev = p.ev; }
      if (o.kind === 'image' && !o.conflict && FRAMES[o.frame]) FRAMES[o.frame].match = { obs: p.id, time: p.time };
    });

    const picture = (r) => (r.kind === 'audio' ? (r.result.evidence || {}).spectrogram : r.thumb && r.thumb.src);
    const CLUSTERS = Object.fromEntries(clusters.map((c) => {
      const ds = c.rows.map(when).sort((a, b) => a - b), tops = c.rows.map((r) => r.result.top && r.result.top.common).filter(Boolean);
      const guess = tops.sort((a, b) => tops.filter((v) => v === b).length - tops.filter((v) => v === a).length)[0] || null;
      const bands = c.rows.map((r) => (r.result.evidence || {}).band_khz).filter(Boolean);
      const name = c.rows.map((r) => r.group).filter(Boolean)[0] || null, timed = c.rows.some((r) => r.result.recorded_at);
      return [c.id, { id: c.id, upload: true, kind: c.kind, name, guess, group: c.kind === 'audio' ? 'Similar sounds' : 'Similar animals', level: '', gconf: c.cohesion, detections: c.rows.length, sites: [...new Set(c.rows.map((r) => r.site))],
        first: day(ds[0]), last: day(ds[ds.length - 1]), hours: timed ? `${clock(ds[0]).slice(0, 5)}–${clock(ds[ds.length - 1]).slice(0, 5)}` : 'Recording times not in the files', freq: bands.length ? `${Math.min(...bands.map((b) => b[0])).toFixed(1)}–${Math.max(...bands.map((b) => b[1])).toFixed(1)} kHz` : 'Photos',
        nearest: c.nearest ? [c.nearest.label, c.nearest.similarity] : null, status: 'New', taxa: `${c.kind === 'audio' ? 'Sounds' : 'Photos'} · grouped by similarity`, note: '',
        samples: c.rows.slice(0, 3).filter(picture).map((r) => ({ id: r.id, src: picture(r), cap: short(r.name) })) }];
    }));

    // most worth a person's time first: repeated unknowns, then unexpected species, then single doubts
    const QUEUE = [
      ...Object.values(CLUSTERS).map((c) => ({ id: c.id, name: c.name, kind: 'cluster', group: c.group, novelty: c.nearest ? Math.max(0, 1 - c.nearest[1]) : null, rank: 100 + c.detections, heard: c.detections, sites: c.sites.length, siteIds: c.sites,
        reason: `${c.detections} similar ${c.kind === 'audio' ? 'sounds' : 'photos'} at ${c.sites.length} site${c.sites.length > 1 ? 's' : ''}, none matched to a species expected here` })),
      ...OBS.filter((o) => o.conflict && o.kind === 'audio').map((o) => ({ id: o.id, name: short(o.file), kind: 'obs', group: `${o.audio.label} or ${o.image.label}?`, novelty: null, heard: 1, sites: 1, siteIds: [o.site], rank: pairs[o.id].winner ? 45 : 90,
        reason: `Sound and photo disagree: ${o.audio.label} (${o.audio.conf.toFixed(2)}) against ${o.image.label} (${o.image.conf.toFixed(2)})${pairs[o.id].winner ? '. The stronger one was used; please check' : ''}` })),
      ...OBS.filter((o) => !o.conflict && !o.cluster && !live.get(o.id).review && (o.status === 'unknown' || o.status === 'ambiguous' || (o.status === 'known' && o.outOfRange))).map((o) => ({ id: o.id, name: short(o.file), kind: 'obs', group: SPECIES[o.sp].common, novelty: null, heard: 1, sites: 1, siteIds: [o.site],
        rank: o.outOfRange ? 50 + o.conf : o.status === 'unknown' ? 30 : 10 - o.conf,
        reason: o.outOfRange ? 'Species not expected at this site: check for a misidentification or a new record' : o.status === 'unknown' ? 'No species matched, and nothing similar uploaded yet' : 'The model is not sure enough to confirm this' })),
    ].sort((a, b) => b.rank - a.rank).map((q) => ({ ...q, fit: '', status: 'New', who: null }));

    const known = new Set(OBS.filter((o) => o.status === 'known').map((o) => (SPECIES[o.sp].sci || o.sp).toLowerCase())), count = (s) => OBS.filter((o) => o.status === s).length;
    const loners = OBS.filter((o) => o.status === 'unknown' && !o.cluster).length, noise = count('noise');
    const top = Object.values(CLUSTERS).sort((a, b) => b.detections - a.detections)[0];
    Object.assign(D, {
      OBS, REC, FRAMES, CLUSTERS, QUEUE, SPECIES: { ...D.SPECIES, ...SPECIES }, KNOWN_CLUSTERS: [],
      NOISE_CLOUDS: ['audio', 'image'].filter((k) => groups.points.some((p) => p.kind === k)).map((k, i, a) => [k === 'audio' ? 'Sounds' : 'Photos', [a.length === 1 ? 50 : i ? 75 : 25, 6]]),
      POINTS: groups.points.filter((p) => real[p.id] && real[p.id].status !== 'noise').map((p) => { const o = real[p.id]; return { id: p.id, x: p.x, y: p.y, s: o.status, sp: o.sp, site: o.site, cl: o.cluster, title: `${SPECIES[o.sp].common} · ${o.file}` }; }),
      HEADLINE: { species_confirmed: known.size, possible_unknowns: clusters.length + loners, ambiguous: count('ambiguous'), noise_filtered: noise, noise_share: OBS.length ? Math.round(noise / OBS.length * 100) : 0 },
      NAV: { recordings: OBS.filter((o) => o.kind === 'audio').length, camera: OBS.filter((o) => o.kind === 'image').length, clusters: clusters.length, queue: QUEUE.length },
      INSIGHTS: [`${OBS.length} file${OBS.length === 1 ? '' : 's'} analysed at ${new Set(OBS.map((o) => o.site)).size} site${new Set(OBS.map((o) => o.site)).size === 1 ? '' : 's'}`,
        top ? `${top.name || top.id} groups ${top.detections} similar ${top.kind === 'audio' ? 'sounds' : 'photos'}` : 'No groups yet: similar unknown files will be grouped here', `${QUEUE.length} item${QUEUE.length === 1 ? '' : 's'} waiting for review`],
    });
  }

  /* ---------- which view ---------- */
  const view = () => { try { return localStorage.getItem(VIEW) || 'sample'; } catch (e) { return 'sample'; } };
  U.show = (v, href) => { try { localStorage.setItem(VIEW, v); } catch (e) { /* private mode: falls back to the sample view */ } location.href = href || location.pathname.split('/').pop() || 'dashboard.html'; };
  let showing = false;
  const refresh = () => { if (showing) build(window.CANOPY); };

  const banner = B.bannerHTML;
  B.bannerHTML = () => {
    const n = rows.length, s = n === 1 ? '' : 's';
    if (showing) return `<div class="banner banner--uploads"><span>Showing your ${n} upload${s}, analysed by the real models and kept only in this browser.</span><button type="button" class="btn-text" data-view="sample">Show sample season</button><button type="button" class="btn-text" data-clear-uploads>Delete my uploads</button></div>`;
    return (B.demo ? '' : banner()) + `<div class="banner banner--uploads"><span>Sample season: invented example data. Upload a recording or photo to see real results.</span>${n ? `<button type="button" class="btn-text" data-view="uploads">Show my ${n} upload${s}</button>` : ''}</div>`;
  };
  document.addEventListener('click', async (e) => {
    const v = e.target.closest('[data-view]');
    if (v) U.show(v.dataset.view, 'dashboard.html');
    if (e.target.closest('[data-clear-uploads]') && confirm(`Delete all ${rows.length} uploads and their results from this browser? This can't be undone.`)) {
      await run('files', 'readwrite', (s) => s.clear()); await run('meta', 'readwrite', (s) => s.clear());
      U.show('sample', 'dashboard.html');
    }
  });

  /* ---------- reviewer actions on uploads are saved here, not in the database ---------- */
  const own = (name, mine) => { const base = B[name]; B[name] = (id, ...a) => (showing && (find(id) || window.CANOPY.CLUSTERS[id]) ? mine(id, ...a) : base(id, ...a)); };
  const members = (id) => (groups.clusters.find((c) => c.id === id) || { members: [] }).members.map(find).filter(Boolean);
  own('setStatus', async (id, status) => {
    const r = find(id), model = OTHER[r.result.status] ? 'noise' : r.result.status;
    r.review = status === model ? null : status;
    await save(r);
    await U.recluster().catch(() => {});   // offline: the last groups are kept, without files reviewed since
    refresh();
  });
  const dismissed = {};   // cluster id -> its files and their earlier review, so Undo can put them back
  const base = B.setQueueStatus;
  B.setQueueStatus = async (id, status) => {
    if (!showing) return base(id, status);
    if (status === 'Dismissed') dismissed[id] = members(id).filter((r) => statusOf(r) !== 'noise').map((r) => [r, r.review]);
    const list = dismissed[id] || [];
    list.forEach(([r, was]) => (r.review = status === 'Dismissed' ? 'noise' : was));
    await Promise.all(list.map(([r]) => save(r)));
    refresh();
  };
  own('proposeName', async (id, name) => { const m = members(id); m.forEach((r) => (r.group = name)); await Promise.all(m.map(save)); refresh(); });
  own('addNote', async (id, body) => { const r = find(id); r.notes.push([(B.profile || {}).full_name || 'You', new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), C.esc(body)]); await save(r); });

  /* ---------- boot: runs after the session and data are loaded, before any page draws ---------- */
  C.ready = C.ready.then(async (r) => {
    try {
      rows = (await run('files', 'readonly', (s) => s.getAll())) || [];
      groups = (await run('meta', 'readonly', (s) => s.get('groups'))) || groups;
    } catch (e) { rows = []; }             // storage blocked: the sample season still works
    const linked = new URLSearchParams(location.search).get('id');
    showing = rows.length > 0 && (view() === 'uploads' || U.has(linked)) && !(linked && !U.has(linked));
    if (showing) {
      build(window.CANOPY);
      // the service was offline when these were added: group them now, and redraw only if that worked
      const missing = () => rows.filter(groupable).slice(0, 1000).some((x) => !groups.points.some((p) => p.id === x.id));
      if (C.analysisUrl && missing()) U.recluster().then(() => { if (!missing()) location.reload(); }).catch(() => {});
    }
    return r;
  });
})();
