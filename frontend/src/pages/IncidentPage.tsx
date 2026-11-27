import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { DEVICES_TOPIC } from '@cockpit/protocol';
import type { DeviceInfo, JoinIncidentResult, ParticipantRole } from '@cockpit/protocol';
import { fetchBugs, fetchLiveSnapshot, fetchReviewSnapshot, incidentAction, joinIncident } from '../api/incidents';
import { apiFetch } from '../api/client';
import { config } from '../config';
import { IncidentShell } from '../components/incident/IncidentShell';
import { useDeviceSubscriptions } from '../hooks/useDeviceSubscriptions';
import { socketClient } from '../socket/socket-client';
import { loadIdentity, saveIdentity, useIncidentStore, type IncidentIdentity } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';

const ROLES: ParticipantRole[] = ['commander', 'pilot', 'field', 'remote', 'security', 'medical', 'utility'];

export function IncidentPage({ review = false }: { review?: boolean }) {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const snapshot = useIncidentStore((s) => s.snapshot);
  const loading = useIncidentStore((s) => s.loading);
  const error = useIncidentStore((s) => s.error);
  const socketStatus = useIncidentStore((s) => s.socketStatus);
  const bugs = useIncidentStore((s) => s.bugs);
  const setSnapshot = useIncidentStore((s) => s.setSnapshot);
  const setLoading = useIncidentStore((s) => s.setLoading);
  const setError = useIncidentStore((s) => s.setError);
  const setIdentityState = useIncidentStore((s) => s.setIdentity);
  const setReviewKey = useIncidentStore((s) => s.setReviewKey);
  const setSocketStatus = useIncidentStore((s) => s.setSocketStatus);
  const setBugs = useIncidentStore((s) => s.setBugs);
  const reset = useIncidentStore((s) => s.reset);

  const devices = useTelemetryStore((s) => s.devices);
  const setDevices = useTelemetryStore((s) => s.setDevices);
  const key = searchParams.get('key') ?? '';
  const code = searchParams.get('code') ?? '';

  const [identity, setIdentity] = useState<IncidentIdentity | null>(() => loadIdentity(id));
  const [gateCode, setGateCode] = useState(code);
  const [gateName, setGateName] = useState(() => localStorage.getItem('flytbase.name') ?? '');
  const [gateRole, setGateRole] = useState<ParticipantRole>('field');
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  const validIdentity = identity?.incidentId === id ? identity : null;
  const needsGate = !review && !validIdentity;

  useDeviceSubscriptions(devices, config.orgId);

  useEffect(() => {
    reset();
    setIdentity(loadIdentity(id));
  }, [id, reset]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    if (review) {
      if (!key) {
        setError('This review link is missing its access key.');
        return;
      }
      setReviewKey(key);
      fetchReviewSnapshot(id, key)
        .then((s) => !cancelled && setSnapshot(s))
        .catch((e) => !cancelled && setError((e as Error).message));
    } else if (validIdentity) {
      setIdentityState(validIdentity);
      fetchLiveSnapshot(id, validIdentity)
        .then((s) => !cancelled && setSnapshot(s))
        .catch((e) => !cancelled && setError((e as Error).message));
    }
    return () => {
      cancelled = true;
    };
  }, [id, review, key, validIdentity, setError, setIdentityState, setLoading, setReviewKey, setSnapshot]);

  useEffect(() => {
    if (review || !validIdentity) return;
    socketClient.connect(config.apiUrl, config.orgId);
    const offDevices = socketClient.subscribe(DEVICES_TOPIC, (payload) => {
      if (Array.isArray(payload)) setDevices(payload as DeviceInfo[]);
    });
    apiFetch<{ devices: DeviceInfo[] }>('/api/devices')
      .then((res) => {
        if (useTelemetryStore.getState().devices.length === 0) setDevices(res.devices);
      })
      .catch(() => undefined);
    const offState = socketClient.joinIncident(validIdentity, (next) => {
      if (next.incident.id === id) setSnapshot(next);
    });
    const offStatus = socketClient.onStatus(setSocketStatus);
    const heartbeat = setInterval(() => socketClient.heartbeatIncidents(), 3000);
    const loadBugs = () => {
      fetchBugs()
        .then((r) => setBugs(r.bugs))
        .catch(() => undefined);
    };
    loadBugs();
    const bugTimer = setInterval(loadBugs, 5000);
    return () => {
      clearInterval(heartbeat);
      clearInterval(bugTimer);
      offDevices();
      offState();
      offStatus();
      socketClient.disconnect();
    };
  }, [id, review, validIdentity, setDevices, setSocketStatus, setSnapshot, setBugs]);

  const submitGate = async (event: FormEvent) => {
    event.preventDefault();
    const submittedCode = gateCode.trim().toUpperCase();
    setGateError(null);
    if (!submittedCode) {
      setGateError('Open the share link or enter the access code.');
      return;
    }
    if (!gateName.trim()) {
      setGateError('Enter your name so the team knows who joined.');
      return;
    }
    setGateBusy(true);
    try {
      const result: JoinIncidentResult = await joinIncident({
        code: submittedCode,
        name: gateName.trim(),
        role: gateRole,
        participantId: validIdentity?.participantId,
      });
      const next: IncidentIdentity = {
        incidentId: result.incidentId,
        participantId: result.participantId,
        accessKey: result.accessKey,
        name: gateName.trim(),
        role: gateRole,
      };
      saveIdentity(next);
      localStorage.setItem('flytbase.name', gateName.trim());
      setIdentity(next);
      navigate(`/incident/${result.incidentId}`, { replace: true });
    } catch (e) {
      setGateError((e as Error).message);
    } finally {
      setGateBusy(false);
    }
  };

  const leave = async () => {
    if (!validIdentity) return;
    await incidentAction(validIdentity.incidentId, 'leave', {
      participantId: validIdentity.participantId,
      accessKey: validIdentity.accessKey,
    }).catch(() => undefined);
    localStorage.removeItem(`flytbase.incident.${validIdentity.incidentId}`);
    navigate('/');
  };

  if (needsGate) {
    return (
      <div className="gate-page" data-testid="join-gate">
        <div className="gate-card">
          <span className="brand-mark">FB</span>
          <span className="eyebrow">Invited to a live incident</span>
          <h1>Join the response</h1>
          <p>No account or install. Enter your name and you are in.</p>
          <form onSubmit={submitGate}>
            <label>
              Access code
              <input
                value={gateCode}
                onChange={(e) => setGateCode(e.target.value.toUpperCase())}
                placeholder="ABCDEFGH"
                maxLength={8}
                className="code-input"
              />
            </label>
            <label>
              Your name
              <input value={gateName} onChange={(e) => setGateName(e.target.value)} placeholder="e.g. Ravi from Fire" />
            </label>
            <label>
              Role
              <select value={gateRole} onChange={(e) => setGateRole(e.target.value as ParticipantRole)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>
            {gateError && <div className="form-error">{gateError}</div>}
            <button type="submit" className="btn btn-primary home-submit" disabled={gateBusy}>
              {gateBusy ? 'Joining…' : 'Join incident'}
            </button>
          </form>
          <button type="button" className="link-button" onClick={() => navigate('/')}>Back to start</button>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="incident-loading" data-testid="incident-loading">
        <div className="loader-ring" />
        <h2>{error ? 'Could not open this incident' : 'Connecting to the incident…'}</h2>
        <p>{error ?? 'Loading the shared picture, people and history.'}</p>
        {error && <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>Go back</button>}
      </div>
    );
  }

  return (
    <IncidentShell
      snapshot={snapshot}
      identity={validIdentity}
      review={review || snapshot.incident.status === 'ended'}
      reviewKey={key || snapshot.incident.reviewKey}
      socketStatus={socketStatus}
      bugs={bugs}
      onSnapshot={setSnapshot}
      onError={setError}
      onLeave={leave}
    />
  );
}
