import { type ComponentProps, memo, type ReactNode, useEffect, useId, useRef } from "react";
import { DASH, scientific, superscript } from "./format";

/**
 * Scientific notation that reads correctly to screen readers ("5.972 times ten to the 24").
 * Memoised (TASK-0062): a value that a snapshot did not change is not formatted again.
 */
export const Sci = memo(function Sci({
  value,
  unit,
}: {
  value: number | null | undefined;
  unit?: string;
}) {
  const s = scientific(value);
  if (!s) return <span className="num">{DASH}</span>;
  const suffix = unit ? ` ${unit}` : "";
  if (s.exponent === 0)
    return (
      <span className="num">
        {s.mantissa}
        {suffix}
      </span>
    );
  return (
    <span className="num">
      <span aria-hidden="true">
        {s.mantissa} × 10{superscript(s.exponent)}
        {suffix}
      </span>
      <span className="sr-only">
        {s.mantissa} times ten to the {s.exponent}
        {suffix}
      </span>
    </span>
  );
});

export type Classification =
  | "Measured (JPL/NASA)"
  | "Derived from JPL GM and G"
  | "Observed (JPL Horizons)"
  | "System mass"
  | "Generated"
  | "Simulated"
  | "Edited starting value"
  | "Idealized"
  | "Visual exaggeration"
  | "Numerical check";

/**
 * An input that re-renders only when its own props change (TASK-0062). Panels that re-render with
 * every snapshot use it with stable handlers: React re-sets the name and type attributes of each
 * input it re-renders, which costs a style and layout pass.
 */
export const StableInput = memo(function StableInput(props: ComponentProps<"input">) {
  return <input {...props} />;
});

/** Provenance is carried by text, never by colour alone. */
export const Tag = memo(function Tag({ kind }: { kind: Classification }) {
  return <span className="tag">{kind}</span>;
});

type ConfirmProps = {
  open: boolean;
  /** Visible heading. Wrap learner-supplied names in <bdi> (scenario-v1 displayed-name safety). */
  title: ReactNode;
  /**
   * The dialog's accessible name as a plain string, when the title holds markup such as <bdi>.
   * Without it the dialog is named by the heading.
   */
  label?: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
};

/** Native modal dialog: Escape cancels, focus returns to the element that opened it. */
export function ConfirmDialog({
  open,
  title,
  label,
  children,
  confirmLabel,
  onConfirm,
  onClose,
}: ConfirmProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const opener = useRef<HTMLElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const closed = () => {
      // The opener may have been removed (e.g. the body it removed); then the caller moves focus.
      if (opener.current?.isConnected) opener.current.focus();
      opener.current = null;
      close.current();
    };
    dialog.addEventListener("close", closed);
    return () => dialog.removeEventListener("close", closed);
  }, []);

  return (
    <dialog
      ref={ref}
      className="confirm"
      aria-label={label}
      aria-labelledby={label === undefined ? titleId : undefined}
    >
      <h2 id={titleId}>{title}</h2>
      <div className="confirm-body">{children}</div>
      <div className="confirm-actions">
        <button type="button" className="btn" onClick={() => ref.current?.close()}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            onConfirm();
            ref.current?.close();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
