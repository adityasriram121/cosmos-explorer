#!/usr/bin/env node
// Copy validated Solar System Scope textures from a raw download dir into public/textures, write manifest + credits.
// Usage: node tools/install-textures.mjs tools/raw/textures [public/textures]

import fs from 'node:fs';
import path from 'node:path';

const RAW = process.argv[2];
const OUT = path.resolve(process.argv[3] || 'public/textures');
if (!RAW) { console.error('usage: node tools/install-textures.mjs <rawDir> [outDir]'); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

const MAX_BYTES = 15 * 1024 * 1024;
// key -> candidate source files, best first
const MAP = {
  sun: ['2k_sun.jpg'], mercury: ['2k_mercury.jpg'], venus_surface: ['2k_venus_surface.jpg'],
  venus_atmosphere: ['2k_venus_atmosphere.jpg'], earth_day: ['8k_earth_daymap.jpg', '2k_earth_daymap.jpg'],
  earth_night: ['2k_earth_nightmap.jpg'], earth_clouds: ['2k_earth_clouds.jpg'], moon: ['2k_moon.jpg'], mars: ['2k_mars.jpg'],
  jupiter: ['2k_jupiter.jpg'], saturn: ['2k_saturn.jpg'], saturn_ring: ['2k_saturn_ring_alpha.png'], uranus: ['2k_uranus.jpg'],
  neptune: ['2k_neptune.jpg'], ceres: ['2k_ceres_fictional.jpg'], eris: ['2k_eris_fictional.jpg'],
  haumea: ['2k_haumea_fictional.jpg'], makemake: ['2k_makemake_fictional.jpg'],
};

function imageType(file) {
  const fd = fs.openSync(file, 'r');
  const b = Buffer.alloc(8);
  fs.readSync(fd, b, 0, 8, 0);
  fs.closeSync(fd);
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  return null;
}

const manifest = {};
const used = {};
for (const [key, candidates] of Object.entries(MAP)) {
  for (const src of candidates) {
    const p = path.join(RAW, src);
    if (!fs.existsSync(p)) continue;
    const size = fs.statSync(p).size;
    const type = imageType(p);
    if (!type || size < 1024 || size > MAX_BYTES) { console.warn(`skip ${src}: type=${type} size=${size}`); continue; }
    const file = `${key}.${type}`;
    fs.copyFileSync(p, path.join(OUT, file));
    manifest[key] = `/textures/${file}`;
    used[key] = { src, bytes: size };
    break;
  }
  if (!manifest[key]) console.warn(`MISSING texture: ${key}`);
}
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(OUT, 'CREDITS.txt'), [
  'Planetary textures: Solar System Scope (https://www.solarsystemscope.com/textures/)',
  'License: Creative Commons Attribution 4.0 International (CC BY 4.0) - https://creativecommons.org/licenses/by/4.0/',
  'Based on NASA elevation and imagery data. Ceres, Eris, Haumea and Makemake maps are artistic ("fictional") renditions.',
  '',
  'Files (key <- original file name):',
  ...Object.entries(used).map(([k, v]) => `  ${manifest[k].slice(10)} <- ${v.src} (${v.bytes} bytes)`),
  '',
].join('\n'));
console.log(`installed ${Object.keys(manifest).length}/${Object.keys(MAP).length} textures`);
for (const [k, v] of Object.entries(used)) console.log(`  ${k.padEnd(17)} ${v.src} ${v.bytes}`);
