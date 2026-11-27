import type { FreshnessState } from '@cockpit/protocol';

export function FreshnessChip({ state, label }: { state: FreshnessState; label?: string }) {
  return (
    <span className={`freshness-chip freshness-${state}`} data-freshness={state}>
      <span className="freshness-dot" />
      {label ?? state}
    </span>
  );
}
