//! Saved runs: a workflow with the values it begins with. Each is a file of its own in the folder of the Resource
//! (`runs/<id>.json`), so it goes wherever the workflows go. What came of a run, and one that waits for an answer, is in
//! a database of this computer only; the page asks for it with [`kept_runs`].

use crate::agents::{answered, execute_in, page_only, person_only, query_in, require_resource};
use crate::model::{check_id, clean_name, fail, object, opt_str, req_str};
use crate::{folder_of, new_id, now, store, R};
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Map, Value};

pub const DATABASE: &str = "runs";
const VALUES_MAX: usize = 50;
const VALUES_MAX_BYTES: usize = 64 * 1024;

const MIGRATIONS: &[(&str, &str)] = &[
    ("001", "CREATE TABLE waiting (id TEXT PRIMARY KEY, workflow TEXT NOT NULL, asked_at INTEGER NOT NULL, record TEXT NOT NULL, answer TEXT, answered_at INTEGER)"),
    ("002", "CREATE TABLE history (id TEXT PRIMARY KEY, saved TEXT NOT NULL, ended_at INTEGER NOT NULL, record TEXT NOT NULL)"),
    ("003", "CREATE INDEX history_saved ON history (saved, ended_at)"),
    // For `tools.rs`. The page asks for neither of them.
    ("004", "CREATE TABLE tool_calls (run TEXT NOT NULL, n INTEGER NOT NULL, workflow TEXT NOT NULL, name TEXT NOT NULL, resource TEXT, fields TEXT NOT NULL, state TEXT NOT NULL, answer TEXT, sent_at INTEGER NOT NULL, ended_at INTEGER, PRIMARY KEY (run, n))"),
    ("005", "CREATE TABLE tool_subjects (owner TEXT PRIMARY KEY, workflow TEXT NOT NULL, subject TEXT NOT NULL, script TEXT NOT NULL, changed INTEGER NOT NULL)"),
];

/// All that the page asks of the database (`page/lib/run/keeper.ts`, `history.ts`), word for word. Nothing else is done.
const STATEMENTS: &[&str] = &[
    "INSERT OR REPLACE INTO waiting (id, workflow, asked_at, record, answer, answered_at) VALUES (?, ?, ?, ?, NULL, NULL)",
    "UPDATE waiting SET record = ? WHERE id = ? AND asked_at = ? AND answered_at IS NULL AND COALESCE(json_extract(record, '$.question.to.turn'), 0) = ?",
    "UPDATE waiting SET answer = ?, answered_at = ? WHERE id = ? AND asked_at = ? AND answered_at IS NULL AND COALESCE(json_extract(record, '$.question.to.turn'), 0) = ?",
    "DELETE FROM waiting WHERE id = ?",
    "DELETE FROM waiting WHERE id = ? AND asked_at = ? AND answered_at IS NULL",
    "SELECT id, record, answer, answered_at FROM waiting ORDER BY asked_at",
    "UPDATE waiting SET answered_at = ? WHERE id = ? AND answered_at = ?",
    "INSERT OR REPLACE INTO history (id, saved, ended_at, record) VALUES (?, ?, ?, ?)",
    "DELETE FROM history WHERE saved = ? AND id NOT IN (SELECT id FROM history WHERE saved = ? ORDER BY ended_at DESC LIMIT 100)",
    "DELETE FROM history WHERE saved = ?",
    "SELECT json_remove(record, '$.lines') AS record FROM history WHERE saved = ? ORDER BY ended_at DESC",
    "SELECT json_remove(record, '$.lines') AS record FROM history AS one WHERE ended_at = (SELECT MAX(ended_at) FROM history WHERE saved = one.saved)",
    "SELECT record FROM history WHERE id = ?",
];

/// Those of them that write a run that waits, change it, and answer it.
const SAVES: usize = 0;
const CHANGES: usize = 1;
const ANSWERS: usize = 2;

pub fn open_runs(ctx: &Ctx) -> Result<(), MethodError> {
    let steps: Vec<Value> = MIGRATIONS.iter().map(|(id, sql)| json!({ "id": id, "sql": sql })).collect();
    ctx.op("resourceDb.migrate", json!({ "database": DATABASE, "migrations": steps }))?;
    Ok(())
}

/// `{ sql, params }`: one of [`STATEMENTS`], for the page. `rows` for one that reads, else `changed`.
pub fn kept_runs(ctx: &Ctx, params: Value) -> R {
    page_only()?;
    let params = object(&params)?;
    let sql = req_str(&params, "sql")?;
    if !STATEMENTS.contains(&sql.as_str()) {
        return Err(fail("NOT_KNOWN", "the page does not ask for this"));
    }
    let bound = params.get("params").cloned().unwrap_or_else(|| json!([]));
    require_resource(ctx, &params)?;
    open_runs(ctx)?;
    if person_only().is_err() {
        leaves_the_persons_part(ctx, &sql, &bound)?;
    }
    if sql.starts_with("SELECT") {
        return Ok(json!({ "rows": query_in(ctx, DATABASE, &sql, bound)? }));
    }
    Ok(json!({ "changed": execute_in(ctx, DATABASE, &sql, bound)? }))
}

