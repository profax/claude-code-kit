//! Parts of the line, with ANSI colors. Yellow and red mark a number close
//! to its limit, or a context compacted unusually often, and are used for
//! nothing else.

use serde_json::{Value, json};

/// "12m", "4h 5m", "2d 23h 5m": the time left, rounded up to a minute.
fn left(seconds: i64) -> String {
    let minutes = (seconds + 59) / 60;
    if minutes < 60 {
        return format!("{minutes}m");
    }
    let hours = minutes / 60;
    if hours < 24 {
        return format!("{hours}h {}m", minutes % 60);
    }
    format!("{}d {}h {}m", hours / 24, hours % 24, minutes % 60)
}

/// A limit window as a part of the line, or `None` without a percentage.
/// `timed` tells whether to add the time left until the reset. A window that
/// has reset shows 0% until a session brings the next one, and nothing once
/// `length` seconds have passed without one: the next window would have
/// ended too, and the user may have left the subscription.
pub fn window(name: &str, limit: &Value, now: i64, timed: bool, length: i64) -> Option<String> {
    let used = limit["used_percentage"].as_f64()?;
    let reset = limit["resets_at"].as_i64();
    if let Some(r) = reset.filter(|&r| r <= now) {
        return (now.saturating_sub(r) < length).then(|| format!("{} 0%", dim(name)));
    }
    let reset = reset
        .filter(|_| timed)
        .map_or(String::new(), |r| dim(&format!(" ↻ {}", left(r - now))));
    Some(format!(
        "{} {}{reset}",
        dim(name),
        painted(used, LIMIT_WARN, LIMIT_DANGER)
    ))
}

/// Weekly limits of single models, each under the model's name. The time is
/// shown only when it is the limit's own: a limit without one resets
/// together with the week. A limit that has reset is left out: only the
/// server reports the next one, and 0% until then would be a guess.
pub fn scoped(kept: &Value, now: i64) -> Vec<String> {
    let week = kept["seven_day"]["resets_at"].as_i64();
    kept["scoped"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|limit| {
            let name = printable(limit["name"].as_str()?).to_lowercase();
            let own = limit["resets_at"].as_i64();
            if own.or(week).is_some_and(|reset| reset <= now) {
                return None;
            }
            let timed = own.zip(week).is_some_and(|(o, w)| o.abs_diff(w) > 60);
            let mut limit = limit.clone();
            limit["resets_at"] = json!(own.or(week));
            window(&name, &limit, now, timed, 0)
        })
        .collect()
}

/// `text` without control characters: names come from the session's data
/// and from a store anyone can edit, and an escape sequence in one would
/// reach the terminal.
fn printable(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).collect()
}

/// A limit turns yellow with a quarter of it left and red with a tenth.
const LIMIT_WARN: i64 = 75;
const LIMIT_DANGER: i64 = 90;

/// The percentage as a whole number, yellow from `warn`, red from `danger`.
// a percentage is within 0..=100 after round()
#[expect(clippy::cast_possible_truncation)]
fn painted(used: f64, warn: i64, danger: i64) -> String {
    let percent = used.round() as i64;
    let color = if percent >= danger {
        "\x1b[31m"
    } else if percent >= warn {
        "\x1b[33m"
    } else {
        return format!("{percent}%");
    };
    format!("{color}{percent}%\x1b[0m")
}

/// Gray for labels and times, so the eye lands on the numbers. A fixed gray
/// and not the dim attribute (SGR 2), which nearly vanishes on a light theme.
/// 243 is the step of the 256-color ramp that keeps about 4.5:1 contrast on
/// both a white and a black background.
pub fn dim(text: &str) -> String {
    format!("\x1b[38;5;243m{text}\x1b[0m")
}

