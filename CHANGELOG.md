# Changelog

Notable changes, newest first. One version covers the whole kit: quotaline
and the plugins.

## 0.1.22 (2026-12-28)

- **image-preview**: the picture of a sent prompt keeps its size as the
  conversation scrolls. Before, it could shrink to half when the prompt stood
  in the middle of the screen, and it opened tiny in a short conversation. When
  there is no room for it above or below the prompt, it now opens beside the
  `[Image #N]` label.
- **image-preview**: the card no longer covers the thumbnails that Claude Code
  2.1.353 or later draws under a sent prompt, and the labels of the second and
  later images respond to the pointer again.
- **image-preview**: Alt-click (Option-click on a Mac) shows the image in the
  file manager, and the card says what each click does.

## 0.1.21 (2026-12-27)

- **security**: a new plugin with a skill that checks a project against the
  OWASP Application Security Verification Standard 5.0, Levels 1 and 2, and
  four requirements the standard lacks. It covers the code, the live servers
  and everything between a commit and production, and its report backs up every
  verdict with evidence. Install it with `/plugin install
  security@claude-code-kit`.

## 0.1.20 (2026-12-27)

- **quick-peek**: the card no longer shows the lines of `prod.env`, `.envrc`
  and other files named like them, which usually hold secrets. A click on one
  shows it in the file manager, as for `.env`.

## 0.1.19 (2026-12-26)

- **quotaline**: a subscription session left idle until its limits reset no
  longer counts as billed by API key. Before, its cost showed as money spent,
  and new sessions showed it as `today $12.74` until their first reply.

## 0.1.18 (2026-12-26)

- **quick-peek**: a click on a path now does what the file is for. Code, text
  and scripts of your project open beside the conversation at the line the
  path names (Claude Code 2.1.335 or later), pages in the browser, and
  pictures, documents, video and audio in their default programs. Folders,
  programs, files with secrets and unknown types show in the file manager.
  Alt-click (Option-click on a Mac) shows any file there. `file://` addresses
  work the same way.
- **quick-peek**: on Windows and under WSL, a click on a path with a comma
  could run a program: Explorer cut the path at the comma and opened the first
  part. Such a file is now only shown in its folder.
- **quick-peek**: over a picture too narrow for the whole title, the card says
  what a click does on one or two lines below the title.
- **quick-peek**: on macOS, the card of an HTML page shows a page 1280 pixels
  wide, as on Linux and Windows. Before, a page wider than 1024 was cut off on
  the right.
- **quick-peek** and **image-preview**: pictures also show in iTerm2 3.5 or
  later, and in tmux with the two settings the README names.
- **quick-peek**: paths are underlined at all times, not only under the
  pointer.
- **quick-peek**: cards no longer have holes or two titles after a scroll or a
  plugin reload, and in a resumed session the first reply's card no longer
  covers the last reply.
- **quick-peek**: a reply with a path keeps the blank line above it and starts
  with the same sign as other replies.
- **quick-peek** and **image-preview**: on a busy Mac, clicks no longer stop
  working for the rest of the session.
- **quick-peek** and **image-preview**: when another plugin of the same name
  keeps one of them from loading, the other one asks what to do.
- **quotaline**: a branch of a session keeps the count of compactions from the
  session it came from.

## 0.1.17 (2026-12-25)

- **quick-peek**: in Ghostty and kitty, the card of an HTML page shows the
  page as it looks instead of its code. On macOS Quick Look draws it, on Linux
  an installed Chrome or Chromium, and the page can't reach the network.
- **quick-peek**: on Windows and under WSL, a window by the pointer shows the
  picture a path names, and an HTML page as Edge draws it.
- **quick-peek**: with two sessions open, a card no longer shows the other
  session's picture.

## 0.1.16 (2026-12-25)

- **quotaline** shows how many times the session's context has been
  compacted, next to its percentage, as in `ctx 47% ×2`. The mark turns
  yellow at three and red at five. To count compactions, quotaline reads the
  session's transcript on your machine.

## 0.1.15 (2026-12-08)

