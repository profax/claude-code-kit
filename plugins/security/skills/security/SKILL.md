---
name: security
description: Security requirements and verification for web projects and programs, built on OWASP ASVS 5.0 Level 2 plus four extra requirements (tokens stored only as hashes, deployed JavaScript checked against known hashes, mail records on every domain, post-quantum key exchange in outgoing TLS). Threat model on one page, requirement-by-requirement verification of code, live servers and the path from a commit to production, a report with evidence, mapping of a customer's security checklist to ASVS, secure development practice for programs, and a map of Russian regulations. Use when asked whether a site, service, server, deployment pipeline or root script is secure, before deploying a project with sign-in, before releasing a program, when designing a new project, and when a customer sends security requirements or asks whether we meet them.
---

# Security requirements and verification

The requirement set is **ASVS 5.0 Level 1 and Level 2** plus four
requirements ASVS lacks (`references/beyond-asvs.md`, X1 to X4). Level 3
is used only where the user asks for it. If the user keeps their own
security rules (for example a rules file loaded for code), they come first:
they record decisions and past findings this skill cannot know.

Files:
- `references/asvs-l1-l2.md`: the 253 requirements, sections tagged by
  project kind. CC BY-SA 4.0, see its header.
- `references/beyond-asvs.md`: X1 to X4 and mapping of customer checklists.
- `references/programs.md`: secure development for programs and services,
  mapped to the processes of GOST R 56939-2024.
- `references/threat-model.md`, `references/report.md`: templates.
- `references/ru-norms.md`: Russian regulations (personal data law, FSTEC
  orders, software registry); in Russian.

Check only systems the user owns or has permission to test. If it is not
clear whose a host is, ask before the first request to it.

## 1. Scope

Name the project kinds and conditional tags from the code, not from the
README:

| Kind | Tag | Signs in the code |
|---|---|---|
| static site | `site` | static build output, no server routes |
| site from editable content | `cms` | content collections edited in an admin, markdown or HTML fields rendered on pages |
| anything with sign-in | `login` | sessions, password or passkey handlers, roles |
| backend service or API | `api` | HTTP handlers, queues, webhooks |
| program people install | `program` | desktop or CLI binary, updater, installer |
| file upload or download | `files` | multipart handlers, storage paths |
| OAuth, OIDC, SAML or other single sign-on | `oauth` | authorization server, client, token endpoints, SAML assertions |
| GraphQL, WebSocket, WebRTC | `graphql`, `websocket`, `webrtc` | the libraries in the lockfile |

Every project also gets `all`. Write the tag list at the top of the report.
A project counts as `login` only when it handles the sign-in itself; behind
someone else's sign-in, name whose it is.

When several applications share a server or a domain, draw the line first:
which one this report covers and which have a report of their own. Do not
repeat a verified part: cite its report, its date and commit. Do re-check
every finding that earlier reports left open, and everything the
applications share (origin, proxy, database, cache, deployment).

List the live hosts and how to reach them; if production must be checked
from the server itself (firewalls, rules about where requests come from),
plan the commands to run there. Ask early for the access the live checks
need (root for logs, grants and effective settings), and say what stays
unchecked without it.

The threat model and the report go where the project keeps its documents;
the paths in the templates are defaults. If the repository is public, keep
both out of it while a finding is open: they show an attacker where to look.
Ask the user where to put them.

## 2. Threat model

Fill a copy of the template `references/threat-model.md` in the project's
documents, from the code and live configuration.
It decides where to look first: entry points that cross a trust boundary
get read line by line; the rest are checked by requirement.

## 3. Requirements in scope

```
grep -nE '^### .*tags:.*\b(all|login|api)\b' "${CLAUDE_SKILL_DIR}/references/asvs-l1-l2.md"
```

with the tags from step 1. When Claude Code doesn't let `grep` out of the
project, open the file with the Read tool and pick the sections by the
`[tags: ...]` in their headings. Add X1 to X4 from `beyond-asvs.md`; for a
program add `programs.md`. A requirement that does not apply is marked
`n/a` with a reason in one line, never silently dropped. A static site has
about 40 in scope, a site edited in an admin about 110, a project with a
sign-in about 200: one row of the table may hold several IDs with the same
evidence. Before handing over, count by script that every ID in scope
appears exactly once.

## 4. Verify

Automated first, then by hand.

- **Scanners** the project already has (dependency audit, secret scan, SAST,
  header checks). Their findings are leads: open each line. Drop findings in
  files outside the reviewed commit. Open the reasons on suppressed findings
  too: a suppression is a claim like any other. For a vulnerable dependency,
  find the input that triggers it and compare its size with the body limits of
  the routes that reach it: that decides the severity, the upgrade is due
  either way.
- **Live checks** from where production allows: response headers on every host
  (CSP, cookies, `Server`, `Cache-Control` on signed-in pages, HSTS), TLS
  versions offered, error pages, directory listings, exposed `.git`, `.env` or
  backups (ask for the status and size only, never the body); MX, SPF, DKIM
  and DMARC of every domain of the project, with mail or without (X3); the key
  exchange a program offers on its own connections (X4). Take headers from
  errors too (a POST to a page, a rate-limited or failed upstream request):
  proxies build those apart from the site's own headers. Look for a limit on
  sign-in attempts on every host, not only the main one: first in the code and
  configuration. Before a check that writes data or repeats sign-in attempts,
  ask the user and use a test account. Never provoke a failure in production.
