//! The rows of a script, and which `endif` closes which `if`.
//!
//! These are the first two passes of `page/canvas/model/read.ts` once more,
//! under the same names: `rows_of` and `match_blocks`. The problems that the
//! page reports on the way are left out; what stays open or closes nothing is
//! dealt with in the same way.

use crate::pieces::{Kind, Piece};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum RowKind {
    Empty,
    Comment,
    Mark,
    Step,
}

/// A line, or several when a bracket, a text or a backslash carries the statement on.
#[derive(Debug, Clone, Copy)]
pub struct Row<'a> {
    pub kind: RowKind,
    /// The white space it begins with.
    pub indent: &'a str,
    /// Its pieces: from `first` up to, but not with, `last`. The comment at the end is not one of them.
    pub first: usize,
    pub last: usize,
    /// The nearest row below it that is not empty.
    below: Option<usize>,
}

/// `iftrue log 1`, `iffalse log 1`: an "if" about the last value. The step may stand on the next line.
pub fn is_short(word: &str) -> bool {
    matches!(word, "iftrue" | "iffalse")
}

/// Behind the last piece of the row that begins here.
fn row_end(pieces: &[Piece], mut at: usize) -> usize {
    loop {
        let mut end = at;
        while end < pieces.len() && pieces[end].kind != Kind::Line {
            end = pieces[end].end(end) + 1;
        }
        if end != at + 1 || !is_short(pieces[at].word) {
            return end;
        }
        let next = skip_lines(pieces, end, pieces.len());
        let lead = lead_of(pieces, next, pieces.len());
        if !pieces.get(next).is_some_and(|piece| matches!(piece.kind, Kind::Word | Kind::Name)) || opener_of(lead).is_some() || matches!(lead, "else" | "elseif") {
            return end;
        }
        at = next;
    }
}

pub fn skip_lines(pieces: &[Piece], mut at: usize, last: usize) -> usize {
    while at < last && pieces[at].kind == Kind::Line {
        at += 1;
    }
    at
}

pub fn rows_of<'a>(text: &'a str, pieces: &[Piece]) -> Vec<Row<'a>> {
    let mut rows: Vec<Row> = Vec::new();
    let (mut at, mut from) = (0, 0);
    while from < text.len() {
        let first = at;
        at = row_end(pieces, first);
        let rest = &text[from..];
        let indent = &rest[..rest.len() - rest.trim_start_matches([' ', '\t']).len()];
        let kind = match pieces[first..at].first().map(|piece| piece.kind) {
            None => RowKind::Empty,
            Some(Kind::Comment) => RowKind::Comment,
            Some(Kind::Mark) => RowKind::Mark,
            Some(_) => RowKind::Step,
        };
        let has_tail = kind != RowKind::Comment && at > first && pieces[at - 1].kind == Kind::Comment;
        rows.push(Row { kind, indent, first, last: at - usize::from(has_tail), below: None });
        from = pieces.get(at).map_or(text.len(), |line| line.to);
        at += 1;
    }
    let mut below = None;
    for (index, row) in rows.iter_mut().enumerate().rev() {
        row.below = below;
        if row.kind != RowKind::Empty {
            below = Some(index);
        }
    }
    rows
}

/// Words that open a block, with the word that closes it. `endrepeat` is no word of the language: the
/// loop is `repeat 3 with … endwith`. Many write it, though, so it is read.
const CLOSERS: &[(&str, &str)] = &[
    ("if", "endif"),
    ("for", "endfor"),
    ("while", "endwhile"),
    ("repeat", "endrepeat"),
    ("do", "enddo"),
    ("together", "endtogether"),
    ("def", "enddef"),
    ("on", "endon"),
    ("with", "endwith"),
    ("catch", "endcatch"),
    ("ask", "endask"),
    ("approve", "endapprove"),
    ("think", "endthink"),
    ("remember", "endremember"),
    ("unremember", "endunremember"),
];

fn closer_of(word: &str) -> Option<&'static (&'static str, &'static str)> {
    CLOSERS.iter().find(|(open, _)| *open == word)
}

fn opener_of(end: &str) -> Option<&'static str> {
    CLOSERS.iter().find(|(_, close)| *close == end).map(|(open, _)| *open)
}

/// These may stand alone on one line, without an end word. `repeat` is then an ordinary function.
fn may_stand_alone(word: &str) -> bool {
    matches!(word, "ask" | "approve" | "repeat" | "think" | "remember" | "unremember")
}

/// `else`, `elseif` or `catch` in a block.
#[derive(Debug, Clone, Copy)]
pub struct Way {
    pub row: usize,
    /// The piece with the word.
    pub at: usize,
    /// The first piece of a step on the same line, `else log 1`.
    pub step: Option<usize>,
}

