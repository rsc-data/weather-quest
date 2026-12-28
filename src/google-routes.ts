import { decodePolyline, metersBetween } from "./polyline.ts";
import { UserError, type Route, type RoutePoint, type RouteProvider, type Stop } from "./types.ts";

const ENDPOINT = "https://routes.googleapis.com/directions/v2:computeRoutes";
const FIELDS = [
  "routes.legs.duration",
  "routes.legs.steps.staticDuration",
  "routes.legs.steps.distanceMeters",
  "routes.legs.steps.polyline.encodedPolyline",
].join(",");

interface GoogleStep {
  staticDuration?: string;
  distanceMeters?: number;
  polyline?: { encodedPolyline?: string };
}

export interface GoogleResponse {
  routes?: { legs?: { duration?: string; steps?: GoogleStep[] }[] }[];
  error?: { message?: string };
}

/** Driving routes with live and predicted traffic, from the Google Routes API. */
export function googleRoutes(apiKey: string, fetchFn: typeof fetch = fetch): RouteProvider {
  return {
    async getRoute({ stops }, departAt) {
      const response = await fetchFn(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": FIELDS,
        },
        body: JSON.stringify({
          origin: toWaypoint(stops[0]!),
          destination: toWaypoint(stops.at(-1)!),
          intermediates: stops.slice(1, -1).map(toWaypoint),
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
          // Google rejects departure times in the past, and defaults to now.
          ...(departAt.getTime() > Date.now() + 60_000 && { departureTime: departAt.toISOString() }),
        }),
      });
      const body = (await response.json()) as GoogleResponse;
      if (!response.ok) {
        const reason = body.error?.message ?? "";
        // Google answers 400 to a wrong key, and 403 to one that isn't allowed to do this.
        if (response.status === 403 || /API key/i.test(reason)) {
          console.error(`Google Routes refused the key (${response.status}): ${reason}`);
          throw new UserError("Google refused the route key. Check that GOOGLE_MAPS_API_KEY is right and allows the Routes API.");
        }
        throw new Error(`Google Routes failed (${response.status}): ${body.error?.message ?? "no details"}`);
      }
      return toRoute(body);
    },
  };
}

function toWaypoint({ label, location, via }: Stop) {
  const place = location
    ? { location: { latLng: { latitude: location.lat, longitude: location.lng } } }
    : { address: label };
  return via ? { ...place, via: true } : place;
}

const parseSeconds = (duration = "0s") => Number.parseFloat(duration);

/**
 * Google gives each leg's time with traffic, but each step's time only without.
 * We spread the leg's traffic time over its steps in proportion.
 */
export function toRoute(body: GoogleResponse): Route {
  const legs = body.routes?.[0]?.legs;
  if (!legs?.length) throw new UserError("Google couldn't find a driving route between those stops.");

  const points: RoutePoint[] = [];
  let seconds = 0;
  let meters = 0;
  for (const leg of legs) {
    const steps = leg.steps ?? [];
    const staticTotal = steps.reduce((sum, step) => sum + parseSeconds(step.staticDuration), 0);
    const traffic = staticTotal > 0 ? parseSeconds(leg.duration) / staticTotal : 1;
    for (const step of steps) {
      const path = decodePolyline(step.polyline?.encodedPolyline ?? "");
      const lengths = path.map((p, i) => (i === 0 ? 0 : metersBetween(path[i - 1]!, p)));
      const pathLength = lengths.reduce((a, b) => a + b, 0);
      const stepSeconds = parseSeconds(step.staticDuration) * traffic;
      const stepMeters = step.distanceMeters ?? 0;
      let covered = 0;
      path.forEach((location, i) => {
        covered += lengths[i]!;
        const share = pathLength > 0 ? covered / pathLength : 0;
        points.push({ location, seconds: seconds + stepSeconds * share, meters: meters + stepMeters * share });
      });
      seconds += stepSeconds;
      meters += stepMeters;
    }
  }
  if (points.length === 0) throw new Error("Google returned a route with no path.");
  return { points, seconds, meters };
}
