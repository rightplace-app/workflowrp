//! A tool as a step: who may call it, when RightPlace is asked, and that nothing is called twice. On a real SQLite. What
//! RightPlace does, which is to ask and to keep the answer, is played by `World::allowed`.

use super::*;
use rp_applet_guest::testing::{set_caller, set_op_handler_with_details};
use rp_applet_guest::Caller;
use rusqlite::{types::Value as Sql, Connection};
use std::collections::{BTreeMap, HashSet};
use std::sync::{Arc, Mutex};

const TOOL: &str = "@rightplace/docs.createFromData";
const SCRIPT: &str = "$a = 1\n@rightplace/docs.createFromData $docs {items: [1]} into $saved\nlog $saved.path";

struct World {
    db: Connection,
    applied: HashSet<String>,
    files: BTreeMap<String, String>,
    /// What the person allowed: the subject and the Resource.
    allowed: HashSet<(String, String)>,
    /// What the person was asked, and with which remark.
    asked: Vec<(String, String, String)>,
    /// What reached the tool.
    called: Vec<Value>,
    /// What the tool answers.
    answer: Result<Value, (&'static str, &'static str)>,
}
static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
type Shared = Arc<Mutex<World>>;
type Said = Result<Value, (String, String, Option<Value>)>;

fn from_sql(value: Sql) -> Value {
    match value {
        Sql::Integer(n) => json!(n),
        Sql::Text(text) => json!(text),
        _ => Value::Null,
    }
}

/// One operation of RightPlace. What calls a method of Workflow runs in a thread of its own, as in a module of its own.
fn operation(world: &Shared, name: &str, p: &Value) -> Said {
    if name == "methods.invoke" {
        let (world, p) = (world.clone(), p.clone());
        return std::thread::spawn(move || {
            live_in(&world);
            set_caller(Some(Caller { kind: "applet".into(), name: APPLET_ID.into(), via: "applet".into(), ..Default::default() }));
            let (ctx, params) = (Ctx { applet_id: APPLET_ID.into(), resource_id: p["params"]["resourceId"].as_str().map(str::to_owned) }, p["params"].clone());
            let done = match p["name"].as_str().unwrap() {
                "@rightplace/workflow.openCall" => open_call(&ctx, params),
                "@rightplace/workflow.closeCall" => close_call(&ctx, params),
                other => panic!("{other}"),
            };
            done.map_err(|error| (error.code.unwrap_or_default(), error.message, None))
        })
        .join()
        .unwrap();
    }
    let mut world = world.lock().unwrap();
    let path = p["path"].as_str().unwrap_or_default().to_owned();
    let bound = || {
        rusqlite::params_from_iter(p["params"].as_array().into_iter().flatten().map(|v| match v {
            Value::Null => Sql::Null,
            Value::String(text) => Sql::Text(text.clone()),
            number => Sql::Integer(number.as_i64().unwrap()),
        }))
    };
    Ok(match name {
        "resources.list" => json!([]),
        "resources.get" => json!({ "id": p["id"], "configJson": json!({ "folderPath": "rightplace/workflows/test" }).to_string() }),
        "project.exists" => json!(world.files.keys().any(|key| *key == path || key.starts_with(&format!("{path}/")))),
        "project.readFile" => json!(world.files[&path]),
        "project.writeFile" => {
            world.files.insert(path, p["content"].as_str().unwrap().to_owned());
            Value::Null
        }
        "project.writeJsonAtomic" => {
            world.files.insert(path, p["data"].to_string());
            Value::Null
        }
        "resourceDb.migrate" => {
            for one in p["migrations"].as_array().unwrap() {
                if world.applied.insert(one["id"].to_string()) {
                    world.db.execute_batch(one["sql"].as_str().unwrap()).unwrap();
                }
            }
            json!({})
        }
        "resourceDb.execute" => json!(world.db.execute(p["sql"].as_str().unwrap(), bound()).unwrap()),
        "resourceDb.query" => {
            let mut statement = world.db.prepare(p["sql"].as_str().unwrap()).unwrap();
            let names: Vec<String> = statement.column_names().into_iter().map(str::to_owned).collect();
            let rows = statement.query_map(bound(), |row| Ok(Value::Object(names.iter().enumerate().map(|(at, name)| (name.clone(), from_sql(row.get(at).unwrap()))).collect()))).unwrap();
            Value::Array(rows.map(Result::unwrap).collect())
        }
        "tools.list" => json!({ "applets": [
            { "id": "@acme/a", "tools": [{ "name": "@acme/a.read", "access": "read" }, { "name": "@acme/a.erase", "access": "destructive" }] },
            { "id": "@acme/b", "tools": [{ "name": "@acme/b.erase", "access": "destructive" }] },
        ] }),
        "tools.allow" => {
            let (subject, tool) = (&p["subject"], &p["tools"][0]);
            let key = (subject["id"].as_str().unwrap().to_owned(), tool["resourceId"].as_str().unwrap_or_default().to_owned());
            let state = if world.allowed.contains(&key) {
                "allowed"
            } else if p["ask"] == true {
                world.asked.push((key.0, key.1, subject["note"].as_str().unwrap().to_owned()));
                "waiting"
            } else {
                "none"
            };
            json!({ "tools": [{ "name": tool["name"], "state": state }] })
        }
        "tools.call" => {
            assert_eq!(p["name"], TOOL);
            world.called.push(p["params"].clone());
            match &world.answer {
                Ok(answer) => answer.clone(),
                Err((code, message)) => return Err(("failed".into(), (*message).into(), Some(json!({ "kind": "applet-method", "code": code })))),
            }
        }
        other => panic!("{other}"),
    })
}

