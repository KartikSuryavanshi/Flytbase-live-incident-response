import { Router } from 'express';
import type {
  CreateIncidentRequest,
  DebugBugRequest,
  DroneRequestStatus,
  IncidentAuth,
  JoinIncidentRequest,
  LatLng,
  MarkerKind,
  MessageAttachment,
  MessageScope,
  ParticipantLocation,
  ProductBug,
} from '@cockpit/protocol';
import { IncidentError, type IncidentStore } from './store.js';

type Req = import('express').Request;
type Res = import('express').Response;

function authFrom(req: Req): IncidentAuth {
  const source = { ...(req.query ?? {}), ...(req.body ?? {}) } as Record<string, unknown>;
  return {
    incidentId: String(req.params.id ?? ''),
    participantId: typeof source.participantId === 'string' ? source.participantId : '',
    accessKey: typeof source.accessKey === 'string' ? source.accessKey : '',
  };
}

function handle(res: Res, fn: () => unknown): void {
  try {
    res.json(fn());
  } catch (e) {
    const error = e as Error;
    const status = error instanceof IncidentError ? error.status : 400;
    res.status(status).json({ error: error.message });
  }
}

function string(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function latLng(value: unknown): LatLng | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const v = value as LatLng;
  if (!Number.isFinite(v.latitude) || !Number.isFinite(v.longitude)) return undefined;
  return { latitude: v.latitude, longitude: v.longitude };
}

function messageAttachment(value: unknown): MessageAttachment | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const a = value as Record<string, unknown>;
  if (typeof a.name !== 'string' || typeof a.type !== 'string' || typeof a.dataUrl !== 'string') return undefined;
  return { name: a.name, type: a.type, dataUrl: a.dataUrl };
}

export function incidentRouter(store: IncidentStore): Router {
  const r = Router();

  r.post('/incidents', (req, res) => handle(res, () => store.create(req.body as CreateIncidentRequest)));

  r.post('/incidents/join', (req, res) => handle(res, () => store.join(req.body as JoinIncidentRequest)));

  r.get('/incidents/debug/bugs', (_req, res) => res.json({ bugs: store.listBugs() }));
  r.post('/incidents/debug/bug', (req, res) =>
    handle(res, () => ({ bugs: store.setBug(req.body as DebugBugRequest) })),
  );
  r.delete('/incidents/debug/bug', (_req, res) => res.json({ bugs: store.clearBugs() }));

  r.get('/incidents/:id/review', (req, res) =>
    handle(res, () => store.review(req.params.id, string(req.query.key))),
  );

  r.get('/incidents/:id', (req, res) => {
    const auth = authFrom(req);
    if (auth.accessKey && !auth.participantId) return handle(res, () => store.review(auth.incidentId, auth.accessKey));
    return handle(res, () => store.liveSnapshot(auth));
  });

  r.post('/incidents/:id/end', (req, res) =>
    handle(res, () => store.end(req.params.id, string(req.body?.participantId))),
  );
  r.post('/incidents/:id/leave', (req, res) =>
    handle(res, () => store.leave(req.params.id, string(req.body?.participantId))),
  );
  r.post('/incidents/:id/presence', (req, res) => {
    const auth = authFrom(req);
    const status = req.body?.status === 'disconnected' ? 'disconnected' : 'connected';
    return handle(res, () => {
      store.presence(auth, status);
      return { ok: true };
    });
  });
  r.post('/incidents/:id/heartbeat', (req, res) =>
    handle(res, () => {
      store.heartbeat(authFrom(req));
      return { ok: true };
    }),
  );
  r.post('/incidents/:id/location', (req, res) => {
    const body = req.body ?? {};
    const location = latLng(body.location ?? body);
    if (!location) return res.status(400).json({ error: 'Valid location required' });
    const extra: ParticipantLocation = {
      ...location,
      ...(Number.isFinite(body.accuracy) ? { accuracy: body.accuracy } : {}),
      ...(Number.isFinite(body.heading) ? { heading: body.heading } : {}),
    };
    return handle(res, () => store.location(req.params.id, string(body.participantId), extra));
  });
  r.post('/incidents/:id/incident-location', (req, res) => {
    const body = req.body ?? {};
    const location = latLng(body.location ?? body);
    if (!location) return res.status(400).json({ error: 'Valid location required' });
    return handle(res, () =>
      store.setIncidentLocation(req.params.id, string(body.participantId), {
        ...location,
        label: string(body.label),
        radius: Number.isFinite(body.radius) ? body.radius : undefined,
        updatedAt: Date.now(),
        actorId: string(body.participantId),
      } as Parameters<typeof store.setIncidentLocation>[2]),
    );
  });
  r.post('/incidents/:id/markers', (req, res) => {
    const body = req.body ?? {};
    const coordinates = Array.isArray(body.coordinates)
      ? (body.coordinates as unknown[]).map(latLng).filter((c): c is LatLng => !!c)
      : [];
    return handle(res, () =>
      store.addMarker(req.params.id, string(body.participantId), {
        kind: string(body.kind, 'point') as MarkerKind,
        label: string(body.label),
        note: string(body.note),
        color: string(body.color),
        coordinates: coordinates.length ? coordinates : [latLng(body) ?? latLng(body.location) ?? { latitude: 0, longitude: 0 }],
        supersedes: string(body.supersedes),
      }),
    );
  });
  r.post('/incidents/:id/messages', (req, res) => {
    const body = req.body ?? {};
    return handle(res, () =>
      store.addMessage(req.params.id, string(body.participantId), {
        text: string(body.text),
        scope: string(body.scope, 'all') as MessageScope,
        recipients: Array.isArray(body.recipients) ? body.recipients : [],
        priority: body.priority === 'urgent' ? 'urgent' : 'routine',
        context: body.context,
        attachment: messageAttachment(body.attachment),
      }),
    );
  });
  r.post('/incidents/:id/messages/:messageId/ack', (req, res) =>
    handle(res, () =>
      store.acknowledgeMessage(req.params.id, string(req.body?.participantId), req.params.messageId),
    ),
  );
  r.post('/incidents/:id/requests', (req, res) => {
    const body = req.body ?? {};
    return handle(res, () =>
      store.addRequest(req.params.id, string(body.participantId), {
        text: string(body.text),
        droneId: string(body.droneId),
        location: latLng(body.location ?? body),
      }),
    );
  });
  r.post('/incidents/:id/requests/:requestId', (req, res) =>
    handle(res, () =>
      store.updateRequest(
        req.params.id,
        string(req.body?.participantId),
        req.params.requestId,
        string(req.body?.status, 'acknowledged') as DroneRequestStatus,
      ),
    ),
  );
  r.post('/incidents/:id/simulate', (req, res) =>
    handle(res, () => store.addSimulatedTeam(req.params.id, string(req.body?.participantId))),
  );

  return r;
}

export type { ProductBug };
