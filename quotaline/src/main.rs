//! Status line for Claude Code: context fill, how many times the context has
//! been compacted, subscription limits with the time left until each resets, weekly limits of single models, and the model
//! with its effort level. Claude Code runs the program on a timer and after
//! every reply (`statusLine` in its settings), passes the session's data as
//! JSON on stdin, and shows what the program prints.
//!
//! All sessions of a Claude Code profile share one store, `limits.json`
//! (with a suffix for a profile other than the default one), so an idle
//! session shows the numbers a busy one has just received:
//! - `five_hour`, `seven_day`: the freshest windows, in the shape Claude Code
//!   reports them (`used_percentage`, `resets_at` in epoch seconds);
//! - `scoped`: weekly limits of single models, from the subscription server;
//! - `sessions`: the last reading of each session, to tell fresh from stale;
//! - `asked_at`: when a session last looked for the login to ask the server;
//! - `answered_at`: when the server last answered with the model limits;
//! - `spend`: the day's total for sessions billed by API key;
//! - `compactions`: the compactions found in each transcript, and how far it
//!   has been read.

mod compactions;
mod limits;
mod login;
mod plugins;
mod render;
mod setup;
mod spend;
mod update;

use std::fs;
use std::io::IsTerminal as _;
use std::path::PathBuf;
use std::process::ExitCode;

use jiff::{Timestamp, ZonedDateTime};
use serde_json::{Value, json};

/// Directory of the store: the user's cache directory, or `None` when the
/// system names neither it nor a home. The line then shows only what the
/// session itself reports.
fn store_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .or_else(|| Some(std::env::home_dir()?.join("AppData").join("Local")));
    // a relative XDG path is invalid and ignored, as the XDG spec asks
    #[cfg(not(windows))]
    let base = std::env::var_os("XDG_CACHE_HOME")
        .map(PathBuf::from)
        .filter(|dir| dir.is_absolute())
        .or_else(|| Some(std::env::home_dir()?.join(".cache")));
    Some(base?.join("quotaline"))
}

/// `value`, made an object if it is anything else, ready for writing into.
/// The store is a file anyone can edit, and writing a key into a member of
/// another type panics.
fn object(value: &mut Value) -> &mut Value {
    if !value.is_object() {
        *value = json!({});
    }
    value
}

/// What the command line asks for.
#[derive(Debug, PartialEq, Eq)]
enum Mode {
    /// Print the status line: Claude Code runs the program this way.
    Line,
    Version,
    Help,
    /// Point Claude Code's settings at this program; `yes` writes without
    /// asking.
    Setup {
        yes: bool,
    },
    /// Update to the latest release now.
    Update,
}

const HELP: &str = "\
Shows Claude Code's context fill, subscription limits and the time until they
reset in its status line. Claude Code runs quotaline and passes the session's
data on stdin.

Usage:
  quotaline                 Print the status line (Claude Code runs this)
  quotaline --setup         Add quotaline to Claude Code's settings, and offer
                            to remove plugins that show the same numbers
  quotaline --setup --yes   The same, without asking first
  quotaline --update        Update to the latest release now; a program taken
                            from a release also does so once a day
  quotaline --version, -V   Print the version
  quotaline --help, -h      Print this help

Settings: ~/.claude/settings.json, or settings.json in $CLAUDE_CONFIG_DIR
when that's set. QUOTALINE_NO_UPDATE=1 turns the daily update off.";

