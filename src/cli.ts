import { parseArgs } from "node:util";
import { checkRoute } from "./check-route.ts";
import { describeReport } from "./describe-report.ts";
import { googleRoutes } from "./google-routes.ts";
import { readMapsLink } from "./maps-link.ts";
import { openMeteo } from "./open-meteo.ts";
import { osrmRoutes } from "./osrm-routes.ts";
import { UserError } from "./types.ts";

const USAGE = `Usage: npm run check-route -- "<Google Maps directions link>" [--depart "2026-12-24 08:00"]

  --depart  When you leave, in this computer's time zone. Defaults to now.`;

async function main() {
  const { values, positionals } = parseArgs({
    options: { depart: { type: "string" }, help: { type: "boolean" } },
    allowPositionals: true,
  });
  const link = positionals[0];
  if (values.help || !link) {
    console.log(USAGE);
    process.exitCode = values.help ? 0 : 1;
    return;
  }

  const departAt = values.depart ? parseDeparture(values.depart) : new Date();
  const trip = await readMapsLink(link);
  console.log(`Route: ${trip.stops.filter((s) => !s.via).map((s) => s.label || "Unnamed stop").join(" → ")}`);

  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) console.log("No GOOGLE_MAPS_API_KEY set, so using OSRM. Times ignore traffic.");
  const report = await checkRoute(trip, departAt, key ? googleRoutes(key) : osrmRoutes(), openMeteo());
  const { headline, summary, stretches, notes } = describeReport(report);
  const details = stretches.map(({ title, detail }) => `${title}\n  ${detail}`);
  console.log(["", headline, summary, "", ...details, ...notes].join("\n").trimEnd());
}

function parseDeparture(text: string): Date {
  // Without a time, JavaScript would read the date as midnight UTC.
  const date = /\d:\d\d/.test(text) ? new Date(text) : new Date(NaN);
  if (Number.isNaN(date.getTime())) throw new UserError('Write the departure like "2026-12-24 08:00".');
  if (date.getTime() < Date.now() - 60_000) throw new UserError("That departure time has already passed.");
  return date;
}

try {
  await main();
} catch (error) {
  if (!(error instanceof UserError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
