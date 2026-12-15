import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// THIRD_PARTY_NOTICES (specs/seo-speed.feature.md, Licenses): the licenses of the third-party
// packages bundled into the app, built from the installed packages' own license files. The file is
// committed beside this script and shipped in the packaged app as an extra resource
// (forge.config.ts, `resources/THIRD_PARTY_NOTICES`). A test regenerates it and fails when the
// committed copy is stale; `pnpm --filter @app/desktop notices` rewrites it.
//
// The two libraries injected into web pages come first: web-vitals (Apache-2.0, its full license
// text) and axe-core (MPL-2.0: its notice, where to get its source, and its license and third-party
// notices). Then the other runtime packages bundled into main and the chrome, and last the component
// sources copied into the repository (`VENDORED_SOURCES`).

export const NOTICES_FILE = 'THIRD_PARTY_NOTICES';

/** The repository root (apps/desktop is two levels down). */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface NoticePackage {
  readonly name: string;
  /** Where the package is resolved from (a directory relative to the repository root): the package that depends on it. */
  readonly from: string;
  /** What frost uses it for. */
  readonly use: string;
  /**
   * The license text, for a package whose published tarball ships none: taken from the upstream
   * repository's LICENSE at the published version (`source`), reproduced verbatim.
   */
  readonly license?: { readonly source: string; readonly text: string };
  /**
   * Further notices the package needs that its tarball does not ship (a native library's own
   * third-party notices): the upstream file at the published version (`source`), committed verbatim
   * under `apps/desktop/licenses/` (`file`, relative to apps/desktop).
   */
  readonly notices?: { readonly source: string; readonly file: string };
}

/**
 * saxes' LICENSE (ISC, with the ISC license of sax it was forked from), from its repository at
 * v6.0.0: the npm tarball does not include it.
 */
const SAXES_LICENSE = "The ISC License\n\nCopyright (c) Contributors\n\nPermission to use, copy, modify, and/or distribute this software for any\npurpose with or without fee is hereby granted, provided that the above\ncopyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\" AND THE AUTHOR DISCLAIMS ALL WARRANTIES\nWITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF\nMERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR\nANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES\nWHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN\nACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR\nIN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.\n\n====\n\nThe following license is the one that governed sax, from which saxes\nwas forked. Isaac Schlueter is not *directly* involved with saxes so\ndon't go bugging him for saxes issues.\n\nThe ISC License\n\nCopyright (c) Isaac Z. Schlueter and Contributors\n\nPermission to use, copy, modify, and/or distribute this software for any\npurpose with or without fee is hereby granted, provided that the above\ncopyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\" AND THE AUTHOR DISCLAIMS ALL WARRANTIES\nWITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF\nMERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR\nANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES\nWHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN\nACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR\nIN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.\n\n====\n\n`String.fromCodePoint` by Mathias Bynens is no longer used, but it can\nstill be found in old commits. It was once used according to terms of\nMIT License, as follows:\n\n    Copyright Mathias Bynens <https://mathiasbynens.be/>\n\n    Permission is hereby granted, free of charge, to any person obtaining\n    a copy of this software and associated documentation files (the\n    \"Software\"), to deal in the Software without restriction, including\n    without limitation the rights to use, copy, modify, merge, publish,\n    distribute, sublicense, and/or sell copies of the Software, and to\n    permit persons to whom the Software is furnished to do so, subject to\n    the following conditions:\n\n    The above copyright notice and this permission notice shall be\n    included in all copies or substantial portions of the Software.\n\n    THE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND,\n    EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF\n    MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND\n    NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE\n    LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION\n    OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION\n    WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.";

/**
 * ONNX Runtime's LICENSE (MIT), from its repository at v1.31.1: neither onnxruntime-node's nor
 * onnxruntime-common's npm tarball includes it.
 */
const ONNXRUNTIME_LICENSE = "MIT License\n\nCopyright (c) Microsoft Corporation\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.";
const ONNXRUNTIME_LICENSE_SOURCE = 'https://github.com/microsoft/onnxruntime/blob/v1.31.1/LICENSE';

/** Lobe Icons' MIT license at the published package's gitHead. The SVG tarball omits it. */
const LOBE_ICONS_LICENSE = "MIT License\n\nCopyright (c) 2023 LobeHub\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.";

