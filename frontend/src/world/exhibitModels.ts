import * as THREE from 'three';
import type { ThemeId } from '../data/types';
import { makeHoloMaterial } from '../three/helpers';

/**
 * Procedural holographic models. Each returns an Object3D centred on its origin, about 1 unit tall,
 * plus an optional per-frame animation. They stand in for licensed 3D assets: a GLB can be dropped in
 * later per exhibit (media.model_url) without touching the exhibition code.
 */
export interface Animated {
  object: THREE.Object3D;
  update(dt: number, t: number): void;
}

function helix(color: string, turns = 2.5, height = 1.2, radius = 0.28, rungs = 18): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  const pts1: THREE.Vector3[] = [];
  const pts2: THREE.Vector3[] = [];
  const steps = 80;
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const a = k * turns * Math.PI * 2;
    const y = (k - 0.5) * height;
    pts1.push(new THREE.Vector3(Math.cos(a) * radius, y, Math.sin(a) * radius));
    pts2.push(new THREE.Vector3(Math.cos(a + Math.PI) * radius, y, Math.sin(a + Math.PI) * radius));
  }
  for (const pts of [pts1, pts2]) {
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, radius * 0.08, 6), mat));
  }
  const rungMat = makeHoloMaterial('#ffffff', 0.6);
  for (let i = 0; i < rungs; i++) {
    const k = (i + 0.5) / rungs;
    const a = k * turns * Math.PI * 2;
    const y = (k - 0.5) * height;
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.03, radius * 0.03, radius * 2, 4), rungMat);
    rung.position.y = y;
    rung.rotation.z = Math.PI / 2;
    rung.rotation.y = -a;
    g.add(rung);
  }
  return g;
}

function network(color: string, nodes = 18, radius = 0.5): THREE.Group {
  const g = new THREE.Group();
  const nodeMat = makeHoloMaterial(color, 1);
  const positions: THREE.Vector3[] = [];
  for (let i = 0; i < nodes; i++) {
    // Fibonacci sphere: even, deterministic distribution
    const y = 1 - (i / (nodes - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963;
    const p = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(radius);
    positions.push(p);
    const n = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.07, 8, 6), nodeMat);
    n.position.copy(p);
    g.add(n);
  }
  const linePts: number[] = [];
  for (let i = 0; i < nodes; i++)
    for (let j = i + 1; j < nodes; j++)
      if (positions[i].distanceTo(positions[j]) < radius * 0.9) linePts.push(...positions[i].toArray(), ...positions[j].toArray());
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })));
  return g;
}

function sun(color: string): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 14), makeHoloMaterial(color, 1)));
  const rayMat = makeHoloMaterial('#ffe066', 0.9);
  for (let i = 0; i < 12; i++) {
    const ray = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.28, 4), rayMat);
    const a = (i / 12) * Math.PI * 2;
    ray.position.set(Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0);
    ray.rotation.z = a - Math.PI / 2;
    g.add(ray);
  }
  return g;
}

function battery(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.8, 24, 1, true), mat));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.1, 16), mat);
  cap.position.y = 0.45;
  g.add(cap);
  for (let i = 0; i < 4; i++) {
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 20), makeHoloMaterial('#c6ff4f', 0.8));
    cell.position.y = -0.3 + i * 0.18;
    g.add(cell);
  }
  return g;
}

function turbine(color: string, scale = 1): Animated {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * scale, 0.06 * scale, 1.4 * scale, 8), mat);
  mast.position.y = 0;
  g.add(mast);
  const rotor = new THREE.Group();
  rotor.position.set(0, 0.7 * scale, 0.06 * scale);
  for (let i = 0; i < 3; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06 * scale, 0.65 * scale, 0.015 * scale), mat);
    blade.position.y = 0.32 * scale;
    const holder = new THREE.Group();
    holder.rotation.z = (i / 3) * Math.PI * 2;
    holder.add(blade);
    rotor.add(holder);
  }
  g.add(rotor);
  return { object: g, update: (dt) => (rotor.rotation.z += dt * 1.6) };
}

function chip(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.6), mat));
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.3), makeHoloMaterial('#ffffff', 0.7));
  g.add(core);
  for (let side = 0; side < 4; side++)
    for (let i = 0; i < 5; i++) {
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.14), mat);
      const off = -0.24 + i * 0.12;
      const holder = new THREE.Group();
      pin.position.set(off, 0, 0.37);
      holder.add(pin);
      holder.rotation.y = (side * Math.PI) / 2;
      g.add(holder);
    }
  g.rotation.x = 0.5;
  return g;
}

function lock(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.45, 0.2), mat);
  body.position.y = -0.15;
  g.add(body);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.04, 8, 24, Math.PI), mat);
  shackle.position.y = 0.08;
  g.add(shackle);
  return g;
}

function phone(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.82, 0.05), mat));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.66), makeHoloMaterial('#ffffff', 0.35));
  screen.position.z = 0.03;
  g.add(screen);
  return g;
}

