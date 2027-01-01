//! The tools of the installed Applets as steps of a workflow. What an Applet offers in `tools[]` is a step as it is:
//! [`list_tools`] says which there are, and [`call_tool`] calls one for a run of the page.
//!
//! RightPlace asks the person whether this workflow may use a tool on a Resource, and keeps the answer (`tools.allow`,
//! `tools.call`). Here is what only Workflow knows: for which workflow it is, whether somebody else changed that
//! workflow since, and that a call is never made twice for one place in a run.

use crate::agents::{execute_in, page_only, person_only, query_in, require_resource};
use crate::model::{check_id, fail, object, opt_str, req_str};
use crate::pieces::{pieces_of, Kind};
use crate::saved::{open_runs, DATABASE};
use crate::{folder_of, new_id, now, store, APPLET_ID, R};
use rp_applet_guest::{caller, Ctx, MethodError, OpError};
use serde_json::{json, Map, Value};

/// What the program can take as the answer of a step, and a little room (`frames.ts`).
const ANSWER_MAX_BYTES: usize = 50_000;
/// A call is remembered for so long. A run that waits for longer has its answers itself.
const KEPT_MS: u64 = 30 * 24 * 60 * 60_000;
const CHANGED: &str = "this workflow was changed by somebody else since you allowed it.";
const OTHER_SCRIPT: &str = "this run has other steps than the workflow as it is saved now.";

/// `{ applets }`, as RightPlace's `tools.list` has them, without the tools that delete: another Applet can not use those.
pub fn list_tools(ctx: &Ctx, _params: Value) -> R {
    page_only()?;
    let mut found = ctx.op("tools.list", json!({})).map_err(no_tools)?;
    if let Some(applets) = found["applets"].as_array_mut() {
        for applet in applets.iter_mut() {
            if let Some(tools) = applet["tools"].as_array_mut() {
                tools.retain(|tool| tool["access"] != "destructive");
            }
        }
        applets.retain(|applet| applet["tools"].as_array().is_some_and(|tools| !tools.is_empty()));
    }
    Ok(json!({ "applets": found["applets"] }))
}

fn code_of(error: &OpError) -> &str {
    error.owner_code().unwrap_or(&error.code)
}

/// A RightPlace from before these operations, or one in which the permission was not granted.
fn no_tools(error: OpError) -> MethodError {
    match code_of(&error) {
        "person_only" => fail("PERSON_ONLY", "only a person can run a workflow that uses the tools of other Applets"),
        "permission_denied" => fail("TOOLS_NOT_ALLOWED", error.message),
        _ => fail("TOOLS_UNAVAILABLE", error.message),
    }
}

/// `{ workflows, workflow, script, run, n, name, resource?, fields, ask? }`: the call with the number `n` of a run that has this script. `fields` is all
/// that the tool gets; `resource` says which Resource of them it works on.
/// `{ state: "done", answer, tooLarge }`; `waiting` while RightPlace asks the person, and then it is called again without
/// `ask`; `refused` when the person said no. What the tool says when it fails is an error.
pub fn call_tool(ctx: &Ctx, params: Value) -> R {
    page_only()?;
    let params = object(&params)?;
    let (workflows, name, resource) = (req_str(&params, "workflows")?, req_str(&params, "name")?, opt_str(&params, "resource")?);
    let fields = params.get("fields").and_then(Value::as_object).cloned().unwrap_or_default();
    // RightPlace lets this call reach only what it was told of in it.
    ctx.op("resources.list", json!({}))?;
    let own = |verb: &str, more: Value| -> Result<Value, MethodError> {
        let mut request = json!({ "resourceId": workflows, "run": params["run"], "n": params["n"] });
        for (key, value) in more.as_object().into_iter().flatten() {
            request[key] = value.clone();
        }
        ctx.op("methods.invoke", json!({ "name": format!("{APPLET_ID}.{verb}"), "params": request })).map_err(said)
    };
    let opened = own("openCall", json!({ "workflow": params.get("workflow"), "script": params.get("script"), "name": name, "resource": resource, "fields": Value::Object(fields.clone()).to_string() }))?;
    if !opened["kept"].is_null() {
        return given(&opened["kept"]);
    }
    let close = |state: &str, answer: &Value| own("closeCall", json!({ "state": state, "answer": answer.to_string() }));

    let wanted = json!({ "subject": opened["subject"], "ask": params.get("ask") == Some(&json!(true)), "tools": [{ "name": name, "resourceId": resource }] });
    let state = ctx.op("tools.allow", wanted).map(|found| found["tools"][0]["state"].as_str().unwrap_or_default().to_owned());
    match state.as_deref() {
        Ok("allowed") => {}
        other => {
            // Nothing was called.
            close("none", &Value::Null)?;
            return match other {
                Ok("waiting") => Ok(json!({ "state": "waiting" })),
                Ok("none") => Ok(json!({ "state": "refused" })),
                Ok("missing") => Err(fail("TOOL_MISSING", format!("{name} is not installed here"))),
                Ok(_) => Err(fail("TOO_MANY_QUESTIONS", "too many questions of Workflow wait for you in RightPlace: answer those first")),
                Err(_) => Err(no_tools(state.unwrap_err())),
            };
        }
    }

    match ctx.op("tools.call", json!({ "name": name, "params": fields, "subject": opened["subject"] })) {
        Ok(answer) => {
            let is_large = answer.to_string().len() > ANSWER_MAX_BYTES;
            let kept = json!({ "ok": if is_large { Value::Null } else { answer }, "tooLarge": is_large });
            // It was done, whatever becomes of the note.
            let _ = close("done", &kept);
            given(&kept)
        }
        Err(error) if code_of(&error) == "approval_required" => {
            close("none", &Value::Null)?;
            Err(fail("TOOL_ASKS", "RightPlace asks you about this call itself. Answer it there, then run this again"))
        }
        Err(error) => {
            let kept = json!({ "error": { "code": code_of(&error), "message": error.message } });
            let _ = close("failed", &kept);
            given(&kept)
        }
    }
}

