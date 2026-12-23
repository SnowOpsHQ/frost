// Acceptance criteria in specs/website.feature.md. Run against a fresh production build.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { currentTopic } from "../src/lib/current-topic.ts";
import { platforms, release, repository, version } from "../src/lib/release.ts";
import { checkDownloadLinks } from "./release-links.mjs";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const origin = new URL(process.env.SITE_URL || "https://frostbrowser.app").origin;
const locations = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);

const home = read("dist/index.html");
const docs = read("dist/docs/index.html");
const missing = read("dist/404.html");

test("current guide topic follows the reading position and disambiguates links at the bottom", () => {
  // Scroll destinations at 900 × 1600 with a 20px default font and 40px scroll margin.
  const topics = ["ai-agent", "render-profiles", "rank-tracking", "change-history"];
  const positions = [2840, 3365.52, 3859, 4321];
  const bottom = 3445;
  const active = (hash, y) => topics[currentTopic(positions, topics.indexOf(hash), y, bottom)];
  assert.equal(active("render-profiles", 3366), "render-profiles");
  assert.equal(active("rank-tracking", bottom), "rank-tracking");
  assert.equal(active("change-history", bottom), "change-history");
  assert.equal(active("render-profiles", bottom), "change-history");
  assert.equal(active("rank-tracking", 3366), "render-profiles");
  assert.equal(active("render-profiles", 3166), "ai-agent");
  assert.equal(active("", 3365), "render-profiles");
});

