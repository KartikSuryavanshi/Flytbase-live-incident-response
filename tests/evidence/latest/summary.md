# Browser evidence summary

- Stack: http://localhost:5174 + http://localhost:4000
- Blind observer: tests/observe.mjs
- Result: PASS
- Coverage: level1=5, level2=6, level3=5, mobile=1, weakNetwork=2, security=2, accessibility=1, performance=1, longRunning=1

| Case | Injection | Primary check | Observed failures | Result |
|---|---|---|---|---|
| baseline | none | all checks | none | expected |
| case-01 | duplicateJoin | participant_roster_integrity | participant_roster_integrity | expected |
| case-02 | markerDelay | marker_socket_fanout | marker_socket_fanout | expected |
| case-03 | messageDrop | message_socket_fanout | chat_delivery_and_history, message_socket_fanout, urgent_acknowledgement_is_recorded, recovery_after_socket_kick | expected |
| case-04 | wrongAttribution | event_attribution | event_attribution | expected |
| case-05 | silentParticipant | presence_heartbeat_updates_last_seen | presence_heartbeat_updates_last_seen, recovery_after_socket_kick | expected |
| case-06 | videoStale | video_feed_matches_selection | video_feed_matches_selection | expected |
| case-07 | freshnessMask | freshness_survives_telemetry_pause | freshness_survives_telemetry_pause, weak_network_fault_degrades_and_recovers | expected |
| case-08 | mapWrongPosition | map_coordinate_integrity | drone_request_workflow, marker_socket_fanout, message_socket_fanout, map_coordinate_integrity | expected |
| case-09 | telemetrySchemaCollapse | telemetry_fields_are_discoverable | chat_delivery_and_history, telemetry_fields_are_discoverable | expected |
| case-10 | historyOutOfOrder | closed_record_is_read_only_and_ordered | freshness_survives_telemetry_pause, urgent_acknowledgement_is_recorded, closed_record_is_read_only_and_ordered | expected |
| case-11 | accessLeak | participant_roster_integrity | participant_roster_integrity | expected |
| case-12 | ackLost | urgent_acknowledgement_is_recorded | urgent_acknowledgement_is_recorded | expected |
| case-13 | mobileLayoutBreak | mobile_layout_has_no_overflow | mobile_layout_has_no_overflow | expected |

Control panel: 13 switches verified
