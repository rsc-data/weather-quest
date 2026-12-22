import type { RouteReport, WetStretch } from "./check-route.ts";

const miles = (meters: number) => Math.round(meters / 1609.344);
const NOTABLE_CHANCE = 30;

export function formatReport(report: RouteReport, timeZone?: string): string {
  const { departAt, arriveAt, meters, stretches, dryChance } = report;
  const day = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone });
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  const zone = new Intl.DateTimeFormat("en-US", { timeZoneName: "short", timeZone })
    .formatToParts(departAt)
    .find((p) => p.type === "timeZoneName")!.value;

  const describe = (s: WetStretch) => {
    const kind = s.kind[0]!.toUpperCase() + s.kind.slice(1);
    const { lat, lng } = s.startLocation;
    return [
      `${kind} from ${clock.format(s.start)} to ${clock.format(s.end)}, mile ${miles(s.startMeters)} to ${miles(s.endMeters)}`,
      `  ${strength(s.peakMmPerHour)} at its heaviest${s.chance === null ? "" : `, up to ${s.chance}% chance`}`,
      `  Starts here: https://www.google.com/maps?q=${lat.toFixed(4)},${lng.toFixed(4)}`,
    ].join("\n");
  };

  const lines = [
    `Leave ${day.format(departAt)} at ${clock.format(departAt)}, arrive ${clock.format(arriveAt)} (${zone}), ${miles(meters)} miles`,
    "",
    ...(stretches.length > 0 ? stretches.map(describe) : ["No precipitation forecast along your route."]),
  ];
  if (dryChance !== null && dryChance >= NOTABLE_CHANCE) {
    lines.push("", `The ${stretches.length > 0 ? "rest of the " : ""}drive looks dry, but the chance of precipitation reaches ${dryChance}%.`);
  }
  return lines.join("\n");
}

/** Common thresholds for rain, applied to the water content of snow as well. */
function strength(mmPerHour: number): string {
  if (mmPerHour < 2.5) return "Light";
  return mmPerHour < 7.6 ? "Moderate" : "Heavy";
}
