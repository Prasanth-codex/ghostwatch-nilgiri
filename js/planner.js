/* The best set of field sites for any budget: the same exact method as choose_sites() in ghost/analyse.py. */
(function (root) {
  root.planSites = (sites, budget, minimum) => {
    if (!Number.isFinite(budget)) return null;
    const names = [...new Set(sites.map((s) => s.region))].sort();
    let best = new Map([[[0, ...names.map(() => 0)].join(), { v: 0, pick: [] }]]);
    sites.forEach((s, i) => {
      const r = names.indexOf(s.region) + 1;
      for (const [key, b] of [...best]) {
        const k = key.split(',').map(Number); k[0] += s.cost;
        if (k[0] > budget) continue;
        k[r] = Math.min(minimum, k[r] + 1);
        const id = k.join(), old = best.get(id);
        if (!old || old.v < b.v + s.value - 1e-12) best.set(id, { v: b.v + s.value, pick: [...b.pick, i] });
      }
    });
    let top = null;
    for (const [key, b] of best) if (key.split(',').slice(1).every((c) => +c >= minimum) && (!top || b.v > top.v)) top = b;
    return top && top.pick.map((i) => sites[i]).sort((a, b) => b.value - a.value);
  };
  /* the smallest budget that allows `minimum` sites in every region */
  root.leastBudget = (sites, minimum) => [...new Set(sites.map((s) => s.region))].reduce((sum, r) =>
    sum + sites.filter((s) => s.region === r).map((s) => s.cost).sort((a, b) => a - b).slice(0, minimum).reduce((a, b) => a + b, 0), 0);
})(typeof window === 'undefined' ? module.exports : window);
