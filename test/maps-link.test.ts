import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDirectionsUrl, readMapsLink } from "../src/maps-link.ts";

const parse = (url: string) => parseDirectionsUrl(new URL(url)).stops;

// Hand-written in the format Google Maps uses.
const TWO_STOPS =
  "https://www.google.com/maps/dir/Boston,+MA/Hartford,+CT/@42.0,-72.5,9z/data=!3m1!4b1!4m14!4m13!1m5!1m1!1s0x1:0x2!2m2!1d-71.0589!2d42.3601!1m5!1m1!1s0x3:0x4!2m2!1d-72.6851!2d41.7637!3e0";
const DRAGGED =
  "https://www.google.com/maps/dir/Boston,+MA/Hartford,+CT/data=!4m19!4m18!1m10!1m1!1s0x1:0x2!2m2!1d-71.0589!2d42.3601!3m4!1m2!1d-71.4128!2d41.824!3s0x5:0x6!1m5!1m1!1s0x3:0x4!2m2!1d-72.6851!2d41.7637!3e0";

test("reads names and coordinates from a full link", () => {
  assert.deepEqual(parse(TWO_STOPS), [
    { label: "Boston, MA", location: { lat: 42.3601, lng: -71.0589 } },
    { label: "Hartford, CT", location: { lat: 41.7637, lng: -72.6851 } },
  ]);
});

test("reads a link that starts from the current location", () => {
  // The layout of a real shared link, with the places changed.
  const url =
    "https://www.google.com/maps/dir/42.3601,-71.0589/Hartford,+Connecticut/@42.0,-72.5,9z/data=!3m1!4b1!4m9!4m8!1m1!4e1!1m5!1m1!1s0x3:0x4!2m2!1d-72.6851!2d41.7637?entry=tts";
  assert.deepEqual(parse(url), [
    { label: "42.3601,-71.0589", location: { lat: 42.3601, lng: -71.0589 } },
    { label: "Hartford, Connecticut", location: { lat: 41.7637, lng: -72.6851 } },
  ]);
});

test("keeps the point a route was dragged through, in order", () => {
  assert.deepEqual(parse(DRAGGED), [
    { label: "Boston, MA", location: { lat: 42.3601, lng: -71.0589 } },
    { label: "", location: { lat: 41.824, lng: -71.4128 }, via: true },
    { label: "Hartford, CT", location: { lat: 41.7637, lng: -72.6851 } },
  ]);
});

test("reads links without coordinates", () => {
  assert.deepEqual(parse("https://www.google.com/maps/dir/Boston/New+Haven/New+York/"), [
    { label: "Boston" },
    { label: "New Haven" },
    { label: "New York" },
  ]);
});

test("reads a stop written as coordinates", () => {
  assert.deepEqual(parse("https://www.google.com/maps/dir/42.36,-71.05/Hartford")[0], {
    label: "42.36,-71.05",
    location: { lat: 42.36, lng: -71.05 },
  });
});

test("reads api=1 and older links", () => {
  const labels = (url: string) => parse(url).map((s) => s.label);
  assert.deepEqual(
    labels("https://www.google.com/maps/dir/?api=1&origin=Boston&destination=New+York&waypoints=Hartford%7CNew+Haven"),
    ["Boston", "Hartford", "New Haven", "New York"],
  );
  assert.deepEqual(labels("https://maps.google.com/maps?saddr=Boston&daddr=Hartford+to:New+York"), [
    "Boston", "Hartford", "New York",
  ]);
});

test("explains links it can't use", () => {
  assert.throws(() => parse("https://www.google.com/maps/dir//Hartford/"), /missing a start/);
  assert.throws(() => parse("https://www.google.com/maps/place/Hartford"), /isn't a directions link/);
});

const redirectTo = (location: string) =>
  (async () => new Response(null, { status: 302, headers: { location } })) as typeof fetch;

test("follows short links", async () => {
  const trip = await readMapsLink("https://maps.app.goo.gl/abc", redirectTo(TWO_STOPS));
  assert.equal(trip.stops.length, 2);
});

test("won't leave Google", async () => {
  await assert.rejects(readMapsLink("https://example.com/maps/dir/A/B"), /isn't a Google Maps link/);
  await assert.rejects(readMapsLink("https://maps.app.goo.gl/abc", redirectTo("http://169.254.169.254/")), /isn't a Google Maps link/);
});
