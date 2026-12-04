import * as THREE from 'three';
import { DataService } from '../data/DataService';
import { THEMES } from '../data/themes';
import { FIRST_YEAR, LAST_HISTORICAL_YEAR, LAST_YEAR, THEME_IDS, type ThemeId } from '../data/types';
import {
  ParticleField,
  collectTimeUniforms,
  disposeTree,
  makeGridTexture,
  makeHoloMaterial,
  makePanel,
  makePortalMaterial,
} from '../three/helpers';
import type { EnvContext, Environment, Interactable } from './Environment';
import { CollisionWorld } from './Collision';

const HALL_R = 28;
const PORTAL_R = 19;
const WALL_H = 15;

export interface HallActions {
  enterWorld(theme: ThemeId): void;
  openTimeline(): void;
  /** Prompt text for a portal (may mention Mnémo's question). */
  portalLabel?(theme: ThemeId): string;
}

interface PortalParts {
  theme: ThemeId;
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  ring: THREE.Mesh;
  glyph: THREE.Object3D;
  light: THREE.PointLight;
  active: number;
}

/**
 * The central hall: a circular atrium under a ribbed dome, six thematic portals around a
 * holographic chronosphere that displays the selected year.
 */
export class Hall implements Environment {
  readonly id = 'hall' as const;
  readonly root = new THREE.Group();
  readonly collision = new CollisionWorld({ kind: 'circle', r: HALL_R - 1.2 });
  readonly spawn = { x: 0, z: 23, facing: Math.PI, cameraYaw: 0 };
  readonly background = '#030614';
  readonly fog = { color: '#050a1c', near: 26, far: 70 };

  private timeUniforms: { value: number }[] = [];
  private portals: PortalParts[] = [];
  private items: Interactable[] = [];
  private particles: ParticleField;
  private ticks: THREE.InstancedMesh;
  private tickRing = new THREE.Group();
  private yearPanel: THREE.Mesh | null = null;
  private yearPanelHolder = new THREE.Group();
  private accentLight: THREE.PointLight;
  private accentMats: THREE.MeshStandardMaterial[] = [];
  private futureShards = new THREE.Group();

