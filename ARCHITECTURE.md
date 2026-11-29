# Cosmos Explorer — architecture & module contracts

Browser universe simulator (SpaceEngine/Celestia-like). three.js r187, `WebGPURenderer` (falls back to WebGL2 automatically), TSL shaders, Vite.
Run: `npm run dev` → http://localhost:5173 . Test pages: http://localhost:5173/tests/<name>.html

## Hard rules for all code
- Import three as `import * as THREE from 'three/webgpu'` and TSL from `'three/tsl'` (e.g. `import { Fn, uniform, vec3, ... } from 'three/tsl'`). Addons: `'three/addons/...'`.
- **No GLSL / ShaderMaterial / onBeforeCompile.** All custom shading is TSL node materials (`MeshBasicNodeMaterial`, `MeshStandardNodeMaterial`, `SpriteNodeMaterial`, `PointsNodeMaterial`, `LineBasicNodeMaterial`, ...).
- Large-sized point sprites: WebGPU points are 1px, so use instanced sprites:
  `const s = new THREE.Sprite(new THREE.PointsNodeMaterial({ positionNode: instancedBufferAttribute(attr), sizeNode, colorNode, opacityNode, sizeAttenuation: false })); s.count = N;`
  (`instancedBufferAttribute`, `instancedArray` from 'three/tsl'). Set `frustumCulled = false` on big clouds.
- Glow / stars / galaxies / nebulae: `blending: THREE.AdditiveBlending, depthWrite: false, transparent: true`. Output HDR colours (values > 1 bloom). Bloom + ACES tone mapping are applied by the engine at the end — don't add your own bloom.
- Logarithmic depth buffer is ON. Don't touch renderer settings, tone mapping, or the camera projection.
- Everything must be beautiful: vivid, colourful, elegant, but physically motivated.
- Keep frame time low: no per-frame allocations in hot loops, reuse Vector3s, update GPU buffers only when data changes.

## Units, frames, precision (see `src/core/frames.js`, `src/core/upos.js`)
- **World frame** = ecliptic J2000, Y-up: `world.x` = vernal equinox, `world.y` = ecliptic north, `world.z` = −ecliptic Y. Sun at the universe origin.
  Helpers: `raDecToWorld(raDeg, decDeg, dist)`, `equatorialToWorld`, `eclipticToWorld`, `galacticToWorld(l,b,d)`, `galacticXYZToWorld`, `supergalacticToWorld(sgl,sgb,d)`, `supergalacticXYZToWorld`, constants `KM_PER_LY`, `KM_PER_AU`, `LY_PER_PC`, `R_SUN_KM`, `GALACTIC_CENTER_LY`, `GALACTIC_NORTH`, `bvToTeff`, `teffToRGB`, `apparentMag`, `keplerToCartesian`, `solveKepler`.
- **UPos** = `{ ly: Vector3 (light-years, f64), km: Vector3 (km offset, f64) }`. Point = ly·KM_PER_LY + km. Objects in one star system share that system's `ly` anchor exactly and use `km` for the local offset. `a.subToKm(b, out)`, `a.subToLy(b,out)`, `rebase`, `fold`.
- **Scene units are kilometres relative to the camera.** The three.js camera always stays at (0,0,0); only its rotation changes. Each frame, every module sets `obj.position` from `engine.relKm(upos, tmp)` (f64 on CPU → f32 matrix). For instanced clouds whose instances are stored in ly relative to some origin O: set `mesh.position = engine.relKm(O)` and put `instancePos_ly * KM_PER_LY` in the shader (or scale the mesh by KM_PER_LY). Choose origins near where the user will be, so f32 precision holds.
- f32 caveat: clouds positioned far from their origin jitter at close range. Anything the camera gets very close to (star you are visiting, planets, moons) is drawn as its own Object3D positioned on the CPU.

## Engine (`src/core/engine.js`)
```
engine.scene, engine.camera (PerspectiveCamera at origin), engine.renderer, engine.backend ('WebGPU'|'WebGL2')
engine.cam          UPos of the camera (owned by navigation)
engine.relKm(upos, out) -> Vector3 camera-relative km
engine.addModule(m)  m.update(ctx) every frame, optional m.postRender(ctx)
engine.addPostEffect(order, (inputColorNode, { scenePass, engine }) => outputColorNode)  // before engine.start()
engine.settings      Settings store: get/set/toggle/on(key, fn). Keys: labels, orbitsPlanets, orbitsMoons, orbitsDwarf,
                     orbitGalactic, belts, oortCloud, starBrightness, galaxyBrightness, bloom, lensing, procedural, exposure
engine.events        Emitter: on/off/emit. Events: 'select'(body|null), 'goto:start'(body), 'goto:end'(body),
                     'system:enter'(starBody), 'system:exit'(starBody), 'body:add', 'body:remove', 'resize', 'loading'(text, fraction)
engine.time          SimTime { jd, scale (sim s per real s), paused, setNow(), date }
engine.registry      see below
engine.select(body)  sets engine.selected + emits 'select'
engine.nav           navigation API (see below), set by main.js
ctx (per frame) = { engine, dt, simDt, jd, camera, cam, pixelAngle (rad per CSS pixel), width, height, frame }
```

