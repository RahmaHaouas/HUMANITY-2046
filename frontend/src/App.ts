import * as THREE from 'three';
import { Avatar } from './avatar/Avatar';
import { AvatarEvolutionManager } from './avatar/AvatarEvolutionManager';
import { PlayerController } from './avatar/PlayerController';
import { ThirdPersonCamera } from './avatar/ThirdPersonCamera';
import { AmbientAudio } from './core/AmbientAudio';
import { Engine } from './core/Engine';
import { Input } from './core/Input';
import { Store, type Location, type Settings } from './core/Store';
import { DataService } from './data/DataService';
import { THEMES } from './data/themes';
import { LAST_HISTORICAL_YEAR, THEME_IDS, type ThemeId } from './data/types';
import { Progression } from './game/Progression';
import { lang, t } from './mnemo/i18n';
import { MnemoController } from './mnemo/MnemoController';
import { MnemoModel } from './mnemo/MnemoModel';
import { Announcer, h } from './ui/dom';
import { ExhibitPanel, labelBadge } from './ui/ExhibitPanel';
import { HUD, InteractPrompt, Toast } from './ui/HUD';
import { openMenu, openSettings } from './ui/Menu';
import { Modals } from './ui/Modal';
import { Timeline } from './ui/Timeline';
import { YearPanel, openCompare } from './ui/YearPanel';
import type { Environment, Interactable } from './world/Environment';
import { EnvironmentManager } from './world/EnvironmentManager';
import { Hall } from './world/Hall';
import { ThemeManager } from './world/ThemeManager';
import { WorldRoom } from './world/WorldRoom';

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

const isTheme = (l: Location): l is ThemeId => l !== 'hall';

/** Composition root: creates every system and connects them through the Store and explicit actions. */
export class App {
  private ui: HTMLElement;
  private canvas: HTMLCanvasElement;
  private fadeEl: HTMLElement;
  private announcer: Announcer;
  private hud: HUD;
  private timeline: Timeline;
  private yearPanel: YearPanel;
  private exhibitPanel: ExhibitPanel;
  private prompt = new InteractPrompt();
  private toast = new Toast();
  private audio = new AmbientAudio();
  readonly mnemo: MnemoController;
  readonly progression: Progression;

  // 3D (created only in 3D mode)
  private engine: Engine | null = null;
  private avatar: Avatar | null = null;
  private player: PlayerController | null = null;
  private cam: ThirdPersonCamera | null = null;
  private evolution: AvatarEvolutionManager | null = null;
  private envs: EnvironmentManager | null = null;
  private themes: ThemeManager | null = null;
  private owl: MnemoModel | null = null;
  private focused: Interactable | null = null;
  private lastMenuAt = 0;
  mode: '3d' | 'list' | null = null;