fn read(text: &Value) -> Value {
    text.as_str().and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default()
}

/// The answers of a person that a kept run has: those before its question, and the one to it.
fn persons_answers(record: &Value, answer: &Value) -> Vec<Value> {
    let mut all: Vec<Value> = record["past"].as_array().into_iter().flatten().filter(|call| !call["isPersons"].is_null()).cloned().collect();
    if !record["open"]["isPersons"].is_null() && !answer.is_null() {
        let mut open = record["open"].clone();
        open["ok"] = answer.clone();
        all.push(open);
    }
    all
}

/// The page has the numbers of JavaScript: 12.0 comes back as 12.
fn is_same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a == b || a.as_f64() == b.as_f64(),
        (Value::Array(a), Value::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| is_same(a, b)),
        (Value::Object(a), Value::Object(b)) => a.len() == b.len() && a.iter().all(|(key, a)| b.get(key).is_some_and(|b| is_same(a, b))),
        _ => a == b,
    }
}

/// `{ id, at, title, body }`: calls the person to an approval; without `title` that is over. One entry for each question,
/// whichever page asks for it: the page of the Resource or the widget, which has no Resource of its own.
pub fn call_person(ctx: &Ctx, params: Value) -> R {
    page_only()?;
    let params = object(&params)?;
    let id = req_str(&params, "id")?;
    check_id(&id)?;
    let resource = require_resource(ctx, &params)?;
    // Each question of a run has a call of its own: one that is over does not end the next.
    let at = params.get("at").and_then(Value::as_u64).ok_or_else(|| fail("INVALID_PARAMS", "at is required: when it was asked"))?;
    let key = format!("approve:{id}-{at}");
    let cut = |text: String, max: usize| text.chars().take(max).collect::<String>();
    match opt_str(&params, "title")? {
        None => ctx.op("notifications.resolve", json!({ "key": key }))?,
        Some(title) => ctx.op("notifications.put", json!({
            "key": key, "at": at, "kind": "action", "title": cut(title, 200), "body": cut(opt_str(&params, "body")?.unwrap_or_default(), 2_000),
            "openUrl": format!("rightplace://app/resource/{resource}?approve={id}"),
        }))?,
    };
    Ok(json!({ "ok": true }))
}

/// For an agent that drives the page. What a person is asked it neither answers nor turns into something else, it brings in
/// no run that says a person had answered, and for another agent it answers only what that one did answer.
///
/// This keeps the buttons and the methods of the page honest. It is no wall around the program: whoever drives the page can
/// also send it lines (`run.rs`). A step that does something outside of a run needs its own check in here.
fn leaves_the_persons_part(ctx: &Ctx, sql: &str, bound: &Value) -> Result<(), MethodError> {
    let Some(which) = STATEMENTS.iter().position(|one| *one == sql).filter(|which| [SAVES, CHANGES, ANSWERS].contains(which)) else { return Ok(()) };
    let (id, record) = match which {
        SAVES => (&bound[0], Some(&bound[3])),
        CHANGES => (&bound[1], Some(&bound[0])),
        _ => (&bound[2], None),
    };
    // One that is there and is no question to an agent, whatever else it is, waits for a person.
    let found = query_in(ctx, DATABASE, "SELECT record, answer, answered_at FROM waiting WHERE id = ?", json!([id]))?;
    let there = found.first().map(|row| (read(&row["record"]), read(&row["answer"]), row["answered_at"].is_null()));
    if there.as_ref().is_some_and(|(record, _, waits)| *waits && !record["question"]["to"]["agent"].is_string()) {
        return person_only();
    }
    if let Some(record) = record {
        let record = read(record);
        let past = record["past"].as_array().ok_or_else(|| fail("INVALID_PARAMS", "this is no run that waits"))?;
        // A run goes on with what the person had answered in it, also while an agent touches the page.
        let known = there.map(|(record, answer, _)| persons_answers(&record, &answer)).unwrap_or_default();
        let is_new = |call: &&Value| !call["isPersons"].is_null() && !known.iter().any(|one| is_same(one, call));
        return if past.iter().any(|call| is_new(&call)) { person_only() } else { Ok(()) };
    }
    let (Some(run), Some(asked_at), Some(turn)) = (id.as_str(), bound[3].as_u64(), bound[4].as_u64()) else {
        return Err(fail("INVALID_PARAMS", "this names no question"));
    };
    let question = format!("{run}-{asked_at}{}", if turn > 0 { format!("-{turn}") } else { String::new() });
    match answered(ctx, &question)? {
        Some(answer) if is_same(&answer, &read(&bound[0])) => Ok(()),
        _ => Err(fail("NOT_ANSWERED", "the agent that was asked has not answered this")),
    }
}

