//! The pure parts, and the methods over an in-memory project folder that
//! answers the host operations.

use super::*;
use crate::model::*;
use rp_applet_guest::testing::set_op_handler;
use std::cell::RefCell;
use std::collections::BTreeMap;
use std::rc::Rc;

const DIR: &str = "rightplace/workflows/test";

pub fn ctx() -> Ctx {
    Ctx { applet_id: APPLET_ID.to_owned(), resource_id: Some("R1".to_owned()) }
}

pub type Files = Rc<RefCell<BTreeMap<String, String>>>;

/// A project folder in memory. Every path the methods touch is recorded.
pub fn project(folder: &str) -> (Files, Rc<RefCell<Vec<String>>>) {
    let files: Files = Rc::new(RefCell::new(BTreeMap::new()));
    let touched = Rc::new(RefCell::new(Vec::new()));
    let (fs, seen, folder) = (files.clone(), touched.clone(), folder.to_owned());
    set_op_handler(move |name, params| {
        let path = params["path"].as_str().unwrap_or_default().to_owned();
        if name != "resources.get" && !name.starts_with("resourceDb.") {
            seen.borrow_mut().push(path.clone());
        }
        let mut fs = fs.borrow_mut();
        let under = format!("{path}/");
        match name {
            "resources.get" => Ok(json!({ "id": params["id"], "configJson": json!({ "folderPath": folder }).to_string() })),
            "project.exists" => Ok(json!(fs.contains_key(&path) || fs.keys().any(|key| key.starts_with(&under)))),
            "project.readFile" => fs.get(&path).map(|text| json!(text)).ok_or(("ENOENT".to_owned(), "no file".to_owned())),
            "project.writeFile" => {
                fs.insert(path, params["content"].as_str().unwrap().to_owned());
                Ok(Value::Null)
            }
            "project.writeJsonAtomic" => {
                fs.insert(path, serde_json::to_string_pretty(&params["data"]).unwrap());
                Ok(Value::Null)
            }
            "project.readDir" => {
                let mut names: Vec<String> = fs.keys().filter_map(|key| key.strip_prefix(&under)).map(|rest| rest.split('/').next().unwrap().to_owned()).collect();
                names.dedup();
                Ok(Value::Array(names.into_iter().map(|name| json!({ "name": name, "type": "directory", "size": 0 })).collect()))
            }
            "project.delete" => {
                fs.retain(|key, _| *key != path && !key.starts_with(&under));
                Ok(Value::Null)
            }
            other => Err(("UNEXPECTED".to_owned(), other.to_owned())),
        }
    });
    (files, touched)
}

pub fn at(now: u64, ids: &[&str]) {
    TEST_NOW.with(|n| n.set(now));
    TEST_IDS.with(|list| *list.borrow_mut() = ids.iter().map(|id| (*id).to_owned()).collect());
}

pub fn code(result: R) -> String {
    result.expect_err("expected a failure").code.unwrap_or_default()
}

#[test]
fn every_manifest_method_is_exported() {
    let manifest: Value = serde_json::from_str(include_str!("../../applet.json")).unwrap();
    let mut declared: Vec<String> =
        manifest["methods"].as_array().unwrap().iter().map(|m| m["name"].as_str().unwrap().rsplit('.').next().unwrap().to_owned()).collect();
    let mut exported: Vec<String> = RP_METHOD_VERBS.iter().map(|v| (*v).to_owned()).collect();
    declared.sort();
    exported.sort();
    assert_eq!(declared, exported);
}

#[test]
fn an_id_is_one_safe_path_segment() {
    for good in ["a", "A-b_9", "0f8fad5b-d9cb-469f-a165-70867728950e", &"x".repeat(64)] {
        assert!(is_safe_id(good), "{good}");
    }
    for bad in ["", ".", "..", "../x", "a/b", "a\\b", "a.b", ".hidden", "a b", "é", "a\0", &"x".repeat(65)] {
        assert!(!is_safe_id(bad), "{bad:?}");
    }
}

#[test]
fn a_folder_stays_inside_the_project() {
    assert_eq!(clean_folder("rightplace/workflows/a").as_deref(), Some("rightplace/workflows/a"));
    assert_eq!(clean_folder("rightplace\\workflows\\a/").as_deref(), Some("rightplace/workflows/a"));
    for bad in ["", "/", "/abs/path", "C:\\x", "a/../b", "..", "a//b", "./a"] {
        assert_eq!(clean_folder(bad), None, "{bad:?}");
    }
}

