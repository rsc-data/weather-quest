import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { Readable } from "node:stream";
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

/** Runs the website on this computer. */
export function createApp(options: ServerOptions): Server {
  return createServer(async (req, res) => {
    const response = await handleRequest(toRequest(req), options);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(await response.text());
  });
}

/** Answers one request. Anyone who can reach this can use it, so check who's asking first. */
export async function handleRequest(req: Request, options: ServerOptions): Promise<Response> {
  try {
    return await handle(req, options);
  } catch (error) {
    if (error instanceof UserError) return sendJson(400, { error: error.message });
    console.error(error);
    const service = error instanceof ServiceError ? error.service : "WeatherQuest";
    return sendJson(502, { error: `${service} had a problem. Try again in a minute.` });
  }
}

async function handle(req: Request, options: ServerOptions): Promise<Response> {
  const { pathname } = new URL(req.url);
  if (pathname === "/api/check") {
    if (req.method !== "POST") return sendJson(405, { error: "Use POST." });
    return sendJson(200, await check(await readJson(req), options));
  }
  if (pathname === "/api/config") {
    return sendJson(200, { mapsBrowserKey: options.mapsBrowserKey ?? null });
  }
  const asset = Object.hasOwn(FILES, pathname) ? FILES[pathname] : undefined;
  if (!asset || req.method !== "GET") return sendJson(404, { error: "Not found." });
  const content = await readFile(new URL(`../public/${asset.file}`, import.meta.url), "utf8");
  return new Response(content, {
    headers: { "Content-Type": `${asset.type}; charset=utf-8`, "Cache-Control": "private, no-cache" },
  });
}

function toRequest(req: IncomingMessage): Request {
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(new URL(req.url ?? "/", "http://localhost"), {
    method: req.method,
    body: hasBody ? Readable.toWeb(req) as ReadableStream<Uint8Array> : undefined,
    duplex: "half",
  } as RequestInit);
}

async function check(input: Record<string, unknown>, options: ServerOptions) {
  const { link, departAt: departText, timeZone } = input;
  if (typeof link !== "string" || !link.trim()) throw new UserError("Paste a Google Maps directions link.");
  const now = Date.now();
  const departAt = departText === undefined ? new Date(now) : new Date(String(departText));
  if (Number.isNaN(departAt.getTime())) throw new UserError("Pick a valid departure time.");
  if (departAt.getTime() < now - 60_000) throw new UserError("That departure time has already passed.");
  if (timeZone !== undefined && !isTimeZone(timeZone)) throw new UserError("That time zone isn't valid.");

  const { routes, weather } = options;
  const trip = await blame("Opening the Google Maps link", readMapsLink(link, options.fetchFn));
  const report = await checkRoute(
    trip,
    departAt,
    { getRoute: (...args) => blame("The route service", routes.getRoute(...args)) },
    { getForecasts: (...args) => blame("The weather service", weather.getForecasts(...args)) },
  );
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

/** Says which service failed, without the details. */
class ServiceError extends Error {
  readonly service: string;
  constructor(service: string, cause: unknown) {
    super(`${service} had a problem.`, { cause });
    this.service = service;
  }
}

async function blame<T>(service: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw error instanceof UserError ? error : new ServiceError(service, error);
  }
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

async function readJson(req: Request): Promise<Record<string, unknown>> {
  let text = "";
  const decoder = new TextDecoder();
  for await (const chunk of req.body ?? []) {
    text += decoder.decode(chunk, { stream: true });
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

function sendJson(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
