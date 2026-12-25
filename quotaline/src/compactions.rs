//! How many times the session's context has been compacted. Claude Code
//! doesn't pass this number, so it is counted in the session's transcript,
//! where every compaction leaves a `compact_boundary` record. A transcript
//! grows to hundreds of megabytes and the line is drawn after every reply:
//! the store keeps how far each one has been read, and a call reads only
//! what was added since.

use std::fs::File;
use std::io::{BufRead as _, BufReader, Seek as _, SeekFrom};

use serde_json::{Value, json};

const RECORD: &str = "compact_boundary";
/// A transcript that hasn't grown for this long is dropped from the store
/// and read from the start if its session comes back.
const KEPT_SECONDS: i64 = 30 * 86_400;

/// What the transcript holds so far, or `None` when there is none to read.
/// Takes the store as last written and changes nothing, so it runs before
/// the store is locked: other sessions don't wait for a long first read.
pub fn read(kept: &Value, event: &Value) -> Option<Value> {
    let path = event["transcript_path"].as_str()?;
    let mut file = File::open(path).ok()?;
    let length = file
        .metadata()
        .ok()
        .filter(std::fs::Metadata::is_file)?
        .len();
    let last = &kept["compactions"][path];
    // a file shorter than what was read is another one under the same name
    let (mut read, mut ids) = match (last["read"].as_u64(), last["ids"].as_array()) {
        (Some(read), Some(ids)) if read <= length => (read, ids.clone()),
        _ => (0, vec![]),
    };
    file.seek(SeekFrom::Start(read)).ok()?;
    let mut file = BufReader::with_capacity(256 * 1024, file);
    let mut line = Vec::new();
    // a last line without its end is still being written: the next call
    // reads it whole
    while file.read_until(b'\n', &mut line).ok()? > 0 && line.ends_with(b"\n") {
        read += line.len() as u64;
        // a record copied further down the transcript is one compaction
        if let Some(id) = compaction(&line).filter(|id| !ids.contains(id)) {
            ids.push(id);
        }
        line.clear();
    }
    let mut all = before_branch(&kept["compactions"], &ids);
    all.append(&mut ids);
    Some(json!({"read": read, "ids": all}))
}

/// The compactions a branched session leaves out. Claude Code starts its
/// transcript with the last compaction of the session it came from, under
/// the same id, and drops the earlier ones. They are in the store when
/// quotaline has shown that session; `ids` are those of the branch.
fn before_branch(all: &Value, ids: &[Value]) -> Vec<Value> {
    let Some(first) = ids.first() else {
        return vec![];
    };
    all.as_object()
        .into_iter()
        .flat_map(serde_json::Map::values)
        .filter_map(|other| {
            let other = other["ids"].as_array()?;
            Some(&other[..other.iter().position(|id| id == first)?])
        })
        .max_by_key(|before| before.len())
        .map(<[Value]>::to_vec)
        .unwrap_or_default()
}

/// The id of the compaction the transcript's line records, if it records
/// one of the main conversation. The words alone prove nothing: a tool's
/// output may quote them.
fn compaction(line: &[u8]) -> Option<Value> {
    let line = std::str::from_utf8(line).ok()?;
    if !line.contains(RECORD) {
        return None;
    }
    let mut record: Value = serde_json::from_str(line).ok()?;
    (record["type"] == "system" && record["subtype"] == RECORD && record["isSidechain"] != true)
        .then(|| record["uuid"].take())
        .filter(Value::is_string)
}

/// Stores what `read` has found, if the transcript has grown since.
pub fn keep(kept: &mut Value, event: &Value, found: &Value, now: i64) {
    let Some(path) = event["transcript_path"].as_str() else {
        return;
    };
    if kept["compactions"][path]["read"] == found["read"] {
        return;
    }
    let all = crate::object(&mut kept["compactions"]);
    if let Some(all) = all.as_object_mut() {
        all.retain(|_, last| last["seen"].as_i64() > Some(now - KEPT_SECONDS));
    }
    let mut found = found.clone();
    found["seen"] = json!(now);
    all[path] = found;
}
