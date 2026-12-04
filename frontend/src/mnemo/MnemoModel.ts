import * as THREE from 'three';
import { makeHoloMaterial } from '../three/helpers';
import type { MnemoState } from './MnemoUI';

/** Per-state look: eye colour, ring colour, wing energy, eye openness. */
const LOOK: Record<MnemoState, { eye: string; ring: string; flap: number; open: number; bob: number }> = {
  idle: { eye: '#5ff5ff', ring: '#3ff2ff', flap: 1, open: 1, bob: 1 },
  speaking: { eye: '#7ffbff', ring: '#5ff5ff', flap: 1.4, open: 1, bob: 1.2 },
  listening: { eye: '#ff6b81', ring: '#ff4d6d', flap: 0.6, open: 1.25, bob: 0.5 },
  thinking: { eye: '#ffc34d', ring: '#ffb020', flap: 0.8, open: 0.8, bob: 0.6 },
  happy: { eye: '#7dffb0', ring: '#3dffa0', flap: 2, open: 0.35, bob: 1.6 },
  explaining: { eye: '#5ff5ff', ring: '#b46bff', flap: 1.2, open: 1, bob: 1 },
  warning: { eye: '#ffb020', ring: '#ff8a00', flap: 1.6, open: 1.15, bob: 0.8 },
  celebrating: { eye: '#ffe066', ring: '#ffd23f', flap: 4, open: 0.3, bob: 2.5 },
  silent: { eye: '#52708f', ring: '#2a3a55', flap: 0.3, open: 0.25, bob: 0.3 },
};

/**
 * Mnémo, the robotic owl archivist, built procedurally (no owl model was supplied).
 * The hierarchy (body, head, wings, eyes) maps onto a GLB rig if a Blender model is provided later.
 */
export class MnemoModel extends THREE.Group {
  private head = new THREE.Group();
  private wingL = new THREE.Group();
  private wingR = new THREE.Group();
  private eyes: THREE.Mesh[] = [];
  private eyeMat = new THREE.MeshStandardMaterial({ color: '#5ff5ff', emissive: '#5ff5ff', emissiveIntensity: 2.2 });
  private ringMat: THREE.ShaderMaterial;
  private ring: THREE.Mesh;
  private beakLow: THREE.Mesh;
  private sparkles: THREE.Points;
  private state: MnemoState = 'idle';
  private t = 0;
  private pos = new THREE.Vector3();
  private placed = false;
  private eyeColor = new THREE.Color('#5ff5ff');
  private openness = 1;