  constructor(root: HTMLElement) {
    this.canvas = h('canvas', { id: 'scene', tabindex: 0, 'aria-label': '3D museum view. Use W A S D to move, E to interact, Escape for the menu.' });
    this.ui = h('div', { id: 'ui' });
    this.fadeEl = h('div', { class: 'fade', 'aria-hidden': 'true' });
    root.append(this.canvas, this.ui, this.fadeEl);
    Modals.mount(this.ui);
    this.announcer = new Announcer(this.ui);

    const yearActions = {
      openExhibit: (id: string) => this.openExhibit(id),
      setYear: (y: number) => this.setYear(y),
      setFilter: (th: ThemeId | null) => Store.set({ timelineTheme: th }),
    };
    this.hud = new HUD({
      openMenu: () => this.openMenu(),
      openSettings: () => openSettings(),
      openMnemo: () => this.mnemo.ui.toggleChat(),
      toggleFreeVisit: () => this.progression.setFreeVisit(!Store.get().progress.freeVisit),
    });
    this.yearPanel = new YearPanel(yearActions);
    this.timeline = new Timeline({
      setYear: (y) => this.setYear(y),
      setFilter: (th) => Store.set({ timelineTheme: th }),
      toggleYearPanel: () => this.yearPanel.toggle(),
      compare: () => openCompare(yearActions),
    });
    this.exhibitPanel = new ExhibitPanel({
      travelToYear: (y) => this.setYear(y),
      onOpen: (id) => this.progression.onOpened(id),
      extraActions: (e) => [
        h('button', { class: 'btn', 'data-focus': 'mnemo-explain', onclick: () => void this.mnemo.explain(e.id) }, lang() === 'fr' ? '🦉 Mnémo explique' : '🦉 Mnémo explains'),
      ],
    });

    this.mnemo = new MnemoController({
      goTo: (loc) => this.goTo(loc),
      setYear: (y) => this.setYear(y),
      openExhibit: (id) => this.openExhibit(id),
      explain: (id) => void this.mnemo.explain(id),
      showPerson: (id) => this.showPerson(id),
      focusTimeline: () => this.timeline.focus(),
      startQuiz: () => this.progression.practice(),
      nextExhibit: () => this.nextExhibit(),
      setVoice: () => undefined, // provided by the controller itself
      setDiscreet: () => undefined,
      currentExhibit: () => this.currentExhibit(),
      isModalOpen: () => Modals.isOpen(),
    });
    this.progression = new Progression({
      mnemo: this.mnemo,
      enter: (theme) => this.travel(theme),
      openExhibit: (id) => this.openExhibit(id),
    });

    this.ui.append(
      h('a', { class: 'skip-link', href: '#year-panel', onclick: (e: Event) => (e.preventDefault(), this.yearPanel.toggle(true), (document.querySelector('#year-panel .btn') as HTMLElement | null)?.focus()) }, 'Skip to the list of exhibitions'),
      this.hud.el,
      this.yearPanel.el,
      this.prompt.el,
      this.toast.el,
      this.timeline.el,
      this.mnemo.ui.el,
    );

    let previousYear = Store.get().year;
    Store.subscribe((s, changed) => {
      if (changed.has('settings')) this.applySettings();
      if (changed.has('year')) {
        this.onYearChanged(s.year);
        this.mnemo.onYear(s.year, previousYear);
        previousYear = s.year;
      }
      if (changed.has('location')) this.mnemo.onLocation(s.location);
    });
    for (const ev of ['keydown', 'pointermove', 'pointerdown', 'wheel']) addEventListener(ev, () => this.mnemo.onActivity(), { passive: true });
    setInterval(() => this.mnemo.tick(), 5000);

    this.applySettings();
    this.exposeTestHooks();
    this.showIntro();
  }

  // ------------------------------------------------------------------ intro

