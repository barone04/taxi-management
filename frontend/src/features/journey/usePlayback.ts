import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JourneyPoint } from '../../types';

export const PLAYBACK_SPEEDS = [1, 2, 5, 10] as const;

export interface PlaybackFrame {
  t: number;
  index: number;
  lat: number;
  lng: number;
  speedKmh: number;
  heading: number | null;
  /** true when the current time falls inside a signal-loss gap */
  inGap: boolean;
}

function lowerIndex(times: number[], t: number) {
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Route playback driven by the REAL GPS timestamps: a virtual clock advances
 * at `speed` x real time and the vehicle position is interpolated between the
 * two recorded fixes that surround the clock.
 */
export function usePlayback(points: JourneyPoint[], gapSeconds = 60) {
  const times = useMemo(() => points.map((p) => new Date(p.t).getTime()), [points]);
  const start = times[0] ?? 0;
  const end = times[times.length - 1] ?? 0;
  const [t, setT] = useState(start);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(10);
  const raf = useRef<number | null>(null);
  const last = useRef<number | null>(null);

  useEffect(() => {
    setT(start);
    setPlaying(false);
  }, [start, end, points]);

  useEffect(() => {
    if (!playing) return;
    const step = (now: number) => {
      const dt = last.current === null ? 0 : now - last.current;
      last.current = now;
      setT((cur) => {
        const next = cur + dt * speed;
        if (next >= end) {
          setPlaying(false);
          return end;
        }
        return next;
      });
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
      last.current = null;
    };
  }, [playing, speed, end]);

  const frame: PlaybackFrame | null = useMemo(() => {
    if (!points.length) return null;
    const i = lowerIndex(times, t);
    const a = points[i];
    const b = points[Math.min(i + 1, points.length - 1)];
    const ta = times[i];
    const tb = times[Math.min(i + 1, points.length - 1)];
    const inGap = (tb - ta) / 1000 > gapSeconds && t > ta && t < tb;
    // inside a signal gap we do not invent a path: the marker stays at the last real fix
    const f = tb > ta && !inGap ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
    return {
      t,
      index: i,
      lat: a.lat + (b.lat - a.lat) * f,
      lng: a.lng + (b.lng - a.lng) * f,
      speedKmh: inGap ? a.speedKmh : a.speedKmh + (b.speedKmh - a.speedKmh) * f,
      heading: a.heading,
      inGap,
    };
  }, [points, times, t, gapSeconds]);

  const play = useCallback(() => {
    if (t >= end) setT(start);
    setPlaying(true);
  }, [t, end, start]);
  const pause = useCallback(() => setPlaying(false), []);
  const replay = useCallback(() => {
    setT(start);
    setPlaying(true);
  }, [start]);
  const seek = useCallback((v: number) => setT(Math.min(end, Math.max(start, v))), [start, end]);

  return { t, start, end, playing, speed, setSpeed, play, pause, replay, seek, frame };
}
