// @vitest-environment jsdom
// Spec: specs/agent-panel.spec.ts (AGENT_CHAT_TEST_IDS, AGENT_MARKDOWN_IMAGE_LABEL)
// Acceptance: specs/agent-panel.feature.md (Inert text; Markdown: markdown-draws-the-allowlist, markdown-html-is-text,
// markdown-image-is-never-loaded, markdown-only-http-links, markdown-nesting-is-bounded, markdown-streams)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGENT_CHAT_TEST_IDS, AGENT_MARKDOWN_IMAGE_LABEL } from '@app/specs/agent-panel.spec';

const opened = vi.hoisted(() => ({ openBackgroundTab: vi.fn(async (..._args: unknown[]) => 7) }));
vi.mock('../ipc', () => ({ actions: opened }));

const { Markdown, MARKDOWN_MAX_DEPTH, linkTarget, tooDeep } = await import('../components/agent/markdown');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const draw = (text: string, trailer: ReturnType<typeof createElement> | null = null) => act(() => root.render(createElement(Markdown, { text, trailer })));
const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string) => host.querySelector<HTMLElement>(selector);

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  opened.openBackgroundTab.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('agent markdown', () => {
  test('markdown-draws-the-allowlist', () => {
    draw(
      [
        '# Title',
        '###### Small',
        '',
        'Some **bold**, *em*, ~~gone~~ and `code`.  ',
        'After a break.',
        '',
        '- one',
        '- [x] done',
        '- [ ] not yet',
        '',
        '3. three',
        '4. four',
        '',
        '> quoted',
        '',
        '---',
        '',
        '```js',
        'let a = 1;',
        '```',
        '',
        '| a | b |',
        '| - | - |',
        '| 1 | 2 |',
        '',
        'See https://example.com/x and [docs](https://example.com/docs).',
      ].join('\n'),
    );
    const md = host.querySelector(`[data-testid="${AGENT_CHAT_TEST_IDS.markdown}"]`)!;
    expect(one('h1')!.textContent).toBe('Title');
    expect(one('h6')!.textContent).toBe('Small');
    // One heading style for every level.
    expect(one('h1')!.className).toBe(one('h6')!.className);
    expect(one('strong')!.textContent).toBe('bold');
    expect(one('em')!.textContent).toBe('em');
    expect(one('del')!.textContent).toBe('gone');
    expect(all('p code').map((el) => el.textContent)).toEqual(['code']);
    expect(one('br')).not.toBeNull();
    expect(all('ul > li').map((li) => li.textContent)).toEqual(['one', 'done', 'not yet']);
    const boxes = all('ul input[type="checkbox"]') as HTMLInputElement[];
    expect(boxes.map((box) => [box.checked, box.disabled])).toEqual([
      [true, true],
      [false, true],
    ]);
    expect(one('ol')!.getAttribute('start')).toBe('3');
    expect(all('ol > li').map((li) => li.textContent)).toEqual(['three', 'four']);
    expect(one('blockquote')!.textContent).toBe('quoted');
    expect(one('hr')).not.toBeNull();
    // A code block is a plain CodeBlock: its language as the caption, the code as text.
    const block = one('[data-slot="code-block"]')!;
    expect(block.querySelector('pre')!.textContent).toBe('let a = 1;');
    expect(block.textContent).toContain('js');
    expect(all('th').map((el) => el.textContent)).toEqual(['a', 'b']);
    expect(all('td').map((el) => el.textContent)).toEqual(['1', '2']);
    expect(all(`[data-testid="${AGENT_CHAT_TEST_IDS.link}"]`).map((a) => a.getAttribute('href'))).toEqual(['https://example.com/x', 'https://example.com/docs']);
    // Nothing was set as HTML: no element the allowlist does not make.
    expect(md.querySelector('img, script, iframe, style, object, embed, svg, video, audio, source, form')).toBeNull();
  });

  test('markdown-html-is-text', () => {
    const markup = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=2</script>';
    draw(`Before\n\n${markup}\n\nInline <b>bold</b> too.`);
    expect(host.textContent).toContain(markup);
    expect(host.textContent).toContain('<b>bold</b>');
    expect(host.querySelector('img, script, b')).toBeNull();
    expect((window as { __pwned?: number }).__pwned).toBeUndefined();
  });

  test('markdown-image-is-never-loaded', () => {
    draw('![a chart](https://track.example/p.png?d=secret)\n\n![ref][pic]\n\n[pic]: https://cdn.example/r.png\n\n![local](file:///etc/passwd)');
    expect(host.querySelector('img, picture, source')).toBeNull();
    const images = all(`[data-testid="${AGENT_CHAT_TEST_IDS.image}"]`);
    expect(images.map((a) => [a.tagName, a.getAttribute('href'), a.textContent])).toEqual([
      ['A', 'https://track.example/p.png?d=secret', `${AGENT_MARKDOWN_IMAGE_LABEL}: a chart`],
      ['A', 'https://cdn.example/r.png', `${AGENT_MARKDOWN_IMAGE_LABEL}: ref`],
    ]);
    // An image with another scheme is text, and no link.
    expect(host.textContent).toContain(`${AGENT_MARKDOWN_IMAGE_LABEL}: local`);
    expect(host.querySelector('a[href^="file:"]')).toBeNull();
  });

  test('markdown-only-http-links', () => {
    draw(
      [
        '[run](javascript:alert(1)) [data](data:text/html,hi) [file](file:///etc/hosts) [rel](/relative) [ftp](ftp://x.example/)',
        '',
        '[ok](https://example.com/a "A title") <http://example.org/b>',
        '',
        '[def]: https://example.com/c',
      ].join('\n'),
    );
    const links = all('a');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.com/a', 'http://example.org/b']);
    for (const text of ['run', 'data', 'file', 'rel', 'ftp']) expect(host.textContent).toContain(text);
    // The definition is drawn as text, as written.
    expect(host.textContent).toContain('[def]: https://example.com/c');
    const link = links[0]!;
    expect(link.getAttribute('title')).toBe('https://example.com/a');
    // A click, a modified click and a middle click each ask main for a new tab; none navigates.
    for (const init of [{}, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init });
      act(() => void link.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(true);
    }
    const middle = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 });
    act(() => void link.dispatchEvent(middle));
    expect(middle.defaultPrevented).toBe(true);
    expect(opened.openBackgroundTab).toHaveBeenCalledTimes(5);
    expect(opened.openBackgroundTab).toHaveBeenCalledWith('https://example.com/a');
    // A right click (or a side button) opens nothing.
    for (const button of [2, 3, 4]) {
      const aux = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button });
      act(() => void link.dispatchEvent(aux));
      expect(aux.defaultPrevented, String(button)).toBe(false);
    }
    expect(opened.openBackgroundTab).toHaveBeenCalledTimes(5);
    // The link is the normalised URL: any scheme case, punycode host, encoded path.
    expect(linkTarget('https://example.com')).toBe('https://example.com/');
    expect(linkTarget('HTTPS://Example.COM/a')).toBe('https://example.com/a');
    expect(linkTarget('https://exämple.com/ü')).toBe('https://xn--exmple-cua.com/%C3%BC');
    for (const url of [
      'javascript:alert(1)',
      'data:,x',
      'file:///x',
      '/x',
      '//example.com/x',
      'mailto:a@b.c',
      'https://',
      ' https://example.com',
      'https:///evil.com',
      'https://good.com/\u202eevil',
      'https://ex\tample.com/',
      'https://example.com/\nfoo',
      'https://example.com\\evil.com',
      'https://exa mple.com/',
    ])
      expect(linkTarget(url), JSON.stringify(url)).toBeNull();
    // Entity-encoded tricks are decoded by the parser first, then refused the same way.
    draw('[a](&#106;avascript:alert(1)) [b](java&#x09;script:alert(1)) [c](https://good.com/&#x202e;evil) [d](https:///evil.com)');
    expect(host.querySelector('a')).toBeNull();
    // An image inside a link is the link's words: one link, to the link's destination.
    draw('[![chart](https://img.example/a.png)](https://dest.example/page)');
    expect(all('a').map((a) => a.getAttribute('href'))).toEqual(['https://dest.example/page']);
    expect(one('a')!.textContent).toBe(`${AGENT_MARKDOWN_IMAGE_LABEL}: chart`);
    expect(host.querySelector('a a')).toBeNull();
  });

  test('markdown-nesting-is-bounded', () => {
    // Deep quotes and deep lists, on one line or by indentation: plain text, never parsed.
    for (const text of [
      '>'.repeat(8000) + ' x',
      '* '.repeat(3000) + 'x',
      '> '.repeat(MARKDOWN_MAX_DEPTH + 1) + 'x',
      ' '.repeat(MARKDOWN_MAX_DEPTH * 4 + 1) + '- x',
      // Markers indented four or more columns under a list item still nest.
      '- a\n  - b\n    ' + '+ '.repeat(3000) + 'x',
      '1.  a\n    ' + '> '.repeat(3000) + 'x',
      '- a\n\t' + '- '.repeat(MARKDOWN_MAX_DEPTH + 1) + 'x',
      // A lone carriage return ends a line.
      'a\r' + '>'.repeat(8000) + ' x',
      'a\r' + '* '.repeat(3000) + 'x',
      // A marker past 128 columns, tabs counting to the next stop.
      '\t'.repeat(MARKDOWN_MAX_DEPTH + 1) + '- x',
    ]) {
      expect(tooDeep(text), text.slice(0, 20)).toBe(true);
      const started = performance.now();
      draw(text);
      expect(performance.now() - started).toBeLessThan(500);
      expect(one(`[data-testid="${AGENT_CHAT_TEST_IDS.markdown}"]`)!.dataset['plain']).toBe('true');
      expect(host.textContent).toBe(text);
      expect(host.querySelector('blockquote, ul, ol')).toBeNull();
    }
    // At the bound, it is still Markdown.
    const atBound = '> '.repeat(MARKDOWN_MAX_DEPTH) + 'x';
    expect(tooDeep(atBound)).toBe(false);
    draw(atBound);
    expect(all('blockquote')).toHaveLength(MARKDOWN_MAX_DEPTH);
    // Deep inline nesting draws (past the bound as its source), and never throws.
    draw('*'.repeat(400) + 'a' + '*'.repeat(400));
    expect(host.textContent).toContain('a');
    // Deep markers inside a fenced code block are code: the reply is still drawn as Markdown.
    const deep = '> '.repeat(MARKDOWN_MAX_DEPTH + 8) + 'x';
    for (const fenced of ['```text\n' + deep + '\n```\n\nAfter.', '~~~~\n' + deep + '\n~~~\n~~~~\n\nAfter.']) {
      expect(tooDeep(fenced), fenced.slice(0, 8)).toBe(false);
      draw(fenced);
      expect(one(`[data-testid="${AGENT_CHAT_TEST_IDS.markdown}"]`)!.dataset['plain']).toBeUndefined();
      expect(one('[data-slot="code-block"]')!.textContent).toContain(deep);
    }
    // A fence on a list item's line is the item's: it ends with the list, so the lines after it still count.
    expect(tooDeep('- a\n  ```\nb\n' + deep)).toBe(true);
    // The parser's own cases: a list item's fence (indented), and a fence inside an HTML block.
    for (const text of [
      '- a\n  ```\n' + '>'.repeat(8000) + ' x',
      '1. a\n   ```\n' + '* '.repeat(3000) + 'x',
      '- a\n\n   ~~~\n' + '- '.repeat(3000) + 'x',
      '<div>\n```\n\n' + '* '.repeat(3000) + 'x',
      '<!--\n```\n-->\n' + '* '.repeat(3000) + 'x',
      '-\n  ```\na\n' + '* '.repeat(3000) + 'x',
      // Empty list items, each a tab deeper (their markers end the line).
      Array.from({ length: 400 }, (_, i) => '\t'.repeat(i) + '-').join('\n'),
      // GFM footnote definitions nest too.
      '[^a]: - '.repeat(3000).slice(0, 32000) + 'x',
      '[^a]: '.repeat(5300) + 'x',
      '[^a]:'.repeat(6000) + 'x',
      '[^a]: ' + '* '.repeat(3000) + 'x',
      '[^a]:' + '>'.repeat(8000) + ' x',
      Array.from({ length: 600 }, (_, i) => '\t'.repeat(i) + '[^a]:').join('\n'),
      // A label with an escaped bracket is still a footnote's.
      '[^\\]]: - '.repeat(3500) + 'x',
      '[^a\\]]: '.repeat(4000) + 'x',
      '[^\\]]: ' + '>'.repeat(8000) + ' x',
      '[^\\]]: ' + '* '.repeat(3000) + 'x',
      Array.from({ length: 600 }, (_, i) => '\t'.repeat(i) + '[^\\]]:').join('\n'),
      // An escaped line separator in the label is still an escape.
      '[^\\\u2028]: '.repeat(5300) + 'x',
      // Indentation between markers counts, not only before the first.
      Array.from({ length: 400 }, (_, i) => '> ' + '\t'.repeat(i) + '-').join('\n'),
    ]) {
      expect(tooDeep(text), text.slice(0, 12)).toBe(true);
    }
    // Only spaces and tabs may follow a closing fence: after a no-break space the block is still open.
    expect(tooDeep('```\ncode\n```\u00a0\n' + deep)).toBe(false);
    expect(tooDeep('```\ncode\n``` \t\n' + deep)).toBe(true);
    // An ordinary footnote is still Markdown.
    expect(tooDeep('Text.[^1]\n\n[^1]: A footnote.')).toBe(false);
    expect(tooDeep('[^a\\b]: x')).toBe(false);
    // Deep indentation before ordinary text (code, say) is not nesting.
    expect(tooDeep(' '.repeat(MARKDOWN_MAX_DEPTH * 4 + 40) + 'const x = 1;')).toBe(false);
    // A backtick "fence" whose info has a backtick is not one, and a shorter or different fence does not close one.
    expect(tooDeep('``` a`b\n' + deep)).toBe(true);
    expect(tooDeep('````\n```\n~~~~\n' + deep + '\n````\n' + deep)).toBe(true);
  });

  test('markdown-tells-when-drawn', () => {
    const drawn = vi.fn();
    act(() => root.render(createElement(Markdown, { text: 'One', onDrawn: drawn })));
    expect(drawn).toHaveBeenCalledTimes(1);
    act(() => root.render(createElement(Markdown, { text: 'One more', onDrawn: drawn })));
    expect(drawn).toHaveBeenCalledTimes(2);
  });

  test('markdown-caret-ends-the-last-block', () => {
    const caret = createElement('span', { key: 'caret', 'data-caret': 'true' });
    draw('Fix these:\n\n- one\n- two', caret);
    expect(one('[data-caret]')!.parentElement!.textContent).toBe('two');
    expect(one('li:last-child [data-caret]')).not.toBeNull();
    // A reply that ends in a code block: the caret follows it.
    draw('```\ncode', caret);
    expect(one('[data-caret]')!.closest('[data-slot="code-block"]')).toBeNull();
    expect(one('[data-caret]')).not.toBeNull();
    // A last paragraph past the depth bound is drawn as its source: the caret still shows, after it.
    draw('> '.repeat(MARKDOWN_MAX_DEPTH) + 'x', caret);
    expect(all('[data-caret]')).toHaveLength(1);
  });

  test('markdown-streams', () => {
    // An unclosed fence is an open code block; the text after it is code.
    draw('Here:\n\n```ts\nconst a = 1;\nconst b');
    expect(one('[data-slot="code-block"] pre')!.textContent).toBe('const a = 1;\nconst b');
    // Footnotes are drawn as text, as written.
    draw('A claim.[^1]\n\n[^1]: The source.');
    expect(host.textContent).toContain('[^1]');
    expect(host.textContent).toContain('The source.');
    expect(host.querySelector('sup, section, a')).toBeNull();
    // Each delta is drawn afresh.
    draw('**bo');
    expect(host.textContent).toBe('**bo');
    draw('**bold**');
    expect(one('strong')!.textContent).toBe('bold');
  });
});

// specs/desktop-performance.feature.md (agent-stream-keeps-finished-markdown)
test('agent-stream-keeps-finished-markdown', () => {
  let checks = 0;
  const before = 'https://example.com/old';
  const after = 'https://example.com/new';
  class CountedURL extends URL {
    constructor(input: string, base?: string | URL) {
      super(input, base);
      if (input === before || input === after) checks++;
    }
  }
  vi.stubGlobal('URL', CountedURL);
  try {
    const thread = (url: string, version: number) => act(() => root.render(createElement('div', null,
      createElement(Markdown, { text: `[Page](${url})` }),
      createElement(Markdown, { text: `Next reply ${version}` }),
    )));
    for (let step = 1; step <= 20; step++) thread(before, step);
    expect(host.textContent).toContain('Next reply 20');
    expect(checks).toBe(1);
    thread(after, 21);
    expect(checks).toBe(2);
    expect(one('a')!.getAttribute('href')).toBe(after);
    thread('javascript:alert(1)', 22);
    expect(one('a')).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
