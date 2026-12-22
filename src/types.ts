export interface LatLng {
  lat: number;
  lng: number;
}

/** A place on the trip: known by coordinates, by text, or both. */
export interface Stop {
  label: string;
  location?: LatLng;
  /** True when the route only passes through here, e.g. a dragged route line. */
  via?: boolean;
}

export interface Trip {
  /** Origin first, destination last, in travel order. */
  stops: Stop[];
}

/** A point on the route and how far into the trip you reach it. */
export interface RoutePoint {
  location: LatLng;
  seconds: number;
  meters: number;
}

export interface Route {
  /** In travel order, starting at 0 seconds and 0 meters. */
  points: RoutePoint[];
  seconds: number;
  meters: number;
}

export interface RouteProvider {
  getRoute(trip: Trip, departAt: Date): Promise<Route>;
}

export type PrecipitationKind = "rain" | "snow" | "mixed" | "freezing rain";

export interface Forecast {
  /** Expected precipitation rate, in mm of water per hour. */
  mmPerHour: number;
  /** Null when it is dry. */
  kind: PrecipitationKind | null;
  /** Chance of precipitation from 0 to 100, or null when unknown. */
  chance: number | null;
}

export interface WeatherProvider {
  /** Returns one forecast per request, in the same order. */
  getForecasts(requests: { location: LatLng; time: Date }[]): Promise<Forecast[]>;
}

/** A problem worth showing to the person as is. */
export class UserError extends Error {}
