import { useEffect, useMemo, useState } from 'preact/hooks';
import type { FileNode } from '../types';
import { Modal } from './Modal';

interface Props {
  tree: FileNode | null;
  loading: boolean;
  error: string | null;
  workspaceRoot: string;
  onRefresh: () => void;
  onChangeWorkspace: (path: string) => void;
  onOpenFile: (path: string) => void;
}

interface Row {
  node: FileNode;
  depth: number;
}

function collectRows(node: FileNode, expanded: Set<string>, depth = 0, out: Row[] = []): Row[] {
  for (const child of node.children ?? []) {
    out.push({ node: child, depth });
    if (child.is_dir && expanded.has(child.path)) {
      collectRows(child, expanded, depth + 1, out);
    }
  }
  return out;
}

export function FilesPane(props: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState(props.workspaceRoot);

  useEffect(() => {
    setDraft(props.workspaceRoot);
  }, [props.workspaceRoot]);

  useEffect(() => {
    setExpanded(new Set());
  }, [props.tree]);

  const rows = useMemo(
    () => (props.tree ? collectRows(props.tree, expanded) : []),
    [props.tree, expanded],
  );

  const toggleDir = (path: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  return (
    <section class="pane">
      <div class="pane-header">
        <div class="path-label">{props.workspaceRoot || 'sin workspace'}</div>
        <button
          class="btn"
          onClick={() => {
            setDraft(props.workspaceRoot);
            setDialogOpen(true);
          }}
        >
          Cambiar
        </button>
        <button class="btn" onClick={props.onRefresh}>Refrescar</button>
      </div>

      {props.loading ? <div class="progress" /> : <div class="divider" />}

      {props.error && <div class="error-box">Error: {props.error}</div>}
      {!props.tree && !props.loading && !props.error && <div class="empty">Sin archivos</div>}
      {props.tree && rows.length === 0 && !props.loading && <div class="empty">Workspace vacío</div>}

      {rows.length > 0 && (
        <ul class="tree">
          {rows.map(({ node, depth }) => {
            const isOpen = expanded.has(node.path);
            const hasChildren = node.is_dir && (node.children?.length ?? 0) > 0;
            const marker = hasChildren ? (isOpen ? '▾ ' : '▸ ') : (node.is_dir ? '▸ ' : '· ');
            return (
              <li key={node.path}>
                <button
                  class="tree-row"
                  style={{ paddingLeft: `${12 + depth * 16}px` }}
                  onClick={() => (node.is_dir ? toggleDir(node.path) : props.onOpenFile(node.path))}
                >
                  <span class={node.is_dir ? 'marker dir' : 'marker'}>{marker}</span>
                  <span class="tree-name">{node.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {dialogOpen && (
        <Modal title="Cambiar workspace" onClose={() => setDialogOpen(false)}>
          <p class="modal-text">Ruta absoluta de una carpeta accesible por la app.</p>
          <input
            class="input mono"
            value={draft}
            onInput={(event) => setDraft(event.currentTarget.value)}
          />
          <div class="modal-actions">
            <button class="btn muted" onClick={() => setDialogOpen(false)}>Cancelar</button>
            <button
              class="btn primary"
              onClick={() => {
                setDialogOpen(false);
                props.onChangeWorkspace(draft);
              }}
            >
              Abrir
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
