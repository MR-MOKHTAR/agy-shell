//! Right-to-left helpers: paragraph direction and a compact version of the Unicode bidi rules
//! (W7, N0 brackets, N1/N2 neutrals) to split mixed Persian / English text into directional runs,
//! so Word shows e.g. "f(x)" or "(Python)" correctly inside a Persian sentence.

pub fn is_rtl_char(c: char) -> bool {
    matches!(c as u32,
        0x0590..=0x05FF | 0x0600..=0x065F | 0x066A..=0x06EF | 0x06FA..=0x08FF
        | 0xFB1D..=0xFDFF | 0xFE70..=0xFEFF | 0x200F)
}

pub fn is_digit(c: char) -> bool {
    c.is_ascii_digit() || ('\u{06F0}'..='\u{06F9}').contains(&c) || ('\u{0660}'..='\u{0669}').contains(&c)
}

fn is_ltr_char(c: char) -> bool {
    c == '\u{200E}' || (c.is_alphabetic() && !is_rtl_char(c))
}

/// Share of right-to-left letters among all letters; None if there are no letters.
pub fn rtl_ratio(text: &str) -> Option<f32> {
    let (mut r, mut l) = (0u32, 0u32);
    for c in text.chars() {
        if is_rtl_char(c) && c.is_alphabetic() {
            r += 1;
        } else if is_ltr_char(c) {
            l += 1;
        }
    }
    (r + l > 0).then(|| r as f32 / (r + l) as f32)
}

pub fn is_rtl(text: &str, default: bool) -> bool {
    rtl_ratio(text).map_or(default, |x| x >= 0.4)
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum D {
    L,
    R,
    N,
    En,
}

fn closing(c: char) -> Option<char> {
    match c {
        '(' => Some(')'),
        '[' => Some(']'),
        '{' => Some('}'),
        _ => None,
    }
}

/// Resolved direction of every character (true = right-to-left) in a paragraph.
pub fn resolve_dirs(text: &str, para_rtl: bool) -> Vec<bool> {
    let chars: Vec<char> = text.chars().collect();
    let e = if para_rtl { D::R } else { D::L };
    let mut d: Vec<D> = chars
        .iter()
        .map(|&c| {
            if is_digit(c) {
                D::En
            } else if is_rtl_char(c) {
                D::R
            } else if is_ltr_char(c) {
                D::L
            } else {
                D::N
            }
        })
        .collect();

    // W7 (simplified): numbers take the direction of the preceding strong text.
    let mut last = e;
    for x in d.iter_mut() {
        match *x {
            D::L | D::R => last = *x,
            D::En => *x = last,
            D::N => {}
        }
    }

    // N0: bracket pairs resolve together.
    let mut stack: Vec<(usize, char)> = Vec::new();
    let mut pairs: Vec<(usize, usize)> = Vec::new();
    for (i, &c) in chars.iter().enumerate() {
        if let Some(cl) = closing(c) {
            stack.push((i, cl));
        } else if matches!(c, ')' | ']' | '}') {
            if let Some(pos) = stack.iter().rposition(|&(_, cl)| cl == c) {
                pairs.push((stack[pos].0, i));
                stack.truncate(pos);
            }
        }
    }
    pairs.sort_unstable();
    let opp = if e == D::L { D::R } else { D::L };
    for (o, c) in pairs {
        let inside = &d[o + 1..c];
        let dir = if inside.contains(&e) {
            Some(e)
        } else if inside.contains(&opp) {
            let before = d[..o].iter().rev().find(|x| matches!(x, D::L | D::R)).copied().unwrap_or(e);
            Some(if before == opp { opp } else { e })
        } else {
            None
        };
        if let Some(x) = dir {
            d[o] = x;
            d[c] = x;
        }
    }

    // N1 / N2: neutrals between two runs of the same direction take it, otherwise the paragraph's.
    let n = d.len();
    let mut i = 0;
    while i < n {
        if d[i] != D::N {
            i += 1;
            continue;
        }
        let start = i;
        while i < n && d[i] == D::N {
            i += 1;
        }
        let prev = if start == 0 { e } else { d[start - 1] };
        let next = if i == n { e } else { d[i] };
        let x = if prev == next { prev } else { e };
        d[start..i].fill(x);
    }
    d.into_iter().map(|x| x == D::R).collect()
}

/// Split `text` into (segment, is_rtl) runs.
pub fn segments(text: &str, para_rtl: bool) -> Vec<(String, bool)> {
    let mut out: Vec<(String, bool)> = Vec::new();
    for (c, r) in text.chars().zip(resolve_dirs(text, para_rtl)) {
        match out.last_mut() {
            Some((s, rr)) if *rr == r => s.push(c),
            _ => out.push((c.to_string(), r)),
        }
    }
    out
}

/// Western digits to Persian digits.
pub fn fa_digits(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii_digit() { char::from_u32(c as u32 - 48 + 0x06F0).unwrap() } else { c }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn show(text: &str, rtl: bool) -> Vec<(String, bool)> {
        segments(text, rtl)
    }

    #[test]
    fn brackets_follow_context() {
        // "f(x)" stays one left-to-right run
        let s = show("تابع f(x) را", true);
        assert!(s.iter().any(|(t, r)| t == "f(x)" && !r), "{s:?}");
        // "(Python)" after Persian: brackets go with the Persian text
        let s = show("زبان (Python) است", true);
        assert!(s.iter().any(|(t, r)| t == "Python" && !r), "{s:?}");
        assert!(s.iter().any(|(t, r)| t.ends_with('(') && *r), "{s:?}");
    }

    #[test]
    fn numbers_and_ratio() {
        let s = show("Python 3.12 version", true);
        assert_eq!(s.len(), 1, "{s:?}");
        assert!(is_rtl("Python یک زبان برنامه‌نویسی است", false));
        assert!(!is_rtl("Hello world با", true));
        assert_eq!(fa_digits("12"), "۱۲");
    }
}
