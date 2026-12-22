import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Viewport } from "./scene/Viewport";
import type { Preset } from "./sim/protocol";
import { ConfirmDialog, Tag } from "./ui/bits";
import { Compare } from "./ui/Compare";
import {
  ADD_PLANET_ID,
  closedDraft,
  type Gate,
  MASS_TRIGGER_ID,
  type MassDraft,
  MassEditor,
  NovaPanel,
  RemoveBody,
} from "./ui/Editors";
import { catalogMass, daysText, elapsedDays, tdbCalendar } from "./ui/format";
import { Learn } from "./ui/Learn";
import { Library, type LibraryDeps, RestoreBanner, useLibrary } from "./ui/Library";
import { Merges } from "./ui/Merges";
import { DerivedFacts, Diagnostics, Readout } from "./ui/Readout";
import { Sound } from "./ui/Sound";
import { PLAY_BUTTON_ID, Transport } from "./ui/Transport";
import { type Phase, useSim } from "./ui/useSim";

const BODY_HEADING_ID = "body-heading";

function gateReason(phase: Phase, busy: boolean): string | null {
  if (busy) return "Applying the previous change…";
  switch (phase) {
    case "running":
      return "Pause the run to edit starting conditions.";
    case "loading":
      return "Waiting for the simulation engine to load.";
    case "load-failed":
      return "The simulation engine stopped. Use Retry to reload it.";
    default:
      return null;
  }
}

const radioId = (name: string) => `body-${name.replace(/\W+/g, "-")}`;

