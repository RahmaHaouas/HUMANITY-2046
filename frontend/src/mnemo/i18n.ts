import { Store } from '../core/Store';
import type { ThemeId } from '../data/types';

type Lang = 'en' | 'fr';

const LINES = {
  hallWelcome: {
    en: 'Hello, I am Mnémo, the archivist of this museum. Walk to a portal to enter a world, or ask me anything about the collection.',
    fr: "Bonjour, je suis Mnémo, l'archiviste de ce musée. Approchez-vous d'un portail pour entrer dans un monde, ou posez-moi une question sur la collection.",
  },
  hallReturn: { en: 'Back in the main hall. Which world shall we visit next?', fr: 'De retour dans le hall principal. Quel monde visitons-nous ensuite ?' },
  future: {
    en: 'Welcome to {year}! Let us explore the future scenarios imagined by our museum. Remember: they are imagined, not history.',
    fr: 'Bienvenue en {year} ! Explorons les scénarios futurs imaginés par notre musée. Attention : ils sont imaginés, ce ne sont pas des faits historiques.',
  },
  backToHistory: { en: 'We are back in documented history: {year}.', fr: "Nous revoilà dans l'histoire documentée : {year}." },
  approach: { en: 'Would you like to discover the story behind this invention?', fr: "Voulez-vous découvrir l'histoire de cette invention ?" },
  idle: { en: 'Would you like me to show you an interesting discovery?', fr: 'Voulez-vous que je vous montre une découverte intéressante ?' },
  yes: { en: 'Yes, please', fr: 'Oui, volontiers' },
  no: { en: 'No thanks', fr: 'Non merci' },
  muted: { en: 'Voice off. I will keep writing subtitles.', fr: "Voix coupée. Je continue d'afficher les sous-titres." },
  unmuted: { en: 'Voice on.', fr: 'Voix activée.' },
  discreetOn: { en: 'I will stay quiet and only answer when you speak to me.', fr: "Je reste discret et ne répondrai que si vous m'appelez." },
  discreetOff: { en: 'I will give you hints again as you explore.', fr: 'Je vous donnerai à nouveau des indices pendant la visite.' },
  thinking: { en: 'Let me check the archives…', fr: 'Je consulte les archives…' },
  offline: {
    en: '(The archive server is not reachable, so I answer from the records loaded in your browser.)',
    fr: "(Le serveur d'archives est injoignable : je réponds à partir des fiches chargées dans votre navigateur.)",
  },
  notFound: {
    en: "I could not find this in the museum's records, so I will not guess. Ask me about an exhibition, a year or one of the six worlds.",
    fr: "Je ne trouve pas cela dans les archives du musée, donc je ne vais pas inventer. Interrogez-moi sur une exposition, une année ou l'un des six mondes.",
  },
  imagined: { en: 'This is an imagined scenario, not something that has happened.', fr: "Il s'agit d'un scénario imaginé, pas d'un événement réel." },
  pending: { en: 'This record is still awaiting curator review.', fr: "Cette fiche attend encore la validation d'un conservateur." },
  source: { en: 'Source', fr: 'Source' },
  impact: { en: 'Impact', fr: 'Impact' },
  going: { en: 'Off we go: {place}.', fr: "C'est parti : {place}." },
  travelling: { en: 'Travelling to {year}.', fr: 'Voyage vers {year}.' },
  timeline: { en: 'Here is the timeline. Use the arrow keys to move through the years.', fr: 'Voici la frise. Utilisez les flèches pour parcourir les années.' },
  noExhibitHere: { en: 'There is no exhibition in front of you. Walk up to one, or ask me about a subject.', fr: "Il n'y a pas d'exposition devant vous. Approchez-vous d'une exposition ou posez-moi une question." },
  nextExhibit: { en: 'Next exhibition: {title}.', fr: 'Exposition suivante : {title}.' },
  endOfWorld: { en: 'That was the last exhibition of this world.', fr: "C'était la dernière exposition de ce monde." },
  person: { en: '{name} appears in {n} exhibition(s) of the museum.', fr: '{name} apparaît dans {n} exposition(s) du musée.' },
  refused: { en: 'I cannot do that here.', fr: 'Je ne peux pas faire cela ici.' },
  micUnsupported: {
    en: 'Voice input is not available in this browser. You can type your question instead.',
    fr: "La saisie vocale n'est pas disponible dans ce navigateur. Vous pouvez écrire votre question.",
  },
  micPrivacy: {
    en: "Listening… (your browser's speech service may process the audio)",
    fr: 'Je vous écoute… (le service vocal de votre navigateur peut traiter le son)',
  },
  micNothing: { en: 'I did not hear anything. Try again, or type your question.', fr: "Je n'ai rien entendu. Réessayez ou écrivez votre question." },
  inputPlaceholder: { en: 'Ask Mnémo… (e.g. "What happened in 2012?")', fr: 'Demandez à Mnémo… (ex. « Que s’est-il passé en 2012 ? »)' },
} satisfies Record<string, Record<Lang, string>>;

export type LineKey = keyof typeof LINES;

export function lang(): Lang {
  return Store.get().settings.language;
}

export function t(key: LineKey, vars: Record<string, string | number> = {}): string {
  let s: string = LINES[key][lang()];
  for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

export const WORLD_WELCOME_FR: Record<ThemeId, string> = {
  health: 'Bienvenue dans le monde de la médecine ! Découvrons comment l’humanité a transformé la santé.',
  ai: 'Bienvenue dans le monde de l’intelligence artificielle, où les machines ont appris à voir, jouer et parler.',
  energy: 'Bienvenue dans le monde de l’énergie et du climat. Suivons le soleil, le vent et l’électron stocké.',
  digital: 'Bienvenue dans le monde numérique : cloud, smartphones, cryptographie et réseaux qui nous relient.',
  space: 'Bienvenue à bord de la station spatiale ! De Pluton aux trous noirs, explorons l’univers.',
  humanity: 'Bienvenue dans le monde de l’humanité et de la société, où le progrès se mesure à l’inclusion et à la coopération.',
};

export const WORLD_NAMES_FR: Record<ThemeId, string> = {
  health: 'Santé & Médecine',
  ai: 'Intelligence artificielle',
  energy: 'Énergie & Climat',
  digital: 'Monde numérique',
  space: 'Espace & Exploration',
  humanity: 'Humanité & Société',
};
