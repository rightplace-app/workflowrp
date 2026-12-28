//! The parts of a script, read by its lines: main, and each function (`def`)
//! and event handler (`on`) at the top level. It counts and names them as the
//! page does, whose own parser is JavaScript; `outline-fixtures.json` holds
//! scripts with the page's answers, and both sides are tested against it.
//!
//! This is not a parser: it does not tell whether a script is right.

use serde_json::{json, Value};

#[derive(Debug, Clone, PartialEq)]
pub struct Part {
    pub kind: &'static str,
    pub name: String,
    /// From 1.
    pub line: usize,
    pub steps: usize,
}

impl Part {
    pub fn to_value(&self) -> Value {
        json!({ "kind": self.kind, "name": self.name, "line": self.line, "steps": self.steps })
    }
}

#[derive(Debug, Clone, PartialEq)]
enum Kind {
    Word,
    Text,
    Decorator,
    Other(char),
}

#[derive(Debug, Clone)]
struct Token {
    kind: Kind,
    text: String,
    row: usize,
    /// The first of its line of the script.
    leads: bool,
}

impl Token {
    fn is(&self, word: &str) -> bool {
        self.kind == Kind::Word && self.text == word
    }
}

/// Where text for a model ends: at a line with this word, or at this whole line.
#[derive(Clone, Copy)]
enum End {
    Word(&'static str),
    Line(&'static str),
}

/// The end of the text that begins after this statement, if one does.
fn text_after(statement: &[Token], line: &str) -> Option<End> {
    let (first, rest) = statement.split_first()?;
    if first.leads && line.starts_with("---") {
        return match line.strip_prefix("---cell ").map(str::trim_start) {
            Some(cell) => (!cell.starts_with("code")).then_some(End::Line(CELL_END)),
            None => (line == "---").then_some(End::Line("---")),
        };
    }
    let dotted = rest.first().is_some_and(|token| token.kind == Kind::Other('.'));
    let (_, end) = TEXT_BLOCKS.iter().find(|(word, _)| first.is(word) && !dotted)?;
    (!rest.iter().any(|token| token.is(end))).then_some(End::Word(end))
}

/// Statements, each as its tokens. A statement ends with its line, unless a
/// bracket is open, a string goes on, or the line ends with `\`. Text for a
/// model is left out with the line that ends it: a bracket in it opens nothing.
fn statements(script: &str) -> Vec<Vec<Token>> {
    let lines: Vec<&str> = script.lines().map(str::trim).collect();
    let line_of = |statement: &[Token]| statement.first().and_then(|first| lines.get(first.row)).copied().unwrap_or_default();
    let mut prose: Option<End> = None;
    let chars: Vec<char> = script.chars().collect();
    let mut out: Vec<Vec<Token>> = Vec::new();
    let mut now: Vec<Token> = Vec::new();
    let (mut i, mut row, mut open, mut leads) = (0usize, 0usize, 0usize, true);
    let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
    while i < chars.len() {
        let c = chars[i];
        match c {
            '\n' => {
                if let Some(end) = prose {
                    let ended = match end {
                        End::Word(word) => now.iter().any(|token| token.is(word)),
                        End::Line(line) => line_of(&now) == line,
                    };
                    if ended {
                        prose = None;
                    }
                    now.clear();
                } else if open == 0 && !now.is_empty() {
                    prose = text_after(&now, line_of(&now));
                    out.push(std::mem::take(&mut now));
                }
                i += 1;
                row += 1;
                leads = true;
                continue;
            }
            '\\' => {
                let mut next = i + 1;
                while next < chars.len() && matches!(chars[next], ' ' | '\t' | '\r') {
                    next += 1;
                }
                if chars.get(next) == Some(&'\n') {
                    row += 1;
                    i = next + 1;
                } else {
                    i += 1;
                }
                continue;
            }
            // `$a = 1; $b = 2`: only giving values stands several times on one line.
            ';' if prose.is_none() && open == 0 && now.first().is_some_and(|first| first.kind == Kind::Other('$') || ["set", "var", "const"].iter().any(|word| first.is(word))) => {
                out.push(std::mem::take(&mut now));
                i += 1;
                continue;
            }
            c if c.is_whitespace() => {
                i += 1;
                continue;
            }
            '#' => {
                while i < chars.len() && chars[i] != '\n' {
                    i += 1;
                }
                continue;
            }
            _ => {}
        }
        let (start, first) = (row, leads);
        leads = false;
        let (kind, text) = match c {
            '"' | '\'' | '`' => {
                let mut text = String::new();
                i += 1;
                while i < chars.len() && chars[i] != c {
                    if chars[i] == '\\' && i + 1 < chars.len() {
                        i += 1;
                        text.push(match chars[i] {
                            'n' => '\n',
                            't' => '\t',
                            'r' => '\r',
                            other => other,
                        });
                    } else {
                        text.push(chars[i]);
                    }
                    row += usize::from(chars[i] == '\n');
                    i += 1;
                }
                i += 1;
                (Kind::Text, text)
            }
            '@' => {
                let from = i;
                i += 1;
                while i < chars.len() && word(chars[i]) {
                    i += 1;
                }
                // `@author/module` is a name, `@title` a decorator.
                let named = chars.get(i) == Some(&'/') && chars.get(i + 1).is_some_and(|c| c.is_ascii_alphabetic() || *c == '_');
                if named {
                    i += 1;
                    while i < chars.len() && (word(chars[i]) || chars[i] == '-') {
                        i += 1;
                    }
                }
                (if named { Kind::Word } else { Kind::Decorator }, chars[from..i].iter().collect())
            }
            c if word(c) => {
                let from = i;
                while i < chars.len() && word(chars[i]) {
                    i += 1;
                }
                (Kind::Word, chars[from..i].iter().collect())
            }
            '$' => {
                i += 1;
                let from = i;
                while i < chars.len() && word(chars[i]) {
                    i += 1;
                }
                (Kind::Other('$'), chars[from..i].iter().collect())
            }
            other => {
                i += 1;
                (Kind::Other(other), String::new())
            }
        };
        match kind {
            Kind::Other('(' | '[' | '{') if prose.is_none() => open += 1,
            Kind::Other(')' | ']' | '}') => open = open.saturating_sub(1),
            _ => {}
        }
        // A bracket nobody closed must not hide the functions and events below it.
        if open > 0 && first {
            let next = chars[i..].iter().find(|c| !matches!(c, ' ' | '\t')).copied().unwrap_or('\n');
            let header = match text.as_str() {
                "def" | "define" => next.is_ascii_alphabetic() || next == '_',
                "on" => matches!(next, '"' | '\'' | '`'),
                "enddef" | "endon" => matches!(next, '\n' | '\r' | '#'),
                _ => false,
            };
            if kind == Kind::Word && header {
                open = 0;
                out.push(std::mem::take(&mut now));
            }
        }
        now.push(Token { kind, text, row: start, leads: first });
    }
    if prose.is_none() && !now.is_empty() {
        out.push(now);
    }
    out
}

/// Blocks whose inside is text for a model, not steps.
const TEXT_BLOCKS: [(&str, &str); 3] = [("think", "endthink"), ("remember", "endremember"), ("unremember", "endunremember")];

struct Block {
    end: &'static str,
    /// The place of its part, for a function or an event.
    part: Option<usize>,
    /// Whether the page counts the steps inside: its parser leaves out what is
    /// in `while`, after `catch` and `with`.
    counted: bool,
}

pub fn outline(script: &str) -> Vec<Part> {
    let lines: Vec<&str> = script.lines().map(str::trim).collect();
    let mut parts = vec![Part { kind: "main", name: "main".to_owned(), line: 1, steps: 0 }];
    let mut steps = 0;
    let mut open: Vec<Block> = Vec::new();

    for statement in statements(script) {
        let (first, rest) = (&statement[0], &statement[1..]);
        let line = lines.get(first.row).copied().unwrap_or_default();
        if first.leads && line.starts_with("---") {
            if line == CELL_END {
                open.pop_if(|block| block.end == CELL_END);
                continue;
            }
            steps += 1;
            if line.strip_prefix("---cell ").is_some_and(|cell| cell.trim_start().starts_with("code")) {
                open.push(Block { end: CELL_END, part: None, counted: true });
            }
            continue;
        }
        // A decorator stands on its own line, with its words.
        if first.kind == Kind::Decorator {
            continue;
        }
        let dotted = matches!(rest.first().map(|token| &token.kind), Some(Kind::Other('.')));
        let head = if first.kind == Kind::Word && !dotted { first.text.as_str() } else { "" };
        if open.last().is_some_and(|block| block.end == head) {
            if let Some(part) = open.pop().and_then(|block| block.part) {
                parts[part].steps = steps - parts[part].steps;
            }
            continue;
        }
        if matches!(head, "else" | "elseif") {
            continue;
        }
        if head == "catch" {
            if let Some(block) = open.last_mut().filter(|block| block.end == "enddo") {
                block.counted = false;
                continue;
            }
        }
        if open.iter().all(|block| block.counted) {
            steps += 1;
        }
        let opened = match head {
            "for" => Some(("endfor", true)),
            "while" => Some(("endwhile", false)),
            "do" => Some(("enddo", true)),
            "together" => Some(("endtogether", true)),
            // `if … then log 1` is one line; `if … then` alone opens a block.
            "if" => {
                let inline = rest.iter().position(|token| token.is("then")).is_some_and(|at| at + 1 < rest.len());
                (!inline).then_some(("endif", true))
            }
            // Inside another block these are commands, for the page and its parser.
            "def" | "define" | "on" if open.is_empty() => {
                let Some(name) = rest.first().filter(|name| name.kind == if head == "on" { Kind::Text } else { Kind::Word }) else { continue };
                // Until the block closes, `steps` holds the count it began at.
                parts.push(Part { kind: if head == "on" { "event" } else { "function" }, name: name.text.clone(), line: first.row + 1, steps });
                open.push(Block { end: if head == "on" { "endon" } else { "enddef" }, part: Some(parts.len() - 1), counted: true });
                None
            }
            _ if first.kind == Kind::Word && opens_with(rest) => Some(("endwith", false)),
            _ => None,
        };
        if let Some((end, counted)) = opened {
            open.push(Block { end, part: None, counted });
        }
    }
    // A block nobody closed goes to the end.
    for part in open.into_iter().filter_map(|block| block.part) {
        parts[part].steps = steps - parts[part].steps;
    }
    parts[0].steps = steps;
    parts
}

const CELL_END: &str = "---end---";

/// `array.each $list with $item, $index`: a block follows.
fn opens_with(tokens: &[Token]) -> bool {
    let Some(at) = tokens.iter().rposition(|token| token.is("with")) else { return false };
    tokens[at + 1..].iter().all(|token| matches!(token.kind, Kind::Other('$' | ',')) || token.is("into") || token.is("as"))
}
