// Galaxy catalogue — plain data (see ARCHITECTURE.md "JS catalogs").
// Local Group: positions, distances, M_V and half-light radii after McConnachie (2012, AJ 144, 4) with later
// discoveries (Antlia II, Crater II, And XXXI/XXXII...). Others: NED / Wikipedia infobox values.
// ra/dec: J2000 degrees. distLy: light-years. inclinationDeg: 0 = face-on, 90 = edge-on.
// positionAngleDeg: PA of the major axis, east of north. absMag: absolute visual/blue magnitude (approx.).

const LY_PER_KPC = 3261.56;

function fmtLy(ly) {
  if (ly >= 1e9) return `${(ly / 1e9).toFixed(2)} billion ly`;
  if (ly >= 1e6) return `${(ly / 1e6).toFixed(ly >= 1e8 ? 0 : ly >= 1e7 ? 1 : 2)} million ly`;
  return `${Math.round(ly).toLocaleString('en-US')} ly`;
}

const DEFAULT_COLOR = {
  spiral: '#d4dcff', barred: '#dcdcf4', lenticular: '#ffe8c8', elliptical: '#ffdcb0', irregular: '#c4d4ff', dwarf_sph: '#ffe6c8',
};

function gal(o) {
  const facts = [['Type', o.morph], ['Distance', fmtLy(o.distLy)], ['Diameter', `≈${fmtLy(o.diameterLy)}`]];
  if (o.absMag != null) facts.push(['Absolute magnitude', o.absMag.toFixed(1)]);
  if (o.group) facts.push(['Group', o.group]);
  if (o.extra) facts.push(...o.extra);
  const { extra, ...rest } = o;
  return {
    altNames: [], satelliteOf: null, color: DEFAULT_COLOR[o.model] || '#ffffff',
    ...rest, facts: facts.slice(0, 8),
  };
}

/** Local Group dwarf: distance in kpc, half-light radius in pc (diameter ≈ 4 r_h). */
function dw(slug, name, ra, dec, dKpc, absMag, rhPc, satelliteOf, model, morph, description, wiki, o = {}) {
  return gal({
    id: `gal/${slug}`, name, ra, dec, distLy: Math.round(dKpc * LY_PER_KPC), morph, model,
    diameterLy: Math.round(rhPc * 4 * 3.26156 / 10) * 10, inclinationDeg: o.inclinationDeg ?? 50, positionAngleDeg: o.positionAngleDeg ?? 0,
    absMag, group: 'Local Group', satelliteOf, description, wiki, ...o,
  });
}

const MW = 'gal/milky-way', M31 = 'gal/m31', M33 = 'gal/m33';

