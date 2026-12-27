//! What must not get into the repository, in any tracked file or commit
//! message: text in Russian outside the files written in it, a path into
//! somebody's home folder, and tool signatures in commits. And the facts
//! written down in several files, which must agree. Review misses these; a
//! test does not.

use std::path::Path;
use std::process::Command;

use serde_json::Value;

/// The skill's map of Russian regulations. The acts exist only in Russian, and
/// a report has to use their exact terms.
const RUSSIAN_ACTS: &str = "plugins/security/skills/security/references/ru-norms.md";

/// The only files written in Russian.
const RUSSIAN: &[&str] = &["README.ru.md", RUSSIAN_ACTS];

/// Cyrillic that belongs where it is: `(file, text)`. The link to the Russian
/// README, and test data for prompts typed in Russian, where a letter's width
/// decides the column of a chip.
const CYRILLIC_DATA: &[(&str, &str)] = &[
    ("README.md", "Русский"),
    (
        "plugins/image-preview/hooks/register.test.tsx",
        "что за цвета тут",
    ),
];

/// Home folders the examples and the test data are allowed to name.
const SAMPLE_USERS: &[&str] = &["ana", "you", "user", "john", "John", "runner", "Shared"];

/// Signatures that tools add to commits and files.
const SIGNATURES: &[&str] = &["Co-Authored-By", "Generated with", "\u{1f916}"];

fn root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("the crate sits in the repository root")
}

fn git(args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(root())
        .output()
        .expect("git runs");
    assert!(out.status.success(), "git {args:?} failed");
    String::from_utf8_lossy(&out.stdout).into_owned()
}

/// Tracked files that are not UTF-8 text, and so are not searched. Text in
/// another encoding would pass every check unread: a file that fails to
/// decode is an error unless it is here.
const BINARY: &[&str] = &[
    "docs/logo/logo-300.png",
    "docs/logo/logo.png",
    "docs/logo/social-preview.png",
    "docs/readme/header.en.png",
    "docs/readme/header.ru.png",
    "docs/screenshot.png",
];

/// Tracked files with their text. This file is left out: it has to spell
/// what it looks for. A file deleted from the working tree has no text to
/// get into a commit; any other file that is listed and can't be read, as in
/// a sparse checkout, fails the checks. So every file is read, and no count
/// of them is needed to tell that the checks saw the repository.
fn tracked() -> Vec<(String, String)> {
    let listed = git(&["ls-files", "-z"]);
    // Outside this repository's own tree, as in an unpacked source archive
    // inside another repository, git lists nothing or another tree's files
    assert!(
        listed
            .split('\0')
            .any(|name| name == "checks/tests/repo.rs"),
        "git doesn't list this repository's files here"
    );
    let deleted = git(&["ls-files", "-z", "--deleted"]);
    let deleted: Vec<&str> = deleted.split('\0').collect();
    let mut files = vec![];
    let mut unread = vec![];
    for name in listed.split('\0') {
        if name.is_empty() || name == "checks/tests/repo.rs" || deleted.contains(&name) {
            continue;
        }
        match std::fs::read(root().join(name)) {
            Ok(bytes) => match String::from_utf8(bytes) {
                Ok(text) => files.push((name.to_owned(), text)),
                Err(_) if BINARY.contains(&name) => {}
                Err(error) => unread.push(format!("{name}: {error}")),
            },
            Err(error) => unread.push(format!("{name}: {error}")),
        }
    }
    assert!(
        unread.is_empty(),
        "files the checks can't read: {unread:#?}"
    );
    files
}

fn read(name: &str) -> String {
    std::fs::read_to_string(root().join(name)).unwrap_or_else(|error| panic!("{name}: {error}"))
}

fn json(name: &str) -> Value {
    serde_json::from_str(&read(name)).unwrap_or_else(|error| panic!("{name}: {error}"))
}

/// The folders of the plugins, such as `plugins/quick-peek`: those with a
/// tracked `.claude-plugin/plugin.json`.
fn plugins() -> Vec<String> {
    let found: Vec<String> = git(&["ls-files", "-z", "plugins"])
        .split('\0')
        .filter_map(|name| name.strip_suffix("/.claude-plugin/plugin.json"))
        .map(str::to_owned)
        .collect();
    assert!(!found.is_empty(), "no plugin.json under plugins/");
    found
}