export const NOTICE_PACKAGES: readonly NoticePackage[] = [
  { name: 'web-vitals', from: 'apps/desktop', use: 'Injected, unmodified, into an isolated world of the pages frost measures (the Page Speed panel).' },
  { name: 'axe-core', from: 'apps/desktop', use: 'Injected, unmodified, into an isolated world of the pages frost checks, on request (the Compliance panel).' },
  { name: 'react', from: 'apps/desktop', use: 'The app window’s interface.' },
  { name: 'react-dom', from: 'apps/desktop', use: 'The app window’s interface.' },
  { name: 'scheduler', from: 'node_modules/react-dom', use: 'Used by react-dom.' },
  // Only its font files are bundled (vite.renderer.config.ts; specs/design-tokens.spec.ts, BUNDLED_FONTS).
  { name: 'geist', from: 'apps/desktop', use: 'The chrome’s interface fonts, Geist and Geist Mono, bundled as woff2 files.' },
  {
    name: '@lobehub/icons-static-svg',
    from: 'apps/desktop',
    use: 'Model and provider logos in the Agent Panel.',
    license: { source: 'https://github.com/lobehub/lobe-icons/blob/979a584b5e04a0354532c3ec296092ce57d9a9c9/LICENSE', text: LOBE_ICONS_LICENSE },
  },
  { name: '@trpc/client', from: 'packages/ipc-contract', use: 'Messages between the app window and the main process.' },
  { name: '@trpc/server', from: 'packages/ipc-contract', use: 'Messages between the app window and the main process.' },
  { name: 'zod', from: 'specs', use: 'Validating messages and page data in the main process.' },
  { name: 'drizzle-orm', from: 'packages/db', use: 'The browser-session database.' },
  { name: 'parse5', from: 'apps/desktop', use: 'Parsing the HTML a server sends, in the analysis worker (the JavaScript panel).' },
  { name: 'entities', from: 'apps/desktop', use: 'Used by parse5.' },
  {
    name: 'saxes',
    from: 'apps/desktop',
    use: 'Reading sitemaps in the analysis worker (streaming, no DTDs; the sitemap check).',
    license: { source: 'https://github.com/lddubeau/saxes/blob/v6.0.0/LICENSE', text: SAXES_LICENSE },
  },
  { name: 'xmlchars', from: 'node_modules/saxes', use: 'Used by saxes.' },
  // libSQL ships in app.asar/node_modules rather than in a bundle (specs/sync-package.spec.ts).
  { name: '@libsql/client', from: 'packages/db', use: 'The libSQL driver of the opt-in sync replica (loaded only when sync is used).' },
  { name: '@libsql/core', from: 'node_modules/@libsql/client', use: 'Used by @libsql/client.' },
  { name: 'js-base64', from: 'node_modules/@libsql/core', use: 'Used by @libsql/core.' },
  {
    name: 'libsql',
    from: 'node_modules/@libsql/client',
    use: 'libSQL’s Node binding, used by @libsql/client, with its native prebuild for the platform (@libsql/<target>, the same project, version and license; it ships no license file of its own).',
  },
  { name: '@neon-rs/load', from: 'node_modules/libsql', use: 'Used by libsql (finds its native prebuild).' },
  { name: 'detect-libc', from: 'node_modules/libsql', use: 'Used by libsql (finds its native prebuild).' },
  {
    name: 'onnxruntime-node',
    from: 'apps/desktop',
    use: 'Running the on-device intent model in a utility process (the SERP panel); its native ONNX Runtime library ships with it.',
    license: { source: ONNXRUNTIME_LICENSE_SOURCE, text: ONNXRUNTIME_LICENSE },
    notices: { source: 'https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt', file: 'licenses/onnxruntime-1.31.1-ThirdPartyNotices.txt' },
  },
  { name: 'onnxruntime-common', from: 'node_modules/onnxruntime-node', use: 'Used by onnxruntime-node.', license: { source: ONNXRUNTIME_LICENSE_SOURCE, text: ONNXRUNTIME_LICENSE } },
  { name: 'ai', from: 'apps/agent-runtime', use: 'The AI agent’s chat loop, in its own utility process (the agent runtime).' },
  { name: '@ai-sdk/provider', from: 'apps/agent-runtime', use: 'Used by the agent runtime’s model providers.' },
  { name: '@ai-sdk/provider-utils', from: 'node_modules/ai', use: 'Used by the agent runtime’s model providers.' },
  { name: '@ai-sdk/anthropic', from: 'apps/agent-runtime', use: 'The agent’s bring-your-own-key Anthropic model route.' },
  { name: '@ai-sdk/openai', from: 'apps/agent-runtime', use: 'The agent’s bring-your-own-key OpenAI model route.' },
  { name: '@ai-sdk/gateway', from: 'apps/agent-runtime', use: 'The agent’s model gateway route.' },
  { name: '@vercel/oidc', from: 'node_modules/@ai-sdk/gateway', use: 'Used by @ai-sdk/gateway (bundled; frost always sends a key).' },
  { name: 'eventsource-parser', from: 'node_modules/@ai-sdk/provider-utils', use: 'Reading streamed model responses in the agent runtime.' },
  { name: '@workflow/serde', from: 'node_modules/@ai-sdk/provider-utils', use: 'Used by the AI SDK.' },
  { name: 'jose', from: 'apps/desktop', use: 'Verifying the signed entitlement snapshots in the main process (EdDSA only).' },
  { name: '@opentelemetry/api', from: 'packages/telemetry', use: 'Usage traces in the main process, sent only with consent (@app/telemetry).' },
  { name: '@opentelemetry/sdk-trace', from: 'packages/telemetry', use: 'Usage traces in the main process, sent only with consent (@app/telemetry).' },
  { name: '@opentelemetry/resources', from: 'packages/telemetry', use: 'Usage traces in the main process, sent only with consent (@app/telemetry).' },
  { name: '@opentelemetry/core', from: 'node_modules/@opentelemetry/sdk-trace', use: 'Used by @opentelemetry/sdk-trace and @opentelemetry/resources.' },
  { name: '@opentelemetry/semantic-conventions', from: 'node_modules/@opentelemetry/resources', use: 'Used by @opentelemetry/resources.' },
  { name: '@sentry/core', from: 'packages/telemetry', use: 'Error reports from the main process and the app window, sent only with consent (@app/telemetry).' },
  { name: '@sentry/conventions', from: 'node_modules/@sentry/core', use: 'Used by @sentry/core.' },
  // The agent's result cards (specs/agent-surfaces.feature.md): the vendored components' helpers,
  // and Tailwind, whose generated utilities are the cards' stylesheet.
  { name: 'class-variance-authority', from: 'apps/desktop', use: 'Class names of the agent’s result cards (the vendored shadcn/ui components).' },
  { name: 'clsx', from: 'apps/desktop', use: 'Class names of the agent’s result cards (the vendored shadcn/ui components).' },
  { name: 'tailwind-merge', from: 'apps/desktop', use: 'Class names of the agent’s result cards (the vendored shadcn/ui components).' },
  { name: 'tailwindcss', from: 'apps/desktop', use: 'Build time only: it generates the stylesheet of the agent panel, which is bundled.' },
  { name: '@base-ui/react', from: 'apps/desktop', use: 'The agent panel’s menus, popovers and folding rows (the vendored shadcn/ui components’ Base UI variants).' },
  { name: '@base-ui/utils', from: 'node_modules/@base-ui/react', use: 'Used by @base-ui/react.' },
  { name: '@floating-ui/react-dom', from: 'node_modules/@base-ui/react', use: 'Used by @base-ui/react (places its menus and popovers).' },
  { name: '@floating-ui/dom', from: 'node_modules/@floating-ui/react-dom', use: 'Used by @floating-ui/react-dom.' },
  { name: '@floating-ui/core', from: 'node_modules/@floating-ui/dom', use: 'Used by @floating-ui/dom.' },
  { name: '@floating-ui/utils', from: 'node_modules/@base-ui/react', use: 'Used by @base-ui/react and Floating UI.' },
  { name: 'reselect', from: 'node_modules/@base-ui/utils', use: 'Used by @base-ui/utils.' },
  { name: 'use-sync-external-store', from: 'node_modules/@base-ui/react', use: 'Used by @base-ui/react.' },
  { name: '@babel/runtime', from: 'node_modules/@base-ui/react', use: 'Used by @base-ui/react (its compiled helpers).' },
  // The agent's replies as Markdown (plan docs/plans/agent-ai-elements.md, Decision 4): the parser and the
  // packages bundled with it (the renderer's build, read from its source map).
  { name: 'mdast-util-from-markdown', from: 'apps/desktop', use: 'Parsing the agent’s replies as Markdown, to a tree drawn from an allowlist (never an HTML string).' },
  { name: 'mdast-util-gfm', from: 'apps/desktop', use: 'The GitHub-flavoured Markdown of the agent’s replies (tables, strikethrough, task lists, autolinks).' },
  { name: 'micromark-extension-gfm', from: 'apps/desktop', use: 'The GitHub-flavoured Markdown of the agent’s replies (tables, strikethrough, task lists, autolinks).' },
  { name: 'micromark', from: 'node_modules/mdast-util-from-markdown', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-core-commonmark', from: 'node_modules/micromark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-factory-destination', from: 'node_modules/micromark-core-commonmark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-factory-label', from: 'node_modules/micromark-core-commonmark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-factory-space', from: 'node_modules/micromark-core-commonmark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-factory-title', from: 'node_modules/micromark-core-commonmark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-factory-whitespace', from: 'node_modules/micromark-core-commonmark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-character', from: 'node_modules/micromark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-chunked', from: 'node_modules/micromark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-classify-character', from: 'node_modules/micromark-core-commonmark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-combine-extensions', from: 'node_modules/micromark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-decode-numeric-character-reference', from: 'node_modules/mdast-util-from-markdown', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-decode-string', from: 'node_modules/mdast-util-from-markdown', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-edit-map', from: 'node_modules/micromark-extension-gfm-table', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-html-tag-name', from: 'node_modules/micromark-core-commonmark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-normalize-identifier', from: 'node_modules/mdast-util-from-markdown', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-resolve-all', from: 'node_modules/micromark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-util-subtokenize', from: 'node_modules/micromark', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-extension-gfm-autolink-literal', from: 'node_modules/micromark-extension-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-extension-gfm-footnote', from: 'node_modules/micromark-extension-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-extension-gfm-strikethrough', from: 'node_modules/micromark-extension-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-extension-gfm-table', from: 'node_modules/micromark-extension-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'micromark-extension-gfm-task-list-item', from: 'node_modules/micromark-extension-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'mdast-util-gfm-autolink-literal', from: 'node_modules/mdast-util-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'mdast-util-gfm-footnote', from: 'node_modules/mdast-util-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'mdast-util-gfm-strikethrough', from: 'node_modules/mdast-util-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'mdast-util-gfm-table', from: 'node_modules/mdast-util-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'mdast-util-gfm-task-list-item', from: 'node_modules/mdast-util-gfm', use: 'Used by the agent’s Markdown parser.' },
  { name: 'mdast-util-find-and-replace', from: 'node_modules/mdast-util-gfm-autolink-literal', use: 'Used by the agent’s Markdown parser.' },
  { name: 'mdast-util-to-string', from: 'node_modules/mdast-util-from-markdown', use: 'Used by the agent’s Markdown parser.' },
  { name: 'decode-named-character-reference', from: 'node_modules/mdast-util-from-markdown', use: 'Used by the agent’s Markdown parser.' },
  { name: 'unist-util-stringify-position', from: 'node_modules/mdast-util-from-markdown', use: 'Used by the agent’s Markdown parser.' },
  { name: 'unist-util-is', from: 'node_modules/mdast-util-find-and-replace', use: 'Used by the agent’s Markdown parser.' },
  { name: 'unist-util-visit-parents', from: 'node_modules/mdast-util-find-and-replace', use: 'Used by the agent’s Markdown parser.' },
  { name: 'ccount', from: 'node_modules/mdast-util-gfm-autolink-literal', use: 'Used by the agent’s Markdown parser.' },
  { name: 'escape-string-regexp', from: 'node_modules/mdast-util-find-and-replace', use: 'Used by the agent’s Markdown parser.' },
];

