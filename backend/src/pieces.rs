//! Cuts a script into its smallest pieces: words, names, numbers, texts, signs,
//! comments, line breaks.
//!
//! This is `page/canvas/model/tokens.ts` once more, function by function and
//! under the same names, so that the two can be laid side by side. What only a
//! screen needs is left out. Nothing here fails: a text without its end stops
//! at the end of its line, and what the language does not know is `Strange`.

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Kind {
    /// A line break. Backslash and line break together are no piece at all.
    Line,
    Comment,
    /// A `---` line, or a whole `---` or `---cell` block.
    Fence,
    /// `@title`
    Mark,
    /// `log`, `endif`, also `@author/module`.
    Word,
    /// `$order.total`. What stands in `[ ]` after it comes as pieces of its own.
    Name,
    Number,
    Text,
    /// `+`, `==`, `(`, `$(`
    Sign,
    /// The lines between `think` and `endthink`: words for a model, no steps.
    Lines,
    Strange,
}

#[derive(Debug, Clone, Copy)]
pub struct Piece<'a> {
    pub kind: Kind,
    pub from: usize,
    pub to: usize,
    /// A sign, or a word: one of the language in small letters, any other as it is written. Else "".
    pub word: &'a str,
    /// Where the other half is: `)` for `(`, `endthink` for `think`.
    pub mate: Option<usize>,
    /// False for a text whose end is missing.
    pub closed: bool,
}

impl Piece<'_> {
    pub fn is_sign(&self, sign: &str) -> bool {
        self.kind == Kind::Sign && self.word == sign
    }

    /// The piece itself, or its other half when that stands further on.
    pub fn end(&self, at: usize) -> usize {
        self.mate.map_or(at, |mate| mate.max(at))
    }
}

/// Words of the language, and `endrepeat`, which many take for one. They cannot be the name of a function.
#[rustfmt::skip]
const KEYWORDS: &[&str] = &[
    "if", "then", "else", "elseif", "endif", "def", "define", "enddef", "set", "default", "as", "import", "do", "enddo",
    "while", "endwhile", "for", "endfor", "in", "return", "break", "continue", "and", "or", "not", "on", "endon", "emit",
    "trigger", "together", "endtogether", "with", "endwith", "var", "const", "iftrue", "iffalse", "into", "from", "to",
    "by", "step", "key", "think", "endthink", "remember", "endremember", "unremember", "endunremember", "ask", "endask",
    "approve", "endapprove", "catch", "endcatch", "endrepeat",
];
/// Words that are looked for as well, although a function may have such a name.
const OTHERS: &[&str] = &["repeat", "log", "true", "false", "null"];

pub fn is_keyword(word: &str) -> bool {
    KEYWORDS.contains(&word)
}

/// Capital letters make no difference in a word of the language.
fn known(word: &str) -> &str {
    KEYWORDS.iter().chain(OTHERS).find(|known| known.eq_ignore_ascii_case(word)).copied().unwrap_or(word)
}

/// Blocks whose inside is plain text, with the word that ends each.
const PLAIN: &[(&str, &str)] = &[("think", "endthink"), ("remember", "endremember"), ("unremember", "endunremember")];

const PAIRS: &[&str] = &["==", "!=", "<=", ">=", "&&", "||"];
const SINGLES: &[u8] = b"+-*/%=<>()[]{},.:";

fn is_blank(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\r')
}

fn is_letter(byte: u8) -> bool {
    byte.is_ascii_alphabetic() || byte == b'_'
}

fn is_word_part(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_'
}

/// Every piece of the script, brackets joined with their other half.
pub fn pieces_of(text: &str) -> Vec<Piece<'_>> {
    let mut pieces = Vec::new();
    cut(text, 0, &mut pieces, false);
    // The language reads a text without its end up to the end of the script. Then every quote below
    // would open where it should close. So the text that lacks its end is looked for and ends with its line.
    let mut start = 0;
    for _ in 0..2 {
        if !has_open_text(&pieces) {
            break;
        }
        let best = mend(text, pieces, start);
        pieces = best.pieces;
        start = best.at + 1;
        if best.whole {
            pair(&mut pieces);
            return pieces;
        }
    }
    if has_open_text(&pieces) {
        pieces.clear();
        cut(text, 0, &mut pieces, true); // several lack their end: each ends with its line
    }
    pair(&mut pieces);
    pieces
}

