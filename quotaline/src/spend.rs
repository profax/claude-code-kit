//! What sessions billed by API key have spent: the session's cost and the
//! day's total across this machine's sessions. Both are Claude Code's
//! estimate by list prices, not an invoice. Subscription sessions are left
//! out: Claude Code counts the same cost for them, but nobody pays it.

use serde_json::{Value, json};

use crate::render::dim;

/// The session's cost in dollars, once it has spent half a cent since its
/// start: the cost it brought from before is shown with its first spending.
fn session(kept: &Value, event: &Value) -> Option<String> {
    let usd = event["cost"]["total_cost_usd"].as_f64()?;
    let id = event["session_id"].as_str().unwrap_or("");
    let from = kept["spend"]["sessions"][id]["from"]
        .as_f64()
        .unwrap_or(0.0);
    (usd >= 0.005 && usd - from >= 0.005).then(|| format!("${usd:.2}"))
}

/// How long a session is remembered after it was last seen: it can be
/// resumed weeks later.
const KEPT: i64 = 30 * 86_400;

/// Whether the session was ever seen with subscription limits.
pub fn is_subscribed(kept: &Value, id: &str) -> bool {
    kept["spend"]["sessions"][id]["subscribed"] == true
}

/// Remembers that a subscription pays for the session. Its numbers in the
/// store are forgotten once its windows have reset, and an idle session's
/// data has no limits from then on. Noted once a day, not at every call.
pub fn subscribed(kept: &mut Value, event: &Value, now: i64) {
    let Some(id) = event["session_id"].as_str() else {
        return;
    };
    let seen = kept["spend"]["sessions"][id]["seen"].as_i64();
    if is_subscribed(kept, id) && seen.is_some_and(|seen| now - seen < 86_400) {
        return;
    }
    let spend = crate::object(&mut kept["spend"]);
    if let Some(sessions) = spend["sessions"].as_object_mut() {
        sessions.retain(|_, last| last["seen"].as_i64() > Some(now - KEPT));
    }
    crate::object(&mut spend["sessions"])[id] = json!({"subscribed": true, "seen": now});
}

/// Adds to `day` what the session has spent since its last call. The day is
/// built from these additions, not from session totals: a session outlives a
/// day, and a cost lower than the last one means Claude Code started counting
/// the session from zero. The first cost of a session never seen is where it
/// starts, not spending: after /clear or on resume the session has a new id,
/// its cost carries what the process spent before, and a subscription
/// session has no limits in its data until its next response.
pub fn tally(kept: &mut Value, event: &Value, day: &str, now: i64) {
    let spend = crate::object(&mut kept["spend"]);
    if spend["day"] != day {
        spend["day"] = json!(day);
        spend["total"] = json!(0.0);
        if let Some(sessions) = spend["sessions"].as_object_mut() {
            sessions.retain(|_, last| last["seen"].as_i64() > Some(now - KEPT));
        }
    }
    let (Some(id), Some(cost)) = (
        event["session_id"].as_str(),
        event["cost"]["total_cost_usd"].as_f64(),
    ) else {
        return;
    };
    let last = spend["sessions"][id]["cost"].as_f64();
    let (added, from) = match last {
        None => (0.0, cost),
        Some(last) if cost < last => (cost, 0.0),
        Some(last) => (
            cost - last,
            spend["sessions"][id]["from"].as_f64().unwrap_or(0.0),
        ),
    };
    if added > 0.0 {
        spend["total"] = json!(spend["total"].as_f64().unwrap_or(0.0) + added);
    }
    if added > 0.0 || last.is_none() {
        crate::object(&mut spend["sessions"])[id] =
            json!({"cost": cost, "seen": now, "from": from});
    }
}

/// The session's cost and the day's total as parts of the line. The day is
/// left out while it only repeats the session.
pub fn shown(kept: &Value, event: &Value) -> Vec<String> {
    let cost = event["cost"]["total_cost_usd"].as_f64().unwrap_or(0.0);
    let day = kept["spend"]["total"].as_f64().unwrap_or(0.0);
    let mut parts: Vec<String> = session(kept, event).into_iter().collect();
    if day >= 0.005 && (day - cost).abs() >= 0.005 {
        parts.push(format!("{} ${day:.2}", dim("today")));
    }
    parts
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spent_in_dollars() {
        let cost = |usd: f64| session(&json!({}), &json!({"cost": {"total_cost_usd": usd}}));
        assert_eq!(cost(1.238).unwrap(), "$1.24");
        assert_eq!(cost(0.005).unwrap(), "$0.01");
        assert!(cost(0.004).is_none());
        assert!(session(&json!({}), &json!({})).is_none());
    }
}