  private showIntro(): void {
    const has3d = webglAvailable();
    const intro = h(
      'div',
      { class: 'intro', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'intro-title' },
      h(
        'div',
        { class: 'intro-inner' },
        h('p', { class: 'eyebrow' }, 'THE LIVING MUSEUM OF HUMANITY'),
        h('h1', { id: 'intro-title' }, 'HUMANITY ', h('b', {}, '2046')),
        h('p', { class: 'intro-tag' }, 'Explore the past. Experience the present. Shape the future.'),
        h(
          'p',
          { class: 'intro-text' },
          'Become the explorer who travels through forty years of human progress, from 2006 to 2046, across six worlds. As you move through time, your explorer ages with you. Mnémo, the owl archivist, guides you.',
        ),
        h(
          'div',
          { class: 'intro-actions' },
          h('button', { class: 'btn primary big', id: 'enter-3d', disabled: !has3d, onclick: () => this.enter('3d', intro) }, '▶ Enter the museum'),
          h('button', { class: 'btn ghost', id: 'enter-list', onclick: () => this.enter('list', intro) }, 'Explore without 3D (list view)'),
        ),
        !has3d ? h('p', { class: 'warn-box pending' }, 'Your browser cannot display 3D graphics (WebGL is unavailable). The list view gives access to every exhibition.') : '',
        h(
          'ul',
          { class: 'intro-keys', 'aria-label': 'Controls' },
          ...[
            ['WASD', 'move'],
            ['Mouse', 'look'],
            ['Shift', 'run'],
            ['Space', 'jump'],
            ['E', 'interact'],
            ['Esc', 'menu'],
          ].map(([k, v]) => h('li', {}, h('kbd', {}, k), ' ', v)),
        ),
        h(
          'p',
          { class: 'intro-legend' },
          h('span', { class: 'label-badge pending' }, 'HISTORY · PENDING CURATOR REVIEW'),
          h('span', { class: 'label-badge history' }, 'VERIFIED HISTORY'),
          h('span', { class: 'label-badge future' }, 'FUTURE SCENARIO'),
          h('span', { class: 'label-badge fiction' }, 'FICTIONAL INNOVATION'),
        ),
      ),
    );
    this.ui.append(intro);
    Store.set({ uiBlocking: true });
    requestAnimationFrame(() => intro.querySelector<HTMLButtonElement>(has3d ? '#enter-3d' : '#enter-list')?.focus());
  }

  private enter(mode: '3d' | 'list', intro: HTMLElement): void {
    intro.classList.add('leaving');
    setTimeout(() => intro.remove(), 500);
    Store.set({ uiBlocking: false });
    this.audio.start();
    this.audio.setVolume(Store.get().settings.ambientVolume);
    if (mode === '3d') {
      try {
        this.start3D();
        return;
      } catch (err) {
        console.error('[App] 3D start failed, switching to the list view.', err);
        this.toast.show('3D unavailable', 'Showing the list view instead', 4000);
      }
    }
    this.startList();
  }

  private startList(): void {
    this.mode = 'list';
    document.body.classList.add('no3d');
    this.canvas.hidden = true;
    this.yearPanel.toggle(true);
    this.announcer.say('List view. Use the timeline to choose a year; exhibitions of that year are listed in the panel. Mnémo is at the bottom left.');
    this.mnemo.onLocation('hall');
    this.timeline.focus();
  }

  // ------------------------------------------------------------------ 3D

  private start3D(): void {
    this.mode = '3d';
    const engine = (this.engine = new Engine(this.canvas));
    engine.setQuality(Store.get().settings.quality);
    const input = new Input(this.canvas);
    const avatar = (this.avatar = new Avatar());
    engine.scene.add(avatar);
    this.owl = new MnemoModel();
    engine.scene.add(this.owl);
    this.mnemo.attachModel(this.owl);
    this.player = new PlayerController(avatar, input);
    this.cam = new ThirdPersonCamera(engine.camera, input);
    this.evolution = new AvatarEvolutionManager(avatar);
    this.evolution.setYear(Store.get().year, true);
    this.hud.setAgeText(`· explorer aged ${Math.round(this.evolution.ageAt(Store.get().year))}`);
    this.themes = new ThemeManager(avatar, this.audio);
    this.envs = new EnvironmentManager(engine, (loc) => this.buildEnvironment(loc), this.fadeEl);

    input.on('KeyE', () => this.interact());
    input.on('Escape', () => this.openMenu());
    document.addEventListener('pointerlockchange', () => {
      // Browsers swallow the Escape key that releases the pointer lock: treat the release as "menu".
      if (!document.pointerLockElement && !Store.get().uiBlocking && this.mode === '3d' && document.hasFocus()) this.openMenu();
    });

    engine.onFrame((dt, tt) => this.frame(dt, tt));
    engine.start();
    void this.travel('hall', true);
  }

