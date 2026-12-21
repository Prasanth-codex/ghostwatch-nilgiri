/* Canopy — prototype field data, Nilgiri Biosphere, December 2026. All times IST. */
window.CANOPY = (function () {
  const SITES = {
    avalanche: { name: 'Avalanche', lat: 11.2906, lon: 76.5893, elev: 2036, habitat: 'Shola–grassland edge', recorders: ['AV-03'], cams: ['CT-AV-04'] },
    mukurthi: { name: 'Mukurthi', lat: 11.2712, lon: 76.5126, elev: 2450, habitat: 'Montane grassland, ridge shola', recorders: ['MK-01'], cams: ['CT-MK-02'] },
    upperbhavani: { name: 'Upper Bhavani', lat: 11.2245, lon: 76.5530, elev: 2105, habitat: 'Reservoir margin, shola stream', recorders: ['UB-02'], cams: ['CT-UB-01'] },
    doddabetta: { name: 'Doddabetta', lat: 11.4022, lon: 76.7364, elev: 2637, habitat: 'Summit shola, wattle edge', recorders: [], cams: ['CT-DB-02', 'CT-DB-03'] },
    bangitappal: { name: 'Bangitappal', lat: 11.2310, lon: 76.4705, elev: 2210, habitat: 'Shola stream, grassland', recorders: ['BT-02'], cams: ['CT-BT-01'] },
    western: { name: 'Western Catchment', lat: 11.3150, lon: 76.5560, elev: 2180, habitat: 'Grassland, wet seepage', recorders: [], cams: [] },
  };

  const SPECIES = {
    nlt: { common: 'Nilgiri laughingthrush', sci: 'Montecincla cachinnans', sil: 'bird' },
    nlp: { common: 'Nilgiri pipit', sci: 'Anthus nilghiriensis', sil: 'bird' },
    pfp: { common: 'Paddyfield pipit', sci: 'Anthus rufulus', sil: 'bird' },
    tahr: { common: 'Nilgiri tahr', sci: 'Nilgiritragus hylocrius', sil: 'bovid' },
    mwt: { common: 'Malabar whistling thrush', sci: 'Myophonus horsfieldii', sil: 'bird' },
    gaur: { common: 'Indian gaur', sci: 'Bos gaurus', sil: 'bovid' },
    rtin: { common: 'Nilgiri bush frog', sci: 'Raorchestes tinniens', sil: 'frog' },
    nfc: { common: 'Nilgiri flycatcher', sci: 'Eumyias albicaudatus', sil: 'bird' },
    wbs: { common: 'White-bellied sholakili', sci: 'Sholicola albiventris', sil: 'bird' },
    nwp: { common: 'Nilgiri wood pigeon', sci: 'Columba elphinstonii', sil: 'bird' },
    gjf: { common: 'Grey junglefowl', sci: 'Gallus sonneratii', sil: 'bird' },
    sambar: { common: 'Sambar', sci: 'Rusa unicolor', sil: 'deer' },
    leopard: { common: 'Indian leopard', sci: 'Panthera pardus fusca', sil: 'cat' },
    u07: { common: 'Raorchestes sp.', sci: 'cluster U-07', sil: 'frog', cluster: 'U-07' },
    u12: { common: 'Leiothrichidae sp.', sci: 'cluster U-12', sil: 'bird', cluster: 'U-12' },
    rain: { common: 'Rain', sci: 'on recorder housing', sil: 'noise' },
    vehicle: { common: 'Vehicle', sci: 'Avalanche–Emerald road', sil: 'noise' },
    trigger: { common: 'False trigger', sci: 'vegetation movement', sil: 'noise' },
  };

  /* ---------- recordings ---------- */
  const REC = {
    'R-AV03-0614': {
      id: 'R-AV03-0614', site: 'avalanche', recorder: 'AV-03', device: 'AudioMoth 1.2', sr: '48 kHz', date: '19 Dec 2026', start: [6, 14, 20], duration: 30, fmax: 10, seed: 11,
      events: [
        { id: 'e1', sp: 'nlt', status: 'known', conf: .91, kind: 'laugh', t0: 2.1, t1: 5.8, f0: 2.1, f1: 3.4, obs: 'OBS-1219-0412' },
        { id: 'e2', sp: 'mwt', status: 'known', conf: .87, kind: 'whistle', t0: 8.4, t1: 13.6, f0: 1.4, f1: 2.8, obs: 'OBS-1219-0413', labelPos: 'below' },
        { id: 'e3', sp: 'nfc', status: 'known', conf: .74, kind: 'trill', t0: 10.6, t1: 13.1, f0: 2.5, f1: 5.6, tint: 2, labelPos: 'right' },
        { id: 'e4', sp: 'u12', status: 'unknown', conf: .41, kind: 'laugh', t0: 17.6, t1: 21.2, f0: 3.9, f1: 5.2, obs: 'OBS-1219-0415' },
        { id: 'e5', sp: 'nlp', status: 'ambiguous', conf: .58, kind: 'pipit', t0: 23.6, t1: 26.2, f0: 5.2, f1: 7.1, obs: 'OBS-1219-0416' },
      ],
      noise: [
        { kind: 'vehicle', label: 'Vehicle', t0: 0, t1: 4.4, f0: 0, f1: 1.5 },
        { kind: 'rain', label: 'Rain', t0: 14.2, t1: 16.9, f0: 0, f1: 10 },
        { kind: 'insect', label: 'Insect chorus', t0: 0, t1: 30, f0: 7.6, f1: 8.7, band: true },
        { kind: 'wind', label: 'Wind', t0: 26.4, t1: 30, f0: 0, f1: 1.3 },
      ],
    },
    'R-MK01-0541': {
      id: 'R-MK01-0541', site: 'mukurthi', recorder: 'MK-01', device: 'AudioMoth 1.2', sr: '48 kHz', date: '19 Dec 2026', start: [5, 41, 10], duration: 30, fmax: 10, seed: 23,
      events: [
        { id: 'm1', sp: 'nlp', status: 'ambiguous', conf: .62, kind: 'pipit', t0: 7.0, t1: 10.6, f0: 4.9, f1: 7.0, obs: 'OBS-1219-0391' },
        { id: 'm2', sp: 'nlt', status: 'known', conf: .83, kind: 'laugh', t0: 17.5, t1: 21.0, f0: 2.2, f1: 3.3 },
      ],
      noise: [{ kind: 'wind', label: 'Wind', t0: 0, t1: 30, f0: 0, f1: 1.7, band: true }],
    },
    'R-UB02-0452': {
      id: 'R-UB02-0452', site: 'upperbhavani', recorder: 'UB-02', device: 'Song Meter Mini 2', sr: '48 kHz', date: '19 Dec 2026', start: [4, 52, 0], duration: 30, fmax: 10, seed: 37,
      events: [{ id: 'u1', sp: 'u07', status: 'unknown', conf: .38, kind: 'frog', t0: 9.0, t1: 27.5, f0: 3.6, f1: 4.6, obs: 'OBS-1219-0377' }],
      noise: [
        { kind: 'insect', label: 'Insect chorus', t0: 0, t1: 30, f0: 5.6, f1: 6.8, band: true },
        { kind: 'rain', label: 'Drizzle', t0: 19.5, t1: 24.5, f0: 0, f1: 10 },
      ],
    },
    'R-UB02-0430': {
      id: 'R-UB02-0430', site: 'upperbhavani', recorder: 'UB-02', device: 'Song Meter Mini 2', sr: '48 kHz', date: '19 Dec 2026', start: [4, 30, 40], duration: 30, fmax: 10, seed: 41,
      events: [], noise: [{ kind: 'rain', label: 'Rain', t0: 0, t1: 30, f0: 0, f1: 10, obs: 'OBS-1219-0371' }],
    },
    'R-UB02-0247': {
      id: 'R-UB02-0247', site: 'upperbhavani', recorder: 'UB-02', device: 'Song Meter Mini 2', sr: '48 kHz', date: '19 Dec 2026', start: [2, 47, 5], duration: 30, fmax: 10, seed: 53,
      events: [{ id: 'k1', sp: 'rtin', status: 'known', conf: .79, kind: 'frog', t0: 7.0, t1: 24.0, f0: 2.6, f1: 3.3, obs: 'OBS-1219-0360' }],
      noise: [{ kind: 'insect', label: 'Insect chorus', t0: 0, t1: 30, f0: 5.6, f1: 6.9, band: true }],
    },
    'R-AV03-0022': {
      id: 'R-AV03-0022', site: 'avalanche', recorder: 'AV-03', device: 'AudioMoth 1.2', sr: '48 kHz', date: '19 Dec 2026', start: [0, 22, 0], duration: 30, fmax: 10, seed: 61,
      events: [{ id: 'v1', sp: 'rtin', status: 'known', conf: .66, kind: 'frog', t0: 20, t1: 29, f0: 2.6, f1: 3.3 }],
      noise: [{ kind: 'vehicle', label: 'Vehicle', t0: 6, t1: 22, f0: 0, f1: 2, obs: 'OBS-1219-0349' }, { kind: 'insect', label: 'Insect chorus', t0: 0, t1: 30, f0: 5.4, f1: 6.6, band: true }],
    },
    'R-BT02-1952': {
      id: 'R-BT02-1952', site: 'bangitappal', recorder: 'BT-02', device: 'AudioMoth 1.2', sr: '48 kHz', date: '18 Dec 2026', start: [19, 52, 30], duration: 30, fmax: 10, seed: 71,
      events: [{ id: 'b1', sp: 'u07', status: 'unknown', conf: .44, kind: 'frog', t0: 6, t1: 26, f0: 3.7, f1: 4.7, obs: 'OBS-1218-0330' }],
      noise: [{ kind: 'insect', label: 'Insect chorus', t0: 0, t1: 30, f0: 5.8, f1: 7.0, band: true }],
    },
    'R-MK01-1648': {
      id: 'R-MK01-1648', site: 'mukurthi', recorder: 'MK-01', device: 'AudioMoth 1.2', sr: '48 kHz', date: '18 Dec 2026', start: [16, 48, 14], duration: 30, fmax: 10, seed: 83,
      events: [{ id: 's1', sp: 'wbs', status: 'known', conf: .84, kind: 'sholakili', t0: 5, t1: 14, f0: 2.6, f1: 6.2, obs: 'OBS-1218-0311' }],
      noise: [{ kind: 'wind', label: 'Wind', t0: 0, t1: 30, f0: 0, f1: 1.4, band: true }],
    },
  };

  /* ---------- camera-trap frames ---------- */
  const FRAMES = {
    'F-AV04-0614': { id: 'F-AV04-0614', site: 'avalanche', cam: 'CT-AV-04', date: '19-12-2026', time: '06:14:22', temp: '9°C', scene: 'dawn', animal: 'bird', box: [148, 116, 50, 38], label: 'Nilgiri laughingthrush', status: 'known', conf: .78, seed: 5, obs: 'OBS-1219-0412', match: { obs: 'OBS-1219-0412', time: '06:14:22' } },
    'F-MK02-0558': { id: 'F-MK02-0558', site: 'mukurthi', cam: 'CT-MK-02', date: '19-12-2026', time: '05:58:03', temp: '6°C', scene: 'dawn', animal: 'tahr', box: [92, 66, 132, 106], label: 'Nilgiri tahr', status: 'known', conf: .94, seed: 8, obs: 'OBS-1219-0398' },
    'F-MK02-0541': { id: 'F-MK02-0541', site: 'mukurthi', cam: 'CT-MK-02', date: '19-12-2026', time: '05:41:17', temp: '6°C', scene: 'dawn', animal: 'bird', box: [196, 122, 44, 32], label: 'Paddyfield pipit', status: 'ambiguous', conf: .55, blur: true, lowq: true, seed: 9, obs: 'OBS-1219-0391', match: { obs: 'OBS-1219-0391', time: '05:41:17' } },
    'F-BT01-0318': { id: 'F-BT01-0318', site: 'bangitappal', cam: 'CT-BT-01', date: '19-12-2026', time: '03:18:30', temp: '8°C', scene: 'ir', animal: 'gaur', box: [60, 50, 196, 126], label: 'Indian gaur', status: 'known', conf: .89, seed: 12, obs: 'OBS-1219-0366' },
    'F-DB03-0105': { id: 'F-DB03-0105', site: 'doddabetta', cam: 'CT-DB-03', date: '19-12-2026', time: '01:05:55', temp: '5°C', scene: 'ir', animal: 'sambar', box: [118, 50, 150, 128], label: 'Sambar', status: 'known', conf: .83, seed: 14, dir: -1, obs: 'OBS-1219-0352' },
    'F-DB03-2341': { id: 'F-DB03-2341', site: 'doddabetta', cam: 'CT-DB-03', date: '18-12-2026', time: '23:41:07', temp: '6°C', scene: 'ir', animal: 'leopard', box: [34, 98, 164, 72], label: 'Indian leopard', status: 'ambiguous', conf: .52, occluded: true, lowq: true, seed: 16, obs: 'OBS-1218-0341' },
    'F-DB02-1726': { id: 'F-DB02-1726', site: 'doddabetta', cam: 'CT-DB-02', date: '18-12-2026', time: '17:26:40', temp: '11°C', scene: 'day', animal: 'tahr', box: [206, 98, 62, 48], label: 'Nilgiri tahr', status: 'ambiguous', conf: .71, seed: 18, dir: -1, obs: 'OBS-1218-0302' },
    'F-UB01-1402': { id: 'F-UB01-1402', site: 'upperbhavani', cam: 'CT-UB-01', date: '18-12-2026', time: '14:02:48', temp: '15°C', scene: 'day', animal: null, box: null, label: 'False trigger', status: 'noise', conf: .97, seed: 21, obs: 'OBS-1218-0296' },
  };

  /* ---------- observations (newest first) ---------- */
  const TAX_NLT = [['Aves', .99], ['Passeriformes', .98], ['Leiothrichidae', .95], ['Montecincla', .93], ['M. cachinnans', .91]];
  const OBS = [
    { id: 'OBS-1219-0416', date: '19 Dec', time: '06:14:43', site: 'avalanche', sp: 'nlp', status: 'ambiguous', source: 'audio', conf: .58, rec: 'R-AV03-0614', ev: 'e5',
      audio: { label: 'Nilgiri pipit', conf: .58 }, image: null, habitat: { text: 'Grassland edge, 2,036 m — fits', conf: .81 }, uncertainty: .42,
      explain: 'Short buzzy notes match pipit structure, but the clip is 2.6 s long and partly masked by the insect chorus band.', whyNot: { sp: 'pfp', thisF: [5.2, 7.1], refF: [4.6, 6.2], delta: '+0.6 kHz · notes 30% shorter' },
      tax: [['Aves', .99], ['Passeriformes', .96], ['Motacillidae', .88], ['Anthus', .74], ['?', .58]] },
    { id: 'OBS-1219-0415', date: '19 Dec', time: '06:14:37', site: 'avalanche', sp: 'u12', status: 'unknown', source: 'audio', conf: .41, rec: 'R-AV03-0614', ev: 'e4', cluster: 'U-12',
      audio: { label: 'Leiothrichidae sp. (U-12)', conf: .41 }, image: null, habitat: { text: 'Shola edge, dawn — fits laughingthrush niche', conf: .77 }, uncertainty: .59,
      explain: 'Call is <span class="mono">1.8 kHz</span> higher than the Nilgiri laughingthrush reference, with the same chevron shape and note rhythm. Recurs at dawn on 9 of the last 12 days.',
      whyNot: { sp: 'nlt', thisF: [3.9, 5.2], refF: [2.1, 3.4], delta: '+1.8 kHz peak · same note rate' },
      tax: [['Aves', .99], ['Passeriformes', .97], ['Leiothrichidae', .82], ['?', .41]] },
    { id: 'OBS-1219-0413', date: '19 Dec', time: '06:14:28', site: 'avalanche', sp: 'mwt', status: 'known', source: 'audio', conf: .87, rec: 'R-AV03-0614', ev: 'e2',
      audio: { label: 'Malabar whistling thrush', conf: .87 }, image: null, habitat: { text: 'Shola stream within 120 m — fits', conf: .9 }, uncertainty: .13,
      explain: 'Rambling whistled phrases between 1.4 and 2.8 kHz. A Nilgiri flycatcher overlaps from 06:14:30; the two are separated cleanly.', whyNot: { sp: 'wbs', thisF: [1.4, 2.8], refF: [2.6, 6.2], delta: '−1.9 kHz · longer, smoother notes' },
      tax: [['Aves', .99], ['Passeriformes', .98], ['Muscicapidae', .93], ['Myophonus', .9], ['M. horsfieldii', .87]] },
    { id: 'OBS-1219-0412', date: '19 Dec', time: '06:14:22', site: 'avalanche', sp: 'nlt', status: 'known', source: 'both', conf: .91, rec: 'R-AV03-0614', ev: 'e1', frame: 'F-AV04-0614',
      audio: { label: 'Nilgiri laughingthrush', conf: .91 }, image: { label: 'Nilgiri laughingthrush', conf: .78 }, habitat: { text: 'Shola–grassland edge, 2,036 m — fits', conf: .93 }, uncertainty: .07,
      explain: 'Audio and camera trap CT-AV-04 agree within the same 10-second window. Chevron notes peak at <span class="mono">2.9 kHz</span>, inside the reference range.', whyNot: { sp: 'u12', thisF: [2.1, 3.4], refF: [3.9, 5.2], delta: '−1.8 kHz vs cluster U-12' },
      tax: TAX_NLT },
    { id: 'OBS-1219-0398', date: '19 Dec', time: '05:58:03', site: 'mukurthi', sp: 'tahr', status: 'known', source: 'image', conf: .94, frame: 'F-MK02-0558',
      audio: null, image: { label: 'Nilgiri tahr', conf: .94 }, habitat: { text: 'Montane grassland cliff, 2,450 m — fits', conf: .96 }, uncertainty: .05,
      explain: 'Adult saddleback profile with backswept horns. No recorder within 300 m of CT-MK-02.', whyNot: { sp: 'sambar', delta: 'horn shape and body proportions' },
      tax: [['Mammalia', .99], ['Artiodactyla', .99], ['Bovidae', .97], ['Nilgiritragus', .95], ['N. hylocrius', .94]] },
    { id: 'OBS-1219-0391', date: '19 Dec', time: '05:41:17', site: 'mukurthi', sp: 'nlp', status: 'ambiguous', source: 'both', conf: .55, rec: 'R-MK01-0541', ev: 'm1', frame: 'F-MK02-0541', conflict: true,
      audio: { label: 'Nilgiri pipit', conf: .62 }, image: { label: 'Paddyfield pipit', conf: .55, lowq: true }, habitat: { text: 'Montane grassland above 2,000 m — favours Nilgiri pipit', conf: .84 }, uncertainty: .45,
      explain: 'The frame is motion-blurred, so plumage streaking cannot be read. The call is 0.4 kHz above paddyfield pipit reference songs. Habitat leans towards Nilgiri pipit.',
      whyNot: { sp: 'pfp', thisF: [4.9, 7.0], refF: [4.5, 6.4], delta: '+0.4 kHz · buzzier notes' },
      tax: [['Aves', .99], ['Passeriformes', .97], ['Motacillidae', .9], ['Anthus', .86], ['?', .55]] },
    { id: 'OBS-1219-0377', date: '19 Dec', time: '04:52:09', site: 'upperbhavani', sp: 'u07', status: 'unknown', source: 'audio', conf: .38, rec: 'R-UB02-0452', ev: 'u1', cluster: 'U-07',
      audio: { label: 'Raorchestes sp. (U-07)', conf: .38 }, image: null, habitat: { text: 'Stream-side shola, night — fits bush frogs', conf: .88 }, uncertainty: .62,
      explain: 'Metallic pulses in groups of 3–6, <span class="mono">0.9 kHz</span> higher and 20% faster than Raorchestes tinniens. No match in the reference library.',
      whyNot: { sp: 'rtin', thisF: [3.6, 4.6], refF: [2.6, 3.3], delta: '+0.9 kHz · faster pulse rate' },
      tax: [['Amphibia', .99], ['Anura', .98], ['Rhacophoridae', .9], ['Raorchestes', .71], ['?', .38]] },
    { id: 'OBS-1219-0371', date: '19 Dec', time: '04:30:44', site: 'upperbhavani', sp: 'rain', status: 'noise', source: 'audio', conf: .96, rec: 'R-UB02-0430', ev: null,
      audio: { label: 'Rain on recorder housing', conf: .96 }, image: null, habitat: { text: 'Not applicable', conf: 0 }, uncertainty: .04,
      explain: 'Broadband drop impulses across the full 0–10 kHz range for the whole clip. Filtered before species detection.', whyNot: null, tax: [['Noise', .96], ['Weather', .96], ['Rain', .96]] },
    { id: 'OBS-1219-0366', date: '19 Dec', time: '03:18:30', site: 'bangitappal', sp: 'gaur', status: 'known', source: 'image', conf: .89, frame: 'F-BT01-0318',
      audio: null, image: { label: 'Indian gaur', conf: .89 }, habitat: { text: 'Shola stream crossing — fits', conf: .9 }, uncertainty: .11,
      explain: 'Dorsal ridge, white stockings and upturned horns visible under infrared.', whyNot: { sp: 'sambar', delta: 'dorsal hump and stockings' },
      tax: [['Mammalia', .99], ['Artiodactyla', .99], ['Bovidae', .96], ['Bos', .92], ['B. gaurus', .89]] },
    { id: 'OBS-1219-0360', date: '19 Dec', time: '02:47:12', site: 'upperbhavani', sp: 'rtin', status: 'known', source: 'audio', conf: .79, rec: 'R-UB02-0247', ev: 'k1',
      audio: { label: 'Nilgiri bush frog', conf: .79 }, image: null, habitat: { text: 'Stream-side shola — fits', conf: .9 }, uncertainty: .21,
      explain: 'Pulse groups at 2.6–3.3 kHz match R. tinniens reference recordings from Avalanche (2019).', whyNot: { sp: 'u07', thisF: [2.6, 3.3], refF: [3.6, 4.6], delta: '−0.9 kHz vs cluster U-07' },
      tax: [['Amphibia', .99], ['Anura', .98], ['Rhacophoridae', .95], ['Raorchestes', .88], ['R. tinniens', .79]] },
    { id: 'OBS-1219-0352', date: '19 Dec', time: '01:05:55', site: 'doddabetta', sp: 'sambar', status: 'known', source: 'image', conf: .83, frame: 'F-DB03-0105',
      audio: null, image: { label: 'Sambar', conf: .83 }, habitat: { text: 'Summit shola — fits', conf: .86 }, uncertainty: .17,
      explain: 'Stag with three-tined antlers, walking left. Doddabetta has no acoustic recorder.', whyNot: { sp: 'gaur', delta: 'antlers, no dorsal ridge' },
      tax: [['Mammalia', .99], ['Artiodactyla', .99], ['Cervidae', .93], ['Rusa', .87], ['R. unicolor', .83]] },
    { id: 'OBS-1219-0349', date: '19 Dec', time: '00:22:10', site: 'avalanche', sp: 'vehicle', status: 'noise', source: 'audio', conf: .93, rec: 'R-AV03-0022', ev: null,
      audio: { label: 'Vehicle — engine harmonics', conf: .93 }, image: null, habitat: { text: 'Not applicable', conf: 0 }, uncertainty: .07,
      explain: 'Harmonic stack rising from 160 Hz, 16 s long. Road lies 340 m from AV-03.', whyNot: null, tax: [['Noise', .93], ['Anthropogenic', .93], ['Vehicle', .93]] },
    { id: 'OBS-1218-0341', date: '18 Dec', time: '23:41:07', site: 'doddabetta', sp: 'leopard', status: 'ambiguous', source: 'image', conf: .52, frame: 'F-DB03-2341',
      audio: null, image: { label: 'Indian leopard', conf: .52, lowq: true }, habitat: { text: 'Summit shola — fits', conf: .8 }, uncertainty: .48,
      explain: 'Subject is half behind a trunk; only hindquarters and tail are visible. Rosettes cannot be confirmed under IR.', whyNot: { sp: 'sambar', delta: 'long tail, low body' },
      tax: [['Mammalia', .99], ['Carnivora', .9], ['Felidae', .72], ['Panthera', .55], ['?', .52]] },
    { id: 'OBS-1218-0330', date: '18 Dec', time: '19:52:36', site: 'bangitappal', sp: 'u07', status: 'unknown', source: 'audio', conf: .44, rec: 'R-BT02-1952', ev: 'b1', cluster: 'U-07',
      audio: { label: 'Raorchestes sp. (U-07)', conf: .44 }, image: null, habitat: { text: 'Shola stream, dusk — fits', conf: .86 }, uncertainty: .56,
      explain: 'Same pulse structure as U-07 at Upper Bhavani, 9 km away. Third site this month.', whyNot: { sp: 'rtin', thisF: [3.7, 4.7], refF: [2.6, 3.3], delta: '+1.0 kHz · faster pulse rate' },
      tax: [['Amphibia', .99], ['Anura', .98], ['Rhacophoridae', .9], ['Raorchestes', .71], ['?', .44]] },
    { id: 'OBS-1218-0311', date: '18 Dec', time: '16:48:19', site: 'mukurthi', sp: 'wbs', status: 'known', source: 'audio', conf: .84, rec: 'R-MK01-1648', ev: 's1',
      audio: { label: 'White-bellied sholakili', conf: .84 }, image: null, habitat: { text: 'Ridge shola — fits', conf: .9 }, uncertainty: .16,
      explain: 'Scratchy, wide-ranging phrases of 3–6 notes. Endemic to shola above 1,800 m.', whyNot: { sp: 'mwt', thisF: [2.6, 6.2], refF: [1.4, 2.8], delta: '+1.9 kHz · scratchier' },
      tax: [['Aves', .99], ['Passeriformes', .98], ['Muscicapidae', .94], ['Sholicola', .88], ['S. albiventris', .84]] },
    { id: 'OBS-1218-0302', date: '18 Dec', time: '17:26:40', site: 'doddabetta', sp: 'tahr', status: 'ambiguous', source: 'image', conf: .71, frame: 'F-DB02-1726', outOfRange: true,
      audio: null, image: { label: 'Nilgiri tahr', conf: .71 }, habitat: { text: 'Summit, 2,637 m — 4.2 km outside known range', conf: .38 }, uncertainty: .29,
      explain: 'Image model is fairly sure, but habitat model flags this as outside the 2025 range. Could be a dispersing animal, or a feral goat.', whyNot: { sp: 'sambar', delta: 'horn curve, size' },
      tax: [['Mammalia', .99], ['Artiodactyla', .98], ['Bovidae', .9], ['Nilgiritragus', .74], ['N. hylocrius', .71]] },
    { id: 'OBS-1218-0296', date: '18 Dec', time: '14:02:48', site: 'upperbhavani', sp: 'trigger', status: 'noise', source: 'image', conf: .97, frame: 'F-UB01-1402',
      audio: null, image: { label: 'Empty frame', conf: .97 }, habitat: { text: 'Not applicable', conf: 0 }, uncertainty: .03,
      explain: 'Grass movement triggered the sensor in wind. No animal in any of the 3 burst frames.', whyNot: null, tax: [['Noise', .97], ['False trigger', .97]] },
  ];

  /* ---------- unknown clusters ---------- */
  const CLUSTERS = {
    'U-07': { id: 'U-07', group: 'Raorchestes sp.', level: 'genus', gconf: .71, detections: 214, sites: ['upperbhavani', 'avalanche', 'bangitappal'], first: '28 Nov 2026', last: '19 Dec 04:52', hours: '19:40–02:10', freq: '3.6–4.6 kHz', nearest: ['Raorchestes tinniens', .34], center: [27, 80], n: 34, rec: 'R-UB02-0452', status: 'New', taxa: 'Amphibia · Rhacophoridae',
      note: 'No image for this cluster yet. Bush frogs are rarely caught on camera traps — a hand-held survey along the Upper Bhavani stream would help.' },
    'U-12': { id: 'U-12', group: 'Leiothrichidae sp.', level: 'family', gconf: .64, detections: 37, sites: ['avalanche', 'mukurthi'], first: '7 Dec 2026', last: '19 Dec 06:14', hours: '05:50–07:20', freq: '3.9–5.2 kHz', nearest: ['Montecincla cachinnans', .29], center: [57, 39], n: 20, rec: 'R-AV03-0614', status: 'Under review', taxa: 'Aves · Passeriformes',
      note: 'No image for this cluster yet. CT-AV-04 faces the right edge; move it 20 m toward the shola at dawn.' },
    'U-15': { id: 'U-15', group: 'Rhacophoridae ?', level: 'family', gconf: .52, detections: 19, sites: ['bangitappal'], first: '2 Dec 2026', last: '17 Dec 21:30', hours: '20:10–23:40', freq: '1.8–2.4 kHz', nearest: ['Raorchestes tinniens', .51], center: [13, 58], n: 14, rec: 'R-BT02-1952', status: 'Under review', taxa: 'Amphibia · Anura',
      note: 'Only heard after rain above 12 mm.' },
    'U-03': { id: 'U-03', group: 'Gryllidae ?', level: 'family', gconf: .58, detections: 506, sites: ['upperbhavani', 'avalanche', 'mukurthi', 'bangitappal'], first: '14 Oct 2026', last: '19 Dec 03:02', hours: '18:30–05:10', freq: '6.0–7.2 kHz', nearest: ['Insect chorus (unresolved)', .22], center: [86, 76], n: 28, rec: 'R-UB02-0247', status: 'Under review', taxa: 'Insecta · Orthoptera',
      note: '61% overlap with the insect chorus band. Likely a cricket, outside Canopy’s target taxa.' },
    'U-18': { id: 'U-18', group: 'Unresolved', level: 'none', gconf: .31, detections: 12, sites: ['avalanche', 'upperbhavani'], first: '30 Nov 2026', last: '9 Dec 11:20', hours: 'any', freq: '0.05–0.3 kHz', nearest: ['Electrical hum', .08], center: [74, 11], n: 10, rec: 'R-AV03-0022', status: 'Dismissed', taxa: '—',
      note: 'Dismissed by A. Kurian on 10 Dec: matches AV-03 power-supply hum at 50 Hz harmonics.' },
  };

  const KNOWN_CLUSTERS = [
    ['nlt', [47, 30], 46], ['mwt', [31, 47], 40], ['nfc', [64, 21], 34], ['nlp', [70, 55], 30], ['rtin', [21, 71], 42], ['wbs', [42, 61], 32], ['nwp', [83, 36], 26], ['gjf', [56, 74], 30],
  ];
  const NOISE_CLOUDS = [['Rain', [10, 15]], ['Wind', [26, 8]], ['Insect chorus', [95, 60]], ['Vehicle', [93, 93]]];

  /* ---------- queue ---------- */
  const QUEUE = [
    { id: 'U-07', kind: 'cluster', group: 'Raorchestes sp.', novelty: .88, heard: 214, sites: 3, fit: .81, status: 'New', who: ['SM', 'S. Menon'], reason: 'Recurs nightly at 3 sites, no match in reference library', siteIds: ['upperbhavani', 'avalanche', 'bangitappal'] },
    { id: 'U-12', kind: 'cluster', group: 'Leiothrichidae sp.', novelty: .79, heard: 37, sites: 2, fit: .74, status: 'Under review', who: ['RI', 'R. Iyer'], reason: 'Dawn only; +1.8 kHz vs M. cachinnans, stable across 9 days', siteIds: ['avalanche', 'mukurthi'] },
    { id: 'OBS-1218-0302', kind: 'obs', group: 'Nilgiri tahr — range', novelty: .66, heard: 1, sites: 1, fit: .38, status: 'New', who: ['AK', 'A. Kurian'], reason: 'Image at Doddabetta 2,637 m, 4.2 km outside 2025 range', siteIds: ['doddabetta'] },
    { id: 'U-15', kind: 'cluster', group: 'Rhacophoridae ?', novelty: .61, heard: 19, sites: 1, fit: .69, status: 'Under review', who: ['SM', 'S. Menon'], reason: 'Only after rain >12 mm; single stream at Bangitappal', siteIds: ['bangitappal'] },
    { id: 'OBS-1219-0391', kind: 'obs', group: 'Anthus sp. — conflict', novelty: .42, heard: 3, sites: 1, fit: .77, status: 'New', who: ['RI', 'R. Iyer'], reason: 'Audio and image disagree: A. nilghiriensis vs A. rufulus', siteIds: ['mukurthi'] },
    { id: 'U-03', kind: 'cluster', group: 'Gryllidae ?', novelty: .47, heard: 506, sites: 4, fit: .55, status: 'Under review', who: null, reason: 'Broadband trill, likely insect; 61% overlap with chorus band', siteIds: ['upperbhavani', 'avalanche', 'mukurthi', 'bangitappal'] },
    { id: 'U-09', kind: 'cluster', group: 'Ficedula nigrorufa', novelty: .21, heard: 44, sites: 2, fit: .9, status: 'Confirmed', who: ['SM', 'S. Menon'], reason: 'Juvenile call of black-and-orange flycatcher; added to library 12 Dec', siteIds: ['avalanche', 'mukurthi'] },
    { id: 'U-18', kind: 'cluster', group: 'Unresolved', novelty: .39, heard: 12, sites: 2, fit: .12, status: 'Dismissed', who: ['AK', 'A. Kurian'], reason: 'Matches recorder AV-03 power-supply hum, 50 Hz harmonics', siteIds: ['avalanche', 'upperbhavani'] },
  ];

  /* ---------- trends ---------- */
  const WEEKS = ['W40', 'W41', 'W42', 'W43', 'W44', 'W45', 'W46', 'W47', 'W48', 'W49', 'W50', 'W51'];
  const WEEK_START = ['29 Sep', '6 Oct', '13 Oct', '20 Oct', '27 Oct', '3 Nov', '10 Nov', '17 Nov', '24 Nov', '1 Dec', '8 Dec', '15 Dec'];
  const RICHNESS = [41, 44, 46, 45, 49, 52, 51, 55, 58, 57, 61, 63];
  const UNKNOWNS = [1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 5];
  const ACTIVITY = {
    nlt: [0, 0, 0, 0, 0, 2, 14, 22, 17, 9, 6, 4, 3, 3, 4, 6, 10, 15, 8, 1, 0, 0, 0, 0],
    mwt: [0, 0, 0, 0, 1, 9, 20, 13, 6, 3, 2, 1, 1, 1, 2, 4, 9, 14, 6, 0, 0, 0, 0, 0],
    u07: [9, 6, 3, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 11, 18, 21, 17, 13],
    tahr: [0, 0, 0, 0, 0, 1, 5, 9, 8, 6, 4, 3, 2, 2, 3, 5, 8, 7, 2, 0, 0, 0, 0, 0],
    gaur: [4, 5, 6, 5, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 4, 6, 7, 6, 5, 4],
  };
  const CORR = [
    { k: 'Temperature', r: .42, unit: '°C' },
    { k: 'Rainfall', r: -.31, unit: 'mm' },
    { k: 'Elevation', r: .58, unit: 'm' },
  ];
  const FLAGS = [
    { obs: 'OBS-1218-0302', sp: 'tahr', where: 'Doddabetta · 2,637 m', why: '4.2 km NE of nearest 2025 record; no grassland corridor mapped', lean: 'error', p: [.46, .54] },
    { obs: 'OBS-1219-0377', sp: 'u07', where: 'Upper Bhavani · 2,105 m', why: 'Raorchestes not previously logged below 2,150 m in this catchment', lean: 'expansion', p: [.28, .72] },
    { obs: 'OBS-1219-0352', sp: 'sambar', where: 'Doddabetta · 2,637 m', why: 'Highest sambar record this season; +180 m over previous', lean: 'expansion', p: [.2, .8] },
  ];

  return { SITES, SPECIES, REC, FRAMES, OBS, CLUSTERS, KNOWN_CLUSTERS, NOISE_CLOUDS, QUEUE, WEEKS, WEEK_START, RICHNESS, UNKNOWNS, ACTIVITY, CORR, FLAGS };
})();
