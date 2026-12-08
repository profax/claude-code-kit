//! `quotaline` updates itself from a release, here one served on this
//! machine: an archive of the very program under test, which an "older"
//! copy of it takes for a newer version.

// quotaline is a program without a library: the module is compiled here
#[allow(dead_code, reason = "only the program starts the daily check")]
#[path = "../src/update.rs"]
mod update;

use std::fs;
use std::io::{BufRead, BufReader, ErrorKind, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime};

use sha2::{Digest, Sha256};
use update::{Outcome, Updater};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const TARGET: &str = if cfg!(windows) {
    "test-windows"
} else {
    "test-unix"
};
const PROGRAM: &str = if cfg!(windows) {
    "quotaline.exe"
} else {
    "quotaline"
};

/// A folder of its own under the system's temporary one, removed when the
/// test ends.
struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Scratch {
        static N: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "quotaline-update-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Starts a program this test has just written. A process that another test
/// starts at the same moment holds a copy of the file open for writing until
/// it becomes its own program, and Linux doesn't run such a file.
fn spawn(command: &mut Command) -> Child {
    for _ in 0..100 {
        match command.spawn() {
            Err(e) if e.kind() == ErrorKind::ExecutableFileBusy => {
                std::thread::sleep(Duration::from_millis(50));
            }
            started => return started.unwrap(),
        }
    }
    panic!("the program stays busy");
}

/// Serves the files of `dir` by their names, and leads `releases/latest` to
/// the page of `version`. Gives the repository's address.
fn serve(dir: PathBuf, version: &str) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", listener.local_addr().unwrap());
    let page = format!("{at}/releases/tag/v{version}");
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
            let first = lines.next().unwrap().unwrap();
            while lines.next().is_some_and(|l| !l.unwrap().is_empty()) {}
            let path = first.split(' ').nth(1).unwrap();
            let name = path.rsplit('/').next().unwrap();
            let (status, body) = if path == "/releases/latest" {
                (format!("302 Found\r\nLocation: {page}"), vec![])
            } else if path.starts_with("/releases/tag/") {
                ("200 OK".to_owned(), b"a page".to_vec())
            } else {
                match fs::read(dir.join(name)) {
                    Ok(body) => ("200 OK".to_owned(), body),
                    Err(_) => ("404 Not Found".to_owned(), vec![]),
                }
            };
            let head = format!(
                "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(&body);
        }
    });
    at
}

/// A release that holds the program under test, and an installed copy of it
/// that takes itself for 0.0.1.
struct Machine {
    release: Scratch,
    bin: Scratch,
    state: Scratch,
}

impl Machine {
    fn new() -> Machine {
        let machine = Machine {
            release: Scratch::new(),
            bin: Scratch::new(),
            state: Scratch::new(),
        };
        let name = format!("quotaline-{VERSION}-{TARGET}");
        let folder = machine.release.0.join(&name);
        fs::create_dir(&folder).unwrap();
        fs::copy(env!("CARGO_BIN_EXE_quotaline"), folder.join(PROGRAM)).unwrap();
        let tar = match std::env::var_os("SystemRoot") {
            Some(root) if cfg!(windows) => Path::new(&root).join("System32").join("tar.exe"),
            _ => PathBuf::from("tar"),
        };
        // On Windows `-a` makes a zip, by the name.
        let how = if cfg!(windows) { "-acf" } else { "-czf" };
        let packed = Command::new(tar)
            .args([how, &Machine::archive(), &name])
            .current_dir(&machine.release.0)
            .status()
            .unwrap();
        assert!(packed.success());
        machine.sum();
        fs::write(machine.exe(), "the old program").unwrap();
        machine
    }

    fn archive() -> String {
        let kind = if cfg!(windows) { "zip" } else { "tar.gz" };
        format!("quotaline-{VERSION}-{TARGET}.{kind}")
    }

    /// Writes the checksum of the archive as it is now.
    fn sum(&self) {
        let archive = Machine::archive();
        let hash = Sha256::digest(fs::read(self.release.0.join(&archive)).unwrap());
        let hex = hash
            .iter()
            .fold(String::new(), |hex, b| hex + &format!("{b:02x}"));
        let sums = self.release.0.join(format!("{archive}.sha256"));
        fs::write(sums, format!("{hex}  {archive}\n")).unwrap();
    }

    fn exe(&self) -> PathBuf {
        self.bin.0.join(PROGRAM)
    }

