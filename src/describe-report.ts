import { LIGHT_BELOW_MM_PER_HOUR, type RouteReport, type WetStretch } from "./check-route.ts";
import { nearestPlace } from "./places.ts";

const NOTABLE_CHANCE = 30;
const FAR_AHEAD_MS = 2 * 86_400_000;

export interface Description {
  headline: string;
  summary: string;
  stretches: { title: string; detail: string }[];
  notes: string[];
}

/** Puts a report into words. Both the website and the command line show these. */
export function describeReport(report: RouteReport, timeZone?: string): Description {
  const { departAt, arriveAt, meters, stretches, dryChance, samples } = report;
  const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...options, timeZone });
  const clock = format({ hour: "numeric", minute: "2-digit" });
  const day = format({ weekday: "short", month: "short", day: "numeric" });
  const zone = format({ timeZoneName: "short" })
    .formatToParts(departAt)
    .find((p) => p.type === "timeZoneName")!.value;
  const arrivalDay = day.format(arriveAt) === day.format(departAt) ? "" : `${day.format(arriveAt)} at `;

  const describe = (s: WetStretch) => {
    const place = nearestPlace(s.startLocation);
    const range =
      s.start.getTime() === s.end.getTime()
        ? `at ${clock.format(s.start)}`
        : `from ${clock.format(s.start)} to ${clock.format(s.end)}`;
    const detail = [`Mile ${miles(s.startMeters)} to ${miles(s.endMeters)}`];
    if (s.peakMmPerHour > 0) detail.push(`${strength(s.peakMmPerHour)} at its heaviest`);
    if (s.chance !== null) detail.push(`up to ${s.chance}% chance`);
    return {
      title: `${nameStretch(s)} ${range}${place ? `, starting near ${place}` : ""}`,
      detail: detail.join(" · "),
    };
  };

  const notes: string[] = [];
  if (stretches.some((s) => s.outlook === "possible")) {
    notes.push("“Possible” means the forecasts disagree: the amount or the chance is high, but not both.");
  }
  if (stretches.length > 0 && dryChance !== null && dryChance >= NOTABLE_CHANCE) {
    notes.push(`Elsewhere it looks dry, though the chance reaches ${dryChance}%.`);
  }
  if (departAt.getTime() - Date.now() > FAR_AHEAD_MS) {
    notes.push("This is more than two days ahead, so expect the times to shift. Check again closer to leaving.");
  }

  const doubtful =
    (dryChance !== null && dryChance >= NOTABLE_CHANCE) || samples.some((s) => s.forecast.mmPerHour > 0);
  const chanceText = dryChance === null ? "" : ` The chance of rain or snow stays at or below ${dryChance}%.`;
  return {
    headline: nameHeadline(stretches, doubtful),
    summary: `Leave ${day.format(departAt)} at ${clock.format(departAt)}, arrive ${arrivalDay}${clock.format(arriveAt)} ${zone}. ${miles(meters)} miles.${stretches.length === 0 ? chanceText : ""}`,
    stretches: stretches.map(describe),
    notes,
  };
}

function nameHeadline(stretches: WetStretch[], doubtful: boolean): string {
  const wet = stretches.filter((s) => s.outlook === "wet");
  if (wet.length > 0) return `Expect ${nameKinds(wet)} on this drive`;
  if (stretches.length > 0) {
    const name = namePossible(stretches);
    return `${name[0]!.toUpperCase()}${name.slice(1)} possible on this drive`;
  }
  return doubtful ? "Probably dry the whole way" : "Dry the whole way";
}

function nameStretch(stretch: WetStretch): string {
  const name = stretch.outlook === "possible" ? `${namePossible([stretch])} possible` : nameKinds([stretch]);
  const text = stretch.onAndOff ? `on-and-off ${name}` : name;
  return text[0]!.toUpperCase() + text.slice(1);
}

/** Without an amount, we can't tell which kind it would be. */
function namePossible(stretches: WetStretch[]): string {
  return stretches.every((s) => s.kinds.length > 0) ? nameKinds(stretches) : "rain or snow";
}

function nameKinds(stretches: WetStretch[]): string {
  const kinds = stretches.flatMap((s) => s.kinds);
  return new Intl.ListFormat("en-US").format(
    new Set(kinds.flatMap((kind) => (kind === "mixed" ? ["rain", "snow"] : [kind]))),
  );
}

const miles = (meters: number) => Math.round(meters / 1609.344);

/** Common thresholds for rain, applied to the water content of snow as well. */
function strength(mmPerHour: number): string {
  if (mmPerHour < LIGHT_BELOW_MM_PER_HOUR) return "Light";
  return mmPerHour < 7.6 ? "Moderate" : "Heavy";
}
