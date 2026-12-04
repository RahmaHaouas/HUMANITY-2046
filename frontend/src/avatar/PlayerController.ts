import * as THREE from 'three';
import type { Input } from '../core/Input';
import type { CollisionWorld } from '../world/Collision';
import type { Avatar } from './Avatar';

const WALK_SPEED = 2.6;
const RUN_SPEED = 5.6;
const ACCEL = 14;
const TURN_RATE = 12;
const GRAVITY = 22;
const JUMP_SPEED = 7.2;
export const PLAYER_RADIUS = 0.32;

/** Third-person character movement: camera-relative WASD, run, jump, collisions. */
export class PlayerController {
  readonly velocity = new THREE.Vector3();
  private vy = 0;
  private grounded = true;
  private facing = 0;
  /** Set by the camera every frame: movement is relative to where the camera looks. */
  cameraYaw = 0;
  world: CollisionWorld | null = null;
  enabled = true;

  constructor(
    readonly avatar: Avatar,
    private input: Input,
  ) {
    input.on('Space', () => this.jump());
  }

  get position(): THREE.Vector3 {
    return this.avatar.position;
  }

  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  teleport(x: number, z: number, facing: number): void {
    this.avatar.position.set(x, 0, z);
    this.velocity.set(0, 0, 0);
    this.vy = 0;
    this.grounded = true;
    this.facing = facing;
    this.avatar.rotation.y = facing;
  }

  getFacing(): number {
    return this.facing;
  }

  jump(): void {
    if (!this.enabled || !this.grounded) return;
    this.vy = JUMP_SPEED;
    this.grounded = false;
  }

  update(dt: number, reducedMotion: boolean): void {
    const { x, y } = this.enabled ? this.input.axes() : { x: 0, y: 0 };
    const running = this.input.isDown('ShiftLeft') || this.input.isDown('ShiftRight');
    const len = Math.hypot(x, y);
    const desired = new THREE.Vector3();
    if (len > 0.01) {
      // Camera forward on the ground plane (camera looks toward -Z at yaw 0).
      const fx = -Math.sin(this.cameraYaw);
      const fz = -Math.cos(this.cameraYaw);
      const rx = -fz;
      const rz = fx;
      const nx = (fx * y + rx * x) / Math.max(1, len);
      const nz = (fz * y + rz * x) / Math.max(1, len);
      const max = (running ? RUN_SPEED : WALK_SPEED) * this.avatarGait();
      desired.set(nx * max, 0, nz * max);
    }
    const k = 1 - Math.exp(-ACCEL * dt);
    this.velocity.x += (desired.x - this.velocity.x) * k;
    this.velocity.z += (desired.z - this.velocity.z) * k;

    const p = this.avatar.position;
    p.x += this.velocity.x * dt;
    p.z += this.velocity.z * dt;

    // Vertical motion
    this.vy -= GRAVITY * dt;
    p.y += this.vy * dt;
    if (p.y <= 0) {
      p.y = 0;
      this.vy = 0;
      this.grounded = true;
    }

    this.world?.resolve(p, PLAYER_RADIUS);

    // Face the direction of travel.
    if (this.speed > 0.15) {
      const target = Math.atan2(this.velocity.x, this.velocity.z);
      let d = target - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * (1 - Math.exp(-TURN_RATE * dt));
      this.avatar.rotation.y = this.facing;
    }

    this.avatar.update(dt, this.speed, this.grounded, this.vy, reducedMotion);
  }

  /** Older explorers walk slightly slower (but never frustratingly so). */
  private avatarGait(): number {
    return 0.85 + 0.15 * this.avatar.getLook().gaitSpeed;
  }
}
