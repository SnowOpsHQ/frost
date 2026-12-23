// Turns the app captures (apps/desktop/e2e/website-captures.ts) into the homepage preview's images.
// Usage: npm run images:app -- <folder of captures>. Sizes are pixels of the 2× captures.
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const from = process.argv[2];
if (!from) throw new Error("Usage: npm run images:app -- <folder of captures>");
const to = fileURLToPath(new URL("../src/assets/app/", import.meta.url));
await mkdir(to, { recursive: true });

const save = (capture, name, box) => {
  const image = sharp(path.resolve(from, `${capture}.png`));
  if (box) image.extract(box);
  return image.webp({ quality: 90, effort: 6 }).toFile(`${to}${name}.webp`);
};

const views = { audit: "overview", agent: "agent", render: "render", rank: "rank", history: "history" };
const panels = ["on-page", "content", "links", "images", "social", "schema", "indexability", "speed", "compliance", "javascript", "visibility", "inspector"];
// Phones show one part of the window, at a size people can read.
const sheet = { left: 336, top: 112, width: 720, height: 1240 };
const phone = {
  audit: ["overview", sheet],
  render: ["render", sheet],
  history: ["history", sheet],
  agent: ["agent", { left: 1784, top: 112, width: 760, height: 1240 }],
  rank: ["rank-list", { left: 984, top: 296, width: 880, height: 790 }],
};

await Promise.all([
  ...Object.entries(views).map(([name, capture]) => save(capture, name)),
  // The SEO Rail and SEO Sheet, laid over the overview: the rest of the window stays the same.
  ...panels.map(panel => save(panel, `panel-${panel}`, { left: 0, top: 104, width: 1056, height: 1364 })),
  ...Object.entries(phone).map(([name, [capture, box]]) => save(capture, `${name}-phone`, box)),
]);
