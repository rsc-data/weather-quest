import type {
  Forecast, LatLng, PrecipitationKind, Route, RoutePoint, RouteProvider, Trip, WeatherProvider,
} from "./types.ts";

const SAMPLE_SECONDS = 5 * 60;
/** Below this, forecasts are mostly noise and you'd barely notice it. */
const WET_MM_PER_HOUR = 0.2;
/** Below this chance, a forecast amount isn't worth trusting. */
const UNLIKELY_CHANCE = 20;
export const LIGHT_BELOW_MM_PER_HOUR = 2.5;
/** From this chance on, a dry forecast isn't worth trusting. */
const POSSIBLE_CHANCE = 50;
/** Showers closer together than this are reported as one stretch. */
const MAX_DRY_GAP_MS = 15 * 60_000;

/**
 * How wet it looks at one moment. The amount and the chance come from different
 * weather models and can disagree. "Possible" means only one of them is high.
 */
export type Outlook = "wet" | "possible" | "dry";

export interface Sample extends RoutePoint {
  time: Date;
  forecast: Forecast;
  outlook: Outlook;
}

/** A part of the drive that is, or may be, wet, apart from short dry gaps. */
export interface WetStretch {
  outlook: "wet" | "possible";
  /** Every kind you'd meet, in order. Empty when no amount is forecast. */
  kinds: PrecipitationKind[];
  /** True when there are gaps along the way. */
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
  /** In travel order. */
  stretches: WetStretch[];
  /** Highest chance of precipitation on the parts expected to be dry. */
  dryChance: number | null;
  samples: Sample[];
  route: Route;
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
  const samples = points.map((p, i): Sample => ({ ...p, forecast: forecasts[i]!, outlook: judge(forecasts[i]!) }));
  return {
    departAt,
    arriveAt: samples.at(-1)!.time,
    meters: route.meters,
    stretches: findStretches(samples),
    dryChance: maxChance(samples.filter((s) => s.outlook === "dry")),
    samples,
    route,
  };
}

export function judge({ kind, mmPerHour, chance }: Forecast): Outlook {
  if (kind !== null && mmPerHour >= WET_MM_PER_HOUR) {
    const unlikely = chance !== null && chance < UNLIKELY_CHANCE;
    // Ice is dangerous even when it's light and unlikely.
    if (!unlikely || kind === "freezing rain") return "wet";
    if (mmPerHour >= LIGHT_BELOW_MM_PER_HOUR) return "possible";
  }
  return chance !== null && chance >= POSSIBLE_CHANCE ? "possible" : "dry";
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

function maxChance(samples: Sample[]): number | null {
  const chances = samples.map((s) => s.forecast.chance).filter((c) => c !== null);
  return chances.length > 0 ? Math.max(...chances) : null;
}

export function findStretches(samples: Sample[]): WetStretch[] {
  const groups: { outlook: "wet" | "possible"; first: number; last: number }[] = [];
  samples.forEach(({ outlook, time }, i) => {
    if (outlook === "dry") return;
    const group = groups.at(-1);
    // A gap runs from the sample after the last wet one until this one.
    const continues =
      group?.outlook === outlook && time.getTime() - samples[group.last + 1]!.time.getTime() < MAX_DRY_GAP_MS;
    if (continues) group.last = i;
    else groups.push({ outlook, first: i, last: i });
  });

  return groups.map(({ outlook, first, last }) => {
    const all = samples.slice(first, last + 1);
    const part = all.filter((s) => s.outlook === outlook);
    const start = samples[first]!;
    // It lasts until the next sample that differs, or until you arrive.
    const end = samples[last + 1] ?? samples[last]!;
    return {
      outlook,
      kinds: [...new Set(part.map((s) => s.forecast.kind).filter((kind) => kind !== null))],
      onAndOff: part.length < all.length,
      start: start.time,
      end: end.time,
      startMeters: start.meters,
      endMeters: end.meters,
      startLocation: start.location,
      peakMmPerHour: Math.max(...part.map((s) => s.forecast.mmPerHour)),
      chance: maxChance(part),
    };
  });
}

export interface Segment {
  outlook: Outlook;
  kind: PrecipitationKind | null;
  startSeconds: number;
  endSeconds: number;
  path: LatLng[];
}

/** Cuts the whole route into pieces with one outlook and kind each, for drawing. */
export function toSegments({ samples, route }: RouteReport): Segment[] {
  const segments: Segment[] = [];
  let next = 0;
  samples.slice(0, -1).forEach((sample, i) => {
    const end = samples[i + 1]!;
    const kind = sample.outlook === "wet" ? sample.forecast.kind : null;
    let segment = segments.at(-1);
    if (segment?.outlook !== sample.outlook || segment.kind !== kind) {
      segment = {
        outlook: sample.outlook, kind, startSeconds: sample.seconds, endSeconds: 0, path: [sample.location],
      };
      segments.push(segment);
    }
    while (next < route.points.length && route.points[next]!.seconds < end.seconds) {
      if (route.points[next]!.seconds > sample.seconds) segment.path.push(route.points[next]!.location);
      next++;
    }
    segment.path.push(end.location);
    segment.endSeconds = end.seconds;
  });
  return segments;
}
