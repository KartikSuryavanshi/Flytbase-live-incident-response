import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { INCIDENT_EVENTS, INCIDENT_ROOM } from '@cockpit/protocol';
import type { Command, CommandAck, IncidentAuth } from '@cockpit/protocol';
import { controlRouter } from './control/router.js';
import { FaultController } from './control/faults.js';
import { SimClient } from './control/sim-client.js';
import { VideoController } from './control/video.js';
import { incidentRouter } from './incident/router.js';
import { IncidentStore } from './incident/store.js';
import { RetainedStore } from './socket/retained.js';
import { attachSocket, type SocketHub } from './socket/server.js';

export interface AppOptions {
  simSharedSecret: string;
  simUrl: string;
  corsOrigin: string[];
  orgId: string;
  videoApiUrl: string;
  videoRtspInternal: string;
  videoWhepPublicUrl: string;
  videoSampleFiles: string[];
}

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(opts: AppOptions) {
  const app = express();
  const httpServer = createServer(app);
  const retained = new RetainedStore();
  const sim = new SimClient(opts.simUrl);
  const startedAt = Date.now();
  let simConnected = false;
  let faults: FaultController | undefined;
  let hub!: SocketHub;

  const incidents = new IncidentStore({
    onUpdate: (room, snapshot, meta) => {
      hub.io.of('/').to(room).emit(INCIDENT_EVENTS.STATE, snapshot, meta);
    },
  });

  hub = attachSocket(httpServer, {
    simSharedSecret: opts.simSharedSecret,
    corsOrigin: opts.corsOrigin,
    retained,
    onCommand: async (cmd: Command): Promise<CommandAck> => {
      try {
        return await sim.command(cmd);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
    onSimStatus: (connected) => {
      simConnected = connected;
    },
    faults: () => faults,
    onIncidentJoin: (socket, auth) => {
      try {
        const record = incidents.authorize(auth);
        const previous = socket.data.incidentAuth as IncidentAuth | undefined;
        if (previous && previous.incidentId !== auth.incidentId) {
          socket.leave(INCIDENT_ROOM(previous.incidentId));
        }
        socket.join(INCIDENT_ROOM(record.incident.id));
        socket.data.incidentAuth = auth;
        incidents.presence(auth, 'connected');
        socket.emit(INCIDENT_EVENTS.STATE, incidents.snapshot(record.incident.id));
        return true;
      } catch {
        return false;
      }
    },
    onIncidentLeave: (socket) => {
      const auth = socket.data.incidentAuth as IncidentAuth | undefined;
      if (!auth) return;
      socket.leave(INCIDENT_ROOM(auth.incidentId));
      socket.data.incidentAuth = undefined;
      try {
        incidents.presence(auth, 'disconnected');
      } catch {}
    },
    onIncidentHeartbeat: (socket) => {
      const auth = socket.data.incidentAuth as IncidentAuth | undefined;
      if (!auth) return;
      try {
        incidents.heartbeat(auth);
      } catch {}
    },
    onIncidentDisconnect: (socket) => {
      const auth = socket.data.incidentAuth as IncidentAuth | undefined;
      if (!auth) return;
      try {
        incidents.presence(auth, 'disconnected');
      } catch {}
    },
  });

  const video = new VideoController({
    apiUrl: opts.videoApiUrl,
    rtspInternal: opts.videoRtspInternal,
    whepPublicUrl: opts.videoWhepPublicUrl,
    sampleFiles: opts.videoSampleFiles,
    orgId: opts.orgId,
    publish: hub.publish,
  });

  faults = new FaultController({
    kickClients: hub.kickClients,
    kickSimulator: hub.kickSimulator,
    video,
    droneIds: async () => (await sim.devices()).filter((d) => d.type === 'drone').map((d) => d.id),
  });

  app.use(cors({ origin: opts.corsOrigin.includes('*') ? '*' : opts.corsOrigin }));
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.method !== 'GET') console.log(`[backend] ${req.method} ${req.path} from ${req.ip} ua=${(req.get('user-agent') ?? '').slice(0, 40)} ref=${req.get('referer') ?? '-'}`);
    next();
  });

  app.get('/api/health', async (_req, res) => {
    res.json({
      status: 'ok',
      simulator: simConnected ? 'connected' : 'disconnected',
      video: (await video.isUp()) ? 'up' : 'down',
      uptime: Math.round((Date.now() - startedAt) / 1000),
    });
  });

  app.get('/api/devices', async (_req, res) => {
    try {
      const devices = await sim.devices();
      res.json({ devices, orgId: opts.orgId });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  });

  app.use('/api/control', controlRouter(sim, video, faults));
  app.use('/api', incidentRouter(incidents));

  const simulationTicker = setInterval(() => incidents.tick(), 2000);
  simulationTicker.unref();

  app.get('/dashboard', (_req, res) => res.sendFile(join(publicDir, 'dashboard.html')));
  app.use('/dashboard', express.static(publicDir));
  app.get('/', (_req, res) => res.redirect('/dashboard'));

  return { app, httpServer, io: hub.io, publish: hub.publish, sim, video, retained, faults, incidents, simulationTicker };
}
