import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, errorMessage } from './api';
import { defaultWorkspace, getPref, hasNativeBridge, installResolver, setPref } from './native';
import { basename, isDirty, relativeToRoot } from './text';
import type { FileNode, JumpTarget, OpenDocument, Pane, SearchHit, SearchOutcome } from './types';
import { EditorPane } from './ui/EditorPane';
import { FilesPane } from './ui/FilesPane';
import { Modal } from './ui/Modal';
import { SearchPane } from './ui/SearchPane';

installResolver();

const TREE_DEPTH = 4;
const MAX_SEARCH_RESULTS = 500;

export function App() {
  const [workspaceRoot, setWorkspaceRoot] = useState('');
  const [tree, setTree] = useState<FileNode | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [treeVersion, setTreeVersion] = useState(0);

  const [documents, setDocuments] = useState<OpenDocument[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [pane, setPane] = useState<Pane>('files');
  const [jump, setJump] = useState<JumpTarget | null>(null);

  const [coreVersion, setCoreVersion] = useState<string | null>(null);
  const [coreError, setCoreError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingClose, setPendingClose] = useState<OpenDocument | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchCase, setSearchCase] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchResult, setSearchResult] = useState<SearchOutcome | null>(null);
  const [searchRunning, setSearchRunning] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const jumpNonce = useRef(0);
  const documentsRef = useRef(documents);
  documentsRef.current = documents;
  const activeIdRef = useRef(activeDocId);
  activeIdRef.current = activeDocId;
  const paneRef = useRef(pane);
  paneRef.current = pane;
  const pendingCloseRef = useRef(pendingClose);
  pendingCloseRef.current = pendingClose;

  // Versión del núcleo y workspace inicial (preferencia guardada o por defecto).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const version = await api.version();
        if (!cancelled) setCoreVersion(version);
      } catch (error) {
        if (!cancelled) setCoreError(errorMessage(error));
      }
      if (cancelled) return;
      const stored = getPref('workspaceRoot');
      const initial = stored && stored.length > 0 ? stored : defaultWorkspace();
      if (!cancelled) setWorkspaceRoot(initial);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Carga/recarga del árbol cuando cambia el root o se pulsa Refrescar.
  useEffect(() => {
    if (!workspaceRoot) return;
    let cancelled = false;
    setTreeLoading(true);
    setTreeError(null);
    api.listTree(workspaceRoot, TREE_DEPTH)
      .then((node) => {
        if (cancelled) return;
        setTree(node);
        setTreeError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setTree(null);
        setTreeError(errorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setTreeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot, treeVersion]);

  // Auto-ocultar el mensaje.
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 4000);
    return () => window.clearTimeout(timer);
  }, [message]);

  // Botón atrás de Android: cierra modal, vuelve a Files, o sale.
  useEffect(() => {
    window.vsdroidBack = () => {
      if (pendingCloseRef.current) {
        setPendingClose(null);
        return true;
      }
      if (paneRef.current !== 'files') {
        setPane('files');
        return true;
      }
      return false;
    };
    return () => {
      delete window.vsdroidBack;
    };
  }, []);

  const activeDocument = useMemo(
    () => documents.find((doc) => doc.id === activeDocId) ?? null,
    [documents, activeDocId],
  );

  const changeWorkspace = useCallback(async (rawPath: string) => {
    const target = rawPath.trim();
    if (!target) return;
    try {
      await api.listTree(target, 0);
    } catch (error) {
      setMessage(`Workspace inválido: ${errorMessage(error)}`);
      return;
    }
    setPref('workspaceRoot', target);
    setDocuments([]);
    setActiveDocId(null);
    setJump(null);
    setSearchResult(null);
    setSearchError(null);
    setTree(null);
    setWorkspaceRoot(target);
    setPane('files');
    setMessage(`Workspace: ${target}`);
  }, []);

  const openFile = useCallback(async (path: string) => {
    if (documentsRef.current.some((doc) => doc.id === path)) {
      setActiveDocId(path);
      setPane('editor');
      return;
    }
    try {
      const file = await api.readFile(path);
      const document: OpenDocument = {
        id: file.path,
        path: file.path,
        name: basename(file.path),
        content: file.text,
        original: file.text,
        language: file.language,
      };
      setDocuments((current) =>
        current.some((doc) => doc.id === document.id) ? current : [...current, document],
      );
      setActiveDocId(document.id);
      setPane('editor');
    } catch (error) {
      setMessage(`No se pudo abrir: ${errorMessage(error)}`);
    }
  }, []);

  const openHit = useCallback(async (hit: SearchHit) => {
    const existing = documentsRef.current.some((doc) => doc.id === hit.path);
    if (!existing) {
      try {
        const file = await api.readFile(hit.path);
        const document: OpenDocument = {
          id: file.path,
          path: file.path,
          name: basename(file.path),
          content: file.text,
          original: file.text,
          language: file.language,
        };
        setDocuments((current) =>
          current.some((doc) => doc.id === document.id) ? current : [...current, document],
        );
      } catch (error) {
        setMessage(`No se pudo abrir: ${errorMessage(error)}`);
        return;
      }
    }
    jumpNonce.current += 1;
    setJump({ docId: hit.path, line: hit.line, column: hit.column, nonce: jumpNonce.current });
    setActiveDocId(hit.path);
    setPane('editor');
  }, []);

  const updateText = useCallback((id: string, content: string) => {
    setDocuments((current) =>
      current.map((doc) => (doc.id === id ? { ...doc, content } : doc)),
    );
  }, []);

  const saveActive = useCallback(async () => {
    const document = documentsRef.current.find((doc) => doc.id === activeIdRef.current);
    if (!document) return;
    const snapshot = document.content;
    try {
      const written = await api.writeFile(document.path, snapshot);
      setDocuments((current) =>
        current.map((doc) => (doc.id === document.id ? { ...doc, original: snapshot } : doc)),
      );
      setMessage(`Guardado: ${document.name} (${written.bytes} bytes)`);
    } catch (error) {
      setMessage(`No se pudo guardar: ${errorMessage(error)}`);
    }
  }, []);

  const closeDocument = useCallback((id: string) => {
    const remaining = documentsRef.current.filter((doc) => doc.id !== id);
    setDocuments(remaining);
    if (activeIdRef.current === id) {
      const next = remaining.length > 0 ? remaining[remaining.length - 1] : null;
      setActiveDocId(next ? next.id : null);
      if (!next) setPane('files');
    }
  }, []);

  const requestClose = useCallback(
    (id: string) => {
      const document = documentsRef.current.find((doc) => doc.id === id);
      if (!document) return;
      if (isDirty(document)) setPendingClose(document);
      else closeDocument(id);
    },
    [closeDocument],
  );

  const confirmClose = useCallback(() => {
    const target = pendingClose;
    setPendingClose(null);
    if (target) closeDocument(target.id);
  }, [pendingClose, closeDocument]);

  const runSearch = useCallback(async () => {
    if (!searchQuery) {
      setSearchResult(null);
      setSearchError(null);
      return;
    }
    setSearchRunning(true);
    setSearchError(null);
    try {
      const result = await api.search(
        workspaceRoot,
        searchQuery,
        searchCase,
        searchRegex,
        MAX_SEARCH_RESULTS,
      );
      setSearchResult(result);
    } catch (error) {
      setSearchResult(null);
      setSearchError(errorMessage(error));
    } finally {
      setSearchRunning(false);
    }
  }, [searchQuery, workspaceRoot, searchCase, searchRegex]);

  const selectDocument = useCallback((id: string) => {
    setActiveDocId(id);
    setPane('editor');
  }, []);

  return (
    <div class="app">
      <header class="topbar">
        <span class="brand">vsdroid</span>
        <nav class="bar-group">
          <BarButton label="Files" active={pane === 'files'} onClick={() => setPane('files')} />
          <BarButton label="Search" active={pane === 'search'} onClick={() => setPane('search')} />
          {activeDocument && (
            <BarButton label="Editor" active={pane === 'editor'} onClick={() => setPane('editor')} />
          )}
        </nav>
        <div class="spacer" />
        {activeDocument && isDirty(activeDocument) && (
          <BarButton label="Guardar" active onClick={() => void saveActive()} />
        )}
        {coreError && <span class="core-warn">core n/a</span>}
      </header>

      {message && (
        <button class="message-bar" onClick={() => setMessage(null)}>{message}</button>
      )}

      <main class="content">
        {pane === 'files' && (
          <FilesPane
            tree={tree}
            loading={treeLoading}
            error={treeError}
            workspaceRoot={workspaceRoot}
            onRefresh={() => setTreeVersion((value) => value + 1)}
            onChangeWorkspace={(path) => void changeWorkspace(path)}
            onOpenFile={(path) => void openFile(path)}
          />
        )}
        {pane === 'search' && (
          <SearchPane
            query={searchQuery}
            caseSensitive={searchCase}
            useRegex={searchRegex}
            running={searchRunning}
            error={searchError}
            result={searchResult}
            workspaceRoot={workspaceRoot}
            onQueryChange={setSearchQuery}
            onToggleCase={() => setSearchCase((value) => !value)}
            onToggleRegex={() => setSearchRegex((value) => !value)}
            onSearch={() => void runSearch()}
            onOpenHit={(hit) => void openHit(hit)}
          />
        )}
        {pane === 'editor' && (
          activeDocument ? (
            <EditorPane
              document={activeDocument}
              documents={documents}
              workspaceRoot={workspaceRoot}
              jump={jump}
              onSelectDocument={selectDocument}
              onCloseDocument={requestClose}
              onChange={(text) => updateText(activeDocument.id, text)}
              onSave={() => void saveActive()}
            />
          ) : (
            <div class="empty">Abre un archivo desde Files</div>
          )
        )}
      </main>

      <footer class="statusbar">
        <span class="status-path">
          {activeDocument
            ? relativeToRoot(workspaceRoot, activeDocument.path)
            : workspaceRoot || 'sin workspace'}
        </span>
        <span class={`status-core${coreError ? ' warn' : ''}`}>
          core {coreVersion ?? 'n/a'}{hasNativeBridge() ? '' : ' · mock'}
        </span>
      </footer>

      {pendingClose && (
        <Modal title="Descartar cambios" onClose={() => setPendingClose(null)}>
          <p class="modal-text">
            «{pendingClose.name}» tiene cambios sin guardar. ¿Cerrar sin guardar?
          </p>
          <div class="modal-actions">
            <button class="btn muted" onClick={() => setPendingClose(null)}>Cancelar</button>
            <button class="btn danger" onClick={confirmClose}>Descartar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function BarButton(props: { label: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      class={`bar-btn${props.active ? ' active' : ''}`}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
}
