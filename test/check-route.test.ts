import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRoute, judge, samplePoints, toSegments } from "../src/check-route.ts";
import { describeReport } from "../src/describe-report.ts";
import { toRoute as fromGoogle } from "../src/google-routes.ts";
import { openMeteo, readForecast, type OpenMeteoLocation } from "../src/open-meteo.ts";
import { toRoute as fromOsrm } from "../src/osrm-routes.ts";
import { decodePolyline } from "../src/polyline.ts";
import type { Forecast, Route } from "../src/types.ts";

const DEPART = new Date("2026-12-24T13:00:00Z");
/** One hour due north at a steady speed. */
const ROUTE: Route = {
  points: [
    { location: { lat: 41, lng: -72 }, seconds: 0, meters: 0 },
    { location: { lat: 42, lng: -72 }, seconds: 3600, meters: 96_561 },
  ],
  seconds: 3600,
  meters: 96_561,
};
const DRY: Forecast = { mmPerHour: 0, kind: null, chance: 10 };

const check = (forecastAt: (minute: number) => Forecast) =>
  checkRoute({ stops: [] }, DEPART, { getRoute: async () => ROUTE }, {
    getForecasts: async (requests) =>
      requests.map((r) => forecastAt((r.time.getTime() - DEPART.getTime()) / 60_000)),
  });

test("decodes Google's documented polyline example", () => {
  assert.deepEqual(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@"), [
    { lat: 38.5, lng: -120.2 },
    { lat: 40.7, lng: -120.95 },
    { lat: 43.252, lng: -126.453 },
  ]);
});

test("spreads Google's traffic time over the steps", () => {
  const step = (seconds: string) => ({
    staticDuration: seconds, distanceMeters: 1000, polyline: { encodedPolyline: "_p~iF~ps|U_ulLnnqC" },
  });
  const route = fromGoogle({ routes: [{ legs: [{ duration: "600s", steps: [step("100s"), step("200s")] }] }] });
  assert.deepEqual(route.points.map((p) => p.seconds), [0, 200, 200, 600]);
  assert.equal(route.meters, 2000);
});

test("adds up OSRM times across legs", () => {
  const leg = { annotation: { duration: [60], distance: [900] } };
  const route = fromOsrm({ code: "Ok", routes: [{ geometry: { coordinates: [[-72, 41], [-72, 42], [-72, 43]] }, legs: [leg, leg] }] });
  assert.deepEqual(route.points.map((p) => p.seconds), [0, 60, 120]);
  assert.equal(route.meters, 1800);
});

test("samples every five minutes, including both ends", () => {
  const samples = samplePoints(ROUTE);
  assert.equal(samples.length, 13);
  assert.equal(samples[6]!.location.lat, 41.5);
  assert.deepEqual(samples.at(-1)!.location, { lat: 42, lng: -72 });
});

const describe = (report: Awaited<ReturnType<typeof check>>) => describeReport(report, "America/New_York");

test("weighs the amount against the chance", () => {
  const rain = (mmPerHour: number, chance: number | null) => judge({ mmPerHour, kind: "rain", chance });
  assert.equal(rain(1, 60), "wet");
  assert.equal(rain(1, null), "wet");
  assert.equal(rain(1, 7), "dry");
  assert.equal(rain(3, 7), "possible");
  assert.equal(judge({ mmPerHour: 0.5, kind: "freezing rain", chance: 7 }), "wet");
  assert.equal(judge({ mmPerHour: 0, kind: null, chance: 70 }), "possible");
  assert.equal(judge({ mmPerHour: 0, kind: null, chance: 49 }), "dry");
});

test("reports when and where it turns wet", async () => {
  const report = await check((m) => (m >= 20 && m < 40 ? { mmPerHour: 3, kind: "rain", chance: 80 } : DRY));
  const { headline, summary, stretches } = describe(report);
  assert.equal(headline, "Expect rain on this drive");
  assert.match(summary, /^Leave Thu, Dec 24 at 8:00\sAM, arrive 9:00\sAM EST\. 60 miles\.$/);
  assert.equal(stretches.length, 1);
  assert.match(stretches[0]!.title, /^Rain from 8:20\sAM to 8:40\sAM, starting near .+, CT$/);
  assert.equal(stretches[0]!.detail, "Mile 20 to 40 · Moderate at its heaviest · up to 80% chance");
});

