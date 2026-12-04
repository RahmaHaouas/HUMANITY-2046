import * as THREE from 'three';
import type { ThemeId } from '../data/types';

/**
 * Procedural, rigged explorer avatar built from primitives.
 *
 * No external model is required. Every visual property that changes with age or theme is a parameter
 * (see `AvatarLook`), so the AvatarEvolutionManager can interpolate between years smoothly.
 * The joint hierarchy mirrors a standard humanoid rig, so a Blender GLB can replace the meshes later
 * while keeping the same animation code.
 */

export type OutfitId = 'explorer' | ThemeId;

/** Every continuously-variable property of the avatar. Interpolated by the evolution manager. */
export interface AvatarLook {
  // Body
  legLength: number; // 1 = adult
  torsoLength: number;
  shoulderWidth: number;
  build: number; // girth
  headScale: number;
  posture: number; // forward spine curvature (rad)
  // Face & hair
  greyHair: number; // 0..1
  hairline: number; // 0 full .. 1 receded
  wrinkles: number; // 0..1
  beard: number; // 0..1 density
  glasses: number; // 0 / 1 (scaled in for a smooth appearance)
  // Equipment
  techLevel: number; // 0 (2006) .. 1 (2046)
  gaitSpeed: number; // animation tempo multiplier
}

export interface AvatarIdentity {
  skinTone: string;
  hairColor: string;
  eyeColor: string;
}

interface OutfitPalette {
  suit: string;
  suit2: string;
  trim: string;
  boots: string;
}

const OUTFIT_PALETTES: Record<OutfitId, OutfitPalette> = {
  explorer: { suit: '#1a2a47', suit2: '#2c3e63', trim: '#3ff2ff', boots: '#121826' },
  health: { suit: '#b9cbd3', suit2: '#6f97a6', trim: '#3cf2c8', boots: '#1c2a30' },
  ai: { suit: '#1b1033', suit2: '#2c1c4f', trim: '#b26bff', boots: '#120a22' },
  energy: { suit: '#2d3b1e', suit2: '#d97a1c', trim: '#c6ff4f', boots: '#2a2014' },
  digital: { suit: '#0b1a35', suit2: '#14284d', trim: '#29c5ff', boots: '#0a1222' },
  space: { suit: '#e8e9ef', suit2: '#ff9a3c', trim: '#ff9a3c', boots: '#9aa0ad' },
  humanity: { suit: '#3a1b2c', suit2: '#5c2a43', trim: '#ff6fa5', boots: '#24121c' },
};

const LEG_T = 0.43;
const LEG_S = 0.43;
const FOOT_H = 0.075;
const ARM_U = 0.29;
const ARM_F = 0.27;

/** A horizontal arc (in the XZ plane) centred on +Z: forehead lines, visors. */
function frontArc(radius: number, tube: number, arc: number): THREE.TorusGeometry {
  const g = new THREE.TorusGeometry(radius, tube, 5, 28, arc);
  g.rotateZ(Math.PI / 2 - arc / 2); // centre the arc on +Y
  g.rotateX(Math.PI / 2); // +Y → +Z, plane becomes horizontal
  return g;
}

function capsule(r: number, len: number, mat: THREE.Material, seg = 10): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, seg), mat);
  m.castShadow = true;
  return m;
}

export class Avatar extends THREE.Group {
  // Joints
  private body = new THREE.Group();
  private hips = new THREE.Group();
  private spine = new THREE.Group();
  private chest = new THREE.Group();
  private neck = new THREE.Group();
  private head = new THREE.Group();
  private shoulderL = new THREE.Group();
  private shoulderR = new THREE.Group();
  private elbowL = new THREE.Group();
  private elbowR = new THREE.Group();
  private hipL = new THREE.Group();
  private hipR = new THREE.Group();
  private kneeL = new THREE.Group();
  private kneeR = new THREE.Group();
  private ankleL = new THREE.Group();
  private ankleR = new THREE.Group();

  // Meshes that are resized by proportions
  private thighs: THREE.Mesh[] = [];
  private shins: THREE.Mesh[] = [];
  private torsoMesh!: THREE.Mesh;
  private pelvisMesh!: THREE.Mesh;

