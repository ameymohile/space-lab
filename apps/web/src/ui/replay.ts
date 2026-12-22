// Replays a scenario-v2 recipe through the worker (TASK-0023, TASK-0038;
// docs/contracts/scenario-v2.md): loadPreset, then each edit in order. Every name is resolved
// against the newest snapshot only after the previous step's rebuilt snapshot has landed, so a
// body added by one step (addBody) can be placed by the next (setState). The first rejected step
// stops replay; the run then holds the steps before it, which the worker has already validated.
import type { Snapshot, Vec3 } from "../model";
import type { Scenario, ScenarioEdit } from "../persistence/scenario";
import type { BuilderOption, Preset } from "../sim/protocol";
import type { EditOpts, EditResult, Sim } from "./useSim";

export type ReplayOps = {
  presets: readonly Preset[];
  /** worker-v1.3 options from `ready`, looked up by the recipe's ids. */
  templates: readonly BuilderOption[];
  starKinds: readonly BuilderOption[];
  latestSnapshot: () => Snapshot | null;
  loadPreset: (preset: Preset, quiet: boolean) => Promise<EditResult>;
  setMass: (index: number, name: string, massKg: number, quiet: boolean) => Promise<EditResult>;
  addPlanet: (orbitM: number, massKg: number, quiet: boolean) => Promise<EditResult>;
  removeBody: (index: number, name: string, quiet: boolean) => Promise<EditResult>;
  addStar: (
    kind: BuilderOption,
    positionM: Vec3,
    velocityMS: Vec3,
    opts: EditOpts,
  ) => Promise<EditResult>;
  addCompanion: (
    kind: BuilderOption,
    host: number,
    separationM: number,
    opts: EditOpts,
  ) => Promise<EditResult>;
  addBody: (
    template: BuilderOption,
    host: number,
    orbitM: number,
    massKg: number | null,
    opts: EditOpts,
  ) => Promise<EditResult>;
  setState: (
    index: number,
    name: string,
    positionM: Vec3,
    velocityMS: Vec3,
    opts: EditOpts,
  ) => Promise<EditResult>;
  setStarAge: (index: number, name: string, ageS: number, quiet: boolean) => Promise<EditResult>;
  replaceStar: (index: number, name: string, kind: number, quiet: boolean) => Promise<EditResult>;
};

export type ReplayOutcome =
  | { ok: true; steps: number }
  /** `step` is 1-based over all steps (step 1 loads the preset); `applied` steps succeeded. */
  | { ok: false; step: number; steps: number; applied: number; message: string };

/** Total worker steps for a recipe: the preset, then every edit. */
export const replaySteps = (scenario: Scenario): number => 1 + scenario.edits.length;

export function describeEdit(edit: ScenarioEdit): string {
  switch (edit.type) {
    case "setMass":
      return `change ${edit.name}'s mass`;
    case "addPlanet":
      return "add Nova";
    case "removeBody":
      return `remove ${edit.name}`;
    case "addStar":
      return "add a star";
    case "addCompanion":
      return `add a companion star to ${edit.host}`;
    case "addBody":
      return `add a body around ${edit.host}`;
    case "setState":
      return `place ${edit.name}`;
    case "setStarAge":
      return `set ${edit.name}'s age`;
    case "replaceStar":
      return `replace ${edit.name}`;
  }
}

function indexOf(ops: ReplayOps, name: string): number {
  return ops.latestSnapshot()?.bodies.findIndex((b) => b.name === name) ?? -1;
}

const refuse = (message: string): EditResult => ({ ok: false, code: "invalid", message });
const missing = (name: string) => refuse(`${name} is not in the system at this step.`);

