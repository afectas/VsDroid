//! Almacenamiento de texto con gap buffer y pila de undo/redo.
//!
//! Todos los índices son por carácter Unicode (`char`), no por byte.

use std::collections::VecDeque;

const INITIAL_GAP: usize = 32;
const UNDO_LIMIT: usize = 500;

/// Gap buffer: dos mitades con un hueco en medio donde se inserta.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GapBuffer {
    buf: Vec<char>,
    gap_start: usize,
    gap_end: usize,
}

impl Default for GapBuffer {
    fn default() -> Self {
        Self::new("")
    }
}

impl GapBuffer {
    pub fn new(text: &str) -> Self {
        let chars: Vec<char> = text.chars().collect();
        let logical = chars.len();
        let mut buf = Vec::with_capacity(logical + INITIAL_GAP);
        buf.extend_from_slice(&chars);
        buf.resize(logical + INITIAL_GAP, '\0');
        Self {
            buf,
            gap_start: logical,
            gap_end: logical + INITIAL_GAP,
        }
    }

    /// Número de caracteres lógicos (excluye el hueco).
    pub fn len(&self) -> usize {
        self.buf.len() - (self.gap_end - self.gap_start)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn char_at(&self, pos: usize) -> Option<char> {
        if pos >= self.len() {
            return None;
        }
        if pos < self.gap_start {
            Some(self.buf[pos])
        } else {
            Some(self.buf[pos + (self.gap_end - self.gap_start)])
        }
    }

    /// Mueve el hueco a `pos` (índice lógico).
    fn move_gap(&mut self, pos: usize) {
        debug_assert!(pos <= self.len());
        if pos < self.gap_start {
            let n = self.gap_start - pos;
            for i in 0..n {
                self.buf[self.gap_end - 1 - i] = self.buf[self.gap_start - 1 - i];
            }
            self.gap_start -= n;
            self.gap_end -= n;
        } else if pos > self.gap_start {
            let n = pos - self.gap_start;
            for i in 0..n {
                self.buf[self.gap_start + i] = self.buf[self.gap_end + i];
            }
            self.gap_start += n;
            self.gap_end += n;
        }
    }

    /// Asegura que el hueco tenga al menos `need` caracteres libres.
    fn reserve_gap(&mut self, need: usize) {
        let gap = self.gap_end - self.gap_start;
        if gap >= need {
            return;
        }
        let extra = (need - gap).max(INITIAL_GAP * 2);
        let new_gap_end = self.gap_start + gap + extra;
        let mut next = Vec::with_capacity(self.buf.len() + extra);
        next.extend_from_slice(&self.buf[..self.gap_start]);
        next.resize(new_gap_end, '\0');
        next.extend_from_slice(&self.buf[self.gap_end..]);
        self.buf = next;
        self.gap_end = new_gap_end;
    }

    /// Inserta `text` en la posición lógica `pos`.
    pub fn insert(&mut self, pos: usize, text: &str) {
        assert!(pos <= self.len(), "pos {pos} fuera de rango (len {})", self.len());
        self.move_gap(pos);
        let count = text.chars().count();
        self.reserve_gap(count);
        for ch in text.chars() {
            self.buf[self.gap_start] = ch;
            self.gap_start += 1;
        }
    }

    /// Borra el rango lógico `[start, end)` y devuelve el texto eliminado.
    pub fn delete(&mut self, start: usize, end: usize) -> String {
        assert!(start <= end, "rango invertido: {start}..{end}");
        assert!(end <= self.len(), "fin {end} fuera de rango (len {})", self.len());
        if start == end {
            return String::new();
        }
        self.move_gap(start);
        let n = end - start;
        let removed: String = self.buf[self.gap_end..self.gap_end + n].iter().collect();
        self.buf.drain(self.gap_end..self.gap_end + n);
        removed
    }

    /// Devuelve el rango lógico `[start, end)` como `String`.
    pub fn slice(&self, start: usize, end: usize) -> String {
        assert!(start <= end, "rango invertido: {start}..{end}");
        assert!(end <= self.len(), "fin {end} fuera de rango (len {})", self.len());
        let gap = self.gap_end - self.gap_start;
        let mut out = String::with_capacity(end - start);
        if end <= self.gap_start {
            out.extend(&self.buf[start..end]);
        } else if start >= self.gap_start {
            out.extend(&self.buf[start + gap..end + gap]);
        } else {
            out.extend(&self.buf[start..self.gap_start]);
            out.extend(&self.buf[self.gap_end..self.gap_end + (end - self.gap_start)]);
        }
        out
    }

    /// Todo el contenido lógico.
    pub fn to_text(&self) -> String {
        let mut out = String::with_capacity(self.len());
        out.extend(&self.buf[..self.gap_start]);
        out.extend(&self.buf[self.gap_end..]);
        out
    }

    /// Itera sobre los caracteres lógicos sin asignar memoria.
    pub fn chars(&self) -> impl Iterator<Item = char> + '_ {
        self.buf[..self.gap_start]
            .iter()
            .chain(self.buf[self.gap_end..].iter())
            .copied()
    }
}

