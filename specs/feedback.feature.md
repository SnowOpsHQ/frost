# Feature: Review feedback in Frost before posting a GitHub issue

Design: `docs/design/feedback.md`. Contract: `feedback.spec.ts`, `feedback.schema.ts`, `help.spec.ts`.

- **feedback-entry-and-draft** — The Status Bar's Feedback action, Help → Send Feedback…
  and the Command Palette open the Feedback sheet. Help → Report an Issue and its palette
  action start a bug report. An existing draft takes precedence. The sheet follows the
  Help sheets' exclusion and Esc rules and focuses the message on open. Closing the sheet
  or navigating away keeps the draft in this window's memory only. A confirmed discard
  clears text, screenshot and app details. The controls fit a 320px Page Column.
- **feedback-public-notice-first** (renderer `feedback-view.test.ts`) — The form opens with where the
  message goes: a public GitHub issue, reviewed first, never posted by frost. The message field, which
  takes focus, is described by that line. Then the type, three radio choices each with a line on when to
  use it; the arrow keys move between them without leaving the group. Then the message, then one list of
  optional additions: screenshot, the type's detail, and app details with exactly the text that would be
  included beside its switch. Review draft closes the form, and says what it waits for while it can't be
  pressed. The type is chosen in the form, not in the review.
- **status-bar-fits-the-narrowest-window** — In a narrow window the Status Bar's groups fold to
  icons and values (`browser-chrome.feature.md`, The status bar), Feedback too. Every group stays whole
  inside the window, none over another, and the Render Chip takes what is left.
- **feedback-focus-stays** — Discard draft and Keep editing take each other's place and focus;
  removing the screenshot moves focus to Add screenshot. While an image is read, buttons stay
  focusable but do nothing. Focus never falls out of the sheet, and writing never moves it.
- **feedback-review-before-open** — General, Bug report and Feature request have specific
  prompts and optional detail fields. Clearing a detail leaves it open for editing.
  Only a nonblank message is required. Switching type
  keeps the message and uses only that type's detail. App details (version, OS and CPU
  architecture) are previewed, off by default. Never add the page URL, logs, identifiers,
  account, history or telemetry. Review draft (also Mod+Enter in the message) stays local.
  It shows the public destination, editable suggested title and exact plain-text Markdown
  body. Edit returns to the form. Only Open in GitHub hands off the draft. Never post it,
  claim it was posted, or erase it on handoff or error.
- **feedback-clipboard-and-length** — A user can pick or paste one PNG, JPEG or WebP.
  Re-encode to a bounded PNG locally, preview and allow removal. Disclose clipboard changes
  before opening GitHub. Copy the image for pasting, never put it in the URL. For long
  URLs, send only the title and copy the full body. The renderer omits the image and main
  ignores it on this path. Copy body and Copy screenshot work separately without opening
  GitHub. A failed copy or open leaves the draft for retry.
- **feedback-gesture-and-destination** — Main requires a live one-use gesture in the
  requesting window for every handoff or copy. Only main opens the fixed HTTPS new issue
  path via the external-open policy. Only title and body can become query parameters.
  Explain browser history before opening. No direct network request or disk storage.
  A missing gesture, invalid image to copy or failed clipboard write prevents launch.
- **feedback-opener-waits-for-the-guarded-browser-launch** — Report a successful handoff
  only after the system accepts the external open. Never log the target URL or expose
  browser error details.
- **help-router-feedback** — Both procedures require `enforceSender` first. Strict bounded
  inputs and outputs. Refuse paths, destination overrides, invalid operations, blank text,
  multi-line titles and oversized images. Recheck PNG bytes and dimensions before decode.

- **feedback-compact-writing** (Electron) — At 664 × 540 with the SEO Sheet
  open, show the public destination and review notice, all three type
  choices with their hints, and the whole focused empty message field
  together, with at least three lines of writing space. The field grows
  with a longer draft. Switching types keeps the draft and the labels legible.
