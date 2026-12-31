//! Files of one Workflow Resource, through the `project.*` operations. Paths
//! are relative to the project folder (rule 16):
//!
//! ```text
//! <resource folder>/<workflowId>/meta.json   { id, name, description, icon, createdAt, updatedAt }
//! <resource folder>/<workflowId>/index.rp    the RobinPath script
//! ```
//!
//! The same two files the retired Applet kept. `<resource folder>/runs/<id>.json` is a saved run (`saved.rs`).

use crate::model::{check_id, clean_folder, fail, is_safe_id, Meta, META_FILE, SCRIPT_FILE};
use crate::saved::parse_run;
use rp_applet_guest::{Ctx, MethodError};
use serde_json::{json, Value};

/// The Resource's own folder, relative to the project.
pub struct Folder {
    pub dir: String,
}

impl Folder {
    /// `id` must have passed `check_id`.
    fn workflow_dir(&self, id: &str) -> String {
        format!("{}/{id}", self.dir)
    }
    fn meta_path(&self, id: &str) -> String {
        format!("{}/{id}/{META_FILE}", self.dir)
    }
    fn script_path(&self, id: &str) -> String {
        format!("{}/{id}/{SCRIPT_FILE}", self.dir)
    }
}

/// `configJson` arrives as text or as an object, depending on the host path.
fn config_folder(resource: &Value) -> Option<String> {
    let config = match &resource["configJson"] {
        Value::String(text) => serde_json::from_str::<Value>(text).ok()?,
        Value::Object(_) => resource["configJson"].clone(),
        _ => return None,
    };
    clean_folder(config.get("folderPath")?.as_str()?)
}

pub fn resolve_folder(ctx: &Ctx, resource_id: &str) -> Result<Folder, MethodError> {
    let resource = ctx.op("resources.get", json!({ "id": resource_id }))?;
    if !resource.is_object() {
        return Err(fail("RESOURCE_NOT_FOUND", "the Workflow Resource was not found"));
    }
    match config_folder(&resource) {
        Some(dir) => Ok(Folder { dir }),
        None => Err(fail("CONFIG_INVALID", "the Workflow Resource has no folder inside the project")),
    }
}

fn exists(ctx: &Ctx, path: &str) -> Result<bool, MethodError> {
    Ok(ctx.op("project.exists", json!({ "path": path }))?.as_bool().unwrap_or(false))
}

fn read_text(ctx: &Ctx, path: &str) -> Result<Option<String>, MethodError> {
    if !exists(ctx, path)? {
        return Ok(None);
    }
    Ok(ctx.op("project.readFile", json!({ "path": path }))?.as_str().map(str::to_owned))
}

/// Every workflow of the folder; folders that hold no readable record are skipped.
pub fn list(ctx: &Ctx, folder: &Folder) -> Result<Vec<Meta>, MethodError> {
    if !exists(ctx, &folder.dir)? {
        return Ok(Vec::new());
    }
    let entries = ctx.op("project.readDir", json!({ "path": folder.dir }))?;
    let mut rows = Vec::new();
    for entry in entries.as_array().into_iter().flatten() {
        let (Some(name), Some("directory")) = (entry["name"].as_str(), entry["type"].as_str()) else { continue };
        if !is_safe_id(name) {
            continue;
        }
        if let Some(meta) = read_text(ctx, &folder.meta_path(name))?.and_then(|text| Meta::parse(name, &text)) {
            rows.push(meta);
        }
    }
    Ok(rows)
}

pub fn read_meta(ctx: &Ctx, folder: &Folder, id: &str) -> Result<Meta, MethodError> {
    check_id(id)?;
    read_text(ctx, &folder.meta_path(id))?
        .and_then(|text| Meta::parse(id, &text))
        .ok_or_else(|| fail("NOT_FOUND", "no workflow with this id"))
}

pub fn read_script(ctx: &Ctx, folder: &Folder, id: &str) -> Result<String, MethodError> {
    check_id(id)?;
    Ok(read_text(ctx, &folder.script_path(id))?.unwrap_or_default())
}

pub fn has(ctx: &Ctx, folder: &Folder, id: &str) -> Result<bool, MethodError> {
    check_id(id)?;
    exists(ctx, &folder.workflow_dir(id))
}

pub fn write_meta(ctx: &Ctx, folder: &Folder, meta: &Meta) -> Result<(), MethodError> {
    check_id(&meta.id)?;
    ctx.op("project.writeJsonAtomic", json!({ "path": folder.meta_path(&meta.id), "data": meta.to_value(), "overwrite": true }))?;
    Ok(())
}

pub fn write_script(ctx: &Ctx, folder: &Folder, id: &str, script: &str) -> Result<(), MethodError> {
    check_id(id)?;
    ctx.op("project.writeFile", json!({ "path": folder.script_path(id), "content": script }))?;
    Ok(())
}

/// Removes the workflow's folder with both files.
pub fn remove(ctx: &Ctx, folder: &Folder, id: &str) -> Result<(), MethodError> {
    check_id(id)?;
    ctx.op("project.delete", json!({ "path": folder.workflow_dir(id) }))?;
    Ok(())
}

/* ------------------------------------------------------------- saved runs */

const RUNS_DIR: &str = "runs";

fn run_path(folder: &Folder, id: &str) -> Result<String, MethodError> {
    check_id(id)?;
    Ok(format!("{}/{RUNS_DIR}/{id}.json", folder.dir))
}

/// Files that are none, such as one that is still on its way, are skipped.
pub fn list_runs(ctx: &Ctx, folder: &Folder) -> Result<Vec<Value>, MethodError> {
    let dir = format!("{}/{RUNS_DIR}", folder.dir);
    if !exists(ctx, &dir)? {
        return Ok(Vec::new());
    }
    let entries = ctx.op("project.readDir", json!({ "path": dir }))?;
    let mut runs = Vec::new();
    for entry in entries.as_array().into_iter().flatten() {
        let Some(id) = entry["name"].as_str().and_then(|name| name.strip_suffix(".json")).filter(|id| is_safe_id(id)) else { continue };
        if let Some(run) = read_text(ctx, &run_path(folder, id)?)?.and_then(|text| parse_run(id, &text)) {
            runs.push(run);
        }
    }
    Ok(runs)
}

pub fn read_run(ctx: &Ctx, folder: &Folder, id: &str) -> Result<Value, MethodError> {
    read_text(ctx, &run_path(folder, id)?)?.and_then(|text| parse_run(id, &text)).ok_or_else(|| fail("NOT_FOUND", "no saved run with this id"))
}

pub fn write_run(ctx: &Ctx, folder: &Folder, id: &str, run: &Value) -> Result<(), MethodError> {
    ctx.op("project.writeJsonAtomic", json!({ "path": run_path(folder, id)?, "data": run, "overwrite": true }))?;
    Ok(())
}

pub fn remove_run(ctx: &Ctx, folder: &Folder, id: &str) -> Result<(), MethodError> {
    ctx.op("project.delete", json!({ "path": run_path(folder, id)? }))?;
    Ok(())
}
