//! Saved runs as files, and what the page may ask of the database of this computer.

use super::tests::{at, code, ctx, project};
use super::*;
use rp_applet_guest::testing::{set_caller, set_op_handler};
use rp_applet_guest::Caller;

fn new_workflow() -> String {
    at(1_000, &["w1", "r1", "r2"]);
    create(&ctx(), json!({ "name": "Doc", "script": "log $topic" })).unwrap()["id"].as_str().unwrap().to_owned()
}

#[test]
fn a_run_is_kept_changed_and_deleted_and_is_no_workflow() {
    let (files, _) = project("rightplace/workflows/test");
    let workflow = new_workflow();
    let values = json!([{ "name": "$topic", "kind": "text", "value": "Models" }, { "name": "docs", "kind": "resource", "value": "res-1" }, { "name": "n", "kind": "number", "value": 3 }, { "name": "ok", "kind": "yesno", "value": false }, { "name": "all", "kind": "other", "value": [1, "a"] }]);
    let run = save_run(&ctx(), json!({ "name": " Weekly  doc ", "workflow": workflow, "values": values })).unwrap();
    assert_eq!((run["id"].as_str(), run["name"].as_str(), run["values"][0]["name"].as_str()), (Some("r1"), Some("Weekly doc"), Some("topic")));
    assert!(files.borrow().contains_key("rightplace/workflows/test/runs/r1.json"));
    TEST_NOW.with(|now| now.set(2_000));
    save_run(&ctx(), json!({ "workflow": workflow })).unwrap();
    let runs = list_runs(&ctx(), json!({})).unwrap();
    assert_eq!(runs["runs"].as_array().unwrap().iter().map(|run| run["name"].as_str().unwrap()).collect::<Vec<_>>(), ["Doc", "Weekly doc"]);
    assert_eq!(list(&ctx(), json!({})).unwrap()["workflows"].as_array().unwrap().len(), 1);

    let changed = save_run(&ctx(), json!({ "id": "r1", "name": "Daily doc" })).unwrap();
    assert_eq!((changed["name"].as_str(), changed["values"].as_array().unwrap().len(), changed["createdAt"].as_u64(), changed["updatedAt"].as_u64()), (Some("Daily doc"), 5, Some(1_000), Some(2_000)));
    assert_eq!(delete_run(&ctx(), json!({ "id": "r1" })).unwrap()["deleted"], true);
    assert_eq!(code(delete_run(&ctx(), json!({ "id": "r1" }))), "NOT_FOUND");
    assert_eq!(list_runs(&ctx(), json!({})).unwrap()["runs"].as_array().unwrap().len(), 1);
}

#[test]
fn a_value_that_does_not_fit_is_refused() {
    project("rightplace/workflows/test");
    let workflow = new_workflow();
    let with = |values: Value| code(save_run(&ctx(), json!({ "workflow": workflow, "values": values })));
    for values in [
        json!("a"),
        json!([{ "name": "a b", "kind": "text", "value": "" }]),
        json!([{ "name": "1a", "kind": "text", "value": "" }]),
        json!([{ "name": "a", "kind": "number", "value": "3" }]),
        json!([{ "name": "a", "kind": "date", "value": "3" }]),
        json!([{ "name": "a", "kind": "text", "value": "3" }, { "name": "$a", "kind": "text", "value": "3" }]),
        json!([{ "name": "a", "kind": "text", "value": "x".repeat(70_000) }]),
    ] {
        assert_eq!(with(values), "INVALID_VALUES");
    }
    assert_eq!(code(save_run(&ctx(), json!({ "name": "x" }))), "INVALID_PARAMS");
    assert_eq!(code(save_run(&ctx(), json!({ "workflow": "gone" }))), "NOT_FOUND");
    assert_eq!(code(save_run(&ctx(), json!({ "id": "../w1/meta", "name": "x" }))), "INVALID_ID");
}

#[test]
fn a_file_that_is_no_run_is_left_out() {
    let (files, _) = project("rightplace/workflows/test");
    for (name, text) in [("a", "{"), ("b", "{\"name\":\"B\"}"), ("c", "{\"name\":\"C\",\"workflow\":\"w\",\"values\":[{\"kind\":\"later\"}]}")] {
        files.borrow_mut().insert(format!("rightplace/workflows/test/runs/{name}.json"), text.to_owned());
    }
    let runs = list_runs(&ctx(), json!({})).unwrap();
    assert_eq!(runs, json!({ "runs": [{ "id": "c", "name": "C", "workflow": "w", "values": [], "createdAt": 0, "updatedAt": 0 }] }));
}

#[test]
fn the_page_asks_only_what_is_known() {
    set_op_handler(|name, _| Ok(match name {
        "resourceDb.query" => json!([{ "record": "{}" }]),
        "resourceDb.execute" => json!(1),
        _ => json!({}),
    }));
    let person = |via: &str, kind: &str| Some(Caller { kind: kind.into(), via: via.into(), ..Default::default() });
    let ask = |sql: &str| kept_runs(&ctx(), json!({ "sql": sql, "params": ["a"] }));
    set_caller(person("page", "user"));
    assert_eq!(ask("SELECT record FROM history WHERE id = ?").unwrap(), json!({ "rows": [{ "record": "{}" }] }));
    assert_eq!(ask("DELETE FROM history WHERE saved = ?").unwrap(), json!({ "changed": 1 }));
    assert_eq!(code(ask("DELETE FROM history")), "NOT_KNOWN");
    // An agent that drives the page sees all of it, and answers nothing that a person was asked.
    let answer = |agent: Value| {
        set_op_handler(move |name, _| Ok(match name {
            "resourceDb.query" => json!([{ "agent": agent }]),
            "resourceDb.execute" => json!(1),
            _ => json!({}),
        }));
        kept_runs(&ctx(), json!({ "sql": "UPDATE waiting SET answer = ?, answered_at = ? WHERE id = ? AND asked_at = ? AND answered_at IS NULL AND COALESCE(json_extract(record, '$.question.to.turn'), 0) = ?", "params": ["true", 1, "r", 1, 0] }))
    };
    set_caller(person("ui", "agent"));
    assert_eq!(code(answer(Value::Null)), "PERSON_ONLY");
    assert!(answer(json!("Kai")).is_ok());
    set_caller(person("page", "user"));
    assert!(answer(Value::Null).is_ok());
    set_caller(person("mcp", "agent"));
    assert_eq!(code(ask("SELECT record FROM history WHERE id = ?")), "PAGE_ONLY");
}
