import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getEntry } from "../education/galaxyEntries";
import { Fact, LearnMore, LogField, Tag } from "../relativity/parts";
import { fmt } from "../relativity/units";
import { LabsNav } from "../ui/LabsNav";
import "../relativity/relativity.css";
import "../stellar/stellar.css";
import { createGalaxyEngine, type GalaxyEngine, type GalaxyParams } from "./engine";
import "./galaxy.css";
import { DISK_COLOURS, GalaxyView, type ViewFrame } from "./GalaxyView";
import {
  debrisFractions,
  distance,
  keplerTimeFromPericentre,
  LIMITS,
  MODEL_LABEL,
  MW_M31_TODAY_KPC,
  masses,
  muOf,
  type Params,
  PRESETS,
  type PresetId,
  timeStepMyr,
  type Vec3,
} from "./physics";
import { cameraFitKpc, playbackRate, SLOW_WINDOW_MYR, SPEEDS, type SpeedId } from "./playback";

// TASK-0058 "Galaxy collisions" (#/galaxies). Two disks of test particles around two point-mass
// galaxies (galaxy-v1, computed in Rust in a worker). The page only issues reset and step
// commands, draws copies of the frames and derives the text summary from them.

const STEPS_MYR = [50, 500] as const;
const RESET_DELAY_MS = 300;
const PREDICTION = "Two-body prediction (Kepler)";
const RUN = "Restricted N-body (this run)";
const DEBRIS = "Beyond 2 disk radii of its own centre";

type Engine =
  | { status: "loading" }
  | { status: "ready"; engine: GalaxyEngine }
  | { status: "error"; message: string };