/// The mode the arguments ask for, or what is wrong with them. `terminal`
/// tells whether stdin is a terminal: Claude Code always pipes the session's
/// data, so the bare command in a terminal is a person asking what it does.
fn mode(args: &[&str], terminal: bool) -> Result<Mode, String> {
    match args {
        [] if terminal => Ok(Mode::Help),
        [] => Ok(Mode::Line),
        ["--version" | "-V"] => Ok(Mode::Version),
        ["--help" | "-h"] => Ok(Mode::Help),
        ["--update"] => Ok(Mode::Update),
        ["--setup"] => Ok(Mode::Setup { yes: false }),
        ["--setup", "--yes"] | ["--yes", "--setup"] => Ok(Mode::Setup { yes: true }),
        ["--yes"] => Err("--yes works only with --setup".into()),
        _ => Err(
            match args.iter().find(|arg| {
                ![
                    "--version",
                    "-V",
                    "--help",
                    "-h",
                    "--setup",
                    "--yes",
                    "--update",
                ]
                .contains(arg)
            }) {
                Some(arg) => format!("unknown argument: {arg}"),
                None => format!("these arguments don't go together: {}", args.join(" ")),
            },
        ),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args_os()
        .skip(1)
        .map(|arg| arg.to_string_lossy().into_owned())
        .collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    match mode(&args, std::io::stdin().is_terminal()) {
        Ok(Mode::Line) => {
            line();
            update::start(store_dir());
        }
        Ok(Mode::Update) => {
            if let Err(problem) = update_now() {
                eprintln!("quotaline: {problem}");
                return ExitCode::FAILURE;
            }
        }
        Ok(Mode::Version) => println!("quotaline {}", env!("CARGO_PKG_VERSION")),
        Ok(Mode::Help) => println!("quotaline {}\n\n{HELP}", env!("CARGO_PKG_VERSION")),
        Ok(Mode::Setup { yes }) => return setup::run(yes),
        Err(problem) => {
            eprintln!("quotaline: {problem}\nRun 'quotaline --help' to see the options.");
            return ExitCode::from(2);
        }
    }
    ExitCode::SUCCESS
}

/// Updates now and says how it went.
fn update_now() -> Result<(), String> {
    let updater = update::Updater::own(store_dir())?;
    match updater.run()? {
        update::Outcome::Latest => {
            println!("quotaline {} is the latest release.", updater.version);
        }
        update::Outcome::Updated(version) => {
            println!("Updated quotaline {} to {version}.", updater.version);
        }
        update::Outcome::Busy => println!("Another update is running."),
    }
    Ok(())
}

/// Opens the lock file at `path`, made if missing. Neither truncated nor,
/// on Unix, opened through a link: a link planted there would otherwise let
/// the program empty or lock the file it names.
fn lock_file(path: &std::path::Path) -> Option<fs::File> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(false);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::custom_flags(&mut options, libc::O_NOFOLLOW);
    options.open(path).ok()
}

/// Writes the store to `path` through a new file and a rename: another
/// session never reads half a file, and a file made anew is never one a
/// link points at. Returns whether it worked. While `locked`, no other
/// session is writing: the new files of writes Claude Code stopped midway
/// are removed.
fn save(path: &std::path::Path, kept: &Value, locked: bool) -> bool {
    use std::io::Write as _;
    if locked {
        remove_left(path);
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(format!(".{}", std::process::id()));
    let tmp = PathBuf::from(tmp);
    let _ = fs::remove_file(&tmp);
    let written = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .and_then(|mut file| file.write_all(kept.to_string().as_bytes()))
        .and_then(|()| fs::rename(&tmp, path));
    if written.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    written.is_ok()
}

/// Removes the files `path` followed by a dot and a process number.
fn remove_left(path: &std::path::Path) {
    let (Some(dir), Some(name)) = (path.parent(), path.file_name()) else {
        return;
    };
    let prefix = format!("{}.", name.to_string_lossy());
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let file = entry.file_name();
        let left = file.to_string_lossy();
        if left
            .strip_prefix(&prefix)
            .is_some_and(|pid| !pid.is_empty() && pid.bytes().all(|b| b.is_ascii_digit()))
        {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// The store at `path`, or an empty one when there is none to read.
fn stored(path: Option<&std::path::Path>) -> Value {
    path.and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| serde_json::from_str(&text).ok())
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}))
}

