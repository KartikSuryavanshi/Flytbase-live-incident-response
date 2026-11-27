import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import type {
  DroneRequest,
  IncidentSnapshot,
  LatLng,
  MessageAttachment,
  MessageScope,
  Participant,
  ProductBug,
} from '@cockpit/protocol';
import { incidentAction } from '../../api/incidents';
import type { SocketStatus } from '../../socket/socket-client';
import type { IncidentIdentity, IncidentTab, MapTool } from '../../store/incident.store';
import { useIncidentStore } from '../../store/incident.store';
import { useTelemetryStore } from '../../store/telemetry.store';
import { formatDuration, formatTime, freshnessOf } from '../../utils/freshness';
import { ChatPanel } from './ChatPanel';
import { ContextPanel } from './ContextPanel';
import { DroneRequestsPanel } from './DroneRequestsPanel';
import { HistoryPanel } from './HistoryPanel';
import { IncidentVideoTile } from './IncidentVideoTile';
import { PeoplePanel } from './PeoplePanel';
import { SituationPanel } from './SituationPanel';

const CesiumMap = lazy(() => import('../CesiumMap').then((m) => ({ default: m.CesiumMap })));

function averagePoint(points: LatLng[]): LatLng {
  if (points.length === 0) return { latitude: 0, longitude: 0 };
  return {
    latitude: points.reduce((sum, p) => sum + p.latitude, 0) / points.length,
    longitude: points.reduce((sum, p) => sum + p.longitude, 0) / points.length,
  };
}

function simulatedNear(center: LatLng, index: number): LatLng {
  const angle = index * 0.9;
  return {
    latitude: center.latitude + Math.sin(angle) * 0.0008,
    longitude: center.longitude + Math.cos(angle) * 0.0008,
  };
}

function browserLocation(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Geolocation is not available'));
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      () => reject(new Error('Location permission denied')),
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 10000 },
    );
  });
}

