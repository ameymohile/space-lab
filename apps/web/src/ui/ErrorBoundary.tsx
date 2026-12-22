// Render-failure containment (SECURITY-0087 L2, TASK-0090). Without a boundary one render
// exception unmounts the whole root, including the hidden sandbox App and its unsaved run.
// main.tsx puts one boundary around App and one around each routed page, so a failing page shows
// this message in its place while every other part of the app stays mounted ("fail visibly").
import { Component, type ErrorInfo, type ReactNode, useEffect, useRef, useState } from "react";
import { LABS, labFor } from "../routes";

type Props = { part: string; children: ReactNode };
type State = { message: string | null };

/** A readable one-line message for any thrown value, bounded so a huge message cannot flood. */
export function failureText(error: unknown): string {
  let text: string;
  try {
    text = error instanceof Error ? error.message : String(error);
  } catch {
    text = "";
  }
  text = text.replace(/\s+/g, " ").trim().replace(/\.+$/, "");
  if ([...text].length > 200) text = `${[...text].slice(0, 200).join("")}…`;
  return text || "an unknown error";
}

/**
 * Test hook for tests/e2e/security.mjs: renders nothing unless same-origin script has set
 * `window.__SPACE_LAB_TEST_THROW__` to this part's name, in which case it throws during render.
 * Script that can set it can already do anything to the page, so it adds no capability.
 */
function ThrowProbe({ part }: { part: string }) {
  const target = (globalThis as { __SPACE_LAB_TEST_THROW__?: unknown }).__SPACE_LAB_TEST_THROW__;
  if (target === part) throw new Error(`Test failure injected into ${part}`);
  return null;
}

/**
 * CLAUDE-0092 L11: the failed page's own LabsNav is gone with it, so the fallback links to the
 * other labs first. Opening one keeps the hidden solar system run; Reload, the second option,
 * ends it. Plain links, not LabsNav, whose arrival focus handling would take focus from here.
 */
function Failure({ part, message }: { part: string; message: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // The lab that failed, fixed when it failed (a hidden boundary re-renders on later routes).
  const [failed] = useState(() => labFor(window.location.hash));
  // Move focus to the message so keyboard and screen reader users learn what happened.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} className="field-error app-failure" role="alert" tabIndex={-1}>
      <h2>Something went wrong</h2>
      <p>
        This part of Space Lab failed: <bdi>{message}</bdi>.
      </p>
      <p className="hint">Failed part: {part}. Other labs keep working:</p>
      <nav aria-label="Other labs">
        <ul>
          {LABS.filter((lab) => lab.id !== failed).map((lab) => (
            <li key={lab.id}>
              <a href={lab.hash}>
                {lab.id === "solar" ? `Go to the ${lab.label.toLowerCase()}` : lab.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <p className="hint">
        Or reload the page. Reloading ends the current solar system run: Restore last session brings
        back its saved changes, not its elapsed time or positions.
      </p>
      <button type="button" className="btn" onClick={() => window.location.reload()}>
        Reload the page
      </button>
    </div>
  );
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { message: null };

  static getDerivedStateFromError(error: unknown): State {
    return { message: failureText(error) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`Space Lab: ${this.props.part} failed to render`, error, info.componentStack);
  }

  override render() {
    if (this.state.message !== null) {
      return <Failure part={this.props.part} message={this.state.message} />;
    }
    return (
      <>
        <ThrowProbe part={this.props.part} />
        {this.props.children}
      </>
    );
  }
}
