import type * as THREE from 'three';
import type { Location, Quality } from '../core/Store';
import type { CollisionWorld } from './Collision';

export interface Interactable {
  id: string;
  /** World position used for proximity tests. */
  position: THREE.Vector3;
  /** Distance at which the prompt appears. */
  radius: number;
  /** Shown as "E · <prompt>". */
  prompt: string;
  /** Spoken / announced description for screen readers. */
  description?: string;
  onInteract(): void;
  setHighlighted?(on: boolean): void;
}

export interface EnvContext {
  year: number;
  quality: Quality;
  reducedMotion: boolean;
}

/** One loadable 3D place: the central hall or a thematic world. */
export interface Environment {
  readonly id: Location;
  readonly root: THREE.Group;
  readonly collision: CollisionWorld;
  readonly spawn: { x: number; z: number; facing: number; cameraYaw: number };
  readonly background: THREE.ColorRepresentation;
  readonly fog: { color: THREE.ColorRepresentation; near: number; far: number };
  interactables(): Interactable[];
  update(dt: number, t: number, playerPos: THREE.Vector3): void;
  setYear(year: number): void;
  dispose(): void;
}