/// The model in its family's color, with the effort level and the fast mode.
/// Both change in the middle of a session, and the line shows the current
/// ones.
pub fn model(event: &Value) -> Option<String> {
    let name = printable(event["model"]["display_name"].as_str()?);
    let name = name.trim_start_matches("Claude ");
    let color = match name.split(' ').next() {
        Some("Opus") => "\x1b[1;35m",
        Some("Fable") => "\x1b[1;36m",
        Some("Sonnet") => "\x1b[1;34m",
        Some("Haiku") => "\x1b[1;32m",
        _ => "\x1b[1m",
    };
    let mut shown = format!("{color}{name}\x1b[0m");
    if let Some(level) = event["effort"]["level"].as_str().map(printable) {
        // xhigh and max use up the limits faster: they stand out
        let level = match level.as_str() {
            "xhigh" | "max" => format!("\x1b[1m{level}\x1b[0m"),
            "high" => level,
            _ => dim(&level),
        };
        shown = format!("{shown} {level}");
    }
    if event["fast_mode"] == true {
        shown.push_str(" \x1b[36mfast\x1b[0m");
    }
    Some(shown)
}

/// Context fill: yellow from half (time to compact), red from three quarters
/// (a new session is the better choice). After it, how many times the
/// context has been compacted, once it has been.
pub fn context(event: &Value, compactions: usize) -> Option<String> {
    let used = event["context_window"]["used_percentage"].as_f64()?;
    let times = format!("×{compactions}");
    let times = match compactions {
        0 => String::new(),
        COMPACTIONS_DANGER.. => format!(" \x1b[31m{times}\x1b[0m"),
        COMPACTIONS_WARN.. => format!(" \x1b[33m{times}\x1b[0m"),
        _ => format!(" {}", dim(&times)),
    };
    Some(format!("{} {}{times}", dim("ctx"), painted(used, 50, 75)))
}

/// Set by how rare it is, not by a known harm: under one session in ten is
/// compacted three times, and about one in thirty five times.
const COMPACTIONS_WARN: usize = 3;
const COMPACTIONS_DANGER: usize = 5;

#[cfg(test)]
mod tests {
    use super::*;

    fn at(reset: i64, used: f64) -> Value {
        json!({"resets_at": reset, "used_percentage": used})
    }

    #[test]
    fn time_left_in_words() {
        assert_eq!(left(30), "1m");
        assert_eq!(left(59 * 60), "59m");
        assert_eq!(left(4 * 3600 + 5 * 60), "4h 5m");
        assert_eq!(left(71 * 3600 + 5 * 60), "2d 23h 5m");
    }

    #[test]
    fn line_words() {
        assert_eq!(
            window("5h", &at(1000, 10.4), 1000 - 3600, true, 18_000).unwrap(),
            "\x1b[38;5;243m5h\x1b[0m 10%\x1b[38;5;243m ↻ 1h 0m\x1b[0m"
        );
        assert_eq!(
            window("week", &at(1000, 75.0), 0, true, 604_800).unwrap(),
            "\x1b[38;5;243mweek\x1b[0m \x1b[33m75%\x1b[0m\x1b[38;5;243m ↻ 17m\x1b[0m"
        );
        assert_eq!(
            window("5h", &at(1000, 50.0), 1000, true, 18_000).unwrap(),
            "\x1b[38;5;243m5h\x1b[0m 0%"
        );
        assert!(window("5h", &at(1000, 50.0), 1000 + 18_000, true, 18_000).is_none());
        assert!(window("5h", &at(i64::MIN, 50.0), 1000, true, 18_000).is_none());
        assert!(window("5h", &Value::Null, 0, true, 18_000).is_none());
        let ctx = |p: f64| context(&json!({"context_window": {"used_percentage": p}}), 0);
        assert_eq!(ctx(34.4).unwrap(), "\x1b[38;5;243mctx\x1b[0m 34%");
        assert_eq!(
            ctx(50.0).unwrap(),
            "\x1b[38;5;243mctx\x1b[0m \x1b[33m50%\x1b[0m"
        );
        assert_eq!(
            ctx(80.0).unwrap(),
            "\x1b[38;5;243mctx\x1b[0m \x1b[31m80%\x1b[0m"
        );
        assert!(context(&json!({}), 2).is_none());
    }

