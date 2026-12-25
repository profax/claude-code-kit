# quick-peek

Paths in Claude's replies become underlined links. Hover one for a card with
the file's size, age and first lines. In Ghostty, kitty and iTerm2 3.5 or
later the card shows a picture, the first page of a PDF, or an HTML page as a
picture; tmux [needs two settings](https://github.com/profax/claude-code-kit#image-preview) for that. On
Windows and under WSL, pictures and HTML pages open in a window by the pointer.

Click a path to show the file in the file manager, Alt-click to open it. A
`file://` address works the other way round: click opens it. Programs and
scripts are shown in their folder instead, and files that hold secrets, such
as `.env`, show no lines.

```
/plugin install quick-peek --marketplace profax/claude-code-kit
```

It needs Claude Code 2.1.325 or later and its fullscreen interface (`/tui
fullscreen`). The [claude-code-kit README](https://github.com/profax/claude-code-kit#quick-peek)
describes it in full and lists its
[known limitations](https://github.com/profax/claude-code-kit#known-limitations).