fn has_open_text(pieces: &[Piece]) -> bool {
    pieces.last().is_some_and(|last| last.kind == Kind::Text && !last.closed)
}

struct Try<'a> {
    pieces: Vec<Piece<'a>>,
    at: usize,
    whole: bool,
}

/// Finds the text that lacks its end. Each text that runs over a line end is tried: it ends with its
/// line, and the rest is read again. The best try is the one after which the fewest texts run over a
/// line end.
fn mend<'a>(text: &'a str, pieces: Vec<Piece<'a>>, start: usize) -> Try<'a> {
    let last = pieces.len() - 1;
    let mut tries: Vec<usize> = (start..pieces.len()).filter(|&at| runs_over(text, &pieces[at])).take(5).collect();
    if tries.last() != Some(&last) {
        tries.push(last);
    }
    let mut best: Option<Try> = None;
    let mut least = usize::MAX;
    for at in tries {
        let open = pieces[at];
        let end = line_end(text, open.from);
        // What is joined with a piece behind this text has to find its other half again.
        let mut next: Vec<Piece> = pieces[..at].iter().map(|piece| Piece { mate: piece.mate.filter(|&mate| mate < at), ..*piece }).collect();
        next.push(Piece { to: trimmed(text, open.from + 1, end), closed: false, ..open });
        cut(text, end, &mut next, false);
        let whole = at == next.len() - 1 || !has_open_text(&next);
        let strange = next.iter().filter(|piece| piece.kind == Kind::Strange || runs_over(text, piece)).count();
        let faults = if whole { strange } else { strange + next.len() };
        if faults <= least {
            least = faults;
            best = Some(Try { pieces: next, at, whole });
        }
        if faults == 0 {
            break;
        }
    }
    best.unwrap_or(Try { pieces, at: last, whole: false })
}

fn runs_over(text: &str, piece: &Piece) -> bool {
    piece.kind == Kind::Text && text.as_bytes()[piece.from..piece.to].contains(&b'\n')
}

fn line_end(text: &str, from: usize) -> usize {
    text.as_bytes()[from..].iter().position(|&byte| byte == b'\n').map_or(text.len(), |at| from + at)
}

/// The end without the blanks before it.
fn trimmed(text: &str, from: usize, mut to: usize) -> usize {
    while to > from && is_blank(text.as_bytes()[to - 1]) {
        to -= 1;
    }
    to
}

