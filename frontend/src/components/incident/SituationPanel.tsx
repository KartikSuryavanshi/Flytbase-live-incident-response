import { useEffect, useState } from 'react';
import type { IncidentSnapshot } from '@cockpit/protocol';
import { useTelemetryStore } from '../../store/telemetry.store';
import { formatCoordinate, formatDuration, formatTime } from '../../utils/freshness';

export function SituationPanel({
  snapshot,
  review,
  onShare,
  onFocusIncident,
  onSelectMarker,
  onReplaceMarker,
}: {
  snapshot: IncidentSnapshot;
  review: boolean;
  onShare: () => void;
  onFocusIncident: () => void;
  onSelectMarker: (id: string) => void;
  onReplaceMarker?: (id: string) => void;
}) {
  const [now, setNow] = useState(Date.now());
  const devices = useTelemetryStore((s) => s.devices);
  const data = useTelemetryStore((s) => s.data);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const incident = snapshot.incident;
  const duration = (incident.endedAt ?? now) - incident.startedAt;
  const activeMarkers = snapshot.markers.filter((m) => !m.supersededAt);
  const inAir = devices.filter((d) => d.type === 'drone' && data[d.id]?.flight_status?.in_air).length;
  const recent = [...snapshot.events].sort((a, b) => b.seq - a.seq).slice(0, 5);

  return (
    <div className="panel-stack">
      <section className="situation-hero" data-testid="situation-summary">
        <div className="situation-hero-top">
          <span className={`status-dot ${incident.status}`} />
          <span>{incident.status === 'active' ? 'LIVE INCIDENT' : 'CLOSED RECORD'}</span>
        </div>
        <h2>{incident.title}</h2>
        <p>{incident.site}</p>
        <div className="situation-stats">
          <div>
            <small>Elapsed</small>
            <strong data-testid="incident-elapsed">{formatDuration(duration)}</strong>
          </div>
          <div>
            <small>Started</small>
            <strong>{formatTime(incident.startedAt)}</strong>
          </div>
          <div>
            <small>Aircraft airborne</small>
            <strong>{inAir}</strong>
          </div>
        </div>
      </section>

      <section className="panel-card">
        <div className="panel-card-head">
          <div>
            <span className="eyebrow">Common picture</span>
            <h3>Incident location</h3>
          </div>
          <button type="button" className="link-button" onClick={onFocusIncident}>
            Show on map
          </button>
        </div>
        <div className="location-readout">
          <code>{formatCoordinate(incident.location.latitude, incident.location.longitude)}</code>
          <span>{Math.round(incident.location.radius)} m area</span>
        </div>
        <p className="muted small">{incident.location.label}</p>
      </section>

      <section className="panel-card">
        <div className="panel-card-head">
          <div>
            <span className="eyebrow">Shared references</span>
            <h3>{activeMarkers.length} active marks</h3>
          </div>
        </div>
        {activeMarkers.length === 0 ? (
          <div className="empty-state compact">
            <span>Nothing marked yet</span>
            <small>Use a map tool to point at a place everyone should know.</small>
          </div>
        ) : (
          <ul className="marker-list">
            {activeMarkers.map((marker) => {
              const actor = snapshot.participants.find((p) => p.id === marker.actorId);
              return (
                <li className="marker-row" key={marker.id}>
                  <button type="button" onClick={() => onSelectMarker(marker.id)}>
                    <span className="marker-swatch" style={{ background: marker.color }} />
                    <span className="marker-copy">
                      <strong>{marker.label}</strong>
                      <small>
                        {marker.kind} · {actor?.name ?? 'Unknown'} · {formatTime(marker.createdAt)}
                      </small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="link-button marker-replace"
                    aria-label={`Replace ${marker.label}`}
                    data-testid="marker-replace"
                    disabled={review}
                    onClick={() => onReplaceMarker?.(marker.id)}
                  >
                    Replace
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="panel-card">
        <div className="panel-card-head">
          <div>
            <span className="eyebrow">Catch up in 30 seconds</span>
            <h3>What happened</h3>
          </div>
        </div>
        <ol className="mini-timeline">
          {recent.map((event) => (
            <li key={event.id}>
              <span>{formatTime(event.at)}</span>
              <p>{event.summary}</p>
            </li>
          ))}
        </ol>
      </section>

      {!review && (
        <button type="button" className="btn btn-primary block-button" onClick={onShare}>
          Share incident access
        </button>
      )}
    </div>
  );
}
