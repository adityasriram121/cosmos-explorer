// Compact objects: black holes and neutron stars — plain data (see ARCHITECTURE.md "JS catalogs").
// ra/dec J2000 degrees; distLy in light-years. For high-redshift quasars distLy is the COMOVING distance
// (light-travel distance is given in facts). spin = dimensionless a* (0..1) where measured, else null.
// diskColor: tint of the accretion disk for actively accreting systems (absent for quiescent ones).
// Extra (non-contract) fields: periodMs (pulsars), radiusKm (neutron stars).

const RS_KM_PER_MSUN = 2.95325;

function fmtLy(ly) {
  if (ly >= 1e9) return `${(ly / 1e9).toFixed(2)} billion ly`;
  if (ly >= 1e6) return `${(ly / 1e6).toFixed(ly >= 1e8 ? 0 : 1)} million ly`;
  return `${Math.round(ly).toLocaleString('en-US')} ly`;
}
function fmtMass(m) {
  if (m >= 1e6) { const e = Math.floor(Math.log10(m)); return `${(m / 10 ** e).toFixed(2)} × 10${String(e).split('').map(d => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]).join('')} M☉`; }
  return `${m} M☉`;
}
function fmtKm(km) {
  const AU = 149597870.7;
  if (km > 0.1 * AU) return `${(km / AU).toFixed(km > 10 * AU ? 0 : 2)} AU`;
  return `${Math.round(km).toLocaleString('en-US')} km`;
}

const SUBTYPE_LABEL = {
  stellar: 'Stellar-mass black hole', intermediate: 'Intermediate-mass black hole', supermassive: 'Supermassive black hole',
  pulsar: 'Pulsar (neutron star)', magnetar: 'Magnetar (neutron star)',
};

function co(o) {
  const facts = [['Type', o.typeLabel || SUBTYPE_LABEL[o.subtype]], ['Distance', fmtLy(o.distLy)], ['Mass', fmtMass(o.massSun)]];
  if (o.kind === 'black_hole') facts.push(['Event horizon radius', fmtKm(o.massSun * RS_KM_PER_MSUN)]);
  if (o.spin != null) facts.push(['Spin (a*)', String(o.spin)]);
  if (o.periodMs != null) facts.push(['Spin period', o.periodMs >= 1000 ? `${(o.periodMs / 1000).toFixed(2)} s` : `${o.periodMs} ms`]);
  if (o.companion) facts.push(['Companion', o.companion]);
  if (o.extra) facts.push(...o.extra);
  const { extra, typeLabel, ...rest } = o;
  return { altNames: [], spin: null, companion: null, host: null, ...rest, facts: facts.slice(0, 8) };
}

const XRB_DISK = '#9cc4ff', AGN_DISK = '#ffb060', QSO_DISK = '#c8dcff';

