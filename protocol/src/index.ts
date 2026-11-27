export const ORG_ID = 'flytbase';

export type FlightStatus = 'standby' | 'taking_off' | 'in_flight' | 'landing';

export type DroneAttribute =
  | 'heartbeat'
  | 'global_position'
  | 'attitude'
  | 'battery'
  | 'flight_status'
  | 'alerts'
  | 'video'
  | 'diagnostic_pulse';

export type DockAttribute = 'heartbeat' | 'dock';

export type TelemetryAttribute = DroneAttribute | DockAttribute;

export const DRONE_ATTRIBUTES: DroneAttribute[] = [
  'heartbeat',
  'global_position',
  'attitude',
  'battery',
  'flight_status',
  'alerts',
  'video',
  'diagnostic_pulse',
];

export const DOCK_ATTRIBUTES: DockAttribute[] = ['heartbeat', 'dock'];

export function topic(orgId: string, deviceId: string, attribute: TelemetryAttribute): string {
  return `${orgId}/${deviceId}/telemetry/${attribute}`;
}

export interface ParsedTopic {
  orgId: string;
  deviceId: string;
  attribute: TelemetryAttribute;
}

export function parseTopic(t: string): ParsedTopic | null {
  const parts = t.split('/');
  if (parts.length !== 4 || parts[2] !== 'telemetry') return null;
  return { orgId: parts[0], deviceId: parts[1], attribute: parts[3] as TelemetryAttribute };
}

export interface HeartbeatPayload {
  connected: boolean;
  system_time: number;
  device_heartbeat_timestamp: number;
}

export interface DiagnosticPulsePayload {
  value: number;
  at: number;
}

export interface GlobalPositionPayload {
  position: {
    latitude: number;
    longitude: number;
    height: number;
    elevation: number;
    gps_satellites: number;
  };
  speed: { horizontal: number; vertical: number };
  home_position: { latitude: number; longitude: number; distance: number };
  timestamp: number;
}

export interface AttitudePayload {
  roll: number;
  pitch: number;
  yaw: number;
}

export interface BatteryPayload {
  percent: number;
  voltage: number;
  temperature: number;
  remaining_flight_time: number;
}

export interface FlightStatusPayload {
  flight_status: FlightStatus;
  mode: 'auto' | 'manual';
  in_air: boolean;
  armed: boolean;
}

export interface AlertPayload {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  timestamp: number;
}

export interface VideoPayload {
  enabled: boolean;
  url: string | null;
}

export type DockStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DockPayload {
  status: DockStatus;
  dock_location: { latitude: number; longitude: number; altitude: number };
  weather: {
    temperature: number;
    humidity: number;
    rainfall: number;
    wind: { speed: number; direction: number };
  };
}

export type CommandType = 'takeoff' | 'land';

export interface Command {
  deviceId: string;
  type: CommandType;
}

export interface CommandAck {
  ok: boolean;
  error?: string;
}

export interface SimControl {
  action: 'start' | 'stop' | 'reset';
  speed?: number;
}

export interface VideoControl {
  action: 'start' | 'stop';
  deviceId?: string;
}

export interface DeviceInfo {
  id: string;
  type: 'drone' | 'dock';
  name: string;
  dockId?: string;
  droneId?: string;
}

export interface DroneSnapshot {
  id: string;
  status: FlightStatus;
  latitude: number;
  longitude: number;
  height: number;
  heading: number;
  battery: number;
}

export interface SimSnapshot {
  running: boolean;
  speed: number;
  tick: number;
  drones: Record<string, DroneSnapshot>;
}

export const DEVICES_TOPIC = 'devices';

export interface AddDroneRequest {
  name?: string;
  latitude?: number;
  longitude?: number;
}

export interface PublishMessage {
  topic: string;
  payload: unknown;
}

export const CLIENT_EVENTS = {
  SUBSCRIBE: 'Subscribe',
  UNSUBSCRIBE: 'Unsubscribe',
  COMMAND: 'command',
} as const;

export const SIM_EVENTS = {
  PUBLISH: 'publish',
} as const;

export type FaultKind =
  | 'socket-kick'
  | 'socket-refuse'
  | 'socket-delay'
  | 'socket-drop'
  | 'sim-offline'
  | 'video-freeze'
  | 'video-stutter'
  | 'video-degrade'
  | 'video-flicker';

export const FAULT_KINDS: FaultKind[] = [
  'socket-kick',
  'socket-refuse',
  'socket-delay',
  'socket-drop',
  'sim-offline',
  'video-freeze',
  'video-stutter',
  'video-degrade',
  'video-flicker',
];

export interface FaultRequest {
  kind: FaultKind;
  /** Video faults only: one drone, or every drone when omitted. */
  deviceId?: string;
  /** How long the fault stays active. Omitted = until cleared (kick is instantaneous). */
  seconds?: number;
  /** socket-delay: milliseconds; socket-drop: percent 0..100; video-flicker: restart period in seconds. */
  value?: number;
}

export interface ActiveFault {
  kind: FaultKind;
  deviceId?: string;
  /** Epoch ms when it clears itself, or null when it stays until cleared. */
  until: number | null;
  value?: number;
}

