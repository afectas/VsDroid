import { relativeToRoot } from '../text';
import type { SearchHit, SearchOutcome } from '../types';

interface Props {
  query: string;
  caseSensitive: boolean;
  useRegex: boolean;
  running: boolean;
  error: string | null;
  result: SearchOutcome | null;
  workspaceRoot: string;
  onQueryChange: (value: string) => void;
  onToggleCase: () => void;
  onToggleRegex: () => void;
  onSearch: () => void;
  onOpenHit: (hit: SearchHit) => void;
}

export function SearchPane(props: Props) {
  const summary = props.result
    ? `${props.result.hits.length} ${props.result.hits.length === 1 ? 'resultado' : 'resultados'} · ${props.result.files_scanned} archivos escaneados${props.result.limit_reached ? ' · límite alcanzado' : ''}`
    : '';

  return (
    <section class="pane">
      <div class="search-bar">
        <input
          class="input mono search-input"
          type="search"
          placeholder="Buscar en el workspace"
          value={props.query}
          onInput={(event) => props.onQueryChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              props.onSearch();
            }
          }}
        />
        <button
          class={`btn toggle${props.caseSensitive ? ' on' : ''}`}
          aria-pressed={props.caseSensitive}
          onClick={props.onToggleCase}
        >
          Aa
        </button>
        <button
          class={`btn toggle${props.useRegex ? ' on' : ''}`}
          aria-pressed={props.useRegex}
          onClick={props.onToggleRegex}
        >
          .*
        </button>
        <button class="btn primary" onClick={props.onSearch}>Buscar</button>
      </div>

      {props.running ? <div class="progress" /> : <div class="divider" />}

      {props.error && <div class="error-box">Error: {props.error}</div>}
      {!props.result && !props.running && !props.error && (
        <div class="empty">Escribe una consulta y pulsa Buscar</div>
      )}

      {props.result && (
        <>
          <div class="search-summary">{summary}</div>
          {props.result.hits.length === 0 ? (
            <div class="empty">Sin resultados</div>
          ) : (
            <ul class="hits">
              {props.result.hits.map((hit, index) => (
                <li key={`${hit.path}:${hit.line}:${hit.column}:${index}`}>
                  <button class="hit" onClick={() => props.onOpenHit(hit)}>
                    <span class="hit-loc">
                      {relativeToRoot(props.workspaceRoot, hit.path)}:{hit.line}:{hit.column}
                    </span>
                    <span class="hit-preview">{hit.preview}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
