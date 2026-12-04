import * as THREE from 'three';

export const DISPLAY_FONT = '"Orbitron", "Segoe UI", sans-serif';
export const BODY_FONT = '"Inter Variable", "Segoe UI", system-ui, sans-serif';

export interface PanelOptions {
  width?: number; // world units
  height?: number;
  title?: string;
  subtitle?: string;
  body?: string;
  badge?: string;
  color?: string;
  align?: CanvasTextAlign;
  titleSize?: number;
  bodySize?: number;
  frame?: boolean;
  resolution?: number; // px per world unit
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    lines.push(line);
  }
  return lines;
}

/** A floating holographic panel rendered from a canvas (cheap, crisp, no font files in WebGL). */
export function makePanel(opts: PanelOptions): THREE.Mesh {
  const w = opts.width ?? 4;
  const h = opts.height ?? 2;
  const res = opts.resolution ?? 160;
  const color = opts.color ?? '#5ff5ff';
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * res);
  canvas.height = Math.round(h * res);
  const ctx = canvas.getContext('2d')!;
  const pad = canvas.width * 0.06;

  if (opts.frame !== false) {
    const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, 'rgba(10,30,60,0.78)');
    g.addColorStop(1, 'rgba(5,10,30,0.55)');
    ctx.fillStyle = g;
    roundRect(ctx, 4, 4, canvas.width - 8, canvas.height - 8, 18);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalAlpha = 1;
    // Corner accents
    ctx.fillStyle = color;
    const c = 26;
    ctx.fillRect(4, 4, c, 5);
    ctx.fillRect(4, 4, 5, c);
    ctx.fillRect(canvas.width - 4 - c, canvas.height - 9, c, 5);
    ctx.fillRect(canvas.width - 9, canvas.height - 4 - c, 5, c);
    // Scan lines
    ctx.globalAlpha = 0.06;
    for (let y = 0; y < canvas.height; y += 6) ctx.fillRect(0, y, canvas.width, 2);
    ctx.globalAlpha = 1;
  }

  const align = opts.align ?? 'left';
  const x = align === 'center' ? canvas.width / 2 : pad;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  let y = pad * 0.8;

  if (opts.badge) {
    ctx.font = `700 ${Math.round(res * 0.13)}px ${BODY_FONT}`;
    const bw = ctx.measureText(opts.badge).width + 28;
    const bx = align === 'center' ? x - bw / 2 : x;
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.18;
    roundRect(ctx, bx, y, bw, res * 0.22, 8);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.fillText(opts.badge, bx + 14, y + res * 0.045);
    ctx.textAlign = align;
    y += res * 0.34;
  }
  if (opts.title) {
    const size = Math.round(res * (opts.titleSize ?? 0.28));
    ctx.font = `700 ${size}px ${DISPLAY_FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = color;
    ctx.shadowBlur = 18;
    for (const line of wrap(ctx, opts.title, canvas.width - pad * 2)) {
      ctx.fillText(line, x, y);
      y += size * 1.18;
    }
    ctx.shadowBlur = 0;
    y += size * 0.2;
  }
  if (opts.subtitle) {
    const size = Math.round(res * 0.15);
    ctx.font = `600 ${size}px ${BODY_FONT}`;
    ctx.fillStyle = color;
    for (const line of wrap(ctx, opts.subtitle, canvas.width - pad * 2)) {
      ctx.fillText(line, x, y);
      y += size * 1.3;
    }
    y += size * 0.4;
  }
  if (opts.body) {
    const size = Math.round(res * (opts.bodySize ?? 0.14));
    ctx.font = `400 ${size}px ${BODY_FONT}`;
    ctx.fillStyle = 'rgba(225,240,255,0.92)';
    for (const line of wrap(ctx, opts.body, canvas.width - pad * 2)) {
      if (y + size > canvas.height - pad * 0.5) break;
      ctx.fillText(line, x, y);
      y += size * 1.38;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.renderOrder = 5;
  return mesh;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Fresnel + scanline hologram material (additive). */
export function makeHoloMaterial(color: THREE.ColorRepresentation, opacity = 0.9): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vWorld;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), vView)), 2.0);
        float scan = 0.55 + 0.45 * sin(vWorld.y * 38.0 - uTime * 4.0);
        float a = (0.18 + fres * 0.9) * (0.7 + 0.3 * scan) * uOpacity;
        gl_FragColor = vec4(uColor * (0.6 + fres * 1.6), a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/** Swirling energy surface used inside portal rings. */
export function makePortalMaterial(c1: THREE.ColorRepresentation, c2: THREE.ColorRepresentation): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uC1: { value: new THREE.Color(c1) },
      uC2: { value: new THREE.Color(c2) },
      uActive: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uC1;
      uniform vec3 uC2;
      uniform float uActive;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        float swirl = a + r * 4.0 - uTime * (0.6 + uActive * 1.2);
        float n = noise(vec2(swirl * 1.6, r * 5.0 - uTime * 0.7)) * 0.6 + noise(vec2(swirl * 4.0, r * 9.0)) * 0.4;
        float bands = smoothstep(0.35, 0.95, n);
        vec3 col = mix(uC2, uC1, bands);
        float core = smoothstep(0.65, 0.0, r);
        float edge = smoothstep(0.75, 1.0, r);
        col += vec3(1.0) * core * 0.35;
        float alpha = (0.3 + bands * 0.45 + edge * 0.5) * (0.7 + uActive * 0.15);
        gl_FragColor = vec4(col * (0.95 + uActive * 0.35), alpha * (1.0 - smoothstep(0.96, 1.0, r)));
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/** Procedural grid floor texture. */
export function makeGridTexture(color: string, base = '#050a18', cells = 8): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  const step = size / cells;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.16;
  ctx.lineWidth = 2;
  for (let i = 0; i <= cells; i++) {
    ctx.beginPath();
    ctx.moveTo(i * step, 0);
    ctx.lineTo(i * step, size);
    ctx.moveTo(0, i * step);
    ctx.lineTo(size, i * step);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = color;
  for (let i = 0; i <= cells; i++) for (let j = 0; j <= cells; j++) ctx.fillRect(i * step - 2, j * step - 2, 4, 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Soft round sprite for particles. */
export function makeDotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Rising ambient particles inside a cylinder. Call update(dt). */
export class ParticleField extends THREE.Points {
  private speeds: Float32Array;
  constructor(
    count: number,
    radius: number,
    private height: number,
    color: THREE.ColorRepresentation,
    size = 0.12,
  ) {
    const pos = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(Math.random()) * radius;
      const a = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * height;
      pos[i * 3 + 2] = Math.sin(a) * r;
      speeds[i] = 0.15 + Math.random() * 0.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    super(
      geo,
      new THREE.PointsMaterial({
        size,
        map: makeDotTexture(),
        color,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
    this.speeds = speeds;
    this.frustumCulled = false;
  }
  update(dt: number): void {
    const attr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = attr.array as Float32Array;
    for (let i = 0; i < this.speeds.length; i++) {
      a[i * 3 + 1] += this.speeds[i] * dt;
      if (a[i * 3 + 1] > this.height) a[i * 3 + 1] = 0;
    }
    attr.needsUpdate = true;
  }
}

/** Dispose of every GPU resource below `root`. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      if (mat instanceof THREE.ShaderMaterial) {
        for (const u of Object.values(mat.uniforms)) if (u.value instanceof THREE.Texture) u.value.dispose();
      }
      mat.dispose();
    }
  });
}

/** Collect every ShaderMaterial with a uTime uniform so it can be animated in one place. */
export function collectTimeUniforms(root: THREE.Object3D): { value: number }[] {
  const out: { value: number }[] = [];
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    const mats = m ? (Array.isArray(m) ? m : [m]) : [];
    for (const mat of mats) if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uTime) out.push(mat.uniforms.uTime);
  });
  return out;
}
