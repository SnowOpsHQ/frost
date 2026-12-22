// @vitest-environment jsdom
// Spec: specs/feedback.spec.ts (FEEDBACK_TYPES)
// Acceptance: specs/feedback.feature.md (feedback-public-notice-first, feedback-review-before-open, feedback-focus-stays)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FEEDBACK_TYPES } from '@app/specs/feedback.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const INFO = 'Frost 1.0.0 · Linux · x64';
const never = () => new Promise<never>(() => undefined);
const feedback = vi.fn(async () => 'opened');
const IMAGE = 'data:image/png;base64,eA==';
const preview = vi.fn(async () => IMAGE);
vi.mock('../ipc', () => ({
  ipc: {
    help: { watch: { query: never }, feedbackInfo: { query: async () => INFO }, feedback: { mutate: feedback } },
    gsc: { watch: { query: never } },
    account: { watch: { query: never }, settingsWatch: { query: never } },
  },
  actions: { focusPage: async () => false, listProjects: async () => [] },
}));
vi.mock('../feedback', async (original) => ({ ...(await original<typeof import('../feedback')>()), screenshotPreview: () => preview() }));

const { FeedbackSheet } = await import('../components/FeedbackView');
const { requestHelpSheet } = await import('../help-palette');

let host: HTMLElement;
let root: Root;
beforeEach(async () => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(createElement(FeedbackSheet, { tab: { id: 1, documentSeq: 1, loading: false }, historySeq: undefined, onOpen: () => undefined })));
  await act(async () => void requestHelpSheet('feedback'));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const message = () => host.querySelector<HTMLTextAreaElement>('#feedback-message')!;
const button = (name: string) => [...host.querySelectorAll('button')].find((el) => el.textContent!.startsWith(name));
const radio = (type: string) => host.querySelector<HTMLInputElement>(`input[type="radio"][value="${type}"]`)!;
const detail = () => host.querySelector<HTMLTextAreaElement>('#feedback-detail');
const appDetails = () => host.querySelector('[role="switch"]')!;
function type(field: HTMLTextAreaElement, text: string): void {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

test('feedback-public-notice-first', () => {
  // What happens to the message comes before every field, and describes the one that takes focus.
  const notice = host.querySelector('#feedback-public')!;
  expect(notice.textContent).toBe('This becomes a public issue on GitHub. You review the draft first, and nothing is posted from frost.');
  for (const field of host.querySelectorAll('.feedback :is(input, textarea, button)')) expect(notice.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(document.activeElement).toBe(message());
  expect(message().getAttribute('aria-describedby')).toBe('feedback-public');
  // Each type says when to use it. Choosing one with the keyboard keeps focus in the group.
  const group = host.querySelector('[role="radiogroup"]')!;
  for (const [id, choice] of Object.entries(FEEDBACK_TYPES)) expect(radio(id).closest('label')!.textContent).toBe(choice.label + choice.when);
  expect(radio('general').checked).toBe(true);
  radio('bug').focus();
  act(() => radio('bug').click());
  expect(radio('bug').checked).toBe(true);
  expect(group.contains(document.activeElement)).toBe(true);
  // App details: off, and exactly what would be included beside the switch.
  expect(appDetails().getAttribute('aria-checked')).toBe('false');
  expect(appDetails().closest('li')!.textContent).toContain(INFO);
  // The primary action comes last, and says what it waits for.
  expect([...host.querySelectorAll('.feedback button')].at(-1)).toBe(button('Review draft'));
  expect(button('Review draft')!.disabled).toBe(true);
  expect(host.textContent).toContain('Write a message to review it');
  type(message(), 'It broke');
  expect(button('Review draft')!.disabled).toBe(false);
  expect(host.textContent).not.toContain('Write a message to review it');
});

test('feedback-review-before-open', async () => {
  type(message(), 'It broke');
  act(() => radio('bug').click());
  act(() => button(FEEDBACK_TYPES.bug.addDetail)!.click());
  expect(document.activeElement).toBe(detail());
  type(detail()!, 'Step one');
  // Cleared, it stays open for editing.
  type(detail()!, '');
  expect(detail()).not.toBeNull();
  type(detail()!, 'Step one');
  act(() => button('Review draft')!.click());
  const body = () => host.querySelector('[data-testid="feedback-body"]')!.textContent;
  expect(body()).toBe('It broke\n\n### Steps to reproduce\n\nStep one');
  act(() => button('Edit feedback')!.click());
  expect(document.activeElement).toBe(message());
  expect(detail()!.value).toBe('Step one');
  // Another type uses only its own detail; this one's is kept.
  act(() => radio('general').click());
  expect(detail()).toBeNull();
  act(() => appDetails().dispatchEvent(new MouseEvent('click', { bubbles: true })));
  act(() => button('Review draft')!.click());
  expect(body()).toBe(`It broke\n\n### App details\n\n${INFO}`);
  expect(feedback).not.toHaveBeenCalled();
});

test('feedback-focus-stays', async () => {
  // A button that goes away hands focus on, so Esc still reaches the sheet.
  type(message(), 'It broke');
  button('Discard draft')!.focus();
  act(() => button('Discard draft')!.click());
  expect(document.activeElement).toBe(button('Keep editing'));
  act(() => button('Keep editing')!.click());
  expect(document.activeElement).toBe(button('Discard draft'));
  act(() => button('Discard draft')!.click());
  act(() => button('Discard')!.click());
  expect(document.activeElement).toBe(message());
  // Written again, the field keeps focus as Discard draft comes back.
  type(message(), 'Again');
  expect(document.activeElement).toBe(message());
  const picker = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['x'], 'shot.png', { type: 'image/png' })] });
  await act(async () => void picker.dispatchEvent(new Event('change', { bubbles: true })));
  button('Remove')!.focus();
  act(() => button('Remove')!.click());
  expect(document.activeElement).toBe(button('Add screenshot'));
  // Emptied by hand, the draft forgets the question: writing again never moves focus to its buttons.
  for (const answer of ['Discard draft', 'Keep editing']) {
    type(message(), 'Once');
    act(() => button('Discard draft')!.click());
    if (answer === 'Keep editing') act(() => button(answer)!.click());
    message().focus();
    type(message(), '');
    type(message(), 'T');
    expect(document.activeElement).toBe(message());
    expect(button('Discard draft')).toBeDefined();
    type(message(), '');
  }
  // While an image is read, nothing that may have focus is disabled: that would drop it.
  type(message(), 'Once');
  let read!: (image: string) => void;
  preview.mockReturnValueOnce(new Promise((resolve) => { read = resolve; }));
  await act(async () => void picker.dispatchEvent(new Event('change', { bubbles: true })));
  const open = vi.spyOn(picker, 'click');
  for (const name of ['Reading image…', 'Review draft']) {
    expect(button(name)!.disabled).toBe(false);
    expect(button(name)!.getAttribute('aria-disabled')).toBe('true');
    act(() => button(name)!.click());
  }
  expect(open).not.toHaveBeenCalled();
  expect(host.querySelector('.feedback-review')).toBeNull();
  await act(async () => read(IMAGE));
  expect(button('Replace screenshot')!.hasAttribute('aria-disabled')).toBe(false);
  act(() => button('Review draft')!.click());
  expect(host.querySelector('.feedback-review')).not.toBeNull();
});