  constructor(
    private actions: HallActions,
    private ctx: EnvContext,
  ) {
    this.root.name = 'Hall';
    const high = ctx.quality === 'high';

    // ------------------------------------------------------------ lighting
    this.root.add(new THREE.HemisphereLight('#6fa8ff', '#0a0618', 0.55));
    const key = new THREE.DirectionalLight('#cfe6ff', 1.4);
    key.position.set(12, 30, 14);
    key.castShadow = high;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = sc.bottom = -26;
    sc.right = sc.top = 26;
    sc.near = 5;
    sc.far = 80;
    key.shadow.bias = -0.0005;
    this.root.add(key);
    this.accentLight = new THREE.PointLight('#3ff2ff', 60, 30, 1.6);
    this.accentLight.position.set(0, 7, 0);
    this.root.add(this.accentLight);

    // ------------------------------------------------------------ floor
    const grid = makeGridTexture('#3ff2ff', '#060b1d', 4);
    grid.repeat.set(14, 14);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(HALL_R, 96),
      new THREE.MeshStandardMaterial({ map: grid, roughness: 0.22, metalness: 0.75, color: '#8aa2c8' }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.root.add(floor);

    // Concentric light rings on the floor
    for (const [r, w, o] of [
      [5.2, 0.06, 0.9],
      [9, 0.05, 0.6],
      [PORTAL_R - 3.6, 0.04, 0.45],
      [HALL_R - 2.2, 0.08, 0.7],
    ] as const) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r - w, r + w, 128),
        new THREE.MeshBasicMaterial({ color: '#3ff2ff', transparent: true, opacity: o, toneMapped: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.01;
      this.root.add(ring);
    }

    // ------------------------------------------------------------ walls, pillars, dome
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(HALL_R, HALL_R, WALL_H, 96, 1, true),
      new THREE.MeshStandardMaterial({ color: '#0b1530', roughness: 0.5, metalness: 0.6, side: THREE.BackSide }),
    );
    wall.position.y = WALL_H / 2;
    wall.receiveShadow = true;
    this.root.add(wall);

    // Vertical light strips on the wall (instanced: one draw call)
    const strips = 64;
    const stripMat = new THREE.MeshBasicMaterial({ color: '#2fd8ff', toneMapped: false });
    this.accentMats.push(stripMat as unknown as THREE.MeshStandardMaterial);
    const stripMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, WALL_H * 0.7, 0.06), stripMat, strips);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < strips; i++) {
      const a = (i / strips) * Math.PI * 2;
      m4.makeRotationY(-a);
      m4.setPosition(Math.cos(a) * (HALL_R - 0.15), WALL_H * 0.45, Math.sin(a) * (HALL_R - 0.15));
      stripMesh.setMatrixAt(i, m4);
    }
    this.root.add(stripMesh);

    // Glass balcony band
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(HALL_R - 0.4, HALL_R - 0.4, 1.2, 96, 1, true),
      new THREE.MeshPhysicalMaterial({
        color: '#5ad8ff',
        transparent: true,
        opacity: 0.12,
        roughness: 0.05,
        metalness: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    band.position.y = 9.5;
    this.root.add(band);

    const pillarCount = 12;
    const pillarGeo = new THREE.CylinderGeometry(0.55, 0.75, WALL_H, 8);
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#16213f', metalness: 0.8, roughness: 0.35 });
    const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarCount);
    pillars.castShadow = high;
    pillars.receiveShadow = true;
    const capGeo = new THREE.TorusGeometry(0.8, 0.07, 6, 24);
    const capMat = new THREE.MeshBasicMaterial({ color: '#3ff2ff', toneMapped: false });
    for (let i = 0; i < pillarCount; i++) {
      const a = (i / pillarCount) * Math.PI * 2 + Math.PI / pillarCount;
      const x = Math.cos(a) * (HALL_R - 3);
      const z = Math.sin(a) * (HALL_R - 3);
      m4.makeTranslation(x, WALL_H / 2, z);
      pillars.setMatrixAt(i, m4);
      this.collision.add({ kind: 'circle', x, z, r: 0.8 });
      for (const y of [0.3, 3.2]) {
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.rotation.x = Math.PI / 2;
        cap.position.set(x, y, z);
        this.root.add(cap);
      }
    }
    this.root.add(pillars);

    // Dome ribs converging on a glowing oculus
    const ribMat = new THREE.MeshStandardMaterial({ color: '#1a2a52', metalness: 0.9, roughness: 0.25, emissive: '#0a3050', emissiveIntensity: 0.6 });
    // A quarter torus in the XY plane runs from the wall (x = R, y = 0) up to the apex (x = 0, y = R);
    // squashing Y turns it into a shallow dome rib. Each rib is rotated around the vertical axis.
    const ribs = 16;
    const DOME_K = 0.36;
    const ribGeo = new THREE.TorusGeometry(HALL_R - 0.3, 0.16, 6, 40, Math.PI / 2);
    for (let i = 0; i < ribs; i++) {
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.scale.set(1, DOME_K, 1);
      const holder = new THREE.Group();
      holder.add(rib);
      holder.rotation.y = (i / ribs) * Math.PI * 2;
      holder.position.y = WALL_H;
      this.root.add(holder);
    }
    const oculus = new THREE.Mesh(
      new THREE.TorusGeometry(3.6, 0.22, 10, 64),
      new THREE.MeshBasicMaterial({ color: '#7ff6ff', toneMapped: false }),
    );
    oculus.rotation.x = Math.PI / 2;
    // Height of the rib where it passes the oculus radius.
    const rDome = HALL_R - 0.3;
    oculus.position.y = WALL_H + Math.sqrt(rDome * rDome - 3.6 * 3.6) * DOME_K;
    this.root.add(oculus);

    // Light beam from the oculus down to the chronosphere
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 3.4, oculus.position.y, 32, 1, true),
      makeHoloMaterial('#3ff2ff', 0.18),
    );
    beam.position.y = oculus.position.y / 2;
    this.root.add(beam);

    // ------------------------------------------------------------ central chronosphere
    const dais = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.6, 0.5, 48),
      new THREE.MeshStandardMaterial({ color: '#101a36', metalness: 0.85, roughness: 0.25 }),
    );
    dais.position.y = 0.25;
    dais.receiveShadow = true;
    dais.castShadow = high;
    this.root.add(dais);
    const daisRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.25, 0.05, 6, 64),
      new THREE.MeshBasicMaterial({ color: '#3ff2ff', toneMapped: false }),
    );
    daisRing.rotation.x = Math.PI / 2;
    daisRing.position.y = 0.52;
    this.root.add(daisRing);
    this.collision.add({ kind: 'circle', x: 0, z: 0, r: 3.6 });

    // Orbiting rings
    const orbits = new THREE.Group();
    orbits.position.y = 3.6;
    for (let i = 0; i < 3; i++) {
      const o = new THREE.Mesh(new THREE.TorusGeometry(1.4 + i * 0.35, 0.02, 6, 80), makeHoloMaterial(i === 1 ? '#b46bff' : '#3ff2ff', 1));
      o.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      o.userData.spin = 0.2 + i * 0.12;
      orbits.add(o);
    }
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 2), makeHoloMaterial('#5ff5ff', 0.8));
    orbits.add(core);
    orbits.name = 'chronosphere';
    this.root.add(orbits);

    // Year ring: one tick for every year from 2006 to 2046
    const years = LAST_YEAR - FIRST_YEAR + 1;
    this.ticks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.08, 0.5, 0.08),
      new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      years,
    );
    this.tickRing.position.y = 6.2;
    this.tickRing.add(this.ticks);
    const ringBase = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.03, 6, 120), makeHoloMaterial('#3ff2ff', 1));
    ringBase.rotation.x = Math.PI / 2;
    this.tickRing.add(ringBase);
    this.root.add(this.tickRing);

    this.yearPanelHolder.position.set(0, 7.6, 0);
    this.root.add(this.yearPanelHolder);

    // Timeline console in front of the dais (interactable)
    const consoleMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.6, 1, 0.5),
      new THREE.MeshStandardMaterial({ color: '#142349', metalness: 0.7, roughness: 0.3 }),
    );
    consoleMesh.position.set(0, 0.5, 4.6);
    consoleMesh.rotation.x = -0.15;
    consoleMesh.castShadow = high;
    this.root.add(consoleMesh);
    const consoleScreen = makePanel({
      width: 1.5,
      height: 0.55,
      title: 'TIMELINE',
      subtitle: '2006 → 2046',
      align: 'center',
      titleSize: 0.22,
      resolution: 200,
    });
    consoleScreen.position.set(0, 1.12, 4.72);
    consoleScreen.rotation.x = -0.5;
    this.root.add(consoleScreen);
    this.collision.add({ kind: 'box', minX: -0.85, maxX: 0.85, minZ: 4.3, maxZ: 4.9 });
    this.items.push({
      id: 'hall-timeline-console',
      position: new THREE.Vector3(0, 0, 5.4),
      radius: 2.0,
      prompt: 'Open the timeline (2006 – 2046)',
      description: 'Timeline console. Select any year between 2006 and 2046.',
      onInteract: () => this.actions.openTimeline(),
    });

    // ------------------------------------------------------------ portals
    THEME_IDS.forEach((theme, i) => this.buildPortal(theme, i));

    // ------------------------------------------------------------ welcome panel
    const welcome = makePanel({
      width: 9,
      height: 2.6,
      badge: 'THE LIVING MUSEUM OF HUMANITY',
      title: 'WELCOME TO HUMANITY 2046',
      body: 'Forty years of human progress, six worlds, one journey. Walk to a portal and press E to enter. Every year from 2006 to 2046 waits on the timeline.',
      align: 'center',
      titleSize: 0.36,
      bodySize: 0.16,
      resolution: 140,
    });
    welcome.position.set(0, 10.5, 9);
    welcome.rotation.x = -0.18;
    welcome.name = 'welcome';
    this.root.add(welcome);

    // ------------------------------------------------------------ atmosphere
    this.particles = new ParticleField(high ? 700 : 220, HALL_R - 2, WALL_H, '#7fe8ff', 0.09);
    this.root.add(this.particles);

    // Floating shards that appear only in future years (temporal atmosphere)
    for (let i = 0; i < 24; i++) {
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.25 + Math.random() * 0.35, 0), makeHoloMaterial('#ff6fd8', 0.9));
      const a = Math.random() * Math.PI * 2;
      const r = 8 + Math.random() * 14;
      shard.position.set(Math.cos(a) * r, 4 + Math.random() * 8, Math.sin(a) * r);
      shard.userData.base = shard.position.y;
      shard.userData.phase = Math.random() * 10;
      this.futureShards.add(shard);
    }
    this.futureShards.visible = false;
    this.root.add(this.futureShards);

    this.timeUniforms = collectTimeUniforms(this.root);
    this.setYear(ctx.year);
  }

  private buildPortal(theme: ThemeId, index: number): void {
    const def = THEMES[theme];
    const a = (index / THEME_IDS.length) * Math.PI * 2 - Math.PI / 2 + Math.PI / 6;
    const x = Math.cos(a) * PORTAL_R;
    const z = Math.sin(a) * PORTAL_R;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    // Face the centre of the hall.
    g.rotation.y = Math.atan2(-x, -z);
    g.name = `portal-${theme}`;

    const frameMat = new THREE.MeshStandardMaterial({ color: '#121c38', metalness: 0.85, roughness: 0.3 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.7, 0.35, 6), frameMat);
    base.position.y = 0.17;
    base.receiveShadow = true;
    g.add(base);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.1, 0.16, 12, 64),
      new THREE.MeshStandardMaterial({ color: def.color, emissive: def.color, emissiveIntensity: 1.4, metalness: 0.4, roughness: 0.3 }),
    );
    ring.position.y = 2.65;
    g.add(ring);
    const outer = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.06, 8, 64, Math.PI * 1.4), frameMat);
    outer.position.y = 2.65;
    outer.rotation.z = -Math.PI * 0.2;
    g.add(outer);

    const material = makePortalMaterial(def.color, def.color2);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.0, 64), material);
    disc.position.y = 2.65;
    g.add(disc);

    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 4.6, 0.5), frameMat);
      post.position.set(s * 2.6, 2.3, 0);
      post.castShadow = this.ctx.quality === 'high';
      g.add(post);
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 3.8, 0.52),
        new THREE.MeshBasicMaterial({ color: def.color, toneMapped: false }),
      );
      strip.position.set(s * 2.6, 2.3, 0);
      g.add(strip);
    }

    const label = makePanel({
      width: 4.2,
      height: 1.25,
      badge: `${def.glyph}  WORLD ${index + 1}`,
      title: def.name.toUpperCase(),
      subtitle: def.tagline,
      color: def.color,
      align: 'center',
      titleSize: 0.26,
      resolution: 150,
    });
    label.position.set(0, 5.75, 0);
    g.add(label);

    // Floating glyph hologram in front of the portal
    const glyph = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), makeHoloMaterial(def.color, 1));
    glyph.position.set(0, 1.0, 2.0);
    g.add(glyph);

    const light = new THREE.PointLight(def.color, 18, 12, 1.8);
    light.position.set(0, 2.6, 1.6);
    g.add(light);

    // Floor runway pointing to the portal
    const runway = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 6.5),
      new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.18, toneMapped: false, depthWrite: false }),
    );
    runway.rotation.x = -Math.PI / 2;
    runway.position.set(0, 0.015, 5.2);
    g.add(runway);

    this.root.add(g);
    // Colliders: the two posts and the disc itself.
    const right = new THREE.Vector3(Math.cos(g.rotation.y), 0, -Math.sin(g.rotation.y));
    for (const s of [-1, 1]) this.collision.add({ kind: 'circle', x: x + right.x * s * 2.6, z: z + right.z * s * 2.6, r: 0.5 });
    this.collision.add({ kind: 'circle', x, z, r: 1.6 });

    const parts: PortalParts = { theme, group: g, material, ring, glyph, light, active: 0 };
    this.portals.push(parts);

    const front = new THREE.Vector3(x, 0, z).multiplyScalar((PORTAL_R - 2.6) / PORTAL_R);
    const actions = this.actions;
    this.items.push({
      id: `portal-${theme}`,
      position: front,
      radius: 3.2,
      get prompt() {
        return actions.portalLabel?.(theme) ?? `Enter ${def.name}`;
      },
      description: `Portal to ${def.name}. ${def.tagline}.`,
      onInteract: () => this.actions.enterWorld(theme),
      setHighlighted: (on) => (parts.active = on ? 1 : 0),
    });
  }

  interactables(): Interactable[] {
    return this.items;
  }

  setYear(year: number): void {
    // Tick colours: past (cyan), selected (white, tall), years with exhibits brighter, future (violet).
    const counts = DataService.countByYear(null);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const years = LAST_YEAR - FIRST_YEAR + 1;
    for (let i = 0; i < years; i++) {
      const y = FIRST_YEAR + i;
      const a = (i / years) * Math.PI * 2;
      const selected = y === year;
      const h = selected ? 2.4 : 0.5 + Math.min(4, counts.get(y) ?? 0) * 0.18;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
      m4.compose(new THREE.Vector3(Math.cos(a) * 4.6, 0, Math.sin(a) * 4.6), q, new THREE.Vector3(1, h / 0.5, 1));
      this.ticks.setMatrixAt(i, m4);
      const c = selected
        ? new THREE.Color('#ffffff')
        : y > LAST_HISTORICAL_YEAR
          ? new THREE.Color('#c77dff')
          : new THREE.Color('#3ff2ff');
      if (!selected && !counts.get(y)) c.multiplyScalar(0.35);
      this.ticks.setColorAt(i, c);
    }
    this.ticks.instanceMatrix.needsUpdate = true;
    if (this.ticks.instanceColor) this.ticks.instanceColor.needsUpdate = true;

    // Holographic year display
    if (this.yearPanel) {
      this.yearPanelHolder.remove(this.yearPanel);
      disposeTree(this.yearPanel);
    }
    const future = year > LAST_HISTORICAL_YEAR;
    const n = counts.get(year) ?? 0;
    this.yearPanel = makePanel({
      width: 4.4,
      height: 1.7,
      frame: false,
      title: String(year),
      subtitle: future ? 'FUTURE SCENARIOS · IMAGINED' : year === LAST_HISTORICAL_YEAR ? 'THE PRESENT' : 'DOCUMENTED HISTORY',
      body: n ? `${n} exhibition${n > 1 ? 's' : ''} across the six worlds` : 'No exhibition recorded for this year yet',
      color: future ? '#d08cff' : '#5ff5ff',
      align: 'center',
      titleSize: 0.62,
      bodySize: 0.15,
      resolution: 150,
    });
    this.yearPanelHolder.add(this.yearPanel);

    // Temporal atmosphere: the hall cools from cyan (past) to violet (future).
    const p = (year - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR);
    const tint = new THREE.Color('#3ff2ff').lerp(new THREE.Color('#c77dff'), p);
    this.accentLight.color.copy(tint);
    for (const m of this.accentMats) (m as unknown as THREE.MeshBasicMaterial).color.copy(tint);
    this.futureShards.visible = future;
  }

  update(dt: number, t: number, playerPos: THREE.Vector3): void {
    for (const u of this.timeUniforms) u.value = t;
    this.particles.update(this.ctx.reducedMotion ? dt * 0.2 : dt);
    const chrono = this.root.getObjectByName('chronosphere');
    if (chrono && !this.ctx.reducedMotion) {
      for (const o of chrono.children) if (o.userData.spin) (o.rotation.y += dt * o.userData.spin), (o.rotation.x += dt * o.userData.spin * 0.4);
      chrono.position.y = 3.6 + Math.sin(t * 0.8) * 0.15;
    }
    if (!this.ctx.reducedMotion) this.tickRing.rotation.y += dt * 0.04;
    // The year display always faces the visitor.
    this.yearPanelHolder.lookAt(playerPos.x, this.yearPanelHolder.position.y, playerPos.z);

    for (const p of this.portals) {
      const u = p.material.uniforms.uActive;
      u.value = THREE.MathUtils.damp(u.value, p.active, 6, dt);
      p.light.intensity = 18 + u.value * 12;
      p.ring.scale.setScalar(1 + u.value * 0.04);
      if (!this.ctx.reducedMotion) {
        p.glyph.rotation.y += dt * 1.2;
        p.glyph.position.y = 1.0 + Math.sin(t * 1.5 + p.group.rotation.y) * 0.12;
      }
    }
    if (this.futureShards.visible && !this.ctx.reducedMotion) {
      for (const s of this.futureShards.children) {
        s.rotation.x += dt * 0.5;
        s.rotation.y += dt * 0.7;
        s.position.y = s.userData.base + Math.sin(t + s.userData.phase) * 0.4;
      }
    }
  }

  setContext(ctx: EnvContext): void {
    this.ctx = ctx;
  }

  dispose(): void {
    disposeTree(this.root);
  }
}