test("current guide topic has a matching fragment highlight without scripting", () => {
  const navigation = docs.match(/<nav\b[^>]*id="topics"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(navigation);
  const fallback = [...docs.matchAll(/<noscript>([\s\S]*?)<\/noscript>/g)].map(match => match[1]).join("");
  const ids = [...navigation.matchAll(/href="#([^"]+)"/g)].map(match => match[1]);
  assert.ok(ids.includes("render-profiles"));
  for (const id of ids) assert.ok(fallback.includes(`#${id}:target) #topics a[href="#${id}"]`), id);
});

test("production-site includes the complete installation guide and update-guidance", () => {
  assert.match(docs, /id="seo-panels"/);
  const installation = docs.match(/<section\b[^>]* id="getting-started"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert(installation);
  checkDownloadLinks(installation, "/docs/#getting-started");
  for (const section of [home, installation]) {
    const text = section.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    assert.match(text, /alpha\.3 or earlier.{0,90}manually.{0,90}automatic/i);
  }
  assert.match(installation, /Help → About frost/);
  assert.match(installation, /Windows ZIP.{0,60}manually/i);
  assert.match(installation, /DEB.{0,60}manually/i);
});

test("current-release links on both pages include all six downloads, checksums and release notes", () => {
  checkDownloadLinks(home, "/");
  checkDownloadLinks(docs, "/docs/");
});

test("preview views and app captures have alt text, and one shows without scripting", () => {
  const shots = [...home.matchAll(/<picture\b([^>]*data-shot="([^"]+)"[^>]*)>([\s\S]*?)<\/picture>/g)];
  const ids = shots.map(([, , id]) => id);
  for (const view of ["audit", "agent", "render", "rank", "history"]) assert.ok(ids.includes(view), view);
  for (const [, , id, body] of shots) assert.match(body, /<img\b[^>]*alt="[^"]{20,}"/, id);
  assert.deepEqual(shots.filter(([, attributes]) => !/\shidden\b/.test(attributes)).map(([, , id]) => id), ["audit"]);
  // Every button on the rail opens a picture. Overview and Changes are views of their own.
  const buttons = [...home.matchAll(/data-panel="([^"]+)"/g)].map(match => match[1]);
  for (const id of buttons) assert.ok(["overview", "changes"].includes(id) || ids.includes(`panel-${id}`), id);
});

test("discovery: locate both pages and exclude the error page", () => {
  assert.ok(read("dist/robots.txt").includes(`Sitemap: ${origin}/sitemap-index.xml`));
  assert.deepEqual(locations(read("dist/sitemap-index.xml")), [origin + "/sitemap-0.xml"]);
  assert.deepEqual(locations(read("dist/sitemap-0.xml")).sort(), [origin + "/", origin + "/docs/"]);
  assert.match(missing, /name="robots" content="noindex"/);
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

test("page metadata describes each page and its actual preview", () => {
  const image = readFileSync(new URL("../dist/social-preview.png", import.meta.url));
  const titles = new Set();
  const descriptions = new Set();
  for (const [html, path, type] of [[home, "/", "website"], [docs, "/docs/", "article"]]) {
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    assert.match(title, /frost.*SEO/);
    assert.ok(description);
    titles.add(title);
    descriptions.add(description);
    for (const tag of [/<h1\b/g, /<title>/g, /<meta name="description"/g, /<link rel="canonical"/g]) {
      assert.equal([...html.matchAll(tag)].length, 1, String(tag));
    }
    assert.doesNotMatch(html, /name="robots" content="noindex"/);
    const canonical = origin + path;
    assert.ok(html.includes(`rel="canonical" href="${canonical}"`));
    const card = { title, description, image: origin + "/social-preview.png" };
    const og = {
      ...card, url: canonical, site_name: "frost", type,
      "image:type": "image/png", "image:width": image.readUInt32BE(16), "image:height": image.readUInt32BE(20),
    };
    for (const [key, value] of Object.entries(og)) {
      assert.ok(html.includes(`property="og:${key}" content="${value}"`), key);
    }
    for (const [key, value] of Object.entries({ ...card, card: "summary_large_image" })) {
      assert.ok(html.includes(`name="twitter:${key}" content="${value}"`), key);
    }
    const alt = html.match(/property="og:image:alt" content="([^"]+)"/)?.[1];
    assert.ok(alt && html.includes(`name="twitter:image:alt" content="${alt}"`));
  }
  assert.equal(titles.size, 2);
  assert.equal(descriptions.size, 2);
  assert.doesNotMatch(missing, /rel="canonical"|property="og:url"/);
});

test("structured data connects the website, the free app and its guide", () => {
  const entities = html => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .flatMap(match => {
      const data = JSON.parse(match[1]);
      assert.equal(data["@context"], "https://schema.org");
      return data["@graph"] ?? [data];
    });
  const graph = entities(home);
  const site = graph.find(item => item["@type"] === "WebSite");
  const app = graph.find(item => item["@type"] === "SoftwareApplication");
  const article = entities(docs).find(item => item["@type"] === "TechArticle");
  assert.equal(site?.url, origin + "/");
  assert.equal(site.name, "frost");
  assert.equal(site["@id"], origin + "/#website");
  assert.equal(app?.["@id"], origin + "/#software");
  assert.equal(app?.url, site.url);
  assert.equal(app.name, site.name);
  assert.equal(app.softwareVersion, version);
  assert.equal(app.releaseNotes, release);
  assert.equal(app.offers.price, 0);
  assert.equal(app.isAccessibleForFree, true);
  assert.deepEqual(app.operatingSystem, platforms.map(p => p.name));
  assert.deepEqual(app.downloadUrl, platforms.flatMap(p => [p.primary.url, p.alternate.url]));
  assert.equal(article?.url, origin + "/docs/");
  assert.equal(article.about["@id"], app["@id"]);
  assert.equal(article.isPartOf["@id"], site["@id"]);
  assert.deepEqual(entities(missing), []);
});

test("machine-readable guide links to every published topic and the current release", () => {
  const guide = read("dist/llms.txt");
  assert.match(guide, /^# frost\n\n> /);
  const links = [...guide.matchAll(/^- \[.+?\]\(([^)]+)\)/gm)].map(m => m[1]);
  const sections = [...docs.matchAll(/<section\b[^>]* id="([^"]+)"/g)].map(m => m[1]);
  assert.ok(sections.includes("seo-panels"));
  const expected = [origin + "/", repository, release, ...sections.map(id => origin + "/docs/#" + id)];
  assert.deepEqual(links.sort(), expected.sort());
  for (const html of [home, docs]) assert.match(html, /rel="describedby" href="\/llms.txt"/);
  assert.match(read("dist/_redirects"), /^\/sitemap\.xml\s+\/sitemap-index\.xml\s+301$/m);
});

test("prism navigation keeps homepage destinations available in the static build", () => {
  const navigation = home.match(/<nav\b[^>]*aria-label="Main"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(navigation?.includes('aria-controls="prism-links"'));
  assert.deepEqual([...navigation.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map(match => match[1]), [
    "#features", "/docs/", repository + "/releases", repository,
  ]);
  assert.ok(home.includes('id="features"'));
  for (const page of [docs, missing]) {
    assert.ok(page.includes('aria-label="frost home"'));
    assert.ok(page.includes('id="navigation"'));
  }
});
