import { googleRoutes } from "./google-routes.ts";
import { openMeteo } from "./open-meteo.ts";
import { osrmRoutes } from "./osrm-routes.ts";
import { createApp } from "./server.ts";

const port = Number(process.env.PORT ?? 3000);
const key = process.env.GOOGLE_MAPS_API_KEY;
const fetchWithTimeout: typeof fetch = (input, init) =>
  fetch(input, { signal: AbortSignal.timeout(20_000), ...init });

const app = createApp({
  routes: key ? googleRoutes(key, fetchWithTimeout) : osrmRoutes(undefined, fetchWithTimeout),
  routeSource: key ? "Google Maps" : "OSRM and OpenStreetMap, without traffic",
  weather: openMeteo(fetchWithTimeout),
  mapsBrowserKey: process.env.GOOGLE_MAPS_BROWSER_KEY,
  fetchFn: fetchWithTimeout,
});

// Only this computer can reach it. It has no sign-in or usage limits yet.
app.listen(port, "127.0.0.1", () => {
  console.log(`WeatherQuest is running at http://localhost:${port}`);
  if (!key) console.log("No GOOGLE_MAPS_API_KEY set, so times ignore traffic.");
  if (!process.env.GOOGLE_MAPS_BROWSER_KEY) console.log("No GOOGLE_MAPS_BROWSER_KEY set, so there's no map.");
});