  // Materials
  readonly mats = {
    skin: new THREE.MeshStandardMaterial({ color: '#c99a7b', roughness: 0.65 }),
    hair: new THREE.MeshStandardMaterial({ color: '#3a2618', roughness: 0.8 }),
    suit: new THREE.MeshStandardMaterial({ color: '#1a2a47', roughness: 0.55, metalness: 0.2 }),
    suit2: new THREE.MeshStandardMaterial({ color: '#2c3e63', roughness: 0.45, metalness: 0.35 }),
    trim: new THREE.MeshStandardMaterial({ color: '#3ff2ff', emissive: '#3ff2ff', emissiveIntensity: 1.6, roughness: 0.3 }),
    boots: new THREE.MeshStandardMaterial({ color: '#121826', roughness: 0.6, metalness: 0.3 }),
    eyeWhite: new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.3 }),
    iris: new THREE.MeshStandardMaterial({ color: '#3b5b7a', roughness: 0.2 }),
    wrinkle: new THREE.MeshBasicMaterial({ color: '#5a3a2a', transparent: true, opacity: 0, depthWrite: false }),
    beard: new THREE.MeshStandardMaterial({ color: '#3a2618', roughness: 1, transparent: true, opacity: 0 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#bfefff',
      roughness: 0.05,
      transmission: 0.6,
      transparent: true,
      opacity: 0.35,
      metalness: 0,
    }),
    frame: new THREE.MeshStandardMaterial({ color: '#202833', metalness: 0.8, roughness: 0.3 }),
  };

  private hairCap!: THREE.Mesh;
  private hairBack!: THREE.Mesh;
  private brows: THREE.Mesh[] = [];
  private wrinkleGroup = new THREE.Group();
  private beardMesh!: THREE.Mesh;
  private glassesGroup = new THREE.Group();
  private outfitGroups = new Map<OutfitId, THREE.Group>();
  private techPieces: { mesh: THREE.Object3D; threshold: number }[] = [];
  private outfit: OutfitId = 'explorer';
  private identity: AvatarIdentity = { skinTone: '#c99a7b', hairColor: '#3a2618', eyeColor: '#3b5b7a' };
  private look!: AvatarLook;

  // Animation state
  private phase = 0;
  private time = 0;
  private interactT = 0;
  private airborne = 0;
  private blink = 0;
  private nextBlink = 2;
  private headLook = 0;
  private headLookTarget = 0;
  private nextLook = 3;

  constructor() {
    super();
    this.name = 'Avatar';
    this.buildRig();
    this.buildFace();
    this.buildOutfits();
    this.setLook({
      legLength: 1,
      torsoLength: 1,
      shoulderWidth: 1,
      build: 1,
      headScale: 1,
      posture: 0,
      greyHair: 0,
      hairline: 0,
      wrinkles: 0,
      beard: 0,
      glasses: 0,
      techLevel: 0,
      gaitSpeed: 1,
    });
  }

  // ---------------------------------------------------------------- construction

  private buildRig(): void {
    const { suit, suit2, skin, boots, trim } = this.mats;
    this.add(this.body);
    this.body.add(this.hips);
    this.pelvisMesh = capsule(0.13, 0.12, suit2);
    this.pelvisMesh.rotation.z = Math.PI / 2;
    this.pelvisMesh.scale.set(1, 1.05, 0.8);
    this.hips.add(this.pelvisMesh);

    // Belt
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.018, 6, 24), trim);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.06;
    belt.scale.set(1, 0.78, 1);
    this.hips.add(belt);

    this.hips.add(this.spine);
    this.spine.add(this.chest);
    this.torsoMesh = capsule(0.17, 0.26, suit, 12);
    this.torsoMesh.scale.set(1.12, 1, 0.72);
    this.chest.add(this.torsoMesh);

    // Collar
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.025, 8, 18), suit2);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.27;
    this.chest.add(collar);
    // Chest seam trim
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.3, 0.01), trim);
    seam.position.set(0.05, 0.03, 0.125);
    this.chest.add(seam);

    this.chest.add(this.neck);
    const neckMesh = capsule(0.045, 0.06, skin);
    neckMesh.position.y = 0.04;
    this.neck.add(neckMesh);
    this.neck.add(this.head);

    for (const side of [-1, 1] as const) {
      const shoulder = side < 0 ? this.shoulderL : this.shoulderR;
      const elbow = side < 0 ? this.elbowL : this.elbowR;
      this.chest.add(shoulder);
      const pad = new THREE.Mesh(new THREE.SphereGeometry(0.07, 14, 10), suit2);
      pad.scale.set(1.1, 0.8, 1);
      pad.castShadow = true;
      shoulder.add(pad);
      const upper = capsule(0.05, ARM_U - 0.08, suit);
      upper.position.y = -ARM_U / 2;
      shoulder.add(upper);
      elbow.position.y = -ARM_U;
      shoulder.add(elbow);
      const fore = capsule(0.043, ARM_F - 0.07, suit);
      fore.position.y = -ARM_F / 2;
      elbow.add(fore);
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.011, 6, 16), trim);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -ARM_F + 0.05;
      elbow.add(cuff);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), skin);
      hand.scale.set(0.8, 1.15, 0.6);
      hand.position.y = -ARM_F - 0.02;
      hand.castShadow = true;
      elbow.add(hand);

      const hip = side < 0 ? this.hipL : this.hipR;
      const knee = side < 0 ? this.kneeL : this.kneeR;
      const ankle = side < 0 ? this.ankleL : this.ankleR;
      hip.position.set(side * 0.09, -0.02, 0);
      this.hips.add(hip);
      const thigh = capsule(0.07, LEG_T - 0.1, suit2);
      hip.add(thigh);
      this.thighs.push(thigh);
      hip.add(knee);
      const shin = capsule(0.058, LEG_S - 0.08, suit);
      knee.add(shin);
      this.shins.push(shin);
      const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), suit2);
      kneePad.scale.set(1, 1, 0.6);
      kneePad.position.z = 0.04;
      knee.add(kneePad);
      knee.add(ankle);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.24, 2, 1, 2), boots);
      boot.position.set(0, -0.035, 0.045);
      boot.castShadow = true;
      ankle.add(boot);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.018, 0.245), trim);
      sole.position.set(0, -0.08, 0.045);
      ankle.add(sole);
      const shaft = capsule(0.062, 0.06, boots);
      shaft.position.y = 0.03;
      ankle.add(shaft);
    }
  }

  private buildFace(): void {
    const { skin, hair, eyeWhite, iris, wrinkle, beard, frame, glass } = this.mats;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 28, 22), skin);
    skull.scale.set(0.92, 1.1, 1.0);
    skull.position.y = 0.11;
    skull.castShadow = true;
    this.head.add(skull);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.085, 20, 14), skin);
    jaw.scale.set(1, 0.8, 1.05);
    jaw.position.set(0, 0.055, 0.02);
    this.head.add(jaw);

    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), skin);
      ear.scale.set(0.5, 1, 0.8);
      ear.position.set(s * 0.105, 0.1, 0);
      this.head.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), eyeWhite);
      eye.position.set(s * 0.04, 0.115, 0.095);
      eye.scale.set(1.2, 0.85, 0.6);
      this.head.add(eye);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 10, 8), iris);
      pupil.position.set(s * 0.04, 0.115, 0.106);
      pupil.name = 'pupil';
      this.head.add(pupil);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.01, 0.012), hair);
      brow.position.set(s * 0.042, 0.142, 0.1);
      brow.rotation.z = s * -0.12;
      this.brows.push(brow);
      this.head.add(brow);
      // Crow's feet (aging)
      for (let k = 0; k < 2; k++) {
        const line = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.0025, 0.002), wrinkle);
        line.position.set(s * 0.075, 0.11 + (k - 0.5) * 0.012, 0.082);
        line.rotation.set(0, s * 0.6, s * (k ? 0.35 : -0.35));
        this.wrinkleGroup.add(line);
      }
      // Smile lines
      const smile = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0018, 4, 12, Math.PI / 3), wrinkle);
      smile.position.set(s * 0.032, 0.06, 0.098);
      smile.rotation.set(0, 0, s > 0 ? Math.PI * 0.95 : Math.PI * 1.72);
      this.wrinkleGroup.add(smile);
    }
    // Forehead lines: horizontal arcs hugging the skull surface.
    for (let k = 0; k < 3; k++) {
      const dy = 0.045 + k * 0.012;
      const r = 0.115 * Math.sqrt(1 - (dy / 0.1265) ** 2) + 0.0015;
      const line = new THREE.Mesh(frontArc(r, 0.0018, Math.PI / 3.2), wrinkle);
      line.position.y = 0.11 + dy;
      line.scale.x = 0.92;
      this.wrinkleGroup.add(line);
    }
    this.head.add(this.wrinkleGroup);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.045, 8), skin);
    nose.position.set(0, 0.09, 0.11);
    nose.rotation.x = Math.PI / 2.4;
    this.head.add(nose);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.006, 0.01), new THREE.MeshStandardMaterial({ color: '#7a3e38' }));
    mouth.position.set(0, 0.052, 0.1);
    this.head.add(mouth);

    this.hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.124, 26, 18, 0, Math.PI * 2, 0, Math.PI * 0.5), hair);
    this.hairCap.position.y = 0.12;
    this.hairCap.scale.set(0.97, 1.08, 1.06);
    this.hairCap.castShadow = true;
    this.head.add(this.hairCap);
    this.hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.118, 20, 14, 0, Math.PI * 2, Math.PI * 0.4, Math.PI * 0.3), hair);
    this.hairBack.position.set(0, 0.11, -0.012);
    this.hairBack.scale.set(0.98, 1.05, 1.02);
    this.head.add(this.hairBack);

    this.beardMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.088, 20, 12, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.45, Math.PI * 0.4),
      beard,
    );
    this.beardMesh.position.set(0, 0.06, 0.012);
    this.beardMesh.scale.set(1.02, 0.85, 1.12);
    this.beardMesh.rotation.y = -Math.PI / 2;
    this.head.add(this.beardMesh);

    for (const s of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.0035, 6, 20), frame);
      rim.position.set(s * 0.041, 0.115, 0.118);
      this.glassesGroup.add(rim);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.021, 16), glass);
      lens.position.set(s * 0.041, 0.115, 0.118);
      this.glassesGroup.add(lens);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 0.11), frame);
      arm.position.set(s * 0.1, 0.117, 0.06);
      this.glassesGroup.add(arm);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.004, 0.004), frame);
    bridge.position.set(0, 0.118, 0.12);
    this.glassesGroup.add(bridge);
    this.head.add(this.glassesGroup);
  }

  /** Theme-specific garments and accessories. Only the active outfit's group is visible. */
  private buildOutfits(): void {
    const { suit, suit2, trim, skin } = this.mats;
    const mk = (id: OutfitId): THREE.Group => {
      const g = new THREE.Group();
      g.name = `outfit-${id}`;
      g.visible = false;
      this.outfitGroups.set(id, g);
      return g;
    };
    const attach = (g: THREE.Group, joint: THREE.Object3D, o: THREE.Object3D): void => {
      // Pieces are parented to joints; the outfit group only tracks visibility.
      o.userData.outfitGroup = g;
      joint.add(o);
      g.userData.pieces = [...(g.userData.pieces ?? []), o];
    };

    // Explorer (main hall): backpack + scanner
    {
      const g = mk('explorer');
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.12, 2, 2, 2), suit2);
      pack.position.set(0, 0.04, -0.17);
      pack.castShadow = true;
      attach(g, this.chest, pack);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.01), trim);
      strip.position.set(0, 0.12, -0.232);
      attach(g, this.chest, strip);
    }
    // Health: long lab coat + badge + stethoscope-like loop
    {
      const g = mk('health');
      const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.25, 0.55, 18, 1, true, Math.PI * 0.1, Math.PI * 1.8), suit);
      coat.material = new THREE.MeshStandardMaterial({ color: '#c9d8de', roughness: 0.85, side: THREE.DoubleSide });
      // Open at the front (cylinder theta 0 faces +z).
      coat.position.set(0, -0.2, 0);
      coat.scale.set(1, 1, 0.8);
      coat.castShadow = true;
      attach(g, this.hips, coat);
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.008), trim);
      badge.position.set(-0.08, 0.1, 0.125);
      attach(g, this.chest, badge);
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.008, 6, 24, Math.PI * 1.2), new THREE.MeshStandardMaterial({ color: '#2b3c44', metalness: 0.6, roughness: 0.3 }));
      loop.position.set(0, 0.2, 0.06);
      loop.rotation.set(Math.PI / 2.4, 0, Math.PI * 1.4);
      attach(g, this.chest, loop);
    }
    // AI: visor + shoulder node
    {
      const g = mk('ai');
      const visor = new THREE.Mesh(frontArc(0.122, 0.014, Math.PI * 0.85), trim);
      visor.position.set(0, 0.118, 0.0);
      visor.scale.set(0.95, 1.6, 1);
      attach(g, this.head, visor);
      const node = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 0), trim);
      node.position.set(0.17, 0.3, -0.02);
      attach(g, this.chest, node);
      for (let i = 0; i < 3; i++) {
        const line = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.12, 0.006), trim);
        line.position.set(-0.06 + i * 0.03, -0.02 - i * 0.02, 0.124);
        attach(g, this.chest, line);
      }
    }
    // Energy: hard hat + hi-vis stripes + tool belt
    {
      const g = mk('energy');
      const hat = new THREE.Mesh(new THREE.SphereGeometry(0.135, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.35 }));
      hat.position.y = 0.135;
      hat.castShadow = true;
      attach(g, this.head, hat);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.012, 24), hat.material);
      brim.position.set(0, 0.135, 0.02);
      attach(g, this.head, brim);
      for (const y of [-0.02, 0.07]) {
        const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.012, 4, 28), new THREE.MeshStandardMaterial({ color: '#e9ff6a', emissive: '#c6ff4f', emissiveIntensity: 0.22 }));
        stripe.rotation.x = Math.PI / 2;
        stripe.scale.set(1.12, 0.74, 1);
        stripe.position.y = y;
        attach(g, this.chest, stripe);
      }
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.05), suit2);
      pouch.position.set(0.13, 0.0, 0.08);
      attach(g, this.hips, pouch);
    }
    // Digital: hood + wrist display
    {
      const g = mk('digital');
      const hood = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.045, 8, 20, Math.PI * 1.3), suit2);
      hood.position.set(0, 0.28, -0.05);
      hood.rotation.set(Math.PI / 2.2, 0, Math.PI * 1.85);
      attach(g, this.chest, hood);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.012, 0.09), trim);
      pad.position.set(0, -ARM_F + 0.1, 0.05);
      pad.rotation.x = Math.PI / 2;
      attach(g, this.elbowL, pad);
    }
    // Space: helmet bubble + life-support backpack
    {
      const g = mk('space');
      const helmet = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 28, 20),
        new THREE.MeshPhysicalMaterial({ color: '#d8f4ff', transmission: 0.85, roughness: 0.04, transparent: true, opacity: 0.28, depthWrite: false }),
      );
      helmet.position.y = 0.11;
      attach(g, this.head, helmet);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 8, 24), suit2);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.3;
      attach(g, this.chest, ring);
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.16, 2, 2, 2), suit);
      pack.position.set(0, 0.03, -0.19);
      pack.castShadow = true;
      attach(g, this.chest, pack);
      const light = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.01), trim);
      light.position.set(0, 0.18, -0.272);
      attach(g, this.chest, light);
    }
    // Humanity: scarf + satchel
    {
      const g = mk('humanity');
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.035, 8, 20), new THREE.MeshStandardMaterial({ color: '#ffc46b', roughness: 0.9 }));
      scarf.rotation.x = Math.PI / 2;
      scarf.position.y = 0.25;
      attach(g, this.chest, scarf);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.012, 4, 30, Math.PI * 0.9), suit2);
      strap.rotation.set(0, Math.PI / 2, Math.PI * 0.8);
      strap.position.set(0, 0.0, 0.0);
      attach(g, this.chest, strap);
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.06), suit2);
      bag.position.set(-0.17, -0.02, 0.02);
      attach(g, this.hips, bag);
    }

    // Technology accessories that appear progressively with the year (techLevel).
    const wrist = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.014, 0.05), trim);
    wrist.position.set(0, -ARM_F + 0.08, 0.04);
    this.elbowR.add(wrist);
    this.techPieces.push({ mesh: wrist, threshold: 0.2 }); // ~2014
    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.04, 10), trim);
    emitter.position.set(-0.04, 0.07, 0);
    this.shoulderL.add(emitter);
    this.techPieces.push({ mesh: emitter, threshold: 0.45 }); // ~2024
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.03, 0), trim);
    core.position.set(-0.06, 0.1, 0.13);
    this.chest.add(core);
    this.techPieces.push({ mesh: core, threshold: 0.65 }); // ~2032
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.006, 6, 40), trim);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.33;
    this.chest.add(halo);
    this.techPieces.push({ mesh: halo, threshold: 0.85 }); // ~2040
    void skin;
  }

  // ---------------------------------------------------------------- appearance

  setIdentity(id: Partial<AvatarIdentity>): void {
    this.identity = { ...this.identity, ...id };
    this.mats.skin.color.set(this.identity.skinTone);
    this.mats.iris.color.set(this.identity.eyeColor);
    this.applyHair();
  }

  getIdentity(): AvatarIdentity {
    return this.identity;
  }

  setOutfit(id: OutfitId): void {
    this.outfit = id;
    for (const [oid, g] of this.outfitGroups) {
      g.visible = oid === id;
      for (const p of (g.userData.pieces ?? []) as THREE.Object3D[]) p.visible = oid === id;
    }
    const p = OUTFIT_PALETTES[id];
    this.mats.suit.color.set(p.suit);
    this.mats.suit2.color.set(p.suit2);
    this.mats.trim.color.set(p.trim);
    this.mats.trim.emissive.set(p.trim);
    this.mats.boots.color.set(p.boots);
    // Hair is hidden under helmets.
    const covered = id === 'space' || id === 'energy';
    this.hairCap.visible = !covered;
  }

  getOutfit(): OutfitId {
    return this.outfit;
  }

  setLook(look: AvatarLook): void {
    this.look = { ...look };
    const L = look;
    const legScale = L.legLength;
    const torso = L.torsoLength;

    // Legs: segment lengths scale, thickness follows build.
    for (const [i, thigh] of this.thighs.entries()) {
      thigh.scale.set(L.build, legScale, L.build);
      thigh.position.y = (-LEG_T * legScale) / 2;
      const knee = i === 0 ? this.kneeL : this.kneeR;
      knee.position.y = -LEG_T * legScale;
      const shin = this.shins[i];
      shin.scale.set(L.build, legScale, L.build);
      shin.position.y = (-LEG_S * legScale) / 2;
      const ankle = i === 0 ? this.ankleL : this.ankleR;
      ankle.position.y = -LEG_S * legScale;
    }
    this.hips.position.y = (LEG_T + LEG_S) * legScale + FOOT_H + 0.02;
    this.pelvisMesh.scale.set(1, 1.05 * L.build, 0.8 * L.build);

    this.spine.position.y = 0.1 * torso;
    this.chest.position.y = 0.15 * torso;
    this.torsoMesh.scale.set(1.12 * L.shoulderWidth * L.build, torso, 0.72 * L.build);
    this.torsoMesh.position.y = 0.04 * torso;
    this.neck.position.y = 0.27 * torso;
    this.head.position.y = 0.06;
    this.head.scale.setScalar(L.headScale);
    for (const [s, sh] of [
      [-1, this.shoulderL],
      [1, this.shoulderR],
    ] as const) {
      sh.position.set(s * 0.215 * L.shoulderWidth * L.build, 0.21 * torso, 0);
    }

    // Face
    (this.mats.wrinkle as THREE.MeshBasicMaterial).opacity = Math.min(0.85, L.wrinkles * 0.9);
    this.wrinkleGroup.visible = L.wrinkles > 0.02;
    this.mats.beard.opacity = L.beard * 0.92;
    this.beardMesh.visible = L.beard > 0.02;
    this.glassesGroup.visible = L.glasses > 0.02;
    this.glassesGroup.scale.setScalar(0.6 + 0.4 * Math.min(1, L.glasses));
    // Receding hairline: rotate the cap backwards and reduce its coverage at the front.
    this.hairCap.rotation.x = -(0.42 + 0.38 * L.hairline);
    this.applyHair();

    for (const t of this.techPieces) {
      const k = THREE.MathUtils.clamp((L.techLevel - t.threshold) / 0.08, 0, 1);
      t.mesh.visible = k > 0.01;
      t.mesh.scale.setScalar(Math.max(0.001, k));
    }
    this.mats.trim.emissiveIntensity = 1.1 + L.techLevel * 1.2;
  }

  getLook(): AvatarLook {
    return { ...this.look };
  }

  private applyHair(): void {
    if (!this.look) return;
    const c = new THREE.Color(this.identity.hairColor).lerp(new THREE.Color('#cfd2d8'), this.look.greyHair);
    this.mats.hair.color.copy(c);
    this.mats.beard.color.copy(c);
  }

  // ---------------------------------------------------------------- animation

  playInteract(): void {
    this.interactT = 0.9;
  }

  /**
   * @param speed horizontal speed in m/s
   * @param grounded whether the feet touch the floor
   * @param vy vertical speed (for jump poses)
   */
  update(dt: number, speed: number, grounded: boolean, vy: number, reducedMotion = false): void {
    this.time += dt;
    const L = this.look;
    const walkK = THREE.MathUtils.clamp(speed / 2.2, 0, 1); // 0 idle → 1 walking
    const runK = THREE.MathUtils.clamp((speed - 2.6) / 2.6, 0, 1); // walking → running
    const stride = 1.6 + runK * 1.1;
    this.phase += dt * speed * (Math.PI / stride) * 1.9 * L.gaitSpeed;
    const ph = this.phase;
    const s = Math.sin(ph);
    const c = Math.cos(ph);

    this.airborne = THREE.MathUtils.damp(this.airborne, grounded ? 0 : 1, 12, dt);
    const air = this.airborne;

    // --- Legs
    const legAmp = (0.5 * walkK + 0.35 * runK) * (1 - air);
    this.hipL.rotation.x = s * legAmp - air * 0.6;
    this.hipR.rotation.x = -s * legAmp - air * 0.2;
    const kneeAmp = 0.7 * walkK + 0.7 * runK;
    this.kneeL.rotation.x = Math.max(0, -c) * kneeAmp * (1 - air) + air * 1.1 + 0.03;
    this.kneeR.rotation.x = Math.max(0, c) * kneeAmp * (1 - air) + air * 0.5 + 0.03;
    this.ankleL.rotation.x = -this.hipL.rotation.x * 0.3 - this.kneeL.rotation.x * 0.25;
    this.ankleR.rotation.x = -this.hipR.rotation.x * 0.3 - this.kneeR.rotation.x * 0.25;

    // --- Arms
    const armAmp = (0.45 * walkK + 0.45 * runK) * (1 - air);
    const idleSway = (1 - walkK) * Math.sin(this.time * 1.3) * 0.03;
    this.shoulderL.rotation.x = -s * armAmp + idleSway - air * 2.2;
    this.shoulderR.rotation.x = s * armAmp - idleSway - air * 2.2;
    this.shoulderL.rotation.z = -0.1 - air * 0.4 - (1 - walkK) * 0.02;
    this.shoulderR.rotation.z = 0.1 + air * 0.4 + (1 - walkK) * 0.02;
    const elbowBend = 0.15 + walkK * 0.25 + runK * 0.9;
    this.elbowL.rotation.x = -elbowBend - air * 0.4;
    this.elbowR.rotation.x = -elbowBend - air * 0.4;

    // Interaction gesture overrides the right arm.
    if (this.interactT > 0) {
      this.interactT = Math.max(0, this.interactT - dt);
      const k = Math.sin((1 - this.interactT / 0.9) * Math.PI);
      this.shoulderR.rotation.x = THREE.MathUtils.lerp(this.shoulderR.rotation.x, -1.35, k);
      this.shoulderR.rotation.z = THREE.MathUtils.lerp(this.shoulderR.rotation.z, 0.05, k);
      this.elbowR.rotation.x = THREE.MathUtils.lerp(this.elbowR.rotation.x, -0.25, k);
    }

    // --- Spine, head and body bob
    const breathe = reducedMotion ? 0 : Math.sin(this.time * 1.6) * 0.012 * (1 - walkK);
    this.chest.scale.set(1, 1 + breathe, 1 + breathe);
    const lean = 0.06 * walkK + 0.18 * runK;
    this.spine.rotation.x = lean + L.posture * 0.6;
    this.chest.rotation.x = L.posture * 0.5;
    this.neck.rotation.x = -(lean + L.posture) * 0.7;
    this.spine.rotation.y = s * 0.08 * walkK;
    this.chest.rotation.y = -s * 0.1 * walkK;
    const bob = Math.abs(c) * (0.03 * walkK + 0.04 * runK) * (1 - air);
    this.body.position.y = bob - (0.02 * walkK + 0.03 * runK);

    // Idle head movement and blinking keep the character alive.
    this.nextLook -= dt;
    if (this.nextLook <= 0) {
      this.headLookTarget = walkK > 0.2 ? 0 : (Math.random() - 0.5) * 0.9;
      this.nextLook = 2 + Math.random() * 4;
    }
    this.headLook = THREE.MathUtils.damp(this.headLook, this.headLookTarget, 3, dt);
    this.head.rotation.y = this.headLook;
    this.nextBlink -= dt;
    if (this.nextBlink <= 0) {
      this.blink = 0.15;
      this.nextBlink = 2.5 + Math.random() * 3;
    }
    this.blink = Math.max(0, this.blink - dt);
    const eyeScale = this.blink > 0 ? 0.1 : 1;
    this.head.children.forEach((ch) => {
      if (ch.name === 'pupil') ch.scale.y = eyeScale;
    });
    void vy;
  }
}