export function IncidentShell({
  snapshot,
  identity,
  review,
  reviewKey,
  socketStatus,
  bugs,
  onSnapshot,
  onError,
  onLeave,
}: {
  snapshot: IncidentSnapshot;
  identity: IncidentIdentity | null;
  review: boolean;
  reviewKey: string | null;
  socketStatus: SocketStatus;
  bugs: ProductBug[];
  onSnapshot: (snapshot: IncidentSnapshot) => void;
  onError: (message: string | null) => void;
  onLeave?: () => void;
}) {
  const incident = snapshot.incident;
  const live = incident.status === 'active' && !review;
  const tab = useIncidentStore((s) => s.tab);
  const setTab = useIncidentStore((s) => s.setTab);
  const selection = useIncidentStore((s) => s.selection);
  const select = useIncidentStore((s) => s.select);
  const tool = useIncidentStore((s) => s.tool);
  const setTool = useIncidentStore((s) => s.setTool);
  const draftPoints = useIncidentStore((s) => s.draftPoints);
  const addDraftPoint = useIncidentStore((s) => s.addDraftPoint);
  const clearDraft = useIncidentStore((s) => s.clearDraft);
  const devices = useTelemetryStore((s) => s.devices);
  const telemetry = useTelemetryStore((s) => s.data);

  const [mobilePanel, setMobilePanel] = useState<'left' | 'map' | 'right'>('map');
  const [shareOpen, setShareOpen] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [focus, setFocus] = useState<{ latitude: number; longitude: number; seq: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [supersedesId, setSupersedesId] = useState<string | null>(null);

  const viewerConnected = socketStatus === 'connected';
  const maskFreshness = bugs.includes('freshnessMask');
  const videoStaleBug = bugs.includes('videoStale');
  const collapseSchema = bugs.includes('telemetrySchemaCollapse');
  const outOfOrder = bugs.includes('historyOutOfOrder');
  const mobileLayoutBreak = bugs.includes('mobileLayoutBreak');
  const me = identity?.participantId ?? null;
  const isOwner = !!me && me === incident.ownerId;

  const act = useCallback(
    async (path: string, body: Record<string, unknown> = {}) => {
      if (!identity) return null;
      try {
        const next = await incidentAction<IncidentSnapshot>(incident.id, path, {
          participantId: identity.participantId,
          accessKey: identity.accessKey,
          ...body,
        });
        onSnapshot(next);
        onError(null);
        return next;
      } catch (e) {
        onError((e as Error).message);
        return null;
      }
    },
    [identity, incident.id, onSnapshot, onError],
  );

  const drones = devices.filter((d) => d.type === 'drone');
  const selectedDroneId = selection?.kind === 'drone' ? selection.id : selection ? undefined : drones[0]?.id;
  const selectedDrone = drones.find((d) => d.id === selectedDroneId);
  const droneData = selectedDrone ? telemetry[selectedDrone.id] : undefined;
  const droneFreshness = freshnessOf({
    timestamp: droneData?.heartbeat?.device_heartbeat_timestamp ?? droneData?.global_position?.timestamp,
    sourceConnected: droneData?.heartbeat?.connected,
    viewerConnected,
    mask: maskFreshness,
  });

  const participants = useMemo(() => {
    return snapshot.participants.map((p) => ({
      ...p,
      freshness: freshnessOf({ timestamp: p.lastSeen, viewerConnected, mask: maskFreshness }),
    }));
  }, [snapshot.participants, viewerConnected, maskFreshness]);
  const stalePeople = participants.filter((p) => p.status !== 'left' && p.freshness !== 'live').length;

  const urgent = [...snapshot.messages]
    .reverse()
    .find((m) => m.priority === 'urgent' && m.actorId !== me && !m.acknowledgedBy.includes(me ?? ''));

  const joinLink = `${window.location.origin}/incident/${incident.id}?code=${incident.code}`;
  const reviewLink = `${window.location.origin}/review/${incident.id}?key=${incident.reviewKey}`;

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onError('Copy failed — select and copy the link manually.');
    }
  };

  const handleMapClick = (point: LatLng) => {
    if (!live) return;
    if (tool === 'incident') {
      void act('incident-location', {
        location: point,
        label: incident.location.label,
        radius: incident.location.radius,
      });
      setTool('none');
      setFocus({ ...point, seq: Date.now() });
      return;
    }
    if (tool !== 'none') addDraftPoint(point);
  };

  const cancelDraft = () => {
    clearDraft();
    setSupersedesId(null);
  };

  const replaceMarker = (markerId: string) => {
    const marker = snapshot.markers.find((m) => m.id === markerId);
    if (!marker) return;
    setSupersedesId(marker.id);
    setTool(marker.kind);
    marker.coordinates.forEach((point) => addDraftPoint(point));
    setDraftLabel(marker.label);
    setDraftNote(marker.note ?? '');
  };

  const submitDraft = () => {
    const minimum = tool === 'area' ? 3 : tool === 'route' ? 2 : 1;
    if (draftPoints.length < minimum) return;
    void act('markers', {
      kind: tool,
      label: draftLabel.trim() || `${tool[0].toUpperCase()}${tool.slice(1)} mark`,
      note: draftNote.trim(),
      coordinates: draftPoints,
      ...(supersedesId ? { supersedes: supersedesId } : {}),
    });
    setDraftLabel('');
    setDraftNote('');
    setSupersedesId(null);
    clearDraft();
  };

  const updateLocation = async (simulated: boolean) => {
    if (!identity) return;
    const center = incident.location;
    let location: LatLng;
    if (simulated) {
      location = simulatedNear(center, snapshot.participants.length);
    } else {
      try {
        location = await browserLocation();
      } catch (e) {
        onError((e as Error).message);
        return;
      }
    }
    await act('location', { location });
  };

  const focusParticipant = (person: Participant) => {
    if (!person.location) return;
    select({ kind: 'participant', id: person.id });
    setFocus({ ...person.location, seq: Date.now() });
    setMobilePanel('map');
  };

  const endIncident = async () => {
    if (!window.confirm('End this incident? Live access stops immediately and the record becomes read-only.')) return;
    await act('end');
  };

  const sendMessage = (payload: {
    text: string;
    scope: MessageScope;
    recipients: string[];
    priority: 'routine' | 'urgent';
    context?: { kind: 'drone' | 'participant' | 'marker' | 'location'; id?: string; label: string };
    attachment?: MessageAttachment;
  }) => act('messages', payload);

  const sendRequest = (text: string, droneId?: string) =>
    act('requests', { text, droneId, location: selection ? averagePoint(draftPoints.length ? draftPoints : [incident.location]) : undefined });

  return (
    <div
      className={`incident-app ${live ? '' : 'incident-readonly'} panel-${mobilePanel}`}
      data-testid="incident-shell"
      data-bugs={bugs.join(',')}
      data-review={review ? 'true' : 'false'}
      data-bug-mobile-layout={mobileLayoutBreak ? 'true' : undefined}
    >
      <header className="incident-header">
        <div className="incident-brand">
          <span className="brand-mark">FB</span>
          <span className="brand-text">Incident Response</span>
        </div>
        <div className="incident-title-block">
          <h1>{incident.title}</h1>
          <span>{incident.site}</span>
        </div>
        <div className="incident-header-actions">
          <span className={`badge badge-${socketStatus}`} data-testid={incident ? 'incident-socket' : undefined}>
            socket {socketStatus}
          </span>
          <span className="live-pill" data-testid="incident-status" data-status={incident.status}>
            <span className="status-dot" /> {incident.status === 'active' ? 'LIVE' : 'CLOSED'}
          </span>
          <span className="header-count">{snapshot.participants.filter((p) => p.status !== 'left').length} people</span>
          {live && <button type="button" className="btn-ghost btn-small" onClick={() => setShareOpen(true)}>Share access</button>}
          {isOwner && live && (
            <button type="button" className="btn-danger btn-small" onClick={endIncident}>End incident</button>
          )}
          {onLeave && live && (
            <button type="button" className="btn-ghost btn-small" onClick={onLeave}>Leave</button>
          )}
        </div>
      </header>

      {urgent && (
        <div className="urgent-banner" data-testid="urgent-banner">
          <span className="urgent-label">URGENT</span>
          <strong>{urgent.text}</strong>
          <span>from {snapshot.participants.find((p) => p.id === urgent.actorId)?.name ?? 'unknown'}</span>
          <button type="button" className="btn-small" onClick={() => act(`messages/${urgent.id}/ack`)}>Acknowledge</button>
        </div>
      )}

      {!live && (
        <div className="read-only-banner" data-testid="read-only-banner">
          <strong>Closed record — read only.</strong>
          <span>
            Started {formatTime(incident.startedAt)} · Ended {incident.endedAt ? formatTime(incident.endedAt) : '—'} ·{' '}
            {formatDuration((incident.endedAt ?? Date.now()) - incident.startedAt)}
          </span>
          {reviewKey && <code>{reviewLink}</code>}
        </div>
      )}

      <div className="incident-body">
        <aside className="incident-left">
          <nav className="incident-tabs" aria-label="Incident sections">
            {(['situation', 'people', 'history'] as IncidentTab[]).map((name) => (
              <button
                key={name}
                type="button"
                className={tab === name ? 'active' : ''}
                onClick={() => setTab(name)}
                data-testid={`tab-${name}`}
              >
                {name}
                {name === 'people' && stalePeople > 0 && <span className="tab-alert">{stalePeople}</span>}
              </button>
            ))}
          </nav>
          <div className="incident-left-scroll">
            {tab === 'situation' && (
              <SituationPanel
                snapshot={snapshot}
                review={!live}
                onShare={() => setShareOpen(true)}
                onFocusIncident={() => setFocus({ ...incident.location, seq: Date.now() })}
                onSelectMarker={(id) => {
                  select({ kind: 'marker', id });
                  const marker = snapshot.markers.find((m) => m.id === id);
                  if (marker) setFocus({ ...averagePoint(marker.coordinates), seq: Date.now() });
                }}
                onReplaceMarker={replaceMarker}
              />
            )}
            {tab === 'people' && (
              <PeoplePanel
                snapshot={snapshot}
                identity={identity}
                review={!live}
                viewerConnected={viewerConnected}
                mask={maskFreshness}
                onLocate={focusParticipant}
                onUpdateLocation={(simulated) => void updateLocation(simulated)}
                onSimulateTeam={() => void act('simulate')}
              />
            )}
            {tab === 'history' && <HistoryPanel snapshot={snapshot} outOfOrder={outOfOrder} />}
          </div>
        </aside>

        <main className="incident-map-area">
          <Suspense fallback={<div className="map-loading">Loading live map…</div>}>
            <CesiumMap
              incident={snapshot}
              selection={selection}
              onSelect={(next) => select(next)}
              onMapClick={handleMapClick}
              focus={focus}
              maskFreshness={maskFreshness}
              viewerConnected={viewerConnected}
            />
          </Suspense>

          <div className="map-topbar">
            <span className="map-chip">Map · shared view</span>
            <span className="map-chip">{participants.filter((p) => p.location && p.status !== 'left').length} positioned</span>
            <span className={`map-chip ${stalePeople ? 'warn' : ''}`}>
              {stalePeople ? `${stalePeople} stale responder${stalePeople > 1 ? 's' : ''}` : 'responders current'}
            </span>
          </div>

          <div className="map-tools" role="group" aria-label="Map marking tools">
            {([
              { id: 'point' as MapTool, icon: '◉', label: 'Point' },
              { id: 'area' as MapTool, icon: '▱', label: 'Area' },
              { id: 'route' as MapTool, icon: '⤳', label: 'Route' },
              { id: 'incident' as MapTool, icon: '⚑', label: 'Incident area' },
            ]).map((item) => (
              <button
                key={item.id}
                type="button"
                className={tool === item.id ? 'active' : ''}
                disabled={!live}
                onClick={() => setTool(tool === item.id ? 'none' : item.id)}
                title={item.label}
              >
                <span>{item.icon}</span>
                <small>{item.label}</small>
              </button>
            ))}
          </div>

          {tool !== 'none' && (
            <div className="draft-card" data-testid="map-draft">
              <div className="draft-head">
                <strong>{tool === 'incident' ? 'Click the map to move the incident area' : `New ${tool} mark`}</strong>
                <button type="button" className="link-button" onClick={cancelDraft}>Cancel</button>
              </div>
              {supersedesId && (
                <div className="supersede-notice" data-testid="supersede-notice">
                  Replacing {snapshot.markers.find((m) => m.id === supersedesId)?.label ?? supersedesId}
                </div>
              )}
              {tool !== 'incident' && (
                <>
                  <div className="draft-count">{draftPoints.length} point(s) selected</div>
                  <input value={draftLabel} onChange={(e) => setDraftLabel(e.target.value)} placeholder="Label, e.g. Tank 3" aria-label="Marker label" />
                  <textarea value={draftNote} onChange={(e) => setDraftNote(e.target.value)} placeholder="What should everyone know?" rows={2} aria-label="Marker note" />
                  <button type="button" className="btn btn-primary btn-small" onClick={submitDraft}>Share with everyone</button>
                </>
              )}
            </div>
          )}

          <IncidentVideoTile
            drone={selectedDrone}
            mask={maskFreshness}
            videoStaleBug={videoStaleBug}
            viewerConnected={viewerConnected}
            telemetryFreshness={droneFreshness}
          />

          <div className="map-mobile-switch">
            <button type="button" onClick={() => setMobilePanel('left')}>Team</button>
            <button type="button" onClick={() => setMobilePanel('map')}>Map</button>
            <button type="button" onClick={() => setMobilePanel('right')}>Talk</button>
          </div>
        </main>

        <aside className="incident-right">
          <ContextPanel
            snapshot={snapshot}
            selection={selection}
            viewerConnected={viewerConnected}
            mask={maskFreshness}
            collapseSchema={collapseSchema}
            onSelect={(next) => select(next)}
          />
          <ChatPanel
            snapshot={snapshot}
            identity={identity}
            review={!live}
            selection={selection}
            onSend={(payload) => void sendMessage(payload)}
            onAck={(messageId) => void act(`messages/${messageId}/ack`)}
          />
          <DroneRequestsPanel
            snapshot={snapshot}
            identity={identity}
            review={!live}
            selection={selection}
            onAdd={(text, droneId) => void sendRequest(text, droneId)}
            onUpdate={(id, status: DroneRequest['status']) => void act(`requests/${id}`, { status })}
          />
        </aside>
      </div>

      {shareOpen && (
        <div className="modal-backdrop" onClick={() => setShareOpen(false)}>
          <div className="share-modal" onClick={(e) => e.stopPropagation()} data-testid="share-modal">
            <button type="button" className="modal-close" onClick={() => setShareOpen(false)} aria-label="Close">×</button>
            <span className="eyebrow">Bring someone in</span>
            <h2>Share this incident</h2>
            <p>Anyone with this link can join this incident only, without an account.</p>
            <label>Join link</label>
            <div className="copy-row">
              <code>{joinLink}</code>
              <button type="button" className="btn btn-primary btn-small" onClick={() => void copy(joinLink)}>{copied ? 'Copied' : 'Copy'}</button>
            </div>
            <label>Access code</label>
            <div className="copy-row">
              <code className="code-large" data-testid="join-code">{incident.code}</code>
              <button type="button" className="btn-ghost btn-small" onClick={() => void copy(incident.code)}>Copy</button>
            </div>
            <div className="share-note">
              Access is limited to this incident. Live links stop working when you end it.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