/// Vista de texto con operaciones de línea/columna.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct TextBuffer {
    gap: GapBuffer,
}

impl TextBuffer {
    pub fn new(text: &str) -> Self {
        Self {
            gap: GapBuffer::new(text),
        }
    }

    pub fn text(&self) -> String {
        self.gap.to_text()
    }

    pub fn len_chars(&self) -> usize {
        self.gap.len()
    }

    pub fn is_empty(&self) -> bool {
        self.gap.is_empty()
    }

    pub fn line_count(&self) -> usize {
        self.gap.chars().filter(|c| *c == '\n').count() + 1
    }

    /// Carácter en `pos`, o `None` si está fuera de rango.
    pub fn char_at(&self, pos: usize) -> Option<char> {
        self.gap.char_at(pos)
    }

    /// Inicio (índice de carácter) de `line`, 0-based. `None` si la línea no existe.
    pub fn line_start(&self, line: usize) -> Option<usize> {
        if line >= self.line_count() {
            return None;
        }
        if line == 0 {
            return Some(0);
        }
        let mut current = 0usize;
        for (pos, ch) in self.gap.chars().enumerate() {
            if ch == '\n' {
                current += 1;
                if current == line {
                    return Some(pos + 1);
                }
            }
        }
        None
    }

    /// Contenido de `line` sin terminador (`\n` y `\r` final opcional).
    pub fn line(&self, line: usize) -> Option<String> {
        let start = self.line_start(line)?;
        let len = self.gap.len();
        let mut end = start;
        while end < len {
            match self.gap.char_at(end) {
                Some('\n') => break,
                Some(_) => end += 1,
                None => break,
            }
        }
        let mut content = self.gap.slice(start, end);
        if content.ends_with('\r') {
            content.pop();
        }
        Some(content)
    }

    /// Línea completa incluyendo su terminador `\n` si existe.
    pub fn line_with_terminator(&self, line: usize) -> Option<String> {
        let start = self.line_start(line)?;
        if line + 1 >= self.line_count() {
            return Some(self.gap.slice(start, self.gap.len()));
        }
        let next_start = self.line_start(line + 1)?;
        Some(self.gap.slice(start, next_start))
    }

    /// Convierte índice de carácter a `(línea, columna)` 0-based.
    pub fn offset_to_line_col(&self, pos: usize) -> (usize, usize) {
        let pos = pos.min(self.gap.len());
        let mut line = 0usize;
        let mut line_start = 0usize;
        for (idx, ch) in self.gap.chars().enumerate() {
            if idx >= pos {
                break;
            }
            if ch == '\n' {
                line += 1;
                line_start = idx + 1;
            }
        }
        (line, pos.saturating_sub(line_start))
    }

    /// Convierte `(línea, columna)` 0-based a índice de carácter. La columna se
    /// limita al largo de la línea; devuelve `None` si la línea no existe.
    pub fn line_col_to_offset(&self, line: usize, col: usize) -> Option<usize> {
        let start = self.line_start(line)?;
        let line_len = self.line(line).map(|l| l.chars().count()).unwrap_or(0);
        Some(start + col.min(line_len))
    }

    pub fn insert(&mut self, pos: usize, text: &str) {
        let pos = pos.min(self.gap.len());
        self.gap.insert(pos, text);
    }

    pub fn delete(&mut self, start: usize, end: usize) -> String {
        let start = start.min(self.gap.len());
        let end = end.min(self.gap.len()).max(start);
        self.gap.delete(start, end)
    }

