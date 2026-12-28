import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";

const get = (path, accept, method = "GET") => worker.fetch(new Request(`https://build.flisk.si${path}`, { method, headers: { accept } }), {}, { waitUntil() {} });

test("a person at a wrong address gets a 404 page that leads back to the front page", async () => {
  const res = await get("/no-such-page", "text/html,*/*;q=0.8");
  assert.equal(res.status, 404);
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.match(await res.text(), /<a href="\/">/);
  assert.equal(await (await get("/no-such-page", "text/html", "HEAD")).text(), "");
});

test("a program at a wrong address still gets JSON", async () => {
  const res = await get("/no-such-page", "application/json");
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, "not_found");
});

test("the front page has a share image of 1200x630", async () => {
  assert.ok((await (await get("/", "text/html")).text()).includes('<meta property="og:image" content="https://build.flisk.si/og.png">'));
  const png = readFileSync(new URL("../public/og.png", import.meta.url));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
});
