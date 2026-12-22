import type {
  Forecast, LatLng, PrecipitationKind, Route, RoutePoint, RouteProvider, Trip, WeatherProvider,
} from "./types.ts";

const SAMPLE_SECONDS = 5 * 60;
/** Below this, forecasts are mostly noise and you'd barely notice it. */
const WET_MM_PER_HOUR = 0.2;

export interface Sample extends RoutePoint {
  time: Date;
  forecast: Forecast;
}

/** A continuous part of the drive with one kind of precipitation. */
export interface WetStretch {
  kind: PrecipitationKind;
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
  const stretches: WetStretch[] = [];
  let i = 0;
  while (i < samples.length) {
    const first = samples[i]!;
    let next = i + 1;
    if (isWet(first)) {
      while (next < samples.length && isWet(samples[next]!) && samples[next]!.forecast.kind === first.forecast.kind) {
        next++;
      }
      const part = samples.slice(i, next);
      // It lasts until the first sample that differs, or until you arrive.
      const end = samples[next] ?? samples.at(-1)!;
      stretches.push({
        kind: first.forecast.kind!,
        start: first.time,
        end: end.time,
        startMeters: first.meters,
        endMeters: end.meters,
        startLocation: first.location,
        peakMmPerHour: Math.max(...part.map((s) => s.forecast.mmPerHour)),
        chance: maxChance(part),
      });
    }
    i = next;
  }
  return stretches;
}
