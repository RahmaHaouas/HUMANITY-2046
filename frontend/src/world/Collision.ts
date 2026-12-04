import * as THREE from 'three';

/** Collision on the ground plane (XZ). Cheap and predictable: enough for a walkable museum. */
export type Collider =
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'box'; minX: number; maxX: number; minZ: number; maxZ: number };

export type Bounds = { kind: 'circle'; r: number } | { kind: 'rect'; halfX: number; halfZ: number };

export class CollisionWorld {
  colliders: Collider[] = [];
  constructor(public bounds: Bounds) {}

  add(c: Collider): void {
    this.colliders.push(c);
  }

  /** Push a circle of radius `r` at `p` out of every collider and back inside the bounds. Mutates p. */
  resolve(p: THREE.Vector3, r: number): void {
    for (let iter = 0; iter < 2; iter++) {
      for (const c of this.colliders) {
        if (c.kind === 'circle') {
          const dx = p.x - c.x;
          const dz = p.z - c.z;
          const d = Math.hypot(dx, dz);
          const min = c.r + r;
          if (d < min) {
            const nx = d > 1e-5 ? dx / d : 1;
            const nz = d > 1e-5 ? dz / d : 0;
            p.x = c.x + nx * min;
            p.z = c.z + nz * min;
          }
        } else {
          const cx = Math.max(c.minX, Math.min(p.x, c.maxX));
          const cz = Math.max(c.minZ, Math.min(p.z, c.maxZ));
          const dx = p.x - cx;
          const dz = p.z - cz;
          const d = Math.hypot(dx, dz);
          if (d < r) {
            if (d > 1e-5) {
              p.x = cx + (dx / d) * r;
              p.z = cz + (dz / d) * r;
            } else {
              // Centre inside the box: exit through the nearest face.
              const exits = [
                { v: p.x - c.minX + r, ax: 'x', s: -1 },
                { v: c.maxX - p.x + r, ax: 'x', s: 1 },
                { v: p.z - c.minZ + r, ax: 'z', s: -1 },
                { v: c.maxZ - p.z + r, ax: 'z', s: 1 },
              ].sort((a, b) => a.v - b.v)[0];
              if (exits.ax === 'x') p.x = exits.s < 0 ? c.minX - r : c.maxX + r;
              else p.z = exits.s < 0 ? c.minZ - r : c.maxZ + r;
            }
          }
        }
      }
      const b = this.bounds;
      if (b.kind === 'circle') {
        const d = Math.hypot(p.x, p.z);
        const max = b.r - r;
        if (d > max) {
          p.x *= max / d;
          p.z *= max / d;
        }
      } else {
        p.x = Math.max(-b.halfX + r, Math.min(b.halfX - r, p.x));
        p.z = Math.max(-b.halfZ + r, Math.min(b.halfZ - r, p.z));
      }
    }
  }

  /** Max camera distance from `from` along `dir` before leaving the walkable bounds (simple camera collision). */
  maxDistance(from: THREE.Vector3, dir: THREE.Vector3, wanted: number, margin = 0.6): number {
    const b = this.bounds;
    let t = wanted;
    for (let s = 0.5; s <= wanted; s += 0.25) {
      const x = from.x + dir.x * s;
      const z = from.z + dir.z * s;
      const out =
        b.kind === 'circle'
          ? Math.hypot(x, z) > b.r - margin
          : Math.abs(x) > b.halfX - margin || Math.abs(z) > b.halfZ - margin;
      if (out) {
        t = Math.max(1.2, s - 0.25);
        break;
      }
    }
    return t;
  }
}