  private buildEnvironment(loc: Location): Environment {
    const s = Store.get();
    const ctx = { year: s.year, quality: s.settings.quality, reducedMotion: s.settings.reducedMotion };
    if (loc === 'hall') {
      return new Hall(
        {
          enterWorld: (th) => void this.goTo(th),
          openTimeline: () => this.timeline.focus(),
          portalLabel: (th) => this.progression.portalHint(th),
        },
        ctx,
      );
    }
    return new WorldRoom(
      loc,
      { returnToHall: () => void this.goTo('hall'), openExhibit: (id) => this.openExhibit(id), setYear: (y) => this.setYear(y) },
      ctx,
    );
  }

  /**
   * Requested move (portal, menu, Mnémo). Leaving a world marks it for Mnémo's question;
   * entering a new world goes through the progression gate.
   */
  async goTo(loc: Location): Promise<void> {
    const from = Store.get().location;
    if (this.mode === 'list') {
      Store.set({ timelineTheme: loc === 'hall' ? null : loc });
      return;
    }
    if (loc === from || this.envs?.isBusy()) return;
    if (isTheme(from)) this.progression.onLeftWorld(from);
    if (isTheme(loc)) await this.progression.requestWorld(loc);
    else await this.travel(loc);
  }

  /** Physical travel: fade, rebuild the place, place the explorer. No gate. */
  private async travel(loc: Location, first = false): Promise<void> {
    if (!this.envs || this.envs.isBusy()) return;
    const instant = Store.get().settings.reducedMotion;
    // An exhibition panel belongs to the room being left (e.g. "take me to space" asked while reading one).
    Modals.closeAll();
    this.focused?.setHighlighted?.(false);
    this.focused = null;
    this.prompt.show(null);
    await this.envs.goTo(
      loc,
      (env) => {
        this.player!.world = env.collision;
        this.cam!.world = env.collision;
        this.player!.teleport(env.spawn.x, env.spawn.z, env.spawn.facing);
        this.cam!.snap(this.avatar!.position, env.spawn.cameraYaw);
        const prevFilter = Store.get().timelineTheme;
        Store.set({ location: loc, timelineTheme: loc === 'hall' ? (first ? null : prevFilter) : loc });
        this.themes!.apply(loc);
      },
      instant,
    );
    if (first) this.mnemo.onLocation('hall');
    if (loc === 'hall') {
      this.toast.show('MAIN HALL', 'Choose a portal or travel through time');
      this.announcer.say('You are in the Main Hall. Six portals lead to the six worlds. The timeline console is in front of the central sphere.');
    } else {
      const def = THEMES[loc];
      this.toast.show(def.name.toUpperCase(), def.tagline);
      this.announcer.say(`Your explorer now wears a ${def.outfit}.`);
    }
    if (!first) this.audio.chime(0.75);
  }

  private frame(dt: number, tt: number): void {
    const env = this.envs?.current;
    if (!env || !this.player || !this.cam || !this.avatar) return;
    const s = Store.get();
    const rm = s.settings.reducedMotion;
    this.player.enabled = !s.uiBlocking && !this.envs!.isBusy();
    this.player.cameraYaw = this.cam.yaw;
    this.player.update(dt, rm);
    this.cam.sensitivity = s.settings.mouseSensitivity;
    this.cam.invertY = s.settings.invertY;
    this.cam.update(dt, this.avatar.position, this.player.speed);
    this.evolution!.update(dt, rm);
    this.owl?.update(dt, this.avatar.position, this.engine!.camera, rm);
    env.update(dt, tt, this.avatar.position);
    this.updateFocus(env);
  }

