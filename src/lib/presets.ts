import type { SessionPreset } from '../types.ts';

const PRESETS_STORAGE_KEY = 'phonefarm_session_presets';

export function loadSessionPresets(): SessionPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SessionPreset =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as SessionPreset).id === 'string' &&
        typeof (item as SessionPreset).name === 'string' &&
        Array.isArray((item as SessionPreset).devices)
    );
  } catch {
    return [];
  }
}

export function saveSessionPresets(presets: SessionPreset[]): void {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage errors
  }
}
