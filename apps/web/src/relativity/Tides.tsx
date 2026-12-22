import { useState } from "react";
import { getEntry } from "../education/relativityEntries";
import type { RelEngine } from "./engine";
import { Fact, LearnMore, LogField, NumberField, QueryError, Tag, useQuery } from "./parts";
import {
  fmt,
  fmtLength,
  gmFromMsun,
  rsFromMsun,
  SGR_A_MSUN,
  STANDARD_G,
  tideVerdict,
  VERDICT_TEXT,
} from "./units";

const TIDE = "Established theory (radial tide, 2GML/r³)";
const SCHW = "Established theory (Schwarzschild)";
const COMPARE = [
  { name: "Stellar black hole", msun: 10, tag: "Example mass" },
  { name: "Sgr A*", msun: SGR_A_MSUN, tag: "Observed (GRAVITY 2022)" },
] as const;

type Outcome = { rsM: number; spaghettiM: number; atHorizon: number };

async function outcome(e: RelEngine, msun: number, lengthM: number, limit: number) {
  const gm = gmFromMsun(msun);
  const lm = await e.landmarks(rsFromMsun(msun));
  const [spaghettiM, atHorizon] = await Promise.all([
    e.spaghettificationRadius(gm, lengthM, limit),
    e.tidal(gm, lm.rsM, lengthM),
  ]);
  return { rsM: lm.rsM, spaghettiM, atHorizon } satisfies Outcome;
}

export function Tides({ engine }: { engine: RelEngine }) {
  const [massMsun, setMass] = useState(10);
  const [rRs, setR] = useState(10);
  const [lengthM, setLength] = useState(2);
  const [limitG, setLimit] = useState(10);
  const limit = limitG * STANDARD_G;

  const mine = useQuery(engine, (e) => outcome(e, massMsun, lengthM, limit), [
    massMsun,
    lengthM,
    limit,
  ]);
  const rsM = mine.value?.rsM;
  const here = useQuery(
    engine,
    (e) =>
      rsM === undefined
        ? Promise.resolve(undefined)
        : e.tidal(gmFromMsun(massMsun), rRs * rsM, lengthM),
    [massMsun, rRs, lengthM, rsM],
  );
  const pair = useQuery(
    engine,
    (e) => Promise.all(COMPARE.map((b) => outcome(e, b.msun, lengthM, limit))),
    [lengthM, limit],
  );
  const m = mine.value;
  const da = here.value;

  return (
    <section className="rel-section" aria-labelledby="rel-tides">
      <h2 id="rel-tides" tabIndex={-1}>
        Tides: stretched head to foot
      </h2>
      <p className="rel-model">
        <Tag>Model</Tag> A thin body of length L falling straight in. The stretch is the difference
        in acceleration between its ends, 2GML/r³, in the frame of a static or radially falling
        observer. It ignores the body’s strength and rotation. The limit is your assumption, not a
        measured injury threshold.
      </p>
      <div className="rel-split">
        <div className="rel-controls">
          <LogField
            label="Black hole mass"
            unit="M☉"
            min={1}
            max={1e10}
            value={massMsun}
            onChange={setMass}
          />
          <fieldset className="rel-presets">
            <legend className="sr-only">Mass presets</legend>
            {COMPARE.map((b) => (
              <button key={b.name} type="button" className="btn" onClick={() => setMass(b.msun)}>
                {b.name}, {fmt(b.msun, 3)} M☉
              </button>
            ))}
          </fieldset>
          <LogField label="Radius" unit="r_s" min={1.01} max={1e4} value={rRs} onChange={setR} />
          <NumberField
            label="Body length"
            unit="m"
            min={0.01}
            max={1000}
            value={lengthM}
            onChange={setLength}
            hint="2 m is a tall human."
          />
          <NumberField
            label="Tolerable stretch"
            unit="g"
            min={0.01}
            max={1e6}
            value={limitG}
            onChange={setLimit}
            hint="Assumption: 10 g head to foot. 1 g = 9.80665 m/s²."
          />
        </div>
        <div className="rel-controls">
          <QueryError error={mine.error || here.error || pair.error} />
          <dl className="facts rel-facts" aria-label="Tidal values">
            <Fact label="Head-to-foot stretch at your radius" tag={TIDE}>
              {da !== undefined
                ? `${fmt(da)} m/s² (${fmt(da / STANDARD_G, 3)} g, ${fmt(da / limit, 3)} × your limit)`
                : "…"}
            </Fact>
            <Fact label="Your radius" tag="Your setting">
              {m ? fmtLength(rRs * m.rsM) : "…"}
            </Fact>
            <Fact label="Horizon radius r_s" tag={SCHW}>
              {m ? fmtLength(m.rsM) : "…"}
            </Fact>
            <Fact label="Stretch reaches your limit at" tag={TIDE}>
              {m ? `${fmtLength(m.spaghettiM)} (${fmt(m.spaghettiM / m.rsM, 3)} r_s)` : "…"}
            </Fact>
            <Fact label="Stretch at the horizon" tag={TIDE}>
              {m ? `${fmt(m.atHorizon)} m/s² (${fmt(m.atHorizon / STANDARD_G, 3)} g)` : "…"}
            </Fact>
          </dl>
          <p className="rel-verdict">
            {m ? VERDICT_TEXT[tideVerdict(m.spaghettiM, m.rsM)] : "…"} <Tag>{TIDE}</Tag>
          </p>
        </div>
      </div>
      <table className="rel-compare">
        <caption>Small and giant black holes, for your body length and limit (tides only)</caption>
        <thead>
          <tr>
            <th scope="col">Black hole</th>
            <th scope="col">Mass</th>
            <th scope="col">Horizon r_s</th>
            <th scope="col">Limit reached at</th>
            <th scope="col">Outcome</th>
          </tr>
        </thead>
        <tbody>
          {COMPARE.map((b, i) => {
            const o = pair.value?.[i];
            return (
              <tr key={b.name}>
                <th scope="row">{b.name}</th>
                <td className="num">
                  {fmt(b.msun, 3)} M☉ <Tag>{b.tag}</Tag>
                </td>
                <td className="num">{o ? fmtLength(o.rsM) : "…"}</td>
                <td className="num">
                  {o ? `${fmtLength(o.spaghettiM)} (${fmt(o.spaghettiM / o.rsM, 3)} r_s)` : "…"}
                </td>
                <td>{o ? VERDICT_TEXT[tideVerdict(o.spaghettiM, o.rsM)] : "…"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="hint">
        Sgr A* mass: 4.30 × 10⁶ M☉, “with a precision of about ±0.25%” (GRAVITY Collaboration 2022,
        A&amp;A, arXiv:2112.07478).
      </p>
      <LearnMore entry={getEntry("spaghettification")} />
      <LearnMore entry={getEntry("sgr-a-star")} />
    </section>
  );
}
