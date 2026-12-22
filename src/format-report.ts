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
    const kinds = nameKinds(s);
    const { lat, lng } = s.startLocation;
    return [
      `${kinds} from ${clock.format(s.start)} to ${clock.format(s.end)}, mile ${miles(s.startMeters)} to ${miles(s.endMeters)}`,
      `  ${strength(s.peakMmPerHour)} at its heaviest${describeChance(s.chance)}`,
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

function nameKinds({ kinds, onAndOff }: WetStretch): string {
  const names = [...new Set(kinds.flatMap((kind) => (kind === "mixed" ? ["rain", "snow"] : [kind])))];
  const text = (onAndOff ? "on-and-off " : "") + new Intl.ListFormat("en-US").format(names);
  return text[0]!.toUpperCase() + text.slice(1);
}

/** The amount and the chance come from different models, so they can disagree. */
function describeChance(chance: number | null): string {
  if (chance === null) return "";
  return chance < NOTABLE_CHANCE ? `, but uncertain (at most ${chance}% chance)` : `, up to ${chance}% chance`;
}

/** Common thresholds for rain, applied to the water content of snow as well. */
function strength(mmPerHour: number): string {
  if (mmPerHour < 2.5) return "Light";
  return mmPerHour < 7.6 ? "Moderate" : "Heavy";
}
