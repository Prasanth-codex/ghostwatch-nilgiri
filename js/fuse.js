/* Combine recordings and photos from the same site into one decision per moment.

   Agreement. Two independent sources that name the same species are both wrong only if each is wrong:
   1 - (1 - a)(1 - b). Confidence rises only when both files carry their own time and lie within a day of
   each other; without times the agreement is shown but changes nothing. Two unsure sources stay unsure: the result is
   'known' only if one of them was known by itself, otherwise a person still checks the pair.

   Conflict. Within 30 minutes at one site, a sound and a photo that name two different animals *of the same kind*
   (two birds, two mammals) may be one animal named twice. A bird calling while a deer walks past is not a conflict.
   An agreement in the same half hour settles it; one from hours away does not.
   Each source's weight is its confidence, halved if the species isn't expected at the site and reduced if the file
   is poor. If one side clearly outweighs the other, it decides, at a lower confidence. Otherwise neither name is
   accepted and the pair goes to a person.

   Missing source. A file with no partner keeps its own result; the page says which evidence was missing.
   A reviewer's decision and an out-of-area warning always stand. */
(function (root) {
  const DAY = 86400000, MOMENT = 1800000, KNOWN_AT = 0.7, MAX = 0.99, CLEAR_LEAD = 0.3;
  // BirdNET keeps the older genus for these doves, SpeciesNet uses the newer one
  const SAME = { 'spilopelia chinensis': 'streptopelia chinensis', 'spilopelia senegalensis': 'streptopelia senegalensis' };
  const species = (s) => { const w = (s || '').trim().toLowerCase().split(/\s+/), n = `${w[0]} ${w[1]}`; return w.length >= 2 ? SAME[n] || n : null; };   // a genus alone is not enough
  const weight = (f) => f.conf * (f.outOfArea ? .5 : 1) * (f.poor ? .75 : 1);

  /* files: [{id, kind: 'audio'|'image', site, sci, group, conf, at: ms or null, status, reviewed, outOfArea, poor}]
     -> {id: {partner, conf, status, gap, conflict?, winner?}}; winner is the id of the file that decides, or null */
  root.fuseSources = (files) => {
    const usable = files.filter((f) => species(f.sci) && Number.isFinite(f.conf) && (f.status === 'known' || f.status === 'ambiguous')), out = {};
    const agree = (within) => { for (const f of usable) {
      if (out[f.id]) continue;
      const near = usable.filter((g) => g.kind !== f.kind && g.site === f.site && species(g.sci) === species(f.sci))
        .map((g) => ({ g, gap: f.at != null && g.at != null ? Math.abs(f.at - g.at) : null })).filter((x) => x.gap === null || x.gap <= DAY)
        .sort((a, b) => (a.gap === null) - (b.gap === null) || a.gap - b.gap || b.g.conf - a.g.conf)[0];
      if (!near || (within && !(near.gap !== null && near.gap <= within))) continue;
      const timed = near.gap !== null, conf = timed ? Math.max(f.conf, Math.min(MAX, 1 - (1 - f.conf) * (1 - near.g.conf))) : f.conf;
      const lift = timed && f.status === 'ambiguous' && near.g.status === 'known' && conf >= KNOWN_AT && !f.reviewed && !f.outOfArea && !near.g.outOfArea;
      out[f.id] = { partner: near.g.id, conf, status: lift ? 'known' : f.status, gap: near.gap };
    } };
    agree(MOMENT);      // the same half hour first: a match hours away must not hide a contradiction minutes away
    // closest pairs first, so each file takes part in one conflict at most
    const open = usable.filter((f) => !out[f.id] && !f.reviewed && f.group && f.at != null), pairs = [];
    for (const a of open) for (const b of open) if (a.kind === 'audio' && b.kind === 'image' && a.site === b.site && a.group === b.group && Math.abs(a.at - b.at) <= MOMENT) pairs.push([a, b, Math.abs(a.at - b.at)]);
    for (const [a, b, gap] of pairs.sort((x, y) => x[2] - y[2])) {
      if (out[a.id] || out[b.id]) continue;
      const wa = weight(a), wb = weight(b), win = Math.abs(wa - wb) >= CLEAR_LEAD ? (wa > wb ? a : b) : null, lose = win === a ? b : a;
      // of the two names at most one is right: how likely is the winner, given that both cannot be?
      const p = win ? Math.min(win.conf, win.conf * (1 - lose.conf) / (win.conf * (1 - lose.conf) + lose.conf * (1 - win.conf) || 1)) : null;
      const status = win && win.status === 'known' && !win.outOfArea && p >= KNOWN_AT ? 'known' : 'ambiguous';
      out[a.id] = { partner: b.id, gap, conflict: true, winner: win && win.id, conf: win ? p : Math.min(a.conf, .5), status };
      out[b.id] = { partner: a.id, gap, conflict: true, winner: win && win.id, conf: win ? p : Math.min(b.conf, .5), status };
    }
    agree();
    return out;
  };
})(typeof window === 'undefined' ? module.exports : window);