/** Component sources copied into the repository and adapted (their files' headers say what changed). */
export interface VendoredSource {
  readonly name: string;
  /** The upstream repository. */
  readonly repository: string;
  /** The upstream commit the copies were taken from. */
  readonly commit: string;
  /** The upstream folder the files came from. */
  readonly path: string;
  /** Files that came from another upstream folder (file name → folder), e.g. shadcn/ui's Base UI variants. */
  readonly paths?: Readonly<Record<string, string>>;
  /** Where the copies are (relative to the repository root). */
  readonly directory: string;
  /** The copied files' names in `directory`. */
  readonly files: readonly string[];
  readonly license: string;
  readonly use: string;
  /** The upstream LICENSE at `commit`, verbatim. */
  readonly licenseFile: string;
  readonly licenseText: string;
}

const AI_ELEMENTS_LICENSE = "Copyright 2023 Vercel, Inc.\n\nLicensed under the Apache License, Version 2.0 (the \"License\");\nyou may not use this file except in compliance with the License.\nYou may obtain a copy of the License at\n\n    http://www.apache.org/licenses/LICENSE-2.0\n\nUnless required by applicable law or agreed to in writing, software\ndistributed under the License is distributed on an \"AS IS\" BASIS,\nWITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.\nSee the License for the specific language governing permissions and\nlimitations under the License.";
const SHADCN_UI_LICENSE = "MIT License\n\nCopyright (c) 2023 shadcn\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.";

