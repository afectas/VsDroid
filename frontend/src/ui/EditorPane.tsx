import { useEffect, useRef, useState } from 'preact/hooks';
import { isDirty, lineColToOffset, offsetToLineCol, relativeToRoot } from '../text';
import type { JumpTarget, OpenDocument } from '../types';

interface Props {
  document: OpenDocument;
  documents: OpenDocument[];
  workspaceRoot: string;
  jump: JumpTarget | null;
  onSelectDocument: (id: string) => void;
  onCloseDocument: (id: string) => void;
  onChange: (text: string) => void;
  onSave: () => void;
}

export function EditorPane(props: Props) {
  const { document } = props;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const dirty = isDirty(document);

  useEffect(() => {
    const element = textareaRef.current;
    if (element) element.focus();
  }, [document.id]);

  const jumpNonce = props.jump?.nonce ?? 0;
  useEffect(() => {
    const jump = props.jump;
    const element = textareaRef.current;
    if (!jump || !element || jump.docId !== document.id) return;
    const offset = lineColToOffset(document.content, jump.line, jump.column);
    element.focus();
    element.setSelectionRange(offset, offset);
    const lineHeight = Number.parseFloat(window.getComputedStyle(element).lineHeight) || 19;
    element.scrollTop = Math.max(0, (jump.line - 4) * lineHeight);
    setCursor({ line: jump.line, column: jump.column });
    // Solo debe reaccionar a un salto nuevo, no a cada tecla.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpNonce]);

  const syncCursor = () => {
    const element = textareaRef.current;
    if (!element) return;
    setCursor(offsetToLineCol(element.value, element.selectionStart ?? 0));
  };

  const handleInput = (event: Event) => {
    const element = event.currentTarget as HTMLTextAreaElement;
    props.onChange(element.value);
    setCursor(offsetToLineCol(element.value, element.selectionStart ?? 0));
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const element = event.currentTarget as HTMLTextAreaElement;
    if (event.key === 'Tab') {
      event.preventDefault();
      const start = element.selectionStart ?? 0;
      const end = element.selectionEnd ?? 0;
      const value = element.value;
      const next = value.slice(0, start) + '  ' + value.slice(end);
      props.onChange(next);
      const position = start + 2;
      requestAnimationFrame(() => {
        element.setSelectionRange(position, position);
        setCursor(offsetToLineCol(element.value, position));
      });
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      props.onSave();
    }
  };

  return (
    <section class="pane editor-pane">
      <div class="tabs">
        {props.documents.map((doc) => {
          const active = doc.id === document.id;
          return (
            <div key={doc.id} class={`tab${active ? ' active' : ''}`}>
              <button class="tab-name" onClick={() => props.onSelectDocument(doc.id)}>
                {doc.name}{isDirty(doc) ? ' •' : ''}
              </button>
              <button
                class="tab-close"
                aria-label={`Cerrar ${doc.name}`}
                onClick={() => props.onCloseDocument(doc.id)}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      <div class="editor-meta">
        <span class="editor-path">{relativeToRoot(props.workspaceRoot, document.path)}</span>
        <span class={dirty ? 'dirty' : ''}>
          {document.language} · Ln {cursor.line}, Col {cursor.column}{dirty ? ' · sin guardar' : ''}
        </span>
      </div>

      <textarea
        ref={textareaRef}
        class="editor"
        spellcheck={false}
        autocapitalize="off"
        autocomplete="off"
        autocorrect="off"
        wrap="off"
        value={document.content}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onClick={syncCursor}
        onKeyUp={syncCursor}
        onSelect={syncCursor}
      />
    </section>
  );
}
