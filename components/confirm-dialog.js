"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

/**
 * Modal de confirmação no padrão v2.7 (substitui window.confirm).
 *
 * - role="alertdialog" + aria-modal, título e descrição ligados por aria-*.
 * - Esc e clique fora cancelam; Tab fica preso entre os botões; o foco volta ao
 *   elemento que abriu o modal.
 * - Foco inicial em "Cancelar" nas ações destrutivas (Enter não apaga sem querer).
 *
 * Uso:
 *   const [confirm, confirmDialog] = useConfirmDialog();
 *   if (!(await confirm({ title, message, confirmLabel, tone: "danger" }))) return;
 *   ...
 *   return <>{...}{confirmDialog}</>;
 */
export function useConfirmDialog() {
  const [request, setRequest] = useState(null);
  const resolverRef = useRef(null);

  const confirm = useCallback((options = {}) => {
    return new Promise((resolve) => {
      // Um pedido anterior ainda aberto é cancelado.
      if (resolverRef.current) resolverRef.current(false);
      resolverRef.current = resolve;
      setRequest({
        title: options.title || "Confirmar ação",
        message: options.message || "",
        details: Array.isArray(options.details) ? options.details.filter(Boolean) : [],
        confirmLabel: options.confirmLabel || "Confirmar",
        cancelLabel: options.cancelLabel || "Cancelar",
        tone: options.tone === "danger" ? "danger" : "default",
      });
    });
  }, []);

  const close = useCallback((result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setRequest(null);
    if (resolve) resolve(result);
  }, []);

  // Desmontar com o modal aberto equivale a cancelar.
  useEffect(() => () => resolverRef.current?.(false), []);

  const dialog = request ? <ConfirmDialog {...request} onClose={close} /> : null;
  return [confirm, dialog];
}

export function ConfirmDialog({ title, message, details = [], confirmLabel, cancelLabel, tone, onClose }) {
  const titleId = useId();
  const descId = useId();
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);

  useEffect(() => {
    const previouslyFocused = typeof document !== "undefined" ? document.activeElement : null;
    (tone === "danger" ? cancelRef.current : confirmRef.current)?.focus();

    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose(false);
      } else if (event.key === "Tab") {
        const focusables = [cancelRef.current, confirmRef.current].filter(Boolean);
        const index = focusables.indexOf(document.activeElement);
        event.preventDefault();
        const next = event.shiftKey
          ? focusables[(index - 1 + focusables.length) % focusables.length]
          : focusables[(index + 1) % focusables.length];
        next?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus();
      }
    };
  }, [onClose, tone]);

  return (
    <div
      className="modal-backdrop confirm-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose(false);
      }}
    >
      <div
        className={`confirm-dialog ${tone === "danger" ? "is-danger" : ""}`.trim()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="confirm-dialog-icon" aria-hidden="true">
          {tone === "danger" ? "!" : "?"}
        </div>
        <div className="confirm-dialog-body">
          <h2 id={titleId} className="confirm-dialog-title">
            {title}
          </h2>
          <div id={descId} className="confirm-dialog-message">
            {message && <p>{message}</p>}
            {details.length > 0 && (
              <ul className="confirm-dialog-details">
                {details.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="confirm-dialog-actions">
          <button ref={cancelRef} type="button" className="btn" onClick={() => onClose(false)}>
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`btn ${tone === "danger" ? "btn-danger" : "btn-primary"}`}
            onClick={() => onClose(true)}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
