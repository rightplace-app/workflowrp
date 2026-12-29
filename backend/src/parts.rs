//! The parts of a script: main, and each function (`def`) and event (`on`),
//! with the number of steps the page shows in it.
//!
//! A step means the same here as on the page's canvas, whose reader is
//! JavaScript. So its rules are written here once more: `pieces.rs`,
//! `values.rs`, `blocks.rs`, and in this file the last pass of
//! `page/canvas/model/read.ts`, `readList` and below, under the same names.
//! When a rule changes there, it has to change here. `outline-fixtures.json`
//! holds scripts with the page's answers, and both sides are tested against it.
//!
//! What the page does not understand is one step for it, with all that stands
//! in it, and so it is here. This does not tell whether a script is right.

use crate::blocks::{find_word, is_short, lead_of, match_blocks, rows_of, skip_lines, Block, Row, RowKind};
use crate::pieces::{is_keyword, pieces_of, Kind, Piece};
use crate::values::{Cursor, Form, Keys};
use serde_json::{json, Value};
use std::collections::BTreeMap;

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

/// Main first, then functions and events as they stand in the script. Main
/// counts the steps of the whole script, and a function or an event as one more.
pub fn outline(script: &str) -> Vec<Part> {
    let pieces = pieces_of(script);
    let rows = rows_of(script, &pieces);
    let blocks = match_blocks(&pieces, &rows);
    let mut reading = Reading { text: script, pieces: &pieces, rows: &rows, blocks: &blocks, deep: 0, found: BTreeMap::new() };
    let own = reading.read_list(0, rows.len(), false);

    let all = own + reading.found.values().map(|part| part.steps + 1).sum::<usize>();
    let mut parts = vec![Part { kind: "main", name: "main".to_owned(), line: 1, steps: all }];
    let (mut line, mut from) = (1, 0);
    for (at, part) in reading.found {
        line += script[from..at].matches('\n').count();
        from = at;
        parts.push(Part { line, ..part });
    }
    parts
}

/// Deeper than this a block is one step of text.
const DEEPEST: usize = 100;

struct Reading<'a> {
    text: &'a str,
    pieces: &'a [Piece<'a>],
    rows: &'a [Row<'a>],
    /// By the first piece of the statement.
    blocks: &'a BTreeMap<usize, Block>,
    /// How many blocks stand around this place.
    deep: usize,
    /// Functions and events by where they begin. Their lines are counted at the end.
    found: BTreeMap<usize, Part>,
}

impl<'a> Reading<'a> {
    /// How many steps stand in these rows, those inside other steps too. `lanes`: they are the rows of a `together`.
    fn read_list(&mut self, from: usize, to: usize, lanes: bool) -> usize {
        let (mut steps, mut marks, mut index) = (0, false, from);
        while index < to {
            let row = &self.rows[index];
            match row.kind {
                RowKind::Empty | RowKind::Comment => index += 1,
                RowKind::Mark => {
                    marks = true;
                    index += 1;
                }
                RowKind::Step => {
                    steps += self.read_item(row.first, index, row.last, lanes);
                    marks = false;
                    index = self.after_step(index, row.first);
                }
            }
        }
        steps + usize::from(marks) // `@` lines with nothing below them stay as they are, as one step
    }

    /// The first row that does not belong to the step any more.
    fn after_step(&self, row: usize, at: usize) -> usize {
        match self.blocks.get(&at) {
            None => row + 1,
            Some(block) if block.closed => block.end + 1,
            Some(block) => block.end.max(row + 1),
        }
    }

    /// The step whose first piece is `at`, counted with the steps in it. A function or an event is a part and no step.
    fn read_item(&mut self, at: usize, row: usize, stop: usize, lanes: bool) -> usize {
        let blocks = self.blocks;
        let Some(block) = blocks.get(&at) else { return self.inline_if(at, row, stop).unwrap_or(1) };
        if block.odd || self.deep >= DEEPEST {
            return 1;
        }
        self.deep += 1;
        let read = if matches!(block.word, "on" | "def") { self.read_part(block) } else { self.read_block(block, lanes) };
        self.deep -= 1;
        read.unwrap_or(1)
    }

    /// Where the rows inside a block end.
    fn body_end(block: &Block) -> usize {
        block.end.max(block.row + 1)
    }

