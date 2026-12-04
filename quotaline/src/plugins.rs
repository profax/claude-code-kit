//! Plugins that show what quotaline shows. Claude Code loads them next to
//! the status line, so nothing breaks, but the same numbers show twice.
//! `--setup` names them once quotaline is the status line and removes them
//! only on the user's yes; otherwise it prints the commands that would.

use std::io;
use std::process::{Command, Output, Stdio};

use serde_json::Value;

use crate::setup::ask;

/// Plugins known to show what quotaline shows, with what that is.
const SAME_JOB: [(&str, &str); 2] = [
    ("sub-meter@better-claude", "the 5-hour and weekly limits"),
    ("context-meter@better-claude", "the context window fill"),
];

/// An enabled plugin from `SAME_JOB`, as `claude plugin list --json` lists it.
#[derive(Debug, PartialEq)]
struct Found {
    id: String,
    scope: String,
    shows: &'static str,
}

impl Found {
    fn command(&self) -> String {
        format!("claude plugin uninstall {} --scope {}", self.id, self.scope)
    }
}

/// The enabled plugins of `SAME_JOB` in the output of `claude plugin list
/// --json`, or `None` when it isn't such a list.
fn same_job(list: &str) -> Option<Vec<Found>> {
    let list: Value = serde_json::from_str(list).ok()?;
    let found = list
        .as_array()?
        .iter()
        .filter(|plugin| plugin["enabled"] == true)
        .filter_map(|plugin| {
            let id = plugin["id"].as_str()?;
            let scope = plugin["scope"].as_str()?;
            let &(_, shows) = SAME_JOB.iter().find(|(known, _)| *known == id)?;
            Some(Found {
                id: id.to_owned(),
                scope: scope.to_owned(),
                shows,
            })
        })
        .collect();
    Some(found)
}

/// Runs Claude Code's command line with `args`. Its npm package installs
/// `claude.cmd` on Windows, which a bare `claude` doesn't find there.
fn claude(args: &[&str]) -> io::Result<Output> {
    let run = |program: &str| {
        Command::new(program)
            .args(args)
            .stdin(Stdio::null())
            .output()
    };
    match run("claude") {
        Err(error) if cfg!(windows) && error.kind() == io::ErrorKind::NotFound => run("claude.cmd"),
        result => result,
    }
}

/// What a command that failed said, or its exit status when it said nothing.
fn failure(output: &Output) -> String {
    let said = String::from_utf8_lossy(&output.stderr).trim().to_owned();
    if said.is_empty() {
        output.status.to_string()
    } else {
        said
    }
}

/// Names the plugins that show what quotaline shows and removes them on the
/// user's yes; `yes` answers in advance. Without `claude` on the PATH there
/// is nothing to ask, and a list that can't be had is only reported: the
/// status line is in place either way. A removal that fails is an error.
pub fn offer(yes: bool) -> Result<(), String> {
    let output = match claude(&["plugin", "list", "--json"]) {
        Ok(output) => output,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => {
            eprintln!("{}", cannot_list(&error.to_string()));
            return Ok(());
        }
    };
    let found = if output.status.success() {
        same_job(&String::from_utf8_lossy(&output.stdout))
    } else {
        None
    };
    let Some(found) = found else {
        eprintln!("{}", cannot_list(&failure(&output)));
        return Ok(());
    };
    if found.is_empty() {
        return Ok(());
    }
    println!("\nClaude Code also runs plugins that show what quotaline shows:\n");
    for plugin in &found {
        println!("  {}: {}", plugin.id, plugin.shows);
    }
    println!("\nThey stand next to the status line, so the same numbers show twice.");
    if !ask("Remove them?", yes) {
        println!("They stay. To remove them later, run:\n");
        for plugin in &found {
            println!("  {}", plugin.command());
        }
        return Ok(());
    }
    let mut failed = Vec::new();
    for plugin in &found {
        let args = ["plugin", "uninstall", &plugin.id, "--scope", &plugin.scope];
        match claude(&args) {
            Ok(output) if output.status.success() => println!("Removed {}.", plugin.id),
            Ok(output) => failed.push((plugin, failure(&output))),
            Err(error) => failed.push((plugin, error.to_string())),
        }
    }
    if failed.is_empty() {
        println!("Restart Claude Code to drop them from open sessions.");
        return Ok(());
    }
    let message: Vec<String> = failed
        .into_iter()
        .map(|(plugin, why)| {
            format!(
                "Couldn't remove {}: {why}\nRun: {}",
                plugin.id,
                plugin.command()
            )
        })
        .collect();
    Err(message.join("\n"))
}

fn cannot_list(why: &str) -> String {
    format!(
        "Couldn't list Claude Code's plugins, so quotaline didn't look for ones \
         that show the same numbers: {why}"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_enabled_plugins_of_the_list_are_found() {
        let list = r#"[
            {"id": "sub-meter@better-claude", "scope": "user", "enabled": true},
            {"id": "context-meter@better-claude", "scope": "local", "enabled": false},
            {"id": "context-meter@someone-else", "scope": "user", "enabled": true},
            {"id": "quick-peek@claude-code-kit", "scope": "user", "enabled": true}
        ]"#;
        assert_eq!(
            same_job(list),
            Some(vec![Found {
                id: "sub-meter@better-claude".into(),
                scope: "user".into(),
                shows: "the 5-hour and weekly limits",
            }])
        );
    }

    #[test]
    fn output_that_is_no_list_finds_nothing() {
        for text in ["", "not json", "{}", r#"{"plugins": []}"#] {
            assert_eq!(same_job(text), None, "{text}");
        }
        assert_eq!(same_job("[]"), Some(vec![]));
    }

    #[test]
    fn command_removes_from_the_scope_it_was_installed_in() {
        let plugin = Found {
            id: "context-meter@better-claude".into(),
            scope: "project".into(),
            shows: "",
        };
        assert_eq!(
            plugin.command(),
            "claude plugin uninstall context-meter@better-claude --scope project"
        );
    }
}
