import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// TASK-0061: first-visit orientation. A small non-modal card offers a six-step tour of the
// real controls; a "Take the tour" button under the section index offers it again later.
//
// HCI choices (docs/tasks/TASK-0061-first-visit-tour.md):
// - Focus goes to the real control at each step, not into the bubble, so the learner can try
//   the control there and then (training wheels, not a slideshow). A modal dialog would have
//   to contain focus, so the bubble is a labelled non-modal region instead. Its title and text
//   are attached to the focused control with aria-describedby, so a screen reader reads them
//   with the control's own name and state.
// - Like the HTML popover, the bubble sits in the tab order right after the control: Tab from
//   the control reaches Back / Next, Shift+Tab returns. Nothing is trapped and nothing is
//   dimmed; Escape ends the tour from anywhere and focus returns to where it was.
// - The only storage is the seen flag. Without storage the card shows once per page session.

export const TOUR_SEEN_KEY = "space-lab.tour-seen";
let seenThisSession = false;

function readSeen(): boolean {
  if (seenThisSession) return true;
  try {
    return window.localStorage.getItem(TOUR_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  seenThisSession = true;
  try {
    window.localStorage.setItem(TOUR_SEEN_KEY, "1");
  } catch {
    // Storage blocked or full: the session flag above still hides the card until reload.
  }
}

const visible = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement && el.getClientRects().length > 0;

/** The nearest scrolling ancestor below the page itself (the wide layout's inspector). */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const y = getComputedStyle(p).overflowY;
    if ((y === "auto" || y === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * Scrolls the target into view only if it is not already in view, inner scroller first, so the
 * page itself never moves for a control that is already on screen. On narrow screens the bubble
 * takes the lower part, so the target must sit in the upper half.
 */
function reveal(el: HTMLElement) {
  const vh = window.innerHeight;
  const room = document.documentElement.clientWidth < 640 ? vh * 0.5 : vh;
  const offset = (r: DOMRect, top: number, height: number) =>
    r.height > height * 0.8 ? r.top - top - 8 : r.top - top - (height - r.height) / 2;
  const scroller = scrollParent(el);
  if (scroller) {
    const c = scroller.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.top < c.top || r.bottom > c.bottom) scroller.scrollTop += offset(r, c.top, c.height);
  }
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > room) window.scrollBy(0, offset(r, 0, room));
}

type Step = Readonly<{
  title: string;
  text: string;
  /** The control that takes focus, or null when it is not on the page (the step is skipped). */
  target: () => HTMLElement | null;
  /** The area drawn around; defaults to the target. */
  frame?: (target: HTMLElement) => Element | null;
}>;

const STEPS: readonly Step[] = [
  {
    title: "Run the simulation",
    text: "Play starts simulated time and Pause stops it. The rate sets how much simulated time passes each real second. Fast rates take longer steps, which are less accurate; the Step size and energy drift readouts show the cost.",
    target: () => document.getElementById("play-button"),
    frame: (t) => t.closest("section.transport"),
  },
  {
    title: "Pick a body",
    text: "Choose a star, planet or moon here, or click it in the view. The inspector then shows that body.",
    target: () => document.querySelector<HTMLElement>('.picker input[name="body"]:checked'),
    frame: (t) => t.closest("fieldset"),
  },
  {
    title: "Read its derived values",
    text: "Orbit, climate and star values are calculated from the simulated state. Each has its unit and a label saying where it comes from.",
    target: () =>
      document.getElementById("derived-orbit-h") ?? document.getElementById("derived-star-h"),
    frame: (t) => t.closest("section"),
  },
  {
    title: "Build your own system",
    text: "Add stars, planets, moons or small bodies. Pause first; a change restarts the run from its new starting point, and Reset undoes it.",
    target: () => document.getElementById("build"),
  },
  {
    title: "Ask “What if?”",
    text: "Each experiment asks for your prediction, makes one change, then lets you compare. Reset undoes it.",
    target: () => document.getElementById("experiments-h"),
    frame: (t) => t.closest("section"),
  },
  {
    title: "Visit the other labs",
    text: "Black holes, the life of a star, nearby stars, galaxy collisions and wormholes each have a page. This lab pauses and keeps your run while you are away.",
    target: () => {
      const nav = document.querySelector(".labs-nav");
      const summary = nav?.querySelector("summary") ?? null;
      if (visible(summary)) return summary;
      const link = nav?.querySelector('a:not([aria-current="page"])') ?? null;
      return visible(link) ? link : null;
    },
    frame: (t) => t.closest(".labs-nav"),
  },
];

const TITLE_ID = "tour-title";
const TEXT_ID = "tour-text";
const DESCRIBED = `${TITLE_ID} ${TEXT_ID}`;

/** Attributes the tour added to a page element, so it can put them back exactly. */
type Borrowed = { el: HTMLElement; describedBy: string | null; addedTabIndex: boolean };

/** Memoised (TASK-0062): it takes no props, so a snapshot never re-renders it. */
export const Tour = memo(function Tour() {
  const [card, setCard] = useState(() => !readSeen());
  /** Indexes into STEPS that were on the page when the tour started; null when not touring. */
  const [steps, setSteps] = useState<number[] | null>(null);
  const [at, setAt] = useState(0);
  const entryRef = useRef<HTMLButtonElement>(null);
  const bubbleRef = useRef<HTMLElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const borrowed = useRef<Borrowed | null>(null);
  const frameEl = useRef<Element | null>(null);
  const [focusEntry, setFocusEntry] = useState(false);

  const release = useCallback(() => {
    const b = borrowed.current;
    borrowed.current = null;
    if (!b) return;
    // Put back the original description unless the page has changed it since.
    if (b.el.getAttribute("aria-describedby") === DESCRIBED) {
      if (b.describedBy === null) b.el.removeAttribute("aria-describedby");
      else b.el.setAttribute("aria-describedby", b.describedBy);
    }
    if (b.addedTabIndex) b.el.removeAttribute("tabindex");
  }, []);

  /** Draws the ring around the step's area and places the bubble where it covers least. */
  const place = useCallback(() => {
    const bubble = bubbleRef.current;
    const ring = ringRef.current;
    if (!bubble || !ring) return;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const frame = frameEl.current;
    const r = frame?.isConnected ? frame.getBoundingClientRect() : null;
    const onScreen = r && r.width > 0 && r.bottom > 0 && r.top < vh;
    if (r && onScreen) {
      const pad = 6;
      const top = Math.max(r.top - pad, 2);
      const left = Math.max(r.left - pad, 2);
      ring.style.top = `${top}px`;
      ring.style.left = `${left}px`;
      ring.style.width = `${Math.min(r.right + pad, vw - 2) - left}px`;
      ring.style.height = `${Math.min(r.bottom + pad, vh - 2) - top}px`;
      ring.hidden = false;
    } else ring.hidden = true;

    const w = bubble.offsetWidth;
    const h = bubble.offsetHeight;
    const gap = 16;
    const edge = 8;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
    let spot: { top: number; left: number } | null = null;
    if (r && onScreen && vw >= 640) {
      if (r.left > vw / 2 && r.left - gap - w >= edge)
        // Inspector targets: beside them, over the view, so the inspector stays readable.
        spot = { left: r.left - gap - w, top: clamp(r.top, edge, vh - h - edge) };
      else if (r.bottom + gap + h <= vh - edge)
        spot = { top: r.bottom + gap, left: clamp(r.left, edge, vw - w - edge) };
      else if (r.top - gap - h >= edge)
        spot = { top: r.top - gap - h, left: clamp(r.left, edge, vw - w - edge) };
    }
    if (spot) {
      bubble.removeAttribute("data-pinned");
      bubble.style.top = `${spot.top}px`;
      bubble.style.left = `${spot.left}px`;
    } else {
      // Narrow screens, 200% text or a tall area: a corner, with the target scrolled clear of it.
      bubble.setAttribute("data-pinned", "");
      bubble.style.top = "";
      bubble.style.left = "";
    }
  }, []);

  const end = useCallback(() => {
    release();
    frameEl.current = null;
    setSteps(null);
    const back = returnTo.current;
    returnTo.current = null;
    if (back?.isConnected && visible(back)) back.focus();
    else setFocusEntry(true);
  }, [release]);

  const start = (from: HTMLElement | null) => {
    markSeen();
    const available = STEPS.flatMap((s, i) => (visible(s.target()) ? [i] : []));
    if (available.length === 0) return;
    returnTo.current = from;
    setCard(false);
    setAt(0);
    setSteps(available);
  };

  const dismiss = () => {
    markSeen();
    setCard(false);
    setFocusEntry(true);
  };

  useEffect(() => {
    if (!focusEntry) return;
    setFocusEntry(false);
    entryRef.current?.focus();
  }, [focusEntry]);

  // Each step: borrow the target, move focus to it and scroll it into view.
  const stepIndex = steps?.[at];
  useLayoutEffect(() => {
    if (stepIndex === undefined) return;
    release();
    const step = STEPS[stepIndex];
    let target = step?.target() ?? null;
    if (target && (target as HTMLButtonElement).disabled) {
      // A disabled control cannot take focus; its area stands in for it.
      const area = step?.frame?.(target);
      target = area instanceof HTMLElement ? area : null;
    }
    if (!step || !target || !visible(target)) {
      // The control went away during the tour (the system changed): the bubble says it alone.
      frameEl.current = null;
      bubbleRef.current?.focus();
      place();
      return;
    }
    const addedTabIndex = !target.matches(
      "a[href], button, input, select, textarea, summary, [tabindex]",
    );
    borrowed.current = {
      el: target,
      describedBy: target.getAttribute("aria-describedby"),
      addedTabIndex,
    };
    if (addedTabIndex) target.setAttribute("tabindex", "-1");
    target.setAttribute("aria-describedby", DESCRIBED);
    frameEl.current = step.frame?.(target) ?? target;
    target.focus({ preventScroll: true });
    reveal(target);
    place();
  }, [stepIndex, place, release]);

  // While touring: Escape, Tab into the bubble, and keeping the ring on its area.
  const touring = steps !== null;
  useEffect(() => {
    if (!touring) return;
    let frame = 0;
    const queue = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        // A modal dialog opened meanwhile keeps its own Escape.
        if (e.target instanceof Element && e.target.closest("dialog[open]")) return;
        e.preventDefault();
        end();
        return;
      }
      if (e.key !== "Tab") return;
      const active = document.activeElement;
      const target = borrowed.current?.el;
      const buttons = [...(bubbleRef.current?.querySelectorAll("button") ?? [])];
      const onTarget =
        target &&
        (active === target ||
          (target instanceof HTMLInputElement &&
            target.type === "radio" &&
            active instanceof HTMLInputElement &&
            active.name === target.name));
      if (!e.shiftKey && onTarget && buttons[0]) {
        e.preventDefault();
        buttons[0].focus();
      } else if (e.shiftKey && active === buttons[0] && target?.isConnected) {
        e.preventDefault();
        target.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", queue);
    document.addEventListener("scroll", queue, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", queue);
      document.removeEventListener("scroll", queue, true);
    };
  }, [touring, place, end]);

  // Unmounting mid-tour (the engine reloads) leaves the page as it was.
  useEffect(() => release, [release]);

  const count = steps?.length ?? 0;
  const step = stepIndex === undefined ? null : STEPS[stepIndex];
  const last = at === count - 1;

  return (
    <>
      {card ? (
        <section className="tour-card" aria-labelledby="tour-card-h">
          <h2 id="tour-card-h">New here?</h2>
          <p>Take a 1-minute tour of the main controls. Escape ends it at any time.</p>
          <div className="tour-card-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={(e) => start(e.currentTarget)}
            >
              Take the tour
            </button>
            <button type="button" className="btn" onClick={dismiss}>
              No thanks
            </button>
          </div>
        </section>
      ) : (
        <p className="tour-entry">
          <button
            ref={entryRef}
            type="button"
            className="btn btn-small"
            onClick={(e) => (touring ? end() : start(e.currentTarget))}
          >
            {touring ? "End the tour" : "Take the tour"}
          </button>
        </p>
      )}
      {step &&
        createPortal(
          <>
            <div ref={ringRef} className="tour-ring" aria-hidden="true" hidden />
            <section
              ref={bubbleRef}
              className="tour-bubble"
              aria-labelledby={TITLE_ID}
              tabIndex={-1}
            >
              <h2 id={TITLE_ID}>
                <span className="tour-count">
                  Tour, step {at + 1} of {count}:
                </span>{" "}
                {step.title}
              </h2>
              <p id={TEXT_ID}>{step.text}</p>
              <p className="hint tour-keys">
                From the highlighted control, Tab reaches these buttons. Escape ends the tour.
              </p>
              <div className="tour-actions">
                {at > 0 && (
                  <button type="button" className="btn" onClick={() => setAt(at - 1)}>
                    Back
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => (last ? end() : setAt(at + 1))}
                >
                  {last ? "Done" : "Next"}
                </button>
                {!last && (
                  <button type="button" className="btn tour-end" onClick={end}>
                    End tour
                  </button>
                )}
              </div>
            </section>
          </>,
          document.body,
        )}
    </>
  );
});