/// The plugins with code of their own, which started from the same MIT code
/// and share modules. The others hold only a skill.
fn hook_plugins() -> Vec<String> {
    let listed = git(&["ls-files", "-z", "plugins"]);
    let found: Vec<String> = plugins()
        .into_iter()
        .filter(|plugin| {
            listed
                .split('\0')
                .any(|name| name.starts_with(&format!("{plugin}/hooks/")))
        })
        .collect();
    assert!(found.len() >= 2, "fewer than two plugins with hooks");
    found
}

fn is_version(text: &str) -> bool {
    let parts: Vec<&str> = text.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
}

/// The versions `text` names right after `prefix`, as in "Claude Code
/// 2.1.325 or later".
fn versions_after(text: &str, prefix: &str) -> Vec<String> {
    text.match_indices(prefix)
        .filter_map(|(at, _)| {
            let rest = &text[at + prefix.len()..];
            let end = rest
                .find(|c: char| !(c.is_ascii_digit() || c == '.'))
                .unwrap_or(rest.len());
            let version = rest[..end].trim_end_matches('.');
            is_version(version).then(|| version.to_owned())
        })
        .collect()
}

fn has_cyrillic(text: &str) -> bool {
    text.chars().any(|c| ('\u{400}'..='\u{52f}').contains(&c))
}

/// The user a path names after `marker` (`/Users/`, `/home/`, `\Users\`), if
/// the line has such a path and the user is not a sample one.
fn real_home<'a>(line: &'a str, marker: &str) -> Option<&'a str> {
    line.match_indices(marker).find_map(|(at, _)| {
        let rest = &line[at + marker.len()..];
        let end = rest
            .find(|c: char| !(c.is_alphanumeric() || c == '-' || c == '_' || c == '.'))
            .unwrap_or(rest.len());
        let user = &rest[..end];
        (!user.is_empty() && !SAMPLE_USERS.contains(&user)).then_some(user)
    })
}

#[test]
fn russian_stays_in_the_files_written_in_it() {
    let mut found = vec![];
    for (name, text) in tracked() {
        if RUSSIAN.contains(&name.as_str()) {
            continue;
        }
        for (n, line) in text.lines().enumerate() {
            let mut line = line.to_owned();
            for (file, data) in CYRILLIC_DATA {
                if *file == name {
                    line = line.replace(data, "");
                }
            }
            if has_cyrillic(&line) {
                found.push(format!("{name}:{}", n + 1));
            }
        }
    }
    assert!(found.is_empty(), "Cyrillic text: {found:#?}");
}

#[test]
fn no_path_leads_into_a_real_home() {
    let mut found = vec![];
    for (name, text) in tracked() {
        for (n, line) in text.lines().enumerate() {
            for marker in ["/Users/", "/home/", "\\Users\\", "\\\\Users\\\\"] {
                if let Some(user) = real_home(line, marker) {
                    found.push(format!("{name}:{}: {marker}{user}", n + 1));
                }
            }
        }
    }
    assert!(found.is_empty(), "home paths: {found:#?}");
}

#[test]
fn files_carry_no_tool_signature() {
    let found: Vec<String> = tracked()
        .into_iter()
        .filter(|(_, text)| SIGNATURES.iter().any(|mark| text.contains(mark)))
        .map(|(name, _)| name)
        .collect();
    assert!(found.is_empty(), "tool signatures in: {found:#?}");
}

#[test]
fn commit_messages_carry_no_russian_and_no_signature() {
    let log = git(&["log", "--format=%H%n%B%x00"]);
    let commits: Vec<&str> = log
        .split('\0')
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .collect();
    assert!(!commits.is_empty(), "no commit to read");
    let found: Vec<&str> = commits
        .into_iter()
        .filter(|message| {
            has_cyrillic(message) || SIGNATURES.iter().any(|mark| message.contains(mark))
        })
        .map(|message| message.lines().next().unwrap_or_default())
        .collect();
    assert!(found.is_empty(), "commits to reword: {found:#?}");
}

