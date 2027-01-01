//! `@rightplace/workflow` methods in Rust (profile `portable-wasm-v1`).
//!
//! A workflow is one RobinPath script plus a little metadata. These methods keep
//! them (create, read, update, duplicate, delete) and look into them (search,
//! outline). `run.rs` starts the program that runs a script and passes lines to
//! it; the page's Run button does the rest.
//!
//! Every other method but `health` works on one Workflow Resource, named by
//! `resourceId` in the params or, without it, by the Resource the call is
//! bound to.

mod agents;
mod blocks;
mod find;
mod model;
mod parts;
mod pieces;
mod run;
mod saved;
mod store;
mod tools;
mod values;

#[cfg(test)]
mod agents_tests;
#[cfg(test)]
mod run_tests;
#[cfg(test)]
mod saved_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tools_tests;

use agents::{answer_question, answers, ask_agent, change_agent, take_agent, confirm_person, connect_agent, drop_question, get_question, list_agents, remove_agent};
use model::{check_script, clean_description, clean_name, copy_name, fail, icon_param, limit_param, object, opt_str, opt_time, req_str, sort_newest_first, Icon, Meta};
use rp_applet_guest::{Ctx, MethodError};
use saved::{call_person, delete_run, kept_runs, list_runs, save_run};
use run::{runner_program, runner_status, send_to_runner, start_runner, stop_runner};
use serde_json::{json, Map, Value};
use store::Folder;
use tools::{call_tool, close_call, list_tools, open_call};

rp_applet_guest::methods! {
    health => health,
    list => list,
    get => get,
    create => create,
    update => update,
    delete => delete,
    duplicate => duplicate,
    search => search,
    outline => outline,
    startRunner => start_runner,
    runnerProgram => runner_program,
    sendToRunner => send_to_runner,
    runnerStatus => runner_status,
    stopRunner => stop_runner,
    confirmPerson => confirm_person,
    connectAgent => connect_agent,
    getQuestion => get_question,
    answerQuestion => answer_question,
    listAgents => list_agents,
    takeAgent => take_agent,
    changeAgent => change_agent,
    removeAgent => remove_agent,
    askAgent => ask_agent,
    listAnswers => answers,
    dropQuestion => drop_question,
    listRuns => list_runs,
    saveRun => save_run,
    deleteRun => delete_run,
    keptRuns => kept_runs,
    callPerson => call_person,
    listTools => list_tools,
    callTool => call_tool,
    openCall => open_call,
    closeCall => close_call,
}

type R = Result<Value, MethodError>;

const APPLET_ID: &str = "@rightplace/workflow";
const DEFAULT_NAME: &str = "Untitled workflow";

// The runner's clock and random source, fixed in tests.
#[cfg(not(test))]
fn now() -> u64 {
    rp_applet_guest::now_ms() as u64
}
#[cfg(not(test))]
fn new_id() -> String {
    rp_applet_guest::uuid_v4()
}
#[cfg(test)]
thread_local! {
    pub(crate) static TEST_NOW: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
    pub(crate) static TEST_IDS: std::cell::RefCell<Vec<String>> = const { std::cell::RefCell::new(Vec::new()) };
}
#[cfg(test)]
fn now() -> u64 {
    TEST_NOW.with(|now| now.get())
}
#[cfg(test)]
fn new_id() -> String {
    TEST_IDS.with(|ids| ids.borrow_mut().remove(0))
}

fn folder_of(ctx: &Ctx, params: &Map<String, Value>) -> Result<Folder, MethodError> {
    let resource_id = match opt_str(params, "resourceId")? {
        Some(id) if !id.is_empty() => id,
        _ => ctx.resource_id.clone().filter(|id| !id.is_empty()).ok_or_else(|| fail("RESOURCE_REQUIRED", "resourceId is required"))?,
    };
    store::resolve_folder(ctx, &resource_id)
}

fn full(meta: &Meta, script: &str) -> Value {
    let mut value = meta.to_value();
    value["script"] = json!(script);
    value
}

fn health(_ctx: &Ctx, _params: Value) -> R {
    Ok(json!({ "ok": true, "appletId": APPLET_ID, "serverTs": now() }))
}

/// `{ workflows: [{ id, name, description, icon, updatedAt }] }`, newest first.
fn list(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let folder = folder_of(ctx, &params)?;
    let mut rows = store::list(ctx, &folder)?;
    sort_newest_first(&mut rows);
    Ok(json!({ "workflows": rows.iter().map(Meta::to_list_row).collect::<Vec<_>>() }))
}

/// The record with its script.
fn get(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let id = req_str(&params, "id")?;
    model::check_id(&id)?;
    let folder = folder_of(ctx, &params)?;
    let meta = store::read_meta(ctx, &folder, &id)?;
    let script = store::read_script(ctx, &folder, &id)?;
    Ok(full(&meta, &script))
}

fn create(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let name = clean_name(&opt_str(&params, "name")?.unwrap_or_else(|| DEFAULT_NAME.to_owned()))?;
    let description = clean_description(&opt_str(&params, "description")?.unwrap_or_default())?;
    let icon = icon_param(&params)?.flatten();
    let script = opt_str(&params, "script")?.unwrap_or_default();
    check_script(&script)?;
    add(ctx, &folder_of(ctx, &params)?, name, description, icon, &script)
}

