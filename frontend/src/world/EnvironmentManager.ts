import * as THREE from 'three';
import type { Engine } from '../core/Engine';
import type { Location } from '../core/Store';
import type { Environment } from './Environment';

/**
 * Owns the active 3D place. Only one environment exists at a time: leaving a place disposes its
 * geometry, materials and textures, so the six worlds are never all in memory together.
 */
export class EnvironmentManager {
  current: Environment | null = null;
  private busy = false;

  constructor(
    private engine: Engine,
    private factory: (loc: Location) => Environment,
    private fadeEl: HTMLElement,
  ) {}

  isBusy(): boolean {
    return this.busy;
  }

  /**
   * Fade out → dispose the old place → build the new one → `onReady` (place the player) → fade in.
   * With `instant`, no fade (reduced-motion mode).
   */
  async goTo(loc: Location, onReady: (env: Environment) => void, instant = false): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!instant) await this.fade(1);
      if (this.current) {
        this.engine.scene.remove(this.current.root);
        this.current.dispose();
        this.current = null;
      }
      // Yield a frame so the fade is painted before the (synchronous) build.
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      let env: Environment;
      try {
        env = this.factory(loc);
      } catch (err) {
        console.error(`[EnvironmentManager] Failed to build "${loc}", falling back to the hall.`, err);
        if (loc === 'hall') throw err;
        env = this.factory('hall');
      }
      this.current = env;
      this.engine.scene.add(env.root);
      this.engine.scene.background = new THREE.Color(env.background);
      this.engine.scene.fog = new THREE.Fog(env.fog.color, env.fog.near, env.fog.far);
      onReady(env);
      // Compile shaders before revealing the scene to avoid a hitch on the first frame.
      this.engine.renderer.compile(this.engine.scene, this.engine.camera);
      if (!instant) await this.fade(0);
    } finally {
      this.busy = false;
    }
  }

  private fade(to: 0 | 1): Promise<void> {
    return new Promise((resolve) => {
      this.fadeEl.classList.toggle('on', to === 1);
      setTimeout(resolve, 420);
    });
  }
}
