import type { ComponentChildren } from 'preact';

interface Props {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}

export function Modal(props: Props) {
  return (
    <div
      class="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <div class="modal" role="dialog" aria-modal="true" aria-label={props.title}>
        <h2 class="modal-title">{props.title}</h2>
        {props.children}
      </div>
    </div>
  );
}