/// A new workflow with an id of its own.
fn add(ctx: &Ctx, folder: &Folder, name: String, description: String, icon: Option<Icon>, script: &str) -> R {
    // A random id that is already a folder is not reused.
    let mut id = new_id();
    for _ in 0..3 {
        if !store::has(ctx, folder, &id)? {
            break;
        }
        id = new_id();
    }
    if store::has(ctx, folder, &id)? {
        return Err(fail("ID_CONFLICT", "could not make a new id"));
    }
    let now = now();
    let meta = Meta { id: id.clone(), name, description, icon, created_at: now, updated_at: now };
    // The script first: a folder is a workflow only once its record is there.
    store::write_script(ctx, folder, &id, script)?;
    store::write_meta(ctx, folder, &meta)?;
    Ok(full(&meta, script))
}

/// Changes any of `name`, `description`, `icon`, `script` and sets `updatedAt`.
fn update(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let id = req_str(&params, "id")?;
    model::check_id(&id)?;
    let name = opt_str(&params, "name")?.map(|name| clean_name(&name)).transpose()?;
    let description = opt_str(&params, "description")?.map(|text| clean_description(&text)).transpose()?;
    let icon = icon_param(&params)?;
    let script = opt_str(&params, "script")?;
    if let Some(script) = &script {
        check_script(script)?;
    }
    if name.is_none() && description.is_none() && icon.is_none() && script.is_none() {
        return Err(fail("NOTHING_TO_UPDATE", "give at least one of name, description, icon, script"));
    }
    let if_updated_at = opt_time(&params, "ifUpdatedAt")?;
    let folder = folder_of(ctx, &params)?;
    let mut meta = store::read_meta(ctx, &folder, &id)?;
    if if_updated_at.is_some_and(|at| at != meta.updated_at) {
        return Err(fail("CHANGED_SINCE", "the workflow was changed since it was read: read it again and make the change in that"));
    }
    if let Some(name) = name {
        meta.name = name;
    }
    if let Some(description) = description {
        meta.description = description;
    }
    if let Some(icon) = icon {
        meta.icon = icon;
    }
    // Always later than the stored time: so the order does not go back, and two versions never have the same one.
    meta.updated_at = now().max(meta.updated_at + 1);
    let script = match script {
        Some(script) => {
            let before = store::read_script(ctx, &folder, &id)?;
            store::write_script(ctx, &folder, &id, &script)?;
            tools::follow(ctx, &id, &before, &script);
            script
        }
        None => store::read_script(ctx, &folder, &id)?,
    };
    store::write_meta(ctx, &folder, &meta)?;
    Ok(full(&meta, &script))
}

fn delete(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let id = req_str(&params, "id")?;
    model::check_id(&id)?;
    let folder = folder_of(ctx, &params)?;
    // Only a folder that holds a workflow record is removed.
    store::read_meta(ctx, &folder, &id)?;
    store::remove(ctx, &folder, &id)?;
    tools::forget(ctx, &id);
    Ok(json!({ "deleted": true, "id": id }))
}

/// A copy with its own id, named `<name> copy` unless `name` is given.
fn duplicate(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let id = req_str(&params, "id")?;
    model::check_id(&id)?;
    let name = opt_str(&params, "name")?.map(|name| clean_name(&name)).transpose()?;
    let folder = folder_of(ctx, &params)?;
    let from = store::read_meta(ctx, &folder, &id)?;
    let script = store::read_script(ctx, &folder, &id)?;
    let name = match name {
        Some(name) => name,
        None => copy_name(&from.name, &store::list(ctx, &folder)?.into_iter().map(|row| row.name).collect::<Vec<_>>()),
    };
    add(ctx, &folder, name, from.description, from.icon, &script)
}

/// `{ workflows: [{ id, name, matchedIn, lineCount, lines: [{ line, text }] }], total }`, newest first.
fn search(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let query = req_str(&params, "query")?.trim().to_lowercase();
    if query.is_empty() {
        return Err(fail("QUERY_REQUIRED", "query must not be empty"));
    }
    if query.chars().count() > find::QUERY_MAX {
        return Err(fail("QUERY_TOO_LONG", format!("query is longer than {} characters", find::QUERY_MAX)));
    }
    let limit = limit_param(&params, find::LIMIT_DEFAULT, find::LIMIT_MAX)?;
    let folder = folder_of(ctx, &params)?;
    let mut rows = store::list(ctx, &folder)?;
    sort_newest_first(&mut rows);
    let (mut found, mut total) = (Vec::new(), 0usize);
    for row in rows {
        let lines = find::lines(&store::read_script(ctx, &folder, &row.id)?, &query);
        let places = [("name", find::holds(&row.name, &query)), ("description", find::holds(&row.description, &query)), ("script", lines.count > 0)];
        let matched: Vec<&str> = places.iter().filter(|(_, there)| *there).map(|(place, _)| *place).collect();
        if matched.is_empty() {
            continue;
        }
        total += 1;
        if found.len() < limit {
            found.push(json!({ "id": row.id, "name": row.name, "matchedIn": matched, "lineCount": lines.count, "lines": lines.shown }));
        }
    }
    Ok(json!({ "workflows": found, "total": total }))
}

/// `{ id, name, parts: [{ kind, name, line, steps }] }`: main, then each function and event in order.
fn outline(ctx: &Ctx, params: Value) -> R {
    let params = object(&params)?;
    let id = req_str(&params, "id")?;
    model::check_id(&id)?;
    let folder = folder_of(ctx, &params)?;
    let meta = store::read_meta(ctx, &folder, &id)?;
    let found = parts::outline(&store::read_script(ctx, &folder, &id)?);
    Ok(json!({ "id": id, "name": meta.name, "parts": found.iter().map(parts::Part::to_value).collect::<Vec<_>>() }))
}