export const VENDORED_SOURCES: readonly VendoredSource[] = [
  {
    name: 'AI Elements',
    repository: 'https://github.com/vercel/ai-elements',
    commit: 'ca8be600bfd01b3131f9bf6134b51602a71f4374',
    path: 'packages/elements/src',
    directory: 'apps/desktop/src/renderer/components/ai-elements',
    files: ['attachments.tsx', 'code-block.tsx', 'confirmation.tsx', 'context.tsx', 'message.tsx', 'prompt-input.tsx', 'queue.tsx', 'suggestion.tsx', 'tool.tsx'],
    license: 'Apache-2.0',
    use: 'The agent panel: its messages, tool trace, approval, message box and result cards. Copied and modified (each file’s header says how).',
    licenseFile: 'LICENSE',
    licenseText: AI_ELEMENTS_LICENSE,
  },
  {
    name: 'shadcn/ui',
    repository: 'https://github.com/shadcn-ui/ui',
    commit: 'c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7',
    path: 'apps/v4/registry/new-york-v4/ui',
    directory: 'apps/desktop/src/renderer/components/ui',
    paths: { 'collapsible.tsx': 'apps/v4/registry/bases/base/ui', 'dropdown-menu.tsx': 'apps/v4/registry/bases/base/ui', 'popover.tsx': 'apps/v4/registry/bases/base/ui' },
    files: ['badge.tsx', 'button.tsx', 'card.tsx', 'collapsible.tsx', 'dropdown-menu.tsx', 'input-group.tsx', 'item.tsx', 'popover.tsx'],
    license: 'MIT',
    use: 'The agent panel: the controls the AI Elements components are built on (button, badge, card, item, input group, and the Base UI variants of the menu, popover and collapsible). Copied and modified (each file’s header says how).',
    licenseFile: 'LICENSE.md',
    licenseText: SHADCN_UI_LICENSE,
  },
];

