import { readFileSync } from "node:fs";
import { metersBetween } from "./polyline.ts";
import type { LatLng } from "./types.ts";

const MAX_METERS = 60_000;

/** US places with at least 5,000 people, from GeoNames: [name, lat, lng]. */
const places: [string, number, number][] = JSON.parse(
  readFileSync(new URL("../data/us-places.json", import.meta.url), "utf8"),
);

/** The closest US town or city, such as "Hartford, CT", or null when none is close. */
export function nearestPlace(location: LatLng): string | null {
  let name: string | null = null;
  let closest = MAX_METERS;
  for (const [placeName, lat, lng] of places) {
    if (Math.abs(lat - location.lat) > 1) continue;
    const distance = metersBetween(location, { lat, lng });
    if (distance < closest) {
      closest = distance;
      name = placeName;
    }
  }
  return name;
}