/// CI runs the plugins on the Claude Code that `package.json` pins, so that
/// is the oldest version they are known to load on. A promise of an older
/// one is never tested, and a module that calls something this version lacks
/// does not load at all.
#[test]
fn one_lowest_claude_code_version_everywhere() {
    let pinned = json("package.json")["devDependencies"]["@anthropic-ai/claude-code"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    assert!(
        is_version(&pinned),
        "package.json must pin an exact @anthropic-ai/claude-code, not {pinned:?}"
    );
    let mut named = vec![];
    for plugin in plugins() {
        let file = format!("{plugin}/.claude-plugin/plugin.json");
        let engine = json(&file)["engines"]["claude-code"]
            .as_str()
            .unwrap_or("none")
            .to_owned();
        named.push((file, engine));
    }
    for readme in ["README.md", "README.ru.md"] {
        let versions = versions_after(&read(readme), "Claude Code ");
        assert!(
            !versions.is_empty(),
            "{readme} names no Claude Code version"
        );
        named.extend(versions.into_iter().map(|v| (readme.to_owned(), v)));
    }
    for plugin in plugins() {
        let readme = format!("{plugin}/README.md");
        let versions = versions_after(&read(&readme), "Claude Code ");
        named.extend(versions.into_iter().map(|v| (readme.clone(), v)));
    }
    let wrong: Vec<&(String, String)> = named
        .iter()
        .filter(|(file, version)| {
            let want = if file.ends_with("plugin.json") {
                format!(">={pinned}")
            } else {
                pinned.clone()
            };
            *version != want
        })
        .collect();
    assert!(
        wrong.is_empty(),
        "package.json pins Claude Code {pinned}, these say otherwise: {wrong:#?}"
    );
}

/// The `version` of the `[package]` table in a Cargo.toml.
fn package_version(manifest: &str) -> Option<String> {
    let mut table = "";
    for line in manifest.lines().map(str::trim) {
        if line.starts_with('[') {
            table = line;
        } else if table == "[package]"
            && let Some(value) = line.strip_prefix("version")
            && let Some(value) = value.trim_start().strip_prefix('=')
        {
            return Some(value.trim().trim_matches('"').to_owned());
        }
    }
    None
}

/// One version covers the kit. A plugin's version decides what `/plugin
/// update` offers, so a release that raised only the program's would reach
/// no plugin user. The release workflow checks the same against the tag;
/// this finds the mismatch on the push that makes it.
#[test]
fn one_version_for_the_kit() {
    let want = package_version(&read("quotaline/Cargo.toml"))
        .expect("quotaline/Cargo.toml has a [package] version");
    let mut named = vec![];
    for plugin in plugins() {
        let file = format!("{plugin}/.claude-plugin/plugin.json");
        named.push((file.clone(), json(&file)["version"].clone()));
    }
    // The marketplace may carry versions too; where it does, they must agree
    let file = ".claude-plugin/marketplace.json";
    let marketplace = json(file);
    let listed = marketplace["plugins"].as_array().into_iter().flatten();
    for version in std::iter::once(&marketplace["metadata"]).chain(listed) {
        if let Some(version) = version.get("version") {
            named.push((file.to_owned(), version.clone()));
        }
    }
    let newest = read("CHANGELOG.md")
        .lines()
        .find_map(|line| line.strip_prefix("## "))
        .and_then(|heading| heading.split_whitespace().next())
        .map(Value::from);
    named.push(("CHANGELOG.md".to_owned(), newest.unwrap_or_default()));
    let wrong: Vec<&(String, Value)> = named
        .iter()
        .filter(|(_, version)| version.as_str() != Some(&want))
        .collect();
    assert!(
        wrong.is_empty(),
        "quotaline is {want}, these say otherwise: {wrong:#?}"
    );
}

/// The plugins with hooks started from MIT code whose notice must go with
/// every copy. An installed plugin is a copy of its own folder, so each folder
/// carries the notice, the same as `plugins/LICENSE`.
#[test]
fn each_plugin_carries_the_license_notice() {
    let notice = read("plugins/LICENSE");
    let listed = git(&["ls-files", "-z", "plugins"]);
    let wrong: Vec<String> = hook_plugins()
        .into_iter()
        .map(|plugin| format!("{plugin}/LICENSE"))
        .filter(|file| {
            !listed.split('\0').any(|name| name == file)
                || std::fs::read_to_string(root().join(file)).ok() != Some(notice.clone())
        })
        .collect();
    assert!(
        wrong.is_empty(),
        "not tracked, or not the same as plugins/LICENSE: {wrong:#?}"
    );
}

/// Modules both plugins with hooks need. Each plugin installs as a folder of its own and
/// can't import from the other, so each carries a copy, and a fix made in one
/// copy must reach the other.
const SHARED_MODULES: [&str; 8] = [
    "base64.d.ts",
    "conflicts.ts",
    "printable.ts",
    "screen.ts",
    "size.ts",
    "system.ts",
    "terminal.ts",
    "window.ts",
];

#[test]
fn shared_modules_are_the_same_in_each_plugin_with_hooks() {
    let mut wrong = Vec::new();
    for module in SHARED_MODULES {
        let copies: Vec<(String, Option<String>)> = hook_plugins()
            .into_iter()
            .map(|plugin| format!("{plugin}/hooks/{module}"))
            .map(|file| {
                let text = std::fs::read_to_string(root().join(&file)).ok();
                (file, text)
            })
            .collect();
        let first = &copies[0].1;
        if first.is_none() || copies.iter().any(|(_, text)| text != first) {
            wrong.push(module);
        }
    }
    assert!(
        wrong.is_empty(),
        "missing or not the same in every plugin: {wrong:?}"
    );
}

const SKILL: &str = "plugins/security/skills/security";

/// Claude opens a reference only by the path SKILL.md gives: a file it doesn't
/// name is never read, and a name without a file stops a review halfway.
#[test]
fn the_skill_names_each_of_its_references() {
    let skill = read(&format!("{SKILL}/SKILL.md"));
    let mut named: Vec<String> = skill
        .match_indices("references/")
        .map(|(at, _)| {
            let rest = &skill[at..];
            let end = rest
                .find(|c: char| !(c.is_ascii_alphanumeric() || "/-.".contains(c)))
                .unwrap_or(rest.len());
            rest[..end].trim_end_matches('.').to_owned()
        })
        .collect();
    named.sort();
    named.dedup();
    let mut kept: Vec<String> = git(&["ls-files", "-z", SKILL])
        .split('\0')
        .filter_map(|name| name.strip_prefix(&format!("{SKILL}/")))
        .filter(|name| *name != "SKILL.md")
        .map(str::to_owned)
        .collect();
    kept.sort();
    assert!(!kept.is_empty(), "no references tracked under {SKILL}");
    assert_eq!(named, kept, "named in SKILL.md against the tracked files");
}

/// The ASVS list is OWASP's, under CC BY-SA 4.0: every copy must name the
/// source, the copyright, the license and the changes, and an installed plugin
/// is a copy of its own folder. ASVS 5.0.0 has 70 requirements at Level 1 and
/// 183 at Level 2; the skill promises all of them.
#[test]
fn the_asvs_list_is_whole_and_carries_its_license() {
    let text = read(&format!("{SKILL}/references/asvs-l1-l2.md"));
    let header = text.split("\n## ").next().unwrap_or_default();
    for needed in [
        "SPDX-License-Identifier: CC-BY-SA-4.0",
        "https://github.com/OWASP/ASVS",
        "The OWASP Foundation",
        "https://creativecommons.org/licenses/by-sa/4.0/",
        "without\nwarranties",
        "Changes from the original:",
    ] {
        assert!(
            header.replace('\r', "").contains(needed),
            "the header lacks {needed:?}"
        );
    }
    let mut ids = vec![];
    let mut levels = [0, 0];
    for line in text.lines().filter_map(|line| line.strip_prefix("- **")) {
        let (id, rest) = line.split_once("** (L").expect("an id and a level");
        match rest.split_once(") Verify ").map(|(level, _)| level) {
            Some("1") => levels[0] += 1,
            Some("2") => levels[1] += 1,
            _ => panic!("{id} has no level or no text"),
        }
        ids.push(id);
    }
    assert_eq!(levels, [70, 183], "requirements at Levels 1 and 2");
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), 253, "an id repeats");

    let license = read("plugins/security/LICENSE").replace('\r', "");
    assert!(
        license.contains(&read("LICENSE").replace('\r', ""))
            && license.contains("https://creativecommons.org/licenses/by-sa/4.0/")
            && license.contains("skills/security/references/asvs-l1-l2.md"),
        "plugins/security/LICENSE must hold the MIT text and name the CC BY-SA file"
    );
    let manifest = json("plugins/security/.claude-plugin/plugin.json");
    assert_eq!(manifest["license"], "MIT AND CC-BY-SA-4.0");
}

