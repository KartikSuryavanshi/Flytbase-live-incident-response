import type { IncidentSnapshot } from '@cockpit/protocol';
import { useTelemetryStore } from '../../store/telemetry.store';
import type { MapSelection } from '../../store/incident.store';
import { formatCoordinate, formatTime, freshnessOf } from '../../utils/freshness';
import { DroneCard } from './DroneCard';
import { FreshnessChip } from './FreshnessChip';

export function ContextPanel({
  snapshot,
  selection,
  viewerConnected,
  mask,
  collapseSchema = false,
  onSelect,
}: {
  snapshot: IncidentSnapshot;
  selection: MapSelection | null;
  viewerConnected: boolean;
  mask: boolean;
  collapseSchema?: boolean;
  onSelect: (selection: MapSelection) => void;
}) {
  const devices = useTelemetryStore((s) => s.devices);
  const data = useTelemetryStore((s) => s.data);
  const drones = devices.filter((d) => d.type === 'drone');

  if (selection?.kind === 'drone') {
    const drone = drones.find((d) => d.id === selection.id);
    if (drone) {
      const dd = data[drone.id];
      const freshness = freshnessOf({
        timestamp: dd?.heartbeat?.device_heartbeat_timestamp ?? dd?.global_position?.timestamp,
        sourceConnected: dd?.heartbeat?.connected,
        viewerConnected,
        mask,
      });
      return <DroneCard drone={drone} data={dd} freshness={freshness} mask={mask} collapseSchema={collapseSchema} />;
    }
  }

  if (selection?.kind === 'participant') {
    const person = snapshot.participants.find((p) => p.id === selection.id);
    if (person) {
      const freshness = freshnessOf({ timestamp: person.lastSeen, viewerConnected, mask });
      return (
        <div className="context-card">
          <div className="context-card-head">
            <div>
              <div className="eyebrow">Responder</div>
              <h3>{person.name}</h3>
            </div>
            <FreshnessChip state={freshness} />
          </div>
          <div className="stat-grid">
            <div className="stat">
              <span>Role</span>
              <strong>{person.role}</strong>
            </div>
            <div className="stat">
              <span>Status</span>
              <strong>{person.status}</strong>
            </div>
            <div className="stat">
              <span>Joined</span>
              <strong>{formatTime(person.joinedAt)}</strong>
            </div>
            <div className="stat">
              <span>Last seen</span>
              <strong>{formatTime(person.lastSeen)}</strong>
            </div>
          </div>
          <div className="coordinate-box">
            <span>Reported position</span>
            <code>
              {person.location
                ? formatCoordinate(person.location.latitude, person.location.longitude)
                : 'Not shared'}
            </code>
            <small>{freshness === 'live' ? 'Current' : 'Position may be old'}</small>
          </div>
        </div>
      );
    }
  }

  if (selection?.kind === 'marker') {
    const marker = snapshot.markers.find((m) => m.id === selection.id);
    if (marker) {
      const actor = snapshot.participants.find((p) => p.id === marker.actorId);
      return (
        <div className="context-card">
          <div className="context-card-head">
            <div>
              <div className="eyebrow">Shared reference</div>
              <h3>{marker.label}</h3>
            </div>
            <span className="marker-swatch large" style={{ background: marker.color }} />
          </div>
          <p className="marker-note">{marker.note ?? 'No note attached.'}</p>
          <div className="coordinate-box">
            <span>{marker.kind} · {marker.coordinates.length} point(s)</span>
            <code>
              {marker.coordinates.map((c) => formatCoordinate(c.latitude, c.longitude)).join(' → ')}
            </code>
            <small>Added by {actor?.name ?? 'Unknown'} at {formatTime(marker.createdAt)}</small>
          </div>
          {marker.supersededAt && (
            <div className="inline-warning">Superseded at {formatTime(marker.supersededAt)} — no longer in force.</div>
          )}
        </div>
      );
    }
  }

  return (
    <div className="context-card fleet-card">
      <div className="context-card-head">
        <div>
          <div className="eyebrow">Aircraft</div>
          <h3>{drones.length} connected drones</h3>
        </div>
      </div>
      <div className="fleet-list">
        {drones.map((drone) => {
          const dd = data[drone.id];
          const freshness = freshnessOf({
            timestamp: dd?.heartbeat?.device_heartbeat_timestamp ?? dd?.global_position?.timestamp,
            sourceConnected: dd?.heartbeat?.connected,
            viewerConnected,
            mask,
          });
          return (
            <button key={drone.id} type="button" className="fleet-row" onClick={() => onSelect({ kind: 'drone', id: drone.id })}>
              <span className="fleet-icon">✈</span>
              <span className="fleet-copy">
                <strong>{drone.name}</strong>
                <small>
                  {dd?.flight_status?.flight_status ?? 'unknown'} · {dd?.battery?.percent ?? '—'}% battery
                </small>
              </span>
              <FreshnessChip state={freshness} />
            </button>
          );
        })}
        {drones.length === 0 && <div className="empty-state compact">Waiting for the simulator…</div>}
      </div>
    </div>
  );
}