function planet(color: string, ring = true, radius = 0.32): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 16), makeHoloMaterial(color, 1)));
  if (ring) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(radius * 1.6, radius * 0.06, 6, 48), makeHoloMaterial('#ffd29a', 0.9));
    r.rotation.x = Math.PI / 2.4;
    g.add(r);
  }
  return g;
}

function rocket(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.7, 14), mat));
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.26, 14), mat);
  nose.position.y = 0.48;
  g.add(nose);
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.2, 0.16), mat);
    const h = new THREE.Group();
    fin.position.set(0, -0.28, 0.16);
    h.add(fin);
    h.rotation.y = (i / 3) * Math.PI * 2;
    g.add(h);
  }
  return g;
}

function telescope(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  // Hexagonal segmented mirror
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 1 : 6;
    for (let i = 0; i < count; i++) {
      const hex = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 6), makeHoloMaterial('#ffd36b', 1));
      const a = (i / count) * Math.PI * 2 + Math.PI / 6;
      hex.position.set(Math.cos(a) * 0.21 * ring, Math.sin(a) * 0.21 * ring, 0);
      hex.rotation.x = Math.PI / 2;
      g.add(hex);
    }
  }
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 0.5), mat);
  shield.position.set(0, -0.42, 0.15);
  g.add(shield);
  return g;
}

function people(color: string, count = 5, radius = 0.36): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const p = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.18, 4, 8), mat);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), mat);
    head.position.y = 0.2;
    p.add(body, head);
    p.position.set(Math.cos(a) * radius, -0.1, Math.sin(a) * radius);
    g.add(p);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 6, 40), makeHoloMaterial('#ffffff', 0.6));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.02;
  g.add(ring);
  return g;
}

function globe(color: string): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.4, 18, 12), new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.5 })));
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 16), makeHoloMaterial(color, 0.6)));
  return g;
}

function crossShape(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 0.2), mat));
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.2), mat));
  return g;
}

function molecule(color: string): THREE.Group {
  const g = new THREE.Group();
  const mat = makeHoloMaterial(color, 1);
  const atoms = [
    [0, 0, 0],
    [0.3, 0.2, 0],
    [-0.3, 0.2, 0.05],
    [0, -0.32, 0.1],
    [0.18, 0.45, -0.15],
  ];
  for (const [x, y, z] of atoms) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), mat);
    s.position.set(x, y, z);
    g.add(s);
  }
  for (let i = 1; i < atoms.length; i++) {
    const a = new THREE.Vector3(...(atoms[i === 4 ? 1 : 0] as [number, number, number]));
    const b = new THREE.Vector3(...(atoms[i] as [number, number, number]));
    const len = a.distanceTo(b);
    const bond = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, len, 6), makeHoloMaterial('#ffffff', 0.5));
    bond.position.copy(a).add(b).multiplyScalar(0.5);
    bond.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.add(bond);
  }
  return g;
}

/** Pick a model from the exhibit's theme and type keywords. */
export function makeExhibitModel(theme: ThemeId, type: string, color: string): Animated {
  const t = type.toLowerCase();
  const spin = (o: THREE.Object3D, speed = 0.6): Animated => ({ object: o, update: (dt) => (o.rotation.y += dt * speed) });
  switch (theme) {
    case 'health':
      if (t.includes('gene') || t.includes('biotech')) return spin(helix(color));
      if (t.includes('computational') || t.includes('open_science') || t.includes('quality')) return spin(molecule(color));
      if (t.includes('vaccine') || t.includes('immuno')) return spin(molecule(color), 0.9);
      if (t.includes('rehab')) return spin(people(color, 3, 0.25));
      return spin(crossShape(color));
    case 'ai':
      if (t.includes('dataset')) return spin(chip(color));
      if (t.includes('responsible') || t.includes('trust')) return spin(lock(color));
      if (t.includes('scientific')) return spin(molecule(color));
      return spin(network(color), 0.4);
    case 'energy':
      if (t.includes('wind')) return turbine(color);
      if (t.includes('storage')) return spin(battery(color));
      if (t.includes('fusion')) return spin(planet('#ffb347', false, 0.3), 1.2);
      if (t.includes('policy') || t.includes('climate') || t.includes('transition')) return spin(globe(color));
      return spin(sun(color), 0.3);
    case 'digital':
      if (t.includes('mobile')) return spin(phone(color));
      if (t.includes('security') || t.includes('quantum') || t.includes('crypt')) return spin(lock(color));
      if (t.includes('blockchain')) return spin(network(color, 10, 0.4));
      return spin(chip(color));
    case 'space':
      if (t.includes('telescope') || t.includes('astronomy') || t.includes('cosmology')) return spin(telescope(color), 0.4);
      if (t.includes('spaceflight') || t.includes('robotics') || t.includes('defense')) return spin(rocket(color));
      return spin(planet(color));
    case 'humanity':
      if (t.includes('rights') || t.includes('inclusion') || t.includes('assistive')) return spin(people(color));
      if (t.includes('digital') || t.includes('education')) return spin(chip(color));
      return spin(globe(color), 0.3);
  }
}