/// `{ runs: [{ id, name, workflow, values, createdAt, updatedAt }] }`, newest first.
pub fn list_runs(ctx: &Ctx, params: Value) -> R {
    let folder = folder_of(ctx, &object(&params)?)?;
    let mut runs = store::list_runs(ctx, &folder)?;
    runs.sort_by_key(|run| (std::cmp::Reverse(run["createdAt"].as_u64().unwrap_or(0)), run["id"].as_str().unwrap_or_default().to_owned()));
    Ok(json!({ "runs": runs }))
}

/// Without `id` a new one. With it only what is given is changed.
pub fn save_run(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let id = opt_str(&params, "id")?;
    let name = opt_str(&params, "name")?.map(|name| clean_name(&name)).transpose()?;
    let workflow = opt_str(&params, "workflow")?;
    let values = params.get("values").map(clean_values).transpose()?;
    let folder = folder_of(ctx, &params)?;
    let mut run = match &id {
        Some(id) => store::read_run(ctx, &folder, id)?,
        None => json!({ "id": new_id(), "values": [], "createdAt": now() }),
    };
    if let Some(name) = name {
        run["name"] = json!(name);
    }
    if let Some(workflow) = workflow {
        check_id(&workflow)?;
        // Its values and its history are of this workflow.
        if run["workflow"].as_str().is_some_and(|one| one != workflow) {
            return Err(fail("OTHER_WORKFLOW", "a saved run stays one of its workflow: save a new one for another"));
        }
        // One that was deleted can not be run.
        run["name"] = match run["name"].take() {
            Value::Null => json!(store::read_meta(ctx, &folder, &workflow)?.name),
            name => {
                store::read_meta(ctx, &folder, &workflow)?;
                name
            }
        };
        run["workflow"] = json!(workflow);
    }
    if !run["workflow"].is_string() {
        return Err(fail("INVALID_PARAMS", "workflow is required: the id of the workflow to run"));
    }
    if let Some(values) = values {
        run["values"] = values;
    }
    run["updatedAt"] = json!(now().max(run["updatedAt"].as_u64().unwrap_or(0) + 1));
    store::write_run(ctx, &folder, run["id"].as_str().unwrap_or_default(), &run)?;
    Ok(run)
}

pub fn delete_run(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let id = req_str(&params, "id")?;
    let folder = folder_of(ctx, &params)?;
    store::read_run(ctx, &folder, &id)?;
    store::remove_run(ctx, &folder, &id)?;
    Ok(json!({ "deleted": true, "id": id }))
}

fn is_name(name: &str) -> bool {
    name.len() <= 64 && name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_') && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

/// `[{ name, kind, value }]`. A name has no "$" and stands there once.
fn clean_values(given: &Value) -> Result<Value, MethodError> {
    let wrong = |why: String| fail("INVALID_VALUES", why);
    let all = given.as_array().ok_or_else(|| wrong("values must be a list of { name, kind, value }".into()))?;
    if all.len() > VALUES_MAX || given.to_string().len() > VALUES_MAX_BYTES {
        return Err(wrong(format!("at most {VALUES_MAX} values, and 64 KiB in all")));
    }
    let mut clean: Vec<Value> = Vec::new();
    for one in all {
        let name = one["name"].as_str().unwrap_or_default().trim_start_matches('$');
        if !is_name(name) {
            return Err(wrong(format!("“{name}” is no name: letters, digits and _, and no digit first")));
        }
        if clean.iter().any(|other| other["name"] == name) {
            return Err(wrong(format!("${name} is there twice")));
        }
        let value = &one["value"];
        let kind = one["kind"].as_str().unwrap_or_default();
        let fits = match kind {
            "text" | "resource" => value.is_string(),
            "number" => value.is_number(),
            "yesno" => value.is_boolean(),
            "other" => !value.is_null(),
            _ => return Err(wrong(format!("the kind of ${name} must be text, number, yesno, resource or other"))),
        };
        if !fits {
            return Err(wrong(format!("the value of ${name} does not fit its kind “{kind}”")));
        }
        clean.push(json!({ "name": name, "kind": kind, "value": value }));
    }
    Ok(Value::Array(clean))
}

/// What a stored file says, as far as it is a saved run. Its name is the id, whatever the file says.
pub fn parse_run(id: &str, text: &str) -> Option<Value> {
    let Value::Object(map) = serde_json::from_str::<Value>(text).ok()? else { return None };
    let time = |map: &Map<String, Value>, key: &str| map.get(key).and_then(Value::as_u64).unwrap_or(0);
    Some(json!({
        "id": id,
        "name": map.get("name")?.as_str()?,
        "workflow": map.get("workflow")?.as_str()?,
        // One that was written by a later version may have a kind that is not known here.
        "values": map.get("values").and_then(|values| clean_values(values).ok()).unwrap_or_else(|| json!([])),
        "createdAt": time(&map, "createdAt"),
        "updatedAt": time(&map, "updatedAt"),
    }))
}
