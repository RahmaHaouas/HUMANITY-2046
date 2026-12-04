import * as THREE from 'three';
import { DataService, displayLabel, labelClass } from '../data/DataService';
import { THEMES } from '../data/themes';
import { LAST_HISTORICAL_YEAR, type Exhibit, type ThemeId } from '../data/types';
import {
  ParticleField,
  collectTimeUniforms,
  disposeTree,
  makeGridTexture,
  makeHoloMaterial,
  makePanel,
  makePortalMaterial,
} from '../three/helpers';
import { CollisionWorld } from './Collision';
import type { EnvContext, Environment, Interactable } from './Environment';
import { makeCenterpiece, makeExhibitModel, type Animated } from './exhibitModels';

const HALF_X = 13;
const HALF_Z = 21;
const WALL_H = 9;

export const LABEL_COLORS: Record<ReturnType<typeof labelClass>, string> = {
  history: '#3ff2ff',
  pending: '#ffc34d',
  future: '#b46bff',
  fiction: '#ff6fd8',
};

export interface WorldActions {
  returnToHall(): void;
  openExhibit(id: string): void;
  setYear(year: number): void;
}

/**
 * A thematic world. One reusable class: the theme definition drives palette, centrepiece and
 * exhibitions, so adding a world is data, not code.
 *
 * Layout: central "year stage" with the selected year's exhibits, left wall = documented history,
 * right wall = imagined futures, signature installation at the back, exit portal by the entrance.
 */
export class WorldRoom implements Environment {
  readonly id: ThemeId;
  readonly root = new THREE.Group();
  readonly collision = new CollisionWorld({ kind: 'rect', halfX: HALF_X, halfZ: HALF_Z });
  readonly spawn = { x: 0, z: 16.5, facing: Math.PI, cameraYaw: 0 };
  readonly background: string;
  readonly fog: { color: string; near: number; far: number };

  private items: Interactable[] = [];
  private stage = new THREE.Group();
  private stageItems: Interactable[] = [];
  private stageAnims: Animated[] = [];
  private centerpiece: Animated;
  private timeUniforms: { value: number }[] = [];
  private particles: ParticleField;
  private exitMaterial: THREE.ShaderMaterial;
  private exitActive = 0;
  private yearLight: THREE.SpotLight;
  private ambient: THREE.HemisphereLight;

