import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { JoinIncidentResult, ParticipantRole } from '@cockpit/protocol';
import { createIncident, joinIncident } from '../api/incidents';
import { config } from '../config';
import { loadIdentity, saveIdentity, type IncidentIdentity } from '../store/incident.store';

const ROLES: ParticipantRole[] = ['commander', 'pilot', 'field', 'remote', 'security', 'medical', 'utility'];

export function HomePage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'start' | 'join'>('start');
  const [title, setTitle] = useState('Chemical site fire');
  const [site, setSite] = useState('Industrial estate · Warehouse 4');
  const [ownerName, setOwnerName] = useState(() => localStorage.getItem('flytbase.name') ?? '');
  const [code, setCode] = useState('');
  const [joinName, setJoinName] = useState(() => localStorage.getItem('flytbase.name') ?? '');
  const [role, setRole] = useState<ParticipantRole>('field');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState<{ simulator: string; video: string } | null>(null);

  useEffect(() => {
    fetch(`${config.apiUrl}/api/health`)
      .then((r) => r.json())
      .then((h) => setHealth(h))
      .catch(() => undefined);
  }, []);

  const finish = (result: JoinIncidentResult, name: string, chosenRole: ParticipantRole) => {
    const identity: IncidentIdentity = {
      incidentId: result.incidentId,
      participantId: result.participantId,
      accessKey: result.accessKey,
      name,
      role: chosenRole,
    };
    saveIdentity(identity);
    localStorage.setItem('flytbase.name', name);
    navigate(`/incident/${result.incidentId}`);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'start') {
        const result = await createIncident({
          title: title.trim() || 'Live incident',
          site: site.trim(),
          ownerName: ownerName.trim() || 'Incident owner',
          role: 'owner',
          latitude: 18.5613,
          longitude: 73.6944,
          radius: 500,
        });
        finish(result, ownerName.trim() || 'Incident owner', 'owner');
      } else {
        const existing = loadIdentity(code.trim().toUpperCase());
        const result = await joinIncident({
          code: code.trim(),
          name: joinName.trim(),
          role,
          participantId: existing?.participantId,
        });
        finish(result, joinName.trim(), role);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="home-page" data-testid="home-page">
      <div className="home-glow" />
      <header className="home-header">
        <div className="home-brand">
          <span className="brand-mark">FB</span>
          <span>FlytBase</span>
        </div>
        <div className="home-health">
          <span className={`health-dot ${health?.simulator === 'connected' ? 'ok' : ''}`} />
          simulator {health?.simulator ?? 'checking'}
          <span className={`health-dot ${health?.video === 'up' ? 'ok' : ''}`} />
          video {health?.video ?? 'checking'}
        </div>
      </header>

      <main className="home-main">
        <section className="home-intro">
          <span className="home-kicker">LIVE INCIDENT RESPONSE</span>
          <h1>
            One live picture,
            <br />
            everyone on the same page.
          </h1>
          <p>
            Bring the drone view and every responder into one secure incident space. No accounts, no install,
            no briefing from memory.
          </p>
          <div className="home-points">
            <div><span>01</span> Join with a code in seconds</div>
            <div><span>02</span> See drones, people and marks live</div>
            <div><span>03</span> Keep a record you can review</div>
          </div>
        </section>

        <section className="home-card">
          <div className="home-mode-switch">
            <button type="button" className={mode === 'start' ? 'active' : ''} onClick={() => { setMode('start'); setError(null); }}>
              Start incident
            </button>
            <button type="button" className={mode === 'join' ? 'active' : ''} onClick={() => { setMode('join'); setError(null); }}>
              Join with code
            </button>
          </div>
          <form onSubmit={submit}>
            {mode === 'start' ? (
              <>
                <label>
                  What is happening?
                  <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Chemical site fire" />
                </label>
                <label>
                  Site
                  <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="Industrial estate · Gate 3" />
                </label>
                <label>
                  Your name
                  <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Incident owner" />
                </label>
              </>
            ) : (
              <>
                <label>
                  Access code
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="ABCDEFGH"
                    maxLength={8}
                    className="code-input"
                  />
                </label>
                <label>
                  Your name
                  <input value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="Your name" />
                </label>
                <label>
                  Role
                  <select value={role} onChange={(e) => setRole(e.target.value as ParticipantRole)}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {error && <div className="form-error" data-testid="home-error">{error}</div>}
            <button type="submit" className="btn btn-primary home-submit" disabled={busy}>
              {busy ? 'Connecting…' : mode === 'start' ? 'Start live incident' : 'Join incident'}
            </button>
          </form>
          <div className="home-card-foot">
            <a href={`${config.apiUrl}/dashboard`} target="_blank" rel="noreferrer">
              Open control panel →
            </a>
            <span>Simulation environment · no real flights</span>
          </div>
        </section>
      </main>
    </div>
  );
}