    fn updater(&self, version: &str) -> Updater {
        Updater {
            repository: serve(self.release.0.clone(), VERSION),
            target: TARGET.to_owned(),
            version: version.to_owned(),
            exe: self.exe(),
            state: self.state.0.join("cache"),
        }
    }

    /// The names in the program's folder: an update leaves nothing there.
    fn names(&self) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(&self.bin.0)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        names
    }
}

#[test]
fn a_newer_release_takes_the_place_of_the_program() {
    let machine = Machine::new();
    let updater = machine.updater("0.0.1");
    assert!(updater.due(), "never checked");
    assert_eq!(updater.run(), Ok(Outcome::Updated(VERSION.to_owned())));
    assert_eq!(
        fs::read(machine.exe()).unwrap(),
        fs::read(env!("CARGO_BIN_EXE_quotaline")).unwrap()
    );
    assert_eq!(machine.names(), [PROGRAM]);
    assert!(!updater.due(), "checked just now");

    let last = updater.state.join("update");
    assert_eq!(fs::read_to_string(&last).unwrap(), "", "nothing failed");
    fs::File::options()
        .write(true)
        .open(&last)
        .unwrap()
        .set_modified(SystemTime::now() - Duration::from_secs(25 * 60 * 60))
        .unwrap();
    assert!(updater.due(), "a day has passed");
}

/// A session runs the program while another one's update replaces it, which
/// Windows allows only by a rename.
#[test]
fn a_running_program_is_replaced_and_goes_on() {
    let machine = Machine::new();
    fs::copy(env!("CARGO_BIN_EXE_quotaline"), machine.exe()).unwrap();
    let mut running = spawn(
        Command::new(machine.exe())
            .env("HOME", &machine.state.0)
            .env("USERPROFILE", &machine.state.0)
            .env("LOCALAPPDATA", &machine.state.0)
            .env("XDG_CACHE_HOME", &machine.state.0)
            .env("CLAUDE_CONFIG_DIR", &machine.state.0)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped()),
    );
    assert_eq!(
        machine.updater("0.0.1").run(),
        Ok(Outcome::Updated(VERSION.to_owned()))
    );
    let mut input = running.stdin.take().unwrap();
    write!(input, r#"{{"model":{{"display_name":"Opus"}}}}"#).unwrap();
    drop(input);
    let out = running.wait_with_output().unwrap();
    assert!(
        String::from_utf8_lossy(&out.stdout).contains("Opus"),
        "{out:?}"
    );

    // What Windows could not remove then goes with the next update.
    assert_eq!(
        machine.updater("0.0.1").run(),
        Ok(Outcome::Updated(VERSION.to_owned()))
    );
    assert_eq!(machine.names(), [PROGRAM]);
}

#[test]
fn the_same_or_an_older_release_changes_nothing() {
    let machine = Machine::new();
    for version in [VERSION, "999.0.0"] {
        assert_eq!(machine.updater(version).run(), Ok(Outcome::Latest));
    }
    assert_eq!(fs::read(machine.exe()).unwrap(), b"the old program");
}

#[test]
fn an_archive_that_is_not_what_it_should_be_changes_nothing() {
    let refused = |machine: &Machine, why: &str| {
        let updater = machine.updater("0.0.1");
        let failure = updater.run().unwrap_err();
        assert!(failure.contains(why), "{failure}");
        assert_eq!(fs::read(machine.exe()).unwrap(), b"the old program");
        assert_eq!(machine.names(), [PROGRAM]);
        assert_eq!(
            fs::read_to_string(updater.state.join("update")).unwrap(),
            failure,
            "kept"
        );
        assert!(!updater.due(), "the next try is a day later");
    };

    let machine = Machine::new();
    let archive = machine.release.0.join(Machine::archive());
    let mut bytes = fs::read(&archive).unwrap();
    bytes.push(0);
    fs::write(&archive, bytes).unwrap();
    refused(&machine, "checksum");

    fs::write(&archive, "not an archive").unwrap();
    machine.sum();
    refused(&machine, "tar");

    fs::remove_file(&archive).unwrap();
    refused(&machine, "404");
}

/// A build from source has no archive to come from.
#[test]
fn a_build_from_source_says_it_is_one() {
    let out = Command::new(env!("CARGO_BIN_EXE_quotaline"))
        .arg("--update")
        .output()
        .unwrap();
    assert_eq!(out.status.code(), Some(1));
    let said = String::from_utf8_lossy(&out.stderr);
    assert!(said.contains("built from source"), "{said}");
}
