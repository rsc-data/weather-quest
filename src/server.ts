import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { checkRoute, toSegments } from "./check-route.ts";
import { describeReport } from "./describe-report.ts";
import { readMapsLink } from "./maps-link.ts";
import { UserError, type RouteProvider, type WeatherProvider } from "./types.ts";

const MAX_BODY_BYTES = 10_000;
const FILES: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html" },
  "/app.js": { file: "app.js", type: "text/javascript" },
  "/map.js": { file: "map.js", type: "text/javascript" },
  "/styles.css": { file: "styles.css", type: "text/css" },
};

export interface ServerOptions {
  routes: RouteProvider;
  routeSource: string;
  weather: WeatherProvider;
  /** Sent to the browser, so it must be restricted to this website. */
  mapsBrowserKey?: string;
  fetchFn?: typeof fetch;
}

export function createApp(options: ServerOptions): Server {
  return createServer(async (req, res) => {
    try {
      await handle(req, res, options);
    } catch (error) {
      if (error instanceof UserError) return sendJson(res, 400, { error: error.message });
      console.error(error);
      sendJson(res, 502, { error: "The route or weather service didn't answer. Try again in a minute." });
    }
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, options: ServerOptions) {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  if (pathname === "/api/check") {
    if (req.method !== "POST") return sendJson(res, 405, { error: "Use POST." });
    return sendJson(res, 200, await check(await readJson(req), options));
  }
  if (pathname === "/api/config") {
    return sendJson(res, 200, { mapsBrowserKey: options.mapsBrowserKey ?? null });
  }
  const asset = Object.hasOwn(FILES, pathname) ? FILES[pathname] : undefined;
  if (!asset || req.method !== "GET") return sendJson(res, 404, { error: "Not found." });
  const content = await readFile(new URL(`../public/${asset.file}`, import.meta.url));
  res.writeHead(200, { "Content-Type": `${asset.type}; charset=utf-8`, "Cache-Control": "no-cache" });
  res.end(content);
}

async function check(input: Record<string, unknown>, options: ServerOptions) {
  const { link, departAt: departText, timeZone } = input;
  if (typeof link !== "string" || !link.trim()) throw new UserError("Paste a Google Maps directions link.");
  const now = Date.now();
  const departAt = departText === undefined ? new Date(now) : new Date(String(departText));
  if (Number.isNaN(departAt.getTime())) throw new UserError("Pick a valid departure time.");
  if (departAt.getTime() < now - 60_000) throw new UserError("That departure time has already passed.");
  if (timeZone !== undefined && !isTimeZone(timeZone)) throw new UserError("That time zone isn't valid.");

  const trip = await readMapsLink(link, options.fetchFn);
  const report = await checkRoute(trip, departAt, options.routes, options.weather);
  return {
    ...describeReport(report, timeZone),
    departAt: report.departAt,
    arriveAt: report.arriveAt,
    segments: toSegments(report).map((segment) => ({
      ...segment,
      path: segment.path.map(({ lat, lng }) => ({ lat: round(lat), lng: round(lng) })),
    })),
    routeSource: options.routeSource,
  };
}

const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5;

function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > MAX_BODY_BYTES) throw new UserError("That link is too long.");
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (typeof body !== "object" || body === null) throw new UserError("Send the link and departure time as JSON.");
  return body as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
