// @vitest-environment jsdom
// Spec: specs/seo-sidebar.spec.ts (AUDIT_READ_GRACE_MS) · Acceptance: specs/seo-sidebar.feature.md (Renderer helpers)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SeoAuditResponse } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import { AUDIT_READ_GRACE_MS } from '@app/specs/seo-sidebar.spec';
import type { SeoAuditView } from '../hooks/useSeoAudit';

const read = vi.hoisted(() => vi.fn<(input: { tabId: number }) => Promise<SeoAuditResponse>>());
vi.mock('../ipc', () => ({ ipc: { seo: { getAudit: { query: read } } } }));
const { useSeoAudit } = await import('../hooks/useSeoAudit');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_ = 'https://a.example/';
const ready = (documentSeq: number) => ({ status: 'ready', url: URL_, documentSeq, audit: { url: URL_, takenAt: documentSeq } }) as unknown as SeoAuditResponse;
const tab = (over: Partial<TabState>) => ({ id: 1, url: URL_, auditVersion: 1, documentSeq: 1, error: null, crashed: false, ...over }) as TabState;

let root: Root;
let view: SeoAuditView;
function Probe({ of }: { readonly of: TabState }) {
  view = useSeoAudit(of);
  return null;
}
const show = (of: TabState) => act(async () => root.render(createElement(Probe, { of })));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const statuses = () => [view.shown?.status, view.current?.status];

beforeEach(() => {
  vi.useFakeTimers();
  read.mockReset();
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe('use-seo-audit', () => {
  test('a-late-audit-read-shows-no-old-audit: a slow read', async () => {
    read.mockResolvedValueOnce(ready(1));
    await show(tab({}));
    expect(statuses()).toEqual(['ready', 'ready']);
    // The same document, audited again: the read hangs. What may be copied is unknown at once; the panels
    // keep their place for a moment, not for good.
    let answer!: (response: SeoAuditResponse) => void;
    read.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await show(tab({ auditVersion: 2 }));
    expect(statuses()).toEqual(['ready', 'pending']);
    await pass(AUDIT_READ_GRACE_MS);
    expect(statuses()).toEqual(['pending', 'pending']);
    await act(async () => answer(ready(1)));
    expect(statuses()).toEqual(['ready', 'ready']);
  });

  test('a-late-audit-read-shows-no-old-audit: a failed read', async () => {
    read.mockResolvedValueOnce(ready(1));
    await show(tab({}));
    read.mockRejectedValueOnce(new Error('masked'));
    await show(tab({ auditVersion: 2 }));
    expect(statuses()).toEqual(['pending', 'pending']);
    // Asked again by itself.
    read.mockResolvedValueOnce(ready(1));
    await pass(AUDIT_READ_GRACE_MS);
    expect(statuses()).toEqual(['ready', 'ready']);
    expect(read).toHaveBeenCalledTimes(3);
  });

  test('a-reload-is-not-shown-until-audited', async () => {
    read.mockResolvedValue(ready(1));
    await show(tab({}));
    // Reloaded: neither the panels nor the palette have the last document's audit, whatever main still answers.
    await show(tab({ documentSeq: 2 }));
    expect(statuses()).toEqual(['pending', 'pending']);
    await show(tab({ auditVersion: 2, documentSeq: 2 }));
    expect(statuses()).toEqual(['pending', 'pending']);
    read.mockResolvedValue(ready(2));
    await show(tab({ auditVersion: 3, documentSeq: 2 }));
    expect(statuses()).toEqual(['ready', 'ready']);
  });
});
