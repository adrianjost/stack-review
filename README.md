# Stack Review

A macOS app for reviewing GitHub pull requests and stacks (Graphite, GitHub's native stacks or plain branches on branches). It runs on your Mac, talks to GitHub through your `gh` login and keeps everything cached, so pages open instantly. No servers to run, no accounts besides GitHub.

The diff view and stack graph come from [claude-graphite-stack-status](https://github.com/adrianjost/claude-graphite-stack-status), reworked for reviewing other people's code.

## Install

Needs `node` and `gh` (signed in with `gh auth login`); the app tells you if one is missing.

```bash
gh release download -R adrianjost/stack-review -p Stack-Review.zip -D /tmp/stack-review --clobber
ditto -x -k /tmp/stack-review/Stack-Review.zip /Applications
open "/Applications/Stack Review.app"
```

**Updates**: the app checks this repo's releases every hour. When there is a new one, the inbox shows **Update to x.y.z**; one click downloads it with `gh`, verifies it, swaps the app and restarts. **Stack Review → Check for Updates…** checks right away.

## What it does

**Inbox**
- Sections are GitHub searches you can edit (**Edit sections**). Defaults: needs your review, returned to you, approved, waiting for reviewers, drafts, recently merged.
- Each row shows the PR's place in its stack (`≡ 3/7`), unresolved threads, review state, CI, and a dot when it changed since you last opened it.
- **Activity on your work**: unread GitHub notifications for mentions, comments, assignments and state changes on PRs you take part in.
- Paste a PR link (GitHub or Graphite) or `owner/repo#123` into the filter and press Enter to open any PR.
- The dock badge counts the first section plus unread activity.
- Queries can add filters GitHub's search lacks: `app:returned` (changes requested, or approved with open comments), `app:fully-approved` (every reviewer asked has approved, none pending) `app:partially-approved` (approved, but not by everyone asked) `app:waiting` (no approval or change request yet) and `app:merging` (every required check passed, newest runs only, and no open thread). A section with `app:merging` takes its PRs out of every other section; the default *Merging* section adds `label:"merge when ready"`. They read the reviews themselves, so they work on branches that require no approvals, where GitHub's `review:approved` finds nothing. The default sections use them for *Returned to you*, *Fully approved*, *Partially approved* and *Waiting for reviewers*.
- Sections can **load when open** (searched only while expanded; *Recently merged* does by default) and show or hide their **count**, both in *Edit sections*.
- Each PR shows its reviewers' avatars: a green check approved, red ± requested changes, a grey bubble commented, a faded avatar with an orange dot hasn't reviewed yet (hover for who and what).
- A stack's PRs show as one block, lowest first, so you review it bottom-up: a full-size header names the stack by the topic its titles share (`Login: …`, past each title's emoji; with no shared topic, Apple's on-device model names it from the titles, on Macs with Apple Intelligence), with its authors and repo, and the PRs below are compact, indented lines; its chevron collapses it (a collapsed stack says how many of its PRs were updated). The block sorts by its longest wait (or newest request, total size, …).
- Reorder sections with ↑/↓ in **Edit sections**.
- Each section sorts on its own (`s` in the section you are in): by how long a review has waited, age, last update, size or merge date. Review requests start with the longest wait, merged PRs with the latest merge; the time column shows the date you sort by.
- Keys: `j`/`k`, `Enter`, `f` filter, `s` sort, `x` fold, `m` mark read, `r` refresh. Every shortcut is a letter, so it sits in the same place on any keyboard layout (`/` works too).

**Review**
- The whole stack on the left: a PR whose base branch is another open PR's head branch sits on top of it, whatever tool made the stack.
- Diffs split or unified, against the parent PR, the trunk or any earlier push the app has seen; per-commit views; whitespace toggle.
- Comment on lines, ranges, files or the description, with suggested changes. Collect comments as a pending review and submit it as Comment, Approve or Request changes, or post a single comment right away.
- Reply to, resolve and reopen threads; resolved threads fold from their chevron. Edit and delete your own comments.
- The conversation: comments and review summaries, with a box for new comments.
- Edit the title and description, labels, reviewers (re-request a review), draft state.
- Checks with their status and links to the logs; **Re-run failed** for GitHub Actions.
- **Merge**: merge, squash or rebase (whatever the repo allows), merge queues, auto-merge (including the PRs below it in a GitHub stack), update the branch. **Close** sits in the PR header next to *Convert to draft*; a closed PR shows **Reopen** there.
- "Viewed" marks sync with GitHub's.
- ⌘-click a name in the diff to see where it is declared (holding ⌘ underlines the name under the mouse; a tip says so until you first use it), at the PR's own commit: the app follows the file's imports (relative paths and package.json `imports`) and re-exports. **Open in VS Code** opens the same spot in your own clone, found by its GitHub remote in your usual code folders.
- Keys: `n`/`p` next or previous PR of the stack (`]`/`[` too), `j`/`k` files, `v` viewed, `l` line cursor (`↑`/`↓`, `⇧` for a range, `↵` comments), `c` comments, `r` review, `a` Ask Claude, `esc` back to the inbox (once nothing else is open to close, and not from a text field or menu).

**Windows**: ⌘-click a link to open it in a new window; ⌘⇧I goes to the inbox; links to GitHub and CI logs open in your browser.

## Where things live

| What | Where |
| --- | --- |
| Partial bare clones (file contents fetched on demand) | `~/Library/Caches/stack-review/repos/` |
| Cached inbox and stack state | `~/Library/Caches/stack-review/state/` |
| Section config, local auth token | `~/Library/Application Support/stack-review/` |
| Server log | `~/Library/Logs/stack-review.log` |

Deleting the cache folder is always safe.

## Limits

- Earlier versions of a PR are only the pushes the app saw (each fetch is kept in the clone's reflog).
- Comments GitHub won't accept on a line (outside the diff's context) go into the review summary instead; the app says when it does this.
- No image uploads, reactions, @-mention completion or Markdown preview in comments yet; links in the header open the PR on GitHub for those.
- Viewed marks sync for the first 100 files of a PR. Repos with more than 1000 open PRs only scan the newest 1000 for stacks.
- Apple silicon only.

## Develop

```bash
npm install
npm test
npm start            # server + browser, without the app
npm run app          # builds build/Stack Review.app and the release zip
npm run install-app  # builds the app, replaces the one in /Applications and opens it
```

Debugging the app: `STACK_REVIEW_OPEN='/review?repo=o/r&pr=1' "build/Stack Review.app/Contents/MacOS/Stack Review" --snapshot /tmp/shot.png` starts on that page and saves a screenshot; page errors go to stderr. Safari's Develop menu can inspect the app's pages.

**Releasing**: bump `version` in `package.json`, commit, then push a tag `v<version>`. The release workflow tests, builds the app and publishes the GitHub release the app updates from.