/// Reads the session's data from stdin and prints the line.
fn line() {
    let event: Value = serde_json::from_reader(std::io::stdin().lock()).unwrap_or_default();
    let dir = store_dir().filter(|dir| fs::create_dir_all(dir).is_ok());
    let name = format!("limits{}", login::profile());
    let path = dir.as_ref().map(|dir| dir.join(format!("{name}.json")));
    let compactions = compactions::read(&stored(path.as_deref()), &event);
    // Sessions call the program at the same moment: without the lock one
    // would overwrite what another has just added. The lock lasts until the
    // process exits.
    let lock = dir
        .as_ref()
        .and_then(|dir| lock_file(&dir.join(format!("{name}.lock"))));
    // Some file systems have no locks (a home on a network share): sessions
    // may then lose each other's numbers, and the store still works
    if let Some(lock) = &lock {
        let _ = lock.lock();
    }
    let mut kept = stored(path.as_deref());
    let now = Timestamp::now().as_second();
    let before = kept.clone();
    // A store that can't keep asked_at would let every refresh of every
    // session ask the server. The lock file tells: where it can be created,
    // the store can be written
    let has_limits = limits::update(&mut kept, &event, now, lock.is_some());
    if has_limits {
        spend::subscribed(&mut kept, &event, now);
    }
    // No subscription limits in the data of a session the store has never
    // seen with them: the session is billed by API key
    let id = event["session_id"].as_str().unwrap_or("");
    let paid =
        !has_limits && kept["sessions"].get(id).is_none() && !spend::is_subscribed(&kept, id);
    if paid {
        let day = ZonedDateTime::now().date().to_string();
        spend::tally(&mut kept, &event, &day, now);
    }
    if let Some(found) = &compactions {
        compactions::keep(&mut kept, &event, found, now);
    }
    let mut saved = lock.is_some();
    if kept != before {
        saved &= path
            .as_ref()
            .is_some_and(|path| save(path, &kept, lock.is_some()));
    }
    let money = if paid {
        spend::shown(&kept, &event)
    } else {
        vec![]
    };
    // A session billed by API key spends none of the subscription a login
    // on the machine may have: its limits would only mislead. Before its
    // first response a subscription session has no limits in its data
    // either, so only an answered session is taken for one billed by key
    let answered = event["cost"]["total_api_duration_ms"]
        .as_f64()
        .is_some_and(|ms| ms > 0.0);
    let limits: Vec<String> = if paid && answered {
        vec![]
    } else {
        limits::WINDOWS
            .iter()
            .filter_map(|(window, name, length)| {
                render::window(name, &kept[*window], now, true, *length)
            })
            .chain(render::scoped(&kept, now))
            .collect()
    };
    let compacted = compactions
        .and_then(|found| found["ids"].as_array().map(Vec::len))
        .unwrap_or(0);
    let parts: Vec<String> = render::context(&event, compacted)
        .into_iter()
        .chain(money)
        .chain(limits)
        .chain(render::model(&event))
        .chain((!saved).then(|| render::dim("can't write cache")))
        .collect();
    if parts.is_empty() {
        println!("limits: no data");
    } else {
        println!("{}", parts.join(&render::dim(" · ")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arguments_ask_for_one_mode() {
        assert_eq!(mode(&[], false), Ok(Mode::Line));
        assert_eq!(mode(&["-V"], false), Ok(Mode::Version));
        assert_eq!(mode(&["--help"], false), Ok(Mode::Help));
        assert_eq!(mode(&["--update"], false), Ok(Mode::Update));
        assert_eq!(mode(&["--setup"], false), Ok(Mode::Setup { yes: false }));
        assert_eq!(
            mode(&["--yes", "--setup"], false),
            Ok(Mode::Setup { yes: true })
        );
        assert_eq!(
            mode(&["--yes"], false),
            Err("--yes works only with --setup".into())
        );
        assert_eq!(
            mode(&["--verbose"], false),
            Err("unknown argument: --verbose".into())
        );
        assert_eq!(
            mode(&["--help", "--version"], false),
            Err("these arguments don't go together: --help --version".into())
        );
    }

    #[test]
    fn bare_command_in_a_terminal_prints_the_help() {
        // Claude Code always pipes the session's data: a terminal means a
        // person, who would wait on input that never comes
        assert_eq!(mode(&[], true), Ok(Mode::Help));
        assert_eq!(mode(&["-V"], true), Ok(Mode::Version));
        assert_eq!(mode(&["--setup"], true), Ok(Mode::Setup { yes: false }));
    }
}