test("joins rain that turns to snow, through to arrival", async () => {
  const report = await check((m) =>
    m < 30 ? DRY : { mmPerHour: 1, kind: m < 45 ? "rain" : "snow", chance: 60 });
  assert.equal(report.stretches.length, 1);
  assert.deepEqual(report.stretches[0]!.end, report.arriveAt);
  assert.match(describe(report).stretches[0]!.title, /^Rain and snow from/);
});

test("joins showers across short dry gaps only", async () => {
  const rain: Forecast = { mmPerHour: 1, kind: "rain", chance: 60 };
  const short = await check((m) => (m === 10 || m === 25 ? rain : DRY));
  assert.equal(short.stretches.length, 1);
  assert.match(describe(short).stretches[0]!.title, /^On-and-off rain/);
  assert.equal((await check((m) => (m === 10 || m === 30 ? rain : DRY))).stretches.length, 2);
});

test("says how sure it is when the drive looks dry", async () => {
  const headline = async (forecast: Forecast) => describe(await check(() => forecast)).headline;
  assert.equal(await headline(DRY), "Dry the whole way");
  assert.equal(await headline({ ...DRY, chance: 45 }), "Probably dry the whole way");
  assert.equal(await headline({ mmPerHour: 0.2, kind: "rain", chance: 7 }), "Probably dry the whole way");
  assert.equal(await headline({ ...DRY, chance: 70 }), "Rain or snow possible on this drive");
  assert.equal(await headline({ mmPerHour: 3, kind: "rain", chance: 17 }), "Rain possible on this drive");
});

test("cuts the route into pieces that cover all of it", async () => {
  const report = await check((m) => (m >= 20 && m < 40 ? { mmPerHour: 3, kind: "rain", chance: 80 } : DRY));
  const segments = toSegments(report);
  assert.deepEqual(segments.map((s) => [s.outlook, s.startSeconds, s.endSeconds]), [
    ["dry", 0, 1200], ["wet", 1200, 2400], ["dry", 2400, 3600],
  ]);
  assert.deepEqual(segments[0]!.path.at(-1), segments[1]!.path[0]);
});

const at = (iso: string) => Date.parse(iso) / 1000;
const LOCATION: OpenMeteoLocation = {
  minutely_15: {
    time: [at("2026-12-24T13:00Z"), at("2026-12-24T13:15Z"), at("2026-12-24T13:30Z")],
    precipitation: [0, 0.5, 1],
    snowfall: [0, 0, 0.7],
  },
  hourly: {
    time: [at("2026-12-24T13:00Z"), at("2026-12-24T14:00Z")],
    precipitation_probability: [5, 70],
    weather_code: [3, 61],
  },
};

test("uses the period that covers the moment you pass", () => {
  const read = (time: string) => readForecast(LOCATION, new Date(time));
  assert.deepEqual(read("2026-12-24T13:00:00Z"), { mmPerHour: 0, kind: null, chance: 5 });
  assert.deepEqual(read("2026-12-24T13:01:00Z"), { mmPerHour: 2, kind: "rain", chance: 70 });
  assert.equal(read("2026-12-24T13:20:00Z").kind, "snow");
});

test("fails rather than calling a missing forecast dry", () => {
  assert.throws(() => readForecast(LOCATION, new Date("2026-12-25T00:00:00Z")), /no precipitation forecast/);
});

test("splits long routes into several weather calls and keeps the order", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: DEPART });
  const sizes: number[] = [];
  const fakeFetch = (async (url: string) => {
    const lats = new URL(url).searchParams.get("latitude")!.split(",");
    sizes.push(lats.length);
    const bodies = lats.map((lat) => ({
      ...LOCATION,
      minutely_15: { ...LOCATION.minutely_15, precipitation: [Number(lat), 0, 0] },
    }));
    return Response.json(bodies.length === 1 ? bodies[0] : bodies);
  }) as unknown as typeof fetch;
  const requests = Array.from({ length: 51 }, (_, i) => ({ location: { lat: i, lng: 0 }, time: DEPART }));
  const forecasts = await openMeteo(fakeFetch).getForecasts(requests);
  assert.deepEqual(sizes, [50, 1]);
  assert.deepEqual(forecasts.map((f) => f.mmPerHour / 4), requests.map((r) => r.location.lat));
});
