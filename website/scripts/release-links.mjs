import assert from "node:assert/strict";
import { checksums, platforms, release, repository } from "../src/lib/release.ts";

export const assets = new Set([...platforms.flatMap(p => [p.primary.url, p.alternate.url]), checksums]);
assert.equal(assets.size, 7, "Expected six installers and one checksum file");

// Check the same links in the static build and on the deployed site (specs/website.feature.md).
export function checkDownloadLinks(html, path) {
  const links = [...html.matchAll(/<a\b[^>]*\shref="([^"]+)"/g)].map(match => match[1]);
  const downloads = links.filter(url => url.startsWith(`${repository}/releases/download/`));
  const notes = links.filter(url => url.startsWith(`${repository}/releases/tag/`));
  assert.deepEqual(new Set(downloads), assets, `Unexpected download links on ${path}`);
  assert.deepEqual(new Set(notes), new Set([release]), `Unexpected release notes on ${path}`);
}
