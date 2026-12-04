import * as THREE from 'three';
import { FIRST_YEAR, LAST_YEAR } from '../data/types';
import type { Avatar, AvatarLook } from './Avatar';

export interface EvolutionProfile {
  /** Age of the explorer in 2006. Configurable by the visitor. */
  startAge: number;
  /** Whether facial hair grows with age. */
  facialHair: boolean;
  /** Visitor-chosen build (0.9 slim … 1.12 broad). */
  build: number;
}

const smooth = (a: number, b: number, x: number): number => THREE.MathUtils.smoothstep(x, a, b);

/**
 * Turns a year into a believable age, then an age into body, face and equipment parameters.
 *
 * The explorer is the same person at every year: identity (skin tone, eye colour, hair colour, build)
 * never changes, only age-driven features do. Changes are interpolated over time, so moving along
 * the timeline shows a gradual transformation rather than a model swap.
 */
export class AvatarEvolutionManager {
  private current: AvatarLook;
  private target: AvatarLook;
  private year = FIRST_YEAR;

  constructor(
    private avatar: Avatar,
    private profile: EvolutionProfile = { startAge: 20, facialHair: true, build: 1 },
  ) {
    this.target = AvatarEvolutionManager.lookFor(this.ageAt(FIRST_YEAR), FIRST_YEAR, this.profile);
    this.current = { ...this.target };
    this.avatar.setLook(this.current);
  }

  setProfile(p: Partial<EvolutionProfile>, immediate = false): void {
    this.profile = { ...this.profile, ...p };
    this.setYear(this.year, immediate);
  }

  getProfile(): EvolutionProfile {
    return { ...this.profile };
  }

  ageAt(year: number): number {
    return this.profile.startAge + (year - FIRST_YEAR);
  }

  setYear(year: number, immediate = false): void {
    this.year = year;
    this.target = AvatarEvolutionManager.lookFor(this.ageAt(year), year, this.profile);
    if (immediate) {
      this.current = { ...this.target };
      this.avatar.setLook(this.current);
    }
  }

  /** Smoothly converge the displayed look on the target look. */
  update(dt: number, reducedMotion: boolean): void {
    const rate = reducedMotion ? 40 : 2.2;
    let moving = false;
    const cur = this.current as unknown as Record<string, number>;
    const tgt = this.target as unknown as Record<string, number>;
    for (const k of Object.keys(tgt)) {
      const next = THREE.MathUtils.damp(cur[k], tgt[k], rate, dt);
      if (Math.abs(next - tgt[k]) > 1e-4) moving = true;
      cur[k] = Math.abs(next - tgt[k]) < 1e-4 ? tgt[k] : next;
    }
    if (moving || this.dirty) {
      this.avatar.setLook(this.current);
      this.dirty = moving;
    }
  }
  private dirty = true;

  /**
   * Age → appearance. Pure function (unit-testable). Values follow ordinary human ageing:
   * growth until ~20, stable adulthood, greying from the mid-30s, wrinkles from ~30, reading
   * glasses after ~45, slight loss of stature and a more forward posture after ~55.
   */
  static lookFor(age: number, year: number, p: EvolutionProfile): AvatarLook {
    const growth = smooth(10, 20, age); // 0 child … 1 adult
    const aging = smooth(55, 80, age);
    return {
      legLength: THREE.MathUtils.lerp(0.78, 1, growth) - aging * 0.025,
      torsoLength: THREE.MathUtils.lerp(0.84, 1, growth) - aging * 0.02,
      shoulderWidth: THREE.MathUtils.lerp(0.84, 1, smooth(12, 22, age)) + smooth(25, 45, age) * 0.03,
      build: p.build * (1 + smooth(28, 55, age) * 0.06),
      headScale: THREE.MathUtils.lerp(1.12, 1, growth),
      posture: aging * 0.22,
      greyHair: smooth(34, 66, age) * 0.95,
      hairline: smooth(38, 70, age) * 0.6,
      wrinkles: smooth(30, 72, age),
      beard: p.facialHair ? smooth(16, 26, age) * (0.35 + smooth(28, 40, age) * 0.6) : 0,
      glasses: age >= 46 ? 1 : 0,
      techLevel: (year - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR),
      gaitSpeed: 1 - aging * 0.12,
    };
  }

  /** A short human-readable description (used by screen readers and the HUD). */
  describe(): string {
    const age = Math.round(this.ageAt(this.year));
    const L = this.target;
    const parts = [`Explorer aged ${age}`];
    if (L.greyHair > 0.5) parts.push('greying hair');
    else if (L.greyHair > 0.15) parts.push('first grey hairs');
    if (L.wrinkles > 0.4) parts.push('lines of experience');
    if (L.glasses > 0.5) parts.push('reading glasses');
    if (L.techLevel > 0.85) parts.push('full 2040s equipment');
    else if (L.techLevel > 0.45) parts.push('advanced equipment');
    return parts.join(', ');
  }
}
