//! Keeps a release build up to date: once a day it asks GitHub for the
//! latest release and puts the new program in place of the old one.
//!
//! Only a build of the release workflow does so: it knows which archive it
//! came from. One built from source is updated the way it was installed.
//!
//! The system's `curl` and `tar` do the work, apart from the code that holds
//! the login token. Nothing is sent but the requests for the release.

use std::fmt::Write as _;
use std::fs::TryLockError;
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, SystemTime};

use sha2::{Digest, Sha256};

const NAME: &str = env!("CARGO_PKG_NAME");

/// The target of the archive this build ships in; the release workflow
/// sets it.
const TARGET: Option<&str> = option_env!("QUOTALINE_RELEASE_TARGET");

/// Set to anything, this variable stops the daily check.
const OFF: &str = "QUOTALINE_NO_UPDATE";

const EVERY: Duration = Duration::from_secs(24 * 60 * 60);

/// In the user's cache folder: why the last check failed, or nothing. Its
/// time of change is the time of that check.
const LAST: &str = "update";
const LOCK: &str = "update.lock";

/// What is updated and from where.
#[derive(Debug)]
pub struct Updater {
    /// The repository's address; releases are under it.
    pub repository: String,
    pub target: String,
    pub version: String,
    /// The program to replace.
    pub exe: PathBuf,
    /// Where the time of the last check is kept.
    pub state: PathBuf,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// No release is newer than this program.
    Latest,
    /// The program is now this version.
    Updated(String),
    /// Another process is at it.
    Busy,
}

impl Updater {
    /// The updater of this very program, with `state` as the cache folder,
    /// or why there is none: it was not built by the release workflow, or
    /// the system doesn't tell where it or the cache folder is.
    pub fn own(state: Option<PathBuf>) -> Result<Updater, String> {
        let target = TARGET.ok_or(
            "this quotaline was built from source, not taken from a release: update it the way \
             it was installed",
        )?;
        let exe = std::env::current_exe()
            .and_then(std::fs::canonicalize)
            .map_err(|e| format!("can't tell where quotaline is: {e}"))?;
        Ok(Updater {
            repository: env!("CARGO_PKG_REPOSITORY").to_owned(),
            target: target.to_owned(),
            version: env!("CARGO_PKG_VERSION").to_owned(),
            exe,
            state: state.ok_or("the system names no cache folder")?,
        })
    }

    /// Whether a day has passed since the last check.
    #[must_use]
    pub fn due(&self) -> bool {
        std::fs::metadata(self.state.join(LAST))
            .and_then(|m| m.modified())
            .map_or(true, |at| {
                // A time still to come is a clock set back: check again.
                SystemTime::now()
                    .duration_since(at)
                    .map_or(true, |age| age >= EVERY)
            })
    }

    /// Checks now, whenever the last time was, and updates when there is a
    /// newer release.
    ///
    /// # Errors
    /// The release can't be fetched, isn't what its checksum says or doesn't
    /// start, or the program can't be replaced, which then stays as it was.
    pub fn run(&self) -> Result<Outcome, String> {
        std::fs::create_dir_all(&self.state)
            .map_err(|e| format!("can't create {}: {e}", self.state.display()))?;
        let path = self.state.join(LOCK);
        let lock = std::fs::File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(&path)
            .map_err(|e| format!("can't open {}: {e}", path.display()))?;
        match lock.try_lock() {
            Ok(()) => {}
            Err(TryLockError::WouldBlock) => return Ok(Outcome::Busy),
            Err(TryLockError::Error(e)) => {
                let why = format!("can't lock {}: {e}", path.display());
                self.note(&why)?;
                return Err(why);
            }
        }
        let done = self.update();
        // Closing the file is not enough: a process being started at this
        // moment holds a copy of it, and the lock with it.
        let _ = lock.unlock();
        self.note(done.as_ref().err().map_or("", String::as_str))?;
        done
    }

