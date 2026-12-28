import assert from "node:assert/strict";
import { test } from "node:test";
import type { Context } from "@netlify/functions";
import site, { config } from "../functions/site.ts";

const OWNER = "owner@example.com";
const PATHS = ["/", "/app.js", "/map.js", "/styles.css", "/api/config", "/api/check", "/nowhere"];

function visit(path: string, user?: { id: string; email?: string }) {
  return site(new Request(`https://example.com${path}`), { user } as Context);
}

test("covers every address", () => assert.equal(config.path, "/*"));

test("lets the owner in", async (t) => {
  t.after(() => delete process.env.ALLOWED_EMAIL);
  process.env.ALLOWED_EMAIL = " Owner@Example.com ";
  const response = await visit("/", { id: "1", email: OWNER });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /WeatherQuest/);
  assert.equal((await visit("/api/config", { id: "1", email: OWNER })).status, 200);
});

test("turns everyone else away from every address", async (t) => {
  t.after(() => delete process.env.ALLOWED_EMAIL);
  process.env.ALLOWED_EMAIL = OWNER;
  for (const path of PATHS) {
    assert.equal((await visit(path)).status, 401);
    assert.equal((await visit(path, { id: "2", email: "other@example.com" })).status, 403);
    assert.equal((await visit(path, { id: "3" })).status, 403);
  }
});

test("lets nobody in when no address is set", async () => {
  for (const email of [OWNER, "", undefined]) {
    assert.equal((await visit("/", { id: "1", email })).status, 403);
  }
});