/// The anchor GitHub gives a Markdown heading: lower case, spaces as
/// hyphens, other punctuation dropped.
fn anchor(heading: &str) -> String {
    heading
        .to_lowercase()
        .chars()
        .filter_map(|c| match c {
            ' ' => Some('-'),
            c if c.is_alphanumeric() || c == '-' || c == '_' => Some(c),
            _ => None,
        })
        .collect()
}

/// The anchors of the headings in a Markdown text, outside code blocks.
fn anchors(text: &str) -> Vec<String> {
    let mut fenced = false;
    let mut found = vec![];
    for line in text.lines() {
        if line.trim_start().starts_with("```") {
            fenced = !fenced;
        } else if !fenced && let Some(heading) = line.strip_prefix('#') {
            found.push(anchor(heading.trim_start_matches('#').trim()));
        }
    }
    found
}

/// The anchors that `text` links to after `prefix`, as in `](#install`.
fn links_after(text: &str, prefix: &str) -> Vec<String> {
    text.match_indices(prefix)
        .map(|(at, _)| {
            let rest = &text[at + prefix.len()..];
            let end = rest
                .find(|c: char| !(c.is_alphanumeric() || c == '-' || c == '_'))
                .unwrap_or(rest.len());
            rest[..end].to_owned()
        })
        .collect()
}

