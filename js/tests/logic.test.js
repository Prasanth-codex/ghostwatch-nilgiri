/* Run with:  node --test js/tests/logic.test.js */
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { fuseSources } = require('../fuse.js'), { planSites, leastBudget } = require('../planner.js');
const T = Date.parse('2026-12-19T06:00:00');
const audio = { id: 'a', kind: 'audio', site: 's1', sci: 'Pavo cristatus', conf: 0.6, at: T, status: 'ambiguous' };
const photo = { id: 'p', kind: 'image', site: 's1', sci: 'pavo cristatus', conf: 0.5, at: T + 3600000, status: 'ambiguous' };

test('a sound and a photo that agree become one stronger identification', () => {
  const r = fuseSources([audio, photo]);
  assert.ok(Math.abs(r.a.conf - 0.8) < 1e-9); assert.equal(r.a.partner, 'p'); assert.equal(r.p.partner, 'a');
});
test('two unsure sources stay with a person, one sure source settles it', () => {
  const r = fuseSources([audio, photo]);
  assert.equal(r.a.status, 'ambiguous'); assert.equal(r.p.status, 'ambiguous');
  assert.equal(fuseSources([audio, { ...photo, conf: 0.9, status: 'known' }]).a.status, 'known');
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

const koel = { id: 'a', kind: 'audio', site: 's1', sci: 'Eudynamys scolopaceus', group: 'aves', conf: 0.95, at: T, status: 'known' };
const fowl = { id: 'p', kind: 'image', site: 's1', sci: 'Gallus sonneratii', group: 'aves', conf: 0.45, at: T + 600000, status: 'ambiguous' };
test('when sound and photo disagree, the clearly stronger one decides, with less confidence', () => {
  const r = fuseSources([koel, fowl]);
  assert.equal(r.a.conflict, true); assert.equal(r.a.winner, 'a'); assert.equal(r.p.winner, 'a'); assert.equal(r.a.status, 'known');
  assert.ok(r.a.conf <= 0.95 && r.a.conf > 0.7);
  assert.deepEqual(fuseSources([fowl, koel]), r);
});
test('when sound and photo disagree and neither is clearly stronger, a person decides', () => {
  const r = fuseSources([koel, { ...fowl, conf: 0.9, status: 'known' }]);
  assert.equal(r.a.winner, null); assert.equal(r.a.status, 'ambiguous'); assert.equal(r.p.status, 'ambiguous'); assert.ok(r.a.conf <= 0.5);
});
test('a poor or out-of-area source loses weight in a conflict', () => {
  assert.equal(fuseSources([koel, { ...fowl, conf: 0.9, status: 'known', outOfArea: true }]).a.winner, 'a');
  assert.equal(fuseSources([{ ...koel, outOfArea: true, conf: .99 }, { ...fowl, conf: 0.15 }]).a.status, 'ambiguous');
});
test('two different kinds of animal, another time, or a reviewed file are not a conflict', () => {
  for (const change of [{ group: 'mammalia' }, { group: null }, { at: T + 3600000 }, { at: null }, { site: 's2' }, { reviewed: true }]) assert.deepEqual(fuseSources([koel, { ...fowl, ...change }]), {});
});
test('a match hours away does not hide a contradiction minutes away, one in the same half hour does', () => {
  const late = { ...koel, id: 'b', sci: fowl.sci, at: T + 4 * 3600000 };
  const r = fuseSources([koel, fowl, late]);
  assert.equal(r.a.conflict, true); assert.equal(r.p.partner, 'a'); assert.equal(r.b.partner, 'p'); assert.ok(!r.b.conflict);
  assert.ok(!fuseSources([koel, fowl, { ...late, at: T + 900000 }]).p.conflict);
});
test('one species under two scientific names agrees, and a missing confidence is ignored', () => {
  const dove = { ...koel, sci: 'Streptopelia chinensis', conf: .9 }, same = { ...fowl, sci: 'Spilopelia chinensis', conf: .9, status: 'known' };
  assert.ok(!fuseSources([dove, same]).a.conflict); assert.equal(fuseSources([dove, same]).a.partner, 'p');
  assert.deepEqual(fuseSources([dove, { ...same, conf: NaN }]), {});
});
test('one missing source changes nothing', () => { assert.deepEqual(fuseSources([koel]), {}); });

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