/** The large signature installation at the back of each world. */
export function makeCenterpiece(theme: ThemeId, color: string, color2: string): Animated {
  switch (theme) {
    case 'health': {
      const g = new THREE.Group();
      const h = helix(color, 4, 9, 1.4, 44);
      h.position.y = 5;
      g.add(h);
      const h2 = helix(color2, 3, 6, 0.8, 24);
      h2.position.set(-6, 3.5, 2);
      g.add(h2);
      const h3 = helix(color2, 3, 6, 0.8, 24);
      h3.position.set(6, 3.5, 2);
      g.add(h3);
      return {
        object: g,
        update: (dt) => {
          h.rotation.y += dt * 0.25;
          h2.rotation.y -= dt * 0.35;
          h3.rotation.y += dt * 0.35;
        },
      };
    }
    case 'ai': {
      const g = new THREE.Group();
      const n = network(color, 90, 4);
      n.position.y = 5.5;
      g.add(n);
      const inner = network(color2, 30, 2);
      inner.position.y = 5.5;
      g.add(inner);
      return {
        object: g,
        update: (dt, t) => {
          n.rotation.y += dt * 0.08;
          inner.rotation.y -= dt * 0.2;
          inner.rotation.x = Math.sin(t * 0.3) * 0.3;
        },
      };
    }
    case 'energy': {
      const g = new THREE.Group();
      const turbines: Animated[] = [];
      for (let i = 0; i < 3; i++) {
        const tb = turbine(color, 4.2);
        tb.object.position.set(-7 + i * 7, 0.7 * 4.2, -1 - (i % 2) * 2);
        g.add(tb.object);
        turbines.push(tb);
      }
      // Solar field
      const panelMat = new THREE.MeshStandardMaterial({ color: '#0d2a4a', metalness: 0.7, roughness: 0.2, emissive: '#0a3a66', emissiveIntensity: 0.5 });
      for (let i = 0; i < 8; i++) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(2, 0.06, 1.2), panelMat);
        p.position.set(-7 + i * 2, 0.9, 3.5);
        p.rotation.x = -0.5;
        p.castShadow = true;
        g.add(p);
      }
      const s = sun('#ffd23f');
      s.scale.setScalar(2.4);
      s.position.set(0, 6.6, -4.5);
      g.add(s);
      return { object: g, update: (dt, t) => (turbines.forEach((tb) => tb.update(dt, t)), (s.rotation.z += dt * 0.1)) };
    }
    case 'digital': {
      const g = new THREE.Group();
      const towerMat = new THREE.MeshStandardMaterial({ color: '#0b1a35', metalness: 0.8, roughness: 0.3 });
      const ledMat = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      for (let i = 0; i < 7; i++) {
        const h = 4 + (i % 3) * 1.8;
        const tower = new THREE.Mesh(new THREE.BoxGeometry(1.4, h, 1.4), towerMat);
        tower.position.set(-9 + i * 3, h / 2, -1 - (i % 2) * 1.5);
        tower.castShadow = true;
        g.add(tower);
        for (let k = 0; k < Math.floor(h / 0.5); k++) {
          const led = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 0.02), ledMat);
          led.position.set(tower.position.x, 0.3 + k * 0.5, tower.position.z + 0.71);
          g.add(led);
        }
      }
      // Data streams
      const streams = new THREE.Group();
      const streamMat = makeHoloMaterial(color2, 1);
      for (let i = 0; i < 40; i++) {
        const bit = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.08), streamMat);
        bit.position.set(-10 + Math.random() * 20, Math.random() * 10, -2 + Math.random() * 4);
        bit.userData.speed = 1 + Math.random() * 2;
        streams.add(bit);
      }
      g.add(streams);
      return {
        object: g,
        update: (dt) => {
          for (const b of streams.children) {
            b.position.y += dt * b.userData.speed;
            if (b.position.y > 10) b.position.y = 0;
          }
        },
      };
    }
    case 'space': {
      const g = new THREE.Group();
      const p = planet(color, true, 3);
      p.position.set(0, 7, -2);
      p.rotation.z = 0.3;
      g.add(p);
      const moon = planet('#cfd8ff', false, 0.7);
      g.add(moon);
      return {
        object: g,
        update: (dt, t) => {
          p.rotation.y += dt * 0.08;
          moon.position.set(Math.cos(t * 0.25) * 7, 7 + Math.sin(t * 0.25) * 1.5, -2 + Math.sin(t * 0.25) * 3);
        },
      };
    }
    case 'humanity': {
      const g = new THREE.Group();
      const circle = people(color, 12, 3.2);
      circle.scale.setScalar(2.2);
      circle.position.y = 1.2;
      g.add(circle);
      const gl = globe(color2);
      gl.scale.setScalar(4);
      gl.position.y = 6.5;
      g.add(gl);
      return { object: g, update: (dt) => ((gl.rotation.y += dt * 0.15), (circle.rotation.y -= dt * 0.05)) };
    }
  }
}