/// A link to a part of a README must land on the one heading of that part.
/// GitHub gives a repeated heading the anchor of the first one, so a link
/// to the second lands on the wrong section.
#[test]
fn readme_links_lead_to_one_heading() {
    let mut wrong = vec![];
    for readme in ["README.md", "README.ru.md"] {
        let found = anchors(&read(readme));
        for (n, name) in found.iter().enumerate() {
            if found[..n].contains(name) {
                wrong.push(format!("{readme}: two headings #{name}"));
            }
        }
        for link in links_after(&read(readme), "](#") {
            if !found.contains(&link) {
                wrong.push(format!("{readme}: no heading for #{link}"));
            }
        }
    }
    let english = anchors(&read("README.md"));
    // the plugins' READMEs and manifests link into the English README
    for (name, text) in tracked() {
        for link in links_after(&text, "github.com/profax/claude-code-kit#") {
            if !english.contains(&link) {
                wrong.push(format!("{name}: no heading in README.md for #{link}"));
            }
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
}

#[test]
fn anchors_are_the_ones_github_gives() {
    assert_eq!(
        anchor("What it reads, writes and sends"),
        "what-it-reads-writes-and-sends"
    );
    assert_eq!(anchor("Install `quotaline`"), "install-quotaline");
    assert_eq!(anchor("Известные ограничения"), "известные-ограничения");
    assert_eq!(anchors("# a\n```\n# b\n```\n## C d"), ["a", "c-d"]);
}

/// The archives the release workflow builds, as the READMEs name them:
/// `quotaline-<version>-<target>.tar.gz`, or `.zip` on Windows.
fn release_archives() -> Vec<String> {
    let mut found: Vec<String> = read(".github/workflows/release.yml")
        .lines()
        .filter_map(|line| {
            let target = line
                .split("target: ")
                .nth(1)?
                .split([' ', ',', '}'])
                .next()?;
            let kind = if line.contains("os: windows") {
                "zip"
            } else {
                "tar.gz"
            };
            Some(format!("quotaline-<version>-{target}.{kind}"))
        })
        .collect();
    found.sort();
    found
}

/// A release stops when a library has no license text: CI tells it at the
/// change that brings the library in.
#[test]
fn every_library_of_a_release_has_its_license() {
    let targets: Vec<String> = release_archives()
        .iter()
        .filter_map(|name| name.strip_prefix("quotaline-<version>-")?.split('.').next())
        .map(str::to_owned)
        .collect();
    assert!(!targets.is_empty(), "release.yml builds no archive");
    for target in targets {
        let file = std::env::temp_dir().join(format!("notices-{}-{target}", std::process::id()));
        let out = Command::new(env!("CARGO_BIN_EXE_notices"))
            .args(["quotaline", &target])
            .arg(&file)
            .current_dir(root())
            .output()
            .expect("notices runs");
        let why = String::from_utf8_lossy(&out.stderr);
        assert!(out.status.success(), "{target}: {why}");
        let text = std::fs::read_to_string(&file).expect("the licenses");
        std::fs::remove_file(&file).expect("the file goes away");
        assert!(text.contains("serde_json "), "{target}: {text}");
        assert_eq!(text.contains("musl libc"), target.contains("musl"));
    }
}

/// A reader picks the archive from the READMEs' table: it must list every
/// archive a release carries, and nothing else.
#[test]
fn readmes_name_the_archives_a_release_carries() {
    let built = release_archives();
    assert!(!built.is_empty(), "release.yml builds no archive");
    for readme in ["README.md", "README.ru.md"] {
        let text = read(readme);
        let mut named: Vec<String> = text
            .match_indices("quotaline-<version>-")
            .map(|(at, _)| {
                let rest = &text[at..];
                rest[..rest.find('`').unwrap_or(rest.len())].to_owned()
            })
            .collect();
        named.sort();
        assert_eq!(named, built, "{readme} against release.yml");
    }
}

#[test]
fn the_home_check_tells_a_real_user_from_a_sample_one() {
    assert_eq!(real_home("at /Users/jane/project", "/Users/"), Some("jane"));
    assert_eq!(real_home(r"C:\Users\ana\AppData", "\\Users\\"), None);
    assert_eq!(
        real_home("see /home/you/.claude and /home/bob", "/home/"),
        Some("bob")
    );
    assert_eq!(real_home("the /Users/ folder", "/Users/"), None);
}

/// CI checks the plugins on the oldest Claude Code they support and on the
/// newest: at each push, and weekly, since a new release can break them
/// between pushes.
#[test]
fn plugins_are_tried_on_the_newest_claude_code_at_each_push_and_weekly() {
    let path = ".github/workflows/ci.yml";
    let workflow = read(path);
    for needed in [
        "push:",
        "schedule:",
        "cron:",
        "@anthropic-ai/claude-code@latest",
        "npm run validate",
        "npm test",
    ] {
        assert!(workflow.contains(needed), "{path} lacks {needed:?}");
    }
}

/// A checksum next to the archive proves nothing about where the archive
/// came from: each one gets a signed provenance from the run that built it,
/// and the READMEs say how to check it.
#[test]
fn every_archive_carries_its_provenance() {
    let release = read(".github/workflows/release.yml");
    for needed in [
        "actions/attest-build-provenance@",
        "id-token: write",
        "attestations: write",
    ] {
        assert!(release.contains(needed), "release.yml lacks {needed:?}");
    }
    for readme in ["README.md", "README.ru.md"] {
        assert!(
            read(readme).contains("gh attestation verify"),
            "{readme} doesn't say how to check the provenance"
        );
    }
}

const SOCIAL_PAGE: &str = "docs/logo/social-preview.html";
const SOCIAL_PNG: &str = "docs/logo/social-preview.png";

/// The text of `page` between the first `start` and the `end` after it.
fn between<'a>(page: &'a str, start: &str, end: &str) -> &'a str {
    let from = page
        .find(start)
        .unwrap_or_else(|| panic!("{SOCIAL_PAGE} lacks {start:?}"))
        + start.len();
    let to = page[from..]
        .find(end)
        .unwrap_or_else(|| panic!("{SOCIAL_PAGE} lacks {end:?} after {start:?}"));
    &page[from..from + to]
}

