/* Run with:  node --test js/tests/advice.test.js */
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), path = require('node:path');
const { adviceFor } = require('../advice.js');
const o = (x) => ({ status: 'known', source: 'audio', lowq: [], ...x, kind: x.source === 'image' ? 'image' : 'audio' });

test('each result gets the advice for its own situation', () => {
  const cases = [
    [{}, 'known_sound'], [{ source: 'image' }, 'known_photo'], [{ source: 'both' }, 'known_both'],
    [{ status: 'ambiguous' }, 'ambiguous_sound'], [{ status: 'ambiguous', source: 'image' }, 'ambiguous_photo'],
    [{ status: 'ambiguous', source: 'both', conflict: true }, 'conflict_open'], [{ source: 'both', conflict: true, decided: true }, 'conflict_won'],
    [{ status: 'unknown' }, 'unknown_sound'], [{ status: 'unknown', cluster: 'g1' }, 'cluster_sound'], [{ status: 'unknown', source: 'image', cluster: 'g1' }, 'cluster_photo'],
    [{ status: 'ambiguous', outOfRange: true }, 'not_expected'], [{ status: 'ambiguous', source: 'image', lookalike: true }, 'lookalike'],
    [{ status: 'noise', modelStatus: 'human' }, 'person_vehicle'], [{ status: 'noise', modelStatus: 'blank' }, 'empty'], [{ status: 'noise', modelStatus: 'noise' }, 'noise'],
    [{ status: 'noise', source: 'image' }, 'empty'], [{ status: 'noise' }, 'noise'],
  ];
  for (const [x, want] of cases) assert.equal(adviceFor(o(x))[0], want, JSON.stringify(x));
});

test('protecting a sensitive species comes before file quality, and two texts at most', () => {
  assert.deepEqual(adviceFor(o({ lowq: ['weak'] }), { sensitive: true, overlap: true }), ['known_sound', 'sensitive']);
  assert.deepEqual(adviceFor(o({ lowq: ['weak'] })), ['known_sound', 'poor_sound']);
});

test('every case the site can pick has an English and a Tamil text', () => {
  const g = {}; new Function('window', fs.readFileSync(path.join(__dirname, '../advice-data.js'), 'utf8'))(g);
  const src = fs.readFileSync(path.join(__dirname, '../../adaption/make_cases.py'), 'utf8');
  const ids = [...src.matchAll(/^ {4}\('([a-z_]+)', /gm)].map((m) => m[1]);
  assert.equal(ids.length, 30);
  for (const k of ids) {
    assert.ok(g.ADVICE[k] && g.ADVICE[k].en.length > 20, `${k} English`);
    assert.match(g.ADVICE[k].ta, /[\u0B80-\u0BFF]{3}/, `${k} Tamil`);
  }
});
