import { randomBytes, randomUUID } from 'node:crypto';
import {
  INCIDENT_ROOM,
  PRODUCT_BUGS,
} from '@cockpit/protocol';
import type {
  CreateIncidentRequest,
  DebugBugRequest,
  DroneRequest,
  DroneRequestStatus,
  Incident,
  IncidentAuth,
  IncidentEvent,
  IncidentEventType,
  IncidentLocation,
  IncidentMarker,
  IncidentMessage,
  IncidentSnapshot,
  JoinIncidentRequest,
  JoinIncidentResult,
  LatLng,
  MarkerKind,
  MessageAttachment,
  MessageScope,
  Participant,
  ParticipantRole,
  ParticipantLocation,
  PresenceStatus,
  ProductBug,
} from '@cockpit/protocol';

const HOME = { latitude: 18.5613, longitude: 73.6944 };
const MAX_ATTACHMENT_DATA_URL_LENGTH = 1024 * 1024;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PARTICIPANT_COLORS = ['#6d8ad3', '#1eae6d', '#f16722', '#a78bfa', '#22d3ee', '#f472b6', '#fdb022', '#94a3b8'];
const VALID_ROLES: ParticipantRole[] = [
  'owner',
  'pilot',
  'commander',
  'field',
  'remote',
  'security',
  'medical',
  'utility',
  'reviewer',
];

export class IncidentError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

interface IncidentRecord {
  incident: Incident;
  participants: Participant[];
  markers: IncidentMarker[];
  messages: IncidentMessage[];
  requests: DroneRequest[];
  events: IncidentEvent[];
  seq: number;
}

export interface UpdateMeta {
  type?: IncidentEventType;
  actorId?: string;
}

export interface IncidentStoreDeps {
  onUpdate: (incidentId: string, snapshot: IncidentSnapshot, meta?: UpdateMeta) => void;
}

