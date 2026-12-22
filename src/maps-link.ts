import { UserError, type LatLng, type Stop, type Trip } from "./types.ts";

const SHORT_LINK_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);
const MAX_REDIRECTS = 5;

/** Turns a Google Maps directions link, short or full, into a trip. */
export async function readMapsLink(link: string, fetchFn: typeof fetch = fetch): Promise<Trip> {
  let url = parseGoogleUrl(link);
  for (let i = 0; SHORT_LINK_HOSTS.has(url.hostname); i++) {
    if (i === MAX_REDIRECTS) throw new UserError("That short link redirects too many times.");
    const response = await fetchFn(url, { redirect: "manual" });
    await response.body?.cancel();
    const next = response.headers.get("location");
    if (!next) throw new UserError("That short link didn't lead anywhere. It may have expired.");
    // Re-check the host each time so a link can't send us to another site.
    url = parseGoogleUrl(new URL(next, url).href);
  }
  return parseDirectionsUrl(url);
}

export function parseDirectionsUrl(url: URL): Trip {
  // Google sometimes puts a cookie notice in front of the real page.
  if (url.hostname.startsWith("consent.")) {
    const target = url.searchParams.get("continue");
    if (target) url = parseGoogleUrl(target);
  }

  const stops = url.pathname.startsWith("/maps/dir")
    ? url.searchParams.has("destination")
      ? stopsFromApiParams(url.searchParams)
      : stopsFromPath(url)
    : url.searchParams.has("daddr")
      ? stopsFromLegacyParams(url.searchParams)
      : null;
  if (!stops) {
    throw new UserError("That isn't a directions link. In Google Maps, open the directions and use Share.");
  }

  const missing = stops.find((stop) => !stop.label && !stop.location);
  if (missing || stops.length < 2) {
    throw new UserError(
      "The link is missing a start or a stop. If it starts from “Your location”, type a starting address in Google Maps and copy the link again.",
    );
  }
  return { stops };
}

function parseGoogleUrl(link: string): URL {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new UserError("That doesn't look like a link.");
  }
  const isGoogle =
    SHORT_LINK_HOSTS.has(url.hostname) || /^((www|maps|consent)\.)?google\.com$/.test(url.hostname);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new UserError("That doesn't look like a link.");
  if (!isGoogle) throw new UserError("That isn't a Google Maps link.");
  return url;
}

/** https://www.google.com/maps/dir/?api=1&origin=A&destination=B&waypoints=C|D */
function stopsFromApiParams(params: URLSearchParams): Stop[] {
  const waypoints = params.get("waypoints")?.split("|").filter(Boolean) ?? [];
  return [params.get("origin") ?? "", ...waypoints, params.get("destination") ?? ""].map(stopFromText);
}

/** https://maps.google.com/maps?saddr=A&daddr=B+to:C */
function stopsFromLegacyParams(params: URLSearchParams): Stop[] {
  return [params.get("saddr") ?? "", ...(params.get("daddr") ?? "").split(/ to:/)].map(stopFromText);
}

/** https://www.google.com/maps/dir/A/B/@lat,lng,zoom/data=... */
function stopsFromPath(url: URL): Stop[] {
  const segments = url.pathname.replace(/^\/maps\/dir\/?/, "").split("/");
  const end = segments.findIndex((s) => s.startsWith("@") || s.startsWith("data=") || s.startsWith("am="));
  const names = end === -1 ? segments : segments.slice(0, end);
  // A trailing slash is not a stop, but an empty name before that is "Your location".
  if (names.at(-1) === "") names.pop();
  const stops = names.map((name) => stopFromText(decode(name)));

  const data = segments.find((s) => s.startsWith("data="));
  if (!data) return stops;
  const details = readDirectionsData(decode(data.slice("data=".length)));
  // The two lists describe the same stops. If they don't line up, trust the names.
  if (details.length !== stops.length) return stops;

  return stops.flatMap((stop, i) => {
    const { location, vias } = details[i]!;
    return [
      { ...stop, location: stop.location ?? location },
      ...vias.map((via): Stop => ({ label: "", location: via, via: true })),
    ];
  });
}

function decode(text: string): string {
  try {
    return decodeURIComponent(text.replaceAll("+", " "));
  } catch {
    return text;
  }
}

function stopFromText(text: string): Stop {
  const label = text.trim();
  const match = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/.exec(label);
  if (!match) return { label };
  return { label, location: { lat: Number(match[1]), lng: Number(match[2]) } };
}

interface Field {
  id: number;
  value: string;
  children: Field[];
}

/**
 * Reads the undocumented `data=` part of a link. It is a flat list of
 * `!<id><type><value>` fields, where type `m` groups the next <value> fields.
 */
function parseFields(data: string): Field[] {
  const tokens = data
    .split("!")
    .map((t) => /^(\d+)([a-z])(.*)$/s.exec(t))
    .filter((m) => m !== null);
  let next = 0;
  const readUntil = (end: number): Field[] => {
    const fields: Field[] = [];
    while (next < Math.min(end, tokens.length)) {
      const [, id, type, value] = tokens[next++]!;
      const children = type === "m" ? readUntil(next + Number(value)) : [];
      fields.push({ id: Number(id), value: value!, children });
    }
    return fields;
  };
  return readUntil(tokens.length);
}

function group(fields: Field[], id: number): Field[] {
  return fields.find((f) => f.id === id)?.children ?? [];
}

function readLatLng(fields: Field[]): LatLng | undefined {
  const lng = fields.find((f) => f.id === 1)?.value;
  const lat = fields.find((f) => f.id === 2)?.value;
  return lat && lng ? { lat: Number(lat), lng: Number(lng) } : undefined;
}

/** One entry per stop: its location, and any points the route was dragged through after it. */
function readDirectionsData(data: string): { location?: LatLng; vias: LatLng[] }[] {
  const directions = group(group(parseFields(data), 4), 4);
  return directions
    .filter((f) => f.id === 1)
    .map(({ children }) => ({
      location: readLatLng(group(children, 2)),
      vias: children
        .filter((f) => f.id === 3)
        .map((f) => readLatLng(group(f.children, 1)))
        .filter((l) => l !== undefined),
    }));
}
