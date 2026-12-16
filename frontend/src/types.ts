export interface FileNode {
  name: string;
  path: string;
  is_dir: boolean;
  children?: FileNode[];
}

export interface ReadFileResult {
  path: string;
  text: string;
  language: string;
  size: number;
}

export interface WriteFileResult {
  path: string;
  bytes: number;
}

export interface SearchHit {
  path: string;
  line: number;
  column: number;
  length: number;
  preview: string;
}

export interface SearchOutcome {
  hits: SearchHit[];
  files_scanned: number;
  limit_reached: boolean;
}

export interface Envelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface OpenDocument {
  id: string;
  path: string;
  name: string;
  content: string;
  original: string;
  language: string;
}

export type Pane = 'files' | 'search' | 'editor';

export interface JumpTarget {
  docId: string;
  line: number;
  column: number;
  nonce: number;
}