export const COMPACT_OBJECTS = [
  // ═════════════════════════ Supermassive ═════════════════════════
  co({ id: 'bh/sgr-a-star', name: 'Sagittarius A*', altNames: ['Sgr A*', 'Sgr A star'], kind: 'black_hole', subtype: 'supermassive',
    ra: 266.41683, dec: -29.00781, distLy: 26670, massSun: 4.3e6, spin: 0.9, host: 'gal/milky-way', diskColor: '#ffb070',
    description: 'The 4.3-million-solar-mass black hole at the centre of the Milky Way. Its existence was proven by tracking stars such as S2 whipping around it at up to 3% of light speed (Nobel Prize 2020), and the Event Horizon Telescope imaged its glowing shadow in 2022.',
    wiki: 'Sagittarius A*', extra: [['Accretion', 'very faint (≈10⁻⁸ Eddington)'], ['Imaged', 'EHT, 2022']] }),
  co({ id: 'bh/m87-star', name: 'M87*', altNames: ['Pōwehi', 'M87 black hole'], kind: 'black_hole', subtype: 'supermassive',
    ra: 187.70593, dec: 12.39112, distLy: 53.5e6, massSun: 6.5e9, spin: 0.9, host: 'gal/m87', diskColor: AGN_DISK,
    description: 'The first black hole ever directly imaged (EHT, April 2019): a ring of light bent around a shadow larger than our Solar System. It launches a relativistic jet that stretches 5,000 light-years out of its host galaxy M87.',
    wiki: 'Messier 87', extra: [['Imaged', 'EHT, 2019'], ['Jet', '≈5,000 ly, relativistic']] }),
  co({ id: 'bh/m31-star', name: 'M31*', altNames: ['Andromeda central black hole', 'P2'], kind: 'black_hole', subtype: 'supermassive',
    ra: 10.68471, dec: 41.26906, distLy: 2.54e6, massSun: 1.4e8, host: 'gal/m31',
    description: 'The supermassive black hole hidden in Andromeda\'s nucleus, embedded in the P2 cluster of blue stars at the centre of an eccentric disk of old stars (P1 + P2). It is about 30 times heavier than Sgr A*.',
    wiki: 'Andromeda Galaxy' }),
  co({ id: 'bh/cen-a-star', name: 'Centaurus A*', kind: 'black_hole', subtype: 'supermassive',
    ra: 201.36506, dec: -43.01911, distLy: 12e6, massSun: 5.5e7, host: 'gal/centaurus-a', diskColor: AGN_DISK,
    description: 'The active black hole of the nearest radio galaxy, feeding jets that carve radio lobes spanning a million light-years.',
    wiki: 'Centaurus A' }),
  co({ id: 'bh/ngc-4889-star', name: 'NGC 4889*', kind: 'black_hole', subtype: 'supermassive',
    ra: 195.03375, dec: 27.97694, distLy: 308e6, massSun: 2.1e10, host: 'gal/ngc-4889',
    description: 'One of the most massive black holes known, a dormant 21-billion-solar-mass giant at the heart of the Coma Cluster\'s brightest galaxy; its event horizon would engulf the orbit of Pluto twenty times over.',
    wiki: 'NGC 4889' }),
  co({ id: 'bh/holmberg-15a-star', name: 'Holmberg 15A*', kind: 'black_hole', subtype: 'supermassive',
    ra: 10.46, dec: -9.30306, distLy: 700e6, massSun: 4.0e10, host: null,
    description: 'Measured directly from stellar motions at 40 billion solar masses, the black hole of the central galaxy of Abell 85 is the most massive one weighed dynamically. Its host has a vast, nearly empty "cored" centre scoured out by merging black holes.',
    wiki: 'Holmberg 15A', extra: [['Host', 'Holmberg 15A (Abell 85 BCG)']] }),
  co({ id: 'bh/ngc-1277-star', name: 'NGC 1277*', kind: 'black_hole', subtype: 'supermassive',
    ra: 49.96458, dec: 41.57361, distLy: 220e6, massSun: 4.9e9, host: null,
    description: 'A black hole in a compact "relic" galaxy in the Perseus Cluster that has barely changed in 10 billion years. Once claimed to make up 14% of its galaxy\'s mass, it remains unusually heavy for its host.',
    wiki: 'NGC 1277', extra: [['Host', 'NGC 1277 (Perseus Cluster)']] }),
  co({ id: 'bh/oj-287', name: 'OJ 287', kind: 'black_hole', subtype: 'supermassive',
    ra: 133.70363, dec: 20.10850, distLy: 3.9e9, massSun: 1.8e10, diskColor: QSO_DISK,
    companion: 'secondary black hole (≈1.5 × 10⁸ M☉, 12-year orbit)',
    description: 'A blazar that flares every 12 years, interpreted as a smaller black hole punching through the accretion disk of an 18-billion-solar-mass primary. It is one of the best candidates for a supermassive binary black hole.',
    wiki: 'OJ 287', extra: [['Redshift', 'z = 0.306'], ['Light-travel distance', '3.5 billion ly']] }),
  co({ id: 'bh/3c-273', name: '3C 273', kind: 'black_hole', subtype: 'supermassive', typeLabel: 'Quasar (supermassive black hole)',
    ra: 187.27792, dec: 2.05250, distLy: 2.15e9, massSun: 2.6e8, diskColor: QSO_DISK,
    description: 'The first quasar ever identified (1963) and the optically brightest, shining 4 trillion times brighter than the Sun. Its blazing accretion disk and 200,000-light-year jet are visible in a backyard telescope despite a distance of 2.4 billion light-years.',
    wiki: '3C 273', extra: [['Redshift', 'z = 0.158'], ['Light-travel distance', '2.44 billion ly'], ['Luminosity', '≈4 × 10¹² L☉']] }),
  co({ id: 'bh/ton-618', name: 'TON 618', kind: 'black_hole', subtype: 'supermassive', typeLabel: 'Hyperluminous quasar',
    ra: 187.10375, dec: 31.47722, distLy: 18.2e9, massSun: 4.07e10, diskColor: QSO_DISK,
    description: 'One of the most massive black holes known, about 40 billion Suns, powering a quasar 140 trillion times more luminous than the Sun. Its light left 10.8 billion years ago; its glowing broad-line region alone is larger than many galaxies\' cores.',
    wiki: 'TON 618', extra: [['Redshift', 'z = 2.219'], ['Light-travel distance', '10.8 billion ly']] }),
  co({ id: 'bh/phoenix-a', name: 'Phoenix A*', kind: 'black_hole', subtype: 'supermassive',
    ra: 356.18292, dec: -42.72, distLy: 7.2e9, massSun: 1e11, diskColor: AGN_DISK,
    description: 'The central black hole of the Phoenix Cluster\'s brightest galaxy, estimated (indirectly) at up to 100 billion solar masses — possibly the largest known. Its host forms about 500 stars per year from cooling cluster gas.',
    wiki: 'Phoenix Cluster', extra: [['Redshift', 'z = 0.597'], ['Mass estimate', 'indirect, highly uncertain']] }),

  // ═════════════════════════ Stellar-mass black holes ═════════════════════════
  co({ id: 'bh/cygnus-x-1', name: 'Cygnus X-1', altNames: ['Cyg X-1'], kind: 'black_hole', subtype: 'stellar',
    ra: 299.59032, dec: 35.20161, distLy: 7240, massSun: 21.2, spin: 0.9985, diskColor: XRB_DISK,
    companion: 'HDE 226868 (O9.7 Iab supergiant, 40.6 M☉)',
    description: 'The first source widely accepted as a black hole (1972), subject of a famous bet between Stephen Hawking and Kip Thorne. It strips gas from a blue supergiant every 5.6 days and spins at nearly the maximum rate allowed.',
    wiki: 'Cygnus X-1', extra: [['Orbital period', '5.6 days']] }),
  co({ id: 'bh/v404-cygni', name: 'V404 Cygni', altNames: ['GS 2023+338'], kind: 'black_hole', subtype: 'stellar',
    ra: 306.01596, dec: 33.86719, distLy: 7800, massSun: 9, diskColor: XRB_DISK, companion: 'K3 III subgiant (≈0.7 M☉)',
    description: 'A microquasar with a wobbling, precessing jet; its dramatic 2015 outburst was briefly the brightest X-ray source in the sky. Gaia later found a distant third star in the system.',
    wiki: 'V404 Cygni', extra: [['Orbital period', '6.5 days']] }),
  co({ id: 'bh/a0620-00', name: 'A0620-00', altNames: ['V616 Monocerotis'], kind: 'black_hole', subtype: 'stellar',
    ra: 95.68542, dec: -0.34583, distLy: 3460, massSun: 6.6, spin: 0.12, diskColor: XRB_DISK, companion: 'K4 V dwarf (0.4 M☉)',
    description: 'One of the nearest known accreting black holes, discovered when it flared into the brightest X-ray source in the sky in 1975.',
    wiki: 'V616 Monocerotis', extra: [['Orbital period', '7.75 h']] }),
  co({ id: 'bh/grs-1915', name: 'GRS 1915+105', altNames: ['V1487 Aquilae'], kind: 'black_hole', subtype: 'stellar',
    ra: 288.79833, dec: 10.94556, distLy: 28000, massSun: 12.4, spin: 0.98, diskColor: XRB_DISK, companion: 'K-type giant',
    description: 'The archetypal microquasar, the first Galactic source seen to eject blobs apparently faster than light (superluminal motion). Its X-ray output flickers in more than a dozen distinct patterns.',
    wiki: 'GRS 1915+105', extra: [['Orbital period', '33.9 days']] }),
  co({ id: 'bh/gro-j1655', name: 'GRO J1655-40', altNames: ['V1033 Scorpii'], kind: 'black_hole', subtype: 'stellar',
    ra: 253.50058, dec: -39.84581, distLy: 11000, massSun: 6.3, spin: 0.7, diskColor: XRB_DISK, companion: 'F6 IV subgiant (2.3 M☉)',
    description: 'A microquasar whose companion star is enriched in elements from the supernova that created the black hole — a chemical fingerprint of its birth.',
    wiki: 'GRO J1655−40', extra: [['Orbital period', '2.6 days']] }),
  co({ id: 'bh/xte-j1118', name: 'XTE J1118+480', altNames: ['KV Ursae Majoris'], kind: 'black_hole', subtype: 'stellar',
    ra: 169.545, dec: 48.03694, distLy: 5700, massSun: 7.5, diskColor: XRB_DISK, companion: 'K7–M1 dwarf',
    description: 'A black-hole binary high above the Galactic plane, flung there by its natal supernova; it may have formed in an ancient globular cluster.',
    wiki: 'XTE J1118+480', extra: [['Orbital period', '4.1 h']] }),
  co({ id: 'bh/maxi-j1820', name: 'MAXI J1820+070', altNames: ['ASASSN-18ey'], kind: 'black_hole', subtype: 'stellar',
    ra: 275.09125, dec: 7.18528, distLy: 9800, massSun: 8.5, spin: 0.2, diskColor: XRB_DISK, companion: 'K-type star',
    description: 'A transient that erupted in 2018 as one of the brightest X-ray novae ever, letting astronomers "echo-map" the corona hovering above its disk.',
    wiki: 'MAXI J1820+070', extra: [['Orbital period', '16.5 h']] }),
  co({ id: 'bh/m33-x-7', name: 'M33 X-7', kind: 'black_hole', subtype: 'stellar',
    ra: 23.39221, dec: 30.53647, distLy: 2.73e6, massSun: 15.65, spin: 0.84, diskColor: XRB_DISK, companion: 'O7–O8 giant (≈70 M☉)', host: 'gal/m33',
    description: 'An eclipsing black-hole binary in the Triangulum Galaxy, orbiting one of the most massive stars known in a binary.',
    wiki: 'M33 X-7', extra: [['Orbital period', '3.45 days']] }),
  co({ id: 'bh/gaia-bh1', name: 'Gaia BH1', kind: 'black_hole', subtype: 'stellar',
    ra: 262.17125, dec: -0.58111, distLy: 1560, massSun: 9.62, companion: 'Sun-like G dwarf, 186-day orbit',
    description: 'The nearest known black hole, found in 2022 from the wobble of a Sun-like star in Gaia astrometry. It is dormant — not feeding — and would have been invisible to X-ray searches.',
    wiki: 'Gaia BH1', extra: [['Orbital period', '185.6 days']] }),
  co({ id: 'bh/gaia-bh2', name: 'Gaia BH2', kind: 'black_hole', subtype: 'stellar',
    ra: 207.56958, dec: -59.23889, distLy: 3800, massSun: 8.9, companion: 'red giant, 1,277-day orbit',
    description: 'A dormant black hole orbited by a red giant on a wide, eccentric 3.5-year orbit, discovered in Gaia data in 2023.',
    wiki: 'Gaia BH2', extra: [['Orbital period', '1,277 days']] }),
  co({ id: 'bh/gaia-bh3', name: 'Gaia BH3', kind: 'black_hole', subtype: 'stellar',
    ra: 294.82917, dec: 14.93167, distLy: 1926, massSun: 32.7, companion: 'metal-poor giant, 11.6-year orbit',
    description: 'At 33 solar masses, the most massive stellar black hole known in the Milky Way, found in 2024; its ancient, metal-poor companion supports the idea that heavy black holes form from metal-poor stars.',
    wiki: 'Gaia BH3', extra: [['Orbital period', '11.6 years']] }),

  // ═════════════════════════ Neutron stars ═════════════════════════
  co({ id: 'ns/crab-pulsar', name: 'Crab Pulsar', altNames: ['PSR B0531+21', 'PSR J0534+2200'], kind: 'neutron_star', subtype: 'pulsar',
    ra: 83.63321, dec: 22.01447, distLy: 6500, massSun: 1.4, periodMs: 33.7, radiusKm: 12, host: 'neb/m1',
    description: 'The collapsed core of the star that exploded in 1054 AD, spinning 30 times a second and pulsing from radio to gamma rays. Its spin-down energy lights up the entire Crab Nebula.',
    wiki: 'Crab Pulsar', extra: [['Born', 'SN 1054']] }),
  co({ id: 'ns/vela-pulsar', name: 'Vela Pulsar', altNames: ['PSR B0833−45', 'PSR J0835−4510'], kind: 'neutron_star', subtype: 'pulsar',
    ra: 128.83604, dec: -45.17644, distLy: 959, massSun: 1.4, periodMs: 89.3, radiusKm: 12, host: 'neb/vela-snr',
    description: 'A young pulsar spinning 11 times a second at the heart of the Vela supernova remnant, the brightest persistent gamma-ray source in the sky and famous for its sudden spin-up "glitches".',
    wiki: 'Vela Pulsar', extra: [['Age', '≈11,000 years']] }),
  co({ id: 'ns/geminga', name: 'Geminga', altNames: ['PSR J0633+1746'], kind: 'neutron_star', subtype: 'pulsar',
    ra: 98.47563, dec: 17.77025, distLy: 800, massSun: 1.4, periodMs: 237, radiusKm: 12,
    description: 'A nearby radio-quiet pulsar discovered as a mysterious gamma-ray source; its name means "it\'s not there" in Milanese. A vast halo of TeV gamma rays surrounds it.',
    wiki: 'Geminga', extra: [['Age', '≈300,000 years']] }),
  co({ id: 'ns/psr-b1257', name: 'PSR B1257+12', altNames: ['Lich', 'PSR J1300+1240'], kind: 'neutron_star', subtype: 'pulsar',
    ra: 195.01492, dec: 12.68236, distLy: 2300, massSun: 1.4, periodMs: 6.22, radiusKm: 12, companion: 'three planets (Draugr, Poltergeist, Phobetor)',
    description: 'Host of the first confirmed exoplanets, discovered by Wolszczan and Frail in 1992 — three rocky worlds bathed in deadly pulsar radiation, found through tiny delays in the millisecond pulses.',
    wiki: 'PSR B1257+12', extra: [['Planets discovered', '1992']] }),
  co({ id: 'ns/psr-j0437', name: 'PSR J0437−4715', kind: 'neutron_star', subtype: 'pulsar',
    ra: 69.31625, dec: -47.2525, distLy: 512, massSun: 1.44, periodMs: 5.757, radiusKm: 11.4, companion: 'helium white dwarf (5.7-day orbit)',
    description: 'The nearest and brightest millisecond pulsar, so stable it rivals atomic clocks; NICER measured its radius at about 11.4 km.',
    wiki: 'PSR J0437−4715' }),
  co({ id: 'ns/hulse-taylor', name: 'Hulse–Taylor Pulsar', altNames: ['PSR B1913+16', 'PSR J1915+1606', 'Hulse–Taylor binary'], kind: 'neutron_star', subtype: 'pulsar',
    ra: 288.86667, dec: 16.1075, distLy: 21000, massSun: 1.44, periodMs: 59.03, radiusKm: 12, companion: 'neutron star (1.39 M☉), 7.75-h orbit',
    description: 'The first binary pulsar, discovered in 1974; its orbit shrinks exactly as general relativity predicts from gravitational-wave emission — the first indirect detection of gravitational waves (Nobel Prize 1993).',
    wiki: 'Hulse–Taylor pulsar', extra: [['Orbital decay', '≈3.5 m per year']] }),
  co({ id: 'ns/psr-j0952', name: 'PSR J0952−0607', kind: 'neutron_star', subtype: 'pulsar',
    ra: 148.03458, dec: -6.12306, distLy: 20000, massSun: 2.35, periodMs: 1.41, radiusKm: 12, companion: 'ablated "black widow" companion (0.03 M☉)',
    description: 'The heaviest well-measured neutron star at 2.35 solar masses and the fastest-spinning in the Galactic disk, slowly evaporating its tiny companion.',
    wiki: 'PSR J0952–0607' }),
  co({ id: 'ns/psr-j0740', name: 'PSR J0740+6620', kind: 'neutron_star', subtype: 'pulsar',
    ra: 115.19083, dec: 66.34267, distLy: 4600, massSun: 2.08, periodMs: 2.89, radiusKm: 12.4, companion: 'white dwarf',
    description: 'One of the most massive neutron stars measured via the Shapiro delay, a key constraint on how matter behaves at nuclear densities.',
    wiki: 'PSR J0740+6620' }),
  co({ id: 'ns/psr-j1748-2446ad', name: 'PSR J1748−2446ad', kind: 'neutron_star', subtype: 'pulsar',
    ra: 267.02, dec: -24.779, distLy: 18000, massSun: 1.4, periodMs: 1.396, radiusKm: 12, host: 'clu/terzan-5',
    description: 'The fastest-spinning pulsar known, rotating 716 times per second in the globular cluster Terzan 5 — its equator moves at about a quarter of light speed.',
    wiki: 'PSR J1748−2446ad' }),
  co({ id: 'ns/sgr-1806', name: 'SGR 1806−20', kind: 'neutron_star', subtype: 'magnetar',
    ra: 272.16383, dec: -20.41097, distLy: 28000, massSun: 1.4, periodMs: 7560, radiusKm: 12,
    description: 'A magnetar with a field of about 10¹¹ tesla whose giant flare on 27 December 2004 released more energy in a tenth of a second than the Sun does in 100,000 years — measurably disturbing Earth\'s ionosphere from 50,000 light-years.',
    wiki: 'SGR 1806−20', extra: [['Magnetic field', '≈2 × 10¹¹ T'], ['Giant flare', '27 Dec 2004']] }),
  co({ id: 'ns/swift-j1818', name: 'Swift J1818.0−1607', kind: 'neutron_star', subtype: 'magnetar',
    ra: 274.51542, dec: -16.12556, distLy: 15800, massSun: 1.4, periodMs: 1360, radiusKm: 12,
    description: 'The youngest known neutron star, perhaps only 240 years old, and a rare magnetar that also pulses in radio.',
    wiki: 'SWIFT J1818.0−1607', extra: [['Age', '≈240–500 years']] }),
  co({ id: 'ns/rx-j1856', name: 'RX J1856.5−3754', kind: 'neutron_star', subtype: 'pulsar', typeLabel: 'Isolated cooling neutron star',
    ra: 284.14625, dec: -37.90833, distLy: 400, massSun: 1.4, periodMs: 7055, radiusKm: 12,
    description: 'One of the nearest neutron stars and the brightest of the "Magnificent Seven", glowing with residual heat at about 700,000 K; its light is polarised by vacuum birefringence in its intense magnetic field.',
    wiki: 'RX J1856.5−3754', extra: [['Surface temperature', '≈700,000 K']] }),
  co({ id: 'ns/sco-x-1', name: 'Scorpius X-1', altNames: ['Sco X-1', 'V818 Scorpii'], kind: 'neutron_star', subtype: 'pulsar', typeLabel: 'Accreting neutron star (LMXB)',
    ra: 244.97946, dec: -15.64022, distLy: 9000, massSun: 1.4, radiusKm: 12, diskColor: XRB_DISK, companion: 'low-mass subgiant (0.4 M☉)',
    description: 'The first extrasolar X-ray source discovered (1962) and the brightest in the sky after the Sun, a neutron star swallowing gas from a small companion every 19 hours.',
    wiki: 'Scorpius X-1', extra: [['Orbital period', '18.9 h']] }),
  co({ id: 'ns/her-x-1', name: 'Hercules X-1', altNames: ['Her X-1', '4U 1656+35'], kind: 'neutron_star', subtype: 'pulsar', typeLabel: 'Accreting X-ray pulsar',
    ra: 254.45754, dec: 35.34236, distLy: 21500, massSun: 1.07, periodMs: 1240, radiusKm: 12, diskColor: XRB_DISK, companion: 'HZ Herculis (A/F star, 2 M☉)',
    description: 'An eclipsing X-ray pulsar whose warped, precessing accretion disk periodically hides it in a 35-day cycle.',
    wiki: 'Hercules X-1', extra: [['Orbital period', '1.7 days']] }),
];
