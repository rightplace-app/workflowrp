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
    assert_eq!(code(save_run(&ctx(), json!({ "id": "r1", "workflow": "w9" }))), "OTHER_WORKFLOW");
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
    set_caller(person("mcp", "agent"));
    assert_eq!(code(ask("SELECT record FROM history WHERE id = ?")), "PAGE_ONLY");
}

/// Both databases of this computer, as one real SQLite: their tables have different names.
fn database() {
    let db = rusqlite::Connection::open_in_memory().unwrap();
    let applied = std::cell::RefCell::new(std::collections::HashSet::new());
    set_op_handler(move |name, p| {
        use rusqlite::types::Value as Sql;
        let sql = p["sql"].as_str().unwrap_or_default();
        let bound = p["params"].as_array().into_iter().flatten().map(|v| match v {
            Value::Null => Sql::Null,
            Value::String(text) => Sql::Text(text.clone()),
            number => Sql::Integer(number.as_i64().unwrap()),
        });
        let bound = rusqlite::params_from_iter(bound);
        Ok(match name {
            "resourceDb.migrate" => {
                for one in p["migrations"].as_array().unwrap() {
                    if applied.borrow_mut().insert(format!("{} {}", p["database"], one["id"])) {
                        db.execute_batch(one["sql"].as_str().unwrap()).unwrap();
                    }
                }
                json!({})
            }
            "resourceDb.execute" => json!(db.execute(sql, bound).unwrap()),
            "resourceDb.query" => {
                let mut statement = db.prepare(sql).unwrap();
                let names: Vec<String> = statement.column_names().into_iter().map(str::to_owned).collect();
                let rows = statement.query_map(bound, |row| Ok(Value::Object(names.iter().enumerate().map(|(at, name)| (name.clone(), match row.get::<_, Sql>(at).unwrap() {
                    Sql::Integer(n) => json!(n),
                    Sql::Text(text) => json!(text),
                    _ => Value::Null,
                })).collect()))).unwrap();
                Value::Array(rows.map(Result::unwrap).collect())
            }
            other => return Err(("UNEXPECTED".into(), other.into())),
        })
    });
}

