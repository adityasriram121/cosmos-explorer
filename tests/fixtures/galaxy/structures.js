// Test fixture (used only when src/data/structures.js does not exist yet). Approximate values.
const M = 1e6;
const s = (id, name, kind, ra, dec, distLy, radiusLy, extra = {}) => ({ id: `lss/${id}`, name, kind, ra, dec, distLy, radiusLy, altNames: [], description: '', wiki: name, facts: [], ...extra });
export const STRUCTURES = [
  s('local-group', 'Local Group', 'galaxy_group', 10.68, 41.27, 1.2 * M, 5 * M, { members: 80 }),
  s('m81-group', 'M81 Group', 'galaxy_group', 148.9, 69.07, 11.7 * M, 1.2 * M),
  s('sculptor-group', 'Sculptor Group', 'galaxy_group', 11.9, -25.3, 12.7 * M, 1.5 * M),
  s('cena-group', 'Centaurus A/M83 Group', 'galaxy_group', 201.4, -43.0, 13 * M, 1.5 * M),
  s('leo-i-group', 'Leo I Group', 'galaxy_group', 161.7, 11.8, 35 * M, 1.5 * M),
  s('virgo-cluster', 'Virgo Cluster', 'cluster', 187.7, 12.4, 54 * M, 7.5 * M, { members: 1300 }),
  s('fornax-cluster', 'Fornax Cluster', 'cluster', 54.6, -35.45, 62 * M, 3 * M, { members: 58 }),
  s('coma-cluster', 'Coma Cluster', 'cluster', 194.95, 27.98, 321 * M, 10 * M, { altNames: ['Abell 1656'], members: 3000 }),
  s('norma-cluster', 'Norma Cluster', 'cluster', 243.6, -60.9, 222 * M, 6 * M, { altNames: ['Abell 3627', 'Great Attractor'] }),
  s('centaurus-cluster', 'Centaurus Cluster', 'cluster', 192.2, -41.3, 170 * M, 5 * M, { altNames: ['Abell 3526'] }),
  s('hydra-cluster', 'Hydra Cluster', 'cluster', 159.2, -27.5, 158 * M, 5 * M, { altNames: ['Abell 1060'] }),
  s('perseus-cluster', 'Perseus Cluster', 'cluster', 49.95, 41.5, 240 * M, 6 * M, { altNames: ['Abell 426'] }),
  s('virgo-sc', 'Virgo Supercluster', 'supercluster', 187.7, 12.4, 54 * M, 55 * M, { altNames: ['Local Supercluster'] }),
  s('perseus-pisces', 'Perseus–Pisces Supercluster', 'supercluster', 30, 33, 250 * M, 50 * M),
  s('hydra-centaurus', 'Hydra–Centaurus Supercluster', 'supercluster', 180, -40, 160 * M, 60 * M),
  s('shapley', 'Shapley Supercluster', 'supercluster', 202, -31, 650 * M, 100 * M),
  s('hercules-sc', 'Hercules Supercluster', 'supercluster', 241, 17, 500 * M, 50 * M),
  s('coma-sc', 'Coma Supercluster', 'supercluster', 195, 27, 300 * M, 50 * M),
  s('laniakea', 'Laniakea Supercluster', 'supercluster', 243, -60, 250 * M, 260 * M, { altNames: ['Laniakea'] }),
  s('great-attractor', 'Great Attractor', 'structure', 243, -60, 250 * M, 20 * M),
  s('bootes-void', 'Boötes Void', 'void', 218, 46, 700 * M, 165 * M),
  s('local-void', 'Local Void', 'void', 285, 5, 75 * M, 75 * M),
];