  constructor(
    theme: ThemeId,
    private actions: WorldActions,
    private ctx: EnvContext,
  ) {
    this.id = theme;
    const def = THEMES[theme];
    this.background = def.sky;
    this.fog = { color: def.sky, near: 22, far: 60 };
    this.root.name = `World-${theme}`;
    const high = ctx.quality === 'high';

    // ------------------------------------------------------------ light
    this.ambient = new THREE.HemisphereLight(def.color, '#05040a', 0.5);
    this.root.add(this.ambient);
    const key = new THREE.DirectionalLight('#ffffff', 1.1);
    key.position.set(-8, 20, 12);
    key.castShadow = high;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 2, far: 60 });
    key.shadow.bias = -0.0005;
    this.root.add(key);
    this.yearLight = new THREE.SpotLight(def.color, 220, 22, Math.PI / 5, 0.5, 1.4);
    this.yearLight.position.set(0, 12, 2);
    this.yearLight.target.position.set(0, 0, 0);
    this.root.add(this.yearLight, this.yearLight.target);

    // ------------------------------------------------------------ room
    const grid = makeGridTexture(def.color, '#05070f', 4);
    grid.repeat.set(HALF_X / 2, HALF_Z / 2);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2),
      new THREE.MeshStandardMaterial({ map: grid, roughness: 0.25, metalness: 0.7, color: '#9fb0c8' }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.root.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(def.sky).multiplyScalar(2.2), roughness: 0.6, metalness: 0.4 });
    const stripMat = new THREE.MeshBasicMaterial({ color: def.color, toneMapped: false });
    const walls: [number, number, number, number, number][] = [
      // x, z, width, rotationY, len
      [-HALF_X, 0, HALF_Z * 2, Math.PI / 2, 0],
      [HALF_X, 0, HALF_Z * 2, -Math.PI / 2, 0],
      [0, -HALF_Z, HALF_X * 2, 0, 0],
      [0, HALF_Z, HALF_X * 2, Math.PI, 0],
    ];
    for (const [x, z, w, ry] of walls) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(w, WALL_H), wallMat);
      wall.position.set(x, WALL_H / 2, z);
      wall.rotation.y = ry;
      wall.receiveShadow = true;
      this.root.add(wall);
      for (const y of [0.25, WALL_H - 0.4]) {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.06), stripMat);
        strip.position.set(x, y, z);
        strip.rotation.y = ry;
        strip.position.add(new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)).multiplyScalar(0.02));
        this.root.add(strip);
      }
    }
    // Space world: open ceiling to a starfield. Others: a glowing ceiling grid.
    if (theme === 'space') {
      const stars = new ParticleField(1500, 60, 50, '#ffffff', 0.25);
      stars.position.y = 10;
      this.root.add(stars);
    } else {
      const ceil = new THREE.Mesh(
        new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2),
        new THREE.MeshBasicMaterial({ map: makeGridTexture(def.color2, def.sky, 2), transparent: true, opacity: 0.5 }),
      );
      ceil.rotation.x = Math.PI / 2;
      ceil.position.y = WALL_H;
      this.root.add(ceil);
    }

    // ------------------------------------------------------------ signature installation
    this.centerpiece = makeCenterpiece(theme, def.color, def.color2);
    this.centerpiece.object.position.set(0, 0, -15);
    this.root.add(this.centerpiece.object);
    this.collision.add({ kind: 'box', minX: -10, maxX: 10, minZ: -HALF_Z, maxZ: -12.5 });
    const barrier = new THREE.Mesh(
      new THREE.BoxGeometry(20, 0.5, 0.15),
      new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.35, toneMapped: false }),
    );
    barrier.position.set(0, 0.25, -12.4);
    this.root.add(barrier);

    // Title
    const title = makePanel({
      width: 6.4,
      height: 1.15,
      badge: `${def.glyph}  WORLD`,
      title: def.name.toUpperCase(),
      subtitle: def.tagline,
      color: def.color,
      align: 'center',
      titleSize: 0.4,
      frame: false,
      resolution: 120,
    });
    title.position.set(0, 8.25, -HALF_Z + 0.05);
    this.root.add(title);

    // ------------------------------------------------------------ year stage
    const stageBase = new THREE.Mesh(
      new THREE.CylinderGeometry(5.2, 5.6, 0.3, 64),
      new THREE.MeshStandardMaterial({ color: '#0d1328', metalness: 0.8, roughness: 0.3 }),
    );
    stageBase.position.y = 0.15;
    stageBase.receiveShadow = true;
    this.root.add(stageBase);
    const stageRing = new THREE.Mesh(new THREE.TorusGeometry(5.3, 0.05, 6, 96), new THREE.MeshBasicMaterial({ color: def.color, toneMapped: false }));
    stageRing.rotation.x = Math.PI / 2;
    stageRing.position.y = 0.31;
    this.root.add(stageRing);
    this.root.add(this.stage);

    // ------------------------------------------------------------ wall timelines
    this.buildWallTimeline(theme);

    // ------------------------------------------------------------ exit portal
    this.exitMaterial = makePortalMaterial('#5ff5ff', '#3a6bff');
    const exit = new THREE.Group();
    exit.position.set(-HALF_X + 0.6, 0, 15);
    exit.rotation.y = Math.PI / 2;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.1, 10, 48), new THREE.MeshBasicMaterial({ color: '#5ff5ff', toneMapped: false }));
    ring.position.y = 1.9;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.42, 48), this.exitMaterial);
    disc.position.y = 1.9;
    const exitLabel = makePanel({ width: 2.8, height: 0.6, title: 'MAIN HALL', align: 'center', titleSize: 0.3, frame: false, resolution: 120 });
    exitLabel.position.y = 3.8;
    exit.add(ring, disc, exitLabel);
    this.root.add(exit);
    this.items.push({
      id: 'world-exit',
      position: new THREE.Vector3(-HALF_X + 2.4, 0, 15),
      radius: 2.6,
      prompt: 'Return to the Main Hall',
      onInteract: () => this.actions.returnToHall(),
      setHighlighted: (on) => (this.exitActive = on ? 1 : 0),
    });

    this.particles = new ParticleField(high ? 400 : 120, 14, WALL_H, def.color, 0.08);
    this.root.add(this.particles);

    this.setYear(ctx.year);
  }

  private buildWallTimeline(theme: ThemeId): void {
    const all = DataService.query({ theme });
    const history = all.filter((e) => e.status === 'historical');
    const futures = all.filter((e) => e.status !== 'historical');
    const place = (list: Exhibit[], side: -1 | 1): void => {
      const x = side * (HALF_X - 0.15);
      const zMin = -11;
      const zMax = 12.5;
      const step = list.length > 1 ? (zMax - zMin) / (list.length - 1) : 0;
      const header = makePanel({
        width: 5,
        height: 0.9,
        title: side < 0 ? 'DOCUMENTED HISTORY' : 'IMAGINED FUTURES',
        subtitle: side < 0 ? '2006 – 2026 · sources on every record' : '2027 – 2046 · speculative, not facts',
        color: side < 0 ? '#3ff2ff' : '#d08cff',
        align: 'center',
        titleSize: 0.26,
        frame: false,
        resolution: 120,
      });
      header.position.set(x - side * 0.05, 7.4, 0);
      header.rotation.y = -side * Math.PI / 2;
      this.root.add(header);
      list.forEach((e, i) => {
        // Oldest nearest the entrance on the history wall; futures run the same direction.
        const z = list.length > 1 ? zMax - i * step : 0;
        const color = LABEL_COLORS[labelClass(e)];
        const plaque = makePanel({
          width: 2.1,
          height: 1.45,
          badge: `${e.year} · ${displayLabel(e)}`,
          title: e.title,
          color,
          titleSize: 0.15,
          resolution: 170,
        });
        plaque.position.set(x - side * 0.04, 2.1, z);
        plaque.rotation.y = -side * Math.PI / 2;
        this.root.add(plaque);
        const year = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 0.04, 1.6),
          new THREE.MeshBasicMaterial({ color, toneMapped: false }),
        );
        year.position.set(x - side * 0.05, 1.25, z);
        this.root.add(year);
        this.items.push({
          id: `plaque-${e.id}`,
          position: new THREE.Vector3(x - side * 1.6, 0, z),
          radius: 1.7,
          prompt: `Examine “${e.title}” (${e.year})`,
          description: `${displayLabel(e)}. ${e.title}, ${e.year}.`,
          onInteract: () => this.actions.openExhibit(e.id),
        });
      });
    };
    place(history, -1);
    place(futures, 1);
  }

  interactables(): Interactable[] {
    return [...this.items, ...this.stageItems];
  }

  /** Rebuild the central stage for the selected year. Called on every year change. */
  setYear(year: number): void {
    const def = THEMES[this.id];
    this.stage.remove(...this.stage.children);
    disposeTree(this.stage);
    this.stage.clear();
    this.stageItems = [];
    this.stageAnims = [];

    const exhibits = DataService.query({ theme: this.id, year });
    const future = year > LAST_HISTORICAL_YEAR;
    this.yearLight.color.set(future ? '#c77dff' : def.color);
    this.ambient.intensity = future ? 0.35 : 0.5;

    const yearPanel = makePanel({
      width: 3.6,
      height: 1.0,
      frame: false,
      title: String(year),
      subtitle: future ? 'FUTURE SCENARIOS · IMAGINED' : 'DOCUMENTED HISTORY',
      color: future ? '#d08cff' : def.color,
      align: 'center',
      titleSize: 0.6,
      resolution: 120,
    });
    yearPanel.position.set(0, 6.4, -6.5);
    this.stage.add(yearPanel);

    if (!exhibits.length) {
      const { before, after } = DataService.nearestYears(year, this.id);
      const lines = [
        future
          ? `No future scenario has been written for ${year} in this world yet.`
          : `No verified exhibition is currently available for ${year} in ${def.name}.`,
      ];
      if (before != null || after != null) lines.push(`Nearest years with exhibitions: ${[before, after].filter((y) => y != null).join(' and ')}.`);
      const notice = makePanel({
        width: 4.6,
        height: 1.9,
        badge: 'NO EXHIBITION FOR THIS YEAR',
        title: `${year}`,
        body: lines.join('\n'),
        color: '#9fb3d1',
        titleSize: 0.3,
        resolution: 150,
      });
      notice.position.set(0, 2.3, 0);
      this.stage.add(notice);
      const nearest = after ?? before;
      if (nearest != null) {
        this.stageItems.push({
          id: 'stage-nearest',
          position: new THREE.Vector3(0, 0, 1.8),
          radius: 2.6,
          prompt: `Travel to ${nearest} (nearest year with exhibitions)`,
          onInteract: () => this.actions.setYear(nearest),
        });
      }
      this.collision.colliders = this.collision.colliders.filter((c) => !(c as { stage?: boolean }).stage);
      this.timeUniforms = collectTimeUniforms(this.root);
      return;
    }

    // Arrange exhibits on an arc facing the entrance.
    this.collision.colliders = this.collision.colliders.filter((c) => !(c as { stage?: boolean }).stage);
    const n = exhibits.length;
    const spread = Math.min(Math.PI * 0.9, (n - 1) * 0.55);
    exhibits.forEach((e, i) => {
      const a = n === 1 ? 0 : -spread / 2 + (spread * i) / (n - 1);
      const r = n === 1 ? 0 : 3.2;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r + (n === 1 ? 0 : 1.6);
      const color = LABEL_COLORS[labelClass(e)];
      const g = new THREE.Group();
      g.position.set(x, 0.3, z);

      const pedestal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.7, 1.0, 6),
        new THREE.MeshStandardMaterial({ color: '#141c38', metalness: 0.85, roughness: 0.25 }),
      );
      pedestal.position.y = 0.5;
      pedestal.castShadow = this.ctx.quality === 'high';
      g.add(pedestal);
      const glow = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.035, 6, 36), new THREE.MeshBasicMaterial({ color, toneMapped: false }));
      glow.rotation.x = Math.PI / 2;
      glow.position.y = 1.0;
      g.add(glow);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.55, 1.8, 24, 1, true), makeHoloMaterial(color, 0.25));
      beam.position.y = 1.9;
      g.add(beam);
      const model = makeExhibitModel(e.theme, e.type, def.color);
      model.object.position.y = 1.9;
      g.add(model.object);
      this.stageAnims.push(model);

      const label = makePanel({
        width: 2.4,
        height: 1.1,
        badge: displayLabel(e),
        title: e.title,
        color,
        titleSize: 0.15,
        resolution: 170,
      });
      label.position.set(0, 3.55, 0);
      g.add(label);
      // Labels face the entrance.
      g.rotation.y = 0;
      this.stage.add(g);
      const coll = { kind: 'circle' as const, x, z, r: 0.75, stage: true };
      this.collision.add(coll);

      const highlight = (on: boolean): void => {
        glow.scale.setScalar(on ? 1.25 : 1);
        (beam.material as THREE.ShaderMaterial).uniforms.uOpacity.value = on ? 0.6 : 0.25;
      };
      this.stageItems.push({
        id: `exhibit-${e.id}`,
        position: new THREE.Vector3(x, 0, z + 1.2),
        radius: 1.8,
        prompt: `Examine “${e.title}”`,
        description: `${displayLabel(e)}. ${e.title}. ${e.description}`,
        onInteract: () => this.actions.openExhibit(e.id),
        setHighlighted: highlight,
      });
    });
    this.timeUniforms = collectTimeUniforms(this.root);
  }

  update(dt: number, t: number): void {
    const rm = this.ctx.reducedMotion;
    for (const u of this.timeUniforms) u.value = t;
    if (!rm) {
      this.centerpiece.update(dt, t);
      for (const a of this.stageAnims) a.update(dt, t);
    }
    this.particles.update(rm ? dt * 0.2 : dt);
    const u = this.exitMaterial.uniforms.uActive;
    u.value = THREE.MathUtils.damp(u.value, this.exitActive, 6, dt);
  }

  dispose(): void {
    disposeTree(this.root);
  }
}
