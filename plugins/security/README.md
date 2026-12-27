# security

A skill that has Claude check your project against a published list of security
requirements and write a report that backs up every verdict with evidence. The
list is Levels 1 and 2 of the [OWASP Application Security Verification
Standard](https://github.com/OWASP/ASVS) (ASVS) 5.0, plus four requirements the
standard lacks.

```
/plugin install security --marketplace profax/claude-code-kit
```

It needs Claude Code 2.1.325 or later. Ask Claude whether your project is
secure, or type `/security:security`. The
[claude-code-kit README](https://github.com/profax/claude-code-kit#security)
says what a review covers and what it doesn't.

## What's inside

| File in `skills/security/` | Contents |
|---|---|
| `SKILL.md` | The steps of a review, from its scope to the report and the fixes |
| `references/asvs-l1-l2.md` | The 253 ASVS requirements of Levels 1 and 2, marked with the kinds of project they apply to |
| `references/beyond-asvs.md` | The four extra requirements, and how to answer a customer's security questionnaire |
| `references/programs.md` | How to develop and release a program or service securely |
| `references/threat-model.md`, `references/report.md` | Templates |
| `references/ru-norms.md` | Russian regulations that apply to developers, in Russian. Claude reads it only for a project that handles the personal data of people in Russia or will be listed in the Russian software registry |

## License

MIT, except `references/asvs-l1-l2.md`. That file is adapted from ASVS 5.0.0, ©
2008-2025 The OWASP Foundation, and stays under [CC BY-SA
4.0](https://creativecommons.org/licenses/by-sa/4.0/): if you share a changed
copy of it, name the source, say what you changed, and keep the same license.
The requirements keep the wording of the standard. What differs, such as the
Level 3 requirements left out and the tags added, is listed at the top of the
file.
