import type {
  CreateIncidentRequest,
  IncidentAuth,
  IncidentSnapshot,
  JoinIncidentRequest,
  JoinIncidentResult,
  ProductBug,
} from '@cockpit/protocol';
import { apiFetch } from './client';

export interface ActionBody {
  participantId: string;
  accessKey: string;
  [key: string]: unknown;
}

export function createIncident(req: CreateIncidentRequest): Promise<JoinIncidentResult> {
  return apiFetch<JoinIncidentResult>('/api/incidents', { method: 'POST', body: req });
}

export function joinIncident(req: JoinIncidentRequest): Promise<JoinIncidentResult> {
  return apiFetch<JoinIncidentResult>('/api/incidents/join', { method: 'POST', body: req });
}

export function fetchLiveSnapshot(id: string, auth: IncidentAuth): Promise<IncidentSnapshot> {
  const params = new URLSearchParams({ participantId: auth.participantId, accessKey: auth.accessKey });
  return apiFetch<IncidentSnapshot>(`/api/incidents/${id}?${params}`);
}

export function fetchReviewSnapshot(id: string, key: string): Promise<IncidentSnapshot> {
  return apiFetch<IncidentSnapshot>(`/api/incidents/${id}/review?key=${encodeURIComponent(key)}`);
}

export function incidentAction<T = IncidentSnapshot>(
  id: string,
  path: string,
  body: ActionBody,
  method: 'POST' | 'DELETE' = 'POST',
): Promise<T> {
  return apiFetch<T>(`/api/incidents/${id}/${path}`, { method, body });
}

export function fetchBugs(): Promise<{ bugs: ProductBug[] }> {
  return apiFetch<{ bugs: ProductBug[] }>('/api/incidents/debug/bugs');
}
