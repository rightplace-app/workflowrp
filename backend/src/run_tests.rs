//! The four methods of the Run button: the exact operations they ask Core for,
//! and what comes back when Core refuses.

use super::*;
use crate::run::{EVENT, KEY, PROGRAM, TEXT_MAX_BYTES};
use rp_applet_guest::testing::set_op_handler;
use std::cell::RefCell;
use std::rc::Rc;

type Asked = Rc<RefCell<Vec<(String, Value)>>>;
type Refusal = (&'static str, &'static str);

/// Core, as far as these methods see it: `answers` by the name of the operation.
fn core(answers: &'static [(&'static str, Result<&'static str, Refusal>)]) -> Asked {
    let asked: Asked = Rc::default();
    let seen = asked.clone();
    set_op_handler(move |name, params| {
        seen.borrow_mut().push((name.to_owned(), params.clone()));
        match answers.iter().find(|(known, _)| *known == name).map(|(_, answer)| *answer) {
            Some(Ok(text)) => Ok(serde_json::from_str(text).unwrap()),
            Some(Err((code, message))) => Err((code.to_owned(), message.to_owned())),
            None => Err(("UNEXPECTED".to_owned(), name.to_owned())),
        }
    });
    asked
}

/// As a page's call arrives: the methods are global, so there is no Resource.
fn ctx() -> Ctx {
    Ctx { applet_id: APPLET_ID.to_owned(), resource_id: None }
}

fn names(asked: &Asked) -> Vec<String> {
    asked.borrow().iter().map(|(name, _)| name.clone()).collect()
}

fn refusal(result: R) -> MethodError {
    result.expect_err("expected a refusal")
}

fn code(result: R) -> String {
    refusal(result).code.unwrap_or_default()
}

const GONE: Refusal = ("invalid_argument", "not_found: sidecar process not found");