#[test]
fn names_and_descriptions_are_checked() {
    assert_eq!(clean_name("  My \n flow  ").unwrap(), "My flow");
    assert_eq!(clean_name(" \t ").unwrap_err().code.as_deref(), Some("NAME_REQUIRED"));
    assert_eq!(clean_name(&"n".repeat(NAME_MAX)).unwrap().len(), NAME_MAX);
    assert_eq!(clean_name(&"n".repeat(NAME_MAX + 1)).unwrap_err().code.as_deref(), Some("NAME_TOO_LONG"));
    assert_eq!(clean_description("  text ").unwrap(), "text");
    assert_eq!(clean_description(&"d".repeat(DESCRIPTION_MAX + 1)).unwrap_err().code.as_deref(), Some("DESCRIPTION_TOO_LONG"));
    assert_eq!(check_script(&"s".repeat(SCRIPT_MAX_BYTES + 1)).unwrap_err().code.as_deref(), Some("SCRIPT_TOO_LARGE"));
}

#[test]
fn the_icon_param_tells_absent_from_null() {
    let map = |value: Value| object(&value).unwrap();
    assert_eq!(icon_param(&map(json!({}))).unwrap(), None);
    assert_eq!(icon_param(&map(json!({ "icon": null }))).unwrap(), Some(None));
    assert_eq!(
        icon_param(&map(json!({ "icon": { "name": "Zap", "color": "#f59e0b" } }))).unwrap(),
        Some(Some(Icon { name: "Zap".into(), color: "#f59e0b".into() }))
    );
    for bad in [json!({ "icon": "Zap" }), json!({ "icon": { "name": "Zap" } }), json!({ "icon": { "name": "", "color": "x" } })] {
        assert_eq!(icon_param(&map(bad)).unwrap_err().code.as_deref(), Some("ICON_INVALID"));
    }
}

