import { UserError, type Forecast, type PrecipitationKind, type WeatherProvider } from "./types.ts";

const ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const LOCATIONS_PER_CALL = 50;
const FORECAST_DAYS = 16;
const DAY_MS = 86_400_000;
const FREEZING_CODES = new Set([56, 57, 66, 67]);

export interface OpenMeteoLocation {
  minutely_15: { time: number[]; precipitation: (number | null)[]; snowfall: (number | null)[] };
  hourly: { time: number[]; precipitation_probability: (number | null)[]; weather_code: (number | null)[] };
}

/** Forecasts from Open-Meteo. The free service is for non-commercial use only. */
export function openMeteo(fetchFn: typeof fetch = fetch): WeatherProvider {
  return {
    async getForecasts(requests) {
      if (requests.length === 0) return [];
      const times = requests.map((r) => r.time.getTime());
      const last = Math.max(...times);
      if (last > Date.now() + (FORECAST_DAYS - 1) * DAY_MS) {
        throw new UserError(`Forecasts only reach about ${FORECAST_DAYS - 1} days ahead. Pick an earlier departure.`);
      }
      const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

      const forecasts: Forecast[] = [];
      for (let i = 0; i < requests.length; i += LOCATIONS_PER_CALL) {
        const batch = requests.slice(i, i + LOCATIONS_PER_CALL);
        const params = new URLSearchParams({
          latitude: batch.map((r) => r.location.lat.toFixed(4)).join(","),
          longitude: batch.map((r) => r.location.lng.toFixed(4)).join(","),
          minutely_15: "precipitation,snowfall",
          hourly: "precipitation_probability,weather_code",
          timeformat: "unixtime",
          timezone: "GMT",
          start_date: day(Math.min(...times)),
          // Each value covers the time before it, so the last one may fall on the next day.
          end_date: day(last + 3_600_000),
        });
        const response = await fetchFn(`${ENDPOINT}?${params}`);
        const body = (await response.json()) as OpenMeteoLocation | OpenMeteoLocation[] | { reason?: string };
        if (response.status === 429) {
          // The limit is per internet address, which a web host shares between its customers.
          console.error(`Open-Meteo refused (429): ${(body as { reason?: string }).reason ?? "no details"}`);
          throw new UserError("The free weather service has reached its limit for now. Try again later.");
        }
        if (!response.ok) {
          throw new Error(`Open-Meteo failed (${response.status}): ${(body as { reason?: string }).reason ?? "no details"}`);
        }
        // One location comes back as an object, several as a list.
        const locations = [body].flat() as OpenMeteoLocation[];
        batch.forEach((r, j) => forecasts.push(readForecast(locations[j]!, r.time)));
      }
      return forecasts;
    },
  };
}

export function readForecast({ minutely_15, hourly }: OpenMeteoLocation, time: Date): Forecast {
  const at = time.getTime() / 1000;
  // Amounts are totals for the period that ends at each timestamp.
  const quarter = minutely_15.time.findIndex((end) => end >= at);
  const hour = hourly.time.findIndex((end) => end >= at);
  const mm = minutely_15.precipitation[quarter];
  if (mm === null || mm === undefined) {
    throw new Error(`Open-Meteo has no precipitation forecast for ${time.toISOString()}.`);
  }
  return {
    mmPerHour: mm * 4,
    kind: mm > 0 ? kindOf(mm, minutely_15.snowfall[quarter] ?? 0, hourly.weather_code[hour] ?? null) : null,
    chance: hourly.precipitation_probability[hour] ?? null,
  };
}

function kindOf(mm: number, snowCm: number, weatherCode: number | null): PrecipitationKind {
  if (weatherCode !== null && FREEZING_CODES.has(weatherCode)) return "freezing rain";
  // Open-Meteo counts 7 cm of snow as 10 mm of water.
  const snowShare = (snowCm * 10) / 7 / mm;
  if (snowShare > 0.8) return "snow";
  return snowShare > 0.2 ? "mixed" : "rain";
}
