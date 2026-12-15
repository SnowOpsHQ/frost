import assert from "node:assert/strict";
import { checksums, platforms, repository, tag } from "../src/lib/release.ts";

const slug = new URL(repository).pathname;
const response = await fetch(`https://api.github.com/repos${slug}/releases`, {
  headers: { Accept: "application/vnd.github+json" },
  signal: AbortSignal.timeout(15000),
});
if (!response.ok) throw new Error(`GitHub releases returned HTTP ${response.status}`);

const releases = await response.json();
const published = releases.filter(r => !r.draft).sort((a, b) => b.published_at.localeCompare(a.published_at));
const current = published.find(r => r.tag_name === tag);
assert(current, `Cannot find ${tag} in the most recent published releases`);

const links = [...platforms.flatMap(p => [p.primary.url, p.alternate.url]), checksums];
assert.equal(new Set(links).size, links.length, "Duplicate release link");
for (const url of links) {
  const file = current.assets.find(asset => asset.browser_download_url === url);
  assert(file?.state === "uploaded" && file.size > 0, `Missing or incomplete release asset: ${url}`);
}

console.log(`Verified all ${links.length} asset links for ${tag}.`);
if (published[0].tag_name !== tag) {
  console.warn(`A newer build is available: ${published[0].tag_name}. Review its notes before updating src/lib/release.ts.`);
}
