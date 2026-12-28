import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createApp } from "../src/server.ts";

const server = createApp({
  routes: {
    getRoute: async ({ stops }) => {
      if (stops[0]!.label === "Broken") throw new Error("secret detail");
      return {
        points: [
          { location: { lat: 41, lng: -72 }, seconds: 0, meters: 0 },
          { location: { lat: 42, lng: -72 }, seconds: 3600, meters: 96_561 },
        ],
        seconds: 3600,
        meters: 96_561,
      };
    },
  },
  routeSource: "Test",
  weather: { getForecasts: async (requests) => requests.map(() => ({ mmPerHour: 1, kind: "snow", chance: 90 })) },
});
let base = "";
before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function check(body: unknown) {
  const response = await fetch(`${base}/api/check`, { method: "POST", body: JSON.stringify(body) });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}
const LINK = "https://www.google.com/maps/dir/A/B";

test("answers with the report and a path to draw", async () => {
  const { status, body } = await check({ link: LINK, timeZone: "America/New_York" });
  assert.equal(status, 200);
  assert.equal(body.headline, "Expect snow on this drive");
  assert.equal(body.segments.length, 1);
  assert.deepEqual(body.segments[0].path[0], { lat: 41, lng: -72 });
});

test("explains bad input", async () => {
  assert.match((await check({ link: "https://example.com" })).body.error, /isn't a Google Maps link/);
  assert.match((await check({ link: LINK, departAt: "2020-01-01T00:00:00Z" })).body.error, /already passed/);
  assert.match((await check({ link: LINK, timeZone: "Nowhere" })).body.error, /time zone/);
  assert.equal((await check(null)).status, 400);
});

test("keeps internal errors private", async (t) => {
  t.mock.method(console, "error", () => {});
  const { status, body } = await check({ link: "https://www.google.com/maps/dir/Broken/B" });
  assert.equal(status, 502);
  assert.doesNotMatch(body.error, /secret/);
  assert.match(body.error, /route service/);
});

test("serves only its own pages", async () => {
  assert.equal((await fetch(`${base}/`)).status, 200);
  for (const path of ["/.env", "/../package.json", "/constructor"]) {
    assert.equal((await fetch(base + path)).status, 404);
  }
});
