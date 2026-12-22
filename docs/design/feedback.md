# Feedback in Frost

The Status Bar's Feedback button, Help → Send Feedback… and the Command Palette open one
Feedback sheet. It uses the same Page Column, heading, close control and return path as
Keyboard Shortcuts. A user can type immediately. General feedback, a bug report and a
feature request need only a message. The prompt changes with the choice. A bug reporter
can add steps to reproduce without filling out a questionnaire. Esc leaves a draft in
the window so the user can return to the page, reproduce a bug and pick up where they left off.

Use the Help sheet's white or dark surface and Geist type. Set a single column that opens
with where the message goes (a public GitHub issue), then three radio choices, a roomy
message field, a list of optional additions, and one primary action. Use existing focus,
accent, text and elevation tokens. Let controls wrap or stack at the Page Column minimum.
Show the destination and the specific information that will be shared. Do not collect a
URL, logs, a screenshot or an account identity on open. The separate Export Diagnostics
workflow stays local.

## GitHub draft

Help → Report an Issue opens the same composer on Bug report. Use a single window-local
draft. Keep the user's words if they switch type. The optional follow-up asks for steps,
a use case or an example. One picked or pasted screenshot can be previewed and removed.
Offer the exact app version, platform and architecture as an unchecked option.

Review draft builds a short editable title and shows the exact Markdown body as plain
text in Frost. The user can edit, copy, or continue. Explain that GitHub issues are public
when posted and that text in a GitHub URL can stay in browser history. The destination
is always the new issue form for SnowOpsHQ/frost. Use the title and body query parameters
documented in [GitHub's issue creation guide](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue#creating-an-issue-from-a-url-query).
Long drafts need a clipboard fallback. An image goes through the clipboard for the user
to paste on GitHub. Explain any clipboard change before opening the form. Only the user
can post the issue there. Frost has no feedback server, credentials or upload step.