- **image-preview** and **quick-peek**: after a jump to the top of the
  transcript or a look at the Ctrl+O view, cards keep their full size. Before,
  they shrank or didn't open for the rest of the session.
- **image-preview**: the card of a prompt with a tool's output under it no
  longer covers its label or closes by itself.
- **image-preview**: the Jump to bottom button no longer covers the lower edge
  of a card.
- **image-preview**: in Ghostty and kitty, the pictures on a resumed session's
  first screen are drawn by the terminal, sharp and at once, not in colored
  cells.

## 0.1.14 (2026-12-08)

- **quotaline** updates itself: once a day in the background, and at once
  with `quotaline --update`. `QUOTALINE_NO_UPDATE=1` turns the daily check
  off. Earlier versions can't, so install this one by hand.
- **quotaline**: the Windows build starts on a Windows without the Visual
  C++ runtime. Before, it stopped there and said that VCRUNTIME140.dll was
  not found.
- **quotaline**: serde_json is updated past a bug that let deeply nested
  JSON crash the program.

## 0.1.13 (2026-12-07)

- **quick-peek**: the card of a picture or a PDF is as wide as the picture,
  and the picture takes up to 24 rows instead of 12. The card of a wide, low
  picture stands right over its path.
- **quick-peek**: a card no longer shows twice when Claude Code draws rows
  it tells no plugin about, such as a Stop hook's words under a reply.
- **image-preview**: the card of a prompt sent from the queue no longer
  covers the prompt, in new sessions too. A prompt still waiting in the
  queue opens no card, since Claude Code cuts it to the prompt's own rows.

## 0.1.12 (2026-12-04)

- **quotaline**: `quotaline --setup` takes a status line that names this
  program from the home folder, as `~/…`, `$HOME/…` or `${HOME}/…`, as set
  up. Settings shared by machines with different home folders name it that
  way, and `--setup` no longer offers to replace the path.

## 0.1.11 (2026-12-04)

- **quotaline**: once quotaline is the status line, `quotaline --setup`
  names the plugins `sub-meter` and `context-meter` from better-claude,
  which show the same numbers next to it, and removes them only once the
  user says yes or passes `--yes`. Otherwise it prints the commands that
  remove them.

## 0.1.10 (2026-12-04)

- **quick-peek**: a paragraph the plugin draws keeps its bare addresses and
  addresses alone in a code span as links, as Claude Code's own Markdown
  does: they are underlined under the pointer and open in the browser.
  The links the plugin draws are blue in every theme, as Claude Code colors
  its own.
- **quick-peek**: an address `file://` to a file that exists, bare, in angle
  brackets or as `[text](file://…)`, is a link to its path with a card: a
  click opens the file, an alt-click shows it in its folder.
- **quick-peek**, **image-preview**: when Claude Code starts, a plugin that
  finds another enabled plugin of its own name from another marketplace
  asks once whether to remove the other or keep both. It removes the other
  only on the user's yes and remembers Keep both.
- **quotaline**: `quotaline --setup` names another program's status line,
  says that Claude Code runs one, and replaces it only once the user says
  yes or passes `--yes`. The previous settings file stays as a copy, and the
  other program stays installed.

## 0.1.9 (2026-12-02)

- **quotaline**: empty files `limits.json.<number>` no longer pile up in
  the cache folder: a write Claude Code stopped midway leaves one, and the
  next write removes it.

## 0.1.8 (2026-12-02)

- **quotaline**: a session's own cost shows only once it spends: after
  `/clear` a subscription session no longer shows the process's earlier
  cost before its next response.

## 0.1.7 (2026-12-02)

- **quotaline**: a session's first cost is where it starts, not spending.
  After `/clear` or on resume a session gets a new id while its cost still
  carries what the process spent before: a subscription session no longer
  shows that cost as `today $…` before its next response, and a session
  billed by API key no longer counts it twice.

## 0.1.6 (2026-11-30)

- **quick-peek**: in Ghostty and kitty the card of a PDF shows its first
  page, read with `sips` on macOS and with `pdftoppm` from Poppler on Linux.

## 0.1.5 (2026-11-30)

