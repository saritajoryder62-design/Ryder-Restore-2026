"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

interface ConfirmDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  /** Replaces confirmLabel while onConfirm is running. */
  busyLabel: string;
  cancelLabel: string;
  /** Resolves with an error to show, or null when it worked and the dialog can close. */
  onConfirm: () => Promise<string | null>;
  onClose: () => void;
}

/**
 * Asks before anything that moves money or turns guests away. Mounted means
 * open: the parent renders it only while it wants an answer. A native modal
 * <dialog>, so focus is trapped and Esc backs out — except while the action is
 * in flight, so its result is never lost behind a closed dialog.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  busyLabel,
  cancelLabel,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
    // Start on the safe choice, so a stray Enter never confirms.
    cancelRef.current?.focus();
  }, []);

  async function confirm() {
    setBusy(true);
    setError(null);
    const problem = await onConfirm().catch(() => "That did not go through. Try again in a moment.");
    setBusy(false);
    if (problem) {
      setError(problem);
      return;
    }
    dialogRef.current?.close();
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (busy) event.preventDefault();
      }}
      onClose={onClose}
      className="confirm-dialog m-auto w-[min(30rem,calc(100vw-2rem))] rounded-3xl border border-clay bg-bone p-8 text-ink md:p-10"
    >
      <h2 id={titleId} className="font-display text-2xl font-light">
        {title}
      </h2>
      <div className="mt-4 space-y-3 text-sm leading-relaxed text-stone">{children}</div>

      {error && (
        <p role="alert" className="mt-5 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={confirm}
          disabled={busy}
          className="rounded-full bg-ember-700 px-6 py-3 text-sm font-medium text-bone transition-colors hover:bg-ember-600 disabled:cursor-not-allowed disabled:bg-clay disabled:text-stone"
        >
          {busy ? busyLabel : confirmLabel}
        </button>
        <button
          ref={cancelRef}
          type="button"
          onClick={() => dialogRef.current?.close()}
          disabled={busy}
          className="text-sm text-stone underline decoration-clay underline-offset-8 transition-colors hover:text-ink disabled:opacity-60"
        >
          {cancelLabel}
        </button>
      </div>
    </dialog>
  );
}