#[derive(Debug, Clone)]
pub struct Block {
    pub word: &'static str,
    pub row: usize,
    /// The first piece of its statement.
    pub at: usize,
    pub ways: Vec<Way>,
    /// The row with the end word; without an end, the first row that does not belong to it.
    pub end: usize,
    pub closed: bool,
    /// Something stands where no step of ours has a place, `enddo log 1`: the block is one step of text.
    pub odd: bool,
}

/// The word a statement begins with; "" for `do.this`, which is a function of a module.
pub fn lead_of<'a>(pieces: &[Piece<'a>], at: usize, last: usize) -> &'a str {
    let pieces = &pieces[..last];
    let Some(piece) = pieces.get(at).filter(|piece| piece.kind == Kind::Word) else { return "" };
    if pieces.get(at + 1).is_some_and(|next| next.is_sign(".") && next.from == piece.to) {
        return "";
    }
    piece.word
}

/// The next place of one of these words outside of brackets. `then="x"` and `.then` are no such words.
pub fn find_word(pieces: &[Piece], mut at: usize, last: usize, words: &[&str]) -> Option<usize> {
    while at < last {
        let piece = &pieces[at];
        let end = piece.end(at);
        if end > at {
            at = end;
        } else if piece.kind == Kind::Word && words.contains(&piece.word) {
            let is_name = at + 1 < last && pieces[at + 1].is_sign("=");
            let is_field = at > 0 && pieces[at - 1].is_sign(".") && pieces[at - 1].to == piece.from;
            if !is_name && !is_field {
                return Some(at);
            }
        }
        at += 1;
    }
    None
}

/// Which block a statement opens for the rows below it, if any, and whether it is an odd one.
fn opens(pieces: &[Piece], mut at: usize, last: usize) -> Option<(&'static str, bool)> {
    let mut lead = lead_of(pieces, at, last);
    let mut odd = false;
    // `if $a then …`, `iftrue …`: the rest of the line decides. A block in there is legal but has no place of its own.
    while lead == "if" || is_short(lead) {
        let then = if lead == "if" { find_word(pieces, at, last, &["then"]) } else { Some(skip_lines(pieces, at + 1, last) - 1) };
        let Some(then) = then.filter(|&then| then + 1 != last) else { break };
        at = then + 1;
        odd = true;
        lead = lead_of(pieces, at, last);
        if lead != "if" && !is_short(lead) && closer_of(lead).is_none() {
            if let Some(other) = find_word(pieces, at, last, &["else"]).filter(|&other| other + 1 < last) {
                at = other + 1;
                lead = lead_of(pieces, at, last);
            }
        }
    }
    let has_with = || find_word(pieces, at, last, &["with"]).is_some();
    let word = match lead {
        "define" => "def",
        "repeat" if has_with() => "with", // `repeat 3 with $i … endwith` ends like every "with"
        _ if closer_of(lead).is_some() => lead,
        _ if has_with() => "with",
        _ => return None,
    };
    let (word, end) = closer_of(word)?;
    // The inside of `think` is one piece already, so there is nothing to match.
    let is_whole = matches!(*word, "think" | "remember" | "unremember") || find_word(pieces, at, last, &[end]).is_some();
    (!is_whole).then_some((word, odd))
}

/// Every block of the script, by the first piece of its statement.
pub fn match_blocks(pieces: &[Piece], rows: &[Row]) -> BTreeMap<usize, Block> {
    let mut left: BTreeMap<&str, usize> = BTreeMap::new();
    for row in rows.iter().filter(|row| row.kind == RowKind::Step) {
        if let Some(opener) = opener_of(lead_of(pieces, row.first, row.last)) {
            *left.entry(opener).or_default() += 1;
        }
    }
    let mut matcher = Matcher { pieces, rows, stack: Vec::new(), count: BTreeMap::new(), left, done: BTreeMap::new() };
    for (index, row) in rows.iter().enumerate().filter(|(_, row)| row.kind == RowKind::Step) {
        matcher.take(index, row);
    }
    while !matcher.stack.is_empty() {
        matcher.cut_off(rows.len());
    }
    matcher.done
}

struct Matcher<'a> {
    pieces: &'a [Piece<'a>],
    rows: &'a [Row<'a>],
    /// The blocks that are open, the outermost first.
    stack: Vec<Block>,
    /// How many of each are open, and how many end words are still to come.
    count: BTreeMap<&'static str, usize>,
    left: BTreeMap<&'static str, usize>,
    done: BTreeMap<usize, Block>,
}