export function App() {
  const sim = useSim();
  const { phase, snapshot, limits, halt, pending, transport, completed, customized } = sim.state;
  const rate = sim.state.pendingRate ?? sim.state.rate;
  const [selectedName, setSelectedName] = useState("Earth");
  const [trueScale, setTrueScale] = useState(false);
  const [guides, setGuides] = useState(true);
  const [confirmReset, setConfirmReset] = useState(false);
  const [askPreset, setAskPreset] = useState<Preset | null>(null);
  const [drafts, setDrafts] = useState<Record<string, MassDraft>>({});
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const afterRemove = useRef<string | null>(null);
  const retrying = useRef(false);
  const selectedRef = useRef(selectedName);
  selectedRef.current = selectedName;

  const bodies = snapshot?.bodies ?? [];
  const found = bodies.findIndex((b) => b.name === selectedName);
  const selected = Math.max(found, 0);
  const body = bodies[selected];
  const earthKg = catalogMass(bodies, "Earth");
  const sunKg = catalogMass(bodies, "Sun");
  const busy = pending !== null;
  const stale = snapshot !== null && (phase === "load-failed" || phase === "loading");
  const days = elapsedDays(snapshot?.elapsedS);
  const presets = sim.state.presets;
  const preset = presets.find((p) => p.id === snapshot?.preset) ?? null;
  const epochJd = snapshot?.epochJdTdb ?? null;
  const epoch = epochJd !== null;
  const epochDate = tdbCalendar(epochJd).slice(0, 10);
  const canEdit = (phase === "paused" || phase === "halted") && !busy && transport === null;
  // TASK-0023: the library replays a recipe as a series of edits; nothing else edits meanwhile.
  const libraryDeps: LibraryDeps = {
    sim,
    presetName: (id) => presets.find((p) => p.id === id)?.name ?? `Starting system ${id}`,
    view: () => ({ selected: selectedRef.current, trueScale, guides }),
    applyView: (view) => {
      if (view.selected) setSelectedName(view.selected);
      if (view.trueScale !== undefined) setTrueScale(view.trueScale);
      if (view.guides !== undefined) setGuides(view.guides);
    },
    canLoad: canEdit,
    loadReason: gateReason(phase, busy),
    confirmLoad: customized || (days !== null && days > 0),
  };
  const library = useLibrary(libraryDeps);
  const replaying = library.replaying;
  const gate: Gate = {
    editable: canEdit && !replaying,
    reason: replaying ? "A saved scenario is loading…" : gateReason(phase, busy),
    days,
  };

  // An edit is complete only once its rebuilt snapshot is installed (useSim). Commit the
  // selection, drafts and focus destination before paint so no stale index map is ever shown.
  useLayoutEffect(() => {
    if (!completed) return;
    setDrafts({});
    // Library replay steps are quiet: the library moves focus and announces once at the end.
    if (completed.quiet) return;
    switch (completed.kind) {
      case "setMass":
        setFocusTarget(MASS_TRIGGER_ID);
        break;
      case "addPlanet":
        setSelectedName("Nova");
        setFocusTarget(radioId("Nova"));
        break;
      case "removeBody": {
        const fallback = afterRemove.current;
        afterRemove.current = null;
        // Restore a valid selection only if the removed body is still the one selected; a body
        // the learner picked while the removal was pending is kept.
        const keep = selectedRef.current !== completed.subject ? selectedRef.current : null;
        const next = keep ?? fallback;
        if (next) {
          setSelectedName(next);
          setFocusTarget(radioId(next));
        } else setFocusTarget(BODY_HEADING_ID);
        break;
      }
      case "reset":
      case "loadPreset":
        setFocusTarget(BODY_HEADING_ID);
        break;
    }
  }, [completed]);

  // TASK-0031: a merge that absorbed the selected body moves the selection to its survivor.
  // Runs once per merged event (or when the notice is cleared, with nothing to do).
  const latestMerges = sim.state.merges.latest;
  useLayoutEffect(() => {
    let name = selectedRef.current;
    for (const m of latestMerges) if (m.absorbed === name) name = m.survivor;
    if (name !== selectedRef.current) setSelectedName(name);
  }, [latestMerges]);

  // After Retry, land on Play once the engine is ready again.
  useEffect(() => {
    if (retrying.current && phase === "paused") {
      retrying.current = false;
      setFocusTarget(PLAY_BUTTON_ID);
    }
  }, [phase]);

  useEffect(() => {
    if (!focusTarget) return;
    document.getElementById(focusTarget)?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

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
  const retry = () => {
    retrying.current = true;
    sim.retry();
  };
  const askReset = () => (customized ? setConfirmReset(true) : doReset());

  const draft = body ? (drafts[body.name] ?? closedDraft(body)) : null;

  return (
    <div className="app">
      <header className="masthead">
        <h1>
          Space Lab <span className="masthead-sub">{preset?.name ?? "Solar system lab"}</span>
        </h1>
      </header>

      <main className="stage" aria-label="Simulation">
        <div className="modebar">
          <ul className="mode-labels" aria-label="Model and view labels">
            <li className="mode-name">Sandbox</li>
            {epoch ? (
              <>
                <li>
                  Initial state: JPL Horizons DE441 vectors at {epochDate} TDB{" "}
                  <Tag kind="Observed (JPL Horizons)" />
                </li>
                <li>
                  After day 0: Newtonian point masses <Tag kind="Simulated" />
                </li>
              </>
            ) : (
              <>
                <li>
                  Idealized circular orbits <Tag kind="Idealized" />
                </li>
                <li>Synthetic starting phases, no calendar date</li>
              </>
            )}
            <li>
              {trueScale ? "True scale" : "Enhanced markers"}
              {!trueScale && <Tag kind="Visual exaggeration" />}
            </li>
          </ul>
          <div className="view-toggles">
            {presets.length > 1 && (
              <fieldset
                className="segmented-field"
                disabled={!gate.editable}
                aria-describedby={gate.reason ? "preset-why" : undefined}
              >
                <legend>Starting system</legend>
                <div className="segmented">
                  {presets.map((p) => (
                    <label key={p.id} className="seg">
                      <input
                        type="radio"
                        name="preset"
                        checked={snapshot?.preset === p.id}
                        onChange={() => setAskPreset(p)}
                      />
                      <span>{p.name}</span>
                    </label>
                  ))}
                </div>
                {gate.reason && (
                  <span id="preset-why" className="sr-only">
                    {gate.reason}
                  </span>
                )}
              </fieldset>
            )}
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

        <RestoreBanner lib={library} deps={libraryDeps} />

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
              <h2>Simulation engine unavailable</h2>
              <p>{halt?.message}</p>
              <button type="button" className="btn btn-primary" onClick={retry}>
                Retry
              </button>
            </div>
          ) : (
            <div className="frame-state">
              <p className="loading">Loading the simulation engine…</p>
            </div>
          )}
        </div>
        {snapshot && (
          <p className="frame-caption">
            Circles are starting references, not measured orbits. Trails are this run's simulated
            history. Size mode never changes the simulated values.
          </p>
        )}

        <Merges merges={sim.state.merges.list} onDismiss={sim.dismissMerges} />

        {/* With retained data, the fatal state still gets its own persistent recovery panel. */}
        {snapshot && phase === "load-failed" && (
          <div className="halted">
            <h2>The simulation engine stopped</h2>
            <p>{halt?.message}</p>
            <p className="hint">
              The view and readings show the last values received. They are stale and will not
              change until the engine is reloaded.
            </p>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Retry
            </button>
          </div>
        )}
        {snapshot && phase === "loading" && (
          <div className="halted halted-info">
            <h2>Reloading the simulation engine…</h2>
            <p className="hint">The readings shown are stale until it is ready.</p>
          </div>
        )}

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
              disabled={busy || replaying}
              onClick={askReset}
            >
              {customized ? "Reset to the starting system…" : "Reset to the starting system"}
            </button>
          </div>
        )}

        <Transport
          phase={phase}
          elapsedS={snapshot?.elapsedS ?? null}
          epochJdTdb={epochJd}
          rate={rate}
          transport={transport}
          busy={busy || replaying}
          stale={stale}
          onPlay={sim.play}
          onPause={sim.pause}
          onRate={sim.setRate}
          onReset={askReset}
          resetNeedsConfirm={customized}
          selected={body}
          bodies={bodies}
        />
      </main>

      <aside className="inspector" aria-label="Inspector">
        <fieldset className="picker" disabled={bodies.length === 0}>
          <legend>Bodies</legend>
          {bodies.length === 0 && <p className="hint">Bodies appear once the engine loads.</p>}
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
        <Compare
          bodies={bodies}
          selected={body?.name ?? null}
          onSelect={setSelectedName}
          running={phase === "running"}
          earthKg={earthKg}
        />

        {body && draft ? (
          <>
            <h2 className="body-name" id={BODY_HEADING_ID} tabIndex={-1}>
              {body.name}
              {stale && <span className="stale-note">Stale</span>}
            </h2>
            {limits && (
              <section className="editor conditions" aria-labelledby="conditions-h">
                <h3 id="conditions-h">Change starting conditions</h3>
                <MassEditor
                  body={body}
                  index={selected}
                  limits={limits}
                  gate={gate}
                  draft={draft}
                  onDraft={(next) => setDrafts((all) => ({ ...all, [body.name]: next }))}
                  onCancel={() => {
                    setDrafts(({ [body.name]: _, ...rest }) => rest);
                    setFocusTarget(MASS_TRIGGER_ID);
                  }}
                  onApply={(index, kg) => sim.setMass(index, body.name, kg)}
                  epoch={epoch}
                  announce={sim.announce}
                />
                <RemoveBody
                  key={`remove-${body.name}`}
                  body={body}
                  index={selected}
                  count={bodies.length}
                  gate={gate}
                  onRemove={async (index) => {
                    afterRemove.current = bodies[index - 1]?.name ?? bodies[0]?.name ?? null;
                    const result = await sim.removeBody(index, body.name);
                    if (!result.ok) afterRemove.current = null;
                    return result;
                  }}
                />
                <p className="hint">
                  <a href={`#${ADD_PLANET_ID}`}>Add a generated planet</a> further down.
                </p>
              </section>
            )}
            <Readout body={body} bodies={bodies} earthKg={earthKg} sunKg={sunKg} epoch={epoch} />
            <DerivedFacts body={body} bodies={bodies} />
            {limits && (
              <NovaPanel
                bodies={bodies}
                limits={limits}
                earthKg={earthKg}
                gate={gate}
                onAdd={(orbitM, kg) => sim.addPlanet(orbitM, kg)}
                onSelectNova={() => {
                  const nova = bodies.find((b) => b.generated);
                  if (nova) {
                    setSelectedName(nova.name);
                    setFocusTarget(radioId(nova.name));
                  }
                }}
                announce={sim.announce}
                epoch={epoch}
              />
            )}
            <Learn key={`learn-${body.name}`} body={body} templates={sim.state.templates} />
          </>
        ) : (
          <>
            <h2 className="body-name">No body selected</h2>
            <p className="hint">Values appear here once the simulation has loaded.</p>
          </>
        )}
        <Diagnostics snapshot={snapshot} />
        <Library lib={library} deps={libraryDeps} />
        <Sound
          snapshot={snapshot}
          running={phase === "running"}
          rate={sim.state.rate}
          announce={sim.announce}
        />
      </aside>

      <ConfirmDialog
        open={confirmReset}
        title="Reset to the starting system?"
        confirmLabel="Reset and restart"
        onClose={() => setConfirmReset(false)}
        onConfirm={doReset}
      >
        <p>
          Your changed masses, added planet and removed bodies are discarded. Every body returns to
          this system's starting mass and position.
        </p>
        <p>
          {days !== null && days > 0
            ? `The current ${daysText(days)} simulated days are discarded and the run restarts at day 0, paused.`
            : "The run restarts at day 0, paused."}
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={askPreset !== null}
        title={`Load ${askPreset?.name ?? "this system"}?`}
        confirmLabel="Load and restart"
        onClose={() => setAskPreset(null)}
        onConfirm={() => {
          if (askPreset) void sim.loadPreset(askPreset);
        }}
      >
        <p>
          {askPreset?.epochJdTdb != null
            ? `Starts from JPL Horizons state vectors at ${tdbCalendar(askPreset.epochJdTdb).slice(0, 10)} TDB, then simulates Newtonian point masses. Mars, the giant planets and Pluto carry system masses that include their moons.`
            : "Starts from idealized circular orbits with synthetic phases and no calendar date."}
        </p>
        <p>
          Your current run and any changed masses, added planet or removed bodies are discarded.{" "}
          {days !== null && days > 0
            ? `The current ${daysText(days)} simulated days are lost and the run restarts at day 0, paused.`
            : "The run restarts at day 0, paused."}
        </p>
      </ConfirmDialog>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {sim.state.announcement.text}
        {sim.state.announcement.seq % 2 === 1 ? "\u00a0" : ""}
      </p>
    </div>
  );
}
