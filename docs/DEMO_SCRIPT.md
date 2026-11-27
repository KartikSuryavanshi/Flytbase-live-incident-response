# Demo recording plan

Use screen sharing with your own voice. Do not use generated voice-over. Keep the recording under 10 minutes and export it as `docs/demo.mp4`.

## Before recording

1. Start the app and confirm `curl localhost:4000/api/health` shows `simulator: connected` and `video: up`.
2. Open the app at `http://localhost:4010` (or the active dev port, for example `5174`).
3. Open the control panel at `http://localhost:4000/dashboard` in a second tab.
4. Clear leftover state:
   ```bash
   curl -X DELETE localhost:4000/api/incidents/debug/bug
   curl -X DELETE localhost:4000/api/control/fault
   curl -X POST localhost:4000/api/control/sim -H 'content-type: application/json' -d '{"action":"reset"}'
   curl -X POST localhost:4000/api/control/sim -H 'content-type: application/json' -d '{"action":"start"}'
   ```
5. Use a clean browser profile or separate browser windows so the owner and responder can join as different people.

## Script (target 8–9 minutes)

| Time | Show | Say |
|---|---|---|
| 0:00–0:30 | Landing page and title | "This is a live incident response workspace built on the FlytBase cockpit." |
| 0:30–1:15 | Start incident, copy/share code | "The owner starts an incident and shares a code. No account or database is needed." |
| 1:15–2:15 | Join in second window, presence, location, mock team | "A responder joins by name, appears in the roster, and shares location. Presence and freshness are visible." |
| 2:15–3:30 | Map, incident area, point/area mark, Replace a mark | "Everyone shares one map. Marks are attributed, history is preserved, and a replacement supersedes the old mark." |
| 3:30–4:45 | Chat observation with image attachment, direct/group message, urgent ack | "Field observations support images, scoped messaging, urgent broadcast and acknowledgement." |
| 4:45–5:45 | Drone request, accept/complete, select drone, video and telemetry | "Responders ask for drone views. The pilot workflow updates state, and the video and telemetry follow the selection." |
| 5:45–6:45 | Control panel: socket kick or video fault, then recovery | "Environment faults test degraded network and media states; the UI shows the failure and recovers." |
| 6:45–7:45 | End incident, open review link, read-only ordered history | "Ending the incident produces a read-only review record with an ordered event history." |
| 7:45–8:30 | Dashboard bug switches and `tests/evidence/latest/summary.json` | "Thirteen injected product bugs are detected by a blind, requirement-driven browser harness." |
| 8:30–9:00 | Design PDF and final summary | "The design note, reference and walkthrough are included in the submission." |

## Recording notes

- Record at 720p or 1080p, full screen or a maximized browser window.
- Hide notifications and close unrelated tabs before starting.
- Do not show credentials, tokens, private files, or terminal secrets.
- Speak slowly; the video must be under 10 minutes.
- Upload the exported MP4 and paste the shareable link into the submission.