/** The replay operations of the live simulation (library loads, undo and redo). */
export function replayOps(sim: Sim): ReplayOps {
  return {
    presets: sim.state.presets,
    templates: sim.state.templates,
    starKinds: sim.state.starKinds,
    latestSnapshot: sim.latestSnapshot,
    loadPreset: sim.loadPreset,
    setMass: sim.setMass,
    addPlanet: sim.addPlanet,
    removeBody: sim.removeBody,
    addStar: sim.addStar,
    addCompanion: sim.addCompanion,
    addBody: sim.addBody,
    setState: sim.setState,
    setStarAge: sim.setStarAge,
    replaceStar: sim.replaceStar,
  };
}

/**
 * Sends one recipe edit, quietly, with names resolved against the newest snapshot (TASK-0074
 * redo). Like every edit it rebuilds the run at t = 0.
 */
export async function runEdit(ops: ReplayOps, edit: ScenarioEdit): Promise<EditResult> {
  const quiet: EditOpts = { quiet: true };
  switch (edit.type) {
    case "addPlanet":
      return ops.addPlanet(edit.orbitM, edit.massKg, true);
    case "addStar": {
      const kind = ops.starKinds.find((k) => k.id === edit.kind);
      if (!kind) return refuse(`This build does not offer star type ${edit.kind}.`);
      return ops.addStar(kind, edit.positionM, edit.velocityMS, quiet);
    }
    case "addCompanion": {
      const kind = ops.starKinds.find((k) => k.id === edit.kind);
      if (!kind) return refuse(`This build does not offer star type ${edit.kind}.`);
      const host = indexOf(ops, edit.host);
      if (host < 0) return missing(edit.host);
      return ops.addCompanion(kind, host, edit.separationM, quiet);
    }
    case "addBody": {
      const template = ops.templates.find((t) => t.id === edit.template);
      if (!template) return refuse(`This build does not offer body template ${edit.template}.`);
      const host = indexOf(ops, edit.host);
      if (host < 0) return missing(edit.host);
      return ops.addBody(template, host, edit.orbitM, edit.massKg, quiet);
    }
  }
  const index = indexOf(ops, edit.name);
  if (index < 0) return missing(edit.name);
  switch (edit.type) {
    case "setMass":
      return ops.setMass(index, edit.name, edit.massKg, true);
    case "removeBody":
      return ops.removeBody(index, edit.name, true);
    case "setState":
      return ops.setState(index, edit.name, edit.positionM, edit.velocityMS, quiet);
    case "setStarAge":
      return ops.setStarAge(index, edit.name, edit.ageS, true);
    case "replaceStar":
      return ops.replaceStar(index, edit.name, edit.kind, true);
  }
}

/**
 * Runs the recipe. `onStep(step, steps)` reports progress before each worker step. `cancelled`
 * is checked between steps (e.g. the panel unmounted) and stops without another command.
 */
export async function replay(
  scenario: Scenario,
  ops: ReplayOps,
  onStep: (step: number, steps: number) => void,
  cancelled: () => boolean = () => false,
): Promise<ReplayOutcome> {
  const steps = replaySteps(scenario);
  const preset = ops.presets.find((p) => p.id === scenario.preset);
  if (!preset) {
    return {
      ok: false,
      step: 1,
      steps,
      applied: 0,
      message: `This build does not offer starting system ${scenario.preset}.`,
    };
  }
  onStep(1, steps);
  const loaded = await ops.loadPreset(preset, true);
  if (!loaded.ok) return { ok: false, step: 1, steps, applied: 0, message: loaded.message };
  for (let k = 0; k < scenario.edits.length; k++) {
    if (cancelled()) {
      return { ok: false, step: k + 2, steps, applied: k + 1, message: "Loading was interrupted." };
    }
    const edit = scenario.edits[k] as ScenarioEdit;
    onStep(k + 2, steps);
    const result = await runEdit(ops, edit);
    if (!result.ok) {
      return {
        ok: false,
        step: k + 2,
        steps,
        applied: k + 1,
        // The engine's first sentence ("Nova could not be added.") repeats the prefix; drop it.
        message: `Could not ${describeEdit(edit)}. ${result.message.replace(/^[^.]*could not be [a-z]+\.\s*/, "")}`,
      };
    }
  }
  return { ok: true, steps };
}