#[test]
fn a_stored_record_takes_its_id_from_the_folder() {
    let meta = Meta::parse("abc", r#"{"id":"other","name":"N","description":"D","icon":null,"createdAt":5,"updatedAt":7}"#).unwrap();
    assert_eq!(meta, Meta { id: "abc".into(), name: "N".into(), description: "D".into(), icon: None, created_at: 5, updated_at: 7 });
    assert_eq!(Meta::parse("abc", "not json"), None);
    assert_eq!(Meta::parse("abc", r#"{"description":"no name"}"#), None);
    // What the retired Applet wrote reads as it is.
    let old = Meta::parse("x", r##"{"id":"x","name":"Old","description":"","icon":{"name":"Zap","color":"#fff"},"createdAt":1,"updatedAt":2}"##).unwrap();
    assert_eq!(old.icon, Some(Icon { name: "Zap".into(), color: "#fff".into() }));
    assert_eq!(serde_json::to_string(&old.to_value()).unwrap(), r##"{"id":"x","name":"Old","description":"","icon":{"name":"Zap","color":"#fff"},"createdAt":1,"updatedAt":2}"##);
}

#[test]
fn rows_sort_newest_first() {
    let row = |id: &str, created_at: u64| Meta { id: id.into(), name: id.into(), description: String::new(), icon: None, created_at, updated_at: 10 - created_at };
    let mut rows = vec![row("b", 1), row("c", 9), row("a", 1)];
    sort_newest_first(&mut rows);
    assert_eq!(rows.iter().map(|r| r.id.as_str()).collect::<Vec<_>>(), ["c", "a", "b"]);
}

#[test]
fn nobody_writes_over_a_version_they_have_not_read() {
    let _files = project(DIR);
    let ctx = ctx();
    at(1000, &["one"]);
    create(&ctx, json!({ "name": "First", "script": "log 1" })).unwrap();
    // An agent writes, and the page still has the version before that.
    let theirs = update(&ctx, json!({ "id": "one", "script": "log 2", "ifUpdatedAt": 1000 })).unwrap();
    assert_eq!(theirs["updatedAt"], 1001, "the clock stands still, and it is another version all the same");
    assert_eq!(code(update(&ctx, json!({ "id": "one", "script": "log 3", "ifUpdatedAt": 1000 }))), "CHANGED_SINCE");
    assert_eq!(get(&ctx, json!({ "id": "one" })).unwrap()["script"], "log 2");
    assert_eq!(update(&ctx, json!({ "id": "one", "script": "log 3", "ifUpdatedAt": 1001 })).unwrap()["script"], "log 3");
    // Who does not say what they have read writes as before.
    assert_eq!(update(&ctx, json!({ "id": "one", "script": "log 4" })).unwrap()["script"], "log 4");
    assert_eq!(code(update(&ctx, json!({ "id": "one", "script": "log 5", "ifUpdatedAt": "1002" }))), "INVALID_PARAMS");
}

#[test]
fn create_list_get_update_delete() {
    let (files, _) = project(DIR);
    let ctx = ctx();

    assert_eq!(list(&ctx, json!({})).unwrap(), json!({ "workflows": [] }));

    at(1000, &["one"]);
    let made = create(&ctx, json!({ "name": " First ", "description": "d", "script": "log \"hi\"" })).unwrap();
    assert_eq!(made, json!({ "id": "one", "name": "First", "description": "d", "icon": null, "createdAt": 1000, "updatedAt": 1000, "script": "log \"hi\"" }));
    assert_eq!(files.borrow().get(&format!("{DIR}/one/index.rp")).map(String::as_str), Some("log \"hi\""));
    assert!(files.borrow().contains_key(&format!("{DIR}/one/meta.json")));

    at(2000, &["two"]);
    create(&ctx, json!({ "name": "Second" })).unwrap();
    let listed = list(&ctx, json!({ "resourceId": "R1" })).unwrap();
    assert_eq!(listed["workflows"].as_array().unwrap().iter().map(|w| w["id"].as_str().unwrap()).collect::<Vec<_>>(), ["two", "one"]);
    assert!(listed["workflows"][0].get("createdAt").is_none());

    at(3000, &[]);
    let changed = update(&ctx, json!({ "id": "one", "name": "Renamed", "icon": { "name": "Zap", "color": "#f59e0b" } })).unwrap();
    assert_eq!(changed["name"], "Renamed");
    assert_eq!(changed["createdAt"], 1000);
    assert_eq!(changed["updatedAt"], 3000);
    assert_eq!(changed["script"], "log \"hi\"");
    assert_eq!(list(&ctx, json!({})).unwrap()["workflows"][1]["id"], "one"); // a change moves nothing

    let scripted = update(&ctx, json!({ "id": "one", "script": "", "icon": null })).unwrap();
    assert_eq!(scripted["script"], "");
    assert_eq!(scripted["icon"], Value::Null);
    assert_eq!(get(&ctx, json!({ "id": "one" })).unwrap(), scripted);

    assert_eq!(delete(&ctx, json!({ "id": "one" })).unwrap(), json!({ "deleted": true, "id": "one" }));
    assert_eq!(code(get(&ctx, json!({ "id": "one" }))), "NOT_FOUND");
    assert_eq!(code(delete(&ctx, json!({ "id": "one" }))), "NOT_FOUND");
    assert_eq!(files.borrow().keys().filter(|key| key.contains("/one/")).count(), 0);
    assert_eq!(list(&ctx, json!({})).unwrap()["workflows"].as_array().unwrap().len(), 1);
}

#[test]
fn bad_input_is_refused_before_any_file_is_touched() {
    let (files, touched) = project(DIR);
    let ctx = ctx();
    at(1, &["x"]);
    assert_eq!(code(create(&ctx, json!({ "name": "  " }))), "NAME_REQUIRED");
    assert_eq!(code(create(&ctx, json!({ "name": 5 }))), "INVALID_PARAMS");
    assert_eq!(code(create(&ctx, json!({ "name": "a", "icon": 1 }))), "ICON_INVALID");
    assert_eq!(code(create(&ctx, json!([]))), "INVALID_PARAMS");
    for id in ["..", "../other", "a/b", "", ".git"] {
        assert_eq!(code(get(&ctx, json!({ "id": id }))), "INVALID_ID", "{id:?}");
        assert_eq!(code(update(&ctx, json!({ "id": id, "name": "n" }))), "INVALID_ID", "{id:?}");
        assert_eq!(code(delete(&ctx, json!({ "id": id }))), "INVALID_ID", "{id:?}");
    }
    assert_eq!(code(get(&ctx, json!({}))), "INVALID_PARAMS");
    assert_eq!(code(update(&ctx, json!({ "id": "x" }))), "NOTHING_TO_UPDATE");
    assert!(files.borrow().is_empty());
    assert!(touched.borrow().is_empty(), "{:?}", touched.borrow());
}

#[test]
fn every_path_stays_under_the_resource_folder() {
    let (_, touched) = project(DIR);
    let ctx = ctx();
    at(1, &["a1"]);
    create(&ctx, json!({ "name": "A" })).unwrap();
    list(&ctx, json!({})).unwrap();
    update(&ctx, json!({ "id": "a1", "script": "x" })).unwrap();
    get(&ctx, json!({ "id": "a1" })).unwrap();
    delete(&ctx, json!({ "id": "a1" })).unwrap();
    for path in touched.borrow().iter() {
        assert!(path == DIR || path.starts_with(&format!("{DIR}/a1")), "{path}");
        assert!(!path.contains(".."), "{path}");
    }
}

#[test]
fn a_resource_without_a_project_folder_is_refused() {
    for folder in ["", "/abs/elsewhere", "rightplace/../.."] {
        let _ = project(folder);
        assert_eq!(code(list(&ctx(), json!({}))), "CONFIG_INVALID", "{folder:?}");
    }
    let _ = project(DIR);
    let unbound = Ctx { applet_id: APPLET_ID.to_owned(), resource_id: None };
    assert_eq!(code(list(&unbound, json!({}))), "RESOURCE_REQUIRED");
}

#[test]
fn a_taken_id_is_not_reused() {
    let (_, _) = project(DIR);
    let ctx = ctx();
    at(1, &["same"]);
    create(&ctx, json!({ "name": "A" })).unwrap();
    at(2, &["same", "fresh"]);
    assert_eq!(create(&ctx, json!({ "name": "B" })).unwrap()["id"], "fresh");
}

/// Scripts with the page's answers, written by `page/lib/workflow-outline-cases.ts`.
fn holds_what_the_page_shows(cases: &str) -> usize {
    let cases: Vec<Value> = serde_json::from_str(cases).unwrap();
    for case in &cases {
        let parts: Vec<Value> = parts::outline(case["script"].as_str().unwrap()).iter().map(parts::Part::to_value).collect();
        assert_eq!(Value::Array(parts), case["parts"], "{}:\n{}", case["name"], case["script"].as_str().unwrap());
    }
    cases.len()
}

#[test]
fn an_outline_says_what_the_page_shows() {
    assert!(holds_what_the_page_shows(include_str!("outline-fixtures.json")) > 20);
}

/// Thousands more, when `OUTLINE_CASES` names a file of them.
#[test]
fn an_outline_says_what_the_page_shows_of_many_scripts() {
    if let Ok(file) = std::env::var("OUTLINE_CASES") {
        println!("{} scripts", holds_what_the_page_shows(&std::fs::read_to_string(file).unwrap()));
    }
}

#[test]
fn an_outline_of_a_script_that_is_not_right_still_names_the_parts() {
    let names = |script: &str| parts::outline(script).into_iter().map(|part| (part.name, part.line, part.steps)).collect::<Vec<_>>();
    assert_eq!(names("def a\n  log 1\n"), [("main".into(), 1, 2), ("a".into(), 1, 1)]);
    assert_eq!(names("$x = [1, 2\ndef a\n  log 1\nenddef\nlog 2"), [("main".into(), 1, 4), ("a".into(), 2, 1)]);
    assert_eq!(names("enddef\nendon\nlog 1")[0], ("main".into(), 1, 3)); // words that close nothing
}

#[test]
fn search_reads_names_descriptions_and_scripts() {
    let (_, touched) = project(DIR);
    let ctx = ctx();
    at(1, &["one"]);
    create(&ctx, json!({ "name": "Invoice reminder", "script": "log 1\n  Mail.send \"INVOICE\"\nlog 2" })).unwrap();
    at(2, &["two"]);
    create(&ctx, json!({ "name": "Backup", "description": "Before an invoice run", "script": "log 1" })).unwrap();
    assert_eq!(
        search(&ctx, json!({ "query": " invoice " })).unwrap(),
        json!({ "total": 2, "workflows": [
            { "id": "two", "name": "Backup", "matchedIn": ["description"], "lineCount": 0, "lines": [] },
            { "id": "one", "name": "Invoice reminder", "matchedIn": ["name", "script"], "lineCount": 1, "lines": [{ "line": 2, "text": "Mail.send \"INVOICE\"" }] },
        ] })
    );
    let first = search(&ctx, json!({ "query": "log", "limit": 1 })).unwrap();
    assert_eq!((first["total"].as_u64(), first["workflows"].as_array().unwrap().len()), (Some(2), 1));
    assert_eq!(search(&ctx, json!({ "query": "nowhere" })).unwrap(), json!({ "workflows": [], "total": 0 }));

    touched.borrow_mut().clear();
    assert_eq!(code(search(&ctx, json!({ "query": "  " }))), "QUERY_REQUIRED");
    assert_eq!(code(search(&ctx, json!({ "query": "q".repeat(201) }))), "QUERY_TOO_LONG");
    for limit in [json!(0), json!(51), json!("5"), json!(1.5)] {
        assert_eq!(code(search(&ctx, json!({ "query": "a", "limit": limit }))), "INVALID_PARAMS");
    }
    assert!(touched.borrow().is_empty());
}

#[test]
fn search_and_outline_mean_the_same_line() {
    // A mark in front of the file, line breaks of Windows, a text over two lines, words for a model.
    let script = "\u{feff}log \"one\r\ntwo\"\r\nthink\r\n  def no\r\nendthink\r\n\r\ndef greet $name\r\n  log 1\r\nenddef\r\n";
    let parts = parts::outline(script);
    assert_eq!(parts.iter().map(|part| (part.name.as_str(), part.line, part.steps)).collect::<Vec<_>>(), [("main", 1, 4), ("greet", 7, 1)]);
    assert_eq!(find::lines(script, "def greet").shown, [json!({ "line": 7, "text": "def greet $name" })]);
}

#[test]
fn a_search_answer_is_bounded() {
    let found = find::lines(&"log 1\n".repeat(500), "log");
    assert_eq!((found.shown.len(), found.count), (find::LINES_MAX, 500));
    let long = format!("{}Ünïque{}", "é".repeat(5000), "x".repeat(5000));
    let text = find::lines(&long, "ünïque").shown[0]["text"].as_str().unwrap().to_owned();
    assert_eq!(text.chars().count(), find::LINE_TEXT_MAX);
    assert!(text.contains("Ünïque"));
    let end = format!("{}last", "x".repeat(900));
    assert!(find::lines(&end, "last").shown[0]["text"].as_str().unwrap().ends_with("last"));
}

#[test]
fn duplicate_makes_a_workflow_of_its_own() {
    let (files, _) = project(DIR);
    let ctx = ctx();
    at(1, &["one"]);
    create(&ctx, json!({ "name": "Flow", "description": "d", "script": "log 1", "icon": { "name": "Zap", "color": "#fff" } })).unwrap();
    at(5, &["two"]);
    let copy = duplicate(&ctx, json!({ "id": "one" })).unwrap();
    assert_eq!(copy, json!({ "id": "two", "name": "Flow copy", "description": "d", "icon": { "name": "Zap", "color": "#fff" }, "createdAt": 5, "updatedAt": 5, "script": "log 1" }));
    at(6, &["three", "four"]);
    assert_eq!(duplicate(&ctx, json!({ "id": "one" })).unwrap()["name"], "Flow copy 2");
    assert_eq!(duplicate(&ctx, json!({ "id": "one", "name": " Mine " })).unwrap()["name"], "Mine");
    update(&ctx, json!({ "id": "two", "script": "log 2" })).unwrap();
    assert_eq!(get(&ctx, json!({ "id": "one" })).unwrap()["script"], "log 1");

    let before = files.borrow().len();
    assert_eq!(code(duplicate(&ctx, json!({ "id": "none" }))), "NOT_FOUND");
    assert_eq!(code(duplicate(&ctx, json!({ "id": "../one" }))), "INVALID_ID");
    assert_eq!(code(duplicate(&ctx, json!({ "id": "one", "name": " " }))), "NAME_REQUIRED");
    assert_eq!(files.borrow().len(), before);
}

#[test]
fn the_name_of_a_copy_fits() {
    assert_eq!(copy_name(&"n".repeat(NAME_MAX), &[]), format!("{} copy", "n".repeat(NAME_MAX - 5)));
    assert_eq!(copy_name("A", &["A copy".into(), "A copy 2".into()]), "A copy 3");
}

#[test]
fn outline_answers_for_one_workflow() {
    let _ = project(DIR);
    let ctx = ctx();
    at(1, &["one"]);
    create(&ctx, json!({ "name": "Flow", "script": "log 1\ndef a\n  log 2\nenddef" })).unwrap();
    assert_eq!(
        outline(&ctx, json!({ "id": "one" })).unwrap(),
        json!({ "id": "one", "name": "Flow", "parts": [{ "kind": "main", "name": "main", "line": 1, "steps": 3 }, { "kind": "function", "name": "a", "line": 2, "steps": 1 }] })
    );
    assert_eq!(code(outline(&ctx, json!({ "id": "x" }))), "NOT_FOUND");
}
