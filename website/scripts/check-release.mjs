import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { release, repository, tag } from "../src/lib/release.ts";
import { assets, checkDownloadLinks } from "./release-links.mjs";

const { values: { live } } = parseArgs({ options: { live: { type: "boolean" } } });
const slug = new URL(repository).pathname;
const response = await fetch(`https://api.github.com/repos${slug}/releases`, {
  headers: { Accept: "application/vnd.github+json" },
  signal: AbortSignal.timeout(15000),
});
if (!response.ok) throw new Error(`GitHub releases returned HTTP ${response.status}`);

const releases = await response.json();
const published = releases.filter(r => !r.draft).sort((a, b) => b.published_at.localeCompare(a.published_at));
const current = published[0];
assert(current, "No published GitHub releases found");
assert.equal(tag, current.tag_name, `Update src/lib/release.ts to the newest published release, ${current.tag_name}`);

for (const url of assets) {
  const file = current.assets.find(asset => asset.browser_download_url === url);
  assert(file?.state === "uploaded" && file.size > 0, `Missing or incomplete release asset: ${url}`);
}

console.log(`Verified all ${assets.size} asset links for ${tag}.`);
if (live) {
  for (const path of ["/", "/docs/", "/llms.txt"]) {
    const page = await fetch(`https://frostbrowser.app${path}`, { signal: AbortSignal.timeout(15000) });
    assert(page.ok, `${path} returned HTTP ${page.status}`);
    const text = await page.text();
    if (path === "/llms.txt") assert(text.includes(`](${release})`), `Missing ${release} on ${path}`);
    else checkDownloadLinks(text, path);
    console.log(`Verified ${tag} on ${page.url}`);
  }
}
