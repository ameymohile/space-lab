import { type ReactNode, useId, useState } from "react";
import { fieldHelp } from "../education/fieldHelp";

export type HelpField = keyof typeof fieldHelp;

/**
 * Click or keyboard toggle for one value's or label's help sentence. No hover-only tooltip.
 * Renders inside a <dt> or <li>: the text wraps onto its own line below the label.
 * TASK-0109 (WALKTHROUGH-0100 M6): the mode bar and legend use it too, for the technical label
 * behind a plain one. The help is any children (a label built from values that change, such as
 * a date or the scale mode), then the field's sentence; give at least one of the two.
 */
export function FieldHelp({
  field,
  label,
  children,
}: {
  field?: HelpField;
  label: string;
  children?: ReactNode;
}) {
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
        {children}
        {field !== undefined && children !== undefined && " "}
        {field !== undefined && fieldHelp[field]}
      </span>
    </>
  );
}
