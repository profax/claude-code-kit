//! `notices PACKAGE TARGET OUT`: writes the licenses of the libraries linked
//! into PACKAGE when it's built for TARGET. They ask for their notices in
//! every copy, so each release archive carries the file.
//!
//! A library that ships no license file fails the run: a standard text in its
//! place would lack the author's copyright line. Its text goes into
//! `licenses/<name>-<version>.txt`, taken from its repository at that version.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

use serde_json::Value;

const NAMES: [&str; 6] = [
    "license",
    "licence",
    "copying",
    "copyright",
    "notice",
    "unlicense",
];

fn tidy(text: &str) -> String {
    let lines: Vec<&str> = text.lines().map(str::trim_end).collect();
    lines.join("\n").trim().to_owned()
}

fn read(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(tidy(&String::from_utf8_lossy(&bytes)))
}

fn files_in(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let mut files = fs::read_dir(dir)
        .and_then(|entries| {
            entries
                .map(|entry| Ok(entry?.path()))
                .collect::<Result<Vec<_>, std::io::Error>>()
        })
        .map_err(|e| format!("{}: {e}", dir.display()))?;
    files.sort();
    Ok(files)
}

/// Adds the license files under `dir`, and every file of a `LICENSES` folder
fn collect(dir: &Path, all: bool, texts: &mut Vec<String>) -> Result<(), String> {
    for path in files_in(dir)? {
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        if path.is_dir() {
            // tools the author ran, packed by mistake
            if name != "node_modules" {
                collect(&path, name == "licenses", texts)?;
            }
            continue;
        }
        let code = path
            .extension()
            .is_some_and(|e| ["rs", "c", "h", "py"].iter().any(|code| e == *code));
        if all || !code && NAMES.iter().any(|n| name.starts_with(n)) {
            texts.push(read(&path)?);
        }
    }
    texts.retain(|text| !text.is_empty());
    Ok(())
}

/// A library's own license, then those of the code it carries inside, such as
/// a C library with another author. No text of its own means none at all: the
/// inner ones don't stand for it.
fn license_texts(dir: &Path) -> Result<Vec<String>, String> {
    let own = files_in(dir)?.iter().any(|path| {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        NAMES.iter().any(|n| name.to_lowercase().starts_with(n))
    });
    let mut texts = vec![];
    if own {
        collect(dir, false, &mut texts)?;
    }
    Ok(texts)
}

fn metadata(root: &Path, target: &str) -> Result<Value, String> {
    let cargo = std::env::var("CARGO").unwrap_or_else(|_| "cargo".into());
    let out = Command::new(cargo)
        .current_dir(root)
        .args(["metadata", "--format-version", "1", "--locked"])
        .args(["--filter-platform", target])
        .output()
        .map_err(|e| format!("cargo metadata: {e}"))?;
    if !out.status.success() {
        let why = String::from_utf8_lossy(&out.stderr);
        return Err(format!("cargo metadata: {}", why.trim()));
    }
    serde_json::from_slice(&out.stdout).map_err(|e| format!("cargo metadata: {e}"))
}

fn by_id<'a>(list: &'a Value, what: &str) -> Result<BTreeMap<&'a str, &'a Value>, String> {
    let list = list
        .as_array()
        .ok_or_else(|| format!("cargo metadata: no {what}"))?;
    Ok(list
        .iter()
        .filter_map(|item| Some((item["id"].as_str()?, item)))
        .collect())
}

/// The libraries linked into `package`, as name with version and folder.
/// Procedural macros and build dependencies run while compiling and aren't in
/// the program.
fn linked(meta: &Value, package: &str) -> Result<BTreeMap<String, PathBuf>, String> {
    let packages = by_id(&meta["packages"], "packages")?;
    let nodes = by_id(&meta["resolve"]["nodes"], "resolve")?;
    let program = packages
        .iter()
        .find(|(_, p)| p["name"] == package && p["source"].is_null())
        .ok_or_else(|| format!("no package {package} here"))?;
    let mut left = vec![*program.0];
    let mut seen = BTreeSet::new();
    let mut found = BTreeMap::new();
    while let Some(id) = left.pop() {
        if !seen.insert(id) {
            continue;
        }
        let (Some(package), Some(node)) = (packages.get(id), nodes.get(id)) else {
            return Err(format!("cargo metadata: no package {id}"));
        };
        let kinds = package["targets"].as_array().into_iter().flatten();
        if kinds
            .filter_map(|t| t["kind"].as_array())
            .flatten()
            .any(|kind| kind == "proc-macro")
        {
            continue;
        }
        for dep in node["deps"].as_array().into_iter().flatten() {
            let kinds = dep["dep_kinds"].as_array().into_iter().flatten();
            if kinds.into_iter().any(|k| k["kind"].is_null()) {
                left.extend(dep["pkg"].as_str());
            }
        }
        if package["source"].is_null() {
            continue;
        }
        let (Some(name), Some(version), Some(manifest)) = (
            package["name"].as_str(),
            package["version"].as_str(),
            package["manifest_path"].as_str(),
        ) else {
            return Err(format!(
                "cargo metadata: {id} has no name, version, or path"
            ));
        };
        let dir = Path::new(manifest).parent().unwrap_or(Path::new("."));
        found.insert(format!("{name} {version}"), dir.to_owned());
    }
    if found.is_empty() {
        return Err(format!("{package} has no libraries: nothing to check"));
    }
    Ok(found)
}