function useEngine(): [Engine, () => void] {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Engine>({ status: "loading" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt restarts the engine
  useEffect(() => {
    let live = true;
    let engine: GalaxyEngine | null = null;
    setState({ status: "loading" });
    createGalaxyEngine().then(
      (e) => {
        engine = e;
        if (live) setState({ status: "ready", engine: e });
        else e.dispose();
      },
      (err: unknown) =>
        live &&
        setState({ status: "error", message: err instanceof Error ? err.message : String(err) }),
    );
    return () => {
      live = false;
      engine?.dispose();
    };
  }, [attempt]);
  return [state, useCallback(() => setAttempt((n) => n + 1), [])];
}

const REDUCE = "(prefers-reduced-motion: reduce)";
// One query list, made on first use: the snapshot is read on every render, and playback renders
// up to 60 times a second.
let reduceQuery: MediaQueryList | null = null;
const reduceList = () => {
  reduceQuery ??= window.matchMedia(REDUCE);
  return reduceQuery;
};
const subscribeReduce = (onChange: () => void) => {
  const q = reduceList();
  q.addEventListener("change", onChange);
  return () => q.removeEventListener("change", onChange);
};
const useReducedMotion = () => useSyncExternalStore(subscribeReduce, () => reduceList().matches);

/** What a run knows from its first frame. */
type RunInfo = {
  params: Params;
  dtMyr: number;
  /** Predicted time of the first pericentre from the starting separation (Myr). */
  periMyr: number;
  endMyr: number;
  /** Separation of the centres at t = 0 (kpc). */
  startKpc: number;
};

type Frame = ViewFrame & {
  timeMyr: number;
  drift: number;
  separationKpc: number;
  debris: [number, number];
};

const toEngine = (p: Params): GalaxyParams => {
  const [m1, m2] = masses(p);
  return {
    m1,
    m2,
    rPeriKpc: p.rPeriKpc,
    e: p.e,
    incl1Deg: p.incl1Deg,
    incl2Deg: p.incl2Deg,
    nPerDisk: p.nPerDisk,
    diskRKpc: p.diskRKpc,
    softeningKpc: p.softeningKpc,
    seed: p.seed,
  };
};

/** A preset matches whatever the particle count (presets keep the chosen count). */
const sameParams = (a: Params, b: Params) =>
  (Object.keys(a) as (keyof Params)[]).every((k) => k === "nPerDisk" || a[k] === b[k]);

const myr = (t: number) => `${fmt(t, 4)} Myr`;
const gyr = (t: number) => `${fmt(t / 1000, 3)} Gyr`;
const pct = (f: number) => `${fmt(100 * f, 3)}%`;

function phase(info: RunInfo, t: number): string {
  const d = info.periMyr - t;
  if (Math.abs(d) < info.dtMyr / 2) return "now";
  return d > 0 ? `in ${myr(d)}` : `${myr(-d)} ago (at ${myr(info.periMyr)})`;
}

export default function GalaxyPage() {
  const [state, retry] = useEngine();
  return (
    <div className="rel-page">
      <header className="rel-masthead">
        <h1>
          Space Lab <span className="masthead-sub">Galaxy collisions</span>
        </h1>
        <LabsNav current="galaxies" />
      </header>
      <main className="rel-main">
        <p className="rel-intro">
          Two disk galaxies meet. Each galaxy is a point mass carrying a disk of stars that feel
          both galaxies but not each other, the model Alar and Juri Toomre used in 1972 to explain
          tidal tails and bridges. The motion is computed in Rust in a background worker; the
          colours and shapes of the points are art that marks which disk each star came from. Units:
          Myr is a million years and Gyr a billion years; kpc is a kiloparsec, about 3,260
          light-years; M☉ is a solar mass, the mass of the Sun.
        </p>
        <p className="gal-model" id="gal-model">
          <Tag>Model</Tag> {MODEL_LABEL}.
        </p>
        {state.status === "loading" ? (
          <p className="rel-state" role="status">
            Starting the galaxy engine…
          </p>
        ) : state.status === "error" ? (
          <div className="rel-state" role="alert">
            <h2>The galaxy engine did not start</h2>
            <p>{state.message}</p>
            <button type="button" className="btn btn-primary" onClick={retry}>
              Try again
            </button>
          </div>
        ) : (
          <Ready engine={state.engine} />
        )}
      </main>
    </div>
  );
}

function Ready({ engine }: { engine: GalaxyEngine }) {
  const reduced = useReducedMotion();
  const [params, setParams] = useState<Params>(PRESETS[0]?.params as Params);
  const preset = PRESETS.find((p) => sameParams(p.params, params));
  const [info, setInfo] = useState<RunInfo | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [closest, setClosest] = useState(Number.POSITIVE_INFINITY);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [show, setShow] = useState<[boolean, boolean]>([true, true]);
  const [announcement, setAnnouncement] = useState("");
  // TASK-0104 (WALKTHROUGH-0100 M5): playback speed, slow motion near pericentre, camera follow.
  const [speed, setSpeed] = useState<SpeedId>("normal");
  const [slowNear, setSlowNear] = useState(true);
  const [follow, setFollow] = useState(true);
  const playRef = useRef({ speed, slowNear });
  playRef.current = { speed, slowNear };
  // Bumped by every reset, so frames from an older run are dropped.
  const generation = useRef(0);
  const infoRef = useRef(info);
  infoRef.current = info;

  const accept = useCallback(
    (
      raw: { timeMyr: number; positions: Float32Array; centres: Vec3[]; drift: number },
      p: Params,
    ) => {
      const centres = [raw.centres[0], raw.centres[1]] as [Vec3, Vec3];
      const f: Frame = {
        positions: raw.positions,
        centres,
        masses: masses(p),
        timeMyr: raw.timeMyr,
        drift: raw.drift,
        separationKpc: distance(centres[0], centres[1]),
        debris: debrisFractions(raw.positions, centres, p.diskRKpc),
      };
      setFrame(f);
      setClosest((c) => Math.min(c, f.separationKpc));
      return f;
    },
    [],
  );

  const fail = useCallback((err: unknown) => {
    setPlaying(false);
    setBusy(false);
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  // Any change of parameters starts a new run (after a short pause while a slider moves).
  useEffect(() => {
    const gen = ++generation.current;
    setPlaying(false);
    setBusy(true);
    const timer = window.setTimeout(
      () => {
        const dtMyr = timeStepMyr(params);
        engine.reset(toEngine(params)).then((raw) => {
          if (gen !== generation.current) return;
          setClosest(Number.POSITIVE_INFINITY);
          const f = accept(raw, params);
          const periMyr = keplerTimeFromPericentre(
            f.separationKpc,
            params.rPeriKpc,
            params.e,
            muOf(params),
          );
          setInfo({
            params,
            dtMyr,
            periMyr,
            endMyr: periMyr + params.afterMyr,
            startKpc: f.separationKpc,
          });
          setError("");
          setBusy(false);
          const name = PRESETS.find((p) => sameParams(p.params, params))?.label ?? "Custom";
          setAnnouncement(
            `New encounter: ${name}. ${params.nPerDisk} stars per disk. Time 0 Myr. First pericentre in ${myr(periMyr)}.`,
          );
        }, fail);
      },
      infoRef.current === null ? 0 : RESET_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [engine, params, accept, fail]);

  const summary = useCallback(
    (f: Frame, i: RunInfo) =>
      `Time ${myr(f.timeMyr)}. First pericentre ${phase(i, f.timeMyr)}. Separation ${fmt(f.separationKpc, 3)} kpc. Tidal debris: disk 1 ${pct(f.debris[0])}, disk 2 ${pct(f.debris[1])}.`,
    [],
  );

  /** Advances by `wantMyr` (whole steps, at most to the end of the run). */
  const advance = useCallback(
    async (wantMyr: number): Promise<Frame | null> => {
      const i = infoRef.current;
      if (!i || !frame) return null;
      const gen = generation.current;
      const left = Math.round((i.endMyr - frame.timeMyr) / i.dtMyr);
      const n = Math.min(10_000, left, Math.max(1, Math.round(wantMyr / i.dtMyr)));
      if (n <= 0) return null;
      const raw = await engine.step(n, i.dtMyr);
      if (gen !== generation.current) return null;
      return accept(raw, i.params);
    },
    [engine, frame, accept],
  );

  // Playback: one bounded step request at a time, sized by the real time that has passed.
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  useEffect(() => {
    if (!playing) return;
    let live = true;
    let last = performance.now();
    let raf = 0;
    // Simulated time owed to the display; whole steps are taken once it reaches one time step,
    // so a slow rate shows the same steps more slowly instead of changing them.
    let owed = 0;
    const tick = async () => {
      const i = infoRef.current;
      if (!live || !i) return;
      const now = performance.now();
      const before = frameRef.current?.timeMyr ?? 0;
      const { speed: id, slowNear: slow } = playRef.current;
      const factor = SPEEDS.find((s) => s.id === id)?.factor ?? 1;
      const { myrPerS } = playbackRate({
        endMyr: i.endMyr,
        factor,
        slowNear: slow,
        tMyr: before,
        periMyr: i.periMyr,
      });
      owed += Math.min(0.25, (now - last) / 1000) * myrPerS;
      last = now;
      const steps = Math.floor(owed / i.dtMyr);
      if (steps < 1) {
        raf = requestAnimationFrame(() => void tick());
        return;
      }
      owed -= steps * i.dtMyr;
      try {
        const f = await advanceRef.current(steps * i.dtMyr);
        if (!live) return;
        if (f && before < i.periMyr && f.timeMyr >= i.periMyr) {
          setAnnouncement(`First pericentre passed at about ${myr(i.periMyr)}.`);
        }
        if (!f || f.timeMyr >= i.endMyr - i.dtMyr / 2) {
          setPlaying(false);
          if (f) setAnnouncement(`End of the run. ${summary(f, i)}`);
          return;
        }
      } catch (err) {
        fail(err);
        return;
      }
      raf = requestAnimationFrame(() => void tick());
    };
    raf = requestAnimationFrame(() => void tick());
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, [playing, fail, summary]);

  const pause = () => {
    setPlaying(false);
    if (frame && info) setAnnouncement(`Paused. ${summary(frame, info)}`);
  };
  const stepBy = async (amount: number) => {
    setBusy(true);
    try {
      const f = await advance(amount);
      if (f && info) setAnnouncement(summary(f, info));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const restart = () => setParams((p) => ({ ...p }));

  // Stable, so the memoised Setup re-renders only when the parameters change, not with each
  // frame of playback.
  const set = useCallback((patch: Partial<Params>) => setParams((p) => ({ ...p, ...patch })), []);
  const atEnd = info !== null && frame !== null && frame.timeMyr >= info.endMyr - info.dtMyr / 2;
  const ready = !busy && info !== null && frame !== null;
  // Default camera distance: both galaxies in view at the start of the run.
  const fitKpc = info ? cameraFitKpc(info.params.diskRKpc, info.startKpc) : 8 * params.diskRKpc;
  // Following: the camera stands back in proportion to what the current separation needs.
  const cameraScale =
    follow && info && frame ? cameraFitKpc(info.params.diskRKpc, frame.separationKpc) / fitKpc : 1;
  const shownRate = info
    ? playbackRate({
        endMyr: info.endMyr,
        factor: SPEEDS.find((s) => s.id === speed)?.factor ?? 1,
        slowNear,
        tMyr: frame?.timeMyr ?? 0,
        periMyr: info.periMyr,
      })
    : null;
  const viewLabel =
    frame && info
      ? `Time ${myr(frame.timeMyr)}, separation ${fmt(frame.separationKpc, 3)} kpc.`
      : "Starting.";
  // Judged on the run being shown, not on settings still waiting to start a new run.
  const mw =
    info !== null && PRESETS.find((p) => sameParams(p.params, info.params))?.id === "mw-m31";
  const todayMyr =
    info && mw
      ? keplerTimeFromPericentre(
          MW_M31_TODAY_KPC,
          info.params.rPeriKpc,
          info.params.e,
          muOf(info.params),
        )
      : 0;

  return (
    <>
      <section className="rel-section" aria-labelledby="gal-encounter">
        <h2 id="gal-encounter" tabIndex={-1}>
          The encounter
        </h2>
        <div className="gal-layout">
          <div className="gal-stage">
            <GalaxyView
              frame={frame}
              show={show}
              fitKpc={fitKpc}
              scale={cameraScale}
              label={viewLabel}
            />
            <label className="gal-toggle">
              <input
                type="checkbox"
                checked={follow}
                onChange={(e) => setFollow(e.target.checked)}
              />
              Camera follows the encounter (centred on the centre of mass, widens as the galaxies
              separate)
            </label>
            <fieldset className="gal-legend">
              <legend className="rel-field-title">
                Disks <Tag>Art: tint and shape mark the disk of origin</Tag>
              </legend>
              {([0, 1] as const).map((d) => (
                <label key={d} className="gal-toggle">
                  <input
                    type="checkbox"
                    checked={show[d]}
                    onChange={(e) =>
                      setShow((s) =>
                        d === 0 ? [e.target.checked, s[1]] : [s[0], e.target.checked],
                      )
                    }
                  />
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
                    {d === 0 ? (
                      <circle cx="8" cy="8" r="6" fill={DISK_COLOURS[0]} />
                    ) : (
                      <rect x="2" y="2" width="12" height="12" fill={DISK_COLOURS[1]} />
                    )}
                  </svg>
                  Show disk {d + 1} ({d === 0 ? "round dots" : "squares"})
                </label>
              ))}
            </fieldset>
          </div>
          <div className="rel-controls">
            <fieldset className="gal-transport">
              <legend className="sr-only">Time</legend>
              {reduced ? null : playing ? (
                <button type="button" className="btn btn-primary" onClick={pause}>
                  Pause
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!ready || atEnd}
                  onClick={() => setPlaying(true)}
                >
                  Play
                </button>
              )}
              {STEPS_MYR.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="btn"
                  disabled={!ready || playing || atEnd}
                  onClick={() => void stepBy(s)}
                >
                  Step {s} Myr
                </button>
              ))}
              <button
                type="button"
                className="btn"
                disabled={busy && info === null}
                onClick={restart}
              >
                Restart
              </button>
            </fieldset>
            {reduced ? null : (
              <fieldset className="gal-speed">
                <legend className="rel-field-title">Playback</legend>
                <div role="radiogroup" aria-label="Playback speed" className="gal-speed-options">
                  {SPEEDS.map((s) => (
                    <label key={s.id} className="gal-toggle">
                      <input
                        type="radio"
                        name="gal-speed"
                        value={s.id}
                        checked={speed === s.id}
                        onChange={() => setSpeed(s.id)}
                      />
                      {s.label} {s.factor === 1 ? "" : `(${s.factor}×)`}
                    </label>
                  ))}
                </div>
                <label className="gal-toggle">
                  <input
                    type="checkbox"
                    checked={slowNear}
                    onChange={(e) => setSlowNear(e.target.checked)}
                  />
                  Slow down near the first pericentre (±{SLOW_WINDOW_MYR} Myr)
                </label>
                <p className="hint gal-rate">
                  {shownRate
                    ? `Playback: ${fmt(shownRate.myrPerS, 3)} Myr per second${shownRate.slowed ? ", slowed near the first pericentre" : ""}. The time step of the run stays the same.`
                    : "Playback: …"}
                </p>
              </fieldset>
            )}
            {reduced ? (
              <p className="hint">
                Your system asks for reduced motion, so the view does not play by itself. Use the
                Step buttons to move time forward.
              </p>
            ) : null}
            {error ? (
              <p className="rel-error" role="alert">
                The galaxy engine reported an error: {error}. Change a setting or press Restart.
              </p>
            ) : null}
            <dl className="facts rel-facts" aria-label="Encounter summary">
              <Fact label="Time since the start" tag={RUN}>
                {frame ? myr(frame.timeMyr) : "…"}
              </Fact>
              <Fact label="First pericentre" tag={PREDICTION}>
                {frame && info ? phase(info, frame.timeMyr) : "…"}
              </Fact>
              {mw && frame && info ? (
                <Fact label="Time from today" tag="Schematic two-body estimate">
                  {`${gyr(frame.timeMyr - info.periMyr + todayMyr)} from now`}
                </Fact>
              ) : null}
              <Fact label="Separation of the centres" tag={RUN}>
                {frame ? `${fmt(frame.separationKpc, 3)} kpc` : "…"}
              </Fact>
              <Fact label="Closest separation so far" tag={RUN}>
                {Number.isFinite(closest) ? `${fmt(closest, 3)} kpc` : "…"}
              </Fact>
              <Fact label="Tidal debris, disk 1" tag={DEBRIS}>
                {frame ? pct(frame.debris[0]) : "…"}
              </Fact>
              <Fact label="Tidal debris, disk 2" tag={DEBRIS}>
                {frame ? pct(frame.debris[1]) : "…"}
              </Fact>
              <Fact label="Energy drift of the centres" tag="Numerical diagnostic">
                {frame ? fmt(frame.drift, 2) : "…"}
              </Fact>
            </dl>
            <p className="hint">
              {info
                ? `Time step ${fmt(info.dtMyr, 3)} Myr (leapfrog). The run ends ${myr(info.params.afterMyr)} after the first pericentre, at ${myr(info.endMyr)}.`
                : "Preparing the run…"}
            </p>
            <p className="sr-only" role="status">
              {announcement}
            </p>
          </div>
        </div>
        {mw && info ? <MwM31Note todayMyr={todayMyr} /> : null}
        <p className="hint">
          There is no merger in this model: without dark-matter halos nothing takes energy out of
          the orbit, so the centres pass and separate again. Real galaxies slow each other down
          (dynamical friction) and often merge. For the Milky Way and Andromeda a 2025 study puts
          the odds of a merger in the next 10 billion years at about even.
        </p>
      </section>
      <Setup params={params} set={set} setParams={setParams} presetId={preset?.id ?? null} />
      <Learn />
    </>
  );
}

/** Static text; memoised so playback frames do not re-render it. */
const Learn = memo(function Learn() {
  return (
    <section className="rel-section" aria-labelledby="gal-learn">
      <h2 id="gal-learn" tabIndex={-1}>
        Learn more
      </h2>
      <LearnMore entry={getEntry("galaxy-encounters")} />
      <LearnMore entry={getEntry("milky-way-andromeda")} />
    </section>
  );
});

function MwM31Note({ todayMyr }: { todayMyr: number }) {
  return (
    <div className="star-uncertain">
      <p>
        <strong>Schematic, not a forecast.</strong> Today the two galaxies are about 2.5 million
        light-years (≈ {fmt(MW_M31_TODAY_KPC, 3)} kpc) apart. On this preset’s two-body orbit the
        first pericentre is {gyr(todayMyr)} from today. Van der Marel et al. (2012), using Hubble
        proper motions, find the first pericentre at 3.87 (+0.42 / −0.32) Gyr and a merger at about
        5.86 Gyr; NASA summarises this as an encounter about 4 billion years from now. The run
        starts closer than today’s separation; “Time from today” adds the two-body time from today
        to the run’s start.
      </p>
    </div>
  );
}

/** The settings. Memoised: its props change with the parameters only, not with playback. */
const Setup = memo(function Setup(props: {
  params: Params;
  set: (patch: Partial<Params>) => void;
  setParams: (p: Params) => void;
  presetId: PresetId | null;
}) {
  const { params, set } = props;
  const chosen = PRESETS.find((p) => p.id === props.presetId);
  return (
    <section className="rel-section" aria-labelledby="gal-setup">
      <h2 id="gal-setup" tabIndex={-1}>
        Set up the encounter
      </h2>
      <p className="rel-model">
        Changing anything starts a new run from time 0. Galaxy 1 has {fmt(params.m1, 3)} M☉; disks
        are {fmt(params.diskRKpc, 3)} kpc in radius, with Plummer softening of{" "}
        {fmt(params.softeningKpc, 3)} kpc.
      </p>
      <fieldset className="rel-presets">
        <legend className="rel-field-title">Presets</legend>
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="btn"
            aria-pressed={props.presetId === p.id}
            onClick={() => props.setParams({ ...p.params, nPerDisk: params.nPerDisk })}
          >
            {p.label}
          </button>
        ))}
      </fieldset>
      <p className="hint" aria-live="polite">
        {chosen ? chosen.note : "Custom settings."}
      </p>
      <div className="gal-fields">
        <LogField
          label="Mass ratio m₂/m₁"
          unit="×"
          min={LIMITS.ratio.min}
          max={LIMITS.ratio.max}
          value={params.ratio}
          onChange={(ratio) => set({ ratio })}
        />
        <LogField
          label="Pericentre distance"
          unit="kpc"
          min={LIMITS.rPeriKpc.min}
          max={LIMITS.rPeriKpc.max}
          value={params.rPeriKpc}
          onChange={(rPeriKpc) => set({ rPeriKpc })}
          hint={`The closest approach of the two centres on the two-body orbit (eccentricity ${fmt(params.e, 3)}).`}
        />
        <LogField
          linear
          label="Tilt of disk 1"
          unit="°"
          min={LIMITS.incl.min}
          max={LIMITS.incl.max}
          sig={3}
          value={params.incl1Deg}
          onChange={(v) => set({ incl1Deg: Math.round(v) })}
          hint="0° spins with the orbit in its plane (prograde); 180° spins against it (retrograde)."
        />
        <LogField
          linear
          label="Tilt of disk 2"
          unit="°"
          min={LIMITS.incl.min}
          max={LIMITS.incl.max}
          sig={3}
          value={params.incl2Deg}
          onChange={(v) => set({ incl2Deg: Math.round(v) })}
        />
        <LogField
          linear
          label="Stars per disk"
          unit="particles"
          min={LIMITS.nPerDisk.min}
          max={LIMITS.nPerDisk.max}
          value={params.nPerDisk}
          onChange={(v) => set({ nPerDisk: Math.round(v) })}
          hint="Test particles: they feel both galaxies but not each other. More gives smoother tails and slower steps."
        />
      </div>
    </section>
  );
});
