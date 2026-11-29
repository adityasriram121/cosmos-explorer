// Per-kind presentation: colour, label, icon key (see icons.js).
const K = {
  star:          { label: 'Star',            color: '#ffd68a', icon: 'star' },
  planet:        { label: 'Planet',          color: '#7cc8ff', icon: 'planet' },
  dwarf_planet:  { label: 'Dwarf planet',    color: '#b7a8ff', icon: 'planet' },
  moon:          { label: 'Moon',            color: '#cfd6e2', icon: 'moon' },
  asteroid:      { label: 'Asteroid',        color: '#c2ae92', icon: 'rock' },
  comet:         { label: 'Comet',           color: '#7ff3e2', icon: 'comet' },
  galaxy:        { label: 'Galaxy',          color: '#d3a6ff', icon: 'galaxy' },
  black_hole:    { label: 'Black hole',      color: '#ff9a66', icon: 'hole' },
  neutron_star:  { label: 'Neutron star',    color: '#8fc0ff', icon: 'pulsar' },
  white_dwarf:   { label: 'White dwarf',     color: '#eef4ff', icon: 'star' },
  nebula:        { label: 'Nebula',          color: '#ff86c4', icon: 'nebula' },
  cluster:       { label: 'Cluster',         color: '#ffe48f', icon: 'cluster' },
  galaxy_group:  { label: 'Galaxy group',    color: '#a9b8ff', icon: 'cluster' },
  supercluster:  { label: 'Supercluster',    color: '#93abff', icon: 'web' },
  structure:     { label: 'Structure',       color: '#9fd8ff', icon: 'web' },
  void:          { label: 'Void',            color: '#8890a8', icon: 'ring' },
  exoplanet:     { label: 'Exoplanet',       color: '#7cc8ff', icon: 'planet' },
  system:        { label: 'Star system',     color: '#ffd68a', icon: 'star' },
};
const DEFAULT = { label: 'Object', color: '#bcd4ff', icon: 'ring' };

export function kindInfo(kind) {
  return K[kind] || { ...DEFAULT, label: kind ? String(kind).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()) : DEFAULT.label };
}
export function kindColor(kind) { return (K[kind] || DEFAULT).color; }
