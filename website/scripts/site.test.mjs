// Acceptance criteria in specs/website.feature.md. Run against a fresh production build.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { platforms } from "../src/lib/release.ts";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const origin = "https://frostbrowser.app";
const locations = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);

test("production-site: canonical pages and the complete installation guide", () => {
  const home = read("dist/index.html");
  const docs = read("dist/docs/index.html");
  for (const [page, path] of [[home, "/"], [docs, "/docs/"]]) {
    assert.ok(page.includes(`rel="canonical" href="${origin}${path}"`));
    assert.ok(page.includes(`property="og:image" content="${origin}/social-preview.png"`));
  }
  assert.match(docs, /id="seo-panels"/);
  const installers = platforms.flatMap(p => [p.primary.url, p.alternate.url]);
  assert.equal(new Set(installers).size, 6);
  for (const url of installers) assert.ok(docs.includes(`href="${url}"`), url);
});

test("discovery: locate both pages and exclude the error page", () => {
  assert.ok(read("dist/robots.txt").includes(`Sitemap: ${origin}/sitemap-index.xml`));
  assert.deepEqual(locations(read("dist/sitemap-index.xml")), [origin + "/sitemap-0.xml"]);
  assert.deepEqual(locations(read("dist/sitemap-0.xml")).sort(), [origin + "/", origin + "/docs/"]);
  assert.match(read("dist/404.html"), /name="robots" content="noindex"/);
});

test("publish: serve the static build on both Frost domains", () => {
  const config = JSON.parse(read("wrangler.jsonc"));
  assert.equal(config.name, "frost-website");
  assert.equal(config.assets.directory, "./dist");
  assert.equal(config.assets.not_found_handling, "404-page");
  assert.deepEqual(config.routes, ["frostbrowser.app", "www.frostbrowser.app"].map(pattern => ({
    pattern, custom_domain: true,
  })));
});
