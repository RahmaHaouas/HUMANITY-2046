import { DataService } from '../data/DataService';
import { FIRST_YEAR, LAST_YEAR, THEME_IDS, type ThemeId } from '../data/types';
import type { Location } from '../core/Store';

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

/** What Mnémo is allowed to do. Every call is validated here, whatever its origin (parser or server). */
export interface ToolHost {
  goTo(loc: Location): Promise<void> | void;
  setYear(year: number): void;
  openExhibit(id: string): void;
  explain(id: string): void;
  showPerson(id: string): void;
  focusTimeline(): void;
  startQuiz(): void;
  nextExhibit(): string | null;
  setVoice(on: boolean): void;
  setDiscreet(on: boolean): void;
}

export const TOOL_NAMES = [
  'change_theme',
  'change_year',
  'show_exhibition',
  'show_scientist',
  'open_timeline',
  'navigate_to_room',
  'start_quiz',
  'show_next_exhibition',
  'explain_exhibition',
  'mute_voice',
  'resume_voice',
  // internal, never requested by the server
  'set_discreet',
] as const;

const ROOMS: Location[] = ['hall', ...THEME_IDS];

export function validate(call: ToolCall): ToolCall | null {
  if (!call || typeof call.tool !== 'string' || !(TOOL_NAMES as readonly string[]).includes(call.tool)) return null;
  const a = call.args && typeof call.args === 'object' ? call.args : {};
  switch (call.tool) {
    case 'change_theme':
      return THEME_IDS.includes(a.theme_id as ThemeId) ? { tool: call.tool, args: { theme_id: a.theme_id } } : null;
    case 'navigate_to_room':
      return ROOMS.includes(a.room_id as Location) ? { tool: call.tool, args: { room_id: a.room_id } } : null;
    case 'change_year': {
      const y = Number(a.year);
      return Number.isInteger(y) && y >= FIRST_YEAR && y <= LAST_YEAR ? { tool: call.tool, args: { year: y } } : null;
    }
    case 'show_exhibition':
    case 'explain_exhibition':
      return typeof a.exhibition_id === 'string' && DataService.get(a.exhibition_id) ? { tool: call.tool, args: { exhibition_id: a.exhibition_id } } : null;
    case 'show_scientist':
      return typeof a.person_id === 'string' && DataService.people().has(a.person_id) ? { tool: call.tool, args: { person_id: a.person_id } } : null;
    case 'set_discreet':
      return { tool: call.tool, args: { on: !!a.on } };
    default:
      return { tool: call.tool, args: {} };
  }
}

/** Execute a validated call. Returns false if it was refused. */
export async function execute(call: ToolCall, host: ToolHost): Promise<boolean> {
  const v = validate(call);
  if (!v) return false;
  const a = v.args;
  switch (v.tool) {
    case 'change_theme':
      await host.goTo(a.theme_id as ThemeId);
      break;
    case 'navigate_to_room':
      await host.goTo(a.room_id as Location);
      break;
    case 'change_year':
      host.setYear(a.year as number);
      break;
    case 'show_exhibition':
      host.openExhibit(a.exhibition_id as string);
      break;
    case 'explain_exhibition':
      host.openExhibit(a.exhibition_id as string);
      host.explain(a.exhibition_id as string);
      break;
    case 'show_scientist':
      host.showPerson(a.person_id as string);
      break;
    case 'open_timeline':
      host.focusTimeline();
      break;
    case 'start_quiz':
      host.startQuiz();
      break;
    case 'show_next_exhibition':
      host.nextExhibit();
      break;
    case 'mute_voice':
      host.setVoice(false);
      break;
    case 'resume_voice':
      host.setVoice(true);
      break;
    case 'set_discreet':
      host.setDiscreet(a.on as boolean);
      break;
  }
  return true;
}