/// One section per distinct text, with every library under it
fn document(package: &str, found: Vec<(String, String)>) -> String {
    let mut by_text: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for (name, text) in found {
        by_text.entry(text).or_default().insert(name);
    }
    let mut sections: Vec<(BTreeSet<String>, String)> = by_text
        .into_iter()
        .map(|(text, names)| (names, text))
        .collect();
    sections.sort();
    let rule = "-".repeat(72);
    let mut out = format!(
        "{package} includes the libraries below, each under its own license.\n\
         The notices of the Rust standard library are in COPYRIGHT-library.html.\n"
    );
    for (names, text) in sections {
        let names: Vec<String> = names.into_iter().collect();
        let _ = write!(out, "\n{rule}\n\n{}\n\n{text}\n", names.join("\n"));
    }
    out
}

fn notices(root: &Path, package: &str, target: &str) -> Result<String, String> {
    let kept = root.join("licenses");
    let (mut found, mut missing) = (vec![], vec![]);
    for (name, dir) in linked(&metadata(root, target)?, package)? {
        let mut texts = license_texts(&dir)?;
        if texts.is_empty() {
            let ours = format!("{}.txt", name.replace(' ', "-"));
            if kept.join(&ours).is_file() {
                texts.push(read(&kept.join(&ours))?);
            } else {
                missing.push(format!("{name}: licenses/{ours}"));
            }
        }
        found.extend(texts.into_iter().map(|text| (name.clone(), text)));
    }
    if !missing.is_empty() {
        return Err(format!(
            "libraries without a license file, and where to put its text:\n{}",
            missing.join("\n")
        ));
    }
    if target.contains("musl") {
        found.push(("musl libc".into(), read(&kept.join("musl.txt"))?));
    }
    Ok(document(package, found))
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let [package, target, out] = args.as_slice() else {
        eprintln!("usage: notices PACKAGE TARGET OUT");
        return ExitCode::from(2);
    };
    let written = notices(Path::new("."), package, target)
        .and_then(|text| fs::write(out, text).map_err(|e| format!("{out}: {e}")));
    match written {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("{why}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn libraries_with_one_text_share_a_section() {
        let row = |name: &str, text: &str| (name.to_owned(), text.to_owned());
        let text = document(
            "tool",
            vec![row("b 1", "MIT"), row("a 2", "MIT"), row("c 3", "Zlib")],
        );
        assert!(text.contains("\n\na 2\nb 1\n\nMIT\n"), "{text}");
        assert!(text.contains("\n\nc 3\n\nZlib\n"), "{text}");
    }

    #[test]
    fn code_inside_a_library_brings_its_own_license() {
        let dir = std::env::temp_dir().join(format!("notices-inner-{}", std::process::id()));
        let put = |path: &str, text: &str| {
            let path = dir.join(path);
            fs::create_dir_all(path.parent().expect("a folder")).expect("the folder");
            fs::write(path, text).expect("the file");
        };
        put("c_src/inner/LICENSE", "inner");
        let without = license_texts(&dir);
        put("LICENSE-MIT", "own");
        put("LICENSES/Zlib.txt", "zlib");
        put("node_modules/tool/LICENSE", "tool");
        put("src/license.rs", "code");
        let with = license_texts(&dir);
        fs::remove_dir_all(&dir).expect("the folder goes away");
        assert_eq!(without, Ok(vec![]));
        let mut with = with.expect("the licenses");
        with.sort();
        assert_eq!(with, ["inner", "own", "zlib"]);
    }

    #[test]
    fn macros_and_build_tools_are_left_out() {
        let package = |id: &str, kind: &str, source: Value| {
            serde_json::json!({"id": id, "name": id, "version": "1", "source": source,
                "manifest_path": format!("/{id}/Cargo.toml"), "targets": [{"kind": [kind]}]})
        };
        let dep =
            |id: &str, kind: Value| serde_json::json!({"pkg": id, "dep_kinds": [{"kind": kind}]});
        let meta = serde_json::json!({
            "packages": [
                package("tool", "bin", Value::Null),
                package("library", "lib", "registry".into()),
                package("macros", "proc-macro", "registry".into()),
                package("builder", "lib", "registry".into()),
            ],
            "resolve": {"nodes": [
                {"id": "tool", "deps": [dep("library", Value::Null), dep("macros", Value::Null),
                    dep("builder", "build".into())]},
                {"id": "library", "deps": []},
                {"id": "macros", "deps": []},
                {"id": "builder", "deps": []},
            ]}
        });
        let found = linked(&meta, "tool").expect("libraries");
        assert_eq!(found.into_keys().collect::<Vec<_>>(), ["library 1"]);
        assert!(linked(&meta, "library").is_err(), "not a package of ours");
    }
}