#[test]
fn a_start_asks_for_exactly_this() {
    let asked = core(&[("sidecars.start", Ok(r#"{"processKey":"p1","state":"running","alreadyRunning":false}"#))]);
    assert_eq!(start_runner(&ctx(), json!({})).unwrap(), json!({ "running": true, "processKey": "p1" }));
    assert_eq!(
        *asked.borrow(),
        [(
            "sidecars.start".to_owned(),
            json!({
                "id": PROGRAM,
                "key": "host",
                "output": {
                    "event": "@rightplace/workflow.runFrame",
                    "mode": "chunks",
                    "flushMs": 10,
                    "flushBytes": 32768,
                    "retainBytes": 0,
                    "payload": { "key": "host" },
                },
                "idleTimeoutMs": 120000,
            })
        )]
    );
}

#[test]
fn one_that_runs_already_is_kept_from_ending_under_the_new_run() {
    let asked = core(&[
        ("sidecars.start", Ok(r#"{"processKey":"p1","state":"running","alreadyRunning":true}"#)),
        ("sidecars.touch", Ok(r#"{"processKey":"p1","state":"running"}"#)),
    ]);
    assert_eq!(start_runner(&ctx(), json!({})).unwrap(), json!({ "running": true, "processKey": "p1" }));
    assert_eq!(names(&asked), ["sidecars.start", "sidecars.touch"]);

    // Core also calls one "already running" that is just ending. It answers no line any more.
    core(&[
        ("sidecars.start", Ok(r#"{"processKey":"p1","state":"stopping","alreadyRunning":true}"#)),
        ("sidecars.touch", Ok(r#"{"processKey":"p1","state":"stopping"}"#)),
    ]);
    assert_eq!(start_runner(&ctx(), json!({})).unwrap()["running"], false);
}

#[test]
fn a_program_that_may_not_start_says_why() {
    let asked = core(&[
        ("sidecars.start", Err(("failed", "sidecar_unavailable: absent"))),
        ("sidecars.status", Ok(r#"{"state":"absent","offer":{"version":"0.2.0"},"id":"robinpath"}"#)),
    ]);
    let error = refusal(start_runner(&ctx(), json!({})));
    assert_eq!((error.code.as_deref(), error.details), (Some("RUNNER_UNAVAILABLE"), Some(json!({ "reason": "absent" }))));
    assert_eq!(asked.borrow()[1], ("sidecars.status".to_owned(), json!({ "id": PROGRAM })));

    core(&[("sidecars.start", Err(("failed", "sidecar_unavailable: not_listed"))), ("sidecars.status", Ok(r#"{"state":"unavailable","reason":"not_listed"}"#))]);
    assert_eq!(refusal(start_runner(&ctx(), json!({}))).details, Some(json!({ "reason": "not_listed" })));

    // It is there, and it did not start all the same; or nothing answers at all.
    core(&[("sidecars.start", Err(("failed", "the process did not start in time"))), ("sidecars.status", Ok(r#"{"state":"ready","id":"robinpath"}"#))]);
    let error = refusal(start_runner(&ctx(), json!({})));
    assert_eq!((error.message.as_str(), error.details), ("the process did not start in time", Some(json!({ "reason": null }))));
    core(&[("sidecars.start", Err(("failed", "no")))]);
    assert_eq!(refusal(start_runner(&ctx(), json!({}))).details, Some(json!({ "reason": null })));
    // The permission is missing: the page says where it is given.
    let asked = core(&[("sidecars.start", Err(("permission_denied", "sidecars:run scope is not granted")))]);
    let error = refusal(start_runner(&ctx(), json!({})));
    assert_eq!((error.code.as_deref(), error.details), (Some("RUNNER_UNAVAILABLE"), Some(json!({ "reason": "no_permission" }))));
    assert_eq!(names(&asked), ["sidecars.start"]);
}

#[test]
fn the_program_is_asked_for_only_when_the_person_wants_it() {
    let asked = core(&[
        ("sidecars.status", Ok(r#"{"state":"downloading","received":250,"total":1000,"id":"robinpath"}"#)),
        ("sidecars.request", Ok(r#"{"state":"absent","offer":{},"asked":true,"id":"robinpath"}"#)),
    ]);
    assert_eq!(runner_program(&ctx(), json!({})).unwrap(), json!({ "state": "downloading", "part": 0.25, "asked": false }));
    assert_eq!(runner_program(&ctx(), json!({ "ask": true })).unwrap(), json!({ "state": "absent", "part": null, "asked": true }));
    assert_eq!(names(&asked), ["sidecars.status", "sidecars.request"]);
    core(&[("sidecars.status", Err(("internal_error", "no")))]);
    assert_eq!(code(runner_program(&ctx(), json!({}))), "RUNNER_FAILED");
}

#[test]
fn the_status_is_one_question_that_also_keeps_it_alive() {
    let asked = core(&[("sidecars.touch", Ok(r#"{"processKey":"p1","state":"running","pid":5}"#))]);
    assert_eq!(runner_status(&ctx(), json!({})).unwrap(), json!({ "running": true, "processKey": "p1" }));
    assert_eq!(*asked.borrow(), [("sidecars.touch".to_owned(), json!({ "key": "host" }))]);

    // Core remembers one that has ended for an hour, and still answers for it.
    core(&[("sidecars.touch", Ok(r#"{"processKey":"p1","state":"exited"}"#))]);
    assert_eq!(runner_status(&ctx(), json!({})).unwrap(), json!({ "running": false, "processKey": "p1" }));
    core(&[("sidecars.touch", Err(GONE))]);
    assert_eq!(runner_status(&ctx(), json!({})).unwrap(), json!({ "running": false, "processKey": null }));
    core(&[("sidecars.touch", Err(("internal_error", "portable runtime unavailable")))]);
    assert_eq!(code(runner_status(&ctx(), json!({}))), "RUNNER_FAILED");
}

#[test]
fn lines_are_written_as_they_are_up_to_the_ceiling() {
    let asked = core(&[("sidecars.write", Ok(r#"{"written":60000,"closed":false}"#))]);
    let line = "{\"t\":\"cancel\",\"run\":\"é\"}\n";
    send_to_runner(&ctx(), json!({ "text": line })).unwrap();
    assert_eq!(*asked.borrow(), [("sidecars.write".to_owned(), json!({ "key": "host", "text": line }))]);

    // Bytes count, not letters.
    let full = format!("{}\n", "é".repeat((TEXT_MAX_BYTES - 2) / 2) + "x");
    assert_eq!(full.len(), TEXT_MAX_BYTES);
    assert_eq!(send_to_runner(&ctx(), json!({ "text": full })).unwrap(), json!({ "written": 60000 }));
    asked.borrow_mut().clear();
    assert_eq!(code(send_to_runner(&ctx(), json!({ "text": format!("x{full}") }))), "TEXT_TOO_LONG");
    for bad in [json!({}), json!({ "text": 5 }), json!({ "text": "" }), json!({ "text": "half a line" }), json!([])] {
        assert_eq!(code(send_to_runner(&ctx(), bad)), "INVALID_PARAMS");
    }
    assert!(asked.borrow().is_empty());
}

#[test]
fn writing_to_one_that_has_ended_is_told_apart_from_other_failures() {
    for gone in [("sidecars.write", Err(GONE)), ("sidecars.write", Err(("conflict", "the process has exited"))), ("sidecars.write", Err(("internal_error", "the process guard is gone")))] {
        core(Box::leak(Box::new([gone])));
        assert_eq!(code(send_to_runner(&ctx(), json!({ "text": "x\n" }))), "RUNNER_GONE");
    }
    core(&[("sidecars.write", Err(("internal_error", "the write did not finish in time")))]);
    let error = refusal(send_to_runner(&ctx(), json!({ "text": "x\n" })));
    assert_eq!((error.code.as_deref(), error.message.as_str()), (Some("RUNNER_FAILED"), "internal_error: the write did not finish in time"));
}

#[test]
fn a_stop_ends_it_at_once_and_is_fine_when_there_is_none() {
    let asked = core(&[("sidecars.kill", Ok(r#"{"killed":true,"state":"stopping"}"#))]);
    assert_eq!(stop_runner(&ctx(), json!({})).unwrap(), json!({ "stopped": true }));
    assert_eq!(*asked.borrow(), [("sidecars.kill".to_owned(), json!({ "key": "host", "mode": "now" }))]);
    core(&[("sidecars.kill", Err(GONE))]);
    assert_eq!(stop_runner(&ctx(), json!({})).unwrap(), json!({ "stopped": false }));
    core(&[("sidecars.kill", Err(("failed", "no")))]);
    assert_eq!(code(stop_runner(&ctx(), json!({}))), "RUNNER_FAILED");
}

#[test]
fn the_manifest_declares_what_these_methods_need() {
    let manifest: Value = serde_json::from_str(include_str!("../../applet.json")).unwrap();
    let has = |list: &Value, wanted: &str| list.as_array().unwrap().iter().any(|one| one == wanted);
    for scope in ["workflow:run", "sidecars:run"] {
        assert!(has(&manifest["scopes"], scope), "{scope}");
    }
    // Core hands out the program's output by `events` below. The Applet itself emits nothing, and Core knows
    // no scope for listening: whoever grants the permissions would be asked for something that is not used.
    for scope in ["events:emit", "events:listen"] {
        assert!(!has(&manifest["scopes"], scope), "{scope}");
    }
    assert!(has(&manifest["events"]["publishes"], EVENT) && has(&manifest["events"]["subscribes"], EVENT));
    assert_eq!(
        manifest["sidecars"],
        json!([{ "id": PROGRAM, "source": "listed:rightplace.robinpath", "interface": { "name": "rp-script-host", "version": 1 }, "minVersion": "0.2.0" }])
    );
    for verb in ["startRunner", "runnerProgram", "sendToRunner", "runnerStatus", "stopRunner"] {
        let name = format!("{APPLET_ID}.{verb}");
        let method = manifest["methods"].as_array().unwrap().iter().find(|one| one["name"] == name.as_str()).unwrap();
        // One program for all windows: Core keeps a Resource's processes apart. And it is not for agents.
        assert_eq!((method["scope"].as_str(), method["permission"].as_str()), (Some("global"), Some("workflow:run")), "{verb}");
        assert!(!has(&manifest["tools"], &name), "{verb}");
    }
    assert_eq!(KEY, "host");
}
