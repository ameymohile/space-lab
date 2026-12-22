// Replays a scenario-v1 recipe through the worker (TASK-0023, docs/contracts/scenario-v1.md):
// loadPreset, then each edit in order. Every name is resolved against the newest snapshot only
// after the previous step's rebuilt snapshot has landed. The first rejected step stops replay;
// the run then holds the steps before it, which the worker has already validated.
import type { Snapshot } from "../model";
import type { Edit, Scenario, ScenarioEdit } from "../persistence/scenario";
import type { Preset } from "../sim/protocol";
import type { EditResult } from "./useSim";

export type ReplayOps = {
  presets: readonly Preset[];
  latestSnapshot: () => Snapshot | null;
  loadPreset: (preset: Preset, quiet: boolean) => Promise<EditResult>;
  setMass: (index: number, name: string, massKg: number, quiet: boolean) => Promise<EditResult>;
  addPlanet: (orbitM: number, massKg: number, quiet: boolean) => Promise<EditResult>;
  removeBody: (index: number, name: string, quiet: boolean) => Promise<EditResult>;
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
  }
}

function indexOf(ops: ReplayOps, name: string): number {
  return ops.latestSnapshot()?.bodies.findIndex((b) => b.name === name) ?? -1;
}

async function runEdit(ops: ReplayOps, edit: Edit): Promise<EditResult> {
  if (edit.type === "addPlanet") return ops.addPlanet(edit.orbitM, edit.massKg, true);
  const index = indexOf(ops, edit.name);
  if (index < 0) {
    return {
      ok: false,
      code: "invalid",
      message: `${edit.name} is not in the system at this step.`,
    };
  }
  return edit.type === "setMass"
    ? ops.setMass(index, edit.name, edit.massKg, true)
    : ops.removeBody(index, edit.name, true);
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
    const edit = scenario.edits[k] as Edit;
    onStep(k + 2, steps);
    const result = await runEdit(ops, edit);
    if (!result.ok) {
      return {
        ok: false,
        step: k + 2,
        steps,
        applied: k + 1,
        message: `Could not ${describeEdit(edit)}. ${result.message}`,
      };
    }
  }
  return { ok: true, steps };
}
