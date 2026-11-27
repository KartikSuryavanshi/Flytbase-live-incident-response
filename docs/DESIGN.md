# Live Incident Response — Design and QA Note

## 1. Summary

The product turns the FlytBase starter cockpit into a temporary, incident-scoped response workspace. An owner starts an incident from `/`, shares a link/code, and responders join without accounts. Everyone sees one shared map with drones, responders, places, incident area, live camera, telemetry, messages, drone requests, and an ordered event record. Ending an incident converts the same UI into a read-only review record. The original cockpit remains available at `/cockpit`.

## 2. Requirements and design decisions

Functional requirements: create/join/end incident; share access; late-join catch-up; shared map marks with superseding; field observations with image attachments; all/direct/group and urgent messaging with acknowledgement; drone request workflow; presence and location sharing; telemetry/video with explicit freshness; immutable ordered history; read-only review.

Non-functional requirements: no accounts, no database, no new service, no real drone control, deterministic simulation, local-first operation, and visible stale/disconnected states.

Key decisions: the backend `IncidentStore` is authoritative and in-memory; the browser stores an opaque incident identity in localStorage; HTTP provides full snapshots and socket.io provides incident-room updates; ending an incident issues a separate review key; all shared types live in `protocol/src/index.ts`; the existing telemetry/simulator data plane is reused rather than replaced. Access codes are an incident capability, not authentication.

## 3. Architecture and entity model

`/api/incidents` owns create, join, snapshot, review, end, leave, presence, heartbeat, location, incident area, markers, messages, acknowledgement, requests, request updates, debug bugs, and simulated team. Socket events are `incident:join`, `incident:leave`, `incident:state`, and `incident:heartbeat`; room name is `incident:<id>`. The frontend only renders and calls the API.

Core entities: `Incident(id, code, reviewKey, status, ownerId, location)`, `Participant(id, name, role, status, lastSeen, location)`, `IncidentMarker(id, kind, coordinates, actorId, supersededAt)`, `IncidentMessage(id, actorId, scope, recipients, priority, attachment, acknowledgedBy)`, `DroneRequest(id, actorId, droneId, status)`, and `IncidentEvent(id, seq, at, actorId, type, summary, data)`. State machines: incident `active → ended`; request `open → acknowledged → completed`; presence `joined ⇄ connected ⇄ disconnected → left`; freshness `live (<3s) → delayed (<8s) → stale (≥8s)` with `disconnected`/`unavailable` overrides.

## 4. Agentic development workflow

A main agent audited the PRD, split work by file ownership, and used directed subagents for two implementation slices: backend/protocol/simulator/control-panel changes, then frontend UI changes. Each slice had an explicit write scope and verification gate (`npm run typecheck`, `npm test`). The main agent integrated the slices, added the QA harness, ran browser evidence, and wrote documentation. Subagents were directed implementation helpers, not evaluators; they did not decide correctness.

## 5. Testing system and correctness oracle

`tests/run-suite.mjs` is the orchestrator. It clears bugs/faults, resets and starts the simulator, creates a fresh incident per case, injects exactly one product bug for an injected case, and launches the observer. `tests/observe.mjs` is blind: it receives only incident credentials and a neutral phase label, never reads the debug bug endpoint, and never receives the active bug name. It probes requirement statements through the real HTTP API and two browser sessions, then writes `report.json`, screenshots, and pass/fail detail.

The oracle is requirement-based: the healthy baseline must pass all 22 checks; each injected case must fail its orchestrator-defined primary check. The observer itself never maps bug names to expected symptoms, so detection comes from observable contract violations rather than source inspection. Evidence is written to `tests/evidence/latest/summary.json`, `summary.md`, and per-case folders.

## 6. Coverage by level and category

Level 1 (visual/functional/E2E): shell, start/join/share, chat, drone request, socket status, urgent banner, read-only banner, mobile overflow. Level 2 (API/data/map/video/telemetry): snapshot integrity, map coordinates, marker fan-out, message fan-out, event attribution, diagnostic telemetry field, video source versus selection. Level 3 (real-time/state/network): presence heartbeat, freshness under a telemetry pause, socket-kick recovery, weak-network delay/degrade/recovery, and closed-record ordering. Additional evidence checks cover accessibility control names, selection performance budget, access boundaries, and short long-running snapshot consistency. Categories covered: functional, data integrity, map, media, real-time, state, network recovery, mobile/responsive layout, weak network, security/access, accessibility, performance, long-running, audit/history, and source-independent bug detection.

Thirteen switchable bugs are available: `duplicateJoin`, `markerDelay`, `messageDrop`, `wrongAttribution`, `silentParticipant`, `videoStale`, `freshnessMask`, `mapWrongPosition`, `telemetrySchemaCollapse`, `historyOutOfOrder`, `accessLeak`, `ackLost`, `mobileLayoutBreak`.

## 7. Cost and flakiness controls

Each case uses a new incident, a clean fault list, a simulator reset/start, and fresh browser contexts to avoid cross-run state. The simulation is seeded; the observer uses bounded DOM-level assertions, real clicks only where required, viewport-only screenshots, background-throttling flags, and a neutral phase label. The orchestrator owns the bug-to-primary-check map so the blind observer never learns which symptom to expect. `ONLY=<case>` supports rapid debugging. A clean full run passed baseline plus all 13 injections on 27 November 2026.

## 8. Tools and models

Implementation and QA used opencode (`opencode/big-pickle`), Node 20 workspaces, TypeScript, Express, socket.io, React/Vite, Zustand, Cesium, Vitest, Playwright-core with system Chrome, MediaMTX, ffmpeg, and Docker Compose. Design PDF generation uses ReportLab. Documentation artifacts are `docs/DESIGN.md`, `docs/DESIGN.pdf`, `docs/reference.md`, and a user-narrated `docs/demo.mp4`.

## 9. Trade-offs and next two weeks

The product favours a complete local demo over persistence and real security. Basic mobile, weak-network, security, accessibility, performance and long-running evidence now exists, but it is not production-grade. Next two weeks: add a real-device mobile matrix, deeper throttled/offline network profiles, screen-reader testing, longer soak runs, incident ACLs, exportable reports, and re-record the demo with the final build.
