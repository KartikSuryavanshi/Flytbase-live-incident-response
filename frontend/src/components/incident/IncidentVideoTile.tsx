import { useEffect, useRef, useState } from 'react';
import type { DeviceInfo, FreshnessState } from '@cockpit/protocol';
import { useTelemetryStore } from '../../store/telemetry.store';
import { TESTIDS } from '../../testids';
import { playWhep, type WhepState } from '../whep';
import { FreshnessChip } from './FreshnessChip';

function droneFromUrl(url: string | null): string | null {
  if (!url) return null;
  const match = url.match(/\/([^/]+)\/whep/);
  return match?.[1] ?? null;
}

export function IncidentVideoTile({
  drone,
  mask,
  videoStaleBug,
  viewerConnected,
  telemetryFreshness,
}: {
  drone?: DeviceInfo;
  mask: boolean;
  videoStaleBug: boolean;
  viewerConnected: boolean;
  telemetryFreshness: FreshnessState;
}) {
  const video = useTelemetryStore((s) => (drone ? s.data[drone.id]?.video : undefined));
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<WhepState>('connecting');
  const [heldUrl, setHeldUrl] = useState<string | null>(null);

  const currentUrl = video?.enabled ? video.url ?? null : null;
  useEffect(() => {
    if (!videoStaleBug) {
      setHeldUrl(null);
      return;
    }
    if (currentUrl && !heldUrl) setHeldUrl(currentUrl);
  }, [currentUrl, heldUrl, videoStaleBug]);

  const activeUrl = videoStaleBug && heldUrl ? heldUrl : currentUrl;
  const enabled = !!activeUrl;

  useEffect(() => {
    const el = videoRef.current;
    if (!enabled || !el || !activeUrl) return;
    return playWhep(activeUrl, el, setState);
  }, [enabled, activeUrl]);

  const sourceId = droneFromUrl(activeUrl);
  const mismatch = !!drone && !!sourceId && sourceId !== drone.id;
  const label = !enabled
    ? 'unavailable'
    : state !== 'playing'
      ? state
      : mismatch
        ? 'wrong feed'
        : telemetryFreshness !== 'live'
          ? telemetryFreshness
          : 'live';

  return (
    <div
      className={`incident-video ${label === 'live' ? '' : 'video-degraded'}`}
      data-testid={TESTIDS.videoPlayer}
      data-state={label}
      data-selected-drone={drone?.id ?? ''}
      data-video-source={sourceId ?? ''}
      data-video-url={activeUrl ?? ''}
    >
      <div className="incident-video-head">
        <div>
          <span className="eyebrow">Live camera</span>
          <strong>{drone?.name ?? 'No drone selected'}</strong>
        </div>
        <div className="video-head-right">
          {viewerConnected ? <FreshnessChip state={telemetryFreshness} label={label} /> : <FreshnessChip state="disconnected" />}
        </div>
      </div>
      {enabled ? (
        <video ref={videoRef} autoPlay muted playsInline className="incident-video-player" />
      ) : (
        <div className="incident-video-placeholder">
          <span className="placeholder-icon">◉</span>
          <span>Stream unavailable</span>
          <small>No camera feed for this aircraft</small>
        </div>
      )}
      <div className="incident-video-foot">
        <span>{sourceId ? `Feed: ${sourceId}` : 'Feed: none'}</span>
        <span>{mask ? 'freshness masking on' : 'freshness checked'}</span>
      </div>
    </div>
  );
}
