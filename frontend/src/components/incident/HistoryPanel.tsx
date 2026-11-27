import { useMemo, useState } from 'react';
import type { IncidentEvent, IncidentSnapshot } from '@cockpit/protocol';
import { formatTime } from '../../utils/freshness';

const TYPE_LABELS: Record<string, string> = {
  'incident.started': 'Incident started',
  'participant.joined': 'Joined',
  'participant.left': 'Left',
  'presence.connected': 'Reconnected',
  'presence.disconnected': 'Disconnected',
  'participant.moved': 'Position',
  'incident.location': 'Incident area',
  'marker.created': 'Map mark',
  'marker.superseded': 'Map updated',
  'message.sent': 'Message',
  'drone.requested': 'Drone request',
  'drone.acknowledged': 'Request accepted',
  'drone.completed': 'Request completed',
  'incident.ended': 'Incident ended',
};

function eventDetail(event: IncidentEvent): string {
  const data = event.data ?? {};
  if (typeof data.location === 'object' && data.location && 'label' in data.location) {
    return String((data.location as { label: unknown }).label);
  }
  if (typeof data.markerId === 'string') return data.markerId;
  if (typeof data.messageId === 'string') return data.messageId;
  if (typeof data.requestId === 'string') return data.requestId;
  return '';
}

export function HistoryPanel({
  snapshot,
  outOfOrder = false,
}: {
  snapshot: IncidentSnapshot;
  outOfOrder?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');

  const events = useMemo(() => {
    const q = query.trim().toLowerCase();
    const ordered = outOfOrder
      ? [...snapshot.events]
      : [...snapshot.events].sort((a, b) => a.seq - b.seq);
    return ordered
      .filter((e) => type === 'all' || e.type === type)
      .filter((e) => !q || e.summary.toLowerCase().includes(q) || e.type.includes(q));
  }, [snapshot.events, query, type, outOfOrder]);

  const types = [...new Set(snapshot.events.map((e) => e.type))].sort();

  return (
    <div className="history-panel" data-testid="history-panel">
      <div className="history-filters">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the record…" aria-label="Search history" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter event type">
          <option value="all">All activity</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABELS[t] ?? t}
            </option>
          ))}
        </select>
      </div>
      <div className="history-note">
        {snapshot.events.length} ordered events · immutable record · seq {snapshot.events[0]?.seq ?? 0}–
        {snapshot.events[snapshot.events.length - 1]?.seq ?? 0}
      </div>
      <ol className="timeline" data-testid="history-order" data-seq={events.map((e) => e.seq).join(',')}>
        {events.map((event) => {
          const actor = snapshot.participants.find((p) => p.id === event.actorId);
          const actual = event.data?.actualActorId
            ? snapshot.participants.find((p) => p.id === event.data?.actualActorId)
            : undefined;
          return (
            <li key={event.id} className="timeline-item" data-event-seq={event.seq} data-event-type={event.type}>
              <div className="timeline-marker" />
              <div className="timeline-body">
                <div className="timeline-top">
                  <span className="timeline-type">{TYPE_LABELS[event.type] ?? event.type}</span>
                  <time>{formatTime(event.at)}</time>
                </div>
                <p>{event.summary}</p>
                <div className="timeline-bottom">
                  <span>#{String(event.seq).padStart(3, '0')}</span>
                  <span>by {actual?.name ?? actor?.name ?? 'Unknown'}</span>
                  {eventDetail(event) && <span>{eventDetail(event)}</span>}
                  {actual && <span className="attribution-flag">recorded as {actor?.name ?? 'Unknown'}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
