// Acceptance: specs/feedback.feature.md (feedback-gesture-and-destination, feedback-clipboard-and-length)
import { expect, test, vi } from 'vitest';
import { FEEDBACK_LIMITS, FEEDBACK_PNG } from '@app/specs/feedback.spec';
import { HELP_URLS } from '@app/specs/help.spec';
import { fakePng } from '../../screenshots/__tests__/fakes';
import { handleFeedback } from '../feedback';

function ports() {
  return {
    consumeGesture: vi.fn(() => true),
    open: vi.fn(async (_url: string, _gesture: boolean) => true),
    copyText: vi.fn(async (_body: string) => undefined),
    copyImage: vi.fn(async (_png: Buffer) => true),
  };
}

const draft = { action: 'open', title: 'Test &assignees=someone', body: 'A ♥ #fragment?labels=bug\nhttps://example.org/\\' } as const;
const png = fakePng({ width: 1, height: 1, bitmap: Buffer.alloc(4) });
const image = FEEDBACK_PNG + png.toString('base64');

test('feedback-gesture-and-destination', async () => {
  const api = ports();
  api.consumeGesture.mockReturnValue(false);
  for (const input of [draft, { action: 'copy-body', body: 'hi' }, { action: 'copy-image', image }] as const) {
    expect(await handleFeedback(7, input, api)).toBe('needs-gesture');
  }
  expect(api.open).not.toHaveBeenCalled();
  expect(api.copyText).not.toHaveBeenCalled();
  expect(api.copyImage).not.toHaveBeenCalled();
  api.consumeGesture.mockClear().mockReturnValue(true);
  expect(await handleFeedback(7, draft, api)).toBe('opened');
  expect(api.consumeGesture).toHaveBeenCalledExactlyOnceWith(7);
  const url = new URL(api.open.mock.calls[0]![0]);
  expect(url.origin + url.pathname + url.hash).toBe(HELP_URLS.issue);
  expect([...url.searchParams]).toEqual([['title', draft.title], ['body', draft.body]]);
  expect(api.open).toHaveBeenCalledExactlyOnceWith(url.href, true);
  expect(api.copyText).not.toHaveBeenCalled();
  api.open.mockRejectedValueOnce(new Error('system browser failed'));
  expect(await handleFeedback(7, draft, api)).toBe('open-failed');
});

test('feedback-clipboard-and-length', async () => {
  const api = ports();
  expect(await handleFeedback(7, { action: 'copy-body', body: draft.body }, api)).toBe('copied');
  expect(api.copyText).toHaveBeenCalledExactlyOnceWith(draft.body);
  expect(await handleFeedback(7, { action: 'copy-image', image }, api)).toBe('copied');
  expect(api.copyImage).toHaveBeenCalledExactlyOnceWith(png);
  expect(api.open).not.toHaveBeenCalled();
  api.copyImage.mockClear();
  const huge = Buffer.from(png);
  huge.writeUInt32BE(FEEDBACK_LIMITS.imageSide + 1, 16);
  for (const invalid of [FEEDBACK_PNG + 'abc', FEEDBACK_PNG + huge.toString('base64')]) {
    expect(await handleFeedback(7, { ...draft, image: invalid }, api)).toBe('copy-failed');
  }
  expect(api.copyImage).not.toHaveBeenCalled();
  expect(api.open).not.toHaveBeenCalled();
  expect(await handleFeedback(7, { ...draft, image }, api)).toBe('opened');
  expect(api.copyImage).toHaveBeenCalledExactlyOnceWith(png);
  const short = new URL(api.open.mock.calls[0]![0]);
  expect([...short.searchParams.keys()]).toEqual(['title', 'body']);
  expect(short.searchParams.get('body')).toEqual(draft.body);
  api.open.mockClear();
  // Under the limit in characters but over once encoded.
  const long = { ...draft, body: '友'.repeat(600), image };
  api.copyText.mockRejectedValueOnce(new Error('clipboard unavailable'));
  expect(await handleFeedback(7, long, api)).toBe('copy-failed');
  expect(api.open).not.toHaveBeenCalled();
  expect(await handleFeedback(7, long, api)).toBe('opened');
  expect(api.copyText).toHaveBeenLastCalledWith(long.body);
  expect(api.copyImage).toHaveBeenCalledTimes(1);
  const url = new URL(api.open.mock.calls[0]![0]);
  expect([...url.searchParams]).toEqual([['title', draft.title]]);
  expect(url.href.length).toBeLessThanOrEqual(FEEDBACK_LIMITS.url);
});