    fn read_block(&mut self, block: &Block, lanes: bool) -> Option<usize> {
        let is_plain_do = self.open(block)?;
        if !self.fits(block) {
            return None;
        }
        // The page shows a `do` of a `together` as a way through it and not as a step.
        let own = usize::from(!(lanes && is_plain_do));
        if block.word == "together" {
            return Some(own + self.read_list(block.row + 1, Self::body_end(block), true));
        }
        let first = block.ways.first().map_or(Self::body_end(block), |way| way.row);
        let mut steps = own + self.read_list(block.row + 1, first, false);
        for (index, way) in block.ways.iter().enumerate() {
            let next = block.ways.get(index + 1).map_or(block.end, |next| next.row);
            steps += match way.step {
                Some(step) => self.read_item(step, way.row, self.rows[way.row].last, false),
                None => self.read_list(way.row + 1, next.max(way.row + 1), false),
            };
        }
        Some(steps)
    }

    /// A step beside `else` is the only step of that way. With more steps below there is no place for it.
    fn fits(&self, block: &Block) -> bool {
        block.ways.iter().enumerate().all(|(index, way)| {
            // `catch` without a name is allowed, `catch $e log 1` has no place here
            let more = &self.pieces[way.at + 1..self.rows[way.row].last];
            if self.pieces[way.at].word == "catch" && !matches!(more, [] | [Piece { kind: Kind::Name, .. }]) {
                return false;
            }
            let Some(step) = way.step else { return true };
            let to = block.ways.get(index + 1).map_or(block.end, |next| self.note_above(way.row, next.row));
            (self.after_step(way.row, step)..to).all(|row| self.rows[row].kind == RowKind::Empty)
        })
    }

    /// The first row of the comment right above `else`, as far out as `else` while the steps above stand
    /// further in: it speaks of the way below. Without one, the row of the `else`.
    fn note_above(&self, head: usize, row: usize) -> usize {
        let is_comment = |at: usize| self.rows[at].kind == RowKind::Comment;
        let mut first = row;
        while first - 1 > head && is_comment(first - 1) && self.rows[first - 1].indent == self.rows[row].indent {
            first -= 1;
        }
        if is_comment(first - 1) {
            return row;
        }
        let step = (head + 1..first).find(|&at| !matches!(self.rows[at].kind, RowKind::Empty | RowKind::Comment));
        if step.is_some_and(|step| self.rows[step].indent.len() <= self.rows[row].indent.len()) {
            return row;
        }
        first
    }

