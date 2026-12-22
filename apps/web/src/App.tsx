import { useCallback, useEffect, useState } from "react";
import { Viewport } from "./scene/Viewport";
import { ConfirmDialog, Tag } from "./ui/bits";
import { MassEditor, NovaPanel, RemoveBody } from "./ui/Editors";
import { catalogMass, daysText, elapsedDays } from "./ui/format";
import { Learn } from "./ui/Learn";
import { Diagnostics, Readout } from "./ui/Readout";
import { Transport } from "./ui/Transport";
import { type Phase, useSim } from "./ui/useSim";

function gateReason(phase: Phase, busy: boolean): string | null {
  if (busy) return "Applying the previous change…";
  switch (phase) {
    case "running":
      return "Pause the run to edit starting conditions.";
    case "loading":
      return "Waiting for the simulation engine to load.";
    case "load-failed":
      return "The simulation engine did not load. Use Retry above.";
    default:
      return null;
  }
}

const radioId = (name: string) => `body-${name.replace(/\W+/g, "-")}`;

export function App() {
  const sim = useSim();
  const { phase, snapshot, limits, rate, halt, pending, customized, announcement } = sim.state;
  const [selectedName, setSelectedName] = useState("Earth");
  const [trueScale, setTrueScale] = useState(false);
  const [guides, setGuides] = useState(true);
  const [confirmReset, setConfirmReset] = useState(false);
  const [focusBody, setFocusBody] = useState<string | null>(null);

  const bodies = snapshot?.bodies ?? [];
  const found = bodies.findIndex((b) => b.name === selectedName);
  const selected = Math.max(found, 0);
  const body = bodies[selected];
  const earthKg = catalogMass(bodies, "Earth");
  const sunKg = catalogMass(bodies, "Sun");
  const busy = pending !== null;
  const days = elapsedDays(snapshot?.elapsedS);
  const gate = {
    editable: (phase === "paused" || phase === "halted") && !busy,
    reason: gateReason(phase, busy),
    days,
  };

  // After a removal the trigger disappears, so move focus to the newly selected body.
  useEffect(() => {
    if (!focusBody) return;
    document.getElementById(radioId(focusBody))?.focus();
    setFocusBody(null);
  }, [focusBody]);

  const select = useCallback(
    (index: number) => {
      const name = bodies[index]?.name;
      if (name) setSelectedName(name);
    },
    [bodies],
  );

  const doReset = () => {
    void sim.reset();
  };

  return (
    <div className="app">
      <header className="masthead">
        <h1>
          Space Lab <span className="masthead-sub">Inner solar system</span>
        </h1>
      </header>

      <main className="stage" aria-label="Simulation">
        <div className="modebar">
          <ul className="mode-labels" aria-label="Model and view labels">
            <li>Sandbox</li>
            <li>
              Idealized circular orbits <Tag kind="Idealized" />
            </li>
            <li>Synthetic starting phases, not an ephemeris</li>
            <li>
              {trueScale ? "True scale" : "Enhanced markers"}
              {!trueScale && <Tag kind="Visual exaggeration" />}
            </li>
          </ul>
          <div className="view-toggles">
            <fieldset className="segmented-field">
              <legend>Body size</legend>
              <div className="segmented">
                <label className="seg">
                  <input
                    type="radio"
                    name="size"
                    checked={!trueScale}
                    onChange={() => setTrueScale(false)}
                  />
                  <span>Enhanced</span>
                </label>
                <label className="seg">
                  <input
                    type="radio"
                    name="size"
                    checked={trueScale}
                    onChange={() => setTrueScale(true)}
                  />
                  <span>True scale</span>
                </label>
              </div>
            </fieldset>
            <label className="check">
              <input
                type="checkbox"
                checked={guides}
                onChange={(e) => setGuides(e.target.checked)}
              />
              <span>Starting reference circles</span>
            </label>
          </div>
        </div>

        <div className="viewport-frame">
          {snapshot ? (
            <Viewport
              snapshot={snapshot}
              selected={selected}
              onSelect={select}
              trueScale={trueScale}
              guides={guides}
            />
          ) : phase === "load-failed" ? (
            <div className="frame-state">
              <h2>The simulation engine did not load</h2>
              <p>{halt?.message ?? "No snapshot arrived."}</p>
              <button type="button" className="btn btn-primary" onClick={sim.retry}>
                Retry
              </button>
            </div>
          ) : (
            <div className="frame-state">
              <p className="loading">Loading the simulation engine…</p>
            </div>
          )}
        </div>
        <p className="frame-caption">
          Lines are starting reference circles, not measured trajectories. Size mode never changes
          the simulated values.
        </p>

        {phase === "halted" && halt && (
          <div className="halted">
            <h2>Run halted at day {daysText(days)}</h2>
            <p>{halt.message}</p>
            <p className="hint">
              The values shown are the last valid state. Reset, or change a starting value, to run
              again.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => (customized ? setConfirmReset(true) : doReset())}
            >
              {customized ? "Reset to catalog system…" : "Reset to catalog system"}
            </button>
          </div>
        )}

        <Transport
          phase={phase}
          elapsedS={snapshot?.elapsedS ?? null}
          rate={rate}
          busy={busy}
          onPlay={sim.play}
          onPause={sim.pause}
          onRate={sim.setRate}
          onReset={() => (customized ? setConfirmReset(true) : doReset())}
          resetNeedsConfirm={customized}
        />
      </main>

      <aside className="inspector" aria-label="Inspector">
        <fieldset className="picker" disabled={bodies.length === 0}>
          <legend>Bodies</legend>
          {bodies.length === 0 && <p className="hint">—</p>}
          <ul>
            {bodies.map((b, i) => (
              <li key={b.name}>
                <label className="pick">
                  <input
                    id={radioId(b.name)}
                    type="radio"
                    name="body"
                    checked={i === selected}
                    onChange={() => setSelectedName(b.name)}
                  />
                  <span className="pick-name">{b.name}</span>
                  {b.generated && <span className="pick-note">Generated</span>}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        {body ? (
          <>
            <h2 className="body-name">{body.name}</h2>
            <Readout body={body} bodies={bodies} earthKg={earthKg} sunKg={sunKg} />
            {limits && (
              <>
                <MassEditor
                  key={`mass-${body.name}`}
                  body={body}
                  index={selected}
                  limits={limits}
                  gate={gate}
                  onApply={(index, kg) => sim.setMass(index, body.name, kg)}
                />
                <RemoveBody
                  key={`remove-${body.name}`}
                  body={body}
                  index={selected}
                  count={bodies.length}
                  gate={gate}
                  onRemove={async (index) => {
                    const fallback = bodies[index - 1]?.name ?? bodies[0]?.name;
                    const result = await sim.removeBody(index, body.name);
                    if (result.ok && fallback) {
                      setSelectedName(fallback);
                      setFocusBody(fallback);
                    }
                    return result;
                  }}
                />
                <NovaPanel
                  bodies={bodies}
                  limits={limits}
                  earthKg={earthKg}
                  gate={gate}
                  onAdd={async (orbitM, kg) => {
                    const result = await sim.addPlanet(orbitM, kg);
                    if (result.ok) setSelectedName("Nova");
                    return result;
                  }}
                  onSelectNova={() => {
                    const nova = bodies.find((b) => b.generated);
                    if (nova) {
                      setSelectedName(nova.name);
                      setFocusBody(nova.name);
                    }
                  }}
                />
              </>
            )}
            <Learn key={`learn-${body.name}`} bodyName={body.name} />
          </>
        ) : (
          <>
            <h2 className="body-name">No body selected</h2>
            <p className="hint">Values appear here once the simulation has loaded. —</p>
          </>
        )}
        <Diagnostics snapshot={snapshot} />
      </aside>

      <ConfirmDialog
        open={confirmReset}
        title="Reset to the catalog system?"
        confirmLabel="Reset and restart"
        onClose={() => setConfirmReset(false)}
        onConfirm={doReset}
      >
        <p>
          Your changed masses, added planet and removed bodies are discarded. Every body returns to
          its catalog mass.
        </p>
        <p>
          {days !== null && days > 0
            ? `The current ${daysText(days)} simulated days are discarded and the run restarts at day 0, paused.`
            : "The run restarts at day 0, paused."}
        </p>
      </ConfirmDialog>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement.text}
        {announcement.seq % 2 === 1 ? "\u00a0" : ""}
      </p>
    </div>
  );
}
