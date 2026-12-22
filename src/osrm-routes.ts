import { UserError, type Route, type RoutePoint, type RouteProvider } from "./types.ts";

export interface OsrmResponse {
  code: string;
  message?: string;
  routes?: {
    geometry: { coordinates: [number, number][] };
    legs: { annotation: { duration: number[]; distance: number[] } }[];
  }[];
}

/**
 * Driving routes from OSRM, which needs no key but ignores traffic and can't
 * look up addresses. The default is OSRM's demo server: for trying things out
 * only, not for a public service.
 */
export function osrmRoutes(
  baseUrl = "https://router.project-osrm.org",
  fetchFn: typeof fetch = fetch,
): RouteProvider {
  return {
    async getRoute({ stops }) {
      const coordinates = stops.map(({ label, location }) => {
        if (!location) {
          throw new UserError(`The link has no coordinates for “${label}”. Finding it by name needs a Google key.`);
        }
        return `${location.lng},${location.lat}`;
      });
      const url = `${baseUrl}/route/v1/driving/${coordinates.join(";")}?overview=full&geometries=geojson&annotations=duration,distance`;
      const body = (await (await fetchFn(url)).json()) as OsrmResponse;
      if (body.code === "NoRoute") throw new UserError("No driving route was found between those stops.");
      if (body.code !== "Ok") throw new Error(`OSRM failed: ${body.code} ${body.message ?? ""}`);
      return toRoute(body);
    },
  };
}

export function toRoute(body: OsrmResponse): Route {
  const { geometry, legs } = body.routes![0]!;
  const durations = legs.flatMap((leg) => leg.annotation.duration);
  const distances = legs.flatMap((leg) => leg.annotation.distance);
  let seconds = 0;
  let meters = 0;
  const points = geometry.coordinates.map(([lng, lat], i): RoutePoint => {
    if (i > 0) {
      seconds += durations[i - 1] ?? 0;
      meters += distances[i - 1] ?? 0;
    }
    return { location: { lat, lng }, seconds, meters };
  });
  return { points, seconds, meters };
}