    fn cursor(&self, at: usize, end: usize) -> Cursor<'a> {
        Cursor::new(self.text, self.pieces, at, end)
    }

    /// Reads the line that opens a block. `None` when its form is not known: then the whole block is
    /// text. The answer is whether it is a `do` that a `together` shows as a way.
    fn open(&self, block: &Block) -> Option<bool> {
        let last = self.rows[block.row].last;
        let at = block.at + 1;
        let known = match block.word {
            "if" | "while" | "repeat" => true,
            "together" => at == last,
            "for" => self.opens_for(at, last),
            "do" => {
                let title = self.pieces[at..last].first().is_some_and(|piece| piece.kind == Kind::Text && piece.closed);
                let has_fault = self.names_and_into(at + usize::from(title), last)?;
                return Some(!title && !has_fault && block.ways.is_empty());
            }
            "catch" => {
                let mut c = self.cursor(at, last);
                c.read_target(Keys::Plain) && c.at == last
            }
            "ask" | "approve" => self.is_question(block.at, last),
            "with" => {
                let with = find_word(self.pieces, block.at, last, &["with"])?;
                self.is_call(block.at, with) && self.names_and_into(with + 1, last) == Some(false)
            }
            _ => false,
        };
        known.then_some(false)
    }

    /// `for $order in $orders key $i`, `for $i from 1 to 10 by 2`
    fn opens_for(&self, at: usize, last: usize) -> bool {
        let mut c = self.cursor(at, last);
        if !c.read_target(Keys::Plain) || c.at >= last {
            return false;
        }
        let word = c.at;
        let mut end = last;
        if let Some(key) = find_word(self.pieces, word + 1, last, &["key"]) {
            let mut rest = self.cursor(key + 1, last);
            if !rest.read_target(Keys::Plain) || rest.at != last {
                return false;
            }
            end = key;
        }
        let word_is = |name: &str| self.pieces[word].kind == Kind::Word && self.pieces[word].word == name;
        word_is("in") || (word_is("from") && find_word(self.pieces, word + 1, end, &["to"]).is_some())
    }

    /// `$a $b into $x`, each part only if it is there, or `catch $e` alone. The answer is whether it is the `catch`.
    fn names_and_into(&self, at: usize, last: usize) -> Option<bool> {
        let mut c = self.cursor(at, self.last_plain(at, last));
        let is_fault = c.is_word("catch");
        if is_fault {
            c.at += 1;
            c.read_target(Keys::Plain).then_some(())?;
        } else {
            while c.at < c.end && !c.is_word("into") {
                c.read_target(Keys::Plain).then_some(())?;
            }
            if c.at < c.end {
                c.at += 1;
                c.read_target(Keys::Written).then_some(())?;
            }
        }
        (c.at == c.end).then_some(is_fault)
    }

    /// An `as` at the end of `do $a as` or `def f $a as` says nothing; it only leads over to the steps.
    fn last_plain(&self, at: usize, last: usize) -> usize {
        let has_as = last > at && self.pieces[last - 1].kind == Kind::Word && self.pieces[last - 1].word == "as";
        last - usize::from(has_as)
    }

    /// `if $a then log 1 else log 2`, `iftrue log 1`: one line, a step for each way.
    fn inline_if(&mut self, at: usize, row: usize, stop: usize) -> Option<usize> {
        let form = lead_of(self.pieces, at, stop);
        let short = is_short(form);
        if (form != "if" && !short) || self.deep >= DEEPEST || find_word(self.pieces, at, stop, &["endif"]).is_some() {
            return None;
        }
        let then = if short { at } else { find_word(self.pieces, at, stop, &["then"])? };
        if then + 1 >= stop {
            return None;
        }
        let other = if short { None } else { self.else_of(then + 1, stop) };
        if other.is_some_and(|other| other == then + 1 || other == stop - 1) {
            return None;
        }
        self.deep += 1;
        let mut steps = 1;
        for (word, end) in [(Some(then), other.unwrap_or(stop)), (other, stop)] {
            if let Some(word) = word {
                steps += self.read_item(skip_lines(self.pieces, word + 1, end), row, end, false);
            }
        }
        self.deep -= 1;
        Some(steps)
    }

    /// The `else` of this one-line `if`; one that stands inside belongs to the inner `if`.
    fn else_of(&self, at: usize, stop: usize) -> Option<usize> {
        let (mut inner, mut from) = (0usize, at);
        loop {
            let next = find_word(self.pieces, from, stop, &["if", "else"])?;
            if self.pieces[next].word == "if" {
                inner += 1;
            } else if inner == 0 {
                return Some(next);
            } else {
                inner -= 1;
            }
            from = next + 1;
        }
    }

    /// `def makeInvoice $order $number`, `on "order.paid"`: a part of its own.
    fn read_part(&mut self, block: &Block) -> Option<usize> {
        let last = self.rows[block.row].last;
        let is_event = block.word == "on";
        let mut c = self.cursor(block.at + 1, if is_event { last } else { self.last_plain(block.at + 1, last) });
        let piece = c.now()?;
        let name = if is_event {
            self.event_name(&c)?
        } else if piece.kind == Kind::Word && !piece.word.starts_with('@') {
            self.text[piece.from..piece.to].to_owned()
        } else {
            return None;
        };
        c.at += 1;
        while !is_event && c.at < c.end {
            c.read_target(Keys::Plain).then_some(())?;
        }
        if c.at != c.end {
            return None;
        }
        let steps = self.read_list(block.row + 1, Self::body_end(block), false);
        let kind = if is_event { "event" } else { "function" };
        // The page calls an event without a name so.
        let name = if name.is_empty() { kind.to_owned() } else { name };
        self.found.insert(self.pieces[block.at].from, Part { kind, name, line: 0, steps });
        Some(0)
    }

    fn event_name(&self, c: &Cursor) -> Option<String> {
        let piece = c.now()?;
        if piece.kind == Kind::Text && piece.closed {
            return Some(unquoted(&self.text[piece.from..piece.to]));
        }
        // Without quotes it is one word: of `on user.login` the language takes only `user`.
        let is_name = piece.kind == Kind::Word && !is_keyword(piece.word) && !lead_of(self.pieces, c.at, c.end).is_empty();
        is_name.then(|| self.text[piece.from..piece.to].to_owned())
    }

    /* ---------------------------------------- statements that open a block */

    /// `ask "Which one?" ["a", "b"] "a" into $answer`, `approve "Send it?" "3 invoices"`.
    fn is_question(&self, at: usize, end: usize) -> bool {
        let mut c = self.cursor(at + 1, end);
        let is_approval = self.pieces[at].word == "approve";
        let (mut has_result, mut has_list, mut has_more) = (false, false, false);
        if c.read_expr().is_none() {
            return false;
        }
        while c.at < c.end {
            if !has_result && c.is_word("into") {
                c.at += 1;
                has_result = c.read_target(Keys::Plain);
                if !has_result {
                    return false;
                }
                continue;
            }
            let Some(value) = c.read_expr() else { return false };
            let seen = if !is_approval && value.form == Form::List { &mut has_list } else { &mut has_more };
            if std::mem::replace(seen, true) {
                return false;
            }
        }
        true
    }

    /// Whether this is a call, `math.add $a 1`, also one whose result gets a name in front, `$x = …` or `set $x as …`.
    fn is_call(&self, at: usize, end: usize) -> bool {
        let mut c = self.cursor(at, end);
        let Some(piece) = c.now() else { return false };
        let lead = lead_of(self.pieces, at, end);
        let is_call = match (piece.kind, lead) {
            (Kind::Word, "set") => {
                c.at += 1;
                if !c.read_target(Keys::Any) {
                    return false;
                }
                if c.now().is_some_and(|sign| sign.is_sign("=") || (sign.kind == Kind::Word && matches!(sign.word, "as" | "to"))) {
                    c.at += 1;
                }
                gives_call(&mut c, true)
            }
            (Kind::Name, _) => c.read_target(Keys::Plain) && c.take_sign("=") && gives_call(&mut c, false),
            (Kind::Word, "true" | "false" | "null") => false,
            (Kind::Word, _) if lead.is_empty() || lead == "key" || !is_keyword(lead) => calling(&mut c).is_some(),
            _ => false,
        };
        is_call && c.at == c.end
    }
}

