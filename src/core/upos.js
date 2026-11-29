import { Vector3 } from 'three/webgpu';
import { KM_PER_LY } from './frames.js';

/**
 * Universe position = ly (Float64 anchor, light-years, world frame) + km (Float64 local offset, km).
 * Objects inside a star system share the system's ly anchor EXACTLY and store their offset in km,
 * so differences between them are computed without precision loss.
 */
export class UPos {
  constructor(ly = new Vector3(), km = new Vector3()) { this.ly = ly; this.km = km; }
  static ly(x, y, z) { return new UPos(new Vector3(x, y, z), new Vector3()); }
  set(lyX, lyY, lyZ, kmX = 0, kmY = 0, kmZ = 0) { this.ly.set(lyX, lyY, lyZ); this.km.set(kmX, kmY, kmZ); return this; }
  copy(o) { this.ly.copy(o.ly); this.km.copy(o.km); return this; }
  clone() { return new UPos(this.ly.clone(), this.km.clone()); }
  /** out = this - other, in km (Vector3, f64 on CPU). */
  subToKm(o, out = new Vector3()) {
    return out.set(
      (this.ly.x - o.ly.x) * KM_PER_LY + (this.km.x - o.km.x),
      (this.ly.y - o.ly.y) * KM_PER_LY + (this.km.y - o.km.y),
      (this.ly.z - o.ly.z) * KM_PER_LY + (this.km.z - o.km.z));
  }
  /** out = this - other, in ly. */
  subToLy(o, out = new Vector3()) {
    return out.set(
      (this.ly.x - o.ly.x) + (this.km.x - o.km.x) / KM_PER_LY,
      (this.ly.y - o.ly.y) + (this.km.y - o.km.y) / KM_PER_LY,
      (this.ly.z - o.ly.z) + (this.km.z - o.km.z) / KM_PER_LY);
  }
  distanceKm(o) { return this.subToKm(o, _t).length(); }
  distanceLy(o) { return this.subToLy(o, _t).length(); }
  /** Absolute position in ly (approximate for far anchors). */
  toLy(out = new Vector3()) { return out.copy(this.km).multiplyScalar(1 / KM_PER_LY).add(this.ly); }
  addKm(v) { this.km.add(v); return this; }
  addScaledKm(v, s) { this.km.addScaledVector(v, s); return this; }
  /** Keep the same point but use newLy (Vector3) as anchor. */
  rebase(newLy) {
    this.km.x += (this.ly.x - newLy.x) * KM_PER_LY;
    this.km.y += (this.ly.y - newLy.y) * KM_PER_LY;
    this.km.z += (this.ly.z - newLy.z) * KM_PER_LY;
    this.ly.copy(newLy); return this;
  }
  /** Fold km offset into the ly anchor (use in interstellar space only). */
  fold() { this.ly.addScaledVector(this.km, 1 / KM_PER_LY); this.km.set(0, 0, 0); return this; }
}
const _t = new Vector3();