function randomCode(length: number): string {
  const bytes = randomBytes(length);
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function rounded(value: number): number {
  return Math.round(value * 100000) / 100000;
}

function offsetLatLng(value: LatLng): LatLng {
  return {
    latitude: rounded(value.latitude + 0.02),
    longitude: rounded(value.longitude + 0.02),
  };
}

function validLatLng(value: unknown): value is LatLng {
  if (!value || typeof value !== 'object') return false;
  const v = value as LatLng;
  return (
    Number.isFinite(v.latitude) &&
    Number.isFinite(v.longitude) &&
    Math.abs(v.latitude) <= 90 &&
    Math.abs(v.longitude) <= 180
  );
}

function normalizeRole(value: ParticipantRole | undefined, fallback: ParticipantRole): ParticipantRole {
  return value && VALID_ROLES.includes(value) ? value : fallback;
}

export class IncidentStore {
  private readonly incidents = new Map<string, IncidentRecord>();
  private readonly bugs = new Map<ProductBug, boolean>();
  private simulatedTick = 0;

  constructor(private readonly deps: IncidentStoreDeps) {}

  listBugs(): ProductBug[] {
    return PRODUCT_BUGS.filter((b) => this.bugs.get(b) === true);
  }

  setBug(req: DebugBugRequest): ProductBug[] {
    if (!PRODUCT_BUGS.includes(req.name)) throw new IncidentError('unknown bug', 404);
    this.bugs.set(req.name, req.enabled === true);
    return this.listBugs();
  }

  clearBugs(): ProductBug[] {
    this.bugs.clear();
    return this.listBugs();
  }

  private bug(name: ProductBug): boolean {
    return this.bugs.get(name) === true;
  }

  create(req: CreateIncidentRequest): JoinIncidentResult {
    const title = String(req?.title ?? '').trim() || 'Live incident';
    const ownerName = String(req?.ownerName ?? '').trim() || 'Incident owner';
    const id = randomUUID();
    const ownerId = randomUUID();
    const location: IncidentLocation = {
      latitude: Number.isFinite(req.latitude) ? rounded(req.latitude as number) : HOME.latitude,
      longitude: Number.isFinite(req.longitude) ? rounded(req.longitude as number) : HOME.longitude,
      radius: Number.isFinite(req.radius) && (req.radius as number) > 0 ? (req.radius as number) : 400,
      label: String(req.site ?? title).trim() || title,
      updatedAt: Date.now(),
      actorId: ownerId,
    };
    const incident: Incident = {
      id,
      code: randomCode(8),
      reviewKey: randomBytes(24).toString('hex'),
      title,
      site: String(req.site ?? '').trim() || 'Field site',
      status: 'active',
      startedAt: Date.now(),
      ownerId,
      location,
    };
    const owner: Participant = {
      id: ownerId,
      name: ownerName,
      role: 'owner',
      status: 'connected',
      color: PARTICIPANT_COLORS[0],
      joinedAt: incident.startedAt,
      lastSeen: incident.startedAt,
    };
    const record: IncidentRecord = {
      incident,
      participants: [owner],
      markers: [],
      messages: [],
      requests: [],
      events: [],
      seq: 0,
    };
    this.incidents.set(id, record);
    this.event(record, ownerId, 'incident.started', `${ownerName} started “${title}”`, {
      site: incident.site,
      location,
    });
    return {
      incidentId: id,
      participantId: ownerId,
      accessKey: incident.code,
      snapshot: this.snapshot(id),
    };
  }

  join(req: JoinIncidentRequest): JoinIncidentResult {
    const code = String(req?.code ?? '').trim().toUpperCase();
    const name = String(req?.name ?? '').trim();
    if (!name) throw new IncidentError('Enter your name to join');
    const record = this.findByCode(code);
    if (!record) throw new IncidentError('That incident code was not found', 404);
    if (record.incident.status !== 'active') throw new IncidentError('This incident has ended', 410);

    const returning = typeof req.participantId === 'string'
      ? record.participants.find((p) => p.id === req.participantId && p.status !== 'left')
      : undefined;
    const sameName = record.participants.find(
      (p) => p.status !== 'left' && p.name.trim().toLowerCase() === name.toLowerCase(),
    );
    const existing = this.bug('duplicateJoin') ? undefined : returning ?? sameName;

    if (existing) {
      existing.status = 'connected';
      existing.name = name;
      existing.lastSeen = Date.now();
      if (existing.role === 'reviewer') existing.role = normalizeRole(req.role, 'field');
      this.event(record, existing.id, 'presence.connected', `${existing.name} reconnected`);
      this.emit(record);
      return {
        incidentId: record.incident.id,
        participantId: existing.id,
        accessKey: record.incident.code,
        snapshot: this.snapshot(record.incident.id),
      };
    }

    const participant: Participant = {
      id: randomUUID(),
      name,
      role: normalizeRole(req.role, 'field'),
      status: 'joined',
      color: PARTICIPANT_COLORS[record.participants.length % PARTICIPANT_COLORS.length],
      joinedAt: Date.now(),
      lastSeen: Date.now(),
    };
    record.participants.push(participant);
    this.event(record, participant.id, 'participant.joined', `${name} joined as ${participant.role}`, {
      role: participant.role,
    });
    this.emit(record);
    return {
      incidentId: record.incident.id,
      participantId: participant.id,
      accessKey: record.incident.code,
      snapshot: this.snapshot(record.incident.id),
    };
  }

  snapshot(id: string): IncidentSnapshot {
    const record = this.require(id);
    const result = clone({
      incident: record.incident,
      participants: record.participants,
      markers: record.markers,
      messages: record.messages,
      requests: record.requests,
      events: record.events,
    });
    if (this.bug('mapWrongPosition')) {
      for (const participant of result.participants) {
        if (participant.location) participant.location = { ...participant.location, ...offsetLatLng(participant.location) };
      }
      for (const marker of result.markers) marker.coordinates = marker.coordinates.map(offsetLatLng);
    }
    if (this.bug('historyOutOfOrder')) result.events.reverse();
    return result;
  }

  /** Read-only access to a closed incident via its review key. */
  review(id: string, key: string): IncidentSnapshot {
    const record = this.require(id);
    if (key !== record.incident.reviewKey) throw new IncidentError('Invalid review key', 403);
    return this.snapshot(id);
  }

  /** Authorizes a live participant for HTTP mutations and socket rooms. */
  authorize(auth: IncidentAuth): IncidentRecord {
    if (!auth || typeof auth.incidentId !== 'string' || typeof auth.participantId !== 'string') {
      throw new IncidentError('Missing incident credentials', 401);
    }
    const record = this.require(auth.incidentId);
    if (record.incident.status !== 'active') throw new IncidentError('This incident has ended', 410);
    const validKey = auth.accessKey === record.incident.code || auth.accessKey === record.incident.reviewKey;
    const participant = record.participants.find((p) => p.id === auth.participantId && p.status !== 'left');
    if (!validKey || !participant) throw new IncidentError('Not authorized for this incident', 403);
    return record;
  }

  /** A browser may read the live snapshot while connected with its participant token. */
  liveSnapshot(auth: IncidentAuth): IncidentSnapshot {
    const record = this.authorize(auth);
    const result = this.snapshot(record.incident.id);
    if (this.bug('accessLeak')) {
      result.participants.push({
        id: 'leaked-from-other-incident',
        name: 'Leaked From Other Incident',
        role: 'field',
        status: 'connected',
        color: PARTICIPANT_COLORS[PARTICIPANT_COLORS.length - 1],
        joinedAt: record.incident.startedAt,
        lastSeen: record.incident.startedAt,
      });
    }
    return result;
  }

  end(id: string, participantId: string): IncidentSnapshot {
    const record = this.require(id);
    const participant = record.participants.find((p) => p.id === participantId);
    if (!participant) throw new IncidentError('Not authorized for this incident', 403);
    if (participant.id !== record.incident.ownerId) throw new IncidentError('Only the incident owner can end it', 403);
    if (record.incident.status !== 'active') return this.snapshot(id);
    record.incident.status = 'ended';
    record.incident.endedAt = Date.now();
    for (const p of record.participants) {
      if (p.status !== 'left') {
        p.status = 'left';
        p.leftAt = record.incident.endedAt;
      }
    }
    this.event(record, participantId, 'incident.ended', `${participant.name} ended the incident`, {
      endedAt: record.incident.endedAt,
    });
    this.emit(record);
    return this.snapshot(id);
  }

  leave(id: string, participantId: string): IncidentSnapshot {
    const record = this.require(id);
    const participant = this.participant(record, participantId);
    if (participant.status === 'left') return this.snapshot(id);
    participant.status = 'left';
    participant.leftAt = Date.now();
    this.event(record, participant.id, 'participant.left', `${participant.name} left the incident`);
    this.emit(record);
    return this.snapshot(id);
  }

  presence(auth: IncidentAuth, status: Extract<PresenceStatus, 'connected' | 'disconnected'>): void {
    const record = this.authorize(auth);
    const participant = this.participant(record, auth.participantId);
    if (participant.status === 'left') return;
    if (participant.status === status) {
      this.touch(record, participant);
      return;
    }
    participant.status = status;
    this.touch(record, participant);
    this.event(
      record,
      participant.id,
      status === 'connected' ? 'presence.connected' : 'presence.disconnected',
      `${participant.name} ${status === 'connected' ? 'reconnected' : 'lost connection'}`,
    );
    this.emit(record);
  }

  heartbeat(auth: IncidentAuth): void {
    const record = this.authorize(auth);
    const participant = this.participant(record, auth.participantId);
    if (participant.status === 'left') return;
    this.touch(record, participant);
  }

  location(
    id: string,
    participantId: string,
    location: ParticipantLocation,
  ): IncidentSnapshot {
    const record = this.require(id);
    const participant = this.participant(record, participantId);
    if (record.incident.status !== 'active' || participant.status === 'left') {
      throw new IncidentError('Incident is not live', 410);
    }
    participant.location = {
      latitude: rounded(location.latitude),
      longitude: rounded(location.longitude),
      ...(Number.isFinite(location.accuracy) ? { accuracy: location.accuracy } : {}),
      ...(Number.isFinite(location.heading) ? { heading: location.heading } : {}),
    };
    this.touch(record, participant);
    this.event(record, participant.id, 'participant.moved', `${participant.name} updated position`, {
      location: participant.location,
    });
    this.emit(record);
    return this.snapshot(id);
  }

  setIncidentLocation(id: string, participantId: string, location: IncidentLocation): IncidentSnapshot {
    const record = this.require(id);
    const participant = this.participant(record, participantId);
    if (record.incident.status !== 'active') throw new IncidentError('Incident is not live', 410);
    if (!validLatLng(location)) throw new IncidentError('Valid coordinates are required');
    record.incident.location = {
      latitude: rounded(location.latitude),
      longitude: rounded(location.longitude),
      radius: Number.isFinite(location.radius) && location.radius > 0 ? location.radius : record.incident.location.radius,
      label: String(location.label ?? record.incident.location.label).trim() || 'Incident location',
      updatedAt: Date.now(),
      actorId: participant.id,
    };
    this.event(record, participant.id, 'incident.location', `${participant.name} moved the incident marker to ${record.incident.location.label}`, {
      location: record.incident.location,
    });
    this.emit(record);
    return this.snapshot(id);
  }

  addMarker(
    id: string,
    participantId: string,
    input: {
      kind: MarkerKind;
      label: string;
      note?: string;
      color?: string;
      coordinates: LatLng[];
      supersedes?: string;
    },
  ): IncidentSnapshot {
    const record = this.require(id);
    const participant = this.participant(record, participantId);
    if (record.incident.status !== 'active') throw new IncidentError('Incident is not live', 410);
    const kind = input.kind;
    if (!['point', 'area', 'route'].includes(kind)) throw new IncidentError('Invalid marker kind');
    const label = String(input.label ?? '').trim();
    if (!label) throw new IncidentError('Give the marker a label');
    if (!Array.isArray(input.coordinates) || input.coordinates.length === 0 || !input.coordinates.every(validLatLng)) {
      throw new IncidentError('Valid map coordinates are required');
    }
    const previous = input.supersedes ? record.markers.find((m) => m.id === input.supersedes) : undefined;
    if (previous) previous.supersededAt = Date.now();
    const marker: IncidentMarker = {
      id: randomUUID(),
      kind,
      label,
      note: String(input.note ?? '').trim() || undefined,
      color: /^#[0-9a-f]{6}$/i.test(input.color ?? '') ? input.color as string : participant.color,
      coordinates: input.coordinates.map((c) => ({ latitude: rounded(c.latitude), longitude: rounded(c.longitude) })),
      actorId: participant.id,
      createdAt: Date.now(),
    };
    record.markers.push(marker);
    if (previous) {
      this.event(record, participant.id, 'marker.superseded', `${participant.name} replaced “${previous.label}” with “${label}”`, {
        markerId: marker.id,
        supersededId: previous.id,
      });
    } else {
      this.event(record, participant.id, 'marker.created', `${participant.name} marked ${label}`, {
        markerId: marker.id,
        kind,
      });
    }
    this.emit(record, { type: previous ? 'marker.superseded' : 'marker.created', actorId: participant.id });
    return this.snapshot(id);
  }

  addMessage(
    id: string,
    participantId: string,
    input: {
      text: string;
      scope: MessageScope;
      recipients?: string[];
      priority?: 'routine' | 'urgent';
      context?: IncidentMessage['context'];
      attachment?: MessageAttachment;
    },
  ): IncidentSnapshot {
    const record = this.require(id);
    const participant = this.participant(record, participantId);
    if (record.incident.status !== 'active') throw new IncidentError('Incident is not live', 410);
    const text = String(input.text ?? '').trim();
    if (!text) throw new IncidentError('Write a message first');
    if (!['all', 'direct', 'group'].includes(input.scope)) throw new IncidentError('Invalid message scope');
    const attachment = this.messageAttachment(input.attachment);
    const recipients = (input.recipients ?? [])
      .filter((r): r is string => typeof r === 'string' && record.participants.some((p) => p.id === r && p.id !== participantId));
    if (input.scope !== 'all' && recipients.length === 0) throw new IncidentError('Select at least one recipient');
    const message: IncidentMessage = {
      id: randomUUID(),
      at: Date.now(),
      actorId: participant.id,
      text: text.slice(0, 1000),
      scope: input.scope,
      recipients,
      priority: input.priority === 'urgent' ? 'urgent' : 'routine',
      context: input.context,
      ...(attachment ? { attachment } : {}),
      acknowledgedBy: [],
    };
    record.messages.push(message);
    const scopeLabel = input.scope === 'all' ? 'everyone' : `${recipients.length} selected`;
    this.event(record, participant.id, 'message.sent', `${participant.name} → ${scopeLabel}: ${message.text.slice(0, 90)}`, {
      messageId: message.id,
      scope: input.scope,
      recipients,
      priority: message.priority,
    });
    this.emit(record, { type: 'message.sent', actorId: participant.id });
    return this.snapshot(id);
  }

  acknowledgeMessage(id: string, participantId: string, messageId: string): IncidentSnapshot {
    const record = this.require(id);
    const participant = this.participant(record, participantId);
    const message = record.messages.find((m) => m.id === messageId);
    if (!message) throw new IncidentError('Message not found', 404);
    if (!this.bug('ackLost') && !message.acknowledgedBy.includes(participant.id)) {
      message.acknowledgedBy.push(participant.id);
    }
    this.emit(record);
    return this.snapshot(id);
  }

  addRequest(
    id: string,
    participantId: string,
    input: {
      text: string;
      droneId?: string;
      location?: LatLng;
    },
  ): IncidentSnapshot {
    const record = this.require(id);
    const participant = this.participant(record, participantId);
    if (record.incident.status !== 'active') throw new IncidentError('Incident is not live', 410);
    const text = String(input.text ?? '').trim();
    if (!text) throw new IncidentError('Describe what the drone team should do');
    const request: DroneRequest = {
      id: randomUUID(),
      at: Date.now(),
      actorId: participant.id,
      text: text.slice(0, 500),
      droneId: typeof input.droneId === 'string' && input.droneId ? input.droneId : undefined,
      location: validLatLng(input.location)
        ? { latitude: rounded(input.location.latitude), longitude: rounded(input.location.longitude) }
        : undefined,
      status: 'open',
    };
    record.requests.push(request);
    this.event(record, participant.id, 'drone.requested', `${participant.name} asked the drone team: ${request.text.slice(0, 80)}`, {
      requestId: request.id,
      droneId: request.droneId,
      location: request.location,
    });
    this.emit(record);
    return this.snapshot(id);
  }

  updateRequest(
    id: string,
    participantId: string,
    requestId: string,
    status: DroneRequestStatus,
  ): IncidentSnapshot {
    const record = this.require(id);
    const participant = this.participant(record, participantId);
    const request = record.requests.find((r) => r.id === requestId);
    if (!request) throw new IncidentError('Request not found', 404);
    if (!['open', 'acknowledged', 'completed'].includes(status)) throw new IncidentError('Invalid request status');
    request.status = status;
    if (status === 'acknowledged') request.acknowledgedBy = participant.id;
    if (status === 'completed') request.completedAt = Date.now();
    const verb = status === 'acknowledged' ? 'acknowledged' : 'completed';
    this.event(record, participant.id, status === 'acknowledged' ? 'drone.acknowledged' : 'drone.completed', `${participant.name} ${verb} a drone request`, {
      requestId,
    });
    this.emit(record);
    return this.snapshot(id);
  }

  addSimulatedTeam(id: string, participantId: string): IncidentSnapshot {
    const record = this.require(id);
    this.participant(record, participantId);
    if (record.incident.status !== 'active') throw new IncidentError('Incident is not live', 410);
    const team: Array<{ name: string; role: ParticipantRole; offset: [number, number] }> = [
      { name: 'Ana Deshmukh', role: 'commander', offset: [0.0007, -0.0004] },
      { name: 'Ravi Patil', role: 'security', offset: [-0.0011, 0.0006] },
      { name: 'Dr. Meera Iyer', role: 'medical', offset: [0.0012, 0.0009] },
      { name: 'Imran Khan', role: 'utility', offset: [-0.0005, -0.0012] },
    ];
    let added = 0;
    for (const member of team) {
      const exists = record.participants.some((p) => p.name === member.name && p.simulated);
      if (exists) continue;
      const participant: Participant = {
        id: randomUUID(),
        name: member.name,
        role: member.role,
        status: 'connected',
        color: PARTICIPANT_COLORS[record.participants.length % PARTICIPANT_COLORS.length],
        joinedAt: Date.now(),
        lastSeen: Date.now(),
        simulated: true,
        location: {
          latitude: rounded(record.incident.location.latitude + member.offset[0]),
          longitude: rounded(record.incident.location.longitude + member.offset[1]),
          accuracy: 8,
        },
      };
      record.participants.push(participant);
      this.event(record, participant.id, 'participant.joined', `${participant.name} joined as ${participant.role}`, {
        role: participant.role,
        simulated: true,
      });
      added += 1;
    }
    if (added > 0) this.emit(record);
    return this.snapshot(id);
  }

  /** Deterministic motion for simulated responders; keeps a demo incident alive. */
  tick(): void {
    this.simulatedTick += 1;
    const tick = this.simulatedTick;
    for (const record of this.incidents.values()) {
      if (record.incident.status !== 'active') continue;
      let moved = false;
      record.participants.forEach((participant, index) => {
        if (!participant.simulated || participant.status === 'left') return;
        const angle = tick * 0.08 + index * 1.7;
        participant.location = {
          latitude: rounded(record.incident.location.latitude + Math.sin(angle) * (0.0005 + index * 0.00012)),
          longitude: rounded(record.incident.location.longitude + Math.cos(angle) * (0.0005 + index * 0.00012)),
          accuracy: 8,
        };
        this.touch(record, participant);
        moved = true;
      });
      if (moved && tick % 15 === 0) {
        for (const p of record.participants.filter((p) => p.simulated)) {
          this.event(record, p.id, 'participant.moved', `${p.name} is still moving around the site`);
        }
        this.emit(record);
      }
    }
  }

  private findByCode(code: string): IncidentRecord | undefined {
    for (const record of this.incidents.values()) {
      if (record.incident.code === code) return record;
    }
    return undefined;
  }

  private require(id: string): IncidentRecord {
    const record = this.incidents.get(id);
    if (!record) throw new IncidentError('Incident not found', 404);
    return record;
  }

  private participant(record: IncidentRecord, id: string): Participant {
    const participant = record.participants.find((p) => p.id === id);
    if (!participant) throw new IncidentError('Participant not found', 403);
    return participant;
  }

  private messageAttachment(value: MessageAttachment | undefined): MessageAttachment | undefined {
    if (!value) return undefined;
    if (
      typeof value.name !== 'string' ||
      typeof value.type !== 'string' ||
      typeof value.dataUrl !== 'string'
    ) {
      throw new IncidentError('Invalid attachment');
    }
    if (value.dataUrl.length > MAX_ATTACHMENT_DATA_URL_LENGTH) {
      throw new IncidentError('Attachment is too large', 413);
    }
    return { name: value.name, type: value.type, dataUrl: value.dataUrl };
  }

  private touch(record: IncidentRecord, participant: Participant): void {
    if (this.bug('silentParticipant') && participant.id !== record.incident.ownerId) return;
    participant.lastSeen = Date.now();
  }

  private event(
    record: IncidentRecord,
    actorId: string,
    type: IncidentEventType,
    summary: string,
    data?: Record<string, unknown>,
  ): IncidentEvent {
    const actor = record.participants.find((p) => p.id === actorId);
    const attributedTo = this.bug('wrongAttribution') && actorId !== record.incident.ownerId
      ? record.incident.ownerId
      : actorId;
    const event: IncidentEvent = {
      id: randomUUID(),
      seq: ++record.seq,
      type,
      at: Date.now(),
      actorId: attributedTo,
      summary,
      data: { ...(data ?? {}), ...(attributedTo !== actorId ? { actualActorId: actorId, actorName: actor?.name } : {}) },
    };
    record.events.push(event);
    return event;
  }

  private emit(record: IncidentRecord, meta?: UpdateMeta): void {
    if (this.bug('messageDrop') && meta?.type === 'message.sent') return;
    const snapshot = this.snapshot(record.incident.id);
    const room = INCIDENT_ROOM(record.incident.id);
    if (this.bug('markerDelay') && (meta?.type === 'marker.created' || meta?.type === 'marker.superseded')) {
      setTimeout(() => this.deps.onUpdate(room, snapshot, meta), 3000);
      return;
    }
    this.deps.onUpdate(room, snapshot, meta);
  }
}