export type IncidentStatus = 'active' | 'ended';
export type ParticipantRole =
  | 'owner'
  | 'pilot'
  | 'commander'
  | 'field'
  | 'remote'
  | 'security'
  | 'medical'
  | 'utility'
  | 'reviewer';
export type PresenceStatus = 'joined' | 'connected' | 'disconnected' | 'left';
export type FreshnessState = 'live' | 'delayed' | 'stale' | 'disconnected' | 'unavailable';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface ParticipantLocation extends LatLng {
  accuracy?: number;
  heading?: number;
}

export interface Participant {
  id: string;
  name: string;
  role: ParticipantRole;
  status: PresenceStatus;
  color: string;
  joinedAt: number;
  lastSeen: number;
  leftAt?: number;
  location?: ParticipantLocation;
  simulated?: boolean;
}

export interface IncidentLocation extends LatLng {
  label: string;
  radius: number;
  updatedAt: number;
  actorId: string;
}

export type IncidentEventType =
  | 'incident.started'
  | 'participant.joined'
  | 'participant.left'
  | 'presence.connected'
  | 'presence.disconnected'
  | 'participant.moved'
  | 'incident.location'
  | 'marker.created'
  | 'marker.superseded'
  | 'message.sent'
  | 'drone.requested'
  | 'drone.acknowledged'
  | 'drone.completed'
  | 'incident.ended';

export interface IncidentEvent {
  id: string;
  seq: number;
  type: IncidentEventType;
  at: number;
  actorId: string;
  summary: string;
  data?: Record<string, unknown>;
}

export type MarkerKind = 'point' | 'area' | 'route';

export interface IncidentMarker {
  id: string;
  kind: MarkerKind;
  label: string;
  note?: string;
  color: string;
  coordinates: LatLng[];
  actorId: string;
  createdAt: number;
  supersededAt?: number;
}

export type MessageScope = 'all' | 'direct' | 'group';

export interface MessageAttachment {
  name: string;
  type: string;
  dataUrl: string;
}

export interface IncidentMessage {
  id: string;
  at: number;
  actorId: string;
  text: string;
  scope: MessageScope;
  recipients: string[];
  priority: 'routine' | 'urgent';
  context?: { kind: 'drone' | 'participant' | 'marker' | 'location'; id?: string; label: string };
  attachment?: MessageAttachment;
  acknowledgedBy: string[];
}

export type DroneRequestStatus = 'open' | 'acknowledged' | 'completed';

export interface DroneRequest {
  id: string;
  at: number;
  actorId: string;
  text: string;
  droneId?: string;
  location?: LatLng;
  status: DroneRequestStatus;
  acknowledgedBy?: string;
  completedAt?: number;
}

export interface Incident {
  id: string;
  code: string;
  reviewKey: string;
  title: string;
  site: string;
  status: IncidentStatus;
  startedAt: number;
  endedAt?: number;
  ownerId: string;
  location: IncidentLocation;
}

export interface IncidentSnapshot {
  incident: Incident;
  participants: Participant[];
  markers: IncidentMarker[];
  messages: IncidentMessage[];
  requests: DroneRequest[];
  events: IncidentEvent[];
}

export interface CreateIncidentRequest {
  title: string;
  site?: string;
  ownerName: string;
  role?: ParticipantRole;
  latitude?: number;
  longitude?: number;
  radius?: number;
}

export interface JoinIncidentRequest {
  code: string;
  name: string;
  role?: ParticipantRole;
  /** Returning participants keep the same identity across reloads. */
  participantId?: string;
}

export interface JoinIncidentResult {
  incidentId: string;
  participantId: string;
  accessKey: string;
  snapshot: IncidentSnapshot;
}

export interface IncidentAuth {
  incidentId: string;
  participantId: string;
  accessKey: string;
}

export const INCIDENT_EVENTS = {
  JOIN: 'incident:join',
  LEAVE: 'incident:leave',
  STATE: 'incident:state',
  HEARTBEAT: 'incident:heartbeat',
} as const;

export const INCIDENT_ROOM = (incidentId: string) => `incident:${incidentId}`;

export type ProductBug =
  | 'duplicateJoin'
  | 'markerDelay'
  | 'messageDrop'
  | 'wrongAttribution'
  | 'silentParticipant'
  | 'videoStale'
  | 'freshnessMask'
  | 'mapWrongPosition'
  | 'telemetrySchemaCollapse'
  | 'historyOutOfOrder'
  | 'accessLeak'
  | 'ackLost'
  | 'mobileLayoutBreak';

export const PRODUCT_BUGS: ProductBug[] = [
  'duplicateJoin',
  'markerDelay',
  'messageDrop',
  'wrongAttribution',
  'silentParticipant',
  'videoStale',
  'freshnessMask',
  'mapWrongPosition',
  'telemetrySchemaCollapse',
  'historyOutOfOrder',
  'accessLeak',
  'ackLost',
  'mobileLayoutBreak',
];

export interface DebugBugRequest {
  name: ProductBug;
  enabled: boolean;
}