## Bodies & registry (`src/core/registry.js`)
`makeBody({...})` fields: `id` (stable, e.g. `sol/earth`, `hip/32349`, `gal/m31`, `proc/<seed>`), `name`, `kind`
(`star, planet, dwarf_planet, moon, asteroid, comet, galaxy, black_hole, neutron_star, white_dwarf, nebula, cluster, galaxy_group, supercluster, structure`),
`upos`, `radiusKm`, `parentId`, `real` (documented vs procedural), `wiki` (Wikipedia title or null), `description`, `facts` ([[label, value]]),
`color`, `labelPriority` 0..10, `showLabel`, `viewDistanceKm`, `seed`, `star` ({teffK, radiusSun, lumSun, massSun, spect, absMag, ci, exoplanets}), `data`.
`data.pickable === false` / `data.proximity === false` opt out of picking / speed-proximity.

Registry: `add(body)`, `remove(body|id)`, `get(id)`, `resolve(id)` (async), `search(q, limit)`, `pick(ctx, ndcX, ndcY)`, `nearestKm(ctx)`, plus providers for things too numerous to register as Bodies (100k stars, 100k galaxies):
- `addPickProvider({ pick(ray, ctx) -> { body, px } | null })`. `ray = { dir: world unit Vector3 (from camera), cam: UPos, pixelAngle }`, `px` = angular miss in pixels. Create the Body on demand.
- `addSearchProvider({ search(normalizedQuery, limit) -> [{ id, name, kind, subtitle, score?, resolve: () => Body | Promise<Body> }] })`
- `addLabelProvider({ labels(ctx) -> [{ id, text, upos, kind, priority, color }] })`. Return only what's worth labelling now (bright/near/on screen), at most ~150.
- `addProximityProvider({ nearestKm(ctx) -> km })`. Navigation uses it to scale flight speed.
- `addResolver({ resolve(id) -> Body | null })`

## Navigation API (`engine.nav`, owned by main/nav)
`goTo(body, opts)`, `goHome()` (Earth), `stop()`, `lookAt(body)`, `levels` ([{id, name}] zoom-out ladder: planet, system, neighborhood, galaxy, localGroup, virgo, laniakea), `zoomOut()` (next level up), `zoomTo(levelId)`, read-only `speedKmS`, `nearestKm`, `locationName`, `autopilot` (bool). Controls: WASD move, R/F up/down, Q/E roll, mouse-drag look, Shift = boost, Ctrl = slow, wheel = speed multiplier, G = go to selected, H = home, Space = stop.

## Shared procedural
- `src/procedural/rng.js` — `RNG(seed)`: next, range, int, chance, pick, normal, logRange, poisson, unitVector; `hashInts(...)`, `hashString(s)`.
- `src/procedural/galaxyModel.js` — `MILKY_WAY` params, `SUN_IN_MW_LOCAL`, `mwLocalToWorld`, `milkyWayFrame()`, `makeGalaxyFrame(center, normal, major)`, `frameFromSky(centerWorld, incl, pa, ra, dec, raDecToWorld)`, `densityAt(params, x,y,z)` (stars/ly³), `sampleGalaxyPoint(params, rng)` → [x,y,z,pop].

## Data formats
### Binary/JSON (produced by tools/, served from /data)
- `/data/stars.bin` — little-endian Float32, 8 floats per star: `x, y, z` (WORLD frame, ly, Sun at origin), `absMag`, `ci` (B−V, 0.65 if unknown), `radiusSun` (estimated if unknown), `teffK`, `hip` (0 if none). The Sun is NOT included.
- `/data/stars-meta.json` — `{ count, spect: string[count], names: [[index, proper|null, bayerFlam|null, con|null, hd|null, gl|null], ...] }` (only stars with any designation; `bayerFlam` like "Alp CMa" expanded to "α CMa" style is nice).
- `/data/exoplanets.json` — `[{ host, ra, dec, distPc, hip|null, hd|null, gaia|null, st_teff, st_rad, st_mass, st_spectype, st_lum (log10 Lsun), planets: [{ name, letter, a_au, e, incl, per_d, rade (Earth radii), masse (Earth masses), eqt (K), disc_year, disc_method }] }]`
- `/textures/<key>.jpg|png` — Solar System Scope 2k textures (CC BY 4.0): sun, mercury, venus_surface, venus_atmosphere, earth_day, earth_night, earth_clouds, moon, mars, jupiter, saturn, saturn_ring (png with alpha), uranus, neptune, ceres, eris, haumea, makemake (and whatever else exists). `/textures/manifest.json` lists the keys actually present.

