# TASK-0014 Learn panel and field help in the inspector
Assigned. Owner: Claude "ui2". Branch task/0014-learn, worktree .tools/0014-learn, base 49e88e7.
**Allowed:** apps/web/src/ui/Learn.tsx (new), apps/web/src/ui/FieldHelp.tsx (new), minimal wiring edits in apps/web/src/ui/Readout.tsx and App.tsx, the styles.css additions in a clearly marked block, this file. Don't edit apps/web/src/education (consume its API).
## Acceptance
- [ ] For the selected body, a "Learn" section: beginner text first, then an "Advanced" disclosure with the equations (plain-text plus meaning; no math library), "Established" vs "Limitations" lists, a classification badge (text, not colour-only) and source links (rel="noopener noreferrer", external marker). Topic links for the concepts (gravity, Verlet, barycenter, synthetic phases, scale modes) open in the same panel, with a Back control.
- [ ] Each inspector value gets a help toggle (a button with aria-expanded) showing its fieldHelp text. No hover-only tooltips.
- [ ] Keep DESIGN_SYSTEM tokens and keyboard behaviour. Run npm run check (all gates) and record the result. The e2e must still pass.
