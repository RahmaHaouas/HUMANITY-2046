import { THEMES } from '../data/themes';
import type { Location } from '../core/Store';
import type { Avatar } from '../avatar/Avatar';
import type { AmbientAudio } from '../core/AmbientAudio';

const HALL = { color: '#3ff2ff', color2: '#b46bff' };

/**
 * Applies a place's identity everywhere at once: interface accent colours, avatar outfit and the
 * ambient soundscape. Environments themselves are built by the EnvironmentManager.
 */
export class ThemeManager {
  constructor(
    private avatar: Avatar,
    private audio: AmbientAudio,
  ) {}

  apply(loc: Location): void {
    const c = loc === 'hall' ? HALL : THEMES[loc];
    const root = document.documentElement;
    root.style.setProperty('--accent', c.color);
    root.style.setProperty('--accent-2', c.color2);
    root.dataset.place = loc;
    this.avatar.setOutfit(loc === 'hall' ? 'explorer' : loc);
    this.audio.setPlace(loc);
  }
}
