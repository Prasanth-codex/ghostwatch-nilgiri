/* Combine a recording and a photo of the same species at the same site into one, stronger, identification.

   Two independent sources that agree are both wrong only if each is wrong: 1 - (1 - a)(1 - b).
   Confidence is raised only when both files carry their own time and lie within a day of each other;
   without times the agreement is shown but changes nothing. Different species are not a conflict: a bird can
   call while a deer walks past. A reviewer's decision and an out-of-area warning always stand. */
(function (root) {
  const DAY = 86400000, KNOWN_AT = 0.7, MAX = 0.99;
  const species = (s) => { const w = (s || '').trim().toLowerCase().split(/\s+/); return w.length >= 2 ? `${w[0]} ${w[1]}` : null; };   // a genus alone is not enough

  /* files: [{id, kind: 'audio'|'image', site, sci, conf, at: ms or null, status, reviewed, outOfArea}] -> {id: {partner, conf, status, gap}} */
  root.fuseSources = (files) => {
    const usable = files.filter((f) => species(f.sci) && (f.status === 'known' || f.status === 'ambiguous')), out = {};
    for (const f of usable) {
      const near = usable.filter((g) => g.kind !== f.kind && g.site === f.site && species(g.sci) === species(f.sci))
        .map((g) => ({ g, gap: f.at != null && g.at != null ? Math.abs(f.at - g.at) : null })).filter((x) => x.gap === null || x.gap <= DAY)
        .sort((a, b) => (a.gap === null) - (b.gap === null) || a.gap - b.gap || b.g.conf - a.g.conf)[0];
      if (!near) continue;
      const timed = near.gap !== null, conf = timed ? Math.max(f.conf, Math.min(MAX, 1 - (1 - f.conf) * (1 - near.g.conf))) : f.conf;
      const lift = timed && f.status === 'ambiguous' && conf >= KNOWN_AT && !f.reviewed && !f.outOfArea && !near.g.outOfArea;
      out[f.id] = { partner: near.g.id, conf, status: lift ? 'known' : f.status, gap: near.gap };
    }
    return out;
  };
})(typeof window === 'undefined' ? module.exports : window);