### JS catalogs (`src/data/*.js`, ES modules, plain data)
- `solarSystem.js`: `export const SUN = { id:'sol/sun', name, radiusKm, massKg, teffK, lumSun, rotationPeriodH, axialTiltDeg, description, wiki, facts }`
  `export const BODIES = [{ id, name, kind ('planet'|'dwarf_planet'|'moon'|'comet'|'asteroid'), parent (id), radiusKm, massKg,
     orbit: { a, aUnit: 'AU'|'km', e, i, node, peri, M0 (deg, at epochJD), epochJD, periodDays, frame: 'ecliptic'|'parentEquator',
              rates?: { a, e, i, node, peri } per Julian century (planets, from JPL approx elements) },
     rotationPeriodH (negative = retrograde), axialTiltDeg, poleRaDeg?, poleDecDeg?,
     render: PLANET_RENDER_SPEC, description, wiki, facts }]`
- `galaxies.js`: `export const GALAXIES = [{ id, name, altNames, ra, dec, distLy, morph, model ('spiral'|'barred'|'lenticular'|'elliptical'|'irregular'|'dwarf_sph'), diameterLy, inclinationDeg, positionAngleDeg, absMag, group, satelliteOf?, arms?, color?, description, wiki, facts }]`. Includes the Milky Way (`id:'gal/milky-way'`, positioned by the galaxy model, not ra/dec).
- `deepSky.js`: `export const DEEP_SKY = [{ id, name, altNames, kind:'nebula'|'cluster', subtype ('emission'|'planetary'|'reflection'|'supernova_remnant'|'dark'|'open'|'globular'), ra, dec, distLy, sizeLy, colors:['#hex',...], description, wiki, facts }]`
- `blackHoles.js`: `export const COMPACT_OBJECTS = [{ id, name, altNames, kind:'black_hole'|'neutron_star', subtype ('stellar'|'intermediate'|'supermassive'|'pulsar'|'magnetar'), ra, dec, distLy, massSun, spin (0..1), companion?, host?, diskColor?, description, wiki, facts }]`
- `structures.js`: `export const STRUCTURES = [{ id, name, kind:'galaxy_group'|'cluster'|'supercluster'|'structure'|'void', ra, dec, distLy, radiusLy, members?, description, wiki, facts }]`
- `famousStars.js`: `export const FAMOUS_STARS = { 'hip:32349': { name, description, wiki, facts? }, 'name:proxima centauri': {...} }` and
  `export const EXTRA_STARS = [{ id, name, ra, dec, distLy, spect, teffK, radiusSun, massSun, lumSun, absMag, description, wiki }]` (notable stars missing from Hipparcos, e.g. TRAPPIST-1).

### PLANET_RENDER_SPEC (consumed by `createPlanet`)
`{ type: 'earthlike'|'ocean'|'rocky'|'desert'|'ice'|'lava'|'volcanic'|'gas_giant'|'hot_jupiter'|'ice_giant'|'moon_rocky'|'moon_icy'|'cratered',
   texture?, nightTexture?, cloudTexture? (keys in /textures), colors?: ['#hex', ...], seed,
   atmosphere?: { color:'#hex', strength (0..2) }, ring?: { innerKm, outerKm, texture?, color:'#hex', opacity },
   clouds?: bool, emissive?: '#hex' (lava/hot glow), oblateness? }`

### System description (procedural + exoplanet systems; same shape as solar BODIES so one builder handles all)
`generateSystem(starBody) -> { planets: [{ id, name, kind:'planet', radiusKm, massKg, orbit:{ a, aUnit:'AU', e, i, node, peri, M0, epochJD, periodDays, frame:'ecliptic' }, rotationPeriodH, axialTiltDeg, render, eqTempK, facts, moons: [ same with aUnit 'km' ] }], belts: [{ innerAU, outerAU, count, kind:'asteroid'|'kuiper' }], real: bool }`

## Module ownership
| Area | Files | Owner |
|---|---|---|
| Core, nav, main, system manager, solar system orbits | `src/core/*`, `src/nav/*`, `src/systems/*`, `src/main.js`, `index.html` | lead |
| Data pipeline | `tools/*`, `public/data/*`, `public/textures/*` | data agent |
| Curated catalogs | `src/data/*` | catalog agent |
| Star/planet close-up rendering | `src/render/starMesh.js`, `src/render/planetMesh.js`, `tests/bodies.*` | bodies agent |
| Galaxies, LSS, nebulae, belts, Oort | `src/render/galaxies.js`, `milkyWay.js`, `largeScale.js`, `deepSky.js`, `belts.js`, `tests/galaxies.*` | galaxy agent |
| Starfield + procedural stars/systems | `src/render/starfield.js`, `src/procedural/starSectors.js`, `systemGen.js`, `names.js`, `tests/stars.*` | stars agent |
| Black holes | `src/render/blackHole.js`, `tests/blackhole.*` | black-hole agent |
| UI | `src/ui/*`, `src/style.css`, `tests/ui.*` | UI agent |

Don't edit files you don't own. If you need something from another area, code against the contract above. For a test page that needs data that doesn't exist yet, put fixtures under `tests/fixtures/<yourname>/`.
Test harness: `tests/harness.js` → `await createHarness({ startLy:[x,y,z], startKm:[x,y,z] })` returns `{ engine, ctx }` with simple fly controls (drag look, WASD, wheel speed) — use it for your test page.
