# Surface polish — implementation plan

57 surfaces were reviewed on 2026-12-22 and one design was chosen for each: 35 × C, 18 × B, 4 × A.
This plan turns those picks into pull requests. Surface names follow
[`SURFACES.md`](../ui-reference/SURFACES.md). Every PR is spec-first (`CONTRIBUTING.md`).

## Decisions (2026-12-22)

1. **Agent Panel header: B.** One header serves every agent view: the chat name as the title, with
   back arrows in the other views. Conversation, Chats, Skills and Site Grants were drawn with it.
   Rejected: C, one switch for This chat, Chats and Settings.
2. **One small view may float over the page**, for Find Bar C and Permission Prompt Bar C. This
   narrows the rejection in `command-palette.feature.md` (another `app://` WebContents and IPC
   sender to secure). It ships in its own PR with `sandbox`, a sender guard limited to find and
   permission procedures, and a security review. The Command Palette stays a band.
3. **Visibility keeps today's full notice.** It is the consent text shown before probes run, so the
   new layout doesn't shorten it.

## Pull requests

| PR | Surfaces and picks | New data or behaviour |
|---|---|---|
| 1 Brand mark | Start View and About show the glossy app icon | None |
| 2 Groundwork | Counted chips, card rows, status marks and the shared Help frame as app styles | Store the last audit summary (count, worst severity, time) per open tab and visited page. Clear Browsing Data and history retention remove it |
| 3 Chrome | Chrome Row C, Tab Strip C, Status Bar C, Start View C | Uses the stored summary. Background tabs are still not audited |
| 4 Page Sheet | Render Notes Row C, Custom Render Field C, Page Fallback C, Update Notice C, Command Palette C | Text and failing step per load error; command descriptions; before and after values |
| 5 Floating view | Find Bar C, Permission Prompt Bar C | Decision 2; the sentence around each match |
| 6 SEO Sheet frame | SEO Rail C, shared frame C, Overview C, On-Page C, Content C | One-line answer for each section; the rail remembers whether it is folded |
| 7 SEO Panels, page | Links C, Images B, Social B, Schema C, Indexability C, Page Speed C, Compliance C, JavaScript B | None known |
| 8 SEO Panels, search | SERP C, Visibility B, Search Console B, Changes C, Inspector C | Inspector reads SEO facts for all listed rows at once |
| 9 Projects and History | Overview C, Project Settings B, Rankings C, Compare B, History C | History looks up projects and saved versions |
| 10 Other sheets | App Settings B, Screenshot Editor A, Site Crawl B, AI Answers C | None known |
| 11 Agent Panel | Empty C, Conversation B, Composer A, Approval C, Chats B, Settings C, Skills B, Site Grants B | Decision 1; the reply's closing sentence moves up once it is complete |
| 12 SEO Devtools Drawer | Network B, Console B, Issues C, Storage C, Redirects B | None known |
| 13 Help and About | Shortcuts B, What’s New A, About C, Feedback B, Diagnostics A, Explore C | None known |

Order: 1 and 2 first, 3 after 2, and 7 and 8 after 6. The rest depend only on 2. Projects Overview
and Project Settings ship together, because retention and Delete project move between them.

## Watch for

- **Width.** SEO Rail C takes 104 px more than today. Check it with the Agent Panel open at the
  minimum window size. It folds back to 48 px.
- **Shared stylesheet.** `styles.css` is touched by most PRs. Each PR moves the rules it rewrites
  into the surface's own stylesheet, so parallel branches conflict less.
- **Example content.** Visit counts, times, the GPTBot and ClaudeBot differences and the Perplexity
  source order in the designs were samples. The Storage and Redirects captures were empty.
- **Visual baselines.** Every PR changes captures. Take them from the Linux CI run, not locally
  (`visual-baseline.feature.md`).
- **Not designed.** More Panels menu, Search Console calendar, open menus and dialogs, the Agent
  Composer at minimum width, and narrow windows. Each needs a decision in its PR.
