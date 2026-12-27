# Programs and services: secure development

For desktop and command-line programs, agents, and network services that
people install. ASVS covers what the running program must do; this file
covers how it is built and shipped, in the part a small team can carry.

The practices follow the Russian national standard GOST R 56939-2024,
"Information protection. Secure software development. General
requirements" (in force since 20.12.2024, replaces GOST R 56939-2016).
It sets 25 processes, clauses 5.1 to 5.25; each has goals, requirements
and artifacts that prove them. The same groups appear in NIST SSDF, OWASP
SAMM and Microsoft SDL, so the list works outside Russia too. Process
names below are our translation; the standard has no official English
text.

- Text: [Rosstandart
  record](https://protect.gost.ru/gost/details/f3818925-a96f-4f55-96e9-46b44720ee64)
  (status, order No. 1504-st of 24.10.2024), [full text, unofficial
  copy](https://meganorm.ru/mega_doc/norm_update_01022025/gost-r_gosudarstvennyj-standart/0/gost_r_56939-2024_natsionalnyy_standart_rossiyskoy.html).
- The standard is voluntary. Clause 4.14: once a contract, specification
  or regulation requires conformance to it, every requirement becomes
  mandatory except those worded "recommended" or "may". Clause 4.15 lets a
  specification name only some processes. So: follow it as a way of
  working, do not claim conformance, and when a customer asks for it, agree
  in writing on the list of processes, as 4.15 allows.

Each item: what to have, how to check it exists and works, and the GOST
clauses it covers.

1. **Security requirements.** ASVS Levels 1 and 2 and X1 to X4 from
   `beyond-asvs.md`, where they apply, are the requirement set; each has an id,
   a status and a date in the verification report (`report.md`). Check: the
   report exists for the current release and names every requirement in scope.
   GOST 5.3; the report also covers 5.18 and 5.19 (testing against the
   requirements).
2. **Threat model on one page** (`threat-model.md`): assets, entry points,
   trust boundaries, what an attacker gains at each, and the list of
   parsers and interfaces that need fuzzing or a closer review. Check: the
   file exists with the project's documents (not in a public repository while
   it names an open gap), is dated, and names every network
   listener, update path and privileged helper the code actually has.
   GOST 5.7 (threat model, attack surface, list of targets); the
   architecture part of 5.6.
3. **Least privilege.** No root or admin at runtime unless the feature
   needs it; a privileged helper takes a narrow, validated command set, not
   arbitrary arguments; local IPC checks the peer (socket permissions, peer
   credentials, named-pipe ACL). Check: list every place the program
   elevates and what input crosses into it. GOST 5.6 (security principles
   of the architecture, 5.6.3.1).
4. **Coding rules and static analysis.** Compiler warnings as errors,
   linter config kept in the repository (`clippy -D warnings`, `go vet`,
   `staticcheck`), a pattern scanner with project rules (semgrep), all in
   CI on every change; each suppression carries a reason. Check: CI fails
   on a new warning; the tool list with versions is written down. GOST 5.8,
   5.10.
5. **Review of changes.** Every change to code on the attack surface is
   read by someone who did not write it, a person or a separate review
   pass, before release. Check: the review is recorded on the change.
   GOST 5.9.
6. **Version control, issues and CI.** All code, build scripts and
   configuration in version control; defects and change requests tracked
   with an id, affected version and status; a fix links to its issue.
   Check: a release tag points to a commit, and the commit to the issues it
   closes. GOST 5.4, 5.5, clause 4.13.
7. **Access to the source.** Protected main branch, no direct pushes, two-factor
   sign-in for everyone with write access, signed tags for
   releases. Check: the branch rules and the list of people with write
   access. GOST 5.14.
8. **Developer secrets.** No secrets in code or configuration; every
   change scanned (gitleaks or similar) in CI and before commit; secrets
   kept in a secret store or encrypted files, given to CI as masked
   variables. Check: the scanner runs on the full history once and on
   every change after. GOST 5.15.
9. **Build.** Toolchain pinned (`rust-toolchain.toml`, Go version in
   `go.mod`), builds with `--locked`, release builds only in CI from a
   tag, CI actions pinned to a commit hash, build logs and artifacts kept
   for the support period; reproducible where the toolchain allows. Check:
   rebuild a release tag on a clean runner and compare. GOST 5.12, 5.13.
10. **Dependency policy.** Rust: `cargo deny check` with advisories, bans,
    licenses and sources (only crates.io and named git sources; `ring` banned,
    X4 in `beyond-asvs.md`); Go:
    `govulncheck`; Node: lockfile only, `npm ci`. No prebuilt third-party
    binaries without a pinned hash. Check: the command runs in CI and fails
    the build. GOST 5.16, 5.17 (supply chain).
11. **Inventory of components (SBOM)** for every release: `cargo
    cyclonedx` or `cargo auditable build` (the binary carries its
    dependency list). Check: the release assets include it, or
    `cargo audit bin <binary>` reads it. GOST 5.16.2.2.
12. **Fuzzing of parsers** that take outside input (config import, links,
    protocol messages, file formats): `cargo fuzz` targets, run for a
    fixed time in CI or before release. Check: targets exist for each
    parser named in the threat model, and the corpus is kept. GOST 5.11.
13. **Tests that act as an attacker.** Security tests in the suite for
    each requirement that code can show (refused input, wrong peer, expired
    token), plus a scan of the running service (ZAP or similar) for
    network services. Check: the tests fail on the old code when a hole is
    fixed. GOST 5.18, 5.19.
14. **Signed releases and updates.** The updater verifies a signature made
    with a key that never lives on the build runner unattended; the signed
    payload includes the version, and the updater refuses a version lower
    than the installed one (rollback protection) and a signature for
    another product or channel. Users can check a download by a published
    hash or signature. Check: tamper one byte, sign an older version, and
    swap channels; each must be refused, with a test per case. GOST 5.20.2.3,
    5.20.2.4, 5.21.
15. **Secrets on the user's machine** in the OS keychain or a file readable
    only by the user; never in logs, crash reports or command lines. Check:
    grep the logging calls around secrets; inspect file modes after a fresh
    install. A product requirement, so GOST 5.3 through the ASVS set.
16. **`SECURITY.md`** with a private reporting channel, a response time,
    and the supported versions with their end-of-support dates; GitHub
    private vulnerability reporting on for public repositories. Users are
    told of security updates in release notes and, for a known hole without
    a fix yet, of a workaround. GOST 5.22.2.3, 5.22.2.5, 5.23, 5.25.2.2.
17. **Vulnerability log**: each reported or found issue with date, affected
    versions, fix version, and whether users were told. Advisories for the
    dependencies of released versions are checked on a schedule, not only
    at build time. Some software registries require this log per product;
    keep it from the first release. GOST 5.23, 5.24.
18. **Release checklist**: tests and the dependency policy pass, SBOM
    attached, signature verified on a clean machine, known unfixed defects
    listed with their security impact, changelog names security fixes, the
    threat model was reread for the changes in this release, and a copy of
    each released version is kept. GOST 5.20.2.1, 5.20.2.2, 5.21.2.2,
    5.21.2.3, 5.7.2.4.

For network services add the ASVS sections tagged `api` and, if there is a
sign-in, `login`.

## GOST processes not taken, and why

- **5.1 Planning** (status review, resource needs, development and rollout
  plans) and **5.2 Staff training** (training plans and records): written
  for an organization with departments; a small team keeps the open items
  in its task tracker.
- **Separate regulations per process** (clause 4.12): the standard wants a
  written regulation for each process. This file and the project's own
  docs stand in for them; enough for a way of working, not for an audit.
- **5.13.2.3, 5.13.2.4** in full: a diagram of the build environment and
  tamper-evident audit logs of every build action with a fixed retention.
  CI logs and release attestations cover part of it.
- **5.17.2.2** (control of contracts with suppliers) and **5.22.2.1,
  5.22.2.2, 5.22.2.4** (a support service and its staff training): no
  supplier contracts and no support staff to control.
- **Annex A** (initializing the processes): informative, not checked in an
  audit (clause 4.16).

Take them up when a customer or a regulation requires conformance
(clause 4.14), together with the regulations for every process.