    /// Keeps the time of a check and why it failed.
    fn note(&self, failure: &str) -> Result<(), String> {
        std::fs::create_dir_all(&self.state)
            .and_then(|()| std::fs::write(self.state.join(LAST), failure))
            .map_err(|e| format!("can't write to {}: {e}", self.state.display()))
    }

    fn update(&self) -> Result<Outcome, String> {
        let latest = self.latest()?;
        if numbers(&latest) <= numbers(&self.version) {
            return Ok(Outcome::Latest);
        }
        let bin = self.exe.parent().unwrap_or(Path::new("."));
        tidy(bin);
        // Beside the program: a rename can't cross file systems, and a
        // folder that can't be written is found out before the download.
        let work = bin.join(format!(".{NAME}-update-{}", std::process::id()));
        std::fs::create_dir(&work).map_err(|e| format!("can't write to {}: {e}", bin.display()))?;
        let done = self
            .fetch(&latest, &work)
            .and_then(|new| replace(&new, &self.exe));
        let _ = std::fs::remove_dir_all(&work);
        done.map(|()| Outcome::Updated(latest))
    }

    /// The version of the latest release: GitHub leads `releases/latest` to
    /// the page of its tag.
    fn latest(&self) -> Result<String, String> {
        let null = if cfg!(windows) { "NUL" } else { "/dev/null" };
        let page = format!("{}/releases/latest", self.repository);
        let led = self.curl(&[
            "--max-time",
            "60",
            "--output",
            null,
            "--write-out",
            "%{url_effective}",
            &page,
        ])?;
        led.rsplit_once("/releases/tag/v")
            .map(|(_, version)| version.trim().to_owned())
            .filter(|version| numbers(version).is_some())
            .ok_or_else(|| format!("{page} led to {led}, which names no release"))
    }

    /// Downloads the archive of `version` into `work`, checks it and gives
    /// the program unpacked from it.
    fn fetch(&self, version: &str, work: &Path) -> Result<PathBuf, String> {
        let name = format!("{NAME}-{version}-{}", self.target);
        let windows = self.target.contains("windows");
        let archive = format!("{name}.{}", if windows { "zip" } else { "tar.gz" });
        let from = format!("{}/releases/download/v{version}/{archive}", self.repository);
        let file = work.join(&archive);
        self.curl(&[
            "--max-time",
            "900",
            "--max-filesize",
            "268435456",
            "--output",
            &file.to_string_lossy(),
            &from,
        ])?;
        let sums = self.curl(&["--max-time", "60", &format!("{from}.sha256")])?;
        let want = sums.split_whitespace().next().unwrap_or_default();
        let got = sha256(&file).map_err(|e| format!("can't read {}: {e}", file.display()))?;
        if !got.eq_ignore_ascii_case(want) {
            return Err(format!("{from} has the checksum {got}, not {want}"));
        }
        output(
            Command::new(system("tar"))
                .arg("-xf")
                .arg(&archive)
                .current_dir(work),
        )?;
        let program = work
            .join(&name)
            .join(format!("{NAME}{}", if windows { ".exe" } else { "" }));
        let says = output(Command::new(&program).arg("--version"))?;
        if says.trim() != format!("{NAME} {version}") {
            return Err(format!("the program in {archive} says it is {says}"));
        }
        Ok(program)
    }

    /// What `curl` prints. Only HTTPS is followed, and the user's own
    /// settings for curl are left out: they may change what it prints.
    fn curl(&self, args: &[&str]) -> Result<String, String> {
        let only = if self.repository.starts_with("https:") {
            "=https"
        } else {
            "=http"
        };
        output(
            Command::new(system("curl"))
                .args(["--disable", "--silent", "--show-error", "--fail"])
                .args(["--location", "--proto", only, "--proto-redir", only])
                .args(["--connect-timeout", "20", "--retry", "2"])
                .args(args),
        )
    }
}

