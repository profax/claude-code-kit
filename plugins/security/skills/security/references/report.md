# Verification report

Keep it in the project (`docs/security-review-<date>.md`), but not in a public
repository while a finding is open. The reader is the
owner of the project, not a security specialist: plain words first, IDs
second.

```markdown
# Security verification: <project>, <date>

## Summary
Three to five sentences: what was checked, how many requirements, how many
fail, the worst finding in plain words, what to fix first.

## Scope
Project kinds and tags used; ASVS sections in scope and out of scope with
the reason; commit checked; live hosts checked and from where; what was
not checked and why; which parts another report covers, with its date.

## Findings
One block per finding, worst first. One cause that fails several
requirements is one finding; missing documents are one finding together:
### <n>. <what is wrong, in plain words>
- Requirement: <ASVS id, X1 to X4, or customer item>
- Where: <file:line, URL, server setting>
- Evidence: <command and its output, or the code lines, with secrets and
  personal data replaced by [redacted]>
- Impact: <who can do what>
- Fix: <the change, and the test that fails before it>
- Status: open | fixed in <commit>, deployed or not | accepted by <who>, <date>

## Decisions
What only the owner can decide, one question each: options, what each costs,
your advice. Empty when there is nothing to decide.

## Requirements
Table: id | verdict (pass, partial, fail, fixed, n/a, not verified) |
evidence in one line. "Fixed" means it failed and the change is in this
branch. "Partial" names the part that fails or was not looked at. "Pass" needs evidence;
without it the verdict is "not verified".

## Customer checklist
If the customer sent one: item | ASVS | covered, stricter or outdated | our
answer. (`beyond-asvs.md`)
```