/// Cuts from `at` on and adds to `pieces`. With `strict` a text always ends with its line.
fn cut<'a>(text: &'a str, mut at: usize, pieces: &mut Vec<Piece<'a>>, strict: bool) {
    let bytes = text.as_bytes();
    let to = bytes.len();
    let byte = |at: usize| bytes.get(at).copied().unwrap_or(0);
    let run = |mut at: usize, goes_on: fn(u8) -> bool| {
        while at < to && goes_on(bytes[at]) {
            at += 1;
        }
        at
    };
    let piece = |kind: Kind, from: usize, to: usize, word: &'a str| Piece { kind, from, to, word, mate: None, closed: true };
    // Where the first piece of this line is, or will be.
    let mut first = pieces.iter().rposition(|piece| piece.kind == Kind::Line).map_or(0, |at| at + 1);
    // Blocks of plain text that are known to have no end below.
    let mut endless: Vec<&str> = Vec::new();

    if at == 0 && text.starts_with('\u{feff}') {
        at = '\u{feff}'.len_utf8(); // a mark some editors put in front of a file
    }
    while at < to {
        let from = at;
        match bytes[at] {
            code if is_blank(code) => at += 1,
            b'\n' => {
                at += 1;
                pieces.push(piece(Kind::Line, from, at, ""));
                let head = pieces[first];
                let plain = PLAIN.iter().find(|(word, _)| head.kind == Kind::Word && head.word == *word && !endless.contains(word));
                if let Some(&(word, end)) = plain.filter(|(_, end)| opens_lines(pieces, first, end)) {
                    if let Some(line) = find_line(text, at, end) {
                        if line > at {
                            pieces.push(piece(Kind::Lines, at, line, ""));
                        }
                        at = run(line, is_blank);
                        pieces[first].mate = Some(pieces.len());
                        pieces.push(piece(Kind::Word, at, at + end.len(), end));
                        at += end.len();
                        continue; // the end word is still on the line of its block
                    }
                    endless.push(word);
                }
                first = pieces.len();
            }
            b'#' => {
                at = line_end(text, at);
                pieces.push(piece(Kind::Comment, from, trimmed(text, from, at), ""));
            }
            b'-' if text[at..].starts_with("---") => {
                let is_fence = first == pieces.len();
                at = if is_fence { fence_end(text, at) } else { trimmed(text, at, line_end(text, at)) }; // in the middle of a line the language drops it
                pieces.push(piece(if is_fence { Kind::Fence } else { Kind::Strange }, from, at, ""));
            }
            code if code.is_ascii_digit() || (code == b'-' && byte(at + 1).is_ascii_digit()) => {
                at = run(at + 1, |code| code.is_ascii_digit());
                if byte(at) == b'.' && byte(at + 1).is_ascii_digit() {
                    at = run(at + 1, |code| code.is_ascii_digit());
                }
                at = run(at, is_word_part); // `1e5` and `1_000` stay one piece
                pieces.push(piece(Kind::Number, from, at, ""));
            }
            quote @ (b'"' | b'\'' | b'`') => {
                let limit = if strict { line_end(text, at) } else { to };
                let mut end = at + 1;
                while end < limit && bytes[end] != quote {
                    end += if bytes[end] == b'\\' { 2 } else { 1 };
                }
                let closed = end < limit;
                at = if closed { end + 1 } else { limit };
                let end = if closed || !strict { at } else { trimmed(text, from + 1, limit) };
                pieces.push(Piece { closed, ..piece(Kind::Text, from, end, "") });
            }
            b'$' if byte(at + 1) == b'(' => {
                at += 2;
                pieces.push(piece(Kind::Sign, from, at, "$("));
            }
            b'$' => {
                at = run(at + 1, |code| is_word_part(code) || code == b'.');
                pieces.push(piece(Kind::Name, from, at, ""));
            }
            b'@' => {
                at = run(at + 1, is_word_part);
                // An author can also be a domain or have a `-`: `@example.com/x`.
                let author = if at > from + 1 { run(at, |code| is_word_part(code) || code == b'-' || code == b'.') } else { at };
                if author > from + 1 && byte(author) == b'/' && is_letter(byte(author + 1)) {
                    at = run(author + 2, |code| is_word_part(code) || code == b'-');
                    pieces.push(piece(Kind::Word, from, at, &text[from..at]));
                } else {
                    pieces.push(piece(Kind::Mark, from, at, ""));
                }
            }
            code if is_letter(code) => {
                at = run(at + 1, is_word_part);
                pieces.push(piece(Kind::Word, from, at, known(&text[from..at])));
            }
            code => {
                let next = run(at + 1, is_blank);
                if code == b'\\' && byte(next) == b'\n' {
                    at = next + 1;
                } else if let Some(pair) = PAIRS.iter().find(|pair| text[at..].starts_with(**pair)) {
                    at += 2;
                    pieces.push(piece(Kind::Sign, from, at, pair));
                } else if SINGLES.contains(&code) {
                    at += 1;
                    pieces.push(piece(Kind::Sign, from, at, &text[from..at]));
                } else {
                    at = run(at + 1, |code| code > 127); // one piece for a run of letters of another alphabet
                    pieces.push(piece(Kind::Strange, from, at, ""));
                }
            }
        }
    }
}

/// Whether the line that begins with `think` opens a block: `think.now` and `think = 1` do not.
fn opens_lines(pieces: &[Piece], first: usize, end: &str) -> bool {
    let next = &pieces[first + 1];
    let is_name = next.kind == Kind::Sign && matches!(next.word, "." | ":" | "=" | "," | ")" | "]" | "}");
    !is_name && pieces[pieces.len() - 2].word != end
}

/// The start of the first line that holds only this word. The language takes no comment beside it.
fn find_line(text: &str, mut at: usize, word: &str) -> Option<usize> {
    while at < text.len() {
        let end = line_end(text, at);
        if text[at..end].trim_matches(|c: char| matches!(c, ' ' | '\t' | '\r')).eq_ignore_ascii_case(word) {
            return Some(at);
        }
        at = end + 1;
    }
    None
}