/// What is kept of a call, as its answer.
fn given(kept: &Value) -> R {
    if let Some(error) = kept["error"].as_object() {
        let text = |key: &str| error.get(key).and_then(Value::as_str).unwrap_or_default().to_owned();
        return Err(fail("TOOL_FAILED", text("message")).with_details(json!({ "code": text("code") })));
    }
    Ok(json!({ "state": "done", "answer": kept["ok"], "tooLarge": kept["tooLarge"] == true }))
}

/// An error of Workflow's own method, as that method said it.
fn said(error: OpError) -> MethodError {
    fail(code_of(&error), error.message.clone())
}

/// Only [`call_tool`] above calls these: the databases are those of a Resource, and a call for one Resource can not reach another.
fn own_only() -> Result<(), MethodError> {
    match caller() {
        Some(caller) if caller.kind == "applet" && caller.name == APPLET_ID => Ok(()),
        _ => Err(fail("INTERNAL", "only Workflow itself calls this")),
    }
}

fn place(params: &Map<String, Value>) -> Result<(String, u64), MethodError> {
    let run = req_str(params, "run")?;
    check_id(&run)?;
    let n = params.get("n").and_then(Value::as_u64).ok_or_else(|| fail("INVALID_PARAMS", "n is required: which call of the run it is"))?;
    Ok((run, n))
}

/// `{ kept }` when this place of the run was called before, else `{ subject }`, and the call may be made.
pub fn open_call(ctx: &Ctx, params: Value) -> R {
    own_only()?;
    let params = object(&params)?;
    let (run, n) = place(&params)?;
    let (workflow, name, fields) = (req_str(&params, "workflow")?, req_str(&params, "name")?, req_str(&params, "fields")?);
    let script = req_str(&params, "script")?;
    let resource = opt_str(&params, "resource")?;
    require_resource(ctx, &params)?;
    let folder = folder_of(ctx, &params)?;
    let meta = store::read_meta(ctx, &folder, &workflow)?;
    let saved = store::read_script(ctx, &folder, &workflow)?;
    if !tools_in(&script).contains(&name) {
        return Err(fail("NOT_IN_SCRIPT", format!("the workflow has no step {name}")));
    }
    open_runs(ctx)?;
    execute_in(ctx, DATABASE, "DELETE FROM tool_calls WHERE sent_at < ?", json!([now().saturating_sub(KEPT_MS)]))?;
    let written = execute_in(
        ctx,
        DATABASE,
        "INSERT OR IGNORE INTO tool_calls (run, n, workflow, name, resource, fields, state, sent_at) VALUES (?, ?, ?, ?, ?, ?, 'sent', ?)",
        json!([run, n, workflow, name, resource, fields, now()]),
    )?;
    if written == 0 {
        let there = query_in(ctx, DATABASE, "SELECT name, resource, fields, state, answer FROM tool_calls WHERE run = ? AND n = ?", json!([run, n]))?;
        let there = there.first().cloned().unwrap_or_default();
        if there["name"] != json!(name) || there["resource"] != json!(resource) || there["fields"] != json!(fields) {
            return Err(fail("CALL_DIFFERS", "this step was called with other values before"));
        }
        return match there["answer"].as_str().and_then(|answer| serde_json::from_str::<Value>(answer).ok()) {
            Some(kept) => Ok(json!({ "kept": kept })),
            None => Err(fail("OUTCOME_UNKNOWN", "this step was called before and did not come to an end. Look there whether it was done")),
        };
    }
    Ok(json!({ "subject": subject(ctx, &workflow, &run, &meta.name, &script, &saved)? }))
}

