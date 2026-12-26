# quick-peek

Paths in Claude's replies become underlined links. Hover one for a card with
the file's size, age and first lines. In Ghostty, kitty and iTerm2 3.5 or
later the card shows a picture, the first page of a PDF, or an HTML page as a
picture; tmux [needs two settings](../../README.md#image-preview) for that. On
Windows and under WSL, pictures and HTML pages open in a window by the pointer.

Click code or text in your project to open it beside the conversation. HTML
pages, pictures, documents, video and audio open in their default programs.
Folders, programs, files that hold secrets and types quick-peek doesn't know
show in the file manager. A click never runs a program or a script.

Alt-click shows any path in the file manager. On a file that opens beside the
conversation it does nothing under WSL, or on Linux if the file manager doesn't
support `org.freedesktop.FileManager1`. Claude Code opens files beside the
conversation from version 2.1.335 on, in a project under Git and a terminal at
least 110 columns wide. The card of a file that holds secrets, such as `.env`,
shows no lines.

```
/plugin install quick-peek --marketplace profax/claude-code-kit
```

It needs Claude Code 2.1.325 or later and its fullscreen interface (`/tui
fullscreen`). The [claude-code-kit README](https://github.com/profax/claude-code-kit#quick-peek)
describes it in full and lists its
[known limitations](https://github.com/profax/claude-code-kit#known-limitations).
