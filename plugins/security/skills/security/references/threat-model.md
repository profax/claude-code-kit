# Threat model on one page

Write it before verification and keep it next to the code
(`docs/threat-model.md`), but not in a public repository while it names an
open gap. One page: if it grows, the system has grown and
deserves a second look, not a longer document. Fill every section from the
code and the live configuration, not from memory.

```markdown
# Threat model: <project>, <date>

## What it is
One paragraph: who uses it, what it does, where it runs.

## Assets
What an attacker wants, most valuable first: personal data (which fields,
how many people), credentials and tokens, money flows, signing keys, the
ability to run code on the server or the user's machine, the brand.

## Entry points
Every way data gets in, each with who can reach it:
- public HTTP routes (anonymous), signed-in routes (by role)
- forms, file uploads, webhooks, email intake
- admin and CMS editors (whose HTML ends up on public pages?)
- background jobs fetching outside content
- update channel, CI and deploy keys, the build supply chain
- local IPC, privileged helpers (programs)

## Trust boundaries
Where data crosses from less trusted to more trusted: browser to server,
editor content to public page, one subdomain to another, service to
database, server to third-party API, release server to user's machine.

## Threats
Table: entry point | what goes wrong | impact | control in place | gap.
Walk each entry point with: spoofing, tampering, repudiation, information
disclosure, denial of service, elevation of privilege. Keep only the rows
with a plausible attacker.

## Decisions
Risks accepted on purpose, by whom and when.
```

Threats that are easy to miss, worth checking every time:
shared origin between a public site and an admin panel; CMS content
rendered as raw HTML; session tokens stored in clear in a cache; state
changes without an Origin check behind only `SameSite=Lax`; adding a new
sign-in factor without re-authentication; servers that self-update third
party software from "latest" without a hash, command-line tools a service
calls included; a public service that uses the admin panel's database role;
a write that takes an object id and checks less than the read beside it;
an importer that unpacks an uploaded file without a limit on the expanded
size; secrets in query strings and webhook headers kept by the
access log; a pipeline that checks a pushed commit but deploys the head of
the branch; root timers that write into a directory owned by a service; a
chat bot that checks who sent a command but not who pressed a button; an
emergency procedure that no longer works.
