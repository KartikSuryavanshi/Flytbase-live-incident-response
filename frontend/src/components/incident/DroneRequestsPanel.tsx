import { useState } from 'react';
import type { DroneRequest, IncidentSnapshot } from '@cockpit/protocol';
import type { MapSelection } from '../../store/incident.store';
import { formatTime } from '../../utils/freshness';

function requestContext(selection: MapSelection | null): { text: string; droneId?: string; location?: { latitude: number; longitude: number } } {
  if (!selection) return { text: '' };
  if (selection.kind === 'drone') return { text: `Selected aircraft ${selection.id}`, droneId: selection.id };
  return { text: `Selected map item ${selection.id}` };
}

export function DroneRequestsPanel({
  snapshot,
  identity,
  review,
  selection,
  onAdd,
  onUpdate,
}: {
  snapshot: IncidentSnapshot;
  identity: { participantId: string } | null;
  review: boolean;
  selection: MapSelection | null;
  onAdd: (text: string, droneId?: string) => void;
  onUpdate: (id: string, status: DroneRequest['status']) => void;
}) {
  const [text, setText] = useState('');
  const context = requestContext(selection);
  const canManage = !!identity && (identity.participantId === snapshot.incident.ownerId ||
    snapshot.participants.find((p) => p.id === identity.participantId)?.role === 'pilot');
  const requests = [...snapshot.requests].reverse();
  const open = requests.filter((r) => r.status === 'open').length;

  return (
    <section className="side-panel requests-panel" data-testid="requests-panel">
      <div className="side-panel-head">
        <div>
          <span className="eyebrow">Ask the pilot</span>
          <h3>Drone requests</h3>
        </div>
        <span className="count-badge">{open} open</span>
      </div>
      {!review && (
        <div className="request-composer">
          {context.text && <div className="request-context">📍 {context.text}</div>}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Look behind building C"
            rows={2}
            aria-label="Drone request"
          />
          <button
            type="button"
            className="btn btn-primary btn-small"
            disabled={!text.trim()}
            onClick={() => {
              onAdd(text.trim(), context.droneId);
              setText('');
            }}
          >
            Ask drone team
          </button>
        </div>
      )}
      <div className="request-list">
        {requests.length === 0 && (
          <div className="empty-state compact">
            <span>No requests yet</span>
            <small>Ask for a view from a specific place.</small>
          </div>
        )}
        {requests.map((request) => {
          const actor = snapshot.participants.find((p) => p.id === request.actorId);
          return (
            <article key={request.id} className={`request-row request-${request.status}`} data-request-id={request.id}>
              <div className="request-top">
                <strong>{actor?.name ?? 'Former participant'}</strong>
                <time>{formatTime(request.at)}</time>
              </div>
              <p>{request.text}</p>
              <div className="request-foot">
                <span className={`request-status status-${request.status}`}>{request.status}</span>
                {request.droneId && <span>{request.droneId}</span>}
                {canManage && !review && request.status === 'open' && (
                  <button type="button" className="link-button" onClick={() => onUpdate(request.id, 'acknowledged')}>
                    Accept
                  </button>
                )}
                {canManage && !review && request.status === 'acknowledged' && (
                  <button type="button" className="link-button" onClick={() => onUpdate(request.id, 'completed')}>
                    Complete
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
