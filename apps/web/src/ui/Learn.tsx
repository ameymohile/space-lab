import { memo, useEffect, useId, useRef, useState } from "react";
import {
  type Classification,
  type Entry,
  getBodyEntry,
  getEntry,
  getStarKindEntry,
  getTemplateEntry,
} from "../education/lab";
import type { Body } from "../model";
import type { BuilderOption } from "../sim/protocol";
import { spectralClass } from "./Readout";

/** Concepts that can open in the panel from any body (education-unit scans this list). */
const TOPICS = [
  "newtonian-gravity",
  "velocity-verlet",
  "barycenter",
  "synthetic-phases",
  "scale",
  // TASK-0031: builder and derived-value topics.
  "main-sequence",
  "spectral-classes",
  "binary-stars",
  "black-holes",
  "super-earths",
  "mini-neptunes",
  "hot-jupiters",
  "ocean-worlds",
  "osculating-orbits",
  "equilibrium-temperature",
  "habitable-zone",
  "collisions-merging",
  "close-encounters",
  "horizons-epoch",
  "system-masses",
] as const;
type Topic = (typeof TOPICS)[number];

/** The Learn panel's heading, a target of the inspector's section index (HCI-M1b N8). */
export const LEARN_HEADING_ID = "learn-heading";

/** The same topics in labelled groups, so the list stays scannable. */
const TOPIC_GROUPS: readonly { label: string; ids: readonly Topic[] }[] = [
  {
    label: "Concepts",
    ids: ["newtonian-gravity", "velocity-verlet", "barycenter", "synthetic-phases", "scale"],
  },
  { label: "Stars", ids: ["main-sequence", "spectral-classes", "binary-stars", "black-holes"] },
  {
    label: "Planet archetypes",
    ids: ["super-earths", "mini-neptunes", "hot-jupiters", "ocean-worlds"],
  },
  {
    label: "Orbits, climate and events",
    ids: [
      "osculating-orbits",
      "equilibrium-temperature",
      "habitable-zone",
      "collisions-merging",
      "close-encounters",
    ],
  },
  { label: "Real Solar System data", ids: ["horizons-epoch", "system-masses"] },
];

/** Builder bodies are named "<Template> N" (wasm-v1.3). */
const BUILDER_SUFFIX = /\s\d+$/;
/** wasm-v1.3 star kinds, by id. */
const STAR_KIND = { redDwarf: 0, sunLike: 1, fType: 2, bType: 3, presentSun: 4, blackHole: 5 };

/**
 * The selected body's entry: its own by name, else its template's or star kind's topic.
 * Snapshots carry no template or star-kind id (lab_body field 11 is not exposed), so the template
 * is matched by the "<Template> N" name and a star by its kind, provenance and spectral class.
 */
export function bodyEntry(
  body: Body,
  templates: readonly BuilderOption[],
): { entry: Entry | undefined; own: boolean } {
  const own = getBodyEntry(body.name);
  if (own) return { entry: own, own: true };
  if (body.kind === "blackHole")
    return { entry: getStarKindEntry(STAR_KIND.blackHole), own: false };
  if (body.kind === "star") {
    if (body.stellarProvenance === "observed")
      return { entry: getStarKindEntry(STAR_KIND.presentSun), own: false };
    const kind =
      { M: STAR_KIND.redDwarf, F: STAR_KIND.fType, B: STAR_KIND.bType }[
        spectralClass(body.teffK) ?? ""
      ] ?? STAR_KIND.sunLike;
    return { entry: getStarKindEntry(kind), own: false };
  }
  const prefix = body.name.replace(BUILDER_SUFFIX, "");
  const template = templates.find((t) => t.name === prefix);
  const entry = (template && getTemplateEntry(template.id)) ?? getBodyEntry(prefix);
  return { entry, own: false };
}

const CLASS_LABEL: Record<Classification, string> = {
  observed: "Observed",
  "established-theory": "Established theory",
  approximation: "Approximation",
  generated: "Generated",
  hypothetical: "Hypothetical",
  artistic: "Artistic display choice",
};

/**
 * The selected body's explanation, with concept topics that open in the same panel.
 * Key it by body name so the topic history resets when the selection changes.
 */
type LearnProps = { body: Body; templates: readonly BuilderOption[] };

/**
 * TASK-0062: only these body fields choose the entry (bodyEntry), so a snapshot that moves the
 * body without changing them does not re-render the panel.
 */
