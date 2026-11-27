import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { CLIENT_EVENTS, INCIDENT_EVENTS, SIM_EVENTS } from '@cockpit/protocol';
import type { Command, CommandAck, IncidentAuth, PublishMessage } from '@cockpit/protocol';
import type { RetainedStore } from './retained.js';
import type { FaultController } from '../control/faults.js';

export interface SocketDeps {
  simSharedSecret: string;
  corsOrigin: string[];
  retained: RetainedStore;
  onCommand: (cmd: Command) => Promise<CommandAck>;
  onSimStatus: (connected: boolean) => void;
  /** Set after construction so the controller can kick sockets through the hub. */
  faults?: () => FaultController | undefined;
  onIncidentJoin?: (socket: Socket, auth: IncidentAuth) => boolean;
  onIncidentLeave?: (socket: Socket) => void;
  onIncidentHeartbeat?: (socket: Socket) => void;
  onIncidentDisconnect?: (socket: Socket) => void;
}

export interface SocketHub {
  io: Server;
  publish: (msg: PublishMessage) => void;
  kickClients: () => void;
  kickSimulator: () => void;
}

export function attachSocket(httpServer: HttpServer, deps: SocketDeps): SocketHub {
  const origin = deps.corsOrigin.includes('*') ? '*' : deps.corsOrigin;
  const io = new Server(httpServer, { cors: { origin } });

  const faults = () => deps.faults?.();

  const publish = (msg: PublishMessage) => {
    const f = faults();
    if (f?.shouldDrop(msg.topic)) return;
    if (!msg.topic.endsWith('/alerts')) deps.retained.set(msg.topic, msg.payload);
    const emit = () => io.of('/').to(msg.topic).emit(msg.topic, msg.payload);
    const delay = f?.delayFor() ?? 0;
    if (delay > 0) setTimeout(emit, delay);
    else emit();
  };

  io.of('/').use((_socket, next) => {
    if (faults()?.socketRefused()) return next(new Error('unavailable'));
    next();
  });

  io.of('/').on('connection', (socket) => {
    socket.on(CLIENT_EVENTS.SUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic !== 'string') return;
      socket.join(topic);
      const last = deps.retained.get(topic);
      if (last !== undefined) socket.emit(topic, last);
    });

    socket.on(CLIENT_EVENTS.UNSUBSCRIBE, ({ topic }: { topic: string }) => {
      if (typeof topic === 'string') socket.leave(topic);
    });

    socket.on(CLIENT_EVENTS.COMMAND, async (cmd: Command, ack?: (a: CommandAck) => void) => {
      const reply = (a: CommandAck) => ack?.(a);
      if (!cmd || typeof cmd.deviceId !== 'string' || typeof cmd.type !== 'string') {
        return reply({ ok: false, error: 'invalid command' });
      }
      reply(await deps.onCommand(cmd));
    });

    socket.on(INCIDENT_EVENTS.JOIN, (auth: IncidentAuth | undefined, ack?: (a: CommandAck) => void) => {
      const valid =
        !!auth &&
        typeof auth.incidentId === 'string' &&
        auth.incidentId.length > 0 &&
        typeof auth.participantId === 'string' &&
        auth.participantId.length > 0 &&
        typeof auth.accessKey === 'string' &&
        auth.accessKey.length > 0;
      const ok = valid && (deps.onIncidentJoin?.(socket, auth as IncidentAuth) ?? false);
      ack?.({ ok, ...(ok ? {} : { error: 'not authorized for this incident' }) });
    });

    socket.on(INCIDENT_EVENTS.LEAVE, () => deps.onIncidentLeave?.(socket));
    socket.on(INCIDENT_EVENTS.HEARTBEAT, () => deps.onIncidentHeartbeat?.(socket));
    socket.on('disconnect', () => deps.onIncidentDisconnect?.(socket));
  });

  const sim = io.of('/sim');
  sim.use((socket, next) => {
    if (socket.handshake.auth?.secret !== deps.simSharedSecret) return next(new Error('unauthorized'));
    if (faults()?.simRefused()) return next(new Error('unavailable'));
    next();
  });
  sim.on('connection', (socket) => {
    deps.onSimStatus(true);
    socket.on(SIM_EVENTS.PUBLISH, (msg: PublishMessage) => {
      if (msg && typeof msg.topic === 'string') publish(msg);
    });
    socket.on('disconnect', () => deps.onSimStatus(sim.sockets.size > 0));
  });

  return {
    io,
    publish,
    kickClients: () => io.of('/').disconnectSockets(true),
    kickSimulator: () => sim.disconnectSockets(true),
  };
}