  constructor() {
    super();
    this.name = 'Mnemo';
    const shell = new THREE.MeshStandardMaterial({ color: '#dfe9f5', metalness: 0.55, roughness: 0.28 });
    const dark = new THREE.MeshStandardMaterial({ color: '#13213f', metalness: 0.7, roughness: 0.35 });
    const gold = new THREE.MeshStandardMaterial({ color: '#ffc34d', metalness: 0.8, roughness: 0.25, emissive: '#5a3a00', emissiveIntensity: 0.4 });

    const body = new THREE.Mesh(new THREE.SphereGeometry(0.2, 28, 20), shell);
    body.scale.set(1, 1.12, 0.92);
    body.castShadow = true;
    this.add(body);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.15, 24, 16), dark);
    belly.scale.set(1, 1.1, 0.7);
    belly.position.set(0, -0.04, 0.09);
    this.add(belly);
    // Feather chevrons on the belly
    const chevronMat = new THREE.MeshBasicMaterial({ color: '#3ff2ff', toneMapped: false });
    for (let i = 0; i < 3; i++) {
      for (const s of [-1, 1]) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.008, 0.004), chevronMat);
        c.position.set(s * 0.025, -0.02 - i * 0.045, 0.196 - i * 0.008);
        c.rotation.z = s * 0.5;
        this.add(c);
      }
    }

    // Head (owls have a big round head merged with the body)
    this.head.position.y = 0.2;
    this.add(this.head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 28, 20), shell);
    skull.scale.set(1.12, 0.95, 0.95);
    skull.castShadow = true;
    this.head.add(skull);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2), dark);
    face.rotation.x = Math.PI / 2;
    face.scale.set(1.15, 0.6, 0.85);
    face.position.set(0, -0.005, 0.07);
    this.head.add(face);
    for (const s of [-1, 1]) {
      const socket = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.012, 8, 28), gold);
      socket.position.set(s * 0.07, 0.01, 0.145);
      this.head.add(socket);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 12), this.eyeMat);
      eye.position.set(s * 0.07, 0.01, 0.135);
      eye.scale.z = 0.6;
      this.head.add(eye);
      this.eyes.push(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), new THREE.MeshBasicMaterial({ color: '#02060f' }));
      pupil.position.set(s * 0.07, 0.01, 0.16);
      eye.attach(pupil);
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 6), shell);
      tuft.position.set(s * 0.12, 0.15, 0.0);
      tuft.rotation.z = -s * 0.5;
      this.head.add(tuft);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), chevronMat);
      tip.position.set(s * 0.15, 0.205, 0);
      this.head.add(tip);
    }
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.06, 6), gold);
    beak.rotation.x = Math.PI / 2 + 0.4;
    beak.position.set(0, -0.04, 0.17);
    this.head.add(beak);
    this.beakLow = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.035, 6), gold);
    this.beakLow.rotation.x = Math.PI / 2 + 1.0;
    this.beakLow.position.set(0, -0.062, 0.158);
    this.head.add(this.beakLow);

    // Wings: pivot at the shoulder
    for (const [s, w] of [
      [-1, this.wingL],
      [1, this.wingR],
    ] as const) {
      w.position.set(s * 0.17, 0.06, -0.01);
      const wing = new THREE.Mesh(new THREE.SphereGeometry(0.12, 18, 12), shell);
      wing.scale.set(0.35, 1.1, 0.75);
      wing.position.set(s * 0.04, -0.1, 0);
      wing.castShadow = true;
      w.add(wing);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.2, 0.06), chevronMat);
      edge.position.set(s * 0.085, -0.12, 0);
      w.add(edge);
      this.add(w);
    }
    for (const s of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, 0.06), gold);
      foot.position.set(s * 0.06, -0.23, 0.04);
      this.add(foot);
    }

    // Status halo
    this.ringMat = makeHoloMaterial('#3ff2ff', 1);
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.008, 6, 48), this.ringMat);
    this.ring.rotation.x = Math.PI / 2;
    this.ring.position.y = 0.42;
    this.add(this.ring);

    // Celebration sparkles
    const n = 40;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.3 + Math.random() * 0.3;
      pos.set([Math.cos(a) * r, Math.random() * 0.6 - 0.1, Math.sin(a) * r], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.sparkles = new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffd23f', size: 0.05, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.add(this.sparkles);
  }

  setState(s: MnemoState): void {
    this.state = s;
  }

  getState(): MnemoState {
    return this.state;
  }

  /**
   * Hover beside the explorer: to the camera's right, above shoulder height, a little ahead,
   * so the owl stays visible without hiding the avatar or the centre of the screen.
   */
  update(dt: number, avatarPos: THREE.Vector3, camera: THREE.Camera, reducedMotion: boolean): void {
    this.t += dt;
    const L = LOOK[this.state];
    const camRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    const camFwd = new THREE.Vector3().subVectors(avatarPos, camera.position).setY(0).normalize();
    const target = avatarPos
      .clone()
      .addScaledVector(camRight, 0.95)
      .addScaledVector(camFwd, 0.35)
      .add(new THREE.Vector3(0, this.state === 'silent' ? 1.75 : 2.05, 0));
    if (!this.placed) {
      this.pos.copy(target);
      this.placed = true;
    }
    this.pos.lerp(target, 1 - Math.exp(-3.2 * dt));
    const bob = reducedMotion ? 0 : Math.sin(this.t * 2.2) * 0.05 * L.bob;
    this.position.set(this.pos.x, this.pos.y + bob, this.pos.z);

    // Face the camera (yaw only), with a curious head tilt.
    const toCam = Math.atan2(camera.position.x - this.position.x, camera.position.z - this.position.z);
    this.rotation.y = THREE.MathUtils.damp(this.rotation.y, toCam, 5, dt);
    const tilt = this.state === 'thinking' ? 0.35 : this.state === 'listening' ? -0.25 : reducedMotion ? 0 : Math.sin(this.t * 0.7) * 0.08;
    this.head.rotation.z = THREE.MathUtils.damp(this.head.rotation.z, tilt, 4, dt);
    this.head.rotation.x = THREE.MathUtils.damp(this.head.rotation.x, this.state === 'thinking' ? -0.25 : 0, 4, dt);

    // Wings
    const flapSpeed = reducedMotion ? 0 : 6 * L.flap;
    const flap = Math.sin(this.t * flapSpeed) * 0.35 * Math.min(1.5, L.flap);
    const raise = this.state === 'explaining' ? 0.9 : this.state === 'celebrating' ? 1.2 : 0;
    this.wingL.rotation.z = -0.15 - flap - raise * 0.3;
    this.wingR.rotation.z = 0.15 + flap + raise;

    // Eyes: colour, openness, blink
    this.eyeColor.lerp(new THREE.Color(L.eye), 1 - Math.exp(-6 * dt));
    this.eyeMat.color.copy(this.eyeColor);
    this.eyeMat.emissive.copy(this.eyeColor);
    this.eyeMat.emissiveIntensity = this.state === 'silent' ? 0.5 : 2.2;
    this.openness = THREE.MathUtils.damp(this.openness, L.open, 8, dt);
    const blink = Math.sin(this.t * 0.9) > 0.995 ? 0.1 : 1;
    for (const e of this.eyes) e.scale.y = Math.max(0.08, this.openness * blink);

    // Beak moves while speaking
    this.beakLow.rotation.x = Math.PI / 2 + 1.0 + (this.state === 'speaking' && !reducedMotion ? Math.abs(Math.sin(this.t * 14)) * 0.5 : 0);

    // Halo
    (this.ringMat.uniforms.uColor.value as THREE.Color).lerp(new THREE.Color(L.ring), 1 - Math.exp(-6 * dt));
    this.ringMat.uniforms.uTime.value = this.t;
    const pulse = this.state === 'listening' || this.state === 'speaking' ? 1 + Math.sin(this.t * 8) * 0.12 : 1;
    this.ring.scale.setScalar(pulse);
    if (!reducedMotion) this.ring.rotation.z += dt * (this.state === 'thinking' ? 4 : 0.5);

    // Celebration: spin and sparkles
    const sm = this.sparkles.material as THREE.PointsMaterial;
    sm.opacity = THREE.MathUtils.damp(sm.opacity, this.state === 'celebrating' ? 1 : 0, 5, dt);
    if (this.state === 'celebrating' && !reducedMotion) {
      this.sparkles.rotation.y += dt * 3;
      this.rotation.y += dt * 6;
    }
  }
}
