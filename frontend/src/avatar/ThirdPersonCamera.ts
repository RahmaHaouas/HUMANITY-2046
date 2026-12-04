import * as THREE from 'three';
import type { Input } from '../core/Input';
import type { CollisionWorld } from '../world/Collision';

/** Smoothed third-person orbit camera that follows a target and avoids leaving the room. */
export class ThirdPersonCamera {
  yaw = 0;
  pitch = 0.22;
  distance = 5.2;
  private minDist = 2.2;
  private maxDist = 9;
  private current = new THREE.Vector3();
  private lookAt = new THREE.Vector3();
  private initialised = false;
  world: CollisionWorld | null = null;
  sensitivity = 1;
  invertY = false;
  /** When set, the camera glides toward this framing instead of following the avatar (cinematics). */
  override: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private input: Input,
  ) {}

  snap(target: THREE.Vector3, yaw: number): void {
    this.yaw = yaw;
    this.initialised = false;
    this.update(1, target, 0);
  }

  update(dt: number, target: THREE.Vector3, playerSpeed: number): void {
    const { dx, dy, wheel } = this.input.consumeMouse();
    const s = 0.0025 * this.sensitivity;
    this.yaw -= dx * s;
    this.pitch += (this.invertY ? -dy : dy) * s;
    this.pitch = THREE.MathUtils.clamp(this.pitch, -0.25, 1.15);
    this.distance = THREE.MathUtils.clamp(this.distance + wheel * 0.45, this.minDist, this.maxDist);

    const focus = new THREE.Vector3(target.x, target.y + 1.55, target.z);
    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    let dist = this.distance + Math.min(playerSpeed, 6) * 0.08;
    if (this.world) {
      const flat = new THREE.Vector3(dir.x, 0, dir.z).normalize();
      const horizontal = dist * Math.cos(this.pitch);
      const allowed = this.world.maxDistance(focus, flat, horizontal);
      if (allowed < horizontal) dist = allowed / Math.max(0.2, Math.cos(this.pitch));
    }
    const desired = focus.clone().addScaledVector(dir, dist);
    desired.y = Math.max(0.35, desired.y);

    let wantPos = desired;
    let wantLook = focus;
    if (this.override) {
      wantPos = this.override.position;
      wantLook = this.override.target;
    }

    if (!this.initialised) {
      this.current.copy(wantPos);
      this.lookAt.copy(wantLook);
      this.initialised = true;
    } else {
      const k = 1 - Math.exp(-(this.override ? 2.5 : 10) * dt);
      this.current.lerp(wantPos, k);
      this.lookAt.lerp(wantLook, 1 - Math.exp(-14 * dt));
    }
    this.camera.position.copy(this.current);
    this.camera.lookAt(this.lookAt);
  }
}
