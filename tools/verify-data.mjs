#!/usr/bin/env node
// Sanity-check built data. Usage: node tools/verify-data.mjs [public/data]
import fs from 'node:fs';
import path from 'node:path';
import { raDecToWorld, LY_PER_PC } from '../src/core/frames.js';

const DIR = path.resolve(process.argv[2] || 'public/data');
const buf = fs.readFileSync(path.join(DIR, 'stars.bin'));
const f = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
const meta = JSON.parse(fs.readFileSync(path.join(DIR, 'stars-meta.json'), 'utf8'));
const n = f.length / 8;
let ok = true;
const check = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); if (!cond) ok = false; };

check(Number.isInteger(n) && n === meta.count && meta.spect.length === n, `star count ${n} (meta.count ${meta.count}, spect ${meta.spect.length})`);
console.log(`named entries: ${meta.names.length}`);

const nameOf = new Map(meta.names.map((e) => [e[0], e]));
function star(i) {
  const o = i * 8;
  return { i, x: f[o], y: f[o + 1], z: f[o + 2], absMag: f[o + 3], ci: f[o + 4], r: f[o + 5], t: f[o + 6], hip: f[o + 7], spect: meta.spect[i], name: nameOf.get(i) };
}
const byHip = (h) => { for (let i = 0; i < n; i++) if (f[i * 8 + 7] === h) return star(i); return null; };

let nanCount = 0, minR = Infinity, maxR = 0, maxD = 0;
for (let i = 0; i < n; i++) {
  for (let k = 0; k < 8; k++) if (!Number.isFinite(f[i * 8 + k])) nanCount++;
  const r = f[i * 8 + 5]; minR = Math.min(minR, r); maxR = Math.max(maxR, r);
  maxD = Math.max(maxD, Math.hypot(f[i * 8], f[i * 8 + 1], f[i * 8 + 2]));
}
check(nanCount === 0, `no NaN/Inf values (${nanCount})`);
console.log(`radiusSun range ${minR.toFixed(4)}..${maxR.toFixed(1)}, max distance ${maxD.toFixed(0)} ly`);

const s = byHip(32349);
check(!!s, 'Sirius (HIP 32349) present');
if (s) {
  const d = Math.hypot(s.x, s.y, s.z);
  const exp = raDecToWorld(101.287, -16.716, d);
  const sep = Math.hypot(s.x - exp[0], s.y - exp[1], s.z - exp[2]);
  console.log('Sirius:', JSON.stringify({ ...s, distLy: +d.toFixed(3) }));
  check(Math.abs(d - 8.6) < 0.1, `Sirius distance ${d.toFixed(3)} ly ~ 8.6`);
  check(Math.abs(s.absMag - 1.45) < 0.1, `Sirius absMag ${s.absMag.toFixed(3)} ~ 1.4`);
  check(sep < 0.01, `Sirius position vs raDecToWorld(101.287,-16.716,${d.toFixed(2)}): offset ${sep.toFixed(5)} ly`);
  check(s.r > 1.4 && s.r < 2.2, `Sirius radius ${s.r.toFixed(2)} Rsun (actual 1.71)`);
}
for (const [label, hip, expLy] of [['Betelgeuse', 27989, 548], ['Vega', 91262, 25], ['Proxima Cen', 70890, 4.24]]) {
  const t = byHip(hip);
  if (t) console.log(`${label}: d=${Math.hypot(t.x, t.y, t.z).toFixed(2)} ly (ref ~${expLy}) absMag=${t.absMag.toFixed(2)} T=${t.t.toFixed(0)} R=${t.r.toFixed(3)} ${JSON.stringify(t.name)}`);
}
const sun = meta.names.find((e) => e[1] === 'Sol');
check(!sun, 'Sun excluded');

const exo = JSON.parse(fs.readFileSync(path.join(DIR, 'exoplanets.json'), 'utf8'));
const planets = exo.reduce((a, h) => a + h.planets.length, 0);
console.log(`exoplanets: ${exo.length} hosts, ${planets} planets`);
const trap = exo.find((h) => h.host === 'TRAPPIST-1');
if (trap) console.log('TRAPPIST-1:', trap.distPc, 'pc,', trap.planets.map((p) => `${p.letter}:${p.a_au}AU`).join(' '));
const pc = exo.find((h) => h.host === 'Proxima Cen');
if (pc) console.log('Proxima Cen host:', JSON.stringify({ ...pc, planets: pc.planets.length }), `(${(pc.distPc * LY_PER_PC).toFixed(2)} ly)`);
console.log(ok ? 'ALL CHECKS PASSED' : 'SOME CHECKS FAILED');
process.exit(ok ? 0 : 1);