/// The parts the README's table lists, in its order: the link text of each
/// row under the `| Part |` header.
fn readme_parts() -> Vec<String> {
    let readme = read("README.md");
    let parts: Vec<String> = readme
        .lines()
        .skip_while(|line| !line.starts_with("| Part |"))
        .skip(2)
        .take_while(|line| line.starts_with('|'))
        .filter_map(|line| line.strip_prefix("| [")?.split_once(']'))
        .map(|(name, _)| name.to_owned())
        .collect();
    assert!(!parts.is_empty(), "README.md has no table of parts");
    parts
}

/// The picture a link to the repository shows in chats and feeds is drawn by
/// a page in the repository, but GitHub shows only the copy someone uploaded:
/// when a part comes or goes, nothing else would tell that the picture lies.
#[test]
fn social_preview_says_what_the_readme_says() {
    let page = read(SOCIAL_PAGE);
    let tagline = between(&page, "<p>", "</p>");
    assert!(
        read("README.md")
            .lines()
            .any(|line| line.starts_with(tagline)),
        "no paragraph of README.md starts with the tagline {tagline:?} of {SOCIAL_PAGE}"
    );
    let shown: Vec<String> = between(&page, "<div class=\"parts\">", "</div>")
        .split("</span>")
        .filter_map(|chip| chip.trim().strip_prefix("<span>"))
        .map(str::to_owned)
        .collect();
    assert_eq!(
        shown,
        readme_parts(),
        "{SOCIAL_PAGE} shows other parts than README.md lists"
    );
}