/** The directory of package `name` as Node would find it from `from` (walking up `node_modules`). */
export function packageDir(name: string, from: string, root: string = ROOT): string {
  for (let dir = path.resolve(root, from); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (path.dirname(dir) === dir) throw new Error(`third-party notices: ${name} is not installed (from ${from})`);
  }
}

/**
 * A repository URL as a plain https address (`git+https://…/x.git` → `https://…/x`; npm's GitHub
 * shorthand `owner/repo` or `github:owner/repo` → `https://github.com/owner/repo`).
 */
function plainRepository(repository: unknown): string | null {
  const url = typeof repository === 'string' ? repository : typeof repository === 'object' && repository !== null ? (repository as { url?: unknown }).url : null;
  if (typeof url !== 'string') return null;
  const shorthand = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(url);
  if (shorthand) return `https://github.com/${shorthand[1]}`;
  return url.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/\.git$/, '');
}

/** The npm registry tarball of `name@version` (the exact source frost bundles). */
export function tarballUrl(name: string, version: string): string {
  const base = name.startsWith('@') ? name.slice(name.indexOf('/') + 1) : name;
  return `https://registry.npmjs.org/${name}/-/${base}-${version}.tgz`;
}

const RULE = '='.repeat(100);

/** The notices file's text: deterministic (no dates), from the installed packages. */
export function buildThirdPartyNotices(packages: readonly NoticePackage[] = NOTICE_PACKAGES, root: string = ROOT, vendored: readonly VendoredSource[] = VENDORED_SOURCES): string {
  const parts: string[] = [
    'THIRD-PARTY NOTICES',
    '',
    'frost includes the open-source software listed below. Each package is distributed under its own',
    'license, reproduced here from the package as installed. Electron and Chromium ship their own',
    'license files beside the app (LICENSE, LICENSES.chromium.html).',
    '',
  ];
  for (const pkg of packages) {
    const dir = packageDir(pkg.name, pkg.from, root);
    const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { version: string; license?: string; repository?: unknown; homepage?: string };
    const license = manifest.license ?? 'UNKNOWN';
    const source = plainRepository(manifest.repository) ?? manifest.homepage ?? null;
    parts.push(RULE, `${pkg.name} ${manifest.version}`, RULE, `License: ${license}`, `Used for: ${pkg.use}`, `Package source: ${tarballUrl(pkg.name, manifest.version)}`);
    if (source) parts.push(`Repository: ${source}`);
    if (license === 'MPL-2.0') {
      parts.push(
        '',
        `${pkg.name} is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL`,
        'was not distributed with this file, you can obtain one at https://mozilla.org/MPL/2.0/.',
        `frost uses ${pkg.name} unmodified, as published. Its source code form is available from the package`,
        'source and repository above.',
      );
    }
    const files = readdirSync(dir)
      .filter((file) => /^(licen[cs]e|notice|copying)/i.test(file))
      .sort();
    if (files.length === 0 && pkg.license) {
      parts.push('', `---- LICENSE (from ${pkg.license.source}: the package ships no license file) ----`, '', pkg.license.text.replace(/\r\n/g, '\n').trimEnd());
    } else if (files.length === 0) {
      parts.push('', `The package ships no license file. Its package.json declares ${license}${license === 'Apache-2.0' ? '; the license’s full text is given in the web-vitals section above (its terms and conditions, up to "END OF TERMS AND CONDITIONS")' : ''}.`);
    }
    for (const file of files) parts.push('', `---- ${file} ----`, '', readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n').trimEnd());
    if (pkg.notices) {
      const text = readFileSync(path.join(root, 'apps/desktop', pkg.notices.file), 'utf8');
      parts.push('', `---- ${path.basename(pkg.notices.file)} (from ${pkg.notices.source}: the package ships no copy) ----`, '', text.replace(/\r\n/g, '\n').trimEnd());
    }
    parts.push('');
  }
  for (const source of vendored) {
    parts.push(
      RULE,
      `${source.name} (source files copied into frost)`,
      RULE,
      `License: ${source.license}`,
      `Used for: ${source.use}`,
      `Source: ${source.repository}/tree/${source.commit}/${source.path}`,
      ...[...new Set(Object.values(source.paths ?? {}))].map((folder) => `Also from: ${source.repository}/tree/${source.commit}/${folder} (${source.files.filter((file) => source.paths?.[file] === folder).join(', ')})`),
      `Files: ${source.files.map((file) => `${source.directory}/${file}`).join(', ')}`,
    );
    if (source.license === 'Apache-2.0') parts.push('', 'The license’s full text is given in the web-vitals section above (its terms and conditions, up to "END OF TERMS AND CONDITIONS").');
    parts.push('', `---- ${source.licenseFile} (from ${source.repository}/blob/${source.commit}/${source.licenseFile}) ----`, '', source.licenseText.replace(/\r\n/g, '\n').trimEnd(), '');
  }
  return `${parts.join('\n')}\n`;
}

/** Writes the notices file beside this script. */
export function writeThirdPartyNotices(file: string = path.join(ROOT, 'apps/desktop', NOTICES_FILE)): void {
  writeFileSync(file, buildThirdPartyNotices());
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) writeThirdPartyNotices();
