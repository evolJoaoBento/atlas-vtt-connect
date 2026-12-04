/**
 * The scene's weather as Atlas reads it, read once for the board extras (Tabletop's 3D board) and for the map of the 2D page. Shared with the web page.
 */
import { BOARD_WEATHER_KINDS, type BoardWeather } from './boardTypes';

/**
 * The scene's weather as Atlas reads it (`readSceneWeather`), or null for none: anything that is no weather, or a kind Atlas does not know, is none; a number
 * that is no number takes the start's (a breeze towards the lower right, half as much as there can be) and one out of range is brought into it.
 */
export function weatherOf(saved: unknown): BoardWeather | null {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return null;
  const fields = saved as Record<string, unknown>;
  if (!BOARD_WEATHER_KINDS.some((kind) => kind === fields.kind)) return null;
  const unit = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback);
  const degrees = typeof fields.direction === 'number' && Number.isFinite(fields.direction) ? ((fields.direction % 360) + 360) % 360 : 135;
  return { kind: fields.kind as BoardWeather['kind'], direction: degrees, speed: unit(fields.speed, 0.3), density: unit(fields.density, 0.5) };
}