- **quick-peek**: a card under its path is no longer covered by the
  reply's own lines below it when the reply ends in a paragraph or a table
  Claude Code draws itself. A card under the transcript's last line stands
  right under it even when a table above the path is taller than one line.
  All the lines of a path that wraps are underlined together. In Ghostty and
  kitty the card of a picture shows the picture.
- **image-preview**: the card of a sent prompt stands by the right prompt
  when Claude Code draws a resumed session a block at a time (Claude Code
  2.1.332 and later), and by a prompt that was queued while a turn ran.
- **quotaline**: the weekly percent no longer drops by one when a session
  reports its whole number after the server's finer one (98 after 98.6), and
  a stale session no longer lowers it; a limit reset early still shows at
  once.

## 0.1.4 (2026-11-27)

- **Both plugins**: while a session runs tools, a card counts each tool
  group once. Claude Code first draws a new group under a stand-in it
  replaces within a second, and the plugins counted that row until the turn
  ended, so a card from a sent prompt could grow past the room it had: over
  its own label, and under the rows drawn after it. A control character in a
  file's lines, a reply or what an image reader said shows as �, where
  before Claude Code dropped the card, the links or the chips that held it.
- CI tests the plugins on the newest Claude Code at each push, as well as on
  the oldest they support.

## 0.1.3 (2026-11-27)

- **Both plugins**: a card no longer lies over Claude Code's logo, which is
  not drawn again: a card that covered it left a cut-off copy at the top of
  the screen. A size just short of a megabyte reads 1.0 MB, not 1024 KB.
- **image-preview**: a card over the prompt counts no rows of the logo, and
  the plugin draws only once Claude Code has said the screen is full, as
  quick-peek does.
- **quick-peek**: a card with no room above its path keeps its title under
  the path.

## 0.1.2 (2026-11-27)

- **image-preview**: on Windows and under WSL, the window draws a picture in
  the screen's own pixels, so on a scaled screen it is no longer soft.
- **quick-peek**: a card has the fill of a prompt, so its lines don't run
  into the transcript under them. A card under its path lies whole over the
  rows drawn after the reply, the next prompt included.
- **quotaline**: a session billed by API key shows its cost without the
  subscription limits of a login on the same machine.
- The plugins' code is split into modules by concern, with direct tests for
  the prompt-token layout, the BMP reader and card placement; what the
  plugins do is unchanged.

## 0.1.1 (2026-11-27)

- **image-preview**: the card of a chip above the prompt always opens above
  the prompt box, where it covers no text, instead of over the transcript.
  ImageMagick reads a pasted picture under limits of memory, disk and time.
  A session keeps the pixels of its last eight pictures and reads an older
  one again when it is hovered. On Windows and under WSL, a window that fails
  is tried again after five minutes instead of never.
- **quick-peek**: a card writes every cell it covers, so the transcript no
  longer shows through beside a file's lines, and its title sits on a gray
  that reads in a light theme as in a dark one. A reply with a long run of
  punctuation no longer holds the screen.
- **quotaline**: a profile set by `CLAUDE_CONFIG_DIR` reads its own keychain
  entry on macOS and keeps its numbers apart from other profiles. A keychain
  that waits for the user no longer holds the line. When the cache folder
  can't be written, the line ends with `can't write cache`. Names are printed
  without control characters, and the store's files are not written through
  links. Moved to jiff 1.0.
- **Releases**: each archive comes with a signed provenance that
  `gh attestation verify` checks.

## 0.1.0 (2026-11-26)

First public release.

- **image-preview**: hover `[Image #N]` above the prompt or on a sent prompt
  to see the picture. Ghostty and kitty draw the picture themselves; other
  terminals show it in colored cells, or, on Windows and under WSL, in a
  window by the pointer.
- **quick-peek**: paths in replies become links with a card (size, age, first
  lines; none for files that hold secrets, such as `.env`); a click shows the
  file in the file manager, an Alt-click opens it, and a program or a script
  is shown in its folder rather than run.
- **quotaline**: a status line with the context fill, the five-hour and weekly
  limits and the time until each resets, a model's weekly limit, and the model
  in use; `quotaline --setup` adds it to the Claude Code settings.