impl Matcher<'_> {
    fn take(&mut self, index: usize, row: &Row) {
        let lead = lead_of(self.pieces, row.first, row.last);
        if let Some(opener) = opener_of(lead) {
            self.close(index, row, opener);
        } else if matches!(lead, "else" | "elseif") {
            self.other_way(index, row, lead);
        } else if !(lead == "catch" && self.catches(index, row)) {
            if let Some((word, odd)) = opens(self.pieces, row.first, row.last) {
                self.push(index, row.first, word, odd);
            }
        }
    }

    fn open(&self, word: &str) -> usize {
        self.count.get(word).copied().unwrap_or(0)
    }

    fn push(&mut self, row: usize, at: usize, word: &'static str, odd: bool) {
        if may_stand_alone(word) && self.left.get(word).copied().unwrap_or(0) == 0 && !self.is_deeper(row) {
            return; // on one line, without an end word
        }
        self.stack.push(Block { word, row, at, ways: Vec::new(), end: self.rows.len(), closed: false, odd });
        *self.count.entry(word).or_default() += 1;
    }

    fn pop(&mut self) -> Option<Block> {
        let block = self.stack.pop()?;
        *self.count.entry(block.word).or_default() -= 1;
        Some(block)
    }

    /// Takes the last block off because something around it ends at `row`.
    fn cut_off(&mut self, mut row: usize) {
        let Some(mut block) = self.pop() else { return };
        if may_stand_alone(block.word) && !self.is_deeper(block.row) {
            return;
        }
        // Comments right above that row may speak of what follows, so they are left to the block around it.
        while row - 1 > block.row && matches!(self.rows[row - 1].kind, RowKind::Comment | RowKind::Empty) {
            row -= 1;
        }
        block.end = row;
        self.done.insert(block.at, block);
    }

    /// Whether the next row that is not empty begins further in: the body of a block, although its end is missing.
    fn is_deeper(&self, row: usize) -> bool {
        let Row { below, indent, .. } = self.rows[row];
        below.is_some_and(|below| self.rows[below].indent.len() > indent.len())
    }

    fn close(&mut self, index: usize, row: &Row, mut opener: &'static str) {
        *self.left.entry(opener).or_default() -= 1;
        // `repeat 3 with …`, the loop
        if opener == "repeat" && self.open(opener) == 0 && self.stack.last().is_some_and(|block| block.word == "with" && self.pieces[block.at].word == "repeat") {
            opener = "with";
        }
        if self.open(opener) == 0 {
            return; // it closes nothing
        }
        if may_stand_alone(opener) {
            self.prefer_same_indent(index, opener);
        }
        while self.stack.last().is_some_and(|block| block.word != opener) {
            self.cut_off(index);
        }
        if let Some(mut block) = self.pop() {
            block.end = index;
            block.closed = true;
            block.odd |= row.last > row.first + 1;
            self.done.insert(block.at, block);
        }
    }

    /// `ask` on one line may stand inside an `ask` block. The end word then belongs to the one it stands under.
    fn prefer_same_indent(&mut self, row: usize, word: &str) {
        let same = |block: &Block| block.word == word && self.rows[block.row].indent == self.rows[row].indent;
        let inner = self.stack.iter().rev().take(19).take_while(|block| may_stand_alone(block.word)).position(same);
        for _ in 0..inner.unwrap_or(0) {
            self.cut_off(row);
        }
    }

    fn other_way(&mut self, index: usize, row: &Row, lead: &str) {
        if self.open("if") == 0 {
            return; // it belongs to nothing
        }
        while self.stack.last().is_some_and(|block| block.word != "if") {
            self.cut_off(index);
        }
        let pieces = self.pieces;
        let Some(block) = self.stack.last_mut() else { return };
        if block.ways.last().is_some_and(|way| pieces[way.at].word == "else") {
            block.odd = true; // it comes after the last way
            return;
        }
        let step = if lead == "else" {
            Some(row.first + if lead_of(pieces, row.first + 1, row.last) == "then" { 2 } else { 1 })
        } else {
            find_word(pieces, row.first, row.last, &["then"]).map(|then| then + 1)
        };
        let step = step.filter(|&step| step < row.last);
        block.ways.push(Way { row: index, at: row.first, step });
        if let Some((step, (word, odd))) = step.and_then(|step| Some((step, opens(pieces, step, row.last)?))) {
            block.odd |= odd;
            self.push(index, step, word, odd);
        }
    }

    /// In a `do`, `catch` begins its second way. Everywhere else it is a block with an `endcatch`.
    fn catches(&mut self, index: usize, row: &Row) -> bool {
        if self.open("do") == 0 {
            return false;
        }
        let lone = self.stack.iter().rev().take(999).take_while(|block| may_stand_alone(block.word) && !self.is_deeper(block.row)).count();
        let Some(block) = self.stack.len().checked_sub(lone + 1).map(|top| &self.stack[top]) else { return false };
        if block.word != "do" || !block.ways.is_empty() || find_word(self.pieces, block.at, self.rows[block.row].last, &["catch"]).is_some() {
            return false;
        }
        for _ in 0..lone {
            self.cut_off(index);
        }
        if let Some(block) = self.stack.last_mut() {
            block.ways.push(Way { row: index, at: row.first, step: None });
        }
        true
    }
}
