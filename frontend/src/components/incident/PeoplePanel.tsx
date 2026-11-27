import { useEffect, useState } from 'react';
import type { IncidentSnapshot, Participant } from '@cockpit/protocol';
import { freshnessOf, formatAge } from '../../utils/freshness';
import { FreshnessChip } from './FreshnessChip';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function PeoplePanel({
  snapshot,
  identity,
  review,
  viewerConnected,
  mask,
  onLocate,
  onUpdateLocation,
  onSimulateTeam,
}: {
  snapshot: IncidentSnapshot;
  identity: { participantId: string } | null;
  review: boolean;
  viewerConnected: boolean;
  mask: boolean;
  onLocate: (participant: Participant) => void;
  onUpdateLocation: (simulated: boolean) => void;
  onSimulateTeam: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const active = snapshot.participants.filter((p) => p.status !== 'left');
  const left = snapshot.participants.filter((p) => p.status === 'left');
  const isOwner = identity?.participantId === snapshot.incident.ownerId;

  return (
    <div className="panel-stack">
      <section className="panel-card">
        <div className="panel-card-head">
          <div>
            <span className="eyebrow">Response team</span>
            <h3>{active.length} here now</h3>
          </div>
          {isOwner && !review && (
            <button type="button" className="btn-ghost btn-small" onClick={onSimulateTeam}>
              Add mock team
            </button>
          )}
        </div>
        {!review && identity && (
          <div className="location-actions">
            <button type="button" className="btn-ghost btn-small" onClick={() => onUpdateLocation(false)}>
              Share my location
            </button>
            <button type="button" className="btn-ghost btn-small" onClick={() => onUpdateLocation(true)}>
              Simulate location
            </button>
          </div>
        )}
      </section>

      <section className="people-list" data-testid="participant-list">
        {active.map((person) => {
          const freshness = freshnessOf({
            timestamp: person.lastSeen,
            viewerConnected,
            mask,
          });
          const mine = person.id === identity?.participantId;
          return (
            <article
              key={person.id}
              className={`person-row ${mine ? 'person-mine' : ''}`}
              data-participant-id={person.id}
              data-freshness={freshness}
            >
              <div className="avatar" style={{ background: `${person.color}30`, color: person.color }}>
                {initials(person.name)}
              </div>
              <div className="person-main">
                <div className="person-name">
                  {person.name}
                  {mine && <span className="you-tag">you</span>}
                </div>
                <div className="person-meta">
                  <span>{person.role}</span>
                  <span>·</span>
                  <span>{person.status}</span>
                  {person.simulated && <span className="sim-tag">sim</span>}
                </div>
                <div className="person-location">
                  {person.location
                    ? `${person.location.latitude.toFixed(4)}, ${person.location.longitude.toFixed(4)}`
                    : 'Location not shared'}
                </div>
              </div>
              <div className="person-side">
                <FreshnessChip state={freshness} />
                <small>{formatAge(person.lastSeen, now)}</small>
                {person.location && (
                  <button type="button" className="link-button" onClick={() => onLocate(person)}>
                    Locate
                  </button>
                )}
              </div>
            </article>
          );
        })}
        {left.length > 0 && (
          <div className="left-people">
            <h4>Left the incident</h4>
            {left.map((person) => (
              <div key={person.id} className="left-person">
                <span>{person.name}</span>
                <small>{formatAge(person.leftAt ?? person.lastSeen, now)}</small>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
