import type {
  Forecast, LatLng, PrecipitationKind, Route, RoutePoint, RouteProvider, Trip, WeatherProvider,
} from "./types.ts";

const SAMPLE_SECONDS = 5 * 60;
/** Below this, forecasts are mostly noise and you'd barely notice it. */
const WET_MM_PER_HOUR = 0.2;
/** Showers closer together than this are reported as one stretch. */
const MAX_DRY_GAP_MS = 15 * 60_000;

export interface Sample extends RoutePoint {
  time: Date;
  forecast: Forecast;
}

/** A part of the drive that is wet, apart from short dry gaps. */
export interface WetStretch {
  /** Every kind you'd meet, in order. */
  kinds: PrecipitationKind[];
  /** True when there are dry gaps along the way. */
  onAndOff: boolean;
  start: Date;
  end: Date;
  startMeters: number;
  endMeters: number;
  startLocation: LatLng;
  peakMmPerHour: number;
  chance: number | null;
}

export interface RouteReport {
  departAt: Date;
  arriveAt: Date;
  meters: number;
  stretches: WetStretch[];
  /** Highest chance of precipitation on the parts forecast to be dry. */
  dryChance: number | null;
  samples: Sample[];
}

export async function checkRoute(
  trip: Trip,
  departAt: Date,
  routes: RouteProvider,
  weather: WeatherProvider,
): Promise<RouteReport> {
  const route = await routes.getRoute(trip, departAt);
  const points = samplePoints(route).map((p) => ({ ...p, time: new Date(departAt.getTime() + p.seconds * 1000) }));
  const forecasts = await weather.getForecasts(points);
  const samples = points.map((p, i): Sample => ({ ...p, forecast: forecasts[i]! }));
  return {
    departAt,
    arriveAt: samples.at(-1)!.time,
    meters: route.meters,
    stretches: findStretches(samples),
    dryChance: maxChance(samples.filter((s) => !isWet(s))),
    samples,
  };
}

/** Points every few minutes of driving, always including the start and the end. */
export function samplePoints({ points, seconds, meters }: Route): RoutePoint[] {
  const count = Math.max(1, Math.ceil(seconds / SAMPLE_SECONDS));
  const samples: RoutePoint[] = [];
  let i = 0;
  for (let n = 0; n < count; n++) {
    const target = (seconds * n) / count;
    while (i < points.length - 2 && points[i + 1]!.seconds <= target) i++;
    const a = points[i]!;
    const b = points[i + 1] ?? a;
    const share = b.seconds > a.seconds ? (target - a.seconds) / (b.seconds - a.seconds) : 0;
    const between = (from: number, to: number) => from + (to - from) * share;
    samples.push({
      location: { lat: between(a.location.lat, b.location.lat), lng: between(a.location.lng, b.location.lng) },
      seconds: target,
      meters: between(a.meters, b.meters),
    });
  }
  samples.push({ location: points.at(-1)!.location, seconds, meters });
  return samples;
}

const isWet = ({ forecast }: Sample) => forecast.kind !== null && forecast.mmPerHour >= WET_MM_PER_HOUR;

function maxChance(samples: Sample[]): number | null {
  const chances = samples.map((s) => s.forecast.chance).filter((c) => c !== null);
  return chances.length > 0 ? Math.max(...chances) : null;
}

export function findStretches(samples: Sample[]): WetStretch[] {
  const groups: { first: number; last: number }[] = [];
  samples.forEach((sample, i) => {
    if (!isWet(sample)) return;
    const group = groups.at(-1);
    // A dry gap runs from the sample after the last wet one until this one.
    if (group && sample.time.getTime() - samples[group.last + 1]!.time.getTime() < MAX_DRY_GAP_MS) group.last = i;
    else groups.push({ first: i, last: i });
  });

  return groups.map(({ first, last }) => {
    const part = samples.slice(first, last + 1);
    const wet = part.filter(isWet);
    const start = samples[first]!;
    // It lasts until the next dry sample, or until you arrive.
    const end = samples[last + 1] ?? samples[last]!;
    return {
      kinds: [...new Set(wet.map((s) => s.forecast.kind!))],
      onAndOff: wet.length < part.length,
      start: start.time,
      end: end.time,
      startMeters: start.meters,
      endMeters: end.meters,
      startLocation: start.location,
      peakMmPerHour: Math.max(...wet.map((s) => s.forecast.mmPerHour)),
      chance: maxChance(wet),
    };
  });
}