/// Whether the value that a name gets is a call and nothing else. `fallback`: a second value may follow, and then it is none.
fn gives_call(c: &mut Cursor, fallback: bool) -> bool {
    let start = c.at;
    if let Some(value) = c.read_expr() {
        if c.at == c.end {
            return matches!(value.form, Form::Call { .. });
        }
        if fallback && c.read_expr().is_some() && c.at == c.end {
            return false;
        }
    }
    // Values with names, `$x = http.get(url="…")`, have a place only in a statement.
    c.at = start;
    c.now().is_some_and(|piece| piece.kind == Kind::Word) && calling(c) == Some(false)
}

/// `log "a" $b`, `math.add($a, 1) into $x`, `http.get url="…"`. The answer is whether its result has a name.
fn calling(c: &mut Cursor) -> Option<bool> {
    if lead_of(c.pieces, c.at, c.end) == "key" {
        c.at += 1;
    } else {
        c.read_call_name()?;
    }
    let mate = c.now().filter(|open| open.is_sign("(")).and_then(|open| c.mate(open));
    if let Some(mate) = mate {
        c.at += 1;
        c.inside += 1;
        while !(c.peek().is_some() && c.at == mate) {
            argument(c).then_some(())?;
            c.take_sign(",");
        }
        c.inside -= 1;
        c.at = mate + 1;
    } else {
        while c.at < c.end && !c.is_word("into") && !c.is_word("with") {
            argument(c).then_some(())?;
            if c.take_sign(",") && c.at == c.end {
                return None; // some write a comma between the values here, too
            }
        }
    }
    let has_result = c.is_word("into");
    if has_result {
        c.at += 1;
        c.read_target(Keys::Written).then_some(())?;
    }
    Some(has_result)
}

/// One value of a call, with or without a name: `5`, `url="…"`, `$n=…`.
fn argument(c: &mut Cursor) -> bool {
    let Some(piece) = c.peek() else { return false };
    if matches!(piece.kind, Kind::Word | Kind::Name) && c.get(c.at + 1).is_some_and(|next| next.is_sign("=")) {
        if piece.kind == Kind::Name && piece.to == piece.from + 1 {
            return false; // `$=5`
        }
        c.at += 2;
    }
    c.read_expr().is_some()
}

/// The text without its quotes. In a `…` text `\$` and `\(` stay, because there `$` means a name.
fn unquoted(text: &str) -> String {
    let is_template = text.starts_with('`');
    let mut out = String::new();
    let mut chars = text[1..text.len() - 1].chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some('r') => out.push('\r'),
            Some(letter @ ('$' | '(' | ')')) if is_template => out.extend(['\\', letter]),
            Some(letter) => out.push(letter),
            None => {}
        }
    }
    out
}
