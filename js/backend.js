/* Canopy — Supabase backend: auth, data loading and reviewer writes.
   Without a configured project it runs in demo mode on js/data.js. */
(function () {
  const C = window.Canopy, cfg = window.CANOPY_CONFIG || {};
  const configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  let enabled = configured && !!window.supabase;
  // configured but its script didn't load: say so, never fall back to letting anyone in
  const B = (C.backend = { enabled, demo: !configured, unavailable: configured && !enabled, client: null, session: null, profile: null });

  /* Session storage that honours "Remember this device":
     remembered → localStorage, otherwise sessionStorage (gone when the browser closes). */
  const REMEMBER = 'canopy-remember';
  const storage = {
    getItem: (k) => sessionStorage.getItem(k) ?? localStorage.getItem(k),
    setItem: (k, v) => {
      if (localStorage.getItem(REMEMBER) === '0') { sessionStorage.setItem(k, v); localStorage.removeItem(k); }
      else { localStorage.setItem(k, v); sessionStorage.removeItem(k); }
    },
    removeItem: (k) => { sessionStorage.removeItem(k); localStorage.removeItem(k); },
  };
  B.setRemember = (on) => localStorage.setItem(REMEMBER, on ? '1' : '0');

  if (enabled) {
    B.client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  B.url = (path) => new URL(path, location.href).href;

  /* ---------- friendly auth errors ---------- */
  B.explain = (err) => {
    const m = (err && (err.message || err.error_description || String(err))) || '';
    if (/invalid login credentials/i.test(m)) return 'That email and password don’t match an account.';
    if (/email not confirmed/i.test(m)) return 'Confirm your email first. The link from GhostWatch AI is in your inbox.';
    if (/already registered|already exists/i.test(m)) return 'An account with this email already exists. Sign in instead, or reset your password.';
    if (/password should be at least/i.test(m)) return 'Use at least 10 characters for the password.';
    if (/not authorized/i.test(m)) return 'The confirmation email couldn’t be sent to this address. Try another address, or continue as a guest.';
    if (/invalid format|validate email|email address .* invalid/i.test(m)) return 'Enter a valid email address.';
    if (/signups? not allowed|signup is disabled/i.test(m)) return 'New accounts are closed right now. You can continue as a guest.';
    if (/different from the old password/i.test(m)) return 'Choose a password you haven’t used here before.';
    if (/rate limit|too many/i.test(m)) return 'Too many attempts. Wait a minute and try again.';
    if (/row-level security|permission denied|violates row|coerce the result to a single|PGRST116/i.test(m)) return B.profile && !B.profile.approved
      ? 'Your account is read-only, so changes aren’t saved.'
      : 'Your role doesn’t allow this change.';
    if (/failed to fetch|network/i.test(m)) return 'Can’t reach the GhostWatch AI server. Check your connection and try again.';
    return m || 'Something went wrong. Try again.';
  };

  /* ---------- demo mode: no accounts exist, so only a name is kept, in this browser ---------- */
  const DEMO = 'canopy-demo-user';
  const demoUser = () => { try { return JSON.parse(localStorage.getItem(DEMO)); } catch (e) { return null; } };
  B.demoSignIn = (email, meta) => {
    const old = demoUser(), same = old && old.email === email.toLowerCase();
    const name = email.split('@')[0].replace(/[._\-+\d]+/g, ' ').trim().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    localStorage.setItem(DEMO, JSON.stringify({ role: 'field', region: 'avalanche', full_name: name || email, ...(same ? old : {}), ...meta, email: email.toLowerCase(), active: true }));
  };

  /* ---------- guest: look around on the built-in sample data, no account, nothing sent to the database ---------- */
  B.guestSignIn = () => localStorage.setItem(DEMO, JSON.stringify({ guest: true, active: true, full_name: 'Guest', role: 'guest' }));
  const endGuest = () => localStorage.removeItem(DEMO);

  /* ---------- auth ---------- */
  B.signIn = async (email, password, remember) => {
    B.setRemember(remember);
    const { data, error } = await B.client.auth.signInWithPassword({ email, password });
    if (error) throw error; endGuest(); return data;
  };
  B.signUp = async (email, password, meta) => {
    const { data, error } = await B.client.auth.signUp({ email, password, options: { data: meta, emailRedirectTo: B.url('dashboard.html') } });
    if (error) throw error; endGuest(); return data;
  };
  B.oauth = async (provider) => {
    B.setRemember(true); endGuest();
    const { error } = await B.client.auth.signInWithOAuth({ provider, options: { redirectTo: B.url('dashboard.html'), scopes: provider === 'azure' ? 'email' : undefined } });
    if (error) throw error;
  };
  B.resetPassword = async (email) => {
    const { error } = await B.client.auth.resetPasswordForEmail(email, { redirectTo: B.url('reset.html') });
    if (error) throw error;
  };
  B.updatePassword = async (password) => {
    const { error } = await B.client.auth.updateUser({ password });
    if (error) throw error;
  };
  B.signOut = async () => {
    if (enabled) await B.client.auth.signOut();
    const d = demoUser(); if (d) localStorage.setItem(DEMO, JSON.stringify({ ...d, active: false }));
    location.href = 'login.html';
  };
  B.getSession = async () => (enabled ? (await B.client.auth.getSession()).data.session : null);

  /* ---------- helpers ---------- */
  const IST = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const ist = (ts) => {
    const p = Object.fromEntries(IST.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
    const h = p.hour === '24' ? '00' : p.hour;
    return { day: p.day, mon: p.month, year: p.year, time: `${h}:${p.minute}:${p.second}`, hms: [+h, +p.minute, +p.second], mm: String(new Date(ts).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', month: '2-digit' })) };
  };
  const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
  const must = ({ data, error }) => { if (error) throw error; return data; };

  /* ---------- load everything the UI needs, in js/data.js's shape ---------- */
  B.load = async () => {
    const q = (t, sel = '*') => B.client.from(t).select(sel);
    const [sites, species, recs, frames, clusters, obs, queue, stats, people] = await Promise.all([
      q('sites'), q('species'), q('recordings'), q('frames'), q('clusters'),
      q('observations').order('observed_at', { ascending: false }).limit(500),
      q('queue_items').order('rank'), q('season_stats'), q('profiles', 'id, full_name, role'),
    ]).then((r) => r.map(must));
    const who = Object.fromEntries(people.map((p) => [p.id, p]));
    const D = {};
    D.SITES = Object.fromEntries(sites.map((s) => [s.id, { name: s.name, lat: s.lat, lon: s.lon, elev: s.elev_m, habitat: s.habitat, recorders: s.recorders || [], cams: s.cams || [] }]));
    D.SPECIES = Object.fromEntries(species.map((s) => [s.id, { common: s.common, sci: s.sci, sil: s.sil, cluster: s.cluster, sensitive: s.sensitive }]));
    D.REC = Object.fromEntries(recs.map((r) => {
      const t = ist(r.started_at);
      return [r.id, { id: r.id, site: r.site_id, recorder: r.recorder, device: r.device, sr: r.sample_rate, date: `${t.day} ${t.mon} ${t.year}`, start: t.hms, duration: r.duration_s, fmax: r.fmax_khz, seed: r.seed || 1, events: r.events || [], noise: r.noise || [], audio_path: r.audio_path }];
    }));
    D.FRAMES = Object.fromEntries(frames.map((f) => {
      const t = ist(f.taken_at), m = f.meta || {};
      return [f.id, { id: f.id, site: f.site_id, cam: f.cam, date: `${String(t.day).padStart(2, '0')}-${t.mm}-${t.year}`, time: t.time, temp: m.temp || '', scene: m.scene || 'day', animal: m.animal, box: m.box, label: f.label, status: f.status, conf: f.conf, blur: m.blur, lowq: f.low_quality, occluded: m.occluded, seed: m.seed || 1, dir: m.dir || 1, obs: m.obs, match: m.match, image_path: f.image_path }];
    }));
    D.CLUSTERS = Object.fromEntries(clusters.map((c) => [c.id, { id: c.id, group: c.likely_group, level: c.level, gconf: c.group_conf, detections: c.detections, sites: c.site_ids || [], first: c.first_seen, last: c.last_seen, hours: c.hours, freq: c.freq, nearest: [c.nearest, c.nearest_sim || 0], center: [c.map_x, c.map_y], n: c.map_n || 10, rec: c.recording_id, status: c.status, taxa: c.taxa || '', note: c.note || '' }]));
    D.OBS = obs.map((o) => {
      const t = ist(o.observed_at), e = o.evidence || {};
      return { id: o.id, date: `${t.day} ${t.mon}`, time: t.time, site: o.site_id, sp: o.species_id, status: o.status, modelStatus: o.model_status, source: o.source, conf: o.conf, rec: o.recording_id, ev: o.event_id, frame: o.frame_id, cluster: o.cluster_id, outOfRange: o.out_of_range,
        audio: e.audio || null, image: e.image || null, habitat: e.habitat || { text: '', conf: 0 }, uncertainty: e.uncertainty ?? 1 - o.conf, explain: e.explain || '', whyNot: e.whyNot || null, tax: e.tax || [], conflict: !!e.conflict };
    });
    D.QUEUE = queue.map((x) => {
      const p = x.reviewer_id && who[x.reviewer_id], name = p ? p.full_name : x.reviewer_name;
      return { id: x.id, kind: x.kind, group: x.likely_group, novelty: x.novelty, heard: x.times_heard, sites: x.site_count, fit: x.eco_fit, status: x.status, who: name ? [initials(name), name] : null, reason: x.reason, siteIds: x.site_ids || [] };
    });
    const S = Object.fromEntries(stats.map((s) => [s.key, s.value]));
    Object.assign(D, { WEEKS: S.weeks || [], WEEK_START: S.week_start || [], RICHNESS: S.richness || [], UNKNOWNS: S.unknowns || [], ACTIVITY: S.activity || {}, CORR: S.corr || [], FLAGS: (S.flags || []).filter((f) => D.OBS.some((o) => o.id === f.obs)), KNOWN_CLUSTERS: S.known_clusters || [], NOISE_CLOUDS: S.noise_clouds || [], HEADLINE: S.headline || null });
    // replace in place so modules that captured window.CANOPY keep working
    const T = window.CANOPY || (window.CANOPY = {});
    Object.keys(T).forEach((k) => delete T[k]);
    Object.assign(T, D);
    return T;
  };

  /* ---------- writes ---------- */
  const write = async (fn) => { if (!enabled) return { demo: true }; const { error } = await fn(); if (error) throw error; return {}; };
  B.setStatus = (obsId, status) => write(() => B.client.from('observations').update({ status }).eq('id', obsId).select('id').single());
  B.setQueueStatus = (id, status) => write(() => B.client.from('queue_items').update({ status, updated_at: new Date().toISOString() }).eq('id', id).select('id').single());
  B.proposeName = (clusterId, name) => write(() => B.client.from('cluster_names').insert({ cluster_id: clusterId, name, proposed_by: B.session.user.id }));
  B.voteFlag = (obsId, verdict) => write(() => B.client.from('range_flag_votes').upsert({ observation_id: obsId, voter_id: B.session.user.id, verdict }));
  B.addNote = (obsId, body) => write(() => B.client.from('notes').insert({ observation_id: obsId, body, author_id: B.session.user.id }));
  B.notes = async (obsId) => {
    if (!enabled) return null;
    const rows = must(await B.client.from('notes').select('id, body, created_at, author_name, author_meta, author:profiles(full_name, role)').eq('observation_id', obsId).order('created_at'));
    const ROLE = { field: 'Field researcher', taxonomist: 'Taxonomist', forest: 'Forest department', student: 'Student', coordinator: 'Coordinator' };
    return rows.map((n) => {
      const t = ist(n.created_at);
      return { who: n.author ? n.author.full_name : n.author_name, meta: `${n.author ? ROLE[n.author.role] : n.author_meta} · ${t.day} ${t.mon} ${t.time.slice(0, 5)}`, body: n.body };
    });
  };
  B.upload = async (siteId, files, onProgress) => {
    if (!enabled) throw new Error('Connect Supabase in js/config.js to upload files.');
    const day = new Date().toISOString().slice(0, 10), done = [];
    for (const f of files) {
      const kind = f.type.startsWith('image/') ? 'image' : 'audio', bucket = kind === 'image' ? 'frames' : 'recordings';
      const path = `${siteId}/${day}/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, '_')}`;
      onProgress && onProgress(f, 'uploading');
      const up = await B.client.storage.from(bucket).upload(path, f, { contentType: f.type || undefined, upsert: false });
      if (up.error) { onProgress && onProgress(f, 'failed', B.explain(up.error)); continue; }
      const ins = await B.client.from('uploads').insert({ site_id: siteId, kind, storage_path: `${bucket}/${path}`, file_name: f.name, size_bytes: f.size, uploaded_by: B.session.user.id });
      onProgress && onProgress(f, ins.error ? 'failed' : 'done', ins.error && B.explain(ins.error));
      if (!ins.error) done.push(f);
    }
    return done;
  };

  /* ---------- page boot ----------
     Pages with <body data-auth="required"> need a signed-in user; everything they render
     waits on Canopy.ready, which resolves once the session and data are loaded. */
  const required = document.body && document.body.dataset.auth === 'required';
  C.ready = (async () => {
    if (!required) return { demo: !enabled };
    const d = demoUser();
    if (d && d.active && (B.demo || d.guest)) {
      enabled = B.enabled = false; B.demo = true; B.profile = { ...d, approved: true, demo: true }; return { demo: true }; }
    const session = await B.getSession();
    if (!session) { location.replace('login.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.search + location.hash)); return new Promise(() => {}); }
    B.session = session;
    const { data: profile } = await B.client.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
    B.profile = profile || { full_name: session.user.email, role: 'student', approved: false };
    B.client.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') location.replace('login.html'); });
    try { await B.load(); }
    catch (e) { document.body.insertAdjacentHTML('afterbegin', `<div class="banner banner--err">Couldn’t load data: ${C.esc(B.explain(e))}</div>`); throw e; }
    return { demo: false };
  })();

  /* status line shown under the top bar on app pages */
  B.bannerHTML = () => {
    if (B.profile && !B.profile.approved) return `<div class="banner banner--warn">Your account is read-only. You can browse everything, but changes and notes aren’t saved.</div>`;
    return '';
  };
})();
