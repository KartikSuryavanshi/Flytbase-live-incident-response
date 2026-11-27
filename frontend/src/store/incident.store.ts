import { create } from 'zustand';
import type {
  IncidentAuth,
  IncidentSnapshot,
  LatLng,
  ParticipantRole,
  ProductBug,
} from '@cockpit/protocol';
import type { SocketStatus } from '../socket/socket-client';

export interface IncidentIdentity extends IncidentAuth {
  name: string;
  role: ParticipantRole;
}

export type IncidentTab = 'situation' | 'people' | 'history';
export type MapTool = 'none' | 'point' | 'area' | 'route' | 'incident';
export type MapSelection =
  | { kind: 'drone'; id: string }
  | { kind: 'participant'; id: string }
  | { kind: 'marker'; id: string };

const KEY_PREFIX = 'flytbase.incident.';

export function loadIdentity(incidentId: string): IncidentIdentity | null {
  try {
    const raw = localStorage.getItem(`${KEY_PREFIX}${incidentId}`);
    return raw ? (JSON.parse(raw) as IncidentIdentity) : null;
  } catch {
    return null;
  }
}

export function saveIdentity(identity: IncidentIdentity): void {
  try {
    localStorage.setItem(`${KEY_PREFIX}${identity.incidentId}`, JSON.stringify(identity));
  } catch {}
}

export interface IncidentState {
  snapshot: IncidentSnapshot | null;
  identity: IncidentIdentity | null;
  reviewKey: string | null;
  loading: boolean;
  error: string | null;
  socketStatus: SocketStatus;
  tab: IncidentTab;
  selection: MapSelection | null;
  tool: MapTool;
  draftPoints: LatLng[];
  bugs: ProductBug[];
  setSnapshot: (snapshot: IncidentSnapshot) => void;
  setIdentity: (identity: IncidentIdentity | null) => void;
  setReviewKey: (key: string | null) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setSocketStatus: (status: SocketStatus) => void;
  setTab: (tab: IncidentTab) => void;
  select: (selection: MapSelection | null) => void;
  setTool: (tool: MapTool) => void;
  addDraftPoint: (point: LatLng) => void;
  clearDraft: () => void;
  setBugs: (bugs: ProductBug[]) => void;
  reset: () => void;
}

export const useIncidentStore = create<IncidentState>((set) => ({
  snapshot: null,
  identity: null,
  reviewKey: null,
  loading: true,
  error: null,
  socketStatus: 'disconnected',
  tab: 'situation',
  selection: null,
  tool: 'none',
  draftPoints: [],
  bugs: [],

  setSnapshot: (snapshot) => set({ snapshot, error: null, loading: false }),
  setIdentity: (identity) => set({ identity }),
  setReviewKey: (reviewKey) => set({ reviewKey }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error, loading: false }),
  setSocketStatus: (socketStatus) => set({ socketStatus }),
  setTab: (tab) => set({ tab }),
  select: (selection) => set({ selection }),
  setTool: (tool) => set({ tool, draftPoints: [] }),
  addDraftPoint: (point) => set((s) => ({ draftPoints: [...s.draftPoints, point] })),
  clearDraft: () => set({ draftPoints: [], tool: 'none' }),
  setBugs: (bugs) => set({ bugs }),
  reset: () =>
    set({
      snapshot: null,
      identity: null,
      reviewKey: null,
      loading: true,
      error: null,
      tab: 'situation',
      selection: null,
      tool: 'none',
      draftPoints: [],
      bugs: [],
    }),
}));
