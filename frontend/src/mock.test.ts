import { describe, expect, it } from 'vitest';
import { mockInvoke } from './mock';
import type { FileNode, ReadFileResult, SearchOutcome, WriteFileResult } from './types';

const ROOT = '/mock/workspace';

describe('mock backend (contrato JSON del núcleo)', () => {
  it('lists tree with directories first and no ignored entries', () => {
    const result = mockInvoke<FileNode>('listTree', { root: ROOT, maxDepth: 4 });
    expect(result.ok).toBe(true);
    const names = result.data?.children?.map((node) => node.name) ?? [];
    expect(names).toEqual(['src', 'welcome.md']);
    expect(result.data?.children?.[0].is_dir).toBe(true);
  });

  it('rejects unknown workspaces with an error envelope', () => {
    const result = mockInvoke<FileNode>('listTree', { root: '/no/existe', maxDepth: 2 });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('no existe');
  });

  it('reads and writes files', () => {
    const original = mockInvoke<ReadFileResult>('readFile', { path: `${ROOT}/welcome.md` });
    expect(original.ok).toBe(true);
    expect(original.data?.language).toBe('markdown');

    const content = '# editado\n';
    const written = mockInvoke<WriteFileResult>('writeFile', { path: `${ROOT}/new.txt`, content });
    expect(written.ok).toBe(true);
    expect(written.data?.bytes).toBe(10);

    const readBack = mockInvoke<ReadFileResult>('readFile', { path: `${ROOT}/new.txt` });
    expect(readBack.data?.text).toBe(content);
  });

  it('searches literal and regex with caps', () => {
    const literal = mockInvoke<SearchOutcome>('search', {
      root: ROOT, query: 'needle', caseSensitive: true, useRegex: false, maxResults: 10,
    });
    expect(literal.ok).toBe(true);
    expect(literal.data?.hits.length).toBeGreaterThan(0);
    expect(literal.data?.hits[0].path).toContain('lib.rs');

    const regex = mockInvoke<SearchOutcome>('search', {
      root: ROOT, query: 'fn\\s+\\w+', caseSensitive: true, useRegex: true, maxResults: 1,
    });
    expect(regex.ok).toBe(true);
    expect(regex.data?.hits.length).toBe(1);
    expect(regex.data?.limit_reached).toBe(true);

    const invalid = mockInvoke<SearchOutcome>('search', {
      root: ROOT, query: '(roto', caseSensitive: true, useRegex: true, maxResults: 10,
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.error).toContain('regex inválida');
  });

  it('passes through language detection', () => {
    expect(mockInvoke<string>('language', { path: `${ROOT}/src/main.rs` }).data).toBe('rust');
  });
});