export const GALAXIES = [
  // ═════════════════════════ Local Group — majors ═════════════════════════
  gal({
    id: 'gal/milky-way', name: 'Milky Way', altNames: ['The Galaxy', 'Via Lactea'], isMilkyWay: true,
    ra: 266.41683, dec: -29.00781, distLy: 26670, morph: 'SBbc (barred spiral)', model: 'barred',
    diameterLy: 87400, inclinationDeg: 90, positionAngleDeg: 0, absMag: -20.9, group: 'Local Group', arms: 4, color: '#fff0d8',
    description: 'Our home galaxy is a barred spiral of 100–400 billion stars, its luminous disk some 87,000 light-years across wrapped in a vast dark-matter halo. The Sun orbits 26,670 light-years from the central black hole Sagittarius A*, completing a circuit every 230 million years.',
    wiki: 'Milky Way',
    extra: [['Stars', '100–400 billion'], ['Mass', '≈1.5 × 10¹² M☉ (incl. dark matter)'], ['Sun\'s orbital period', '≈230 million years']],
  }),
  gal({
    id: M31, name: 'Andromeda Galaxy', altNames: ['M31', 'NGC 224', 'Andromeda'],
    ra: 10.68471, dec: 41.26906, distLy: 2.54e6, morph: 'SA(s)b', model: 'spiral',
    diameterLy: 152000, inclinationDeg: 77, positionAngleDeg: 38, absMag: -21.5, group: 'Local Group', arms: 2, color: '#ffe8cc',
    description: 'The nearest large galaxy and the most distant object easily visible to the naked eye, Andromeda holds about a trillion stars and is the dominant member of the Local Group. It is approaching the Milky Way at 110 km/s; the two will merge in about 4–5 billion years.',
    wiki: 'Andromeda Galaxy',
    extra: [['Stars', '≈1 trillion'], ['Approach speed', '≈110 km/s'], ['Apparent magnitude', '3.4']],
  }),
  gal({
    id: M33, name: 'Triangulum Galaxy', altNames: ['M33', 'NGC 598', 'Triangulum'],
    ra: 23.46204, dec: 30.66017, distLy: 2.73e6, morph: 'SA(s)cd', model: 'spiral',
    diameterLy: 61100, inclinationDeg: 54, positionAngleDeg: 23, absMag: -18.8, group: 'Local Group', satelliteOf: M31, arms: 2, color: '#d0dcff',
    description: 'The third-largest Local Group galaxy is a loose, flocculent spiral rich in star formation, home to the giant H II region NGC 604. Under very dark skies it is among the most distant objects visible without a telescope.',
    wiki: 'Triangulum Galaxy',
    extra: [['Stars', '≈40 billion'], ['Notable', 'NGC 604 star-forming region']],
  }),
  gal({
    id: 'gal/lmc', name: 'Large Magellanic Cloud', altNames: ['LMC'],
    ra: 80.89417, dec: -69.75611, distLy: 163000, morph: 'SB(s)m (Magellanic spiral)', model: 'irregular',
    diameterLy: 32200, inclinationDeg: 35, positionAngleDeg: 170, absMag: -18.1, group: 'Local Group', satelliteOf: MW, color: '#d4dcff',
    description: 'The Milky Way\'s largest satellite is a gas-rich barred dwarf galaxy blazing with star formation, home of the Tarantula Nebula and of Supernova 1987A. Its off-centre bar and single spiral arm are the scars of tidal encounters with the SMC and the Milky Way.',
    wiki: 'Large Magellanic Cloud',
    extra: [['Stars', '≈30 billion'], ['Notable', 'Tarantula Nebula, SN 1987A']],
  }),
  gal({
    id: 'gal/smc', name: 'Small Magellanic Cloud', altNames: ['SMC', 'NGC 292'],
    ra: 13.18667, dec: -72.82861, distLy: 200000, morph: 'SB(s)m pec', model: 'irregular',
    diameterLy: 18900, inclinationDeg: 60, positionAngleDeg: 45, absMag: -16.8, group: 'Local Group', satelliteOf: MW, color: '#ccd8ff',
    description: 'A dwarf irregular galaxy torn and stretched by the LMC, the SMC is linked to its larger companion by the Magellanic Bridge of gas and young stars. Its Cepheid variables let Henrietta Leavitt discover the period–luminosity law that first measured cosmic distances.',
    wiki: 'Small Magellanic Cloud',
    extra: [['Stars', '≈3 billion'], ['Notable', 'NGC 346, 47 Tucanae in foreground']],
  }),

  // ═════════════════════════ Milky Way satellites ═════════════════════════
  dw('sagittarius-dsph', 'Sagittarius Dwarf Spheroidal', 283.83125, -30.54528, 26, -13.5, 2587, MW, 'dwarf_sph', 'dSph/E7',
    'A satellite being shredded by the Milky Way, its stars now wrap the Galaxy in long tidal streams. Its passages through the disk may have triggered bursts of star formation — perhaps even the one that formed the Sun.',
    'Sagittarius Dwarf Spheroidal Galaxy', { inclinationDeg: 75, positionAngleDeg: 104, altNames: ['Sgr dSph', 'SagDEG'], extra: [['Globular clusters', 'M54 at its core']] }),
  dw('canis-major-dwarf', 'Canis Major Overdensity', 108.14583, -27.66667, 7.2, -14.4, 1500, MW, 'irregular', 'Irr (disputed)',
    'An elongated stellar overdensity just 25,000 light-years away, proposed in 2003 as the nearest galaxy to the Sun. Many astronomers now think it is instead a warp or flare of the Milky Way\'s outer disk.',
    'Canis Major Overdensity', { altNames: ['Canis Major Dwarf Galaxy', 'CMa'] }),
  dw('ursa-minor-dwarf', 'Ursa Minor Dwarf', 227.28542, 67.22250, 76, -8.8, 181, MW, 'dwarf_sph', 'dSph (E4)',
    'One of the faintest classical satellites, composed almost entirely of ancient stars more than 10 billion years old. Its stars move so fast that it must be overwhelmingly dominated by dark matter.',
    'Ursa Minor Dwarf', { positionAngleDeg: 50, altNames: ['UMi dSph'] }),
  dw('draco-dwarf', 'Draco Dwarf', 260.05167, 57.91528, 76, -8.8, 221, MW, 'dwarf_sph', 'dSph (E0 pec)',
    'Discovered in 1954 by Albert Wilson, Draco is one of the most dark-matter-dominated objects known, with a mass-to-light ratio in the hundreds. It contains only old, metal-poor stars.',
    'Draco Dwarf', { positionAngleDeg: 89, altNames: ['Draco dSph', 'DDO 208'] }),
  dw('sculptor-dwarf', 'Sculptor Dwarf', 15.03917, -33.70917, 86, -11.1, 283, MW, 'dwarf_sph', 'dE3',
    'The first dwarf spheroidal galaxy ever found (Shapley, 1937), Sculptor is a faint swarm of old stars orbiting 290,000 light-years away.',
    'Sculptor Dwarf Galaxy', { positionAngleDeg: 99 }),
  dw('sextans-dwarf', 'Sextans Dwarf', 153.26250, -1.61472, 86, -9.3, 695, MW, 'dwarf_sph', 'dE3',
    'A very diffuse, extended satellite discovered only in 1990 against the glare of foreground Milky Way stars; its surface brightness is extremely low.',
    'Sextans Dwarf Spheroidal', { positionAngleDeg: 56 }),
  dw('carina-dwarf', 'Carina Dwarf', 100.40292, -50.96611, 105, -9.1, 250, MW, 'dwarf_sph', 'dE3',
    'Unusually for a dwarf spheroidal, Carina formed its stars in distinct bursts separated by billions of years of quiet.',
    'Carina Dwarf Spheroidal Galaxy', { positionAngleDeg: 65 }),
  dw('fornax-dwarf', 'Fornax Dwarf', 39.99708, -34.44917, 147, -13.4, 710, MW, 'dwarf_sph', 'dE2',
    'The most luminous of the Milky Way\'s dwarf spheroidals hosts six globular clusters — puzzling, since dynamical friction should have dragged them into its centre long ago.',
    'Fornax Dwarf', { positionAngleDeg: 41 }),
  dw('leo-i-dwarf', 'Leo I', 152.11708, 12.30639, 254, -12.0, 251, MW, 'dwarf_sph', 'dE3',
    'Lying just 12 arcminutes from brilliant Regulus, Leo I is one of the most distant Milky Way satellites and may be on its first infall into the Galaxy.',
    'Leo I (dwarf galaxy)', { positionAngleDeg: 79 }),
  dw('leo-ii-dwarf', 'Leo II', 168.37000, 22.15167, 233, -9.8, 176, MW, 'dwarf_sph', 'dE0 pec',
    'A small, round dwarf spheroidal of mostly intermediate-age stars, discovered on Palomar sky survey plates in 1950.',
    'Leo II (dwarf galaxy)', { positionAngleDeg: 12 }),
  dw('bootes-i', 'Boötes I', 210.02500, 14.50000, 66, -6.3, 242, MW, 'dwarf_sph', 'dSph',
    'An ultra-faint dwarf found in Sloan Digital Sky Survey data in 2006, made of some of the most chemically primitive stars in the Universe.',
    'Boötes Dwarf Galaxy'),
  dw('bootes-ii', 'Boötes II', 209.50000, 12.85000, 42, -2.7, 51, MW, 'dwarf_sph', 'dSph',
    'One of the faintest galaxies known, Boötes II shines with the light of only about a thousand Suns.',
    'Bootes II (dwarf galaxy)'),
  dw('ursa-major-i', 'Ursa Major I', 158.72000, 51.92000, 97, -5.5, 319, MW, 'dwarf_sph', 'dSph',
    'An ultra-faint, dark-matter-dominated dwarf spheroidal discovered in 2005 through star counts in SDSS images.',
    'Ursa Major I Dwarf'),
  dw('ursa-major-ii', 'Ursa Major II', 132.87500, 63.13000, 32, -4.2, 149, MW, 'dwarf_sph', 'dSph',
    'A distorted, tidally disturbed ultra-faint galaxy only 100,000 light-years away.',
    'Ursa Major II Dwarf'),
  dw('segue-1', 'Segue 1', 151.76667, 16.08194, 23, -1.5, 29, MW, 'dwarf_sph', 'dSph',
    'With only about a thousand stars but a mass some 3,400 times its luminosity, Segue 1 is among the most dark-matter-dominated galaxies known.',
    'Segue 1'),
  dw('willman-1', 'Willman 1', 162.33750, 51.05000, 38, -2.7, 25, MW, 'dwarf_sph', 'dSph / star cluster',
    'A tiny, faint object straddling the boundary between a dwarf galaxy and a star cluster.',
    'Willman 1'),
  dw('coma-berenices-dwarf', 'Coma Berenices (dwarf galaxy)', 186.74583, 23.90417, 44, -4.1, 77, MW, 'dwarf_sph', 'dSph',
    'An ultra-faint dwarf discovered in 2006, superimposed on the sky near the Coma galaxy cluster but vastly closer.',
    'Coma Berenices (dwarf galaxy)'),
  dw('canes-venatici-i', 'Canes Venatici I', 202.01458, 33.55583, 218, -8.6, 564, MW, 'dwarf_sph', 'dSph',
    'A relatively large but very faint dwarf spheroidal, one of the most distant Milky Way satellites found by SDSS.',
    'Canes Venatici I Dwarf'),
  dw('canes-venatici-ii', 'Canes Venatici II', 194.29167, 34.32083, 160, -4.9, 74, MW, 'dwarf_sph', 'dSph',
    'A compact ultra-faint dwarf containing only ancient, metal-poor stars.',
    'Canes Venatici II Dwarf'),
  dw('hercules-dwarf', 'Hercules (dwarf galaxy)', 247.75833, 12.79167, 132, -6.6, 330, MW, 'dwarf_sph', 'dSph',
    'An unusually elongated ultra-faint dwarf, likely being stretched by the Milky Way\'s tides.',
    'Hercules (dwarf galaxy)'),
  dw('leo-iv', 'Leo IV', 173.23750, -0.53333, 154, -5.8, 206, MW, 'dwarf_sph', 'dSph',
    'A faint satellite whose star formation was shut off early, probably when cosmic reionisation heated its gas.',
    'Leo IV (dwarf galaxy)'),
  dw('leo-v', 'Leo V', 172.79000, 2.22000, 178, -5.2, 135, MW, 'dwarf_sph', 'dSph',
    'A distant ultra-faint dwarf lying close on the sky to Leo IV, possibly a physical pair.',
    'Leo V (dwarf galaxy)'),
  dw('reticulum-ii', 'Reticulum II', 53.92500, -54.04917, 30, -2.7, 32, MW, 'dwarf_sph', 'dSph',
    'Its stars are strongly enriched in heavy r-process elements such as europium — evidence that a single neutron-star merger polluted this tiny galaxy.',
    'Reticulum II'),
  dw('tucana-ii', 'Tucana II', 343.06000, -58.57000, 57, -3.8, 165, MW, 'dwarf_sph', 'dSph',
    'An ultra-faint dwarf found by the Dark Energy Survey with an unexpectedly extended dark-matter halo.',
    'Satellite galaxies of the Milky Way'),
  dw('triangulum-ii', 'Triangulum II', 33.32250, 36.17833, 30, -1.8, 34, MW, 'dwarf_sph', 'dSph',
    'One of the least luminous galaxies known, holding only a few hundred stars.',
    'Triangulum II'),
  dw('pisces-ii', 'Pisces II', 344.62917, 5.95250, 182, -5.0, 60, MW, 'dwarf_sph', 'dSph',
    'A remote ultra-faint dwarf discovered in 2010, more than half a million light-years away.',
    'Pisces II (dwarf galaxy)'),
  dw('antlia-ii', 'Antlia II', 143.88667, -36.76722, 132, -9.0, 2900, MW, 'dwarf_sph', 'dSph',
    'Revealed by Gaia in 2018, Antlia II is as wide as the Large Magellanic Cloud yet 4,000 times fainter — a ghostly "feeble giant" hidden behind the Milky Way disk.',
    'Antlia 2'),
  dw('crater-ii', 'Crater II', 177.31000, -18.41306, 117.5, -8.2, 1066, MW, 'dwarf_sph', 'dSph',
    'The fourth-largest Milky Way satellite by extent, yet one of the lowest surface-brightness galaxies ever detected.',
    'Crater 2 dwarf'),

  // ═════════════════════════ Andromeda subgroup ═════════════════════════
  gal({
    id: 'gal/m32', name: 'M32', altNames: ['NGC 221', 'Le Gentil'], ra: 10.67430, dec: 40.86517, distLy: 2.49e6,
    morph: 'cE2', model: 'elliptical', diameterLy: 6500, inclinationDeg: 40, positionAngleDeg: 170, absMag: -16.4, group: 'Local Group', satelliteOf: M31,
    description: 'A compact elliptical satellite of Andromeda, M32 is probably the stripped core of a once-larger galaxy whose outer stars were torn away by M31. It harbours a central black hole of about 2.5 million solar masses.',
    wiki: 'Messier 32',
  }),
  gal({
    id: 'gal/m110', name: 'M110', altNames: ['NGC 205'], ra: 10.09208, dec: 41.68528, distLy: 2.69e6,
    morph: 'dE5 pec', model: 'elliptical', diameterLy: 17000, inclinationDeg: 60, positionAngleDeg: 170, absMag: -16.5, group: 'Local Group', satelliteOf: M31,
    description: 'A dwarf elliptical companion of Andromeda with dust patches and young blue stars at its core — unusual for its class. It was the last object added to Messier\'s catalogue, in 1966.',
    wiki: 'Messier 110',
  }),
  dw('ngc-185', 'NGC 185', 9.74167, 48.33750, 617, -14.8, 450, M31, 'elliptical', 'dE3 pec / dSph',
    'A dwarf spheroidal satellite of Andromeda with a weak Seyfert-like nucleus and pockets of recent star formation.',
    'NGC 185', { positionAngleDeg: 35, altNames: ['Caldwell 18'] }),
  dw('ngc-147', 'NGC 147', 8.30042, 48.50889, 676, -14.6, 623, M31, 'elliptical', 'dE5 pec',
    'A dwarf spheroidal satellite of Andromeda, tidally stretched into long stellar streams.',
    'NGC 147', { positionAngleDeg: 25, altNames: ['Caldwell 17'] }),
  dw('ic-10', 'IC 10', 5.07208, 59.30389, 794, -15.0, 612, M31, 'irregular', 'dIrr IV/BCD',
    'The nearest starburst galaxy, IC 10 is forming stars furiously and hosts an exceptionally high density of Wolf–Rayet stars. It lies behind the Milky Way plane, heavily reddened by dust.',
    'IC 10', { inclinationDeg: 40, positionAngleDeg: 130 }),
  dw('and-i', 'Andromeda I', 11.41583, 38.04111, 727, -11.7, 672, M31, 'dwarf_sph', 'dSph',
    'A dwarf spheroidal satellite of M31, found by Sidney van den Bergh in 1970 on Palomar plates.', 'Andromeda I'),
  dw('and-ii', 'Andromeda II', 19.12417, 33.41917, 630, -12.4, 1176, M31, 'dwarf_sph', 'dSph',
    'A dwarf spheroidal whose stars rotate around an axis perpendicular to its long one — a "prolate" spin likely from a past merger.', 'Andromeda II'),
  dw('and-iii', 'Andromeda III', 8.89083, 36.49778, 748, -10.0, 479, M31, 'dwarf_sph', 'dSph',
    'A small dwarf spheroidal of Andromeda made almost entirely of ancient stars.', 'Andromeda III'),
  dw('and-v', 'Andromeda V', 17.57125, 47.62806, 742, -9.1, 315, M31, 'dwarf_sph', 'dSph',
    'A faint satellite of M31 discovered in 1998 by Armandroff and colleagues.', 'Andromeda V'),
  dw('and-vi', 'Andromeda VI', 357.94292, 24.58250, 783, -11.3, 524, M31, 'dwarf_sph', 'dSph',
    'Also called the Pegasus Dwarf Spheroidal, a satellite of Andromeda far out in its halo.', 'Andromeda VI', { altNames: ['Pegasus dSph'] }),
  dw('and-vii', 'Andromeda VII', 351.63208, 50.67583, 762, -12.6, 776, M31, 'dwarf_sph', 'dSph',
    'The brightest of Andromeda\'s dwarf spheroidals, also known as the Cassiopeia Dwarf.', 'Andromeda VII', { altNames: ['Cassiopeia Dwarf'] }),
  dw('and-ix', 'Andromeda IX', 13.22083, 43.19583, 600, -8.1, 557, M31, 'dwarf_sph', 'dSph', 'An extremely faint, extended M31 satellite discovered in SDSS data in 2004.', 'Andromeda IX'),
  dw('and-x', 'Andromeda X', 16.64042, 44.80444, 670, -7.6, 253, M31, 'dwarf_sph', 'dSph', 'A faint dwarf spheroidal satellite of Andromeda found in 2005.', 'Andromeda X'),
  dw('and-xi', 'Andromeda XI', 11.58333, 33.80139, 763, -6.9, 157, M31, 'dwarf_sph', 'dSph', 'One of a trio of faint satellites revealed by the Andromeda halo survey of 2006.', 'Andromeda XI'),
  dw('and-xii', 'Andromeda XII', 11.86250, 34.37472, 928, -6.4, 304, M31, 'dwarf_sph', 'dSph', 'A faint dwarf that appears to be falling into the Andromeda system for the first time.', 'Andromeda XII'),
  dw('and-xiii', 'Andromeda XIII', 12.96250, 33.00444, 760, -6.7, 207, M31, 'dwarf_sph', 'dSph', 'A faint dwarf spheroidal in the outer halo of M31.', 'Andromeda XIII'),
  dw('and-xiv', 'Andromeda XIV', 12.89583, 29.69694, 793, -8.4, 413, M31, 'dwarf_sph', 'dSph', 'A dwarf spheroidal moving unusually fast relative to Andromeda, near escape speed.', 'Andromeda XIV'),
  dw('and-xv', 'Andromeda XV', 18.57792, 38.11750, 630, -9.4, 270, M31, 'dwarf_sph', 'dSph', 'A dwarf spheroidal found by the Pan-Andromeda Archaeological Survey.', 'Andromeda XV'),
  dw('and-xvi', 'Andromeda XVI', 14.87417, 32.37667, 525, -9.2, 136, M31, 'dwarf_sph', 'dSph', 'A compact M31 dwarf whose stars formed relatively late.', 'Andromeda XVI'),
  dw('and-xvii', 'Andromeda XVII', 9.27917, 44.32222, 727, -8.7, 339, M31, 'dwarf_sph', 'dSph', 'A faint satellite projected close to Andromeda\'s disk.', 'Andromeda XVII'),
  dw('and-xviii', 'Andromeda XVIII', 0.56042, 45.08889, 1355, -9.7, 325, M31, 'dwarf_sph', 'dSph', 'A dwarf spheroidal lying well behind Andromeda, possibly an isolated Local Group member.', 'Andromeda XVIII'),
  dw('and-xix', 'Andromeda XIX', 4.88375, 35.04361, 821, -9.2, 1683, M31, 'dwarf_sph', 'dSph', 'One of the most diffuse galaxies known, its stars spread across more than 20,000 light-years.', 'Andromeda XIX'),
  dw('and-xx', 'Andromeda XX', 1.87792, 35.13222, 741, -6.3, 124, M31, 'dwarf_sph', 'dSph', 'A tiny, faint dwarf spheroidal of the Andromeda system.', "List of Andromeda's satellite galaxies"),
  dw('and-xxi', 'Andromeda XXI', 358.69875, 42.47083, 827, -9.9, 875, M31, 'dwarf_sph', 'dSph', 'A large, low-density satellite whose stars barely move — implying an oddly small dark-matter halo.', 'Andromeda XXI'),
  dw('and-xxii', 'Andromeda XXII', 21.91667, 28.09028, 920, -6.5, 217, M33, 'dwarf_sph', 'dSph', 'Possibly the first known satellite of the Triangulum Galaxy rather than of Andromeda.', 'Andromeda XXII'),
  dw('and-xxiii', 'Andromeda XXIII', 22.34083, 38.71889, 748, -10.2, 1029, M31, 'dwarf_sph', 'dSph', 'An extended dwarf spheroidal found by PAndAS in 2011.', "List of Andromeda's satellite galaxies"),
  dw('and-xxiv', 'Andromeda XXIV', 19.62500, 46.36611, 898, -7.6, 367, M31, 'dwarf_sph', 'dSph', 'A faint dwarf spheroidal in Andromeda\'s outer halo.', "List of Andromeda's satellite galaxies"),
  dw('and-xxv', 'Andromeda XXV', 7.53708, 46.85194, 736, -9.7, 642, M31, 'dwarf_sph', 'dSph', 'A dwarf spheroidal lying in the thin plane of satellites that orbits M31.', "List of Andromeda's satellite galaxies"),
  dw('and-xxvi', 'Andromeda XXVI', 5.94000, 47.91611, 754, -7.1, 219, M31, 'dwarf_sph', 'dSph', 'A small, faint M31 satellite discovered in 2011.', "List of Andromeda's satellite galaxies"),
  dw('and-xxvii', 'Andromeda XXVII', 9.36292, 45.38694, 1255, -7.9, 434, M31, 'dwarf_sph', 'dSph', 'A disrupted dwarf being torn into a stream by Andromeda\'s tides.', "List of Andromeda's satellite galaxies"),
  dw('and-xxviii', 'Andromeda XXVIII', 338.17167, 31.21611, 650, -8.5, 213, M31, 'dwarf_sph', 'dSph', 'One of the most distant known satellites from M31, over a million light-years from it on the sky.', "List of Andromeda's satellite galaxies"),
  dw('and-xxix', 'Andromeda XXIX', 359.73167, 30.75583, 730, -8.3, 362, M31, 'dwarf_sph', 'dSph', 'A faint dwarf found in SDSS data in 2011.', "List of Andromeda's satellite galaxies"),
  dw('and-xxx', 'Andromeda XXX', 9.14542, 49.64667, 681, -8.0, 267, M31, 'dwarf_sph', 'dSph', 'Also known as Cassiopeia II, a dwarf satellite near NGC 185 and NGC 147.', "List of Andromeda's satellite galaxies", { altNames: ['Cassiopeia II'] }),
  dw('and-xxxi', 'Andromeda XXXI', 344.56792, 41.29111, 756, -11.7, 912, M31, 'dwarf_sph', 'dSph', 'Also called Lacerta I, a relatively bright satellite found by Pan-STARRS in 2013.', "List of Andromeda's satellite galaxies", { altNames: ['Lacerta I'] }),
  dw('and-xxxii', 'Andromeda XXXII', 8.99750, 51.55972, 772, -12.3, 1400, M31, 'dwarf_sph', 'dSph', 'Also called Cassiopeia III, one of the largest and brightest dwarf satellites of Andromeda.', "List of Andromeda's satellite galaxies", { altNames: ['Cassiopeia III'] }),
  dw('lgs-3', 'Pisces Dwarf', 15.97917, 21.88500, 769, -10.1, 470, M33, 'irregular', 'dIrr/dSph',
    'Also known as LGS 3, a transition-type dwarf with a little neutral gas, possibly a satellite of the Triangulum Galaxy.', 'Pisces Dwarf', { altNames: ['LGS 3'] }),

  // ═════════════════════════ Local Group — field dwarfs ═════════════════════════
  dw('ngc-6822', "Barnard's Galaxy", 296.23583, -14.78917, 459, -15.2, 354, null, 'irregular', 'IB(s)m',
    'Discovered by E. E. Barnard in 1884, this barred irregular galaxy glows with pink star-forming regions like the Bubble and Ring nebulae. Hubble used its Cepheids in 1925 to prove it lies far outside the Milky Way.',
    'Barnard\'s Galaxy', { altNames: ['NGC 6822'], inclinationDeg: 50, positionAngleDeg: 10 }),
  dw('ic-1613', 'IC 1613', 16.19917, 2.11778, 755, -15.2, 1496, null, 'irregular', 'IB(s)m',
    'A faint, isolated dwarf irregular with exceptionally little dust, making it a pristine laboratory for measuring the distances of variable stars.',
    'IC 1613', { inclinationDeg: 40, positionAngleDeg: 50 }),
  dw('wlm', 'Wolf–Lundmark–Melotte', 0.49250, -15.46083, 933, -14.2, 2111, null, 'irregular', 'IB(s)m',
    'WLM is an isolated dwarf galaxy at the outer edge of the Local Group that has probably never interacted with another galaxy — a near-pristine relic of the early Universe.',
    'Wolf–Lundmark–Melotte', { altNames: ['WLM', 'DDO 221'], inclinationDeg: 74, positionAngleDeg: 181 }),
  dw('leo-a', 'Leo A', 149.86000, 30.74639, 798, -12.1, 499, null, 'irregular', 'IBm',
    'A gas-rich dwarf irregular whose stars are mostly younger than 8 billion years — a galaxy that got a late start.',
    'Leo A', { inclinationDeg: 60, positionAngleDeg: 114 }),
  dw('pegasus-dirr', 'Pegasus Dwarf Irregular', 352.15125, 14.74306, 920, -12.2, 562, M31, 'irregular', 'dIrr/dSph',
    'Also known as DDO 216, a transition-type dwarf on the outskirts of the Andromeda subgroup.',
    'Pegasus Dwarf Irregular Galaxy', { altNames: ['DDO 216', 'Peg DIG'] }),
  dw('phoenix-dwarf', 'Phoenix Dwarf', 27.77625, -44.44472, 415, -9.9, 454, null, 'irregular', 'dIrr/dSph',
    'A transition-type dwarf that has recently expelled its gas, which now drifts nearby in a cloud of neutral hydrogen.',
    'Phoenix Dwarf'),
  dw('tucana-dwarf', 'Tucana Dwarf', 340.45667, -64.41944, 887, -9.5, 284, null, 'dwarf_sph', 'dE5',
    'An isolated dwarf spheroidal far from both big spirals, raising questions about how it lost its gas.',
    'Tucana Dwarf'),
  dw('cetus-dwarf', 'Cetus Dwarf', 6.54583, -11.04444, 755, -11.2, 703, null, 'dwarf_sph', 'dE4',
    'An isolated dwarf spheroidal discovered in 1999, composed of old stars and free of gas.',
    'Cetus Dwarf'),
  dw('aquarius-dwarf', 'Aquarius Dwarf', 311.71583, -12.84806, 1072, -10.6, 458, null, 'irregular', 'dIrr/dSph',
    'Also known as DDO 210, one of the most isolated Local Group members, still forming a few stars from its gas.',
    'Aquarius Dwarf', { altNames: ['DDO 210'] }),
  dw('sagittarius-dirr', 'Sagittarius Dwarf Irregular', 292.49583, -17.68083, 1067, -11.5, 282, null, 'irregular', 'IB(s)m',
    'SagDIG is among the most metal-poor star-forming galaxies known, near the edge of the Local Group.',
    'Sagittarius Dwarf Irregular Galaxy', { altNames: ['SagDIG'] }),
  dw('leo-t', 'Leo T', 143.72250, 17.05139, 417, -8.0, 120, null, 'irregular', 'dIrr/dSph',
    'The faintest galaxy known that still holds gas and forms stars, Leo T straddles the line between ultra-faint dwarfs and dwarf irregulars.',
    'Leo T (dwarf galaxy)'),
  dw('ngc-3109', 'NGC 3109', 150.77875, -26.15972, 1300, -14.9, 1626, null, 'irregular', 'SB(s)m',
    'A small, edge-on Magellanic-type spiral at the Local Group\'s edge, the anchor of a small association with Sextans A, Sextans B and the Antlia Dwarf.',
    'NGC 3109', { inclinationDeg: 75, positionAngleDeg: 93 }),
  dw('sextans-a', 'Sextans A', 152.75333, -4.69278, 1432, -14.3, 1029, null, 'irregular', 'IBm',
    'A squarish dwarf irregular whose square shape comes from bright young stars blazing along its edges.',
    'Sextans A', { altNames: ['DDO 75'] }),
  dw('sextans-b', 'Sextans B', 150.00042, 5.33222, 1426, -14.5, 440, null, 'irregular', 'IB(s)m',
    'A dwarf irregular rich in planetary nebulae and H II regions, near the boundary of the Local Group.',
    'Sextans B', { altNames: ['DDO 70'] }),
  dw('antlia-dwarf', 'Antlia Dwarf', 151.01708, -27.33111, 1349, -10.4, 470, null, 'dwarf_sph', 'dE3/dIrr',
    'A small transition-type dwarf with a trace of recent star formation, probably a satellite of NGC 3109.',
    'Antlia Dwarf'),

  // ═════════════════════════ Nearby groups ═════════════════════════
  gal({
    id: 'gal/m81', name: "Bode's Galaxy", altNames: ['M81', 'NGC 3031'], ra: 148.88821, dec: 69.06529, distLy: 11.8e6,
    morph: 'SA(s)ab', model: 'spiral', diameterLy: 90000, inclinationDeg: 59, positionAngleDeg: 157, absMag: -20.9, group: 'M81 Group', arms: 2, color: '#ffe8d0',
    description: 'A grand-design spiral with sweeping, perfectly formed arms, M81 is the dominant galaxy of the nearby M81 Group. Its gravitational encounter with M82 around 300 million years ago stirred both galaxies, igniting M82\'s starburst.',
    wiki: 'Messier 81', extra: [['Central black hole', '≈70 million M☉']],
  }),
  gal({
    id: 'gal/m82', name: 'Cigar Galaxy', altNames: ['M82', 'NGC 3034'], ra: 148.96846, dec: 69.67970, distLy: 11.4e6,
    morph: 'I0 (starburst)', model: 'irregular', diameterLy: 40800, inclinationDeg: 81, positionAngleDeg: 65, absMag: -19.6, group: 'M81 Group', color: '#ffd8c0',
    description: 'The prototype starburst galaxy forms stars ten times faster than the Milky Way. Supernova-driven superwinds blast red filaments of hydrogen out of its edge-on disk, perpendicular to the plane.',
    wiki: 'Messier 82', extra: [['Star formation rate', '≈10 × Milky Way'], ['Supernova', 'SN 2014J']],
  }),
  gal({
    id: 'gal/ngc-3077', name: 'NGC 3077', ra: 150.82975, dec: 68.73397, distLy: 12.8e6,
    morph: 'I0 pec', model: 'irregular', diameterLy: 17000, inclinationDeg: 40, positionAngleDeg: 45, absMag: -17.6, group: 'M81 Group', satelliteOf: 'gal/m81',
    description: 'A small disrupted galaxy in the M81 Group, wrapped in tidal hydrogen streamers torn off during its encounter with M81.',
    wiki: 'NGC 3077',
  }),
  gal({
    id: 'gal/ngc-2403', name: 'NGC 2403', altNames: ['Caldwell 7'], ra: 114.21417, dec: 65.60250, distLy: 8.0e6,
    morph: 'SAB(s)cd', model: 'spiral', diameterLy: 73000, inclinationDeg: 63, positionAngleDeg: 124, absMag: -19.4, group: 'M81 Group', arms: 2,
    description: 'A flocculent spiral studded with bright pink star-forming regions, very similar in structure to the Triangulum Galaxy. It lies on the outskirts of the M81 Group.',
    wiki: 'NGC 2403',
  }),
  gal({
    id: 'gal/ic-342', name: 'IC 342', altNames: ['Caldwell 5', 'Hidden Galaxy'], ra: 56.70208, dec: 68.09611, distLy: 10.7e6,
    morph: 'SAB(rs)cd', model: 'barred', diameterLy: 75000, inclinationDeg: 31, positionAngleDeg: 37, absMag: -21.0, group: 'Maffei Group', arms: 4,
    description: 'The "Hidden Galaxy" is a large face-on spiral that would be one of the brightest in the sky if it were not veiled by dust in the Milky Way\'s plane. Its nucleus hosts an active starburst.',
    wiki: 'IC 342',
  }),
  gal({
    id: 'gal/maffei-1', name: 'Maffei 1', ra: 39.14750, dec: 59.65472, distLy: 9.7e6,
    morph: 'E3', model: 'elliptical', diameterLy: 75000, inclinationDeg: 50, positionAngleDeg: 83, absMag: -20.8, group: 'Maffei Group', color: '#ffc8a0',
    description: 'The nearest giant elliptical galaxy, Maffei 1 lies in the Zone of Avoidance behind dense Milky Way dust that dims it by about five magnitudes. It was only discovered in 1967 via infrared photography.',
    wiki: 'Maffei 1',
  }),
  gal({
    id: 'gal/maffei-2', name: 'Maffei 2', ra: 40.47958, dec: 59.60417, distLy: 9.8e6,
    morph: 'SAB(rs)bc', model: 'barred', diameterLy: 55000, inclinationDeg: 67, positionAngleDeg: 26, absMag: -20.5, group: 'Maffei Group', arms: 2, color: '#ffb890',
    description: 'A barred spiral hidden behind the Milky Way\'s plane, Maffei 2 was found together with Maffei 1 in infrared images by Paolo Maffei. Its northern arm is distorted, perhaps by a past merger.',
    wiki: 'Maffei 2',
  }),
  gal({
    id: 'gal/dwingeloo-1', name: 'Dwingeloo 1', ra: 44.21625, dec: 58.91167, distLy: 9.6e6,
    morph: 'SB(s)cd', model: 'barred', diameterLy: 35000, inclinationDeg: 50, positionAngleDeg: 112, absMag: -19.0, group: 'Maffei Group', arms: 2,
    description: 'A barred spiral discovered in 1994 by the Dwingeloo Obscured Galaxies Survey through its 21-cm hydrogen emission — it is almost invisible optically behind the Milky Way.',
    wiki: 'Dwingeloo 1',
  }),
  gal({
    id: 'gal/ngc-253', name: 'Sculptor Galaxy', altNames: ['NGC 253', 'Silver Coin', 'Caldwell 65'], ra: 11.88800, dec: -25.28822, distLy: 11.4e6,
    morph: 'SAB(s)c', model: 'barred', diameterLy: 90000, inclinationDeg: 78, positionAngleDeg: 52, absMag: -21.0, group: 'Sculptor Group', arms: 2,
    description: 'The "Silver Coin" is one of the brightest galaxies in the sky and a vigorous starburst, its dusty disk ablaze with new stars fed by gas funnelled in along its bar.',
    wiki: 'Sculptor Galaxy',
  }),
  gal({
    id: 'gal/ngc-300', name: 'NGC 300', altNames: ['Caldwell 70'], ra: 13.72292, dec: -37.68444, distLy: 6.07e6,
    morph: 'SA(s)d', model: 'spiral', diameterLy: 94000, inclinationDeg: 40, positionAngleDeg: 111, absMag: -18.5, group: 'Sculptor Group', arms: 2,
    description: 'A loosely wound, face-on spiral that is a near twin of the Triangulum Galaxy, lying in the direction of the Sculptor Group. Its stellar disk extends faintly to at least 47,000 light-years from the centre.',
    wiki: 'NGC 300',
  }),
  gal({
    id: 'gal/ngc-55', name: 'NGC 55', altNames: ['Caldwell 72', 'String of Pearls'], ra: 3.72333, dec: -39.19667, distLy: 6.5e6,
    morph: 'SB(s)m', model: 'irregular', diameterLy: 70000, inclinationDeg: 80, positionAngleDeg: 108, absMag: -18.4, group: 'Sculptor Group',
    description: 'A Magellanic-type barred spiral seen nearly edge-on, NGC 55 is among the closest galaxies beyond the Local Group and a likely companion of NGC 300.',
    wiki: 'NGC 55',
  }),
  gal({
    id: 'gal/ngc-247', name: 'NGC 247', altNames: ['Caldwell 62', 'Needle\'s Eye'], ra: 11.78563, dec: -20.76039, distLy: 11.1e6,
    morph: 'SAB(s)d', model: 'spiral', diameterLy: 70000, inclinationDeg: 74, positionAngleDeg: 174, absMag: -18.8, group: 'Sculptor Group', arms: 2,
    description: 'A highly inclined spiral with a striking void in its northern disk — the "Needle\'s Eye" — where few stars have formed.',
    wiki: 'NGC 247',
  }),
  gal({
    id: 'gal/ngc-7793', name: 'NGC 7793', ra: 359.45763, dec: -32.59103, distLy: 12.7e6,
    morph: 'SA(s)d', model: 'spiral', diameterLy: 32000, inclinationDeg: 50, positionAngleDeg: 98, absMag: -18.3, group: 'Sculptor Group', arms: 2,
    description: 'A flocculent spiral in the Sculptor Group, home of the powerful microquasar S26 whose jets have blown a 1,000-light-year bubble.',
    wiki: 'NGC 7793',
  }),
  gal({
    id: 'gal/centaurus-a', name: 'Centaurus A', altNames: ['NGC 5128', 'Cen A', 'Caldwell 77'], ra: 201.36506, dec: -43.01911, distLy: 12.0e6,
    morph: 'S0 pec / E (merger)', model: 'lenticular', diameterLy: 97000, inclinationDeg: 72, positionAngleDeg: 35, absMag: -21.0, group: 'Centaurus A/M83 Group', color: '#ffe0b8',
    description: 'The nearest radio galaxy, Centaurus A is a giant elliptical crossed by a spectacular dark dust lane — remnants of a spiral it swallowed. Its 55-million-solar-mass black hole fires relativistic jets that inflate radio lobes a million light-years long.',
    wiki: 'Centaurus A', extra: [['Central black hole', '≈5.5 × 10⁷ M☉'], ['Radio lobes', '≈1 million ly']],
  }),
  gal({
    id: 'gal/m83', name: 'Southern Pinwheel Galaxy', altNames: ['M83', 'NGC 5236'], ra: 204.25383, dec: -29.86542, distLy: 15.2e6,
    morph: 'SAB(s)c', model: 'barred', diameterLy: 55000, inclinationDeg: 24, positionAngleDeg: 45, absMag: -20.5, group: 'Centaurus A/M83 Group', arms: 2,
    description: 'A brilliant face-on barred spiral strewn with pink star-forming regions; M83 has produced six observed supernovae in the past century, among the highest rates of any galaxy.',
    wiki: 'Messier 83', extra: [['Supernovae observed', '6']],
  }),
  gal({
    id: 'gal/ngc-4945', name: 'NGC 4945', ra: 196.36446, dec: -49.46807, distLy: 12.3e6,
    morph: 'SB(s)cd', model: 'barred', diameterLy: 76000, inclinationDeg: 78, positionAngleDeg: 43, absMag: -20.5, group: 'Centaurus A/M83 Group', arms: 2,
    description: 'An edge-on barred spiral hiding a Seyfert 2 nucleus — one of the brightest hard X-ray sources in the sky — behind its dusty disk.',
    wiki: 'NGC 4945',
  }),
  gal({
    id: 'gal/circinus', name: 'Circinus Galaxy', altNames: ['ESO 97-G13'], ra: 213.29146, dec: -65.33922, distLy: 13e6,
    morph: 'SA(s)b', model: 'spiral', diameterLy: 50000, inclinationDeg: 65, positionAngleDeg: 30, absMag: -20.0, arms: 2,
    description: 'The nearest Seyfert 2 galaxy lies just 4° from the Milky Way plane and was only identified in 1977. Gas ejected from its active nucleus forms glowing magenta rings and plumes.',
    wiki: 'Circinus Galaxy',
  }),
  gal({
    id: 'gal/m101', name: 'Pinwheel Galaxy', altNames: ['M101', 'NGC 5457'], ra: 210.80225, dec: 54.34894, distLy: 20.9e6,
    morph: 'SAB(rs)cd', model: 'spiral', diameterLy: 170000, inclinationDeg: 18, positionAngleDeg: 39, absMag: -21.6, group: 'M101 Group', arms: 4,
    description: 'A giant, almost perfectly face-on spiral nearly twice the width of the Milky Way, with lopsided arms pulled by its companions. It hosted the nearby Type Ia supernova SN 2011fe and Type II SN 2023ixf.',
    wiki: 'Pinwheel Galaxy', extra: [['Stars', '≈1 trillion'], ['Supernovae', 'SN 2011fe, SN 2023ixf']],
  }),
  gal({
    id: 'gal/m51', name: 'Whirlpool Galaxy', altNames: ['M51a', 'NGC 5194'], ra: 202.46958, dec: 47.19526, distLy: 31e6,
    morph: 'SA(s)bc pec', model: 'spiral', diameterLy: 76000, inclinationDeg: 22, positionAngleDeg: 163, absMag: -21.0, group: 'M51 Group', arms: 2,
    description: 'The archetypal grand-design spiral: Lord Rosse sketched its whirling arms in 1845, the first galaxy seen to have spiral structure. The gravitational pull of its companion NGC 5195 sharpens those arms into brilliant lanes of young stars and dust.',
    wiki: 'Whirlpool Galaxy',
  }),
  gal({
    id: 'gal/ngc-5195', name: 'NGC 5195', altNames: ['M51b'], ra: 202.49825, dec: 47.26611, distLy: 31e6,
    morph: 'SB0 pec', model: 'lenticular', diameterLy: 43000, inclinationDeg: 40, positionAngleDeg: 79, absMag: -19.5, group: 'M51 Group', satelliteOf: 'gal/m51',
    description: 'The dwarf companion at the tip of the Whirlpool\'s arm, NGC 5195 actually lies slightly behind M51 and has been passing through its disk for hundreds of millions of years.',
    wiki: 'NGC 5195',
  }),
  gal({
    id: 'gal/m63', name: 'Sunflower Galaxy', altNames: ['M63', 'NGC 5055'], ra: 198.95554, dec: 42.02928, distLy: 29.3e6,
    morph: 'SA(rs)bc', model: 'spiral', diameterLy: 98000, inclinationDeg: 56, positionAngleDeg: 105, absMag: -21.0, group: 'M51 Group', arms: 4,
    description: 'A flocculent spiral whose short, patchy arm segments resemble the seeds of a sunflower; faint loops of stars around it are debris from devoured dwarf galaxies.',
    wiki: 'Sunflower Galaxy',
  }),
  gal({
    id: 'gal/m94', name: 'Cat\'s Eye Galaxy', altNames: ['M94', 'NGC 4736', 'Croc\'s Eye Galaxy'], ra: 192.72108, dec: 41.12014, distLy: 16e6,
    morph: '(R)SA(r)ab', model: 'spiral', diameterLy: 50000, inclinationDeg: 33, positionAngleDeg: 105, absMag: -20.5, group: 'Canes Venatici I Group', arms: 2,
    description: 'M94 has a brilliant inner ring of starburst activity surrounded by a faint outer ring, and surprisingly little dark matter for a galaxy of its size.',
    wiki: 'Messier 94',
  }),
  gal({
    id: 'gal/m64', name: 'Black Eye Galaxy', altNames: ['M64', 'NGC 4826', 'Sleeping Beauty Galaxy'], ra: 194.18208, dec: 21.68306, distLy: 17.3e6,
    morph: '(R)SA(rs)ab', model: 'spiral', diameterLy: 54000, inclinationDeg: 59, positionAngleDeg: 115, absMag: -20.6, arms: 2,
    description: 'A spectacular dark band of dust sweeps across M64\'s bright nucleus like a black eye. Remarkably, its outer gas rotates in the opposite direction to the inner disk — the legacy of a swallowed satellite.',
    wiki: 'Black Eye Galaxy',
  }),
  gal({
    id: 'gal/m106', name: 'M106', altNames: ['NGC 4258'], ra: 184.73958, dec: 47.30397, distLy: 23.7e6,
    morph: 'SAB(s)bc', model: 'barred', diameterLy: 135000, inclinationDeg: 72, positionAngleDeg: 150, absMag: -21.0, arms: 2,
    description: 'A Seyfert spiral with two "anomalous arms" of hot gas heated by jets from its 39-million-solar-mass black hole. Water masers orbiting that black hole gave a precise geometric distance that anchors the cosmic distance ladder.',
    wiki: 'Messier 106', extra: [['Central black hole', '3.9 × 10⁷ M☉']],
  }),
  gal({
    id: 'gal/m74', name: 'Phantom Galaxy', altNames: ['M74', 'NGC 628'], ra: 24.17394, dec: 15.78364, distLy: 32e6,
    morph: 'SA(s)c', model: 'spiral', diameterLy: 95000, inclinationDeg: 7, positionAngleDeg: 25, absMag: -20.7, arms: 2,
    description: 'A perfectly face-on grand-design spiral with two elegant arms, M74 is notoriously faint for amateur observers — hence "Phantom". JWST mapped its glowing dust filaments in exquisite detail.',
    wiki: 'Messier 74',
  }),
  gal({
    id: 'gal/m77', name: 'M77', altNames: ['NGC 1068', 'Cetus A', 'Squid Galaxy'], ra: 40.66963, dec: -0.01328, distLy: 47e6,
    morph: '(R)SA(rs)b, Seyfert 2', model: 'barred', diameterLy: 100000, inclinationDeg: 40, positionAngleDeg: 70, absMag: -21.8, arms: 2,
    description: 'One of the first Seyfert galaxies identified and the prototype Seyfert 2, M77 hides its blazing active nucleus behind a dusty torus. IceCube detected high-energy neutrinos streaming from its core in 2022.',
    wiki: 'Messier 77',
  }),
  gal({
    id: 'gal/m104', name: 'Sombrero Galaxy', altNames: ['M104', 'NGC 4594'], ra: 189.99763, dec: -11.62305, distLy: 31.1e6,
    morph: 'SA(s)a', model: 'spiral', diameterLy: 49000, inclinationDeg: 84, positionAngleDeg: 90, absMag: -22.0, arms: 2, color: '#ffeedd',
    description: 'Seen almost edge-on, the Sombrero\'s brilliant bulge and razor-sharp dust lane give it the look of a wide-brimmed hat. Around 2,000 globular clusters swarm about it, and its core holds a black hole of about a billion suns.',
    wiki: 'Sombrero Galaxy', extra: [['Globular clusters', '≈2,000'], ['Central black hole', '≈10⁹ M☉']],
  }),

  // ═════════════════════════ Leo groups ═════════════════════════
  gal({
    id: 'gal/m65', name: 'M65', altNames: ['NGC 3623'], ra: 169.73300, dec: 13.09222, distLy: 35e6,
    morph: 'SAB(rs)a', model: 'spiral', diameterLy: 90000, inclinationDeg: 76, positionAngleDeg: 174, absMag: -20.6, group: 'Leo Triplet', arms: 2,
    description: 'A tilted spiral of mostly old stars in the Leo Triplet, with little remaining star formation.', wiki: 'Messier 65',
  }),
  gal({
    id: 'gal/m66', name: 'M66', altNames: ['NGC 3627'], ra: 170.06250, dec: 12.99150, distLy: 31e6,
    morph: 'SAB(s)b', model: 'barred', diameterLy: 95000, inclinationDeg: 65, positionAngleDeg: 173, absMag: -21.1, group: 'Leo Triplet', arms: 2,
    description: 'The brightest of the Leo Triplet, M66 has distorted, asymmetric arms and a displaced core — scars of its tidal interaction with NGC 3628.', wiki: 'Messier 66',
  }),
  gal({
    id: 'gal/ngc-3628', name: 'Hamburger Galaxy', altNames: ['NGC 3628', 'Sarah\'s Galaxy'], ra: 170.07092, dec: 13.58947, distLy: 35e6,
    morph: 'Sb pec (edge-on)', model: 'spiral', diameterLy: 100000, inclinationDeg: 87, positionAngleDeg: 104, absMag: -20.9, group: 'Leo Triplet', arms: 2,
    description: 'An edge-on spiral bisected by a broad, puffed-up dust lane, trailing a 300,000-light-year tidal tail of stars drawn out by its neighbours.', wiki: 'NGC 3628',
  }),
  gal({
    id: 'gal/m95', name: 'M95', altNames: ['NGC 3351'], ra: 160.99042, dec: 11.70369, distLy: 33e6,
    morph: 'SB(r)b', model: 'barred', diameterLy: 80000, inclinationDeg: 41, positionAngleDeg: 13, absMag: -20.2, group: 'Leo I Group', arms: 2,
    description: 'A barred spiral with a striking circumnuclear ring of star formation about 2,000 light-years across.', wiki: 'Messier 95',
  }),
  gal({
    id: 'gal/m96', name: 'M96', altNames: ['NGC 3368'], ra: 161.69058, dec: 11.81994, distLy: 31e6,
    morph: 'SAB(rs)ab', model: 'barred', diameterLy: 100000, inclinationDeg: 47, positionAngleDeg: 172, absMag: -21.0, group: 'Leo I Group', arms: 2,
    description: 'The brightest member of the Leo I Group, a lopsided spiral with an off-centre core and asymmetric arms.', wiki: 'Messier 96',
  }),
  gal({
    id: 'gal/m105', name: 'M105', altNames: ['NGC 3379'], ra: 161.95667, dec: 12.58164, distLy: 36.6e6,
    morph: 'E1', model: 'elliptical', diameterLy: 55000, inclinationDeg: 30, positionAngleDeg: 70, absMag: -20.4, group: 'Leo I Group',
    description: 'A classic elliptical galaxy so regular it served as a standard for de Vaucouleurs\' surface-brightness law; it sits in the vast intergalactic Leo Ring of hydrogen.', wiki: 'Messier 105',
  }),

  // ═════════════════════════ Virgo Cluster ═════════════════════════
  gal({
    id: 'gal/m87', name: 'M87', altNames: ['Virgo A', 'NGC 4486'], ra: 187.70593, dec: 12.39112, distLy: 53.5e6,
    morph: 'E0–1 pec (cD)', model: 'elliptical', diameterLy: 132000, inclinationDeg: 10, positionAngleDeg: 160, absMag: -22.5, group: 'Virgo Cluster', color: '#ffd8a8',
    description: 'A supergiant elliptical at the heart of the Virgo Cluster with some 12,000 globular clusters. Its 6.5-billion-solar-mass black hole, M87*, became the first ever imaged in 2019 and launches a relativistic jet 5,000 light-years long.',
    wiki: 'Messier 87', extra: [['Central black hole', '6.5 × 10⁹ M☉ (M87*)'], ['Globular clusters', '≈12,000'], ['Jet length', '≈5,000 ly']],
  }),
  gal({
    id: 'gal/m49', name: 'M49', altNames: ['NGC 4472'], ra: 187.44499, dec: 8.00041, distLy: 55.9e6,
    morph: 'E2', model: 'elliptical', diameterLy: 157000, inclinationDeg: 30, positionAngleDeg: 162, absMag: -22.8, group: 'Virgo Cluster',
    description: 'The most luminous galaxy in the Virgo Cluster, M49 anchors its own southern subgroup and holds around 7,000 globular clusters.', wiki: 'Messier 49',
  }),
  gal({
    id: 'gal/m60', name: 'M60', altNames: ['NGC 4649'], ra: 190.91667, dec: 11.55261, distLy: 57e6,
    morph: 'E2', model: 'elliptical', diameterLy: 120000, inclinationDeg: 30, positionAngleDeg: 105, absMag: -22.3, group: 'Virgo Cluster',
    description: 'A giant elliptical with a 4.5-billion-solar-mass black hole, paired on the sky with the spiral NGC 4647.', wiki: 'Messier 60',
  }),
  gal({
    id: 'gal/m84', name: 'M84', altNames: ['NGC 4374'], ra: 186.26559, dec: 12.88698, distLy: 60e6,
    morph: 'E1 / S0', model: 'lenticular', diameterLy: 105000, inclinationDeg: 30, positionAngleDeg: 135, absMag: -22.0, group: 'Virgo Cluster',
    description: 'A lenticular/elliptical in the dense core of Virgo, part of Markarian\'s Chain, with radio jets powered by a 1.5-billion-solar-mass black hole.', wiki: 'Messier 84',
  }),
  gal({
    id: 'gal/m86', name: 'M86', altNames: ['NGC 4406'], ra: 186.54921, dec: 12.94597, distLy: 52e6,
    morph: 'S0/E3', model: 'elliptical', diameterLy: 135000, inclinationDeg: 50, positionAngleDeg: 130, absMag: -22.2, group: 'Virgo Cluster',
    description: 'Racing through the Virgo Cluster at 1,500 km/s, M86 is being stripped of its hot gas into a long X-ray plume; it is one of the few galaxies moving toward us.', wiki: 'Messier 86',
  }),
  gal({
    id: 'gal/m88', name: 'M88', altNames: ['NGC 4501'], ra: 187.99683, dec: 14.42039, distLy: 47e6,
    morph: 'SA(rs)b', model: 'spiral', diameterLy: 130000, inclinationDeg: 64, positionAngleDeg: 140, absMag: -21.5, group: 'Virgo Cluster', arms: 2,
    description: 'One of the most regular multi-armed spirals in Virgo, its gas being swept back by ram pressure as it ploughs through the cluster.', wiki: 'Messier 88',
  }),
  gal({
    id: 'gal/m89', name: 'M89', altNames: ['NGC 4552'], ra: 188.91588, dec: 12.55635, distLy: 50e6,
    morph: 'E0', model: 'elliptical', diameterLy: 70000, inclinationDeg: 5, positionAngleDeg: 0, absMag: -21.0, group: 'Virgo Cluster',
    description: 'An almost perfectly round elliptical wrapped in a faint envelope of shells and plumes from past mergers.', wiki: 'Messier 89',
  }),
  gal({
    id: 'gal/m90', name: 'M90', altNames: ['NGC 4569'], ra: 189.20758, dec: 13.16289, distLy: 58.7e6,
    morph: 'SAB(rs)ab', model: 'spiral', diameterLy: 104000, inclinationDeg: 64, positionAngleDeg: 23, absMag: -21.6, group: 'Virgo Cluster', arms: 2,
    description: 'A spiral stripped of most of its gas by the Virgo Cluster\'s hot medium, leaving smooth, quiescent arms; it is approaching us at 235 km/s.', wiki: 'Messier 90',
  }),
  gal({
    id: 'gal/m91', name: 'M91', altNames: ['NGC 4548'], ra: 188.86018, dec: 14.49633, distLy: 63e6,
    morph: 'SBb(rs)', model: 'barred', diameterLy: 100000, inclinationDeg: 37, positionAngleDeg: 150, absMag: -20.9, group: 'Virgo Cluster', arms: 2,
    description: 'A barred spiral that was for centuries Messier\'s "missing" object due to a recording error, identified only in 1969.', wiki: 'Messier 91',
  }),
  gal({
    id: 'gal/m98', name: 'M98', altNames: ['NGC 4192'], ra: 183.45125, dec: 14.90028, distLy: 44.4e6,
    morph: 'SAB(s)ab', model: 'spiral', diameterLy: 150000, inclinationDeg: 80, positionAngleDeg: 153, absMag: -21.2, group: 'Virgo Cluster', arms: 2,
    description: 'A nearly edge-on spiral in Virgo moving toward the Milky Way at 140 km/s.', wiki: 'Messier 98',
  }),
  gal({
    id: 'gal/m99', name: 'M99', altNames: ['NGC 4254', 'Coma Pinwheel'], ra: 184.70667, dec: 14.41639, distLy: 50.2e6,
    morph: 'SA(s)c', model: 'spiral', diameterLy: 85000, inclinationDeg: 42, positionAngleDeg: 68, absMag: -21.4, group: 'Virgo Cluster', arms: 2,
    description: 'A lopsided, vigorously star-forming spiral with one elongated arm, distorted by a close pass of another galaxy.', wiki: 'Messier 99',
  }),
  gal({
    id: 'gal/m100', name: 'M100', altNames: ['NGC 4321'], ra: 185.72846, dec: 15.82230, distLy: 55e6,
    morph: 'SAB(s)bc', model: 'barred', diameterLy: 107000, inclinationDeg: 30, positionAngleDeg: 153, absMag: -22.1, group: 'Virgo Cluster', arms: 2,
    description: 'A majestic grand-design spiral, one of the brightest in Virgo; Hubble observations of its Cepheids helped pin down the Hubble constant.', wiki: 'Messier 100',
  }),
  gal({
    id: 'gal/m58', name: 'M58', altNames: ['NGC 4579'], ra: 189.43134, dec: 11.81819, distLy: 62e6,
    morph: 'SAB(rs)b', model: 'barred', diameterLy: 107000, inclinationDeg: 38, positionAngleDeg: 95, absMag: -21.8, group: 'Virgo Cluster', arms: 2,
    description: 'One of the brightest barred spirals in Virgo, with a low-luminosity active nucleus.', wiki: 'Messier 58',
  }),
  gal({
    id: 'gal/m59', name: 'M59', altNames: ['NGC 4621'], ra: 190.50946, dec: 11.64692, distLy: 60e6,
    morph: 'E5', model: 'elliptical', diameterLy: 90000, inclinationDeg: 60, positionAngleDeg: 165, absMag: -21.3, group: 'Virgo Cluster',
    description: 'An elongated elliptical with a counter-rotating stellar core and a 270-million-solar-mass black hole.', wiki: 'Messier 59',
  }),
  gal({
    id: 'gal/m61', name: 'M61', altNames: ['NGC 4303', 'Swelling Spiral'], ra: 185.47888, dec: 4.47364, distLy: 52.5e6,
    morph: 'SAB(rs)bc', model: 'barred', diameterLy: 100000, inclinationDeg: 18, positionAngleDeg: 162, absMag: -21.6, group: 'Virgo Cluster', arms: 2,
    description: 'A face-on starburst spiral and prolific supernova factory, with eight supernovae recorded since 1926.', wiki: 'Messier 61',
  }),
  gal({
    id: 'gal/m85', name: 'M85', altNames: ['NGC 4382'], ra: 186.35022, dec: 18.19108, distLy: 60e6,
    morph: 'SA(s)0+ pec', model: 'lenticular', diameterLy: 125000, inclinationDeg: 45, positionAngleDeg: 12, absMag: -21.9, group: 'Virgo Cluster',
    description: 'The northernmost bright Virgo member, a lenticular galaxy with ripples and shells betraying a merger a few billion years ago.', wiki: 'Messier 85',
  }),
  gal({
    id: 'gal/ngc-4414', name: 'NGC 4414', ra: 186.61292, dec: 31.22350, distLy: 62e6,
    morph: 'SA(rs)c', model: 'spiral', diameterLy: 56000, inclinationDeg: 55, positionAngleDeg: 155, absMag: -20.5, group: 'Coma I Group', arms: 4,
    description: 'An isolated flocculent spiral made famous by an iconic Hubble portrait used to calibrate the cosmic distance scale, its short fluffy arms threaded with dust.', wiki: 'NGC 4414',
  }),
  gal({
    id: 'gal/ngc-4565', name: 'Needle Galaxy', altNames: ['NGC 4565', 'Caldwell 38'], ra: 189.08658, dec: 25.98767, distLy: 42.7e6,
    morph: 'SA(s)b (edge-on)', model: 'spiral', diameterLy: 190000, inclinationDeg: 90, positionAngleDeg: 136, absMag: -21.8, group: 'Coma I Group', arms: 2,
    description: 'The archetypal edge-on spiral, a needle-thin disk split by a dark dust lane with a bulging, peanut-shaped bar at its centre.', wiki: 'NGC 4565',
  }),
  gal({
    id: 'gal/ngc-4631', name: 'Whale Galaxy', altNames: ['NGC 4631', 'Caldwell 32'], ra: 190.53338, dec: 32.54150, distLy: 30e6,
    morph: 'SB(s)d (edge-on)', model: 'barred', diameterLy: 140000, inclinationDeg: 85, positionAngleDeg: 86, absMag: -20.6, arms: 2,
    description: 'A wedge-shaped edge-on barred spiral resembling a whale, with a halo of hot gas puffed out by its starburst.', wiki: 'NGC 4631',
  }),
  gal({
    id: 'gal/ngc-4151', name: 'NGC 4151', altNames: ['Eye of Sauron'], ra: 182.63575, dec: 39.40585, distLy: 52e6,
    morph: '(R\')SAB(rs)ab, Seyfert 1.5', model: 'barred', diameterLy: 70000, inclinationDeg: 21, positionAngleDeg: 50, absMag: -20.1, arms: 2,
    description: 'One of the brightest and most studied Seyfert galaxies, whose black hole flickers in X-rays; in composite images it resembles a fiery eye.', wiki: 'NGC 4151',
  }),

  // ═════════════════════════ More notable spirals ═════════════════════════
  gal({
    id: 'gal/m102', name: 'Spindle Galaxy', altNames: ['NGC 5866', 'M102'], ra: 226.62292, dec: 55.76333, distLy: 50e6,
    morph: 'S0₃(7) (edge-on)', model: 'lenticular', diameterLy: 60000, inclinationDeg: 89, positionAngleDeg: 128, absMag: -20.4,
    description: 'An edge-on lenticular galaxy sliced in two by a sharp, thin dust lane — a striking sight in Hubble images.', wiki: 'NGC 5866',
  }),
  gal({
    id: 'gal/m108', name: 'Surfboard Galaxy', altNames: ['M108', 'NGC 3556'], ra: 167.87904, dec: 55.67412, distLy: 46e6,
    morph: 'SB(s)cd', model: 'barred', diameterLy: 110000, inclinationDeg: 75, positionAngleDeg: 79, absMag: -20.8, group: 'Ursa Major Cluster', arms: 2,
    description: 'A nearly edge-on barred spiral with no obvious bulge, its mottled disk full of dust and star-forming knots.', wiki: 'Messier 108',
  }),
  gal({
    id: 'gal/m109', name: 'M109', altNames: ['NGC 3992', 'Vacuum Cleaner Galaxy'], ra: 179.39992, dec: 53.37453, distLy: 83.5e6,
    morph: 'SB(rs)bc', model: 'barred', diameterLy: 180000, inclinationDeg: 50, positionAngleDeg: 68, absMag: -21.5, group: 'M109 Group', arms: 2,
    description: 'A classic barred spiral resembling the Greek letter theta, leader of a group of more than 50 galaxies in Ursa Major.', wiki: 'Messier 109',
  }),
  gal({
    id: 'gal/ngc-891', name: 'NGC 891', altNames: ['Silver Sliver Galaxy', 'Caldwell 23'], ra: 35.63921, dec: 42.34915, distLy: 30e6,
    morph: 'SA(s)b (edge-on)', model: 'spiral', diameterLy: 100000, inclinationDeg: 89, positionAngleDeg: 22, absMag: -20.9, arms: 2,
    description: 'Often described as how the Milky Way would look edge-on, NGC 891 shows filaments of dust rising hundreds of light-years above its disk.', wiki: 'NGC 891',
  }),
  gal({
    id: 'gal/ngc-6744', name: 'NGC 6744', ra: 287.44208, dec: -63.85750, distLy: 30e6,
    morph: 'SAB(r)bc', model: 'barred', diameterLy: 175000, inclinationDeg: 50, positionAngleDeg: 15, absMag: -21.5, arms: 2,
    description: 'Among the most Milky Way-like galaxies nearby, but nearly twice the size, with a small bar and patchy, multi-armed disk.', wiki: 'NGC 6744',
  }),
  gal({
    id: 'gal/ngc-2841', name: 'NGC 2841', ra: 140.51104, dec: 50.97653, distLy: 46e6,
    morph: 'SA(r)b', model: 'spiral', diameterLy: 150000, inclinationDeg: 65, positionAngleDeg: 147, absMag: -21.3, arms: 4,
    description: 'A prototype flocculent spiral with tightly wound, patchy dust lanes wrapped around a smooth yellow core of old stars.', wiki: 'NGC 2841',
  }),
  gal({
    id: 'gal/ngc-1232', name: 'NGC 1232', ra: 47.43875, dec: -20.57917, distLy: 60e6,
    morph: 'SAB(rs)c', model: 'barred', diameterLy: 200000, inclinationDeg: 30, positionAngleDeg: 108, absMag: -21.3, group: 'Eridanus Group', arms: 4,
    description: 'A face-on spiral roughly twice the size of the Milky Way, captured in a famous VLT image with blue arms of young stars around a golden core.', wiki: 'NGC 1232',
  }),
  gal({
    id: 'gal/ngc-1300', name: 'NGC 1300', ra: 49.92083, dec: -19.41111, distLy: 61e6,
    morph: 'SB(rs)bc', model: 'barred', diameterLy: 110000, inclinationDeg: 49, positionAngleDeg: 106, absMag: -21.0, group: 'Eridanus Group', arms: 2,
    description: 'The textbook barred spiral: a strong straight bar with two sweeping arms, and a grand-design mini-spiral 3,300 light-years across inside its nucleus.', wiki: 'NGC 1300',
  }),
  gal({
    id: 'gal/ngc-1365', name: 'NGC 1365', altNames: ['Great Barred Spiral Galaxy'], ra: 53.40154, dec: -36.14039, distLy: 56e6,
    morph: 'SB(s)b', model: 'barred', diameterLy: 200000, inclinationDeg: 57, positionAngleDeg: 32, absMag: -21.4, group: 'Fornax Cluster', arms: 2,
    description: 'The "Great Barred Spiral" in Fornax has a 2-million-solar-mass black hole spinning at nearly the speed of light, fed along a colossal bar.', wiki: 'NGC 1365',
  }),
  gal({
    id: 'gal/ngc-1097', name: 'NGC 1097', altNames: ['Caldwell 67'], ra: 41.57938, dec: -30.27489, distLy: 45e6,
    morph: 'SB(s)b, Seyfert 1', model: 'barred', diameterLy: 100000, inclinationDeg: 46, positionAngleDeg: 130, absMag: -21.3, group: 'Fornax Cluster', arms: 2,
    description: 'A barred spiral with a brilliant ring of starbursts around its active nucleus and faint optical jets extending from a small companion it is devouring.', wiki: 'NGC 1097',
  }),
  gal({
    id: 'gal/ngc-1316', name: 'Fornax A', altNames: ['NGC 1316'], ra: 50.67383, dec: -37.20821, distLy: 62e6,
    morph: 'SAB0 pec', model: 'lenticular', diameterLy: 150000, inclinationDeg: 50, positionAngleDeg: 50, absMag: -22.5, group: 'Fornax Cluster', color: '#ffe0b8',
    description: 'One of the brightest radio sources in the sky, this lenticular galaxy with dust patches and shells is the product of a merger about 3 billion years ago.', wiki: 'NGC 1316',
  }),
  gal({
    id: 'gal/ngc-1399', name: 'NGC 1399', ra: 54.62094, dec: -35.45074, distLy: 66e6,
    morph: 'E1 (cD)', model: 'elliptical', diameterLy: 130000, inclinationDeg: 20, positionAngleDeg: 150, absMag: -21.9, group: 'Fornax Cluster',
    description: 'The central giant elliptical of the Fornax Cluster, surrounded by about 6,000 globular clusters and a halo of ultra-compact dwarf galaxies.', wiki: 'NGC 1399',
  }),
  gal({
    id: 'gal/ngc-1566', name: 'Spanish Dancer Galaxy', altNames: ['NGC 1566'], ra: 65.00163, dec: -54.93783, distLy: 40e6,
    morph: 'SAB(s)bc, Seyfert', model: 'barred', diameterLy: 100000, inclinationDeg: 38, positionAngleDeg: 60, absMag: -21.0, group: 'Dorado Group', arms: 2,
    description: 'A brilliant face-on spiral with a variable Seyfert nucleus, its flowing arms likened to the swirling skirt of a flamenco dancer.', wiki: 'NGC 1566',
  }),
  gal({
    id: 'gal/ngc-2997', name: 'NGC 2997', ra: 146.41167, dec: -31.19083, distLy: 40e6,
    morph: 'SAB(rs)c', model: 'barred', diameterLy: 100000, inclinationDeg: 45, positionAngleDeg: 110, absMag: -21.0, arms: 2,
    description: 'A grand-design spiral in Antlia with a nucleus encircled by bright star-forming knots.', wiki: 'NGC 2997',
  }),
  gal({
    id: 'gal/ngc-2207', name: 'NGC 2207 & IC 2163', ra: 94.09208, dec: -21.37222, distLy: 80e6,
    morph: 'SAB(rs)bc pec + SB(rs)c pec', model: 'spiral', diameterLy: 143000, inclinationDeg: 35, positionAngleDeg: 140, absMag: -21.5, arms: 2,
    description: 'Two spiral galaxies in a slow-motion collision, NGC 2207 and IC 2163 look like a pair of cosmic eyes; their encounter is triggering intense star formation and frequent supernovae.', wiki: 'NGC 2207 and IC 2163',
  }),

  // ═════════════════════════ Interacting & peculiar ═════════════════════════
  gal({
    id: 'gal/ngc-4038', name: 'Antennae Galaxies', altNames: ['NGC 4038', 'NGC 4039', 'Arp 244'], ra: 180.47083, dec: -18.86917, distLy: 45e6,
    morph: 'SB(s)m pec + SA(s)m pec (merger)', model: 'irregular', diameterLy: 500000, inclinationDeg: 40, positionAngleDeg: 0, absMag: -22.1, color: '#d8d0ff',
    description: 'Two spiral galaxies in mid-collision, flinging out two long tidal tails that resemble an insect\'s antennae. Their clashing gas has ignited thousands of young super star clusters glowing in pink and blue.',
    wiki: 'Antennae Galaxies', extra: [['Tidal tail span', '≈500,000 ly']],
  }),
  gal({
    id: 'gal/cartwheel', name: 'Cartwheel Galaxy', altNames: ['ESO 350-40', 'PGC 2248'], ra: 9.42125, dec: -33.71639, distLy: 500e6,
    morph: 'S pec (ring)', model: 'spiral', diameterLy: 150000, inclinationDeg: 30, positionAngleDeg: 90, absMag: -21.5, arms: 2, color: '#c8d4ff',
    description: 'About 200 million years ago a smaller galaxy punched straight through this spiral, sending a ripple of star formation outward like a stone dropped in a pond. The result is a brilliant blue outer ring linked to the core by spokes.',
    wiki: 'Cartwheel Galaxy',
  }),
  gal({
    id: 'gal/hoags-object', name: "Hoag's Object", altNames: ['PGC 54559'], ra: 229.30983, dec: 21.58536, distLy: 612.8e6,
    morph: 'R (ring galaxy)', model: 'spiral', diameterLy: 100000, inclinationDeg: 0, positionAngleDeg: 0, absMag: -20.8, arms: 2, color: '#d8e0ff',
    description: 'A near-perfect ring of hot blue stars encircles a yellow core with a dark gap between — one of the rarest galaxy shapes known. Through the gap, by chance, another ring galaxy is visible far in the background.',
    wiki: "Hoag's Object",
  }),
  gal({
    id: 'gal/tadpole', name: 'Tadpole Galaxy', altNames: ['UGC 10214', 'Arp 188'], ra: 241.51625, dec: 55.42556, distLy: 420e6,
    morph: 'SB(s)c pec', model: 'barred', diameterLy: 280000, inclinationDeg: 40, positionAngleDeg: 100, absMag: -22.0, arms: 2,
    description: 'A close encounter with a compact intruder pulled a 280,000-light-year tail of stars and gas from this disrupted barred spiral, studded with bright blue star clusters.',
    wiki: 'Tadpole Galaxy',
  }),
  gal({
    id: 'gal/arp-220', name: 'Arp 220', ra: 233.73843, dec: 23.50318, distLy: 250e6,
    morph: 'Merger (ULIRG)', model: 'irregular', diameterLy: 80000, inclinationDeg: 50, positionAngleDeg: 45, absMag: -21.5,
    description: 'The nearest ultraluminous infrared galaxy, Arp 220 is two spirals merging in a dust-shrouded starburst that forms stars at over 100 times the Milky Way\'s rate.',
    wiki: 'Arp 220',
  }),
  gal({
    id: 'gal/ngc-6240', name: 'NGC 6240', ra: 253.24529, dec: 2.40092, distLy: 400e6,
    morph: 'I0 pec (merger)', model: 'irregular', diameterLy: 300000, inclinationDeg: 50, positionAngleDeg: 20, absMag: -22.5,
    description: 'A butterfly-shaped merger remnant hosting three supermassive black holes in its core, destined to coalesce.', wiki: 'NGC 6240',
  }),
  gal({
    id: 'gal/eso-137-001', name: 'ESO 137-001', ra: 243.36375, dec: -60.76417, distLy: 220e6,
    morph: 'SBc (jellyfish)', model: 'barred', diameterLy: 60000, inclinationDeg: 40, positionAngleDeg: 10, absMag: -20.5, group: 'Norma Cluster', arms: 2,
    description: 'A "jellyfish galaxy" plunging into the Norma Cluster at 7 million km/h; ram pressure strips its gas into blue tentacles of new stars and a 260,000-light-year X-ray tail.',
    wiki: 'ESO 137-001',
  }),
  gal({
    id: 'gal/ngc-6872', name: 'Condor Galaxy', altNames: ['NGC 6872'], ra: 304.23542, dec: -70.76806, distLy: 212e6,
    morph: 'SB(s)b pec', model: 'barred', diameterLy: 522000, inclinationDeg: 60, positionAngleDeg: 66, absMag: -22.7, arms: 2,
    description: 'One of the largest known spiral galaxies, stretched to over 500,000 light-years by its encounter with the small lenticular IC 4970.', wiki: 'NGC 6872',
  }),
  gal({
    id: 'gal/i-zw-18', name: 'I Zwicky 18', altNames: ['I Zw 18'], ra: 143.50833, dec: 55.24111, distLy: 59e6,
    morph: 'BCD (blue compact dwarf)', model: 'irregular', diameterLy: 3000, inclinationDeg: 30, positionAngleDeg: 0, absMag: -14.7, color: '#b8c8ff',
    description: 'One of the most metal-poor galaxies known, a tiny blue compact dwarf resembling the primordial galaxies of the early Universe.', wiki: 'I Zwicky 18',
  }),

  // ═════════════════════════ Stephan's Quintet ═════════════════════════
  gal({
    id: 'gal/ngc-7317', name: 'NGC 7317', ra: 338.96583, dec: 33.94500, distLy: 290e6,
    morph: 'E4', model: 'elliptical', diameterLy: 50000, inclinationDeg: 40, positionAngleDeg: 0, absMag: -20.5, group: "Stephan's Quintet",
    description: 'An elliptical member of Stephan\'s Quintet, the first compact galaxy group ever discovered (1877).', wiki: 'NGC 7317',
  }),
  gal({
    id: 'gal/ngc-7318a', name: 'NGC 7318A', ra: 338.98625, dec: 33.96583, distLy: 290e6,
    morph: 'E2 pec', model: 'elliptical', diameterLy: 50000, inclinationDeg: 30, positionAngleDeg: 0, absMag: -20.8, group: "Stephan's Quintet",
    description: 'One of a colliding pair at the heart of Stephan\'s Quintet.', wiki: 'NGC 7318',
  }),
  gal({
    id: 'gal/ngc-7318b', name: 'NGC 7318B', ra: 338.99292, dec: 33.96583, distLy: 290e6,
    morph: 'SB(s)bc pec', model: 'barred', diameterLy: 100000, inclinationDeg: 40, positionAngleDeg: 30, absMag: -21.2, group: "Stephan's Quintet", arms: 2,
    description: 'An intruder spiral smashing into the Quintet at about 800 km/s, driving a giant shock front glowing in X-rays and molecular hydrogen.', wiki: 'NGC 7318',
  }),
  gal({
    id: 'gal/ngc-7319', name: 'NGC 7319', ra: 339.01483, dec: 33.97583, distLy: 290e6,
    morph: 'SB(s)bc pec, Seyfert 2', model: 'barred', diameterLy: 130000, inclinationDeg: 50, positionAngleDeg: 140, absMag: -21.5, group: "Stephan's Quintet", arms: 2,
    description: 'A barred spiral in Stephan\'s Quintet with an active black hole 24 million times the Sun\'s mass; its arms have been stripped by tidal encounters.', wiki: 'NGC 7319',
  }),
  gal({
    id: 'gal/ngc-7320', name: 'NGC 7320', ra: 339.01417, dec: 33.94806, distLy: 40e6,
    morph: 'SA(s)d', model: 'spiral', diameterLy: 40000, inclinationDeg: 55, positionAngleDeg: 132, absMag: -18.5, arms: 2,
    description: 'The odd one out: this spiral appears to belong to Stephan\'s Quintet but is a foreground galaxy about seven times closer.', wiki: 'NGC 7320',
  }),

  // ═════════════════════════ Giants & extremes ═════════════════════════
  gal({
    id: 'gal/ngc-4889', name: 'NGC 4889', altNames: ['Caldwell 35'], ra: 195.03375, dec: 27.97694, distLy: 308e6,
    morph: 'E4 (cD)', model: 'elliptical', diameterLy: 239000, inclinationDeg: 50, positionAngleDeg: 80, absMag: -23.4, group: 'Coma Cluster', color: '#ffd8a8',
    description: 'The brightest galaxy of the Coma Cluster hosts one of the most massive black holes known, about 21 billion solar masses, now dormant.', wiki: 'NGC 4889', extra: [['Central black hole', '≈2.1 × 10¹⁰ M☉']],
  }),
  gal({
    id: 'gal/ngc-4874', name: 'NGC 4874', ra: 194.89875, dec: 27.95917, distLy: 330e6,
    morph: 'cD', model: 'elliptical', diameterLy: 300000, inclinationDeg: 20, positionAngleDeg: 40, absMag: -23.2, group: 'Coma Cluster', color: '#ffd8a8',
    description: 'A supergiant cD elliptical at the centre of the Coma Cluster, surrounded by some 30,000 globular clusters.', wiki: 'NGC 4874',
  }),
  gal({
    id: 'gal/ic-1101', name: 'IC 1101', ra: 227.73363, dec: 5.74472, distLy: 1.07e9,
    morph: 'cD (E/S0)', model: 'elliptical', diameterLy: 550000, inclinationDeg: 40, positionAngleDeg: 25, absMag: -24.3, group: 'Abell 2029', color: '#ffd0a0',
    description: 'One of the largest known galaxies, the supergiant elliptical at the core of the Abell 2029 cluster holds perhaps 100 trillion stars, its diffuse light halo stretching across millions of light-years.',
    wiki: 'IC 1101', extra: [['Stars', '≈100 trillion']],
  }),
  gal({
    id: 'gal/ugc-2885', name: "Rubin's Galaxy", altNames: ['UGC 2885'], ra: 58.26042, dec: 35.58944, distLy: 232e6,
    morph: 'SA(rs)c', model: 'spiral', diameterLy: 463000, inclinationDeg: 60, positionAngleDeg: 45, absMag: -23.0, arms: 2,
    description: 'One of the largest spiral galaxies known, 2.5 times wider than the Milky Way, named in honour of Vera Rubin whose studies of it supported the existence of dark matter.', wiki: 'UGC 2885',
  }),
  gal({
    id: 'gal/malin-1', name: 'Malin 1', ra: 189.24750, dec: 14.33028, distLy: 1.19e9,
    morph: 'SB0a (LSB giant)', model: 'spiral', diameterLy: 650000, inclinationDeg: 38, positionAngleDeg: 40, absMag: -22.9, arms: 2, color: '#c8d0ff',
    description: 'A ghostly giant low-surface-brightness spiral whose faint disk spans 650,000 light-years — one of the largest known — discovered by accident in 1986.', wiki: 'Malin 1',
  }),
];
