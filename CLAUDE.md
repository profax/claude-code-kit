# claude-code-kit

Three Claude Code plugins (`plugins/`: two in TypeScript, and `security`, a
skill) and a status line (`quotaline/`, Rust). Read `CONTRIBUTING.md` first:
it has the layout, the checks to run before a commit, and the conventions.

- The plugins must load on the Claude Code version pinned in `package.json`.
  Before you call an engine API, check that this version has it: one unknown
  call keeps the whole module from loading.
- A plugin never blocks the prompt: a hook that gates an event (`prompt.submit`)
  carries a `.catch` that passes the event on.
- quotaline reads the login token and must send it nowhere but
  `api.anthropic.com` and the test server on this machine that `QUOTALINE_API`
  names (`http://127.0.0.1:<port>`, nothing else). The test
  `login_goes_only_to_anthropic_or_this_machine` guards this; do not weaken it.
- `quotaline --setup` changes only `statusLine` in the settings and replaces
  another program's status line only after the user's yes.
- A part of the kit that finds another plugin, skill or program doing the
  same job warns that they may conflict and offers to keep only the kit's.
  It removes the other only after the user's yes, says what goes and from
  where, and never uninstalls another program: it tells how.
- `plugins/security` says nothing about the projects, servers or customers it
  was tried on. The requirements in its `asvs-l1-l2.md` keep the wording of the
  OWASP release, and the file keeps its CC BY-SA 4.0 header.
- User-facing text is plain American English: short, direct, no exclamation
  marks. `README.ru.md` mirrors `README.md`; change both in the same commit.
- The repository's social preview (`docs/logo/social-preview.html`, its PNG)
  says what the README says: a change to the parts or the tagline makes the
  PNG again in the same commit, and the owner uploads it under Settings,
  General, Social preview. `cargo test -p checks` catches a stale page or PNG,
  not the uploaded copy.
- Commits carry no co-author lines and no tool signatures.
