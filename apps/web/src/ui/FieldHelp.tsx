import { useId, useState } from "react";
import { fieldHelp } from "../education/fieldHelp";

export type HelpField = keyof typeof fieldHelp;

/**
 * Click or keyboard toggle for one inspector value's help sentence. No hover-only tooltip.
 * Renders inside a <dt>: the text wraps onto its own line below the label.
 */
export function FieldHelp({ field, label }: { field: HelpField; label: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="btn btn-small help-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? "Hide help" : "Help"}
        <span className="sr-only"> about {label}</span>
      </button>
      <span id={id} className="field-help" hidden={!open}>
        {fieldHelp[field]}
      </span>
    </>
  );
}
