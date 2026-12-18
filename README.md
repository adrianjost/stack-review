<p align="center">
  <img src="docs/otto-stacking.png" width="300" alt="Otto the otter stacking review stones next to a laptop" />
</p>

<h1 align="center">Stack Review</h1>

<p align="center">
  <b>Review pull requests, and whole stacks of them, on your Mac. Fast, keyboard-first and a little joyful.</b><br />
  Graphite stacks, GitHub's stacked PRs or plain branches on branches. It runs on your Mac and signs in with your <code>gh</code>.
</p>

<p align="center">
  <a href="#install-in-a-minute">Install</a> ·
  <a href="#your-first-five-minutes">First five minutes</a> ·
  <a href="#keyboard">Keyboard</a> ·
  <a href="#ask-claude-optional">Ask Claude</a> ·
  <a href="#when-something-is-off">Help</a>
</p>

## Why you'll like it

- ⚡ **Instant.** Everything is cached on your Mac and GitHub is asked in the background, so pages open before you finish blinking.
- 🥞 **Stacks come first.** The whole stack sits on the left. Review it bottom-up and press <kbd>n</kbd> for the next PR, whichever tool made the stack.
- 📥 **An inbox that sorts itself.** What needs your review, what came back to you, what is approved, what is about to merge.
- ⌨️ **Every action has a key.** And they're letters, so they sit in the same place on a German keyboard as on a US one.
- 🤖 **Ask Claude about the code** (optional). It reads the PR, answers your questions and never posts anything.
- 🦦 **Otto.** He naps when nothing waits for your review, reads along while you review and cheers when you approve.

## Install in a minute

<img align="right" src="docs/otto-parcel.png" width="140" alt="Otto carrying a parcel" />