/// When the last change to `path` happened, for ordering: the seconds of its
/// last commit, or `i64::MAX` while it has changes not committed yet.
fn last_change(path: &str) -> i64 {
    if !git(&["status", "--porcelain", "--", path])
        .trim()
        .is_empty()
    {
        return i64::MAX;
    }
    git(&["log", "-1", "--format=%ct", "--", path])
        .trim()
        .parse()
        .unwrap_or_else(|_| panic!("{path} has no commit"))
}

/// The PNG is what gets uploaded, so it must be made again after every change
/// to its page, and at the size GitHub asks for.
#[test]
fn social_preview_png_is_made_from_the_current_page() {
    let png = std::fs::read(root().join(SOCIAL_PNG))
        .unwrap_or_else(|error| panic!("{SOCIAL_PNG}: {error}"));
    assert!(
        png.len() > 24 && png.starts_with(b"\x89PNG\r\n\x1a\n"),
        "{SOCIAL_PNG} is not a PNG"
    );
    let side = |at: usize| u32::from_be_bytes([png[at], png[at + 1], png[at + 2], png[at + 3]]);
    assert_eq!(
        (side(16), side(20)),
        (1280, 640),
        "{SOCIAL_PNG} is not 1280x640"
    );
    assert!(
        png.len() < 1024 * 1024,
        "{SOCIAL_PNG} is over the 1 MB GitHub takes"
    );
    assert!(
        last_change(SOCIAL_PNG) >= last_change(SOCIAL_PAGE),
        "{SOCIAL_PAGE} changed after {SOCIAL_PNG}: make the PNG again and upload it"
    );
}

/// A version published days ago may be malicious or broken: Dependabot waits
/// a week before it proposes one, in every ecosystem it watches.
#[test]
fn dependabot_waits_a_week_before_a_new_version() {
    let config = read(".github/dependabot.yml");
    let entries: Vec<&str> = config.split("- package-ecosystem:").skip(1).collect();
    assert!(!entries.is_empty(), "no package-ecosystem entry found");
    for entry in entries {
        let ecosystem = entry.lines().next().unwrap_or_default().trim();
        // Line by line: git on Windows checks the file out with CRLF.
        let lines: Vec<&str> = entry.lines().collect();
        assert!(
            lines
                .windows(2)
                .any(|pair| pair == ["    cooldown:", "      default-days: 7"]),
            "{ecosystem}: no cooldown of 7 days"
        );
    }
}
