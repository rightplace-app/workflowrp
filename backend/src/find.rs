//! Finding text in workflows. Letter case does not matter.

use serde_json::{json, Value};

pub const QUERY_MAX: usize = 200;
pub const LIMIT_DEFAULT: usize = 20;
pub const LIMIT_MAX: usize = 50;
/// Lines told of one workflow; `lineCount` says how many there are.
pub const LINES_MAX: usize = 10;
/// Characters told of one line.
pub const LINE_TEXT_MAX: usize = 200;

pub struct Lines {
    pub shown: Vec<Value>,
    pub count: usize,
}

/// `query` in lower case.
pub fn holds(text: &str, query: &str) -> bool {
    text.to_lowercase().contains(query)
}

pub fn lines(script: &str, query: &str) -> Lines {
    let mut found = Lines { shown: Vec::new(), count: 0 };
    for (index, line) in script.lines().enumerate().filter(|(_, line)| holds(line, query)) {
        found.count += 1;
        if found.shown.len() < LINES_MAX {
            found.shown.push(json!({ "line": index + 1, "text": around(line.trim(), query) }));
        }
    }
    found
}

/// A long line is cut around the words that were found.
fn around(line: &str, query: &str) -> String {
    let count = line.chars().count();
    if count <= LINE_TEXT_MAX {
        return line.to_owned();
    }
    let lower = line.to_lowercase();
    let at = lower.find(query).map_or(0, |byte| lower[..byte].chars().count());
    let from = at.saturating_sub(LINE_TEXT_MAX / 4).min(count - LINE_TEXT_MAX);
    line.chars().skip(from).take(LINE_TEXT_MAX).collect()
}