const sameEntry = (a: LearnProps, b: LearnProps) =>
  a.templates === b.templates &&
  a.body.name === b.body.name &&
  a.body.kind === b.body.kind &&
  a.body.stellarProvenance === b.body.stellarProvenance &&
  a.body.teffK === b.body.teffK;

export const Learn = memo(function Learn({ body, templates }: LearnProps) {
  const bodyName = body.name;
  const [stack, setStack] = useState<string[]>([]);
  const navigated = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const headingId = LEARN_HEADING_ID;

  const topicId = stack.at(-1);
  const resolved = topicId ? null : bodyEntry(body, templates);
  const entry = topicId ? getEntry(topicId) : resolved?.entry;
  const previousId = stack.at(-2);
  const backTitle = previousId ? (getEntry(previousId)?.title ?? previousId) : bodyName;

  // Keyboard and screen reader users land on the new heading, not on a removed button.
  useEffect(() => {
    if (!navigated.current) return;
    navigated.current = false;
    headingRef.current?.focus();
  });

  const open = (id: string) => {
    navigated.current = true;
    setStack((s) => [...s, id]);
  };
  const back = () => {
    navigated.current = true;
    setStack((s) => s.slice(0, -1));
  };

  const title = entry?.title ?? (topicId ? "Topic" : bodyName);
  const topicCount = TOPIC_GROUPS.reduce(
    (n, group) => n + group.ids.filter((id) => id !== topicId && getEntry(id)).length,
    0,
  );

  return (
    <section className="learn" aria-labelledby={headingId}>
      <h3 id={headingId} ref={headingRef} tabIndex={-1}>
        Learn: {title}
      </h3>
      {stack.length > 0 && (
        <button type="button" className="btn btn-small learn-back" onClick={back}>
          <span aria-hidden="true">←</span> Back to {backTitle}
        </button>
      )}
      {resolved && entry && !resolved.own && (
        <p className="hint">
          {bodyName} has no entry of its own, so this is the general topic for its type.
        </p>
      )}
      {entry ? (
        <EntryView entry={entry} />
      ) : (
        <p className="hint">An explanation for {title} is unavailable.</p>
      )}
      {/* HCI-M1b N8: the topic list is folded, so it no longer puts ~20 tab stops between
          the selected body and the Library. */}
      <details className="learn-more">
        <summary>More topics ({topicCount})</summary>
        {TOPIC_GROUPS.map((group, g) => (
          <div className="learn-topics" key={group.label}>
            <p className="learn-label" id={`${headingId}-topics-${g}`}>
              {group.label}
            </p>
            <ul aria-labelledby={`${headingId}-topics-${g}`}>
              {group.ids
                .filter((id) => id !== topicId && getEntry(id))
                .map((id) => (
                  <li key={id}>
                    <button type="button" className="btn btn-small" onClick={() => open(id)}>
                      {getEntry(id)?.title ?? id}
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </details>
    </section>
  );
}, sameEntry);

function EntryView({ entry }: { entry: Entry }) {
  return (
    <>
      <p className="learn-badge">
        <span className="tag">
          <span className="sr-only">Classification: </span>
          {CLASS_LABEL[entry.classification]}
        </span>
      </p>
      <p>{entry.beginner}</p>

      <details className="learn-advanced">
        <summary>Advanced</summary>
        <p>{entry.advanced}</p>
        {entry.equations && entry.equations.length > 0 && (
          <ul className="learn-equations" aria-label="Equations">
            {entry.equations.map((eq) => (
              <li key={eq.plain}>
                <code className="equation">{eq.plain}</code>
                <p className="hint">{eq.meaning}</p>
              </li>
            ))}
          </ul>
        )}
      </details>

      <List label="Established" items={entry.established} />
      <List label="Limitations" items={entry.limitations} />

      {entry.sources.length > 0 && (
        <div>
          <p className="learn-label">Sources</p>
          <ul className="learn-sources">
            {entry.sources.map((src) => (
              <li key={src.url}>
                <a href={src.url} target="_blank" rel="noopener noreferrer">
                  {src.title}
                  <span aria-hidden="true"> ↗</span>
                  <span className="sr-only"> (external site, opens in a new tab)</span>
                </a>
                <span className="hint"> {src.publisher}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function List({ label, items }: { label: string; items: readonly string[] }) {
  const id = useId();
  if (items.length === 0) return null;
  return (
    <div>
      <p className="learn-label" id={id}>
        {label}
      </p>
      <ul className="learn-list" aria-labelledby={id}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
