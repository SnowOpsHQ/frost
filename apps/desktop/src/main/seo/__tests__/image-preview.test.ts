// specs/workspace-feedback.feature.md — preview-boundary
import { expect, test, vi } from 'vitest';
import { PREVIEW_LIMITS as limits } from '@app/specs/seo-snapshot.spec';
import { createBoundedFetcher, type Hop } from '../fetcher';
import { createImagePreview } from '../image-preview';

const page = 'https://example.com/';
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const fixture = (data = png, status = 200) => {
  const hop = vi.fn<Hop>(async () => ({
    kind: 'response', status, headers: { 'content-type': 'image/png' },
    body: (async function* () { yield data; })(), cancel: () => {},
  }));
  return { hop, load: createImagePreview(createBoundedFetcher({ hop, limits: { perOriginIntervalMs: 0 } })) };
};

test('preview-boundary limits requests and deduplicates identical assets within a document', async () => {
  const { hop, load } = fixture();
  const request = () => load(page, page + 'thumb', false, '1:1');
  const url = 'data:image/png;base64,' + png.toString('base64');
  expect(await Promise.all([request(), request()])).toEqual([url, url]);
  expect(await request()).toBe(url);
  expect(hop).toHaveBeenCalledTimes(1);
  await load(page, page + 'thumb', false, '1:2');
  expect(hop).toHaveBeenCalledTimes(2);
});

test('preview-boundary refuses private hosts, credentials, non-web schemes and disguised markup', async () => {
  const { hop, load } = fixture();
  for (const url of ['http://127.0.0.1/x', 'https://u:p@example.org/x', 'file:///x', 'javascript:alert(1)', 'data:image/svg+xml,<svg/>']) {
    expect(await load(page, url, false, '1:1')).toBeNull();
  }
  expect(hop).not.toHaveBeenCalled();
  expect(await fixture(Buffer.from('<svg onload="alert(1)">')).load(page, page, false, '1:1')).toBeNull();
  expect(await fixture(png, 404).load(page, page, false, '1:1')).toBeNull();
  expect(await fixture(Buffer.concat([png, Buffer.alloc(limits.iconBytes)])).load(page, page, true, '1:1')).toBeNull();
});
