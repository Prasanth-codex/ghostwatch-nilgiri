/* Canopy — Ghost Population page. All numbers come from js/ghost-data.js, written by ghost/analyse.py. */
Canopy.ready.then(function () {
  const C = window.Canopy, G = window.GHOST, $ = (s) => document.querySelector(s);
  if (C.backend) C.backend.bannerHTML = () => '<div class="banner">Results from the organisers’ simulated detector data for 120 sites, not real Tamil Nadu surveys.</div>';
  C.mountShell('ghost', `<div class="hello"><h1>Ghost Population</h1><span class="muted">Is a species gone, or just no longer detected?</span></div>`);

  const pct = (v) => `${Math.round(v * 100)}%`;
  const pts = (v) => `${v > 0.004 ? '+' : v < -0.004 ? '−' : ''}${Math.abs(Math.round(v * 100))}`;
  const title = (s) => s[0] + s.slice(1).toLowerCase();
  const SP = Object.fromEntries(G.species.map((s) => [s.id, s]));
  const guild = (id) => SP[id].guild.replace(/_/g, ' ');
  const SITE = Object.fromEntries(G.sites.map((s) => [s.id, s]));
  const V = G.validation, L = V.loss;

  // short name, mark, explanation
  const PAIR = {
    genuine_loss: ['Lost', '▼', 'At least 80% likely that the species was there in the first period and is gone in the last.'],
    likely_loss: ['Probably lost', '▽', '50 to 80% likely to be lost. Worth a visit before acting on it.'],
    ghost_loss: ['Quiet, still there', '○', 'The detectors stopped finding it, but it is most likely still present.'],
    false_start: ['Never there', '×', 'Detected early on, but most likely a false alarm. Its disappearance is not a loss.'],
    phantom_gain: ['False arrival', '×', 'First detected late, most likely a false alarm from the newer firmware or poor conditions.'],
    genuine_gain: ['Arrived', '▲', 'Most likely absent in the first period and present in the last.'],
    missed_before: ['Missed before', '○', 'Looks new, but was most likely there all along.'],
    unresolved: ['Can’t tell', '?', 'No explanation reaches 50%. The data cannot settle it.'],
    stable: ['No change', '–', 'Most likely present in both periods, or absent in both.'],
  };
  const TREND = {
    genuine_decline: ['Real decline', '▼'], hidden_decline: ['Hidden decline', '▼'], genuine_rise: ['Real rise', '▲'], hidden_rise: ['Hidden rise', '▲'],
    misleading_decline: ['Misleading decline', '○'], misleading_rise: ['Misleading rise', '○'],
    unproven_decline: ['Decline not proven', '?'], unproven_rise: ['Rise not proven', '?'], no_clear_change: ['No clear change', '–'],
  };
  const mark = (t, k) => `<span class="g-v ${/loss$|decline$/.test(k) && /genuine|hidden/.test(k) ? 'g-v--loss' : ''}" data-m="${t[k][1]}">${t[k][0]}</span>`;
  const count = (k) => G.pairs.filter((p) => p.verdict === k).length;
  const rawLost = G.pairs.filter((p) => p.raw_detected[0] === '1' && p.raw_detected[3] === '0');

  /* tooltip shared by every chart: any element with data-tip, by mouse or keyboard */
  const tip = $('#g-tip');
  const showTip = (el, x, y) => {
    tip.textContent = el.dataset.tip; tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(x + 12, innerWidth - w - 8))}px`; tip.style.top = `${y - h - 12 < 8 ? y + 16 : y - h - 12}px`;
  };
  document.addEventListener('pointermove', (e) => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el) showTip(el, e.clientX, e.clientY); else tip.hidden = true; });
  document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-tip]'); if (el) { const r = el.getBoundingClientRect(); showTip(el, r.left + r.width / 2, r.top); } else tip.hidden = true; });

  /* headline */
  $('#g-stats').innerHTML = [
    [count('genuine_loss'), `local losses we are sure of, plus ${count('likely_loss')} probable`],
    [`${rawLost.length}`, 'losses the raw detections would report'],
    [count('ghost_loss'), 'of those went quiet but are most likely still there'],
    [pct(V.presence.model.accuracy), `of presence calls correct on known sites, against ${pct(V.presence.any_detection)} for raw detections`],
  ].map(([n, l]) => `<div class="stat"><span class="n">${n}</span><span class="l">${l}</span></div>`).join('');
  $('#g-headnote').textContent = `Counts are species at a site (${G.counts.blind} BLIND sites × ${G.species.length} species), comparing the first survey period (W0) with the last (W3). The model never saw an answer for these sites.`;

  /* change by region */
  const REG = [...new Set(G.trends.map((t) => t.region))];
  const X = (v) => 50 + v / 0.7 * 50;                    // axis runs from -70 to +70 points
  const drawTrends = (r) => {
    $('#g-region').innerHTML = REG.map((x) => `<button type="button" data-r="${x}" aria-pressed="${x === r}">${title(x)}</button>`).join('');
    const rows = G.trends.filter((t) => t.region === r).sort((a, b) => a.change - b.change);
    $('#g-trends').innerHTML = rows.map((t) => {
      const text = `${t.species_id}: detectors ${pts(t.raw_change)} points, corrected ${pts(t.change)} (range ${pts(t.low)} to ${pts(t.high)})`;
      return `<div class="g-tr"><span class="g-sp"><b>${t.species_id}</b><small>${guild(t.species_id)}</small></span>
        <div class="g-lane" tabindex="0" role="img" aria-label="${text}" data-tip="${text}"><i class="g-range" style="left:${X(t.low)}%;width:${X(t.high) - X(t.low)}%"></i><i class="g-dot g-dot--raw" style="left:${X(t.raw_change)}%"></i><i class="g-dot" style="left:${X(t.change)}%"></i></div>
        ${mark(TREND, t.verdict)}</div>`;
    }).join('') + `<div class="g-tr g-tr--axis"><span></span><div class="g-lane">${[-0.6, -0.3, 0, 0.3, 0.6].map((v) => `<span class="g-tick" style="left:${X(v)}%">${pts(v)}</span>`).join('')}</div><span>points of sites occupied</span></div>`;
  };
  $('#g-region').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) { drawTrends(b.dataset.r); $(`#g-region [data-r="${b.dataset.r}"]`).focus(); } });
  drawTrends(G.regions[0].region);

  /* small line charts, one scale per chart */
  const line = (series, { max, fmt, w = 260, h = 118 }) => {
    const x = (i) => 14 + i * (w - 44) / 3, y = (v) => 18 + (1 - v / max) * (h - 44), path = (a) => a.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v)}`).join('');
    const band = series.find((s) => s.low);
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${series.map((s) => `${s.name}: ${s.v.map(fmt).join(', ')}`).join('; ')}">
      <line x1="6" x2="${w - 22}" y1="${y(0)}" y2="${y(0)}" stroke="var(--rule)"/>
      ${band ? `<path d="${path(band.high)}${band.low.map((_, i) => `L${x(3 - i)} ${y(band.low[3 - i])}`).join('')}Z" fill="${band.color}" opacity=".16"/>` : ''}
      ${series.map((s) => `<path d="${path(s.v)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>${s.v.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${s.raw ? 'var(--s-card)' : s.color}" stroke="${s.raw ? s.color : 'var(--s-card)'}" stroke-width="2"/>`).join('')}
        ${[0, 3].map((i) => `<text class="val" x="${x(i)}" y="${y(s.v[i]) + (s.below ? 18 : -9)}" text-anchor="middle">${fmt(s.v[i])}</text>`).join('')}`).join('')}
      ${G.waves.map((n, i) => `<text x="${x(i)}" y="${h - 4}" text-anchor="middle">${n}</text><rect x="${x(i) - 30}" y="0" width="60" height="${h}" fill="transparent" data-tip="${n}: ${series.map((s) => `${s.name.toLowerCase()} ${fmt(s.v[i])}${s.low ? ` (${fmt(s.low[i])} to ${fmt(s.high[i])})` : ''}`).join(', ')}"/>`).join('')}</svg>`;
  };
  const E = G.effort;
  $('#g-effort').innerHTML = [['Time actually recorded', 'recorded', 1], ['Surveys that recorded nothing', 'silent', 0.2], ['Present species detected', 'hit_rate', 0.4], ['False alarms', 'false_alarm', 0.1]]
    .map(([t, k, max]) => `<div><h3>${t}</h3>${line([{ name: t, v: E.map((e) => e[k]), color: 'var(--g-model)' }], { max, fmt: k === 'false_alarm' || k === 'silent' ? (v) => `${(v * 100).toFixed(1)}%` : pct })}</div>`).join('');
  const f1 = G.firmware.find((f) => f.firmware === 'F1'), f2 = G.firmware.find((f) => f.firmware === 'F2');
  $('#g-effortnote').textContent = `From W2, ${pct(E[2].new_firmware)} of surveys used new firmware (F2). In W2 and W3 it detected ${pct(f2.hit_rate)} of present species per survey, against ${pct(f1.hit_rate)} on the old firmware, but false alarms were ${pct(f2.false_alarm)} against ${pct(f1.false_alarm)}. Less recording hides species that are there; the new firmware reports some that are not. Detection and false alarm rates are measured on the known sites.`;

  $('#g-rich').innerHTML = REG.map((r) => {
    const q = G.richness.filter((x) => x.region === r);
    return `<div><h3>${title(r)}</h3>${line([{ name: 'Detectors', v: q.map((x) => x.raw), color: 'var(--g-raw)', raw: true }, { name: 'Corrected', v: q.map((x) => x.model), low: q.map((x) => x.low), high: q.map((x) => x.high), color: 'var(--g-model)', below: true }], { max: 10, fmt: (v) => v.toFixed(1), h: 170, w: 300 })}</div>`;
  }).join('');

  /* habitat */
  const H = G.habitat, [HC, HD] = H.measures, rho = (v) => v.toFixed(2).replace('-', '−');
  const sure = (p) => (p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(p < 0.1 ? 3 : 2)}`);
  $('#g-habnote').textContent = `Based on the true answers at the ${H.sites} known sites, not on this model’s estimates. The third of sites with most canopy averaged ${HC.high_species.toFixed(1)} of ${G.species.length} species, the third with least ${HC.low_species.toFixed(1)}. Change in species count against change in canopy: rank correlation ${rho(HC.change_rho)} (${sure(HC.change_p)}); against change in disturbance: ${rho(HD.change_rho)} (${sure(HD.change_p)}). A link is not proof of cause.`;
  $('#g-hab').innerHTML = `<thead><tr><th>Species</th><th class="num">Present, least canopy</th><th class="num">Present, most canopy</th><th class="num">Difference</th><th class="num">Present, least disturbed</th><th class="num">Present, most disturbed</th><th class="num">Difference</th></tr></thead><tbody>${HC.species.map((c, i) => ({ c, d: HD.species[i] })).sort((a, b) => (b.c.high - b.c.low) - (a.c.high - a.c.low))
    .map(({ c, d }) => `<tr><td><b>${c.id}</b> <span class="muted">${guild(c.id)}</span></td><td class="num">${pct(c.low)}</td><td class="num">${pct(c.high)}</td><td class="num"><b>${pts(c.high - c.low)}</b></td><td class="num">${pct(d.low)}</td><td class="num">${pct(d.high)}</td><td class="num"><b>${pts(d.high - d.low)}</b></td></tr>`).join('')}</tbody>`;

  /* site by site */
  const order = ['genuine_loss', 'likely_loss', 'ghost_loss', 'false_start', 'genuine_gain', 'phantom_gain', 'missed_before', 'unresolved'];
  $('#g-verdict').innerHTML = order.filter(count).map((k) => `<option value="${k}">${PAIR[k][0]} (${count(k)})</option>`).join('');
  let all = false;
  const KEY = { ghost_loss: 'p_stayed', missed_before: 'p_stayed', false_start: 'p_never', phantom_gain: 'p_never', genuine_gain: 'p_gained' };
  const drawPairs = () => {
    const k = $('#g-verdict').value, key = KEY[k] || 'p_lost', rows = G.pairs.filter((p) => p.verdict === k).sort((a, b) => b[key] - a[key]);
    const when = /loss$/.test(k) && k !== 'ghost_loss', col = { p_stayed: 'Still there', p_never: 'Never there', p_gained: 'Arrived', p_lost: 'Lost' }[key];
    $('#g-vnote').textContent = PAIR[k][2];
    showAdvice($('#g-next'), [k]);
    $('#g-pairs').innerHTML = `<thead><tr><th>Site</th><th>Species</th><th>Detected W0–W3</th>${when ? '<th>Lost between</th>' : ''}<th class="num">${col}</th></tr></thead><tbody>${rows.slice(0, all ? 999 : 12).map((p) =>
      `<tr data-site="${p.site_id}"><td><button type="button" class="btn-text">${p.site_id}</button></td><td>${p.species_id} <span class="muted">${guild(p.species_id)}</span></td>
       <td><span class="g-waves" role="img" aria-label="${[...p.raw_detected].map((x, i) => `${G.waves[i]} ${x === '1' ? 'yes' : 'no'}`).join(', ')}">${[...p.raw_detected].map((x) => `<i class="${x === '1' ? 'on' : ''}"></i>`).join('')}</span></td>${when ? `<td>${p.likely_lost_between.replace('-', '–')}</td>` : ''}<td class="num">${pct(p[key])}</td></tr>`).join('')}</tbody>`;
    $('#g-count').textContent = `${Math.min(rows.length, all ? 999 : 12)} of ${rows.length}`;
    $('#g-more').hidden = rows.length <= 12; $('#g-more').textContent = all ? 'Show fewer' : 'Show all';
  };
  $('#g-verdict').onchange = () => { all = false; drawPairs(); };
  $('#g-more').onclick = () => { all = !all; drawPairs(); };
  const openSite = (id, scroll) => { $('#g-site').value = id; drawSite(); if (scroll) $('#site').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' }); };
  document.addEventListener('click', (e) => { const r = e.target.closest('[data-site]'); if (r) openSite(r.dataset.site, true); });

  $('#g-site').innerHTML = REG.map((r) => `<optgroup label="${title(r)}">${G.sites.filter((s) => s.region === r).map((s) => `<option value="${s.id}">${s.id}</option>`).join('')}</optgroup>`).join('');
  const drawSite = () => {
    const s = SITE[$('#g-site').value];
    $('#g-sitenote').textContent = `${title(s.region)}, ${s.elevation} m. Canopy cover ${pct(s.canopy[0])} at W0 and ${pct(s.canopy[3])} at W3. Surveys that recorded something: ${s.usable.join(', ')} of 12. Point at a cell for its range.`;
    $('#g-heat').innerHTML = `<thead><tr><th></th>${G.waves.map((w) => `<th>${w}</th>`).join('')}<th>Finding</th></tr></thead><tbody>${G.species.map((sp, k) => {
      const p = G.pairs.find((x) => x.site_id === s.id && x.species_id === sp.id);
      return `<tr><th>${sp.id} <span class="muted">${guild(sp.id)}</span></th>${s.p[k].map((v, t) => `<td class="c" style="background:color-mix(in srgb, var(--g-model) ${Math.round(6 + v * 94)}%, var(--s-card));color:${v > 0.8 ? '#fff' : 'var(--ink)'}" data-tip="${sp.id} in ${G.waves[t]}: ${pct(v)} likely present (range ${pct(s.low[k][t])} to ${pct(s.high[k][t])}), detected in ${s.hits[k][t]} of ${s.usable[t]} surveys">${Math.round(v * 100)}</td>`).join('')}<td class="w">${mark(PAIR, p.verdict)}</td></tr>`;
    }).join('')}</tbody>`;
  };
  $('#g-site').onchange = drawSite;

  /* field plan: the published plan at the mission's budget, worked out again here for any other */
  const F = V.field_plan, sum = (a, k) => a.reduce((t, x) => t + x[k], 0), ALL = { cost: sum(G.sites, 'cost'), value: sum(G.sites, 'value') };
  const slider = $('#g-budget');
  slider.min = window.leastBudget(G.sites, G.min_per_region); slider.max = 60; slider.value = G.budget;
  const drawPlan = () => {
    const budget = +slider.value, plan = window.planSites(G.sites, budget, G.min_per_region), used = sum(plan, 'cost');
    $('#g-units').textContent = `${budget} units${budget === G.budget ? ' (mission budget)' : ''}`;
    slider.setAttribute('aria-valuetext', `${budget} units`);
    $('#g-plannote').textContent = `Visit ${plan.length} sites for ${used} units: ${REG.map((r) => `${plan.filter((p) => p.region === r).length} in ${title(r)}`).join(', ')}. That covers ${pct(sum(plan, 'value') / ALL.value)} of what is still in doubt for ${pct(used / ALL.cost)} of the cost of visiting all ${G.sites.length} sites.${budget === G.budget ? ` On the known sites, this method beat ${pct(F.better_than_random)} of 200 random plans.` : ''}`;
    $('#g-plan').innerHTML = `<thead><tr><th>Site</th><th>Region</th><th>Look first for</th><th class="num">Value</th><th class="num">Units</th></tr></thead><tbody>${plan.map((p) => `<tr data-site="${p.id}"><td><button type="button" class="btn-text">${p.id}</button></td><td>${title(p.region)}</td><td>${p.check.join(', ')}</td><td class="num">${p.value.toFixed(1)}</td><td class="num">${p.cost}</td></tr>`).join('')}</tbody>`;
  };
  slider.oninput = drawPlan; drawPlan();

  /* equipment */
  const EQ = G.equipment, down = EQ.filter((q) => q.recorder_silent + q.camera_silent >= 3);
  $('#g-equipnote').textContent = `${down.length} of ${EQ.length} sites had 3 or more surveys with no recording at all in the last period. Repair these before reading silence there as a missing species.`;
  if (down.length) showAdvice($('#g-equipnext'), ['silent_device']);
  $('#g-equip').innerHTML = `<thead><tr><th>Site</th><th>Region</th><th class="num">Silent recorder</th><th class="num">Silent camera</th><th class="num">Time recorded</th></tr></thead><tbody>${EQ.slice(0, 8).map((q) => `<tr><td><b>${q.site_id}</b></td><td>${title(q.region)}</td><td class="num">${q.recorder_silent} of 6</td><td class="num">${q.camera_silent} of 6</td><td class="num">${pct(q.time_recorded)}</td></tr>`).join('')}</tbody>`;

  /* regions */
  $('#g-regions').innerHTML = G.regions.map((r, i) => `<div class="g-reg"><div class="g-reg__top"><span>${i + 1}. ${title(r.region)}</span><span>${Math.round(r.priority * 100)} / 100</span></div>
    <div class="g-bar"><i style="width:${r.priority * 100}%"></i></div>
    <p>${r.sure_or_likely} sure or probable losses. ${r.ghosts} went quiet but are likely still there. ${pct(r.silent_share)} of late surveys recorded nothing.</p></div>`).join('') +
    '<p class="g-note" style="margin:12px 0 0">The score gives equal weight to losses (counted by conservation weight) and to how much is still uncertain, each compared with the worst region.</p>';

  /* trust */
  const cov = V.interval_coverage, of = (o) => `${o.correct} of ${o.called}`;
  $('#g-trustnote').textContent = `Checked on the ${G.counts.cal} sites with known answers (CAL). Each site was predicted by a model that had not seen it.`;
  $('#g-trust').innerHTML = `<thead><tr><th>Check</th><th class="num">Raw detections</th><th class="num">Detected twice</th><th class="num">Corrected</th></tr></thead><tbody>${[
    ['Presence calls correct, all periods', pct(V.presence.any_detection), pct(V.presence.two_detections), pct(V.presence.model.accuracy)],
    ['Presence calls correct, last period', pct(V.by_wave[3].raw), '–', pct(V.by_wave[3].model)],
    ['Reported losses that were real', of(L.raw), of(L.two), of(L.model)],
    ['“Lost” (80% sure) that were real', '–', '–', of(L.sure)],
    [`Share of the ${L.true} real losses found`, pct(L.raw.recall), pct(L.two.recall), pct(L.model.recall)],
    ['Reported arrivals that were real', `${V.gain.raw_correct} of ${V.gain.raw_called}`, '–', `${V.gain.model_correct} of ${V.gain.model_called}`],
    ['Average error in regional change', `${(V.trend_error.raw * 100).toFixed(1)} pts`, '–', `${(V.trend_error.model * 100).toFixed(1)} pts`],
    ['“Quiet, still there” that were there', '–', '–', `${V.ghost.still_there} of ${V.ghost.called}`],
  ].map((r) => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td><td class="num">${r[2]}</td><td class="num"><b>${r[3]}</b></td></tr>`).join('')}</tbody>`;
  $('#g-limits').innerHTML = `<ul><li>About a third of real losses are still missed (${L.true - L.model.correct} of ${L.true}).</li><li>The 90% ranges held the true regional change ${cov.inside} times out of ${cov.of}, so treat them as slightly too narrow.</li><li>Settings were chosen on the same known sites, so results on new sites may be a little lower.</li><li>The files do not label CAL and BLIND. The ${G.counts.cal} sites listed in reference_occupancy.csv were taken as CAL.</li></ul>`;

  /* data */
  const n = (v) => v.toLocaleString('en-IN');
  $('#g-datanote').textContent = `${n(G.counts.repairs)} problems were found and logged, such as mixed spellings, repeated rows and impossible values. Another ${n(G.counts.silent)} results were set aside, nearly all from devices that recorded nothing: that is no evidence of absence.`;
  $('#g-repairs').innerHTML = `<thead><tr><th>File</th><th>Problem</th><th class="num">Count</th><th>What was done</th></tr></thead><tbody>${G.repairs.map((r) => `<tr><td>${r.file}</td><td>${C.esc(r.issue)}</td><td class="num">${n(r.count)}</td><td>${C.esc(r.action)}</td></tr>`).join('')}</tbody>`;
  $('#g-files').innerHTML = [['presence_probability.csv', 'Presence probability, every site, species and period'], ['site_species_verdicts_blind.csv', 'Findings for each BLIND site and species'], ['regional_trends_blind.csv', 'Regional trends'], ['region_priority.csv', 'Region priority'], ['field_plan.csv', 'Field plan'], ['equipment_to_check.csv', 'Equipment to check, all sites'], ['data_repairs.csv', 'Data repairs']]
    .map(([f, l]) => `<li><a href="ghost/out/${f}" download>${l}</a></li>`).join('');

  drawPairs(); openSite(G.plan[0].site_id);
});
