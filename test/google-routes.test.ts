import assert from "node:assert/strict";
import { test } from "node:test";
import { googleRoutes } from "../src/google-routes.ts";
import { UserError } from "../src/types.ts";

const TRIP = { stops: [{ label: "A" }, { label: "B" }] };

function failWith(status: number, message: string) {
  const routes = googleRoutes("key", async () => Response.json({ error: { message } }, { status }));
  return routes.getRoute(TRIP, new Date());
}

test("says when Google refuses the key", async (t) => {
  t.mock.method(console, "error", () => {});
  const refused = (error: unknown) => error instanceof UserError && /GOOGLE_MAPS_API_KEY/.test(error.message);
  await assert.rejects(failWith(400, "API key not valid. Please pass a valid API key."), refused);
  await assert.rejects(failWith(403, "Requests from this address are blocked."), refused);
  await assert.rejects(failWith(500, "Internal error"), (error) => !refused(error));
});