    pub fn replace(&mut self, start: usize, end: usize, text: &str) -> String {
        let removed = self.delete(start, end);
        self.insert(start, text);
        removed
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
struct Edit {
    start: usize,
    removed: String,
    inserted: String,
}

/// Buffer con historial undo/redo. Cada edición es una entrada.
#[derive(Clone, Debug)]
pub struct EditorBuffer {
    text: TextBuffer,
    undo: VecDeque<Edit>,
    redo: Vec<Edit>,
    revision: u64,
}

impl EditorBuffer {
    pub fn new(text: &str) -> Self {
        Self {
            text: TextBuffer::new(text),
            undo: VecDeque::new(),
            redo: Vec::new(),
            revision: 0,
        }
    }

    pub fn text(&self) -> String {
        self.text.text()
    }

    pub fn len_chars(&self) -> usize {
        self.text.len_chars()
    }

    pub fn revision(&self) -> u64 {
        self.revision
    }

    pub fn can_undo(&self) -> bool {
        !self.undo.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo.is_empty()
    }

    fn record(&mut self, edit: Edit) {
        if edit.removed.is_empty() && edit.inserted.is_empty() {
            return;
        }
        self.redo.clear();
        self.undo.push_back(edit);
        while self.undo.len() > UNDO_LIMIT {
            self.undo.pop_front();
        }
        self.revision = self.revision.wrapping_add(1);
    }

    /// Inserta `text` en `pos`.
    pub fn insert(&mut self, pos: usize, text: &str) {
        let pos = pos.min(self.text.len_chars());
        if text.is_empty() {
            return;
        }
        self.text.insert(pos, text);
        self.record(Edit {
            start: pos,
            removed: String::new(),
            inserted: text.to_string(),
        });
    }

    /// Borra `[start, end)`.
    pub fn delete(&mut self, start: usize, end: usize) -> String {
        let start = start.min(self.text.len_chars());
        let end = end.min(self.text.len_chars()).max(start);
        if start == end {
            return String::new();
        }
        let removed = self.text.delete(start, end);
        self.record(Edit {
            start,
            removed: removed.clone(),
            inserted: String::new(),
        });
        removed
    }

    /// Reemplaza `[start, end)` por `text` como una sola entrada de historial.
    pub fn replace(&mut self, start: usize, end: usize, text: &str) -> String {
        let start = start.min(self.text.len_chars());
        let end = end.min(self.text.len_chars()).max(start);
        let removed = self.text.replace(start, end, text);
        self.record(Edit {
            start,
            removed: removed.clone(),
            inserted: text.to_string(),
        });
        removed
    }

    pub fn undo(&mut self) -> Option<(usize, String, String)> {
        let edit = self.undo.pop_back()?;
        let inserted_len = edit.inserted.chars().count();
        if inserted_len > 0 {
            self.text.delete(edit.start, edit.start + inserted_len);
        }
        if !edit.removed.is_empty() {
            self.text.insert(edit.start, &edit.removed);
        }
        self.revision = self.revision.wrapping_add(1);
        let result = (edit.start, edit.removed.clone(), edit.inserted.clone());
        self.redo.push(edit);
        Some(result)
    }

    pub fn redo(&mut self) -> Option<(usize, String, String)> {
        let edit = self.redo.pop()?;
        let removed_len = edit.removed.chars().count();
        if removed_len > 0 {
            self.text.delete(edit.start, edit.start + removed_len);
        }
        if !edit.inserted.is_empty() {
            self.text.insert(edit.start, &edit.inserted);
        }
        self.revision = self.revision.wrapping_add(1);
        let result = (edit.start, edit.removed.clone(), edit.inserted.clone());
        self.undo.push_back(edit);
        Some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gap_insert_delete_across_gap() {
        let mut g = GapBuffer::new("hello world");
        g.insert(5, ", cruel");
        assert_eq!(g.to_text(), "hello, cruel world");
        assert_eq!(g.len(), 18);
        g.move_gap(0);
        g.insert(0, ">> ");
        assert_eq!(g.to_text(), ">> hello, cruel world");
        let removed = g.delete(3, 8);
        assert_eq!(removed, "hello");
        assert_eq!(g.to_text(), ">> , cruel world");
        g.insert(g.len(), "!");
        assert_eq!(g.to_text(), ">> , cruel world!");
    }

    #[test]
    fn gap_grows_and_preserves_order() {
        let mut g = GapBuffer::new("ab");
        for i in 0..1000 {
            g.insert(g.len(), &i.to_string());
        }
        let expected: String = "ab".to_string() + &(0..1000).map(|i| i.to_string()).collect::<String>();
        assert_eq!(g.to_text(), expected);
        g.delete(2, 100);
        assert_eq!(g.slice(0, 2), "ab");
        assert_eq!(g.slice(0, g.len()), g.to_text());
    }

    #[test]
    fn gap_slice_spans_gap() {
        let mut g = GapBuffer::new("0123456789");
        g.move_gap(4);
        assert_eq!(g.slice(2, 8), "234567");
        assert_eq!(g.slice(0, 4), "0123");
        assert_eq!(g.slice(4, 10), "456789");
    }

    #[test]
    fn unicode_char_indices() {
        let mut b = TextBuffer::new("añ🚀b\nc");
        assert_eq!(b.len_chars(), 6);
        assert_eq!(b.char_at(1), Some('ñ'));
        assert_eq!(b.char_at(2), Some('🚀'));
        b.insert(2, "x");
        assert_eq!(b.text(), "añx🚀b\nc");
        assert_eq!(b.offset_to_line_col(5), (0, 5));
        assert_eq!(b.offset_to_line_col(6), (1, 0));
        assert_eq!(b.line_col_to_offset(1, 1), Some(7));
    }

    #[test]
    fn lines_and_columns() {
        let b = TextBuffer::new("alpha\nbeta\r\ngamma");
        assert_eq!(b.line_count(), 3);
        assert_eq!(b.line(0).as_deref(), Some("alpha"));
        assert_eq!(b.line(1).as_deref(), Some("beta"));
        assert_eq!(b.line(2).as_deref(), Some("gamma"));
        assert_eq!(b.line(3), None);
        assert_eq!(b.line_start(0), Some(0));
        assert_eq!(b.line_start(1), Some(6));
        assert_eq!(b.line_start(2), Some(12));
        assert_eq!(b.line_start(3), None);
        assert_eq!(b.line_with_terminator(1).as_deref(), Some("beta\r\n"));
        assert_eq!(b.offset_to_line_col(6), (1, 0));
        assert_eq!(b.offset_to_line_col(4), (0, 4));
        assert_eq!(b.line_col_to_offset(1, 10), Some(10));
    }

    #[test]
    fn empty_text() {
        let b = TextBuffer::new("");
        assert_eq!(b.line_count(), 1);
        assert_eq!(b.line(0).as_deref(), Some(""));
        assert_eq!(b.offset_to_line_col(0), (0, 0));
        assert_eq!(b.line_col_to_offset(0, 0), Some(0));
    }

    #[test]
    fn editor_undo_redo_roundtrip() {
        let mut ed = EditorBuffer::new("fn main() {}");
        ed.insert(11, "\n    println!(\"hi\");\n");
        assert!(ed.can_undo());
        assert_eq!(ed.revision(), 1);
        let after_insert = ed.text();
        ed.replace(0, 2, "pub fn");
        let after_replace = ed.text();
        assert!(after_replace.starts_with("pub fn main"));
        ed.undo().unwrap();
        assert_eq!(ed.text(), after_insert);
        ed.undo().unwrap();
        assert_eq!(ed.text(), "fn main() {}");
        assert!(!ed.can_undo());
        ed.redo().unwrap();
        assert_eq!(ed.text(), after_insert);
        ed.redo().unwrap();
        assert_eq!(ed.text(), after_replace);
        assert!(!ed.can_redo());
    }

    #[test]
    fn new_edit_clears_redo() {
        let mut ed = EditorBuffer::new("abc");
        ed.insert(3, "d");
        ed.undo().unwrap();
        assert!(ed.can_redo());
        ed.insert(0, "x");
        assert!(!ed.can_redo());
        assert_eq!(ed.text(), "xabc");
    }

    #[test]
    fn unicode_edits_undo() {
        let mut ed = EditorBuffer::new("🚀");
        ed.insert(1, "ñ");
        assert_eq!(ed.text(), "🚀ñ");
        ed.delete(0, 1);
        assert_eq!(ed.text(), "ñ");
        ed.undo().unwrap();
        assert_eq!(ed.text(), "🚀ñ");
        ed.undo().unwrap();
        assert_eq!(ed.text(), "🚀");
    }

    #[test]
    fn undo_limit_drops_oldest() {
        let mut ed = EditorBuffer::new("");
        for i in 0..(UNDO_LIMIT + 10) {
            ed.insert(ed.len_chars(), &i.to_string());
        }
        let mut undos = 0;
        while ed.undo().is_some() {
            undos += 1;
        }
        assert_eq!(undos, UNDO_LIMIT);
    }
}
