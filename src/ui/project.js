// Camera-relative (km) → screen projection without allocations. The camera sits at the origin.

/**
 * Project a camera-relative world vector `v` (km) to CSS pixels.
 * Writes out.x, out.y (px), out.depth (km along view axis, >0 in front), out.ndcX, out.ndcY.
 * Returns false when behind the camera.
 */
export function projectRel(camera, v, width, height, out) {
  const e = camera.matrixWorldInverse.elements;
  const x = v.x, y = v.y, z = v.z;
  const vx = e[0] * x + e[4] * y + e[8] * z;
  const vy = e[1] * x + e[5] * y + e[9] * z;
  const vz = e[2] * x + e[6] * y + e[10] * z;
  out.vx = vx; out.vy = vy; out.vz = vz;
  const w = -vz;
  out.depth = w;
  if (w <= 0) return false;
  const p = camera.projectionMatrix.elements;
  const nx = (p[0] * vx + p[8] * vz) / w;
  const ny = (p[5] * vy + p[9] * vz) / w;
  out.ndcX = nx; out.ndcY = ny;
  out.x = (nx + 1) * 0.5 * width;
  out.y = (1 - ny) * 0.5 * height;
  return true;
}

/** Pixel radius of a sphere of radius r (km) at distance d (km). */
export function pixelRadius(r, d, pixelAngle) {
  if (!(d > 0)) return 0;
  return Math.asin(Math.min(1, r / d)) / pixelAngle;
}
