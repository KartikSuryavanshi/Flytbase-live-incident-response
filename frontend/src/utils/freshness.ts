import type { FreshnessState } from '@cockpit/protocol';

export const LIVE_AFTER_MS = 3000;
export const DELAYED_AFTER_MS = 8000;

export interface FreshnessInput {
  timestamp?: number | null;
  sourceConnected?: boolean | null;
  viewerConnected?: boolean | null;
  mask?: boolean;
  now?: number;
}

export function freshnessOf(input: FreshnessInput): FreshnessState {
  const now = input.now ?? Date.now();
  if (input.viewerConnected === false || input.sourceConnected === false) return 'disconnected';
  if (!input.timestamp || !Number.isFinite(input.timestamp)) return 'unavailable';
  const age = Math.max(0, now - input.timestamp);
  if (age < LIVE_AFTER_MS) return 'live';
  if (input.mask) return 'live';
  if (age < DELAYED_AFTER_MS) return 'delayed';
  return 'stale';
}

export function freshnessRank(state: FreshnessState): number {
  return { live: 0, delayed: 1, stale: 2, disconnected: 3, unavailable: 4 }[state];
}

export function worstFreshness(states: FreshnessState[]): FreshnessState {
  return states.reduce<FreshnessState>((worst, s) => (freshnessRank(s) > freshnessRank(worst) ? s : worst), 'live');
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function formatAge(timestamp: number | undefined, now = Date.now()): string {
  if (!timestamp) return 'never';
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s ago`;
}

export function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatCoordinate(lat: number, lon: number): string {
  return `${lat.toFixed(4)}°N ${lon.toFixed(4)}°E`;
}
