/* "What to do next": picks the field-guide text that fits a result and shows it in English or Tamil.
   Only the choice is made here. The texts are in js/advice-data.js, made with Adaption (see adaption/README.md). */
(function (root) {
  /* one observation -> ids of the cases that apply, most important first (two at most) */
  root.adviceFor = (o, extra = {}) => {
    const s = o.modelStatus, audio = (o.kind || o.source) === 'audio';
    if (o.status === 'noise') {
      if (s === 'human' || s === 'vehicle') return ['person_vehicle'];
      return [s === 'blank' || (!s && !audio) ? 'empty' : 'noise'];
    }
    const out = [];
    if (o.conflict) out.push(o.decided ? 'conflict_won' : 'conflict_open');
    else if (o.status === 'unknown') out.push(`${o.cluster ? 'cluster' : 'unknown'}_${audio ? 'sound' : 'photo'}`);
    else if (o.outOfRange) out.push('not_expected');
    else if (o.lookalike) out.push('lookalike');
    else if (o.status === 'ambiguous') out.push(audio ? 'ambiguous_sound' : 'ambiguous_photo');
    else out.push(o.source === 'both' ? 'known_both' : audio ? 'known_sound' : 'known_photo');
    if (extra.sensitive) out.push('sensitive');
    if ((o.lowq || []).length) out.push(audio ? 'poor_sound' : 'poor_photo');
    if (extra.overlap) out.push('overlap');
    if (extra.animals > 1) out.push('many_animals');
    return out.slice(0, 2);
  };
  if (typeof document === 'undefined') return;

  const LANG = 'ghostwatch-advice-lang', T = () => root.ADVICE || {};
  let lang = 'en';
  try { if (localStorage.getItem(LANG) === 'ta') lang = 'ta'; } catch (_) { /* private window */ }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const paint = (el) => {
    const ids = el.dataset.advice.split(' ').filter((k) => T()[k]);
    el.hidden = !ids.length;
    if (!ids.length) return;
    el.innerHTML = `<div class="advice__head"><h4>What to do next</h4><div class="advice__lang" role="group" aria-label="Language of the advice">
      <button type="button" data-lang="en" aria-pressed="${lang === 'en'}">English</button><button type="button" data-lang="ta" lang="ta" aria-pressed="${lang === 'ta'}">தமிழ்</button></div></div>
      ${ids.map((k) => `<p lang="${lang}">${esc(T()[k][lang])}</p>`).join('')}`;
  };
  root.showAdvice = (el, ids) => { if (!el) return; el.classList.add('advice'); el.dataset.advice = ids.join(' '); paint(el); };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.advice [data-lang]'); if (!b) return;
    const box = b.closest('.advice'); lang = b.dataset.lang;
    try { localStorage.setItem(LANG, lang); } catch (_) { /* private window */ }
    document.querySelectorAll('.advice').forEach(paint);
    box.querySelector(`[data-lang="${lang}"]`).focus();
  });
})(typeof window === 'undefined' ? module.exports : window);