fn live_in(world: &Shared) {
    TEST_NOW.with(|now| now.set(1_000));
    // Ids nobody can know before.
    TEST_IDS.with(|ids| *ids.borrow_mut() = (0..9).map(|_| format!("id{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::SeqCst))).collect());
    let world = world.clone();
    set_op_handler_with_details(move |name, params| operation(&world, name, params));
}
fn who(kind: &str, via: &str) {
    set_caller(Some(Caller { kind: kind.into(), name: "Ryan".into(), via: via.into(), ..Default::default() }));
}
fn world() -> Shared {
    let dir = "rightplace/workflows/test/w1";
    let world = Arc::new(Mutex::new(World {
        db: Connection::open_in_memory().unwrap(),
        applied: HashSet::new(),
        files: BTreeMap::from([(format!("{dir}/script.rp"), SCRIPT.to_owned())]),
        allowed: HashSet::new(),
        asked: Vec::new(),
        called: Vec::new(),
        answer: Ok(json!({ "path": "Bees.md" })),
    }));
    live_in(&world);
    let folder = store::resolve_folder(&here(), "R1").unwrap();
    store::write_script(&here(), &folder, "w1", SCRIPT).unwrap();
    store::write_meta(&here(), &folder, &Meta { id: "w1".into(), name: "News".into(), description: String::new(), icon: None, created_at: 1, updated_at: 1 }).unwrap();
    who("user", "page");
    world
}
fn here() -> Ctx {
    Ctx { applet_id: APPLET_ID.to_owned(), resource_id: Some("R1".to_owned()) }
}
/// The script as it is saved now: what a run that begins now has.
fn saved() -> String {
    store::read_script(&here(), &store::resolve_folder(&here(), "R1").unwrap(), "w1").unwrap()
}
fn step(n: u64, ask: bool) -> Value {
    json!({ "workflows": "R1", "workflow": "w1", "script": saved(), "run": "run-1", "n": n, "name": TOOL, "resource": "d-1", "fields": { "items": [1], "resourceId": "d-1" }, "ask": ask })
}
fn call(n: u64, ask: bool) -> R {
    call_tool(&Ctx { applet_id: APPLET_ID.to_owned(), resource_id: None }, step(n, ask))
}
fn code(result: R) -> String {
    result.expect_err("expected a refusal").code.unwrap_or_default()
}
/// The person says yes to what was asked last.
fn allow(world: &Shared) {
    let mut world = world.lock().unwrap();
    let (subject, resource, _) = world.asked.last().cloned().expect("nothing was asked");
    world.allowed.insert((subject, resource));
}
/// RightPlace asks for the first tool of a run, and the person says yes.
fn allowed_world() -> Shared {
    let world = world();
    assert_eq!(call(99, true).unwrap()["state"], "waiting");
    allow(&world);
    world
}

#[test]
fn a_tool_is_called_once_the_person_allowed_it_and_never_twice_for_one_place() {
    let world = world();
    assert_eq!(call(0, true).unwrap()["state"], "waiting");
    let asked = world.lock().unwrap().asked.clone();
    assert_eq!((asked.len(), asked[0].0.starts_with("w1:"), asked[0].1.as_str(), asked[0].2.as_str()), (1, true, "d-1", ""));
    assert!(world.lock().unwrap().called.is_empty());
    // The person said no.
    assert_eq!(call(0, false).unwrap()["state"], "refused");
    allow(&world);
    let done = call(0, false).unwrap();
    assert_eq!(done, json!({ "state": "done", "answer": { "path": "Bees.md" }, "tooLarge": false }));
    assert_eq!(world.lock().unwrap().called, [json!({ "items": [1], "resourceId": "d-1" })]);
    // The page did not hear it and asks again, and a step in a round of a loop is another place.
    assert_eq!(call(0, true).unwrap(), done);
    assert_eq!(world.lock().unwrap().called.len(), 1);
    call(1, true).unwrap();
    assert_eq!(world.lock().unwrap().called.len(), 2);
    let mut other = step(1, true);
    other["fields"] = json!({ "items": [2] });
    assert_eq!(code(call_tool(&here(), other)), "CALL_DIFFERS");
}

#[test]
fn what_the_tool_says_is_kept_and_an_end_nobody_saw_is_not_done_again() {
    let world = allowed_world();
    world.lock().unwrap().answer = Err(("BAD_NAME", "That file name can't be used"));
    for _ in 0..2 {
        let error = call(0, true).unwrap_err();
        assert_eq!((error.code.as_deref(), error.message.as_str()), (Some("TOOL_FAILED"), "That file name can't be used"));
    }
    assert_eq!(world.lock().unwrap().called.len(), 1);
    world.lock().unwrap().db.execute("UPDATE tool_calls SET answer = NULL, state = 'sent'", []).unwrap();
    assert_eq!(code(call(0, true)), "OUTCOME_UNKNOWN");
    // The tool has a question of its own for the person: nothing was done, and it can be called again.
    world.lock().unwrap().answer = Err(("approval_required", "…"));
    assert_eq!(code(call(1, true)), "TOOL_ASKS");
    world.lock().unwrap().answer = Ok(json!("x".repeat(60_000)));
    assert_eq!(call(1, true).unwrap(), json!({ "state": "done", "answer": null, "tooLarge": true }));
}

#[test]
fn somebody_elses_change_is_asked_for_again_and_a_persons_own_is_not() {
    let world = allowed_world();
    call(0, true).unwrap();
    let change = |script: String| update(&here(), json!({ "id": "w1", "script": script })).unwrap();
    change(format!("{SCRIPT}\nlog 1"));
    assert_eq!(call(1, true).unwrap()["state"], "done");
    who("agent", "cli");
    change(format!("{SCRIPT}\nlog 2"));
    // What the person types into it then does not make it theirs.
    who("user", "page");
    change(format!("{SCRIPT}\nlog 3"));
    assert_eq!(call(2, true).unwrap()["state"], "waiting");
    let asked = world.lock().unwrap().asked.clone();
    assert_ne!(asked[0].0, asked[1].0);
    assert!(asked[1].2.contains("changed by somebody else"), "{}", asked[1].2);
}

#[test]
fn only_the_page_calls_a_tool_and_only_one_of_the_saved_script() {
    let world = allowed_world();
    let mut other = step(0, true);
    other["name"] = json!("@rightplace/docs.trash");
    assert_eq!(code(call_tool(&here(), other)), "NOT_IN_SCRIPT");
    for verb in [open_call, close_call] {
        assert_eq!(code(verb(&here(), step(0, true))), "INTERNAL");
    }
    who("agent", "cli");
    assert_eq!(code(call(0, true)), "PAGE_ONLY");
    assert_eq!(code(list_tools(&here(), json!({}))), "PAGE_ONLY");
    assert!(world.lock().unwrap().called.is_empty());
}

#[test]
fn tools_that_delete_are_not_listed() {
    world();
    let found = list_tools(&here(), json!({})).unwrap();
    assert_eq!(found, json!({ "applets": [{ "id": "@acme/a", "tools": [{ "name": "@acme/a.read", "access": "read" }] }] }));
}

#[test]
fn the_tools_of_a_script_are_its_calls() {
    let script = "# @a/b.comment\n@desc \"@a/b.text\"\n@my-org/shop-2.addOrder $s {n: 1}\n$x = @example.com/x.get $s\nif $x\n  @my-org/shop-2.addOrder $s\nendif\nlog `@a/b.quoted $(@a/b.inside $s {n: 1})`\nlog `\\$(@a/b.said)`\n@a/b . apart\nmath.add 1 2";
    assert_eq!(tools::tools_in(script), ["@my-org/shop-2.addOrder", "@example.com/x.get", "@a/b.inside"]);
}

#[test]
fn what_was_allowed_is_not_there_for_another_workflow_with_the_same_id() {
    let world = allowed_world();
    assert_eq!(call(0, true).unwrap()["state"], "done");
    // Deleted, and a folder with the same name is put there with other steps.
    tools::forget(&here(), "w1");
    let folder = store::resolve_folder(&here(), "R1").unwrap();
    store::write_script(&here(), &folder, "w1", &format!("{SCRIPT}\nlog 2")).unwrap();
    assert_eq!(call(1, true).unwrap()["state"], "waiting");
    // The same one in another Workflow Resource has a database of its own, so it begins anew there, too.
    let asked = world.lock().unwrap().asked.clone();
    assert_ne!(asked[0].0, asked[1].0);
}

#[test]
fn a_run_with_other_steps_than_the_saved_ones_is_asked_for_on_its_own() {
    let world = allowed_world();
    let other = |run: &str, n: u64| {
        let mut other = step(n, true);
        other["run"] = json!(run);
        other["script"] = json!(format!("{SCRIPT}\nlog 9"));
        call_tool(&here(), other).unwrap()["state"].clone()
    };
    assert_eq!(other("run-2", 0), "waiting");
    assert!(world.lock().unwrap().asked[1].2.contains("other steps"));
    allow(&world);
    assert_eq!(other("run-2", 0), "done");
    // Only for this run, and the saved workflow keeps what it had.
    assert_eq!(other("run-3", 0), "waiting");
    assert_eq!(call(5, true).unwrap()["state"], "done");
    // A run that began with the allowed script goes on with it, whatever became of the workflow since.
    let before = step(6, true);
    who("agent", "cli");
    update(&here(), json!({ "id": "w1", "script": format!("{SCRIPT}\nlog 7") })).unwrap();
    who("user", "page");
    assert_eq!(call_tool(&here(), before).unwrap()["state"], "done");
}
