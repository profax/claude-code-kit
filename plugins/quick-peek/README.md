# quick-peek

Paths in Claude's replies become underlined links. Hover one for a card with
the file's size, age and first lines. In Ghostty, kitty and iTerm2 3.5 or
later the card shows a picture, the first page of a PDF, or an HTML page as a
picture; tmux [needs two settings](../../README.md#image-preview) for that. On
Windows and under WSL, pictures and HTML pages open in a window by the pointer.

Click a text file or a picture in your project to open it beside the
conversation, Alt-click to show it in the file manager. Claude Code opens files
beside the conversation from version 2.1.335 on, in a project under Git and a
terminal at least 110 columns wide. On such a file Alt-click does nothing under
WSL, or on Linux if the file manager doesn't support
`org.freedesktop.FileManager1`. Click any other path to show it in the file
manager, Alt-click to open it. A `file://` address works the other way round:
click opens it. Programs and scripts are never run, and files that hold secrets,
such as `.env`, show no lines.

```
/plugin install quick-peek --marketplace profax/claude-code-kit
```

It needs Claude Code 2.1.325 or later and its fullscreen interface (`/tui
fullscreen`). The [claude-code-kit README](https://github.com/profax/claude-code-kit#quick-peek)
describes it in full and lists its
[known limitations](https://github.com/profax/claude-code-kit#known-limitations).
