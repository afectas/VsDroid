import { describe, expect, it } from 'vitest';
import { basename, isDirty, lineColToOffset, offsetToLineCol, relativeToRoot } from './text';

describe('basename / relativeToRoot', () => {
  it('extracts file names', () => {
    expect(basename('/w/src/main.rs')).toBe('main.rs');
    expect(basename('notes.txt')).toBe('notes.txt');
    expect(basename('/w/dir/')).toBe('dir');
  });

  it('makes paths relative to workspace root', () => {
    expect(relativeToRoot('/w', '/w/src/main.rs')).toBe('src/main.rs');
    expect(relativeToRoot('/w/', '/w/src/main.rs')).toBe('src/main.rs');
    expect(relativeToRoot('/w', '/other/file.txt')).toBe('/other/file.txt');
    expect(relativeToRoot('', '/abs/file.txt')).toBe('/abs/file.txt');
  });
});

describe('line/column conversion (code points)', () => {
  const text = 'uno\nañ🚀b\nfinal';

  it('converts offset to 1-based line/column', () => {
    expect(offsetToLineCol(text, 0)).toEqual({ line: 1, column: 1 });
    expect(offsetToLineCol(text, 3)).toEqual({ line: 1, column: 4 });
    expect(offsetToLineCol(text, 4)).toEqual({ line: 2, column: 1 });
    // 'a'(4) 'ñ'(5) '🚀'(6-7) 'b'(8) '\n'(9)
    expect(offsetToLineCol(text, 8)).toEqual({ line: 2, column: 4 });
    expect(offsetToLineCol(text, 9)).toEqual({ line: 2, column: 5 });
    expect(offsetToLineCol(text, 10)).toEqual({ line: 3, column: 1 });
  });

  it('converts 1-based line/column to UTF-16 offset', () => {
    expect(lineColToOffset(text, 1, 1)).toBe(0);
    expect(lineColToOffset(text, 2, 1)).toBe(4);
    expect(lineColToOffset(text, 2, 3)).toBe(6);
    expect(lineColToOffset(text, 2, 5)).toBe(9);
    expect(lineColToOffset(text, 3, 2)).toBe(11);
  });

  it('clamps columns to the line end', () => {
    const expected = offsetToLineCol(text, 3).column;
    expect(expected).toBe(4);
    expect(lineColToOffset(text, 1, 99)).toBe(3);
    expect(lineColToOffset(text, 99, 1)).toBe(text.length);
  });

  it('round-trips every code point boundary', () => {
    let offset = 0;
    while (offset <= text.length) {
      const { line, column } = offsetToLineCol(text, offset);
      expect(lineColToOffset(text, line, column)).toBe(offset);
      if (offset === text.length) break;
      const code = text.codePointAt(offset) ?? 0;
      offset += code > 0xffff ? 2 : 1;
    }
  });
});

describe('isDirty', () => {
  it('compares content against the saved snapshot', () => {
    expect(isDirty({ content: 'a', original: 'a' })).toBe(false);
    expect(isDirty({ content: 'a', original: 'b' })).toBe(true);
  });
});