  /** Nearest interactable within reach gets the prompt and the highlight. */
  private updateFocus(env: Environment): void {
    const p = this.avatar!.position;
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const it of env.interactables()) {
      const d = Math.hypot(it.position.x - p.x, it.position.z - p.z);
      if (d < it.radius && d < bestD) {
        best = it;
        bestD = d;
      }
    }
    if (best !== this.focused) {
      this.focused?.setHighlighted?.(false);
      best?.setHighlighted?.(true);
      this.focused = best;
      if (best?.description) this.announcer.say(`${best.description} Press E.`);
      const exhibitId = this.focusedExhibitId();
      if (exhibitId && !Store.get().progress.opened.includes(exhibitId)) this.mnemo.onApproachExhibit(exhibitId);
    }
    if (Store.get().uiBlocking) this.prompt.show(null);
    else this.prompt.show(best ? best.prompt : null);
  }

  private focusedExhibitId(): string | null {
    const id = this.focused?.id ?? '';
    const m = id.match(/^(?:exhibit|plaque)-(.+)$/);
    return m ? m[1] : null;
  }

  /** The exhibition the visitor is looking at: the open panel first, else the one in front of them. */
  private currentExhibit(): string | null {
    return this.exhibitPanel.currentId ?? this.focusedExhibitId();
  }

  private interact(): void {
    if (!this.focused || Store.get().uiBlocking || this.envs?.isBusy()) return;
    this.avatar?.playInteract();
    this.focused.onInteract();
  }

  // ------------------------------------------------------------------ shared actions

  setYear(year: number): void {
    Store.set({ year });
  }

  private onYearChanged(year: number): void {
    this.envs?.current?.setYear(year);
    this.evolution?.setYear(year, Store.get().settings.reducedMotion);
    const future = year > LAST_HISTORICAL_YEAR;
    const n = DataService.query({ theme: Store.get().timelineTheme, year }).length;
    const age = this.evolution ? Math.round(this.evolution.ageAt(year)) : null;
    this.toast.show(String(year), future ? 'Future · imagined scenarios' : 'History · documented records', 1400);
    this.announcer.say(
      `${year}. ${future ? 'Future, imagined scenarios.' : 'Documented history.'} ${n} ${n === 1 ? 'exhibition' : 'exhibitions'} here.${age != null ? ` Your explorer is ${age}.` : ''}`,
    );
    if (this.evolution) this.hud.setAgeText(`· explorer aged ${Math.round(this.evolution.ageAt(year))}`);
    this.audio.chime(1 + (year - 2006) / 80);
  }

  openExhibit(id: string): void {
    this.exhibitPanel.open(id);
  }

  /** show_next_exhibition: next exhibit in the current world after the current one (or year). */
  private nextExhibit(): string | null {
    const s = Store.get();
    const theme = isTheme(s.location) ? s.location : s.timelineTheme;
    const list = DataService.query({ theme });
    const cur = this.currentExhibit();
    const idx = cur ? list.findIndex((e) => e.id === cur) : -1;
    const next = idx >= 0 ? list[idx + 1] : list.find((e) => e.year > s.year) ?? list.find((e) => e.year === s.year);
    if (!next) {
      void this.mnemo.say(t('endOfWorld'));
      return null;
    }
    this.setYear(next.year);
    this.openExhibit(next.id);
    void this.mnemo.say(t('nextExhibit', { title: next.title }), { mood: 'explaining' });
    return next.title;
  }

  /** show_scientist: the exhibitions a person or organisation is part of. */
  private showPerson(id: string): void {
    const p = DataService.people().get(id);
    if (!p) return;
    const items = p.exhibits.map((eid) => DataService.get(eid)!).filter(Boolean);
    const body = h(
      'div',
      { class: 'person' },
      h('p', { class: 'muted' }, lang() === 'fr' ? 'Personnes et organisations sont citées telles qu’elles apparaissent dans les fiches du musée.' : 'People and organisations are listed exactly as they appear in the museum’s records.'),
      h(
        'ul',
        { class: 'ex-list' },
        ...items.map((e) =>
          h(
            'li',
            { class: 'ex-card', style: `--accent:${THEMES[e.theme].color}` },
            h('div', { class: 'ex-card-meta' }, labelBadge(e), h('span', { class: 'muted' }, `${THEMES[e.theme].glyph} ${THEMES[e.theme].short} · ${e.year}`)),
            h('h4', {}, e.title),
            h('div', { class: 'ex-card-foot' }, h('span'), h('button', { class: 'btn small primary', onclick: () => (Modals.closeTop(), this.openExhibit(e.id)) }, lang() === 'fr' ? 'Ouvrir' : 'Open exhibition')),
          ),
        ),
      ),
    );
    Modals.open(body, { title: p.name, className: 'person-modal' });
  }

  private openMenu(): void {
    const now = performance.now();
    if (Modals.isOpen() || now - this.lastMenuAt < 400) return;
    this.lastMenuAt = now;
    openMenu({
      goTo: (loc) => void this.goTo(loc),
      focusTimeline: () => this.timeline.focus(),
      openSettings: () => openSettings(),
      openYearPanel: () => this.yearPanel.toggle(true),
      toggleFreeVisit: () => this.progression.setFreeVisit(!Store.get().progress.freeVisit),
      startQuiz: () => this.progression.practice(),
      talkToMnemo: () => this.mnemo.ui.toggleChat(true),
    });
  }

  private applySettings(): void {
    const s = Store.get().settings;
    const root = document.documentElement;
    root.style.setProperty('--text-scale', String(s.textScale));
    root.classList.toggle('high-contrast', s.highContrast);
    root.classList.toggle('reduced-motion', s.reducedMotion);
    root.lang = s.language;
    this.audio.setVolume(s.ambientVolume);
    if (this.engine && this.engine.getQuality() !== s.quality) {
      this.engine.setQuality(s.quality);
      // Rebuild the current place with the new particle counts and shadows.
      const loc = Store.get().location;
      if (this.envs?.current) {
        const pos = this.avatar!.position.clone();
        const facing = this.player!.getFacing();
        void this.envs.goTo(
          loc,
          (env) => {
            this.player!.world = env.collision;
            this.cam!.world = env.collision;
            this.player!.teleport(pos.x, pos.z, facing);
          },
          true,
        );
      }
    }
  }

  /** Small API used by the automated tests (tests/*.mjs). */
  private exposeTestHooks(): void {
    (window as unknown as { __museum: unknown }).__museum = {
      state: () => Store.get(),
      goTo: (loc: Location) => this.goTo(loc),
      setYear: (y: number) => this.setYear(y),
      player: () => this.avatar?.position.toArray(),
      teleport: (x: number, z: number) => this.player?.teleport(x, z, Math.PI),
      focused: () => this.focused?.id ?? null,
      interactables: () => this.envs?.current?.interactables().map((i) => ({ id: i.id, p: i.position.toArray(), prompt: i.prompt })) ?? [],
      look: () => this.avatar?.getLook(),
      outfit: () => this.avatar?.getOutfit(),
      fps: () => this.engine?.fps,
      drawCalls: () => this.engine?.renderer.info.render.calls,
      geometries: () => this.engine?.renderer.info.memory.geometries,
      busy: () => this.envs?.isBusy() ?? false,
      camera: () => this.engine?.camera.position.toArray(),
      setCamera: (yaw: number, pitch: number, distance: number) => {
        if (!this.cam) return;
        Object.assign(this.cam, { yaw, pitch, distance });
      },
      ask: (q: string) => this.mnemo.ask(q),
      mnemoState: () => this.owl?.getState() ?? null,
      owl: () => this.owl?.position.toArray() ?? null,
      backend: () => this.mnemo.brain.status,
      resetProgress: () => Store.resetProgress(),
      quizAnswer: () => this.progression.current?.answer ?? null,
      practice: () => this.progression.practice(),
      setCredits: (n: number) => Store.set({ credits: n }),
      settings: (patch: Partial<Settings>) => Store.updateSettings(patch),
      themes: THEME_IDS,
      THREE: THREE.REVISION,
    };
  }
}