- **Live checks on the server**, read-only: the database role of every
  service and its grants down to columns (an exposed service sharing the
  admin's role can rewrite accounts); copies of secret files next to the
  real one; active test accounts and accounts with unusable passwords;
  what the cache or session store holds (X1); memory and task limits of
  each service; timers that install software;
  what the proxy's access log, its separate error log and reports built from
  them keep (query strings, tokens in paths, secret headers of webhooks) and
  who can read them; secrets passed as command-line arguments, which every
  account sees in the process list. Print counts, lengths and flags, never
  values, and never a raw process list. Do not open a secret file to find out
  whether a secret seen in a log is valid: the response status logged with
  that request shows whether it was accepted.
- **The path from a commit to production**, which ASVS barely covers. List
  everyone and everything that can push (people, bots, the token of an
  admin panel that commits content) and follow each push to the server:
  - Does the server deploy the commit the checks passed, or the head of the
    branch at that moment?
  - Does a check that rejects a push also keep the rejected commit out of
    the next deployment (a later push by a trusted person, a scheduled or
    manual run, a commit message that skips CI)?
  - Does a path filter look at the file mode as well as the name? A symbolic
    link with an allowed name publishes a file of the build machine.
  - What runs on the build machine from an unreviewed change (install
    scripts, a pull request's branch that a bot may push to), and what else
    is kept on that machine?
  - Can the check be fooled by git itself: a rewritten history whose common
    ancestor is already spoiled, a tag named like the remote branch, quoted
    file names? Does it stop when the data it relies on comes back empty?
  Prove a bypass by running the guard's own script against a throwaway
  repository; that run becomes the regression test.
- **Privileged jobs over a service's files.** For every root script and
  timer, look at who owns the directories it writes, copies, deletes or runs
  from. If a service account owns them, a link planted by a compromised
  service turns the next run into root access to any file. The same goes for
  a configuration tool that sets owners, a unit's `ExecStartPre=+` and an
  `EnvironmentFile` inside such a directory: root follows the link. The fix
  is to do that part as the service account, with the environment cleared
  before the switch: a process's environment is readable by its user.
  Reproduce it in a container.
- **Emergency procedures.** Revoking access, restoring a backup and the
  off switch need accounts, grants and paths that a migration can remove
  without anyone noticing. Check that each one still exists on the live
  server, and that "could not look" is not reported as "nothing there". Only
  look: never run one of these procedures in production. Suggest that the
  user try them on a copy, since a drill shows more than reading.
- **By hand** for logic no scanner sees: how tokens are stored (X1),
  Origin or Fetch Metadata checks on state-changing routes, re-authentication
  before changing sign-in factors, authorization on every object, where
  editor or CMS content is rendered without sanitizing (`set:html`,
  `innerHTML`, `dangerouslySetInnerHTML`, markdown with raw HTML, JSON in
  `<script>` without escaping `<`), which apps share an origin, how third
  party releases are fetched and pinned, how far an archive or a document
  fetched from outside can expand in memory (a download limit does not
  bound it), whether every limiter counts an IPv6 client by /64, whether a
  chat bot checks the chat and the sender on button presses as it does on
  commands (the client sends the button data and can change it), whether a
  value an admin panel stores ends up in a shell command elsewhere.

Every verdict carries evidence: the file and lines, or the command and its
output, with secrets and personal data replaced by `[redacted]`. "Pass"
without evidence is "not verified". When the output shows that the requirement
is met, that is a pass; do not ask for proof beyond its text. Evidence that
covers only some of the places it names is "partial" with the rest listed, and
"not verified" is left for no evidence at all.

The threat model is a draft of the same review: a control named in it is not
evidence, and an accepted risk counts only with a dated decision behind it.

A project with a sign-in or its own API is split; a static site with a small
service is verified by one agent, and only the refuting step applies.

- **Split by ASVS chapter across worker subagents.** One brief file they all
  read holds the tag list, the threat model, this procedure and the live
  facts already collected. Each writes its verdicts to a file and returns the
  counts and the failures.
- **The worker on authorization** also writes a table of every route:
  handler, permission, how the object is narrowed.
- **Then one refuting subagent**, before the report is final and again after
  any fixes, on the session's model unless the user's instructions name
  another for judging, gets every `fail` and a sample of `pass` verdicts, with
  the code and the fixes, and tries to prove each wrong. A fix is new code on
  the attack surface: expect the first version of a guard to have a way around
  it. Among the passes it takes at least a dozen handlers that accept an
  object id and follows the id down to the query, writes first: a missing
  check on one write hides behind neighbors that all have it. Keep what
  survives; name what it overturned.

## 5. Report and fixes

Write the report into the project's documents from the template
`references/report.md`. Findings worst first, in plain words.

Report first. Change code, commit, deploy or touch a server only after the
user agrees, and fix what they choose. Each fix starts with a test that fails
on the current code, then the change; where no test can be written, the live
check that shows it fixed. Until the change is deployed, the report says
"fixed in <commit>, not deployed" and names what stays exposed meanwhile. A
class of finding that can recur gets a check in CI or a linter rule, not only
a fix in one place.

## 6. Customer checklist

When the customer sends their own security measures, map each to ASVS per
`beyond-asvs.md`: covered, stricter (do it), or outdated (do the ASVS way
and explain why in the answer). Restate the measures in your own words in
anything published; answer the customer item by item.

## 7. Regulations

If personal data of people in Russia is processed or the program goes to
the Russian software registry, add `references/ru-norms.md`: which norms
apply, the protection level, what documents the operator needs. Legal
conclusions ("the law requires") go through a legal review, not this map.
