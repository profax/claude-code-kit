<div align="center">

**English** | [Русский](README.ru.md)

<img src="docs/readme/header.en.png" alt="claude-code-kit. Image previews, file cards, security reviews, and your limits in Claude Code">

[![CI](https://github.com/profax/claude-code-kit/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/profax/claude-code-kit/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/profax/claude-code-kit)](https://github.com/profax/claude-code-kit/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

Four additions to Claude Code: look at a pasted image before you send it, peek
into a file a reply names, have Claude check your project's security, and keep
your limits in the status line.

![A pasted image previewed above the prompt, with the status line below](docs/screenshot.png)

| Part | What it does |
|---|---|
| [image-preview](#image-preview) | Hover `[Image #N]` to see the picture |
| [quick-peek](#quick-peek) | Paths in replies become links with a preview card |
| [security](#security) | Claude checks your project against the OWASP ASVS security standard |
| [quotaline](#quotaline) | Status line: context, limits, time until they reset |

image-preview, quick-peek and quotaline run on macOS, Linux, Windows and WSL.
The first two work by hovering, so they need Claude Code's fullscreen
interface, which `/tui fullscreen` turns on, and a terminal that passes mouse
movement to programs. quotaline runs in any terminal. security is a skill, a
set of instructions for Claude, and doesn't depend on the terminal.

The parts don't depend on each other. Install the ones you want.

## Install

### Install the plugins

They need Claude Code 2.1.325 or later. On Linux, image-preview also needs
ImageMagick.

```
/plugin marketplace add profax/claude-code-kit
/plugin install image-preview@claude-code-kit
/plugin install quick-peek@claude-code-kit
/plugin install security@claude-code-kit
```

For image-preview and quick-peek, run `/tui fullscreen` once: Claude Code gets
the mouse pointer from the terminal only in its fullscreen interface, and it
keeps that setting.

If you already have an `image-preview`, `quick-peek` or `security` plugin from
another marketplace, the one from this kit most likely won't load. When plugins
share a name, Claude Code loads only the one listed first under `enabledPlugins`
in its `settings.json`, usually the one you installed first.

If this kit's `quick-peek` doesn't load, its `image-preview` asks what to do when
Claude Code starts, and the other way around. "Remove the other" uninstalls the
plugin from the other marketplace, and this kit's plugin loads after you restart
Claude Code. "Keep both" leaves things as they are: this kit's plugin still won't
load, and you won't be asked again. If this kit's plugin is listed first, it
loads and asks whether to remove the other one.

The question never comes up for `security`, and it doesn't come up at all if
neither `quick-peek` nor `image-preview` from this kit loads. In those cases,
uninstall the plugin from the other marketplace yourself with `claude plugin
uninstall <name>@<marketplace>` and restart Claude Code. `claude plugin list`
shows the marketplace of each plugin.

In tmux 3.7b hovering works with tmux's default settings. If it does nothing
in your tmux, try adding `set -g mouse on` to `~/.tmux.conf` and running
`tmux source-file ~/.tmux.conf`.

### Install quotaline

1. Download the archive for your system and processor from
   [Releases](https://github.com/profax/claude-code-kit/releases):

   | System | Processor | Archive |
   |---|---|---|
   | macOS | Apple silicon (M1 and later) | `quotaline-<version>-aarch64-apple-darwin.tar.gz` |
   | macOS | Intel | `quotaline-<version>-x86_64-apple-darwin.tar.gz` |
   | Linux, WSL | x86-64 (Intel or AMD) | `quotaline-<version>-x86_64-unknown-linux-musl.tar.gz` |
   | Linux, WSL | Arm | `quotaline-<version>-aarch64-unknown-linux-musl.tar.gz` |
   | Windows | x86-64 (Intel or AMD) | `quotaline-<version>-x86_64-pc-windows-msvc.zip` |

   On a Mac, Apple menu > About This Mac shows either a chip (Apple silicon,
   such as Apple M1) or a processor (Intel). On Linux and WSL, `uname -m`
   prints `x86_64` or `aarch64`.

   To check that the archive was built from this repository by its release
   workflow (from 0.1.1 on), run this with the GitHub CLI:

   ```
   gh attestation verify quotaline-*.tar.gz --repo profax/claude-code-kit
   ```

2. Unpack it and put the program in a folder for programs.

   On macOS, Linux and WSL, run this in a terminal:

   ```
   cd ~/Downloads
   tar -xzf quotaline-*.tar.gz
   mkdir -p ~/.local/bin
   mv quotaline-*/quotaline ~/.local/bin/
   ```

   If the browser has unpacked the archive already, skip the `tar` line.
   Under WSL, a browser in Windows saves to the Windows Downloads folder, so
   start with `cd /mnt/c/Users/you/Downloads` instead, with your Windows user
   name in place of `you`.

   On Windows, right-click the archive in File Explorer and choose Extract
   All. Make a folder for programs whose path has no spaces, such as
   `C:\Users\you\bin` (if your user name has a space, `C:\tools`), and move
   `quotaline.exe` from the unpacked folder there.

3. Run it by its full path with `--setup`:

   ```
   ~/.local/bin/quotaline --setup
   ```

   On Windows, run `C:\Users\you\bin\quotaline.exe --setup` in PowerShell.
   The folder doesn't have to be on your `PATH`: `--setup` writes the full
   path into the settings. On its own, `quotaline` prints its help.

   macOS doesn't start a program downloaded with a browser until Apple has
   checked it, and Apple hasn't checked quotaline. If macOS says it can't
   verify `quotaline`, or the terminal prints only `killed`, remove the mark
   macOS put on the file and run step 3 again:

   ```
   xattr -d com.apple.quarantine ~/.local/bin/quotaline
   ```

`--setup` shows the change it is about to make to the Claude Code settings,
asks, and keeps a copy of the file as it was:

```
$ ~/.local/bin/quotaline --setup
quotaline will add this to /Users/you/.claude/settings.json:

  "statusLine": {
    "type": "command",
    "command": "/Users/you/.local/bin/quotaline",
    "refreshInterval": 60
  }

Write it? [yes/no] yes
Added the status line to /Users/you/.claude/settings.json.
The previous file is saved as /Users/you/.claude/settings.json.20261201T101500Z.bak
Claude Code reloads its settings on its own: open sessions show the line without a restart.
```

If the settings already name another program as the status line, quotaline
shows it and asks before it replaces it: Claude Code shows one status line, so
the two can't run side by side. The previous file is saved next to it, and
the other program stays installed.

Once quotaline is the status line, `--setup` also looks for plugins that show
the same numbers: `sub-meter` and `context-meter` from the better-claude
marketplace. Claude Code runs them next to the status line, so the numbers
show twice. quotaline names them and removes them only once you say yes;
otherwise it prints the commands that remove them.

Instead of steps 1 and 2, you can build quotaline from source (Rust 1.89 or
later):

```
cargo install --locked --git https://github.com/profax/claude-code-kit quotaline
```

This puts it in `~/.cargo/bin`, so step 3 is `~/.cargo/bin/quotaline --setup`
(`quotaline.exe` on Windows).

<details>
<summary>Set it up by hand</summary>

Add this to `~/.claude/settings.json`, with the full path to the program. On
Windows write the path with forward slashes (`/`), such as
`C:/Users/you/bin/quotaline.exe`: both Git Bash and PowerShell run it that way.

```json
"statusLine": {
  "type": "command",
  "command": "/Users/you/.local/bin/quotaline",
  "refreshInterval": 60
}
```

</details>

## image-preview

Paste an image and an `[Image #N]` chip appears above the prompt. Hover over
it to see the picture; click to open it in the system viewer, or Alt-click
(Option-click on a Mac) to show the file in the file manager. The same works in
prompts you've already sent.

How the picture is shown depends on the terminal:

- Ghostty, kitty and iTerm2 3.5 or later draw the picture themselves.
- Inside tmux they draw it once tmux lets pictures through, which it doesn't by
  default (see below).
- Other terminals show it in colored cells. If yours can show pictures, set
  `CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1` before you start Claude Code, and the
  card sends it the picture instead.

For pictures inside tmux you need tmux 3.3 or later and kitty 0.28 or later,
Ghostty, or iTerm2 3.5 or later. Add these lines to `~/.tmux.conf`, run
`tmux source-file ~/.tmux.conf`, detach from tmux and attach again, and
restart Claude Code:

```
set -g allow-passthrough on
set -g focus-events on
```

Claude Code needs both lines. The first one lets any program in tmux send its
own commands to your terminal. Without them you see the colored cells here, and
quick-peek cards have no picture. Inside tmux, iTerm2 asks once whether to show
the picture.

On Windows and under WSL, a window by the pointer takes the place of the
colored cells, inside tmux too. The window takes no focus and closes when the
pointer leaves, or after two minutes. If a window can't open, the cells take
its place for five minutes, and then a window is tried again. Over SSH there
is no window, and the cells stay.

On Linux it needs ImageMagick (`magick` or `convert`) to read the image.
macOS, Windows and WSL read it with what the system has, and use ImageMagick
when it is installed.

## quick-peek

A path in a reply, such as `src/main.rs` or `docs/plan.md:42`, becomes an
underlined link if the file exists. Hover it for a card with the name, the size
and how long ago it changed. For code and text the card also shows the first
lines, or the lines around the one the path names. Files that usually hold
secrets, such as `.env`, `prod.env` and `.npmrc`, show no lines, while samples
such as `.env.example` do.

Where the terminal draws pictures ([see above](#image-preview)), the card of a
picture shows the picture itself; on macOS it is read with `sips`, on Linux
with ImageMagick. A PDF shows its first page, read with `sips` on macOS and
with `pdftoppm` from Poppler on Linux; without `pdftoppm` the card has no page.
A card with a picture is as wide as the picture. On a narrow card, the hint
about clicks is below the title, and details that don't fit are left out. The
clicks work the same.

In the same terminals an HTML page shows as a picture, drawn with no network
access: anything it loads from the web is missing. On macOS the system's own
WebKit draws it and doesn't run scripts, so a page built by a script comes out
empty. On Linux it takes Chrome or Chromium, which do run them. The card shows the
page's code until the picture is ready, when there is nothing to draw it with,
and when the path names a line, as in `page.html:42`.

On Windows and under WSL the picture opens in a window by the pointer, as in
[image-preview](#image-preview), and Edge draws HTML pages. PDFs get no
preview there, and over SSH no window opens. In any other terminal the card
has no pictures, and an HTML page shows its code.

What a click does depends on the file:

| File | Click |
| --- | --- |
| Code, a script or text in your project | opens beside the conversation, at the line the path names |
| HTML page | opens in your browser; in your project, `page.html:42` opens the code beside the conversation, at that line |
| Picture, PDF, `.docx`, `.xlsx`, `.pptx`, video or audio | opens in its default program |
| Code or text outside your project | opens in its default program |
| Folder, archive, program, script outside your project, file with secrets, any other type | shows in the file manager |

Alt-click (Option-click on a Mac) shows any of these in the file manager, with
a few exceptions below. The card tells you what a click will do. The file
manager is Finder, Explorer or the one your Linux desktop uses. If a file has no
default program, a plain click shows it in the file manager too.

Claude Code itself shows the file beside the conversation, from version
2.1.335 on, in a project under Git. The terminal must be at least 110 columns
wide, and VS Code's own terminal doesn't work for this. The file must be in the
project folder, of a common code or text type and no larger than 1 MB. A project
file that doesn't meet these conditions works like a file outside your project.
On Windows without WSL no file opens beside the conversation.

Under WSL, Alt-click does nothing on a file that opens beside the conversation,
and the card doesn't mention it. To show the file in Explorer, run this in the
project folder, with the path to your file in place of `src/main.rs`:

```
explorer.exe /select, "$(wslpath -w "src/main.rs")"
```

Explorer returns exit code 1 even when it works.

On Linux, Alt-click on a file that opens beside the conversation works only if
your file manager supports the D-Bus interface `org.freedesktop.FileManager1`,
as Nautilus does. If it doesn't, the card leaves Alt-click out. To open the
file's folder, run `xdg-open` with the path to the folder.

Clicking a path never starts a program or a script, whatever the file is
called. `report.pdf.exe` shows in the file manager, and so does a symbolic link
to a program. Some usually harmless files show there too, unless they open
beside the conversation:

- files that can contain macros: `.doc`, `.xls`, `.ppt`, `.rtf`, `.xml`,
  OpenDocument files such as `.odt`, and macro-enabled types such as `.docm`;
- on macOS, a Finder alias, and a file set to open in a different app than other
  files of its type;
- on macOS and Linux, a text file marked as executable;
- on Linux, a file whose default program runs in a terminal, such as Vim;
- on Windows and under WSL, a file with a comma or a percent sign in its path.

An HTML page opened in your browser does run its own scripts, as usual. To see
the code of a page in your project instead, click a path with a line, such as
`page.html:1`.

A `file://` address also becomes a link if the file exists, whether it's a bare
address, in angle brackets or behind link text. Clicking it works the same way.
Web links stay the way Claude Code draws them.

## security

Ask Claude whether your project is secure, or type `/security:security`. The
skill gives Claude a published list to check the project against: 253
requirements of the [OWASP Application Security Verification
Standard](https://github.com/OWASP/ASVS) (ASVS) 5.0. They are its Levels 1 and
2, which suit most applications; Level 3, for the most sensitive ones, isn't
included. Four more requirements cover what ASVS leaves out:

- the tokens your server issues, such as sessions, API keys and password reset
  links, are stored only as hashes;
- the JavaScript on your site is regularly compared with the hashes of what you
  deployed;
- every domain you own has SPF and DMARC records, and DKIM if it sends mail, so
  that mail servers can reject messages others send in its name;
- programs use post-quantum key exchange in the TLS connections they open, so
  that traffic recorded today can't be decrypted by a quantum computer later.

Claude picks the requirements that fit the project: about 40 for a static site,
about 110 for a site edited in an admin panel, about 200 for an app with user
accounts. It writes a one-page threat model (what an attacker could want and how
they could get in), then checks the code, the live servers and everything
between a commit and production. The report backs up every verdict with
evidence: lines of code, or a command and its output. Then you decide what to
fix.

The skill can also answer a customer's security questionnaire and check how a
program is developed and released. For projects that handle the personal data of
people in Russia or will be listed in the Russian software registry, it also has
an overview of Russian regulations, in Russian.

Before you start:

- Check only systems you own or have permission to test.
- A full review of an app with user accounts is long. Claude splits it among
  several subagents, which uses up your limits faster. To narrow the review,
  name one part of the app, such as sign-in.
- Claude can miss vulnerabilities. The report isn't a certificate, and it
  doesn't replace a penetration test.

## quotaline

```
ctx 34% ×2 · 5h 21% ↻ 4h 2m · week 62% ↻ 2d 4h 42m · fable 65% · Opus 5.5 medium
```

From left to right: how full the context is and how many times it has been
compacted, the five-hour and the weekly limit with the time until each
resets, the weekly limit of a single model if your plan has one, and the
model with its effort level, plus `fast` while fast mode is on. Numbers turn
yellow and then red as a limit runs out.

`×2` means that Claude Code has compacted this session's context twice. Each
time it replaced earlier messages with a summary, so some details may be
lost. The mark appears after the first compaction and turns yellow at three
and red at five, because few sessions get that far. `/clear` starts the count
over.

After a reset, `5h` and `week` show 0% until a session brings the new numbers,
for at most as long as the window lasts (five hours or a week), and then leave
the line. A model's weekly limit leaves the line at its reset, and when
requests to the server have failed for over an hour: only the server reports
it. The line reads `limits: no data` when Claude Code passed nothing to show
and no session has stored any limits yet.

All sessions of a Claude Code profile on a machine share what they learn,
so an idle session shows fresh numbers too, and a new one shows them before
its first reply. A profile set by `CLAUDE_CONFIG_DIR` has a login of its own
and keeps its numbers apart. When quotaline can't write its cache folder, the
line ends with `can't write cache`: the sessions then show only what each
one gets itself.

A session billed by API key shows its cost and, next to it, the day's total
for all such sessions of the profile on the machine, as in `$0.50 · today $1.74`. The total
is left out while it equals the session's cost. Both count from the moment
the line first sees the session: after `/clear` or on resume Claude Code
carries the process's earlier cost into the new session, and the line shows
nothing of it until the session spends more. Both are Claude Code's
estimates at list prices, not an invoice. Such a session spends none of a
subscription, so once it has its first response the line leaves out the
limits of any subscription login on the machine.

## What it reads, writes and sends

- `quotaline` reads the Claude Code login token (the macOS keychain, or
  `.credentials.json` in the Claude Code folder) and sends it to
  `api.anthropic.com` to ask for your limits. The only other place it can go
  is a test server on this machine that the `QUOTALINE_API` variable names. It
  asks at most once in five minutes across all sessions, and not at all when
  it can't write its cache folder, where the sessions note when they last
  asked. It never refreshes or stores the token. It reads the session's
  transcript on this machine to count compactions, and stores its path, how
  far it was read and when, and the IDs of the compactions, but none of the
  messages. It keeps all of this and the limits in
  `quotaline/limits.json`, with a lock file next to it, in your cache folder
  (`$XDG_CACHE_HOME` or `~/.cache`, or `%LOCALAPPDATA%` on Windows); a
  profile set by `CLAUDE_CONFIG_DIR` has its own `limits-<hash>.json`. `--setup`
  changes one key, `statusLine`, in the Claude Code settings, and only after
  you agree. Then it runs `claude plugin list --json`, and `claude plugin
  uninstall` for a plugin that shows the same numbers only after you agree.
  Taken from a release, it also asks `github.com` for the latest one once a
  day and sends nothing of yours with that; a file named `update` next to
  `limits.json` keeps the time of the last check and why it failed.
- `image-preview` reads the images Claude Code stored for the session and
  writes resized copies next to them, in the session's temp folder. It runs
  ImageMagick, `sips` or PowerShell to read an image, and the system viewer
  or the file manager when you click. On Windows and under WSL it also keeps the window's helper,
  `image-preview-popup-2.dll`, in the Windows temp folder.
- `quick-peek` reads the size, the date and the lines its card shows of the
  files a reply names, except the lines of files that hold secrets. Where the
  terminal draws pictures it runs `sips`, ImageMagick, `pdftoppm`, WebKit
  (through `osascript`) or Quick Look (`qlmanage`), Chrome or Chromium to write a picture, the first page of a PDF
  or an HTML page the reply names as a PNG of at most 1600 pixels a side, in
  the `quick-peek` folder of Claude Code's temp folder. On Windows and under
  WSL it runs PowerShell for the window by the pointer, whose helper it shares
  with `image-preview`, and Edge to write an HTML page as a PNG there. To learn
  whether a file has a default program, it asks the system with `osascript` on
  macOS, `xdg-mime` and `gio` on Linux, and PowerShell on Windows and under WSL.
  On a click it starts that program or the file manager. For a file that opens
  beside the conversation, Claude Code itself reads the file and handles the
  clicks. On Linux the plugin runs `dbus-send` to check for a file manager that
  supports `org.freedesktop.FileManager1`, so the card mentions Alt-click only
  where it works.
- `image-preview` and `quick-peek` each run `claude plugin list --json` once
  when Claude Code starts, to find a plugin from another marketplace with the
  same name as one of the two. They run `claude plugin uninstall` only when you
  choose Remove the other. If you choose Keep both, the plugin that asked saves
  that in its own store.
- `security` is a set of instructions and runs nothing itself. Claude does the
  work: it reads files, runs commands and connects to your servers under your
  permissions in Claude Code, as in any other session. The skill tells Claude
  not to change anything on live servers and never to print secrets, only how
  many there are and how long they are. Claude saves the threat model and the
  report with your project's documents. In a public repository these files would
  show attackers where to look, so until every vulnerability is fixed, the skill
  tells Claude to ask you where else to save them.

image-preview and quick-peek send nothing over the network. When one can't do
part of its work (quick-peek can't read a reply, image-preview can't read the
prompt box or open its window), it does without that part and writes the cause
to the Claude Code debug log, which `claude --debug` turns on. An image that
can't be read shows the reason on its card. If the viewer or the default program
can't open a file, the file manager shows it; if that can't start either, the
click does nothing.

## Updates

quotaline updates itself. Once a day, in the background, it asks GitHub for
the latest release, checks the archive against its checksum and puts the new
program in place of the old one. It uses the system's `curl` and `tar`.
`quotaline --update` does the same at once and says how it went. Set
`QUOTALINE_NO_UPDATE=1` to turn the daily check off. A version before 0.1.14
can't update itself, so repeat steps 1 and 2 of
[Install quotaline](#install-quotaline) once, and on macOS its `xattr`
command; one built from source is updated by building it again.

Claude Code doesn't update plugins from a third-party marketplace on its own.
Turn that on in `/plugin`, on the Marketplaces tab, or in
`~/.claude/settings.json`:

```json
"extraKnownMarketplaces": {
  "claude-code-kit": {
    "source": { "source": "github", "repo": "profax/claude-code-kit" },
    "autoUpdate": true
  }
}
```

To update them by hand, run these in a terminal, outside Claude Code, and
then restart Claude Code:

```
claude plugin update image-preview@claude-code-kit
claude plugin update quick-peek@claude-code-kit
claude plugin update security@claude-code-kit
```

## Known limitations

- The fullscreen interface is a research preview in Claude Code. Without it
  image-preview and quick-peek stay out of the way and draw nothing.
- On Windows over SSH, Claude Code turns the fullscreen interface off. Use a
  local terminal there.
- quick-peek links the paths in a reply's paragraphs and lists. A path in a
  table, a heading, a quote or a code block stays plain text.
- While the transcript is scrolled back, Claude Code keeps its last row for
  the Jump to bottom button. An `[Image #N]` label on that row opens no card;
  scroll by a line and it does.
- The weekly limit of a single model, and the numbers before a session's
  first reply, come from a server endpoint that Claude Code uses but doesn't
  document. If it changes, the line falls back to what Claude Code reports.
- On macOS, the first time quotaline reads the login, macOS may ask whether
  `security` may use the Claude Code entry in your keychain. Choose Always
  Allow. quotaline waits for the keychain for a second and a half and then
  shows the line without the server's numbers, trying again five minutes
  later.

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md). Security reports go through
[SECURITY.md](SECURITY.md). Built with Claude Code.

## License

[MIT](LICENSE), except one file. The list of requirements in the security
plugin,
[asvs-l1-l2.md](plugins/security/skills/security/references/asvs-l1-l2.md), is
adapted from OWASP ASVS 5.0.0, © 2008-2025 The OWASP Foundation, and stays under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

`image-preview` and `quick-peek` started from the plugins of the same names in
[better-claude](https://github.com/midudev/better-claude) by Miguel Ángel
Durán, also MIT; its notice is in [plugins/LICENSE](plugins/LICENSE).

Starting with the release after 0.1.15, each quotaline archive also carries
the licenses of the libraries built into the program, in
`THIRD-PARTY-LICENSES.txt` and `COPYRIGHT-library.html`.
