# Cosmos Explorer

A real-time universe explorer in the browser, in the spirit of SpaceEngine and Celestia. Built with three.js (WebGPU renderer, TSL shaders).

Fly from Earth's orbit to the edge of the Laniakea Supercluster:
- **Real data:** 110k HYG stars, 6,400+ confirmed exoplanets (NASA Exoplanet Archive), the Solar System with major moons, dwarf planets and comets (JPL orbital elements), 170 galaxies including the full Local Group, 80+ nebulae and clusters, black holes and neutron stars, superclusters and voids.
- **Procedural universe:** deterministic stars inside any galaxy, full planetary systems for every star you visit, and a 150k-galaxy cosmic web.
- **Rendering:** gravitational lensing of black holes (geodesic ray marching) with Doppler-beamed accretion disks, animated stellar surfaces, atmospheres, rings, a particle Milky Way, volumetric-looking nebulae, the Oort cloud.

## Controls
| Key | Action |
|---|---|
| W A S D | Move · R / F up/down · Q / E roll |
| Mouse drag | Look around (right-drag orbits the selected object) |
| Shift / Ctrl | Boost / slow · mouse wheel sets speed |
| Click / double-click | Select / fly to |
| G · H · Space | Go to selected · home (Earth) · stop |
| Z | Zoom out a scale level · `/` search · L labels · O orbits · T pause time · ? help |

Best in a WebGPU browser (Chrome, Edge). Falls back to WebGL2 elsewhere.

## Develop
```
npm install
npm run dev      # http://localhost:5173
npm run build
```
Architecture and module contracts: [ARCHITECTURE.md](ARCHITECTURE.md). Data pipeline: `tools/build-data.mjs`.

## Credits
Stars: [HYG Database](https://github.com/astronexus/HYG-Database) (CC BY-SA 4.0) · Exoplanets: [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/) · Planet textures: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0).