    #[test]
    fn compactions_follow_the_context() {
        let ctx = |n| context(&json!({"context_window": {"used_percentage": 47.0}}), n).unwrap();
        let gray = |text: &str| format!("\x1b[38;5;243m{text}\x1b[0m");
        let line = |times: &str| format!("{} 47%{times}", gray("ctx"));
        assert_eq!(ctx(0), line(""));
        assert_eq!(ctx(1), line(&format!(" {}", gray("×1"))));
        assert_eq!(ctx(2), line(&format!(" {}", gray("×2"))));
        assert_eq!(ctx(3), line(" \x1b[33m×3\x1b[0m"));
        assert_eq!(ctx(4), line(" \x1b[33m×4\x1b[0m"));
        assert_eq!(ctx(5), line(" \x1b[31m×5\x1b[0m"));
        assert_eq!(ctx(12), line(" \x1b[31m×12\x1b[0m"));
    }

    #[test]
    fn model_limit_names_its_own_time_only() {
        let line = |fable: Value| {
            scoped(
                &json!({"seven_day": at(1000, 26.0), "scoped": [fable]}),
                400,
            )
            .join(" ")
        };
        let gray = |text: &str| format!("\x1b[38;5;243m{text}\x1b[0m");
        // resets together with the week, or names no time of its own
        let with_week = format!("{} 64%", gray("fable"));
        assert_eq!(
            line(json!({"name": "Fable", "used_percentage": 64.0, "resets_at": 1030})),
            with_week
        );
        assert_eq!(
            line(json!({"name": "Fable", "used_percentage": 64.0, "resets_at": null})),
            with_week
        );
        // a time of its own
        assert_eq!(
            line(json!({"name": "Fable", "used_percentage": 95.0, "resets_at": 4000})),
            format!("{} \x1b[31m95%\x1b[0m{}", gray("fable"), gray(" ↻ 1h 0m"))
        );
    }

    #[test]
    fn model_limit_after_its_reset_waits_for_the_server() {
        // only the server knows a model's limit: 0% after the reset would be a guess
        let shown = |fable: Value, now: i64| {
            scoped(
                &json!({"seven_day": at(1000, 26.0), "scoped": [fable]}),
                now,
            )
        };
        // the week has reset
        let with_week = json!({"name": "Fable", "used_percentage": 64.0, "resets_at": null});
        assert_eq!(shown(with_week.clone(), 1000), Vec::<String>::new());
        assert_eq!(shown(with_week, 5000), Vec::<String>::new());
        // its own time has come, the week goes on
        let own = json!({"name": "Fable", "used_percentage": 64.0, "resets_at": 500});
        assert_eq!(shown(own, 600), Vec::<String>::new());
    }

    #[test]
    fn names_carry_no_control_characters() {
        // a store anyone can edit and a session's data would otherwise send
        // their escape sequences to the terminal
        let event = json!({"model": {"display_name": "Opus 5.5\x1b]0;title\x07"},
                           "effort": {"level": "hi\x1b[2Jgh"}});
        assert_eq!(
            model(&event).unwrap(),
            "\x1b[1;35mOpus 5.5]0;title\x1b[0m \x1b[38;5;243mhi[2Jgh\x1b[0m"
        );
        let kept = json!({"scoped": [{"name": "Fa\x1b[31mble\u{9b}", "used_percentage": 5.0, "resets_at": 1000}]});
        assert_eq!(scoped(&kept, 0), ["\x1b[38;5;243mfa[31mble\x1b[0m 5%"]);
    }

    #[test]
    fn model_with_effort() {
        let event = json!({"model": {"display_name": "Opus 5.5"}, "effort": {"level": "xhigh"}});
        assert_eq!(
            model(&event).unwrap(),
            "\x1b[1;35mOpus 5.5\x1b[0m \x1b[1mxhigh\x1b[0m"
        );
        let fast = json!({"model": {"display_name": "Claude Fable 5.2"}, "fast_mode": true});
        assert_eq!(
            model(&fast).unwrap(),
            "\x1b[1;36mFable 5.2\x1b[0m \x1b[36mfast\x1b[0m"
        );
        assert!(model(&json!({})).is_none());
    }
}