/// `{ state: "done" | "failed", answer }`, or `none` when nothing was called after all.
pub fn close_call(ctx: &Ctx, params: Value) -> R {
    own_only()?;
    let params = object(&params)?;
    let (run, n) = place(&params)?;
    let (state, answer) = (req_str(&params, "state")?, req_str(&params, "answer")?);
    require_resource(ctx, &params)?;
    open_runs(ctx)?;
    if state == "none" {
        execute_in(ctx, DATABASE, "DELETE FROM tool_calls WHERE run = ? AND n = ? AND answer IS NULL", json!([run, n]))?;
    } else {
        execute_in(ctx, DATABASE, "UPDATE tool_calls SET state = ?, answer = ?, ended_at = ? WHERE run = ? AND n = ?", json!([state, answer, now(), run, n]))?;
    }
    Ok(json!({ "ok": true }))
}

/// What the person allows a tool for: this script of this workflow. Its id is made by chance and never used again, so a workflow
/// that was copied, or deleted and made anew under the same id, has nothing of what was allowed before.
///
/// - The run has the script that was allowed: as before.
/// - It has the saved script, and that is another one: somebody else changed it. What was allowed is over, and RightPlace asks again.
/// - It has neither, as one that waited while the workflow was changed: it is asked for on its own, and only for this run.
fn subject(ctx: &Ctx, workflow: &str, run: &str, name: &str, script: &str, saved: &str) -> R {
    let known = find_subject(ctx, workflow)?;
    let is_allowed_script = known.as_ref().is_some_and(|row| row["script"].as_str() == Some(script));
    let (owner, note) = if is_allowed_script || script == saved { (workflow.to_owned(), CHANGED) } else { (format!("run {run}"), OTHER_SCRIPT) };
    let row = if owner == workflow { known } else { find_subject(ctx, &owner)? };
    let (id, changed) = match row {
        Some(row) if row["script"].as_str() == Some(script) => (row["subject"].as_str().unwrap_or_default().to_owned(), row["changed"] == 1),
        before => {
            let (id, changed) = (format!("{workflow}:{}", new_id()), before.is_some() || owner != workflow);
            execute_in(ctx, DATABASE, "INSERT OR REPLACE INTO tool_subjects (owner, workflow, subject, script, changed) VALUES (?, ?, ?, ?, ?)", json!([owner, workflow, id, script, i32::from(changed)]))?;
            (id, changed)
        }
    };
    let name = if name.trim().is_empty() { "a workflow" } else { name };
    Ok(json!({ "id": id, "name": name, "note": if changed { note } else { "" } }))
}

fn find_subject(ctx: &Ctx, owner: &str) -> Result<Option<Value>, MethodError> {
    Ok(query_in(ctx, DATABASE, "SELECT subject, script, changed FROM tool_subjects WHERE owner = ?", json!([owner]))?.into_iter().next())
}

/// A person at the page changed the script: what was allowed for it stays allowed, when it was allowed for the one before.
/// It is asked for once more when this can not be written.
pub fn follow(ctx: &Ctx, workflow: &str, before: &str, script: &str) {
    if before != script && person_only().is_ok() && open_runs(ctx).is_ok() {
        let _ = execute_in(ctx, DATABASE, "UPDATE tool_subjects SET script = ? WHERE owner = ? AND script = ?", json!([script, workflow, before]));
    }
}

/// For a workflow that was deleted.
pub fn forget(ctx: &Ctx, workflow: &str) {
    if open_runs(ctx).is_ok() {
        for table in ["tool_calls", "tool_subjects"] {
            let _ = execute_in(ctx, DATABASE, &format!("DELETE FROM {table} WHERE workflow = ?"), json!([workflow]));
        }
    }
}

/// Every `@author/applet.verb` that a script calls. Not those in a comment or in a text, which are no calls.
pub fn tools_in(script: &str) -> Vec<String> {
    let pieces = pieces_of(script);
    let mut found: Vec<String> = Vec::new();
    for three in pieces.windows(3) {
        let [module, dot, verb] = three else { continue };
        let is_tool = module.kind == Kind::Word && module.word.starts_with('@') && dot.kind == Kind::Sign && dot.word == "." && verb.kind == Kind::Word && module.to == dot.from && dot.to == verb.from;
        let name = &script[module.from..verb.to];
        if is_tool && !found.iter().any(|one| one == name) {
            found.push(name.to_owned());
        }
    }
    // In a text in backticks the program runs what stands in `$( )`. Where that ends does not matter: more is looked at, never less.
    for text in pieces.iter().filter(|piece| piece.kind == Kind::Text).map(|piece| &script[piece.from..piece.to]).filter(|text| text.starts_with('`')) {
        for (at, _) in text.match_indices("$(").filter(|(at, _)| !text[..*at].ends_with('\\')) {
            for name in tools_in(text[at + 2..].trim_end_matches('`')) {
                if !found.contains(&name) {
                    found.push(name);
                }
            }
        }
    }
    found
}
