// Search engines get one address for the page, though mcp.flisk.sh and /about show it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

globalThis.caches ??= { default: { async match() {}, async put() {}, async delete() {} } };

const get = (address) => worker.fetch(new Request(address), {}, { waitUntil() {} });

test("the sitemap lists the page once and robots.txt names the sitemap", async () => {
  const map = await get("https://build.flisk.si/sitemap.xml");
  assert.equal(map.status, 200);
  assert.equal(map.headers.get("content-type"), "application/xml; charset=utf-8");
  assert.deepEqual(Array.from((await map.text()).matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]), ["https://build.flisk.si/"]);
  assert.match(await (await get("https://build.flisk.si/robots.txt")).text(), /^Sitemap: https:\/\/build\.flisk\.si\/sitemap\.xml$/m);
});

test("the second address has no sitemap of its own and points to the first", async () => {
  assert.equal((await get("https://mcp.flisk.sh/sitemap.xml")).status, 404);
  for (const address of ["https://build.flisk.si/", "https://build.flisk.si/about", "https://mcp.flisk.sh/"]) {
    assert.ok((await (await get(address)).text()).includes('<link rel="canonical" href="https://build.flisk.si/">'), address);
  }
});
