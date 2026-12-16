export function basename(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  const index = trimmed.lastIndexOf('/');
  return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

export function relativeToRoot(root: string, path: string): string {
  if (!root) return path;
  const prefix = root.endsWith('/') ? root : `${root}/`;
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/**
 * Offset UTF-16 para una línea/columna 1-based en caracteres (code points),
 * equivalente a la numeración que produce `vsdroid-core::search`.
 */
export function lineColToOffset(text: string, line: number, column: number): number {
  let offset = 0;
  let currentLine = 1;
  while (currentLine < line && offset < text.length) {
    if (text[offset] === '\n') currentLine += 1;
    offset += 1;
  }
  let remaining = Math.max(0, column - 1);
  let index = offset;
  while (remaining > 0 && index < text.length && text[index] !== '\n') {
    const code = text.codePointAt(index) ?? 0;
    index += code > 0xffff ? 2 : 1;
    remaining -= 1;
  }
  return Math.min(index, text.length);
}

/** (línea, columna) 1-based en caracteres a partir de un offset UTF-16. */
export function offsetToLineCol(text: string, offset: number): { line: number; column: number } {
  const end = Math.max(0, Math.min(offset, text.length));
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < end; i += 1) {
    if (text[i] === '\n') {
      line += 1;
      lineStart = i + 1;
    }
  }
  let column = 1;
  for (let i = lineStart; i < end; ) {
    const code = text.codePointAt(i) ?? 0;
    i += code > 0xffff ? 2 : 1;
    column += 1;
  }
  return { line, column };
}

export function isDirty(doc: { content: string; original: string }): boolean {
  return doc.content !== doc.original;
}
