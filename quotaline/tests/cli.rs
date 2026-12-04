//! The program's command line: the version, the help, arguments it does not
//! know, and `--setup` on a temporary home. The settings file in the real
//! home is never touched: every run gets `HOME`, `USERPROFILE` and
//! `CLAUDE_CONFIG_DIR` of its own.

use std::fs;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};

use serde_json::{Value, json};

fn run(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_quotaline"))
        .args(args)
        .stdin(Stdio::null())
        .output()
        .expect("the program runs")
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[test]
fn version_names_the_package_version() {
    for flag in ["--version", "-V"] {
        let out = run(&[flag]);
        assert!(out.status.success(), "{out:?}");
        assert_eq!(
            text(&out.stdout),
            format!("quotaline {}\n", env!("CARGO_PKG_VERSION"))
        );
    }
}

#[test]
fn help_lists_the_options() {
    for flag in ["--help", "-h"] {
        let out = run(&[flag]);
        assert!(out.status.success(), "{out:?}");
        let help = text(&out.stdout);
        for word in ["--version", "--help", "settings.json"] {
            assert!(help.contains(word), "{help}");
        }
    }
}

#[test]
fn unknown_argument_fails_with_code_2() {
    for args in [&["--verbose"][..], &["status"], &["--help", "--version"]] {
        let out = run(args);
        assert_eq!(out.status.code(), Some(2), "{out:?}");
        assert!(out.stdout.is_empty(), "{out:?}");
        assert!(text(&out.stderr).contains("quotaline --help"), "{out:?}");
    }
}

/// A home with Claude Code's directory in it, removed after the test.
struct Home(PathBuf);

impl Drop for Home {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

impl Home {
    fn new() -> Self {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let n = COUNT.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("quotaline-setup-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).expect("home");
        Self(path)
    }

    fn claude(&self) -> PathBuf {
        self.0.join(".claude")
    }

    fn settings(&self) -> PathBuf {
        self.claude().join("settings.json")
    }

    /// Puts `text` into the settings file.
    fn write(&self, text: &str) {
        fs::create_dir_all(self.claude()).expect("settings directory");
        fs::write(self.settings(), text).expect("settings");
    }

    fn read(&self) -> String {
        fs::read_to_string(self.settings()).expect("settings")
    }

    /// Files in Claude Code's directory whose names end in `.bak`.
    fn backups(&self) -> Vec<PathBuf> {
        let mut found: Vec<PathBuf> = fs::read_dir(self.claude())
            .into_iter()
            .flatten()
            .map(|entry| entry.expect("entry").path())
            .filter(|path| path.extension().is_some_and(|ext| ext == "bak"))
            .collect();
        found.sort();
        found
    }

    /// The only folder on `PATH` of a run: the `claude` Claude Code
    /// installs is never asked, or told to remove anything.
    fn bin(&self) -> PathBuf {
        self.0.join("bin")
    }

    /// Puts a `claude` in `bin` that writes each command line it gets to
    /// `calls`. `claude plugin list --json` prints `plugins`, or fails when
    /// they are null; `claude plugin uninstall` exits with `uninstall`.
    #[cfg(unix)]
    fn fake_claude(&self, plugins: &Value, uninstall: i32) {
        use std::os::unix::fs::PermissionsExt as _;
        let list = if plugins.is_null() {
            "echo 'not logged in' >&2; exit 2".to_owned()
        } else {
            format!("printf '%s\\n' '{plugins}'; exit 0")
        };
        let script = format!(
            "#!/bin/sh\nprintf '%s\\n' \"$*\" >> '{calls}'\n\
             case \"$1 $2\" in\n\
             'plugin list') {list} ;;\n\
             'plugin uninstall') exit {uninstall} ;;\n\
             esac\nexit 3\n",
            calls = self.bin().join("calls").display(),
        );
        fs::create_dir_all(self.bin()).expect("bin folder");
        let claude = self.bin().join("claude");
        fs::write(&claude, script).expect("claude");
        fs::set_permissions(&claude, fs::Permissions::from_mode(0o755)).expect("permissions");
        // A file just written can't run while a child another test forks
        // meanwhile still holds it open: wait until it runs once.
        for _ in 0..50 {
            match Command::new(&claude).output() {
                Err(error) if error.kind() == std::io::ErrorKind::ExecutableFileBusy => {
                    std::thread::sleep(std::time::Duration::from_millis(20));
                }
                result => {
                    result.expect("claude runs");
                    break;
                }
            }
        }
        fs::remove_file(self.bin().join("calls")).expect("the trial run wrote calls");
    }

    /// The command lines the fake `claude` got, in order.
    fn calls(&self) -> Vec<String> {
        fs::read_to_string(self.bin().join("calls"))
            .unwrap_or_default()
            .lines()
            .map(str::to_owned)
            .collect()
    }

    /// A copy of the program in `~/.local/bin`, run with `args` and the
    /// settings in `~/.claude`; stdin is not a terminal.
    #[cfg(unix)]
    fn run_installed(&self, args: &[&str]) -> Output {
        let bin = self.0.join(".local/bin");
        fs::create_dir_all(&bin).expect("bin folder");
        let program = bin.join("quotaline");
        fs::copy(env!("CARGO_BIN_EXE_quotaline"), &program).expect("program");
        // A copy just written can't run while a child another test forks meanwhile
        // still holds it open for writing: Linux says the file is busy for a moment.
        let mut tries = 0;
        loop {
            match Command::new(&program)
                .args(args)
                .env("PATH", self.bin())
                .env("HOME", &self.0)
                .env_remove("CLAUDE_CONFIG_DIR")
                .stdin(Stdio::null())
                .output()
            {
                Err(error)
                    if error.kind() == std::io::ErrorKind::ExecutableFileBusy && tries < 50 =>
                {
                    tries += 1;
                    std::thread::sleep(std::time::Duration::from_millis(20));
                }
                result => break result.expect("the program runs"),
            }
        }
    }

    /// `quotaline` with `args`; stdin is not a terminal.
    fn run(&self, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_quotaline"))
            .args(args)
            .env("PATH", self.bin())
            .env("HOME", &self.0)
            .env("USERPROFILE", &self.0)
            .env("CLAUDE_CONFIG_DIR", self.claude())
            .stdin(Stdio::null())
            .output()
            .expect("the program runs")
    }

    fn setup(&self) -> Output {
        self.run(&["--setup", "--yes"])
    }
}

/// The command `--setup` writes for the program under test, which lies in a
/// path without spaces.
fn me() -> String {
    env!("CARGO_BIN_EXE_quotaline").replace('\\', "/")
}

fn parsed(text: &str) -> Value {
    serde_json::from_str(text).expect("settings are JSON")
}

#[test]
fn setup_creates_the_settings() {
    let home = Home::new();
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    assert_eq!(
        parsed(&home.read()),
        json!({"statusLine": {"type": "command", "command": me(), "refreshInterval": 60}})
    );
    assert!(home.read().ends_with("}\n"));
    assert_eq!(home.backups(), Vec::<PathBuf>::new());
    assert!(text(&out.stdout).contains("Created"), "{out:?}");
}

#[test]
fn setup_keeps_the_other_settings_in_their_order() {
    let home = Home::new();
    let before = "{\"model\": \"opus\", \"env\": {\"Z\": \"1\", \"A\": \"2\"}, \"hooks\": {}}";
    home.write(before);
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    let after = home.read();
    let order = [
        "\"model\"",
        "\"env\"",
        "\"Z\"",
        "\"A\"",
        "\"hooks\"",
        "\"statusLine\"",
    ]
    .map(|key| after.find(key).expect("the key stays"));
    assert!(order.is_sorted(), "{after}");
    assert!(after.starts_with("{\n  \"model\": \"opus\",\n"), "{after}");
    assert_eq!(parsed(&after)["env"], json!({"Z": "1", "A": "2"}));
    // the previous file is kept as it was
    let backups = home.backups();
    assert_eq!(backups.len(), 1, "{backups:?}");
    assert_eq!(fs::read_to_string(&backups[0]).expect("backup"), before);
    assert!(text(&out.stdout).contains(&backups[0].display().to_string()));
}

#[test]
fn setup_twice_changes_nothing_the_second_time() {
    let home = Home::new();
    home.write("{}");
    assert!(home.setup().status.success());
    let first = home.read();
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    assert!(text(&out.stdout).starts_with("Already set up"), "{out:?}");
    assert_eq!(home.read(), first);
    assert_eq!(home.backups().len(), 1);
}

#[test]
fn setup_moves_quotaline_from_another_place() {
    let home = Home::new();
    home.write(
        r#"{"statusLine": {"type": "command", "command": "/opt/old/quotaline", "padding": 2}}"#,
    );
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    assert_eq!(
        parsed(&home.read()),
        json!({"statusLine": {"type": "command", "command": me(), "padding": 2}})
    );
    assert!(text(&out.stdout).contains("/opt/old/quotaline"), "{out:?}");
}

#[test]
fn setup_replaces_another_status_line_only_once_told_yes() {
    let home = Home::new();
    let before = r#"{"statusLine": {"type": "command", "command": "~/.claude/statusline.sh", "padding": 2}}"#;
    home.write(before);
    // Unasked, nothing changes.
    let out = home.run(&["--setup"]);
    assert_eq!(out.status.code(), Some(1), "{out:?}");
    assert_eq!(home.read(), before);
    assert_eq!(home.backups(), Vec::<PathBuf>::new());
    let said = text(&out.stdout);
    assert!(said.contains("~/.claude/statusline.sh"), "{said}");
    assert!(said.contains("one status line"), "{said}");
    // Told yes, quotaline's line stands whole, and the previous file is kept.
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    assert_eq!(
        parsed(&home.read()),
        json!({"statusLine": {"type": "command", "command": me(), "refreshInterval": 60}})
    );
    let backups = home.backups();
    assert_eq!(backups.len(), 1, "{backups:?}");
    assert_eq!(fs::read_to_string(&backups[0]).expect("backup"), before);
    assert!(text(&out.stdout).contains("stays installed"), "{out:?}");
}

/// A plugin as `claude plugin list --json` lists it.
#[cfg(unix)]
fn listed(id: &str, scope: &str, enabled: bool) -> Value {
    json!({"id": id, "version": "1.0.0", "scope": scope, "enabled": enabled})
}

#[cfg(unix)]
#[test]
fn setup_removes_plugins_that_show_the_same_numbers_once_told_yes() {
    let home = Home::new();
    home.fake_claude(
        &json!([
            listed("sub-meter@better-claude", "user", true),
            listed("context-meter@better-claude", "project", true),
            listed("quick-peek@claude-code-kit", "user", true),
        ]),
        0,
    );
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    assert_eq!(
        home.calls(),
        [
            "plugin list --json",
            "plugin uninstall sub-meter@better-claude --scope user",
            "plugin uninstall context-meter@better-claude --scope project",
        ]
    );
    let said = text(&out.stdout);
    assert!(said.contains("twice"), "{said}");
    assert!(said.contains("Removed sub-meter@better-claude"), "{said}");
    assert!(
        said.contains("Removed context-meter@better-claude"),
        "{said}"
    );
    assert!(!said.contains("quick-peek"), "{said}");
}

#[cfg(unix)]
#[test]
fn setup_without_a_terminal_names_the_commands_and_removes_nothing() {
    let home = Home::new();
    home.write(&json!({"statusLine": {"type": "command", "command": me()}}).to_string());
    home.fake_claude(&json!([listed("sub-meter@better-claude", "user", true)]), 0);
    let out = home.run(&["--setup"]);
    assert!(out.status.success(), "{out:?}");
    assert_eq!(home.calls(), ["plugin list --json"]);
    let said = text(&out.stdout);
    assert!(said.starts_with("Already set up"), "{said}");
    assert!(
        said.contains("claude plugin uninstall sub-meter@better-claude --scope user"),
        "{said}"
    );
}

#[cfg(unix)]
#[test]
fn setup_leaves_disabled_and_other_plugins_alone() {
    let home = Home::new();
    home.fake_claude(
        &json!([
            listed("sub-meter@better-claude", "user", false),
            listed("context-meter@someone-else", "user", true),
        ]),
        0,
    );
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    assert_eq!(home.calls(), ["plugin list --json"]);
    assert!(!text(&out.stdout).contains("meter"), "{out:?}");
}

#[cfg(unix)]
#[test]
fn setup_asks_about_plugins_only_once_quotaline_is_the_status_line() {
    let home = Home::new();
    home.write(r#"{"statusLine": {"type": "command", "command": "~/.claude/statusline.sh"}}"#);
    home.fake_claude(&json!([listed("sub-meter@better-claude", "user", true)]), 0);
    let out = home.run(&["--setup"]);
    assert_eq!(out.status.code(), Some(1), "{out:?}");
    assert_eq!(home.calls(), Vec::<String>::new());
}

#[cfg(unix)]
#[test]
fn setup_that_cannot_remove_a_plugin_says_how_and_fails() {
    let home = Home::new();
    home.fake_claude(&json!([listed("sub-meter@better-claude", "user", true)]), 1);
    let out = home.setup();
    assert_eq!(out.status.code(), Some(1), "{out:?}");
    assert_eq!(parsed(&home.read())["statusLine"]["command"], me());
    assert!(
        text(&out.stderr).contains("claude plugin uninstall sub-meter@better-claude --scope user"),
        "{out:?}"
    );
}

#[cfg(unix)]
#[test]
fn setup_says_when_it_cannot_list_the_plugins() {
    let home = Home::new();
    home.fake_claude(&Value::Null, 0);
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    assert_eq!(home.calls(), ["plugin list --json"]);
    let said = text(&out.stderr);
    assert!(said.contains("Couldn't list"), "{said}");
    assert!(said.contains("not logged in"), "{said}");
}

#[test]
fn setup_leaves_a_file_that_is_no_json_object_alone() {
    let home = Home::new();
    home.write("{\"model\": \"opus\",}");
    let out = home.setup();
    assert_eq!(out.status.code(), Some(1), "{out:?}");
    assert_eq!(home.read(), "{\"model\": \"opus\",}");
    assert_eq!(home.backups(), Vec::<PathBuf>::new());
    // a trailing comma is no JSON at all: the message must not call it
    // merely the wrong kind of value
    assert!(text(&out.stderr).contains("isn't valid JSON"), "{out:?}");
}

#[test]
fn setup_without_a_terminal_asks_for_yes() {
    let home = Home::new();
    home.write("{}");
    let out = home.run(&["--setup"]);
    assert_eq!(out.status.code(), Some(1), "{out:?}");
    assert!(text(&out.stderr).contains("--yes"), "{out:?}");
    assert_eq!(home.read(), "{}");
    assert_eq!(home.backups(), Vec::<PathBuf>::new());
}

#[cfg(unix)]
#[test]
fn setup_writes_through_a_link_and_keeps_permissions() {
    use std::os::unix::fs::PermissionsExt as _;
    use std::path::Path;
    let home = Home::new();
    let real = home.0.join("dotfiles/claude/settings.json");
    fs::create_dir_all(real.parent().expect("dotfiles")).expect("dotfiles");
    fs::write(&real, r#"{"model": "opus"}"#).expect("settings");
    fs::set_permissions(&real, fs::Permissions::from_mode(0o600)).expect("permissions");
    fs::create_dir_all(home.claude()).expect("settings directory");
    std::os::unix::fs::symlink(&real, home.settings()).expect("link");
    let out = home.setup();
    assert!(out.status.success(), "{out:?}");
    let link = fs::symlink_metadata(home.settings()).expect("link");
    assert!(link.file_type().is_symlink());
    assert_eq!(
        parsed(&fs::read_to_string(&real).expect("settings"))["model"],
        "opus"
    );
    assert_eq!(parsed(&home.read())["statusLine"]["command"], me());
    let mode = |path: &Path| fs::metadata(path).expect("file").permissions().mode() & 0o777;
    assert_eq!(mode(&real), 0o600);
    let backups = home.backups();
    assert_eq!(backups.len(), 1, "{backups:?}");
    assert_eq!(mode(&backups[0]), 0o600);
    // nothing was left next to the real file
    let beside = fs::read_dir(real.parent().expect("dotfiles"))
        .expect("dotfiles")
        .count();
    assert_eq!(beside, 1);
}

/// `text` with the time in a backup's name, as in `settings.json.20261126T123605Z.bak`,
/// written as `<time>`.
#[cfg(unix)]
fn without_backup_time(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(at) = rest.find("settings.json.") {
        let (before, after) = rest.split_at(at + "settings.json.".len());
        out.push_str(before);
        let stamp = after.find(".bak").filter(|&end| {
            end >= 16
                && after[..end]
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        });
        match stamp {
            Some(end) => {
                out.push_str("<time>");
                rest = &after[end..];
            }
            None => rest = after,
        }
    }
    out.push_str(rest);
    out
}

/// A status line that names this very program from the home, as the shell
/// expands `~` and `$HOME`, is set up already: settings shared by machines
/// with different homes are written that way.
#[cfg(unix)]
#[test]
fn setup_takes_a_command_from_the_home_for_this_program() {
    for command in [
        "$HOME/.local/bin/quotaline",
        "${HOME}/.local/bin/quotaline",
        "~/.local/bin/quotaline",
    ] {
        let home = Home::new();
        let before = json!({"statusLine": {"type": "command", "command": command}}).to_string();
        home.write(&before);
        let out = home.run_installed(&["--setup"]);
        assert!(out.status.success(), "{command}: {out:?}");
        assert!(
            text(&out.stdout).starts_with("Already set up"),
            "{command}: {out:?}"
        );
        assert_eq!(home.read(), before);
        assert_eq!(home.backups(), Vec::<PathBuf>::new());
    }
}

/// The READMEs show what `--setup` prints for a program in `~/.local/bin`
/// and a settings file that exists. Their sample is the program's own output,
/// less the answer typed at the prompt.
#[cfg(unix)]
#[test]
fn readme_setup_sample_is_what_setup_prints() {
    let home = Home::new();
    home.write("{}");
    let out = home.run_installed(&["--setup", "--yes"]);
    assert!(out.status.success(), "{out:?}");
    let printed =
        without_backup_time(&text(&out.stdout).replace(&*home.0.to_string_lossy(), "/Users/you"));
    for readme in ["README.md", "README.ru.md"] {
        let file = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join(readme);
        let file = fs::read_to_string(&file).expect("README");
        let start = file.find("```\n$ ").expect("the README has the sample") + 4;
        let sample = &file[start..];
        let sample = &sample[..sample.find("```").expect("the sample ends")];
        let (command, shown) = sample.split_once('\n').expect("the sample has output");
        assert!(
            command.ends_with("quotaline --setup"),
            "{readme}: {command}"
        );
        let shown = without_backup_time(&shown.replace("Write it? [yes/no] yes\n", ""));
        assert_eq!(shown, printed, "{readme}");
    }
}
