import type {
  Envelope,
  FileNode,
  ReadFileResult,
  SearchHit,
  SearchOutcome,
  WriteFileResult,
} from './types';

/** Backend en memoria para desarrollar la UI en navegador sin Android. */

const ROOT = '/mock/workspace';
const IGNORED = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'target', 'build', '.gradle',
  '.idea', '.cache', 'dist', '__pycache__', '.dart_tool', 'venv', '.venv',
]);

const files = new Map<string, string>([
  [`${ROOT}/welcome.md`, '# vsdroid\n\nFrontend TypeScript en modo navegador (backend simulado).\n\n- Files\n- Search\n- Editor\n'],
  [`${ROOT}/src/main.rs`, 'fn main() {\n    let core = "vsdroid-core";\n    println!("hola desde {core}");\n}\n'],
  [`${ROOT}/src/lib.rs`, 'pub fn needle() -> &\'static str {\n    "needle"\n}\n'],
]);

const EXT_LANG: Record<string, string> = {
  rs: 'rust', kt: 'kotlin', kts: 'kotlin', java: 'java', js: 'javascript',
  mjs: 'javascript', ts: 'typescript', tsx: 'tsx', jsx: 'jsx', json: 'json',
  md: 'markdown', py: 'python', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', go: 'go',
  html: 'html', css: 'css', scss: 'scss', xml: 'xml', yaml: 'yaml', yml: 'yaml',
  toml: 'toml', sh: 'shell', sql: 'sql', txt: 'plaintext',
};

function languageFor(path: string): string {
  const name = path.split('/').pop() ?? '';
  if (name === 'Makefile') return 'makefile';
  if (name === 'Dockerfile') return 'dockerfile';
  if (name === '.gitignore') return 'ignore';
  const ext = name.includes('.') ? name.split('.').pop() ?? '' : '';
  return EXT_LANG[ext] ?? 'plaintext';
}

function ok<T>(data: T): Envelope<T> {
  return { ok: true, data };
}

function fail<T>(error: string): Envelope<T> {
  return { ok: false, error };
}

function normalizeRoot(root: string): string {
  return root.replace(/\/+$/, '') || '/';
}

function childrenOf(dir: string): FileNode[] {
  const prefix = `${dir}/`;
  const names = new Map<string, { isDir: boolean; path: string }>();
  for (const path of files.keys()) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    if (rest.length === 0) continue;
    const slash = rest.indexOf('/');
    const name = slash >= 0 ? rest.slice(0, slash) : rest;
    if (IGNORED.has(name)) continue;
    names.set(name, { isDir: slash >= 0, path: `${dir}/${name}` });
  }
  return [...names.entries()]
    .map(([name, info]) => ({ name, info }))
    .sort((a, b) => {
      if (a.info.isDir !== b.info.isDir) return a.info.isDir ? -1 : 1;
      const lower = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      return lower !== 0 ? lower : a.name.localeCompare(b.name);
    })
    .map(({ name, info }) => {
      const node: FileNode = { name, path: info.path, is_dir: info.isDir };
      if (info.isDir) node.children = [];
      return node;
    });
}

function buildNode(dir: string, depthLeft: number): FileNode[] {
  const nodes = childrenOf(dir);
  for (const node of nodes) {
    if (!node.is_dir) continue;
    if (depthLeft > 1) {
      node.children = buildNode(node.path, depthLeft - 1);
    } else {
      delete node.children;
    }
  }
  return nodes;
}

function listTree(root: string, maxDepth: number): Envelope<FileNode> {
  const base = normalizeRoot(root);
  if (base !== ROOT) return fail(`no existe: ${root}`);
  const depth = Math.max(0, Math.min(maxDepth, 8));
  const name = base.split('/').pop() ?? base;
  const node: FileNode = { name, path: base, is_dir: true };
  if (depth > 0) node.children = buildNode(base, depth);
  return ok(node);
}

function readFile(path: string): Envelope<ReadFileResult> {
  const content = files.get(path);
  if (content === undefined) return fail(`no existe: ${path}`);
  return ok({ path, text: content, language: languageFor(path), size: new TextEncoder().encode(content).length });
}

function writeFile(path: string, content: string): Envelope<WriteFileResult> {
  if (!path.startsWith(`${ROOT}/`)) return fail(`fuera del workspace: ${path}`);
  files.set(path, content);
  return ok({ path, bytes: new TextEncoder().encode(content).length });
}

function search(root: string, query: string, caseSensitive: boolean, useRegex: boolean, maxResults: number): Envelope<SearchOutcome> {
  const base = normalizeRoot(root);
  if (query.length === 0) return fail('consulta de búsqueda vacía');
  let pattern: RegExp;
  try {
    const source = useRegex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pattern = new RegExp(source, caseSensitive ? 'g' : 'gi');
  } catch (error) {
    return fail(`regex inválida: ${error instanceof Error ? error.message : String(error)}`);
  }
  const limit = maxResults > 0 ? Math.min(maxResults, 5000) : 500;
  const hits: SearchHit[] = [];
  let scanned = 0;
  let limitReached = false;
  for (const [path, content] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!path.startsWith(`${base}/`)) continue;
    if (new TextEncoder().encode(content).length > 1_000_000) continue;
    scanned += 1;
    const lines = content.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].replace(/\r$/, '');
      pattern.lastIndex = 0;
      let match = pattern.exec(line);
      while (match !== null) {
        if (match[0].length === 0) {
          pattern.lastIndex += 1;
          match = pattern.exec(line);
          continue;
        }
        if (hits.length >= limit) {
          limitReached = true;
          break;
        }
        hits.push({
          path,
          line: index + 1,
          column: [...line.slice(0, match.index)].length + 1,
          length: [...match[0]].length,
          preview: line.trim().replace(/\t/g, ' '),
        });
        match = pattern.exec(line);
      }
      if (limitReached) break;
    }
    if (limitReached) break;
  }
  return ok({ hits, files_scanned: scanned, limit_reached: limitReached });
}

function str(args: Record<string, unknown>, key: string): string | null {
  return typeof args[key] === 'string' ? (args[key] as string) : null;
}

export function mockInvoke<T>(op: string, args: Record<string, unknown>): Envelope<T> {
  let result: Envelope<unknown>;
  switch (op) {
    case 'version':
      result = ok('0.1.0-mock');
      break;
    case 'listTree': {
      const root = str(args, 'root');
      result = root === null ? fail('falta root') : listTree(root, Number(args.maxDepth ?? 4));
      break;
    }
    case 'readFile': {
      const path = str(args, 'path');
      result = path === null ? fail('falta path') : readFile(path);
      break;
    }
    case 'writeFile': {
      const path = str(args, 'path');
      const content = str(args, 'content');
      result = path === null || content === null ? fail('faltan path/content') : writeFile(path, content);
      break;
    }
    case 'search': {
      const root = str(args, 'root');
      const query = str(args, 'query');
      result = root === null || query === null
        ? fail('faltan root/query')
        : search(root, query, Boolean(args.caseSensitive), Boolean(args.useRegex), Number(args.maxResults ?? 500));
      break;
    }
    case 'language': {
      const path = str(args, 'path');
      result = path === null ? fail('falta path') : ok(languageFor(path));
      break;
    }
    default:
      result = fail(`operación desconocida: ${op}`);
  }
  return result as Envelope<T>;
}
