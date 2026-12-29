//! How far a value reaches: `5`, `$order.total`, `[1, 2]`, `($a > 1) or not $c`,
//! `math.add($a, 1)`.
//!
//! This is `page/canvas/model/expr.ts` once more, under the same names. The
//! outline needs no value, only whether something is one and where it ends:
//! a block whose first line is not understood is one step for the page, with
//! all that stands in it.

use crate::pieces::{is_keyword, Kind, Piece};

/// Nobody writes deeper or longer than this. Such a line stays text.
const DEEPEST: usize = 120;
const LONGEST: usize = 300;

/// A reading place in a list of pieces.
#[derive(Clone)]
pub struct Cursor<'a> {
    pub text: &'a str,
    pub pieces: &'a [Piece<'a>],
    pub at: usize,
    /// The first piece that does not belong to this statement or value.
    pub end: usize,
    /// How many brackets are open here. In a bracket line breaks and comments do not count.
    pub inside: usize,
    /// How deep values stand in each other.
    pub deep: usize,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Form {
    Call { brackets: bool },
    List,
    Other,
}

/// A value: its form, and where it ends in the text.
#[derive(Clone, Copy)]
pub struct Value {
    pub form: Form,
    to: usize,
}

const fn other(to: usize) -> Value {
    Value { form: Form::Other, to }
}

/// The keys a name may have where it gets a value: `set` and `default` can work one out, `into` takes
/// one that is written down, `$row["First name"]`.
#[derive(Clone, Copy, PartialEq)]
pub enum Keys {
    Plain,
    Written,
    Any,
}

