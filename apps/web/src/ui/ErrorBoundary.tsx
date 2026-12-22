// Render-failure containment (SECURITY-0087 L2, TASK-0090). Without a boundary one render
// exception unmounts the whole root, including the hidden sandbox App and its unsaved run.
// main.tsx puts one boundary around App and one around each routed page, so a failing page shows
// this message in its place while every other part of the app stays mounted ("fail visibly").
import { Component, type ErrorInfo, type ReactNode, useEffect, useRef } from "react";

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

function Failure({ part, message }: { part: string; message: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Move focus to the message so keyboard and screen reader users learn what happened.
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} className="field-error app-failure" role="alert" tabIndex={-1}>
      <p>
        This part of Space Lab failed: <bdi>{message}</bdi>. Reload the page.
      </p>
      <p className="hint">Failed part: {part}. Other labs keep working.</p>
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