/// Starts the daily check in a process of its own, when one is due, so that
/// the line doesn't wait for it.
pub fn start(state: Option<PathBuf>) {
    if std::env::var_os(OFF).is_some_and(|v| !v.is_empty()) {
        return;
    }
    let Ok(updater) = Updater::own(state) else {
        return;
    };
    // Noted before it starts: with no place to keep the time, every refresh of
    // the line would check again.
    if !updater.due() || updater.note("").is_err() {
        return;
    }
    let mut command = Command::new(&updater.exe);
    command
        .arg("--update")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    // It outlives this process and the session.
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    // CREATE_NEW_PROCESS_GROUP and CREATE_NO_WINDOW, which curl and tar
    // inherit.
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, 0x0800_0200);
    if let Err(e) = command.spawn() {
        let _ = updater.note(&format!("can't start {}: {e}", updater.exe.display()));
    }
}

/// `1.20.3` as numbers, which compare as versions do; a version of any
/// other form is none.
fn numbers(version: &str) -> Option<[u64; 3]> {
    let parts: Vec<u64> = version
        .split('.')
        .map(|p| p.parse().ok().filter(|_| !p.starts_with('+')))
        .collect::<Option<_>>()?;
    parts.try_into().ok()
}

fn sha256(path: &Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(path)?;
    let mut hash = Sha256::new();
    let mut part = vec![0; 1 << 16];
    loop {
        let n = file.read(&mut part)?;
        if n == 0 {
            break;
        }
        hash.update(&part[..n]);
    }
    let mut hex = String::new();
    for byte in hash.finalize() {
        let _ = write!(hex, "{byte:02x}");
    }
    Ok(hex)
}

/// A program of the system's. On Windows by its full path: the `tar` of Git
/// for Windows may come first on `PATH`, and it reads no zip.
fn system(name: &str) -> PathBuf {
    match std::env::var_os("SystemRoot").filter(|_| cfg!(windows)) {
        Some(root) => Path::new(&root)
            .join("System32")
            .join(format!("{name}.exe")),
        None => PathBuf::from(name),
    }
}

/// What `command` prints; its own words when it fails.
fn output(command: &mut Command) -> Result<String, String> {
    let program = command.get_program().to_string_lossy().into_owned();
    let out = command
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("can't run {program}: {e}"))?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
    }
    let why = String::from_utf8_lossy(&out.stderr).trim().to_owned();
    Err(format!("{program} failed ({}): {why}", out.status))
}

/// Puts `new` at the name of `exe`. Windows doesn't let a running program be
/// written over or removed, but lets it be renamed: the old one steps aside
/// and is removed by a later update.
fn replace(new: &Path, exe: &Path) -> Result<(), String> {
    let failed = |e: std::io::Error| format!("can't replace {}: {e}", exe.display());
    if !cfg!(windows) {
        return std::fs::rename(new, exe).map_err(failed);
    }
    let old = exe.with_file_name(format!(".{NAME}-old-{}.exe", std::process::id()));
    std::fs::rename(exe, &old).map_err(failed)?;
    if let Err(e) = std::fs::rename(new, exe) {
        let _ = std::fs::rename(&old, exe);
        return Err(failed(e));
    }
    let _ = std::fs::remove_file(&old);
    Ok(())
}

/// Removes what earlier updates left in `bin`: a folder of one that was
/// stopped, an old program that was still running.
fn tidy(bin: &Path) {
    for entry in std::fs::read_dir(bin).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with(&format!(".{NAME}-update-")) {
            let _ = std::fs::remove_dir_all(entry.path());
        } else if name.starts_with(&format!(".{NAME}-old-")) {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::numbers;

    #[test]
    fn versions_compare_by_number() {
        assert!(numbers("0.10.0") > numbers("0.9.9"));
        assert!(numbers("1.0.0") > numbers("0.99.0"));
        for other in ["", "1.0", "1.0.0.0", "1.0.0-rc.1", "v1.0.0", "../1.0.0"] {
            assert_eq!(numbers(other), None, "{other}");
        }
    }
}