/// Behind a `---` line. Two kinds of it open a block of lines that nobody runs.
fn fence_end(text: &str, from: usize) -> usize {
    let mut end = line_end(text, from);
    let head = &text[from..trimmed(text, from, end)];
    let closing = if head == "---" {
        "---"
    } else if opens_cell(head) {
        "---end---"
    } else {
        return end;
    };
    while end < text.len() {
        let start = end + 1;
        end = line_end(text, start);
        if text[start..end].trim_matches(is_space) == closing {
            break;
        }
    }
    end
}

/// `---cell code id:one---`
fn opens_cell(head: &str) -> bool {
    let Some(rest) = head.strip_prefix("---cell") else { return false };
    let kind = rest.trim_start_matches(is_space);
    kind.len() < rest.len() && kind.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_') && kind.ends_with("---")
}

/// What JavaScript takes for white space.
fn is_space(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}

/// Words that begin a line of steps. In a bracket they show that the bracket was never closed.
const BEGINS: &[&str] = &["if", "elseif", "for", "while", "set", "return", "def", "define", "on", "log"];
#[rustfmt::skip]
const ENDS: &[&str] = &[
    "else", "endif", "endfor", "endwhile", "endrepeat", "enddo", "endtogether", "enddef", "endon", "endwith", "endcatch", "endask", "endapprove",
];

/// The brackets that are open, and how many of each kind.
#[derive(Default)]
struct Open {
    pieces: Vec<usize>,
    count: [usize; 3],
}

impl Open {
    /// The same number for both halves of a kind.
    fn kind(sign: &str) -> usize {
        match sign {
            "(" | "$(" | ")" => 0,
            "[" | "]" => 1,
            _ => 2,
        }
    }
    fn push(&mut self, pieces: &[Piece], at: usize) {
        self.pieces.push(at);
        self.count[Self::kind(pieces[at].word)] += 1;
    }
    fn drop_last(&mut self, pieces: &[Piece]) {
        if let Some(at) = self.pieces.pop() {
            self.count[Self::kind(pieces[at].word)] -= 1;
        }
    }
    /// The last one, when it is no `$(`.
    fn last_plain(&self, pieces: &[Piece]) -> Option<usize> {
        self.pieces.last().copied().filter(|&at| pieces[at].word != "$(")
    }
}

/// Joins every bracket with its other half.
fn pair(pieces: &mut [Piece]) {
    let mut open = Open::default();
    // The last `think` with an end. A bracket on its line cannot close behind that end.
    let mut plain: Option<usize> = None;
    for index in 0..pieces.len() {
        let piece = pieces[index];
        if piece.kind == Kind::Word && piece.mate.is_some() {
            plain = Some(index);
        }
        if let Some(plain) = plain.filter(|&plain| pieces[plain].mate == Some(index)) {
            while open.pieces.last().is_some_and(|&last| last > plain) {
                open.drop_last(pieces);
            }
        }
        match piece.kind {
            Kind::Line if open.last_plain(pieces).is_some() && begins_step(pieces, index + 1) => {
                while open.last_plain(pieces).is_some() {
                    open.drop_last(pieces);
                }
            }
            Kind::Sign if matches!(piece.word, "(" | "[" | "{" | "$(") => open.push(pieces, index),
            Kind::Sign if matches!(piece.word, ")" | "]" | "}") => {
                let kind = Open::kind(piece.word);
                while let Some(&last) = open.pieces.last().filter(|_| open.count[kind] > 0) {
                    open.drop_last(pieces);
                    if Open::kind(pieces[last].word) == kind {
                        pieces[last].mate = Some(index);
                        break;
                    }
                }
            }
            _ => {}
        }
    }
}

fn begins_step(pieces: &[Piece], at: usize) -> bool {
    let Some(piece) = pieces.get(at).filter(|piece| piece.kind == Kind::Word) else { return false };
    let next = pieces.get(at + 1).map(|next| next.kind).filter(|kind| !matches!(kind, Kind::Line | Kind::Comment));
    if ENDS.contains(&piece.word) {
        return next.is_none();
    }
    // `{if: 1}` and `[set, log]` are values; `if $a` and `set $b` are steps
    BEGINS.contains(&piece.word) && matches!(next, Some(Kind::Name | Kind::Word | Kind::Text))
}
