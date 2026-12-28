import { googleRoutes } from "./google-routes.ts";
import { openMeteo } from "./open-meteo.ts";
import { osrmRoutes } from "./osrm-routes.ts";
import type { ServerOptions } from "./server.ts";

const fetchWithTimeout: typeof fetch = (input, init) =>
  fetch(input, { signal: AbortSignal.timeout(20_000), ...init });

/** Picks the route and weather services from the environment variables. */
export function optionsFromEnv(env: NodeJS.ProcessEnv = process.env): ServerOptions {
  const key = env.GOOGLE_MAPS_API_KEY;
  return {
    routes: key ? googleRoutes(key, fetchWithTimeout) : osrmRoutes(undefined, fetchWithTimeout),
    routeSource: key ? "Google Maps" : "OSRM and OpenStreetMap, without traffic",
    weather: openMeteo(fetchWithTimeout),
    mapsBrowserKey: env.GOOGLE_MAPS_BROWSER_KEY,
    fetchFn: fetchWithTimeout,
  };
}