#[test]
fn an_agent_at_the_page_leaves_what_a_person_is_asked() {
    database();
    let by = |kind: &str, via: &str| set_caller(Some(Caller { kind: kind.into(), via: via.into(), ..Default::default() }));
    let person = || by("user", "page");
    let agent = || by("agent", "ui");
    let ask = |sql: &str, params: Value| kept_runs(&ctx(), json!({ "sql": sql, "params": params }));
    const SAVE: &str = "INSERT OR REPLACE INTO waiting (id, workflow, asked_at, record, answer, answered_at) VALUES (?, ?, ?, ?, NULL, NULL)";
    const CHANGE: &str = "UPDATE waiting SET record = ? WHERE id = ? AND asked_at = ? AND answered_at IS NULL AND COALESCE(json_extract(record, '$.question.to.turn'), 0) = ?";
    const ANSWER: &str = "UPDATE waiting SET answer = ?, answered_at = ? WHERE id = ? AND asked_at = ? AND answered_at IS NULL AND COALESCE(json_extract(record, '$.question.to.turn'), 0) = ?";
    let of_person = |past: Value| json!({ "question": { "text": "Go?" }, "past": past }).to_string();
    let of_agent = |turn: u64| json!({ "question": { "text": "Ok?", "to": { "agent": "Kai", "turn": turn } }, "past": [] }).to_string();
    let save = |id: &str, record: String| ask(SAVE, json!([id, "w", 5, record]));
    let answer = |id: &str, text: &str, turn: u64| ask(ANSWER, json!([text, 9, id, 5, turn]));

    person();
    save("p", of_person(json!([]))).unwrap();
    save("q", of_agent(0)).unwrap();
    agent();
    // Neither answered nor first turned into a question to an agent, in either way.
    assert_eq!(code(answer("p", "true", 0)), "PERSON_ONLY");
    assert_eq!(code(ask(CHANGE, json!([of_agent(0), "p", 5, 0]))), "PERSON_ONLY");
    assert_eq!(code(save("p", of_agent(0))), "PERSON_ONLY");
    // No run of its own making in which a person had approved.
    assert_eq!(code(save("new", of_person(json!([{ "mark": "m", "isPersons": true, "ok": true }])))), "PERSON_ONLY");
    assert_eq!(code(ask(CHANGE, json!([of_person(json!([{ "isPersons": true }])), "q", 5, 0]))), "PERSON_ONLY");
    assert_eq!(code(save("new", "{}".into())), "INVALID_PARAMS");
    // It can press Run, and the question of that run goes to the person or the agent.
    save("mine", of_person(json!([{ "mark": "m", "ok": 1 }]))).unwrap();
    assert_eq!(code(answer("mine", "true", 0)), "PERSON_ONLY");

    // For another agent only what that one has said.
    assert_eq!(code(answer("q", "\"yes\"", 0)), "NOT_ANSWERED");
    super::agents::execute_for_tests(&ctx(), "INSERT INTO question (id, connection, at, workflow, body, answer, answered_at) VALUES ('q-5', 'c', 1, 'w', '{}', '\"yes\"', 2), ('t-5-1', 'c', 1, 'w', '{}', '3', 2)");
    assert_eq!(code(answer("q", "\"no\"", 0)), "NOT_ANSWERED");
    assert_eq!(answer("q", "\"yes\"", 0).unwrap()["changed"], 1);
    save("t", of_agent(1)).unwrap();
    assert_eq!(code(answer("t", "3", 0)), "NOT_ANSWERED");
    assert_eq!(answer("t", "3", 1).unwrap()["changed"], 1);

    person();
    assert_eq!(answer("p", "true", 0).unwrap()["changed"], 1);
    // The run goes on and asks once more: the row was answered, and is written anew.
    agent();
    save("p", of_agent(0)).unwrap();

    // A person had approved in it, and an agent touches the page when it asks once more: that answer is known, another is not.
    let open = json!({ "mark": "m", "key": "k", "isPersons": true, "clock": [12.0] });
    let first = json!({ "question": { "text": "Go?" }, "past": [], "open": open }).to_string();
    let next = |ok: bool| json!({ "question": { "text": "More?" }, "past": [{ "mark": "m", "key": "k", "isPersons": true, "clock": [12], "ok": ok }], "open": open }).to_string();
    person();
    save("r", first).unwrap();
    answer("r", "false", 0).unwrap();
    agent();
    assert_eq!(code(save("r", next(true))), "PERSON_ONLY");
    save("r", next(false)).unwrap();

    super::agents::execute_for_tests(&ctx(), "INSERT INTO question (id, connection, at, workflow, body, answer, answered_at) VALUES ('n-5', 'c', 1, 'w', '{}', '[12.0]', 2)");
    save("n", of_agent(0)).unwrap();
    assert_eq!(code(ask(ANSWER, json!(["[12]", 9, "n", 5, 0.0]))), "INVALID_PARAMS");
    assert_eq!(answer("n", "[12]", 0).unwrap()["changed"], 1);
}

#[test]
fn one_call_to_the_person_whichever_page_makes_it() {
    let seen = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
    let log = seen.clone();
    set_op_handler(move |name, p| {
        log.borrow_mut().push((name.to_owned(), p.clone()));
        Ok(json!({}))
    });
    set_caller(Some(Caller { kind: "user".into(), via: "page".into(), ..Default::default() }));
    call_person(&ctx(), json!({ "id": "a-1", "at": 5, "title": "x".repeat(300), "body": "b" })).unwrap();
    call_person(&ctx(), json!({ "id": "a-1", "at": 5 })).unwrap();
    let seen = seen.borrow();
    assert_eq!((seen[0].0.as_str(), seen[1].0.as_str()), ("notifications.put", "notifications.resolve"));
    assert_eq!((seen[0].1["key"].as_str(), seen[0].1["openUrl"].as_str(), seen[0].1["title"].as_str().unwrap().len()), (Some("approve:a-1-5"), Some("rightplace://app/resource/R1?approve=a-1"), 200));
    assert_eq!(seen[1].1, json!({ "key": "approve:a-1-5" }));
    set_caller(Some(Caller { kind: "agent".into(), via: "cli".into(), ..Default::default() }));
    assert_eq!(code(call_person(&ctx(), json!({ "id": "a-1", "title": "x" }))), "PAGE_ONLY");
}
