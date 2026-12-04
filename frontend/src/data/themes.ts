import type { ThemeId } from './types';

export interface ThemeDef {
  id: ThemeId;
  name: string;
  short: string;
  tagline: string;
  /** Main accent (CSS + 3D). */
  color: string;
  /** Secondary accent. */
  color2: string;
  /** Fog / sky tint for the world environment. */
  sky: string;
  /** Text glyph used on HUD chips and portal plaques. */
  glyph: string;
  /** Outfit description (used by the avatar wardrobe and screen readers). */
  outfit: string;
  welcome: string;
}

export const THEMES: Record<ThemeId, ThemeDef> = {
  health: {
    id: 'health',
    name: 'Health & Medicine',
    short: 'Health',
    tagline: 'How humanity transformed healthcare',
    color: '#3cf2c8',
    color2: '#1fa3ff',
    sky: '#04161c',
    glyph: '✚',
    outfit: 'medical researcher coat',
    welcome: "Welcome to the world of medicine! Let's discover how humanity has transformed healthcare.",
  },
  ai: {
    id: 'ai',
    name: 'Artificial Intelligence',
    short: 'AI',
    tagline: 'Machines that learn',
    color: '#b26bff',
    color2: '#ff4fd8',
    sky: '#0d0620',
    glyph: '◈',
    outfit: 'AI engineer suit with cybernetic accessories',
    welcome: 'Welcome to the world of artificial intelligence, where machines learned to see, play and speak.',
  },
  energy: {
    id: 'energy',
    name: 'Energy & Climate',
    short: 'Energy',
    tagline: 'Powering a living planet',
    color: '#9dff4f',
    color2: '#ffd23f',
    sky: '#071a0c',
    glyph: '☀',
    outfit: 'renewable energy engineer gear',
    welcome: 'Welcome to the world of energy and climate. Let us follow the sun, the wind and the stored electron.',
  },
  digital: {
    id: 'digital',
    name: 'Digital World',
    short: 'Digital',
    tagline: 'Networks, code and security',
    color: '#29c5ff',
    color2: '#3a6bff',
    sky: '#030c1f',
    glyph: '⌬',
    outfit: 'cybersecurity engineer jacket',
    welcome: 'Welcome to the digital world: clouds, smartphones, cryptography and the networks that connect us.',
  },
  space: {
    id: 'space',
    name: 'Space & Exploration',
    short: 'Space',
    tagline: 'Beyond our planet',
    color: '#ff9a3c',
    color2: '#ff5f6d',
    sky: '#05040f',
    glyph: '✦',
    outfit: 'astronaut suit',
    welcome: 'Welcome aboard the space station! From Pluto to black holes, let us explore the universe.',
  },
  humanity: {
    id: 'humanity',
    name: 'Humanity & Society',
    short: 'Society',
    tagline: 'Living better, together',
    color: '#ff6fa5',
    color2: '#ffc46b',
    sky: '#1a0712',
    glyph: '❖',
    outfit: 'global citizen explorer outfit',
    welcome: 'Welcome to the world of humanity and society, where progress is measured by inclusion and cooperation.',
  },
};
