import type { DeviceInfo, FreshnessState } from '@cockpit/protocol';
import type { DeviceData } from '../../store/telemetry.store';
import { FreshnessChip } from './FreshnessChip';

const FIELD_LABELS: Record<string, string> = {
  heartbeat: 'Heartbeat',
  global_position: 'Position',
  attitude: 'Attitude',
  battery: 'Battery',
  flight_status: 'Flight state',
  video: 'Video',
  dock: 'Dock',
};

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(1);
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function flatten(value: unknown, prefix = ''): Array<[string, unknown]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [[prefix || 'value', value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    child && typeof child === 'object' && !Array.isArray(child)
      ? flatten(child, prefix ? `${prefix}.${key}` : key)
      : [[prefix ? `${prefix}.${key}` : key, child]],
  );
}

export function DroneCard({
  drone,
  data,
  freshness,
  mask,
  collapseSchema = false,
}: {
  drone: DeviceInfo;
  data?: DeviceData;
  freshness: FreshnessState;
  mask: boolean;
  collapseSchema?: boolean;
}) {
  const position = data?.global_position?.position;
  const battery = data?.battery?.percent;
  const status = data?.flight_status?.flight_status ?? 'unknown';
  const yaw = data?.attitude?.yaw;
  const lowBattery = typeof battery === 'number' && battery < 20;
  const timestamp = data?.heartbeat?.device_heartbeat_timestamp ?? data?.global_position?.timestamp;
  const fields = Object.entries(data ?? {}).filter(
    ([key]) => key !== 'alerts' && !(collapseSchema && key === 'diagnostic_pulse'),
  );

  return (
    <div className="context-card" data-testid="drone-card">
      <div className="context-card-head">
        <div>
          <div className="eyebrow">Aircraft</div>
          <h3>{drone.name}</h3>
        </div>
        <FreshnessChip state={freshness} />
      </div>

      <div className="stat-grid">
        <div className="stat">
          <span>State</span>
          <strong className={`state-${status}`}>{status.replace('_', ' ')}</strong>
        </div>
        <div className="stat">
          <span>Battery</span>
          <strong className={lowBattery ? 'danger-text' : undefined}>
            {typeof battery === 'number' ? `${Math.round(battery)}%` : '—'}
          </strong>
        </div>
        <div className="stat">
          <span>Altitude</span>
          <strong>{position ? `${Math.round(position.height)} m` : '—'}</strong>
        </div>
        <div className="stat">
          <span>Heading</span>
          <strong>{typeof yaw === 'number' ? `${Math.round(yaw)}°` : '—'}</strong>
        </div>
      </div>

      {lowBattery && (
        <div className="inline-warning" data-testid="low-battery-warning">
          Low battery — live view may disappear soon.
        </div>
      )}

      {position && (
        <div className="coordinate-box">
          <span>Last known position</span>
          <code>
            {position.latitude.toFixed(5)}, {position.longitude.toFixed(5)}
          </code>
          <small>{freshness === 'live' ? 'Current' : 'Last known — do not treat as live'}</small>
        </div>
      )}

      <div className="field-section">
        <div className="section-heading">
          <span>Reported fields</span>
          <small>{fields.length} attributes · schema not assumed</small>
        </div>
        <dl className="field-list">
          {fields.map(([key, value]) => (
            <div className="field-row" key={key}>
              <dt>{FIELD_LABELS[key] ?? key}</dt>
              <dd data-field={key}>
                {flatten(value).slice(0, 4).map(([name, child]) => (
                  <span key={name}>
                    <em>{name}</em> {displayValue(child)}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="source-note">
        Source heartbeat {timestamp ? `${Math.max(0, Math.round((Date.now() - timestamp) / 1000))}s ago` : 'not received'}
        {mask && <span className="mask-note"> · freshness masking active</span>}
      </div>
    </div>
  );
}
