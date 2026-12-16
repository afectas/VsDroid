import { callNative } from './native';
import type { FileNode, ReadFileResult, SearchOutcome, WriteFileResult } from './types';

export class CoreError extends Error {}

async function unwrap<T>(op: string, args: Record<string, unknown>): Promise<T> {
  const envelope = await callNative<T>(op, args);
  if (!envelope.ok) throw new CoreError(envelope.error ?? 'error del núcleo');
  return envelope.data as T;
}

/** API tipada sobre las operaciones que expone `CoreBridge.kt`. */
export const api = {
  version: () => unwrap<string>('version', {}),
  listTree: (root: string, maxDepth = 4) => unwrap<FileNode>('listTree', { root, maxDepth }),
  readFile: (path: string) => unwrap<ReadFileResult>('readFile', { path }),
  writeFile: (path: string, content: string) => unwrap<WriteFileResult>('writeFile', { path, content }),
  search: (root: string, query: string, caseSensitive: boolean, useRegex: boolean, maxResults = 500) =>
    unwrap<SearchOutcome>('search', { root, query, caseSensitive, useRegex, maxResults }),
  language: (path: string) => unwrap<string>('language', { path }),
};

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
