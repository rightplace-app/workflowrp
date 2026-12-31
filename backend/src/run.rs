//! The program that runs workflows, RightPlace's sidecar `rightplace.robinpath`, for the Run button of the page.
//!
//! There is one for the whole Applet, used by every window: the key is always
//! the same and the methods belong to no Resource. The page writes lines to it.
//! What it answers comes to every page as the event [`EVENT`], in pieces that
//! may end in the middle of a line. The lines themselves are the page's matter
//! (`page/lib/run/`); nothing here reads them.

use crate::model::{fail, object, req_str};
use crate::R;
use rp_applet_guest::{Ctx, MethodError, OpError};
use serde_json::{json, Value};

/// The entry of `sidecars` in applet.json.
pub const PROGRAM: &str = "robinpath";
pub const KEY: &str = "host";
pub const EVENT: &str = "@rightplace/workflow.runFrame";
/// Core writes 64 KiB at once. This leaves room, and is what the page keeps to.
pub const TEXT_MAX_BYTES: usize = 60_000;

/// `{ running, processKey }` from what Core says of the process. One that is
/// ending still takes lines and answers none, so it does not count.
fn state(process: &Value) -> Value {
    json!({
        "running": matches!(process["state"].as_str(), Some("running" | "ready")),
        "processKey": process["processKey"].as_str(),
    })
}

/// Core has no process under the key, or it has ended. In the moment between its
/// end and Core's note of it, only what guarded it is gone.
fn is_gone(error: &OpError) -> bool {
    ["not_found", "has exited", "process guard is gone"].iter().any(|word| error.message.contains(word))
}

fn failed(error: OpError) -> MethodError {
    if is_gone(&error) {
        fail("RUNNER_GONE", "the program that runs workflows is not running")
    } else {
        fail("RUNNER_FAILED", error.to_string())
    }
}

/// Starts the program, or answers with the one that runs. When it may not start,
/// `details.reason` is Core's own word for why: `absent`, `downloading`, `failed`, `not_listed`, …;
/// or `no_permission`, when `sidecars:run` was not granted.
pub fn start_runner(ctx: &Ctx, _params: Value) -> R {
    let request = json!({
        "id": PROGRAM,
        "key": KEY,
        "output": {
            "event": EVENT,
            "mode": "chunks",
            "flushMs": 10,
            "flushBytes": 32768,
            "retainBytes": 0,
            "payload": { "key": KEY },
        },
        // A page with a run asks for the status all the time. When nobody does, it ends.
        "idleTimeoutMs": 120_000,
    });
    let started = match ctx.op("sidecars.start", request) {
        Ok(started) => started,
        Err(error) => {
            let reason = if error.code == "permission_denied" {
                json!("no_permission")
            } else {
                let status = ctx.op("sidecars.status", json!({ "id": PROGRAM })).unwrap_or_default();
                // It is there, and did not start all the same: that says nothing about why.
                match status["state"].as_str() {
                    None | Some("ready") => Value::Null,
                    Some("unavailable") => status["reason"].clone(),
                    Some(state) => json!(state),
                }
            };
            return Err(fail("RUNNER_UNAVAILABLE", error.message).with_details(json!({ "reason": reason })));
        }
    };
    if started["alreadyRunning"] == true {
        // Nobody may have asked for it for almost two minutes: it must not end under the new run.
        return runner_status(ctx, Value::Null);
    }
    Ok(state(&started))
}

/// Whether the program is on this computer, and how far its download is. With `ask` RightPlace puts its own
/// question to the person; nothing here answers it.
pub fn runner_program(ctx: &Ctx, params: Value) -> R {
    let is_asking = params["ask"] == true;
    let found = ctx.op(if is_asking { "sidecars.request" } else { "sidecars.status" }, json!({ "id": PROGRAM })).map_err(failed)?;
    let part = match (found["received"].as_f64(), found["total"].as_f64()) {
        (Some(received), Some(total)) if total > 0.0 => json!((received / total).clamp(0.0, 1.0)),
        _ => Value::Null,
    };
    Ok(json!({ "state": found["state"], "part": part, "asked": found["asked"] == true }))
}

/// Whether it runs. Asking also keeps it from ending on its own.
pub fn runner_status(ctx: &Ctx, _params: Value) -> R {
    match ctx.op("sidecars.touch", json!({ "key": KEY })) {
        Ok(process) => Ok(state(&process)),
        Err(error) if is_gone(&error) => Ok(state(&Value::Null)),
        Err(error) => Err(failed(error)),
    }
}

/// Writes whole lines. The program is shared: half a line would spoil the next
/// one, which may be another window's.
pub fn send_to_runner(ctx: &Ctx, params: Value) -> R {
    let text = req_str(&object(&params)?, "text")?;
    if !text.ends_with('\n') {
        return Err(fail("INVALID_PARAMS", "text must be whole lines, each with its line feed"));
    }
    if text.len() > TEXT_MAX_BYTES {
        return Err(fail("TEXT_TOO_LONG", format!("text is longer than {TEXT_MAX_BYTES} bytes")));
    }
    let written = ctx.op("sidecars.write", json!({ "key": KEY, "text": text })).map_err(failed)?;
    Ok(json!({ "written": written["written"].as_u64().unwrap_or(text.len() as u64) }))
}

/// Ends the program for every window, at once: it is asked for only when the
/// program does not answer any more, so it is not waited for either.
pub fn stop_runner(ctx: &Ctx, _params: Value) -> R {
    match ctx.op("sidecars.kill", json!({ "key": KEY, "mode": "now" })) {
        Ok(process) => Ok(json!({ "stopped": process["killed"] == true })),
        Err(error) if is_gone(&error) => Ok(json!({ "stopped": false })),
        Err(error) => Err(failed(error)),
    }
}
