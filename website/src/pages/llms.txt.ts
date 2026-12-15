import type { APIRoute } from "astro";
import { topics } from "../lib/guide";
import { release, repository, tag } from "../lib/release";

export const GET: APIRoute = ({ site }) => {
  const sections = topics.map(([id, title]) => `- [${title}](${new URL(`/docs/#${id}`, site)})`);
  const guide = `# frost

> frost is a free, open-source desktop SEO browser for macOS, Windows and Linux. It audits pages as you browse, compares saved versions and tracks search rankings.

The current release is an alpha. You can run a first audit without an account. The optional AI agent sends your conversation and the page data it uses to your chosen provider.

## Downloads and source

- [Download frost](${site})
- [Release notes and installers for ${tag}](${release})
- [Source code on GitHub](${repository})

## User guide

${sections.join("\n")}
`;
  return new Response(guide, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