impl<'a> Cursor<'a> {
    pub fn new(text: &'a str, pieces: &'a [Piece<'a>], at: usize, end: usize) -> Self {
        Cursor { text, pieces, at, end, inside: 0, deep: 0 }
    }

    /// The piece at this place, when it still belongs to the statement.
    pub fn get(&self, at: usize) -> Option<&'a Piece<'a>> {
        self.pieces[..self.end].get(at)
    }

    pub fn now(&self) -> Option<&'a Piece<'a>> {
        self.get(self.at)
    }

    /// The other half of a bracket, when that belongs to the statement, too.
    pub fn mate(&self, open: &Piece) -> Option<usize> {
        open.mate.filter(|&mate| mate < self.end)
    }

    /// The next piece. In a bracket it steps over line breaks and comments.
    pub fn peek(&mut self) -> Option<&'a Piece<'a>> {
        while self.inside > 0 && self.now().is_some_and(|piece| matches!(piece.kind, Kind::Line | Kind::Comment)) {
            self.at += 1;
        }
        self.now()
    }

    pub fn take_sign(&mut self, sign: &str) -> bool {
        let there = self.peek().is_some_and(|piece| piece.is_sign(sign));
        self.at += usize::from(there);
        there
    }

    /// This word, and not the name of a value, `into=5`.
    pub fn is_word(&self, word: &str) -> bool {
        self.now().is_some_and(|piece| piece.kind == Kind::Word && piece.word == word) && !self.get(self.at + 1).is_some_and(|next| next.is_sign("="))
    }

    /// One value from here on. The cursor then stands behind it.
    pub fn read_expr(&mut self) -> Option<Value> {
        self.binary(1)
    }

    fn binary(&mut self, loosest: usize) -> Option<Value> {
        let mut left = self.unary()?;
        for _ in 0..LONGEST {
            let level = self.peek().map_or(0, level_of);
            if level < loosest || level == 0 {
                return Some(left);
            }
            self.at += 1;
            left = other(self.binary(level + 1)?.to);
        }
        None
    }

    fn unary(&mut self) -> Option<Value> {
        let piece = self.peek()?;
        if self.deep >= DEEPEST {
            return None;
        }
        self.deep += 1;
        let value = if piece.is_sign("-") || (piece.kind == Kind::Word && piece.word == "not") {
            self.at += 1;
            self.unary().map(|inner| other(inner.to))
        } else {
            self.primary()
        };
        self.deep -= 1;
        value
    }

    /// A value without signs around it.
    fn primary(&mut self) -> Option<Value> {
        let piece = self.peek()?;
        let value = match piece.kind {
            Kind::Number => {
                self.at += 1;
                Some(other(piece.to))
            }
            Kind::Text if piece.closed => {
                self.at += 1;
                Some(other(piece.to))
            }
            Kind::Name => self.read_name().map(other),
            Kind::Word => self.word(piece),
            Kind::Sign => self.bracket(piece),
            _ => None,
        };
        self.with_path(value?)
    }

    fn bracket(&mut self, open: &Piece) -> Option<Value> {
        let mate = self.mate(open)?;
        let value = Value { form: if open.word == "[" { Form::List } else { Form::Other }, to: self.pieces[mate].to };
        if open.word != "$(" {
            self.at += 1;
            self.inside += 1;
            let read = match open.word {
                "(" => self.read_expr().is_some(),
                "[" => self.list(),
                _ => self.object(),
            };
            // Everything between the brackets has to be read, else nothing is.
            let whole = read && self.peek().is_some() && self.at == mate;
            self.inside -= 1;
            if !whole {
                return None;
            }
        }
        self.at = mate + 1;
        Some(value)
    }

    fn closes(&mut self, sign: &str) -> bool {
        self.peek().is_none_or(|piece| piece.is_sign(sign))
    }

    fn list(&mut self) -> bool {
        while !self.closes("]") {
            if self.read_expr().is_none() {
                return false;
            }
            if !self.take_sign(",") {
                break;
            }
        }
        true
    }

    fn object(&mut self) -> bool {
        while !self.closes("}") {
            let Some(key) = self.now() else { return false };
            match (key.kind, key.mate) {
                // `{[$name]: 1}`: the key is worked out when it runs.
                (Kind::Sign, Some(mate)) if key.word == "[" => {
                    if !self.holds_value(mate) {
                        return false;
                    }
                    self.at = mate;
                }
                (Kind::Text, _) if key.closed => {}
                (Kind::Word | Kind::Number, _) => {}
                _ => return false,
            }
            self.at += 1;
            if !self.take_sign(":") || self.read_expr().is_none() {
                return false;
            }
            if !self.take_sign(",") {
                break;
            }
        }
        true
    }

    /// `$order.items[0].name`, `$a[$i + 1]`: where the name ends with all that stands behind it without a gap.
    fn read_name(&mut self) -> Option<usize> {
        let piece = self.now()?;
        self.at += 1;
        self.path_end(piece.to)
    }

    /// Steps over `[…]` and `.word` as long as they touch. `None` when a bracket holds no value.
    fn path_end(&mut self, mut end: usize) -> Option<usize> {
        while let Some(piece) = self.now().filter(|piece| piece.kind == Kind::Sign && piece.from == end) {
            if piece.word == "[" {
                let mate = self.mate(piece).filter(|&mate| self.is_index(mate))?;
                end = self.pieces[mate].to;
                self.at = mate + 1;
            } else if let Some(next) = self.get(self.at + 1).filter(|next| piece.word == "." && matches!(next.kind, Kind::Word | Kind::Number) && next.from == piece.to) {
                end = next.to;
                self.at += 2;
            } else {
                break;
            }
        }
        Some(end)
    }

    /// Whether exactly one value stands in the bracket the cursor is at.
    fn holds_value(&self, mate: usize) -> bool {
        if self.deep >= DEEPEST {
            return false;
        }
        let mut inner = Cursor { at: self.at + 1, end: mate, inside: 1, deep: self.deep + 1, ..self.clone() };
        inner.read_expr().is_some() && inner.peek().is_none()
    }

    fn is_index(&self, mate: usize) -> bool {
        // The language takes any text without blanks and signs as the name of a field: `$a[to]`.
        let raw = &self.text[self.pieces[self.at].to..self.pieces[mate].from];
        self.holds_value(mate) || !(raw.is_empty() || raw.contains(['-', '+', '*', '/', '%', ' ', '\n']))
    }

    /// `f(1).name`, `[1, 2][0]`, `$order .total`. After a gap only a point goes on with the value; `$a [0]` are two values.
    fn with_path(&mut self, value: Value) -> Option<Value> {
        let mut end = value.to;
        loop {
            let from = end;
            end = self.path_end(end)?;
            let field = self.now().filter(|point| point.is_sign(".")).and_then(|point| self.get(self.at + 1).filter(|field| field.kind == Kind::Word && field.from == point.to));
            if let Some(field) = field {
                end = field.to;
                self.at += 2;
            } else if end == from {
                break;
            }
        }
        if end == value.to {
            return Some(value);
        }
        // A call without brackets has no end of its own that a point could stand behind: `a.b.c` is nothing.
        (value.form != Form::Call { brackets: false }).then_some(other(end))
    }

    /// `math.add`, `makeInvoice`, `@author/module.step`: where it ends. The cursor then stands behind it.
    pub fn read_call_name(&mut self) -> Option<usize> {
        let piece = self.now().filter(|piece| piece.kind == Kind::Word)?;
        let field = self.get(self.at + 1).filter(|dot| dot.is_sign(".") && dot.from == piece.to).and_then(|dot| self.get(self.at + 2).filter(|field| field.kind == Kind::Word && field.from == dot.to));
        if field.is_none() && is_keyword(piece.word) {
            return None;
        }
        self.at += if field.is_some() { 3 } else { 1 };
        Some(field.unwrap_or(piece).to)
    }

    fn word(&mut self, piece: &Piece) -> Option<Value> {
        let dotted = self.get(self.at + 1).is_some_and(|dot| dot.is_sign(".") && dot.from == piece.to);
        if !dotted && matches!(piece.word, "true" | "false" | "null") {
            self.at += 1;
            return Some(other(piece.to));
        }
        let mut end = self.read_call_name()?;
        if let Some(open) = self.now().filter(|open| open.is_sign("(") && open.from == end) {
            let mate = self.mate(open)?;
            self.at += 1;
            self.inside += 1;
            while !self.closes(")") && self.read_expr().is_some() {
                self.take_sign(","); // the language can do without it
            }
            let whole = self.peek().is_some() && self.at == mate;
            self.inside -= 1;
            if !whole {
                return None;
            }
            self.at = mate + 1;
            return Some(Value { form: Form::Call { brackets: true }, to: self.pieces[mate].to });
        }
        // Without brackets it takes every value that follows on the line, up to a sign or a word of the language.
        if self.deep >= DEEPEST {
            return None;
        }
        self.deep += 1;
        while self.now().is_some_and(begins_argument) {
            end = self.primary()?.to;
        }
        self.deep -= 1;
        Some(Value { form: Form::Call { brackets: false }, to: end })
    }

    /// A name that gets a value: `$tax`, `$order.total`, `$list[0]`.
    pub fn read_target(&mut self, keys: Keys) -> bool {
        let Some(piece) = self.now().filter(|piece| piece.kind == Kind::Name) else { return false };
        let Some(end) = self.read_name() else { return false };
        let path = &self.text[piece.from..end];
        let path = &path[path.find(['.', '[']).unwrap_or(path.len())..];
        keys == Keys::Any || !path.contains(SIGNS) || (keys == Keys::Written && has_written_keys(path))
    }
}

/// From the loosest to the tightest; 0 for what is no sign between two values.
fn level_of(piece: &Piece) -> usize {
    match (piece.kind, piece.word) {
        (Kind::Word, "or") | (Kind::Sign, "||") => 1,
        (Kind::Word, "and") | (Kind::Sign, "&&") => 2,
        (Kind::Sign, "==" | "!=") => 3,
        (Kind::Sign, "<" | "<=" | ">" | ">=") => 4,
        (Kind::Sign, "+" | "-") => 5,
        (Kind::Sign, "*" | "/" | "%") => 6,
        _ => 0,
    }
}

fn begins_argument(piece: &Piece) -> bool {
    match piece.kind {
        Kind::Number | Kind::Text | Kind::Name => true,
        Kind::Word => !is_keyword(piece.word),
        Kind::Sign => matches!(piece.word, "(" | "[" | "{" | "$("),
        _ => false,
    }
}

/// With one of these in a key it is worked out, and not everywhere can that be done.
const SIGNS: [char; 6] = ['-', '+', '*', '/', '%', ' '];

/// `["First name"]`, `[ 0 ]`, `["a b"].total`: the first key has a blank or a sign in it, and every key is written down.
fn has_written_keys(path: &str) -> bool {
    path.starts_with('[') && path.split(']').next().is_some_and(|first| first.contains(SIGNS)) && {
        let mut rest = path;
        while let Some(next) = after_key(rest) {
            rest = next;
        }
        rest.is_empty()
    }
}

/// Behind the key this path begins with: a text, a number, or a word after a point.
fn after_key(path: &str) -> Option<&str> {
    let is_digit = |c: char| c.is_ascii_digit();
    if let Some(field) = path.strip_prefix('.') {
        let rest = field.trim_start_matches(|c: char| c.is_ascii_alphanumeric() || c == '_');
        return (rest.len() < field.len() && !field.starts_with(is_digit)).then_some(rest);
    }
    let key = path.strip_prefix('[')?.trim_start_matches(' ');
    let rest = match key.chars().next()? {
        quote @ ('"' | '\'') => key[1..].split_once(quote)?.1,
        _ => {
            let number = key.strip_prefix('-').unwrap_or(key);
            let rest = number.trim_start_matches(is_digit);
            if rest.len() == number.len() {
                return None;
            }
            rest.strip_prefix('.').map(|part| (part, part.trim_start_matches(is_digit))).filter(|(part, rest)| rest.len() < part.len()).map_or(rest, |(_, rest)| rest)
        }
    };
    rest.trim_start_matches(' ').strip_prefix(']')
}
