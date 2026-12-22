import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { LABS, type Lab, type LabId, labFor } from "../routes";

// TASK-0052: one navigation across the experiences, used in every page header. The labs, their
// order and hash patterns come from routes.ts, which main.tsx routes with (TASK-0063).
export type { LabId };

/** Narrow widths, or wide ones at 200% text (em in a media query follows the user's text size). */
const NARROW_QUERY = "(max-width: 900px), (max-width: 56.25em)";
const subscribeNarrow = (onChange: () => void) => {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const useNarrow = () =>
  useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW_QUERY).matches);

// A lab's chunk starts loading when its link is hovered, focused or touched (TASK-0099), so it has
// usually arrived by the click and the page renders without React's Suspense fallback, which
// stays up for at least 300 ms once shown (routes.ts, page()). A failed load is not reported
// here: the click retries it and the page's error boundary shows the failure.
const warm = (lab: Lab) => {
  lab.preload().catch(() => undefined);
};

// The lab shown last, shared by every LabsNav. Null until the first page shows, so the initial
// load never moves focus; after that, arriving at a different lab moves focus to its h1.
let shownLab: LabId | null = null;

export function LabsNav({ current }: { current: LabId }) {
  const narrow = useNarrow();
  const navRef = useRef<HTMLElement>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    const arrive = () => {
      if (labFor(window.location.hash) !== current || shownLab === current) return;
      const first = shownLab === null;
      shownLab = current;
      if (first) return;
      // The solar system lab stays mounted while hidden; wait a frame for it to be shown.
      requestAnimationFrame(() => {
        const header = navRef.current?.closest("header");
        const heading = header?.querySelector("h1") ?? document.querySelector("main");
        // A deep link to a section (#/relativity/lensing) keeps the page's own section focus.
        const section = /^#\/[a-z-]+\/./.test(window.location.hash);
        if (!section && heading instanceof HTMLElement) {
          if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
          heading.focus();
        }
        setAnnouncement(`${LABS.find((l) => l.id === current)?.label} page`);
      });
    };
    arrive();
    window.addEventListener("hashchange", arrive);
    return () => window.removeEventListener("hashchange", arrive);
  }, [current]);

  const close = (focusSummary: boolean) => {
    const details = detailsRef.current;
    if (!details?.open) return;
    details.open = false;
    if (focusSummary) details.querySelector("summary")?.focus();
  };

  const links = (
    <ul className="labs-nav-list">
      {LABS.map((lab) => (
        <li key={lab.id}>
          <a
            href={lab.hash}
            aria-current={lab.id === current ? "page" : undefined}
            onClick={() => close(false)}
            onPointerEnter={() => warm(lab)}
            onFocus={() => warm(lab)}
            onTouchStart={() => warm(lab)}
          >
            {lab.label}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <nav ref={navRef} className="labs-nav" aria-label="Labs">
      {narrow ? (
        <details
          ref={detailsRef}
          onKeyDown={(e) => {
            if (e.key === "Escape" && detailsRef.current?.open) {
              e.preventDefault();
              close(true);
            }
          }}
        >
          <summary>Labs</summary>
          {links}
        </details>
      ) : (
        links
      )}
      <p className="sr-only" role="status">
        {announcement}
      </p>
    </nav>
  );
}
