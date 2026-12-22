/* Canopy — simple home dashboard. Detailed views (spectrogram, cluster map) live on analysis.html. */
Canopy.ready.then(function () {
  const C = window.Canopy, D = window.CANOPY, B = C.backend || {}, $ = (s) => document.querySelector(s);

  const first = ((B.profile && B.profile.full_name) || '').trim().split(/\s+/)[0];
  const hr = new Date().getHours();
  const hello = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';

  C.mountShell('dashboard', `
    <div class="hello"><h1>${hello}${first ? ', ' + C.esc(first) : ''}</h1><span class="muted">Nilgiri Biosphere · ${D.POINTS ? new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '19 Dec 2026'}</span></div>
    <label class="search">${C.icon('search')}<span class="visually-hidden">Search</span><input class="input" id="f-q" type="search" placeholder="Search species or observation…"></label>
    <button class="btn btn--primary btn--sm" type="button" data-upload="">${C.icon('upload')}Upload</button>`);

  /* search → jump to the first matching observation */
  $('#f-q').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const q = e.target.value.trim().toLowerCase(); if (!q) return;
    const hit = D.OBS.find((o) => `${o.id} ${C.sp(o.sp).common} ${C.sp(o.sp).sci} ${D.SITES[o.site].name}`.toLowerCase().includes(q));
    if (hit) location.href = `observation.html?id=${hit.id}`; else C.toast('No observation matches that search.');
  });

  /* today at a glance */
  const h = D.HEADLINE || { species_confirmed: 63, possible_unknowns: 5, noise_filtered: 4812, noise_share: 38.6, ambiguous: 127 };
  const stats = [
    [h.species_confirmed, D.POINTS ? 'Species recognised' : 'Species confirmed', 'var(--known)'],
    [h.possible_unknowns, 'Possible unknowns', 'var(--unknown)'],
    [h.ambiguous, 'Need a look', 'var(--ambig)'],
    [Number(h.noise_filtered).toLocaleString('en-IN'), D.POINTS ? 'Noise or empty' : 'Noise filtered', 'var(--noise)'],
  ];
  $('#stats').innerHTML = stats.map(([n, l, c]) =>
    `<a class="stat" href="analysis.html#p-results" style="--c:${c}"><span class="n">${n}</span><span class="l">${l}</span></a>`).join('');

  /* disappearing, or just not detected? (js/ghost-data.js) */
  const G = window.GHOST, lossy = (p) => /^(genuine|likely)_loss$/.test(p.verdict);
  const gone = G.pairs.filter((p) => p.raw_detected[0] === '1' && p.raw_detected[3] === '0'), losses = G.pairs.filter(lossy);
  $('#decide').innerHTML = [
    [gone.filter((p) => !lossy(p)).length, `of ${gone.length} reported disappearances are not confirmed as losses`, ''],
    [losses.filter((p) => !gone.includes(p)).length, 'likely losses that the detectors did not show', ''],
    [G.equipment.filter((q) => q.recorder_silent + q.camera_silent >= 3).length, 'sites where equipment needs checking', '#equipment'],
    [G.plan.length, `sites to visit first, within ${G.budget} resource units`, '#plan'],
  ].map(([n, l, h]) => `<a class="stat" href="ghost.html${h}"><span class="n">${n}</span><span class="l">${l}</span></a>`).join('');

  /* insights */
  const open = D.QUEUE.filter((q) => !['Confirmed', 'Dismissed'].includes(q.status));
  const top = open[0];
  const busiest = Object.values(D.CLUSTERS || {}).filter((c) => c.status !== 'Dismissed').sort((a, b) => b.detections - a.detections)[0];
  const insights = D.INSIGHTS || [
    `${open.length} items are waiting for review`,
    busiest ? `${busiest.id} was heard ${busiest.detections} times at ${busiest.sites.length} sites` : null,
    `${h.noise_share}% of audio was rain, wind or traffic`,
  ].filter(Boolean);
  $('#insights').innerHTML = insights.map((t) => `<li>${C.esc(t)}</li>`).join('');

  /* investigate next */
  $('#next').innerHTML = top
    ? `<p class="next__title"><b>${C.esc(top.name || top.id)}</b> · ${C.esc(top.group)}</p>
       <p class="next__why">${C.esc(top.reason)}</p>
       <a class="btn btn--sm" href="${top.kind === 'cluster' ? 'analysis.html#p-clusters' : 'observation.html?id=' + top.id}">Take a look</a>`
    : '<p class="muted">Nothing waiting. New clusters show up here as they recur.</p>';

  /* recent observations */
  $('#recent').innerHTML = D.OBS.slice(0, 6).map((o) => {
    const s = C.sp(o.sp);
    return `<a class="mini" href="observation.html?id=${o.id}">
      <b>${C.esc(s.common)}</b>
      <span class="muted">${D.SITES[o.site].name} · ${o.time}</span>
      ${C.tag(o.status)}</a>`;
  }).join('');
});
