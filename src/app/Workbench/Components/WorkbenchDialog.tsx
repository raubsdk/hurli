import { useCallback, useEffect, useRef } from "react";
import type { Modal } from "@artisansdk/workbench";
import { useWorkbench } from "@artisansdk/workbench/react";
import { X } from "lucide-react";

export function WorkbenchDialog({ modal }: { modal: Modal }) {
  const workbench = useWorkbench();
  const dialog = useRef<HTMLDialogElement>(null);
  const dismissGuard = useRef<(() => void) | null>(null);
  const guard = useCallback((handler: (() => void) | null) => {
    dismissGuard.current = handler;
  }, []);
  const close = () => workbench.closeModal();
  const dismiss = () => (dismissGuard.current ? dismissGuard.current() : close());
  const Content = modal.component;

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    element?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="hurli-dialog"
      data-modal={modal.id}
      aria-label={modal.label ?? modal.id}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dismiss();
      }}
    >
      <header className="flex items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-sm font-medium">{modal.label ?? modal.id}</h2>
        <button type="button" className="collection-action -mr-2 text-muted hover:text-foreground" aria-label="Close dialog" data-tooltip="Close dialog" onClick={dismiss}>
          <X size={14} aria-hidden="true" />
        </button>
      </header>
      <Content close={close} guard={guard} emit={(event, payload) => workbench.emit(event, payload)} />
    </dialog>
  );
}
