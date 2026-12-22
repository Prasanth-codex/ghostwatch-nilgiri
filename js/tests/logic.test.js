/* Run with:  node --test js/tests/logic.test.js */
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { fuseSources } = require('../fuse.js'), { planSites, leastBudget } = require('../planner.js');
const T = Date.parse('2026-12-19T06:00:00');
const audio = { id: 'a', kind: 'audio', site: 's1', sci: 'Pavo cristatus', conf: 0.6, at: T, status: 'ambiguous' };
const photo = { id: 'p', kind: 'image', site: 's1', sci: 'pavo cristatus', conf: 0.5, at: T + 3600000, status: 'ambiguous' };

test('a sound and a photo that agree become one stronger identification', () => {
  const r = fuseSources([audio, photo]);
  assert.ok(Math.abs(r.a.conf - 0.8) < 1e-9); assert.equal(r.a.status, 'known'); assert.equal(r.a.partner, 'p'); assert.equal(r.p.partner, 'a');
});
test('nothing is combined across sites, species, days or the same kind of file', () => {
  for (const change of [{ site: 's2' }, { sci: 'Axis axis' }, { at: T + 2 * 86400000 }, { kind: 'audio' }, { sci: 'Pavo' }, { status: 'noise' }, { status: 'unknown' }]) assert.deepEqual(fuseSources([audio, { ...photo, ...change }]), {});
});
test('without times the agreement is shown but does not raise confidence', () => {
  const r = fuseSources([audio, { ...photo, at: null }]).a;
  assert.equal(r.conf, 0.6); assert.equal(r.status, 'ambiguous'); assert.equal(r.gap, null);
});
test('reviewer decisions and out-of-area warnings stand', () => {
  assert.equal(fuseSources([{ ...audio, reviewed: true }, photo]).a.status, 'ambiguous');
  assert.equal(fuseSources([{ ...audio, outOfArea: true }, photo]).a.status, 'ambiguous');
  assert.equal(fuseSources([audio, { ...photo, outOfArea: true }]).a.status, 'ambiguous');
});

global.window = {}; eval(fs.readFileSync(path.join(__dirname, '../ghost-data.js'), 'utf8'));
const G = global.window.GHOST;
test('at 30 units the page picks exactly the sites the Python analysis picked', () => {
  assert.deepEqual(planSites(G.sites, 30, 2).map((s) => s.id).sort(), G.plan.map((p) => p.site_id).sort());
});
test('every budget is respected, and more budget never gives a worse plan', () => {
  let last = 0;
  for (let b = leastBudget(G.sites, 2); b <= 60; b++) {
    const p = planSites(G.sites, b, 2), v = p.reduce((a, s) => a + s.value, 0);
    assert.ok(p.reduce((a, s) => a + s.cost, 0) <= b); assert.ok(v >= last); last = v;
    for (const r of ['NORTH', 'CENTRAL', 'SOUTH']) assert.ok(p.filter((s) => s.region === r).length >= 2);
  }
  assert.equal(planSites(G.sites, leastBudget(G.sites, 2) - 1, 2), null);
});