**You need** a Mac with Apple silicon on macOS 13 or later, and access to [adrianjost/stack-review](https://github.com/adrianjost/stack-review) on GitHub.

**1. Get the tools** (skip what you already have):

```bash
brew install node gh
gh auth login
```

`git` comes with Apple's command line tools: `xcode-select --install`.

**2. Install the app:**

```bash
cd /tmp
gh release download -R adrianjost/stack-review -p Stack-Review.zip --clobber
ditto -x -k Stack-Review.zip /Applications
open "/Applications/Stack Review.app"
```

That's the only time you need the terminal. Updating takes one click: when there is a new version, the inbox shows an **Update to x.y.z** button that installs it and restarts the app.

> [!NOTE]
> Why not a download link? The app isn't notarized by Apple, so macOS blocks a zip downloaded in the browser. Fetched with `gh`, it opens normally.

## Your first five minutes

1. **The inbox opens.** Your PRs are already sorted into sections (see below). Rows you haven't opened since they changed have a dot. On day one every PR counts as seen, so you start with a clean slate.
2. **Open a PR** with <kbd>↵</kbd> or a click. To open any other PR, paste its GitHub or Graphite link, or `owner/repo#123`, into the filter and press <kbd>↵</kbd>.
3. **Read the stack bottom-up.** Its PRs are on the left, files and commits below them. <kbd>j</kbd> <kbd>k</kbd> move through files, and <kbd>v</kbd> marks a file viewed (this syncs with GitHub).
4. **Comment.** Click a line number, drag over line numbers for a range, or press <kbd>l</kbd> to walk the lines with the keyboard. Paste, drop or pick screenshots and videos right into any comment box. Comments collect as a pending review, kept on your Mac until you send them.
5. **Finish with <kbd>r</kbd>:** Comment, Approve or Request changes. Then <kbd>n</kbd> takes you to the next PR, and <kbd>esc</kbd> back to the inbox.

### What the inbox sections mean

| Section | What lands there |
| --- | --- |
| **Needs your review** | PRs where your review is requested. The Dock icon counts them, plus your unread activity. |
| **Activity on your work** | Your unread GitHub notifications on PRs you take part in, each saying who did what since you last looked ("pfdzm approved · Merged") with their latest words. Reading one here marks it read on GitHub too. |
| **Merging** | Your PRs labelled `merge when ready` with every required check green and no open comments |
| **Returned to you** | Changes requested, or approved with comments still open |
| **Fully approved** | Everyone you asked approved, and no comments are open |
| **Partially approved** | Approved, but not by everyone you asked |
| **Waiting for reviewers** | Review asked for, nobody has decided yet |
| **Drafts** | Drafts, and ready PRs nobody was asked to review yet |
| **Recently merged** | Loads when you open it |

Every section except Activity is a GitHub search you can change, and Activity can be moved anywhere in the list: press <kbd>e</kbd> (see [Make it yours](#make-it-yours)).

## Keyboard

<img align="right" src="docs/otto-keyboard.png" width="200" alt="Otto lying on a keyboard" />

Shortcuts only fire when you aren't typing in a field.

**Inbox**

| Key | Does |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> or <kbd>j</kbd> <kbd>k</kbd> | Move between PRs (<kbd>↑</kbd> on the first one goes back to the filter) |
| <kbd>↵</kbd> | Open it |
| <kbd>f</kbd> or <kbd>/</kbd> | Filter (<kbd>↵</kbd> opens the first match, <kbd>↓</kbd> goes to the list), or open any PR by link |
| <kbd>s</kbd> | Change this section's sort |
| <kbd>x</kbd> | Fold a stack or section |
| <kbd>m</kbd> | Mark activity read |
| <kbd>r</kbd> | Refresh |
| <kbd>e</kbd> | Edit sections |

**Review**

| Key | Does |
| --- | --- |
| <kbd>n</kbd> <kbd>p</kbd> | Next or previous PR of the stack |
| <kbd>j</kbd> <kbd>k</kbd> | Next or previous file |
| <kbd>v</kbd> | Mark viewed (or unviewed) and go to the next file |
| <kbd>l</kbd> | Line cursor: <kbd>↑</kbd> <kbd>↓</kbd> move, <kbd>⇧</kbd><kbd>↑</kbd> <kbd>⇧</kbd><kbd>↓</kbd> select a range, <kbd>↵</kbd> comments |
| <kbd>r</kbd> | Finish your review |
| <kbd>c</kbd> | All comments of the stack |
| <kbd>a</kbd> | Ask Claude |
| <kbd>esc</kbd> | Close what's open, else back to the inbox |
| <kbd>⌘</kbd>-click a name | Peek at where it is declared |
| <kbd>⌘</kbd><kbd>↵</kbd> | Add a comment to your pending review (<kbd>⇧</kbd><kbd>⌘</kbd><kbd>↵</kbd> posts just that one right away) |
| <kbd>⌘</kbd><kbd>F</kbd> | Find on the page |

## Ask Claude (optional)

Press <kbd>a</kbd> while reviewing a PR to ask [Claude Code](https://claude.com/claude-code) about it: what a change does, whether something could break, where a function is used.

- **Set up inside the app.** If Claude Code is missing, the panel offers **Install Claude Code**, then **Sign in with Claude**. You don't need a terminal, and it uses your Claude subscription.
- **Ask about specific lines:** select them, choose **Ask Claude** in the comment box, and they're attached to your question.
- **Read-only.** Claude reads and searches a checkout of the PR. It can't run commands, edit files or reach the web.
- **Never posts.** Answers and Claude's notes on lines stay on your Mac. **Use as comment** puts one into your own draft, and nothing goes to GitHub until you submit your review.

## Meet Otto

<table>
  <tr>
    <td align="center"><img src="src/otto/hello.png" height="90" alt="" /><br />Says hi in the inbox</td>
    <td align="center"><img src="src/otto/nap.png" height="70" alt="" /><br />Naps when nothing<br />waits for your review</td>
    <td align="center"><img src="src/otto/reviewing.png" height="90" alt="" /><br />Reads along while<br />you review</td>
    <td align="center"><img src="src/otto/celebrate.png" height="90" alt="" /><br />Cheers your<br />approvals</td>
    <td align="center"><img src="src/otto/gift.png" height="80" alt="" /><br />Brings What's new<br />after an update</td>
  </tr>
</table>

While you review, he sits under the files and keeps track of how many you've viewed. In the inbox he counts the reviews you send each day. Click him and he has something to say.

## Make it yours

Press <kbd>e</kbd> in the inbox to edit, reorder, add or remove sections. Each one is a [GitHub search](https://docs.github.com/en/search-github/searching-on-github/searching-issues-and-pull-requests), plus a few filters GitHub's search can't express:

| Filter | Keeps |
| --- | --- |
| `app:returned` | Changes requested, or approved with open comments |
| `app:fully-approved` | Everyone asked approved, no review request still open, no open comments |
| `app:partially-approved` | Approved, but not by everyone asked |
| `app:waiting` | No approval or change request yet, leaving out ready PRs nobody was asked to review |
| `app:drafts` | Drafts, and ready PRs nobody was asked to review |
| `app:merging` | Required checks passed and no open comments. Pair it with a label, as the default Merging section does with `label:"merge when ready"`. These PRs leave every other section. |

These filters read the reviews themselves, so they also work on branches that require no approvals. Per section you can also choose to **preload** its PRs' code (they open instantly), **load when open** and show its **count**. Each section sorts on its own (<kbd>s</kbd>): longest waiting, newest, size, last update, merge date.

<details>
<summary><b>Everything else it does</b></summary>

**Inbox**
- A stack shows as one block, lowest PR first, named by the topic its titles share. With no shared topic, Apple's on-device model names it on Macs with Apple Intelligence, so the titles never leave your Mac.
- Reviewer avatars show each reviewer's state: ✓ approved, ± changes requested, a bubble for commented, and a faded face with an orange dot for not reviewed yet.
- A filter box and a repository picker narrow every section. A timestamp shows how fresh the data is, and a refresh icon turns while GitHub is asked.

**Review**
- Split or unified diffs, against the parent PR, the trunk or any earlier push the app has seen (interdiffs included). You can view single commits, and whitespace is hidden by default.
- Comment on lines, ranges, whole files or a quote from the description. Suggested changes and code blocks get syntax highlighting, and <kbd>Tab</kbd> indents inside them.
- Attach screenshots and videos to any comment, reply, review or description: paste them, drop them on the box, or click **Paste, drop or click to add images and videos** under it. Images (PNG, JPEG, GIF, SVG) go up to 10 MB, videos (MP4, MOV, WebM) up to 100 MB. They upload the way `gh pr comment --attach` does, so you need write access to the repository.
- Reply, resolve, edit, delete and react with GitHub's emoji. Most actions show instantly and roll back if GitHub says no.
- Edit the title and description, labels, reviewers (request, re-request, remove) and draft state. Close and reopen.
- Checks show required ones first, with logs and **Re-run failed**. Merge, squash or rebase, auto-merge (with the PRs below in a GitHub stack), merge queues and update branch.
- <kbd>⌘</kbd>-click a name to peek at its declaration in the PR's own code, then **Open in VS Code** in your clone.
- Images and videos in descriptions are kept on your Mac while you use them, so they still show after GitHub's links expire. Linked PRs show their title and state, and Mermaid diagrams render.

**Windows**: <kbd>⌘</kbd>-click a link to open a new window, <kbd>⇧</kbd><kbd>⌘</kbd><kbd>I</kbd> goes to the inbox, <kbd>⌘</kbd><kbd>N</kbd> opens a new window, and <kbd>⌘</kbd><kbd>+</kbd> / <kbd>⌘</kbd><kbd>-</kbd> zoom. Links to GitHub and CI logs open in your browser.

</details>

## Updates and What's new

The app looks for a new release every few hours. **Stack Review → Check for Updates…** looks right away. One click (and an OK) downloads the update with your `gh`, checks it, swaps the app and restarts it. Pending comments stay saved. Afterwards Otto brings a **What's new** list of every change since your last version. The sidebar's **What's new** button shows it any time.

## Your data stays on your Mac

- **What talks to the internet:** GitHub (the API, git fetches and the images and videos you attach, all through your `gh` login, plus images from GitHub's servers). If you use Ask Claude, your question goes to Anthropic through Claude Code, along with the PR's description, diff and comments and any files Claude opens. **Install Claude Code** downloads it from npm. Nothing else, and there's no tracking.
- **Locked to your Mac:** the app's server only listens on `127.0.0.1` and needs a token that only this Mac has.
- **Tidies up after itself:** clones, saved pages and images that no page used for 7 days are deleted automatically.

| What | Where |
| --- | --- |
| Repository clones (without file history), saved pages, images, stack names | `~/Library/Caches/stack-review/` (safe to delete) |
| Your sections, local token | `~/Library/Application Support/stack-review/` |
| Log | `~/Library/Logs/stack-review.log` |

Pending comments and drafts live in the app's own web storage, not in those folders. To uninstall, move the app to the Trash and delete the two folders, the log and `~/Library/WebKit/com.adrianjost.stack-review`.

## When something is off

<img align="right" src="src/otto/confused.png" width="90" alt="Otto looking confused" />

**"Stack Review needs Node.js", but node is installed.** The app finds `node` the way a login shell does. If you set up node with nvm in `~/.zshrc`, also load it in `~/.zprofile`, or run `brew install node`.

**A banner at the top of the inbox says gh isn't installed or signed in.** Run the command it shows (usually `gh auth login`), then press <kbd>r</kbd>.

**"The review server did not start" or "Another program uses port 7783."** Something else uses the app's port. Quit it, or start the app on another port:

```bash
STACK_REVIEW_PORT=7790 "/Applications/Stack Review.app/Contents/MacOS/Stack Review"
```

**Anything else:** the details are in `~/Library/Logs/stack-review.log`.

### Limits

- Apple silicon only.
- Earlier versions of a PR are only the pushes the app has seen.
- Comments GitHub won't accept on a line (outside the diff's context) go into the review summary instead, and the app says so.
- No @-mention completion or Markdown preview in comments yet. The header links to the PR on GitHub for those.
- Viewed marks sync for the first 100 files of a PR. Repos with more than 1000 open PRs only scan the newest 1000 for stacks.

## Develop

```bash
npm install
npm test
npm start            # server + browser, without the app
npm run app          # builds build/Stack Review.app and the release zip
npm run install-app  # builds the app, replaces the one in /Applications and opens it
```

Debugging the app: `STACK_REVIEW_OPEN='/review?repo=o/r&pr=1' "build/Stack Review.app/Contents/MacOS/Stack Review" --snapshot /tmp/shot.png` starts on that page and saves a screenshot, and page errors go to stderr. Safari's Develop menu can inspect the app's pages.

**Releasing:** bump `version` in `package.json` and `package-lock.json`, commit, then push a tag `v<version>`. The release workflow tests, builds the app and publishes the GitHub release that the app updates from. Its notes come from the gitmoji commit subjects since the last tag.

The diff view and stack graph started out in [claude-graphite-stack-status](https://github.com/adrianjost/claude-graphite-stack-status), reworked for reviewing other people's code.
