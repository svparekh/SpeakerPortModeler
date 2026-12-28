# THIS PLAN IS COMPLETE. DO NOT LOOK AT IT AND DO NOT USE IT

# Implementation plan: one workspace, flow solver, port noise

Written 2026-12-26 against commit `35ac0d8`. For the Claude session that carries it out.

**Status: started on 2026-12-26. See the boxes under [Stages](#5-stages) and the [Log](#log).**
Read the whole file first, appendices included. Where this file and an idea of your own differ, follow the file or ask.
Follow [AGENTS.md](../AGENTS.md). Tick the boxes as stages finish, and record any departure from this plan under [Log](#log).
Line numbers refer to `35ac0d8` and will drift; search for the function name.

## Contents

1. [What was asked for](#1-what-was-asked-for)
2. [Decisions](#2-decisions)
3. [Starting point](#3-starting-point)
4. [Rules for every stage](#4-rules-for-every-stage)
5. [Stages](#5-stages)
6. [Results that will change](#6-results-that-will-change)
7. [Risks](#7-risks)
8. [Sources](#8-sources)
9. [Log](#log)

Appendices: [A. The owner's words](#a-the-owners-words) · [B. The reference picture](#b-the-reference-picture) · [C. Why each change was approved](#c-why-each-change-was-approved) ·
[D. Features that must survive](#d-features-that-must-survive) · [E. Published port-noise data](#e-published-port-noise-data)

## 1. What was asked for

The owner's requests, combined. Later messages override earlier ones. The exact words are in [appendix A](#a-the-owners-words).

- A more professional site. The supplied picture (a mock "SONUS CAE Studio" window) is a source of ideas, not a design to copy.
- Components and Physics tabs on the left, a toolbar on top, realistic speaker models.
- The airflow speed control changes how the air moves instead of how fast it plays. Fix that.
- Not sure whether graphs belong at the bottom or the side.
- A CFD-style solver instead of real-time airflow. Using a lot of computer resources and time is acceptable, as in a desktop program.
- An estimated solve time.
- Prediction of port noise with a visualization, and a note giving the ± error.
- A warning that shows whether air speed is high or low for each section of the port.
- An error label, such as ±0.3% or ±3 dB, on every calculated result that can be off.
- Mesh import as part of this work; the file types are ours to choose.
- An option to add a radius or curve on the inside of the mouth, at the end of the flare or port.
- The changes earlier held back by "do not remove existing features" are now approved: see section 2.
- All other features keep working. Run a reviewer and a validator at the end.

### Real time or solve first

The owner thought real time costs accuracy and asked to be corrected if not. The answer given, and agreed: they are right. The present view combines formulas, is not a flow solver, and no result depends on it.
A grid that could keep up with live playback would have only about five cells across a port. So the flow is solved first, then replayed.

### Limits the owner has been told about

Keep these visible in the app and docs, and do not claim more:

- Fine turbulence is approximate.
- The flow solver is checked against exact solutions and grid refinement. It is not called validated without measured data.
- Noise carries its error note and is "estimated, not validated". Tightening it needs a recording of a real port at known voltages and distance.
- Solve times are projections until measured.

## 2. Decisions

| Topic | Decision | From |
|---|---|---|
| Graphs | Bottom by default; can move to the side, fill the window or collapse | Our recommendation, owner undecided |
| Geometry and Response pages | Merge into one workspace | Approved |
| Quick airflow view | Retire, with its Low quality and Hardware acceleration options, but only after the solver passes stage 7 | Approved |
| Air | One model for everything, from the entered temperature, pressure and humidity | Approved |
| Cone size and travel | Entered once | Approved |
| Geometry's port air speed | Use the driver calculation when driver data is complete; otherwise the present estimate, labelled as an upper estimate | Approved |
| 10 and 17 m/s marks | Keep as the starting limits, but per section, with Low, Moderate and High labels | Owner wants a warning kept |
| Solved port losses | Feed into the response graphs, original curve kept for comparison | Approved |
| `app.js` | Split, only the parts these stages touch | Approved |
| Mesh formats | STL, 3MF, OBJ, GLB. No STEP: it needs a very large extra library | Ours to choose |
| Mesh roles | Enclosure (calculated and solved) and speaker (appearance only). Ports stay parametric, because tuning needs their dimensions | Ours |
| Rounded ends | "Inside of the mouth" is read as the air-side edge. Separate settings for the inside and outside end | Our reading. It was pointed out to the owner, who then approved the plan |
| Noise without a usable published constant | Show comparisons between designs only, no dB level, and tell the owner | Pointed out to the owner, who then approved the plan |
| Noise limits that raise a speed label | 25 and 35 dB(A) at 1 m, our judgement | As above |
| Heavy computing | No time limit and no "too slow" cut-off. Never drop a quality level because it takes long; show the estimate and let the user choose | Owner |
| Error labels | On every calculated result that can be off, with what the figure rests on. See [Error labels](#error-labels) | Owner |
| Undo and redo | New, added to the toolbar | Proposed by us in the first plan and in this file; not discussed separately |
| Drive for the solver | Driver data and voltage when entered, otherwise cone travel | Proposed by us, approved |
| Room at startup | Off, as in the owner's last commit. The test that expects it on is out of date | Assumption |
| Bracing and damping wool seen in the picture | Not added; no calculation covers them | Ours |

## 3. Starting point

### Code

Static site, plain scripts on the global `SPM`, no build step, no server. Read [ENGINEERING.md](ENGINEERING.md) first.

| Piece | Where |
|---|---|
| State and defaults | `initial()` in `assets/js/app.js:8`; `defaults()` in `assets/js/simulation.js` |
| Build files | `stateKeys`, `limits`, `options`, `exportBuild`, `conform`, `importBuild`, `app.js:284`–`356` |
| STL import | `app.js:187`–`212`, `updateMesh` at `:110`, `meshPrepare`, `meshDistance`, `meshCrosses` |
| Port shape | `radiusAt` `:488`, `mouthScale` `:498`, `throatArea`, `sectionHalf` `:502`, `endLength` `:512`, `boreInertia`, `effective` `:520`, `duct` `:528`, `pipeResonance` `:538`, `rearOpening` `:955`, `drawPort` `:1002` |
| Fixed air values | `airSpeed = 343, airDensity = 1.2`, `app.js:664` |
| Speaker drawing | `speakerProfile` `:1053`, `drawSpeaker` `:1060`, `moveCones` `:2067` |
| Speed gauge | `speedKind` `:1389`, `velocityGauge` `:1394`; flow from `peakFlow` `:1251` |
| Quick airflow | `app.js:1744`–`2314`, `airflow-gpu.js`, `physics/airflow.js` |
| Sound view | `app.js:2315`–`2480`. Its playback already uses fixed steps and blends between them |
| Response page | `simulation.js`, attached in `buildWorkspaces` `:2571` |
| Section drawing | `loop()` `:2539`: each group is drawn into the stencil, layers 0–3 decide what is shown, sectioned or hatched |

Layers: 0 shown and sectioned, 1 shown only, 2 sectioned only, 3 hatched faces.

### Cause of the speed fault

`stepFlow` moves the air by `dt = flowTick / flow.slow`, but tracer life (`t.spent += tick`, 1.5–4.5 s) and trail length (12 of 18 points, one per screen step) are in screen time.
At 37 Hz:

| Speed | Tracer life, bass cycles | Trail, bass cycles |
|---|---|---|
| 1000× slower | 0.06–0.17 | 0.007 |
| 100× | 0.55–1.7 | 0.07 |
| 50× | 1.1–3.3 | 0.14 |

The calculation step also changes with speed. The replay in stage 7 replaces this view, so the old view is not repaired.

### Tests

175 tests, 174 pass. The failure, "the app opens with the room and airflow on", is not from this work: commit `35ac0d8` turned the room off.
`tests/PortPlacementViewer.test.cjs` (92 tests) takes about 150 s in one process and about 60 s when split into eight parallel parts. The other six files take a few seconds.
The harness `makeApp` runs `app.js` in a sandbox with a mock page. It finds the start-up line `rebuildInputs(); resize(); buildViews(); refresh(); loop();` by its text and exposes internals there, so changing that line breaks every test in the file.

### Measured computing speed

Owner's computer: Ryzen 7 5700X, Radeon RX 5700 XT, 32 GB, Edge 159. WebGPU available (`amd`, `rdna-1`), buffers up to 2 GiB. Headless Edge, 400 passes, three repeats:

| Cells | One pressure pass (7 points, f32) | One advection pass (three trilinear samples of vec4) |
|---|---|---|
| 1.05 million | 0.085 ms | 0.30 ms |
| 4.18 million | 0.29 ms | 0.58 ms |
| 8.39 million | 0.72 ms | 1.21 ms |

This is a simplified uniform-grid test, not the solver.

## 4. Rules for every stage

- The site works at the end of each stage. Do not commit or push unless asked.
- Before stage 1, write the list of existing features (`docs/FEATURES.md`): every control, view, import, export and shortcut. It is the checklist for stage 12. Mark the ones retired on purpose.
- Every formula gets a test against an independently derived value. Tolerances are stated, with their reason.
- Add each source to `REFERENCES.md` in the same change that uses it, with whether it was really opened. Do not use a constant from memory where a result depends on it; if no source can be opened, say so on the page and in the docs.
- Update `ENGINEERING.md` and `MISSING_DATA.md` in the stage that changes them.
- The drawn driver, tracers and colours never feed a calculation.
- Check each visible stage in a real browser: light and dark, 1440, 1050 and 390 px wide, keyboard only, reduced motion. The mock page in the tests cannot show layout or shader faults.
- Keep tests quick: run independent files at once.
- No calculated result is shown without its error label.

### Error labels

Required by the owner: wherever a calculation can be off, the page says by how much. The labels start in stage 3 for all present results; every later stage adds its own.

**What a label shows**
- The figure beside the value, in the value's own way of being wrong: `38.2 Hz ±6%`, `86 dB ±1.5 dB`. Two sides where they differ: `+0.5 / −5 dB`. It says where the true value may lie relative to the one shown, so a model that reads high gets the larger figure on the minus side.
- What it rests on, as a word, not only a color:

| Word | Meaning |
|---|---|
| Measured | Largest difference found against published measurements. The number of comparisons is given |
| Checked | Compared with exact or separate calculations only. Real speakers may differ more |
| Estimated | Our judgement or an unconfirmed source |
| Inputs only | The effect of the inputs is known, the model's own error is not. Written "at least ±x" |

- Hover, focus or tap opens the parts: model, inputs, grid, and where each comes from.
- Charts: a shaded band around the main curve and the range in the pointer readout. With several curves, only the chosen one has a band. CSV gets lower and upper columns, added after the present ones.
- 3D colours and maps: one label in the legend.
- Exact results get none: counts, entered values, and geometry that follows directly from the entered dimensions. They do get one if the dimensions have a tolerance that matters.
- No rounding that hides the error: do not show more digits than the figure supports, except in the export.

**How the figure is found**
1. *Model:* from the table below, for the conditions at hand. Outside the range that was compared, the word drops to Estimated and the figure widens.
2. *Inputs:* repeat the calculation with each input moved by its tolerance. Tolerances can be edited in the Physics tab. Starting values, our assumptions: dimensions ±0.5 mm, volume ±2%, driver values ±10%, or ±5% for own measurements, Vas ±20%. Tie them to evidence where there is some: two of the maker's sheets for one driver differ by 6% in Fs and 38% in Vas; four samples of another ran from 59 to 67 Hz. Driver values are linked by equations: move the independent ones and re-solve, do not move all at once.
3. *Grid:* for solver results, the difference between grid sizes.
4. Combine independent parts as root sum of squares, each side by itself. Known one-sided errors are not averaged away.
- There are too few comparisons for a confidence level. Say "largest difference seen", never "95%".
- Never narrow a figure without new evidence. Record its source in `ENGINEERING.md`.
- Keep the figures in one file, `assets/js/physics/uncertainty.js`, that runs in Node, with the source of each in a comment. No figures typed into page code.
- Input repeats run after an edit finishes, never during live movement. A sweep takes 12 ms; the free-standing solve is slow, so keep its result while only driver values move.

**Starting figures for the model part**, from `ENGINEERING.md` and the page notes. Confirm each against the tests when it is entered.

| Result | Starting label | Basis |
|---|---|---|
| Tuning, effective length | ±6%, Measured | Three ports within 1.5%; one complete box calculated 6% high |
| Length calculator | The length range that follows from the tuning's figure | Derived: near tuning, length changes by about twice the percentage of effective length |
| Pipe resonance | Inputs only | Never measured; approximate for flares |
| Net volume, displacement | Inputs only; for an imported mesh, Estimated | Sampled; mesh displacement uses a bounding box |
| Clearances | ± the sampling distance, Estimated | Sampling can miss narrow collisions; the present warning stays |
| Level, 63 or 80 Hz up to 1 kHz | ±1.5 dB, Measured | Three drivers; one nearly always too high. Vented boxes were never measured |
| Level at 50 Hz | +0.5 / −2 dB, Measured | 0.3 and 2 dB too high |
| Level at 40 to 25 Hz | +0.5 / −5.5 dB, Measured | 0.4 to 5.4 dB too high. Lower still: Estimated and wider |
| Free-standing correction | ±1.5 dB, Measured, 400 Hz to 1 kHz; ±2 dB below | One published panel; under 0.45 dB against a separate solver for ordinary boxes, about 1 dB for large ones |
| Lower impedance peak | ±1%, Measured | One box |
| Upper and sealed-box impedance peak | +1 / −18%, Measured | 15 and 21% high in one box with doubtful driver data |
| Impedance fit: Fs; Qms; Qes | ±2.1%; ±15%; ±31%, Measured | Three drivers. For the cone driver alone 1, 4 and 1% |
| Cone and radiator travel, group delay, acoustic phase | Inputs only | Never compared with a measurement |
| Port air speed | Inputs only; without driver data, "upper estimate" | Never measured |
| Port wall loss | ±1.3%, Checked | Exact solution, smooth walls, low speed |
| Panel resonance | ±1%, Checked, plus inputs | Finite differences. Real joints, cutouts and braces differ more, so say so |
| Boundary gain, room modes, decay time | Checked for ideal rooms, Estimated for real ones; give decay time the widest | Rigid walls, Sabine formula. Mode grid within 0.6% in tests |
| Sound view | ±12% of pressure, Checked | One free-field test limit; walls idealised |
| Solver results | Grid part, plus Estimated | Stage 7b replaces it |
| Rounded ends | From the check in stage 4 | |
| Solved losses in the graphs | From the solver and the loss fit | Stage 10 |
| Noise | ±10 dB, Estimated | Stage 8 |
| Solve time | A range | Stage 7 |

The 0.3% in section 6 is how far tuning moves when both halves use one air model. It is not its error and must not be used as the label.

## 5. Stages

### Stage 1. Split the code
- [x] Done

No change in behaviour or results.

- Move out of `app.js` only what later stages touch, as `SPM` modules created with the shared tools they need, in the way `simulation.js` receives `tools`:

| New file | Holds |
|---|---|
| `assets/js/geometry/port-shape.js` | Radius, area, sections, path, effective length, duct. Pure functions of a port and the box, so it runs in Node |
| `assets/js/geometry/mesh.js` | Mesh preparation, distances, later volume and checks |
| `assets/js/view/speaker-model.js` | Speaker drawing and cone movement |
| `assets/js/view/sound-view.js` | Sound view |
| `assets/js/view/panels.js` | Playback panel shared by sound view and replay |

- Leave the quick airflow in `app.js`; it is deleted later.
- Split `PortPlacementViewer.test.cjs` into about six files by subject (geometry, mesh, room, airflow, sound, response and files), with the harness in `tests/helpers/app.cjs`. `node --test` then runs them in parallel. No test may be lost: count them before and after.
- Correct the start-up test to expect the room off.

**Accept when** all 175 tests pass and an exported build, the CSV export and all numbers on the default page are identical before and after.

### Stage 2. One workspace
- [x] Done

```
┌ toolbar: open save undo redo │ Run solver ▸ ⏸ step speed frequency │ views │ panels theme ┐
├ Components │ Physics ┬──────────────────────────────────────────┬ Results ┤
│ tree                 │ 3D model                                 │ summary │
│ settings of the      │                                          │ details │
│ selected item        ├──────────────────────────────────────────┤         │
│                      │ graphs (resize, side, full, collapse)    │         │
└──────────────────────┴ status: solver progress, messages ───────┴─────────┘
```

- **Toolbar.** Existing file buttons, theme and camera views move here. Icon buttons have a text label or tooltip and an accessible name. On narrow screens the lesser ones go into a menu.
- **Until stage 7** the toolbar has no Run solver button: do not show controls that do nothing. Play, pause, step, speed and frequency act on the quick view or the sound view, whichever is on.
- **Undo and redo (new).** Whole-state snapshots taken when an edit finishes, not during live slider movement. Up to 50; the mesh is held by reference. Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z, but not while typing in a field. Loading a build is one undoable step.
- **Components tab.** A tree: cabinet, speakers, ports, additional areas, room with its obstructions, slice planes. Choosing an item shows its present fields below and selects it in the model. Rows offer add, copy (ports), remove and show or hide where that exists today. The position controls belong to the selected speaker or port. The port length calculator sits with Ports.
- **Physics tab.** Driver, enclosure type and losses, drive level, air, cabinet panels, solver settings. Guided and All parameters stay.
- **Results.** Headline values, tuning, clearances, air speed by section, room, predicted performance, model and confidence. All notes and equations stay.
- **Graphs.** The present charts, plus noise later. Selectable, with a shared pointer. Without driver data the panel shows today's explanation and the example button.
- **Cost.** A sweep takes about 12 ms, a free-standing box 0.1–0.7 s. Run it when an edit finishes, not during live movement; skip it while the graphs are collapsed, except where another result needs it.
- **Preferences.** Panel sizes, graph position and theme go in the browser, not in build files.
- **Look.** The aim is a professional engineering program. Use the ideas marked in [appendix B](#b-the-reference-picture), not its appearance. Restrained: neutral surfaces, one accent, thin separators, tabular figures, no decoration that carries no meaning. Keep the present color variables and both themes. Load the `dataviz` skill before changing charts.
- `simulation.js` keeps its interface; the page elements move, not the logic. Keyboard nudging must no longer depend on `workspace === 'Geometry'`.

**Accept when** every entry of the feature list is reachable, old builds open, and nothing overflows sideways at the three widths.

### Stage 3. One set of inputs
- [x] Done

- **Air.** Replace the fixed 343 m/s and 1.2 kg/m³, and the default `SPM.air()` used for viscosity, by the entered air everywhere: tuning, length solver, pipe resonance, boundary gain, room modes, sound view.
- **Cone size.** With Sd entered, an active speaker's cone diameter is `2√(Sd/π)` and is shown as "from Sd". Without Sd it is entered, as today. Inactive speakers keep their own.
- **Travel.** With complete driver data, travel comes from the calculation at the entered voltage. Otherwise the entered travel is used. Xmax remains the rating.
- **Several active speakers.** The response model covers one driver type. If active speakers have different cone sizes, or their number differs from the driver count, say so; do not average.
- **Port air speed.** With complete driver data: the largest value from the sweep and the frequency where it occurs. Otherwise today's formula, labelled "upper estimate: assumes full cone travel at tuning".
- **Old builds.** Files keep version 1: `importBuild` rejects other versions and `conform` ignores unknown keys, so new fields must be optional with defaults. If saved cone size and Sd differ by over 2%, the driver value is used, the saved one is kept, and a message names both.

- **Error labels.** Build the label, the bands and `uncertainty.js` here, and put labels on every present result: headline, tables, charts, room, panels, impedance fit, export.

**Accept when** every calculated number on the page has a label or is listed as exact in `docs/FEATURES.md`; tests cover combination, two-sided figures, the change of word outside the compared range, and tolerances of zero; both former halves give the same tuning to rounding error, and tests cover complete, partial, conflicting and missing driver data. Expected values that contained 343 m/s are re-derived by hand, not copied from the new output.

### Stage 4. Rounded port ends
- [x] Done

New port fields, each for `Inside` and `Outside`; the default leaves the shape untouched:

| Field | Values |
|---|---|
| `edgeInside`, `edgeOutside` | None, Radius, Elliptical curve |
| `edgeInsideLength`, `edgeOutsideLength` | a, mm along the port |
| `edgeInsideWidth`, `edgeOutsideWidth` | b, mm outward. Equal to a for Radius, and hidden |

**Shape.** Over the last a mm, with x from 0 to a towards the end, the bore moves outward by `e = b·q`, `q = 1 − √(1 − (x/a)²)`. It starts tangent to the bore and ends tangent to the end face. Total length does not change. The curve is added to the flare or straight bore.

**Wall.** The outer skin moves outward by `max(0, b − t)·q`, with t the wall thickness. Up to b = t the outside keeps its size; beyond that a lip forms. Wall thickness stays at or above zero along the curve and reaches zero only at the tip, if b ≥ t.

**Consequences to carry through**
- Limits: a at most half the port length, and the two curves must not meet. Reject with a message; do not clamp silently.
- Rectangular ports: `radiusAt` serves as a scale factor there, which would widen the longer side more. The curve must add the same b to every side. Introduce one function for the area at s and use it in `effective`, `duct`, `sectionHalf`, the air-speed table and anything else that squares `radiusAt / r`.
- `mouthScale` must give the true mouth, curve included, for end corrections, openings and speeds.
- `duct` segments may not straddle the start of a curve.
- Slope tends to infinity at the tip. `flareInertia` stays integrable there, but was fitted to flares. **Check it** against a separate axisymmetric potential-flow solution for a = b = 0.1, 0.25 and 0.5 bore radii at a straight end, and one flared end. If the end correction is off by over 0.06 mouth radii, use a term fitted for this shape and document it.
- Clearances, back opening, displacement volume, hatching and picking follow from the shape functions; test each.

**Accept when** "None" reproduces every previous result exactly, the curves match the check above, and round, rectangular, bent, flush and protruding ports draw without gaps.

### Stage 5. Mesh import
- [x] Done

- Add three.js loaders for 3MF, OBJ and GLB at the revision of the vendored `three.min.js`, r128, with licenses. That revision should still offer them as plain scripts under `examples/js/loaders` (from memory, confirm first); otherwise convert the module by hand and note that. 3MF also needs an unzip library.
- One dialog: file, role, preview size, units, up axis. 3MF states its units; GLB is in metres; STL and OBJ have none, so propose millimetres and show the resulting size for confirmation. Several parts are merged, with their transforms applied.
- **Checks:** each edge shared by exactly two triangles with opposite direction; duplicate and zero-area triangles; self-intersection only if it can be done in reasonable time, otherwise state that it is not checked. Show open edges on the model.
- **Volume.** For a sealed mesh, by signed tetrahedra. An enclosure with a cavity has an outer and an inner shell: use the inner one. A single shell is ambiguous, so ask whether it is the outside or the air space, and for the wall thickness if outside. The entered value always wins.
- **Enclosure** replaces today's STL role, keeping scale, rotation, offset, clearances and picking. It is solved only if sealed.
- **Speaker** mesh replaces the drawn driver for appearance. The recess dimensions still decide volume. It does not move with the cone unless parts are separate and one is named as the cone.
- Meshes are embedded in builds as now, with role and name. A speaker mesh is a new optional entry. Warn above 20 MB.
- Reject unreadable, empty and oversized files (over 2 million triangles) with a reason. Leave the present build alone on failure.

**Accept when** a cube and a hollow box give their exact volumes in every format, damaged files change nothing, and existing STL builds open unchanged.

### Stage 6. Speaker models
- [x] Done

- **Cone driver:** cone with slight curvature, dust cap, half-roll surround, gasket ring, basket with spokes and open windows, spider, voice coil and former, top plate, magnet, back plate, terminals, screw heads.
- **Dome tweeter:** faceplate, dome, small surround, chamber.
- New optional field per speaker: `style`, Automatic, Cone or Dome. Automatic: dome when the name contains "tweeter" or the cone is under 40 mm.
- Every part follows from the entered outside diameter, cone diameter and depth, and stays inside the recess. Shallow recesses shorten the motor and then leave it out, rather than letting it stick through.
- The recess, which counts for volume, becomes a faint outline with a show or hide option. The driver is seen through the clear cabinet.
- Moving parts: cone, cap, coil and former as one; surround and spider bend. Extend the `share` method of `moveCones`.
- Slices still need closed solids: keep the simplified solid for sectioning, and draw the detailed parts on layer 1.
- Merge fixed parts per material to limit draw calls. Materials: matte cone, rubber, painted metal, zinc, copper.

**Accept when** nothing leaves the recess at full travel across recess shapes and extreme sizes, slices still hatch, and frame time on the default model stays within 20% of before.

### Stage 7. Flow solver and replay
- [x] 7a prototype  - [x] 7b checks  - [x] 7c app and replay

**Equations.** Unsteady flow at low Mach number in air of constant density, with compressibility kept in the pressure equation:

    ∂u/∂t + ∇·(uu) = −∇p/ρ + ∇·((ν + ν_t)(∇u + ∇uᵀ))
    ∇·u = −(1/(ρc²)) ∂p/∂t

In the implicit pressure step the second equation adds only a diagonal term, `∇²p − p/(c²Δt²·β)`. Box air then compresses, and port flow and tuning come out of the solution rather than being prescribed. The box compliance factor scales the term inside the cabinet; leakage Ql is a uniform sink proportional to p.

**Method**
- Staggered Cartesian grid, stretched: finest over the port and its mouths, coarser in the box and far outside.
- Curved surfaces by open-area fractions of faces and volume fractions of cells, so the bore area is right without steps. Merge or limit very small cells.
- Second order in time (BDF2 or Crank–Nicolson). Backward Euler damps the resonance by about ωΔt/2 of critical, over 1% at 0.1 ms, and must not be used for the pressure term.
- Advection of second order with a limiter. Eddy viscosity: WALE or Smagorinsky. Wall function where the first cell lies outside the viscous layer.
- Pressure by multigrid with red–black smoothing. Stop on residual, not on a fixed count, and report it. f32 only: check that mass error does not grow.
- Cones are moving-wall velocities on fixed faces. Drive: cone velocity from the driver calculation at the entered voltage and frequency, or the entered travel.
- Outside: open boundary at p = 0, at least eight mouth diameters from the port, plus the space in front of the cones. Room surfaces and obstructions inside that region are walls.
- Start from rest with a smooth ramp. Solve at least three cycles, then until port flow amplitude and phase change by under 1% from one cycle to the next, at most ten. Store the last. Say so if it did not settle.

**Files.** `physics/flow-grid.js` (grid and fractions), `physics/flow-solver.js` (plain reference version, runs in Node), `solver/flow-gpu.js` (WebGPU), `solver/worker.js`, `view/flow-replay.js`. The reference version doubles as the fallback without WebGPU and as the check on the shaders.

**Running it.** In a Web Worker. Submit work in pieces of at most about 50 ms so the display stays responsive and the driver does not reset. Run, Pause, Resume, Cancel. Handle a lost device, lack of memory and a hidden tab. Editing leaves the last solution visible, marked out of date. Check whether workers start when `index.html` is opened directly as a file; if not, explain it on the page.

**Quality**

| | Cells across the bore | Cells in total | Time | Memory, about |
|---|---|---|---|---|
| Draft | 10 | 1.1 million | 1.8 min | 0.5 GB |
| Standard | 16 | 2.3 million | 4.4 min | 0.7 GB |
| Fine | 25 | 4.7 million | 11 to 13 min | 1.0 GB |
| Maximum | 40 | 10 million | about 40 min, from the time of one step | 1.7 GB |

Measured with the default 41 mm port at 37 Hz and 21 m/s on the owner's computer, seven to nine cycles. The projection had been 15–50 s, 1.5–5 min, 5–17 min and 25–80 min.

**Time estimate in the app**
- Next to each quality before running: `T = steps × (passes × cells / R₁ + cells / R₂)`, with R₁ and R₂ from a short test of the real solver on this computer. Keep them per graphics card. Steps follow from frequency, top speed, finest cell and cycles.
- Shown as a range, with memory. "Not measured yet" until the test has run. Without WebGPU the test runs on the processor version.
- While running: time left from the recent average and the cycles still expected, updated about once a second. After: time taken, which improves the stored figures.
- Goal: the estimate is within a factor of 1.5 of the actual time at Draft and Standard.

**Checks (7b)**, each with a stated tolerance fixed before running:

| Check | Compared with |
|---|---|
| Oscillating laminar flow in a tube | Exact Womersley solution |
| Taylor–Green vortex | Exact decay, order of accuracy in space and time |
| Closed box with a piston | Exact pressure |
| Helmholtz resonator: frequency and decay | `box.js` and `port.js`, at small amplitude |
| Mass | Cone, port, leak and storage balance each step |
| Flow over a sphere or cylinder, or a pulsed jet | Published values, once a source is opened |
| Default port at Draft, Standard, Fine | Trend in peak speed, port flow and loss; observed order and remaining error |
| GPU against reference version | Same small case |
| Mirror symmetry; rotated port | Same answer |

Expected not to be exact: fine turbulence, the transition to turbulence, separation from smooth curves.

**Replay (7c)**
- 48 moments of one cycle, averaged to at most about 1 million cells, 16-bit. Up to about 0.3 GB. Keep the latest in IndexedDB under a hash of the inputs, so that a reload does not lose an hour's work. Not in build files.
- Play, pause, step, scrub; speed; tracers; trail length; velocity and pressure colours on a slice; velocity scale. Frequency is a solver input.
- **Tracers use simulated time throughout.** Fixed step, life and trail as fractions of a cycle, positions blended between steps. Test: positions at a given phase are identical at 50× and 1000×.
- Also shown: port flow, port speed and box pressure over the cycle, Reynolds number, grid and residual.
- Before the first solve, the view offers Run with its time estimate.

If a check fails and cannot be fixed, stop and tell the owner; do not hide it behind a wider tolerance.

### Stage 8. Noise
- [x] Done

**Model**
1. The solution gives speed and resolved turbulence at each edge and in each mouth jet, over the cycle.
2. A published scaling law for flow leaving a pipe gives sound power: about the sixth power of speed for edge (dipole) noise, the eighth for free turbulence. Average the power over the cycle, not the speed. **The constant, spectrum and range of validity must come from a source that was opened.** NASA 19690002231 is the first to read.
3. `portResponse`, evaluated above the bass range, supplies the emphasis at pipe resonances. It holds for plane waves, up to the first cross mode at `1.84 c/(2πa)`, about 5 kHz for the default bore; mark or cut the spectrum there.
4. Level at 1 m in the space chosen for the response, in third octaves and dB(A).

The solver does not produce the noise directly: its grid does not carry sound at these frequencies.

**Error note**
- Beside every figure: "Estimated, not validated, ±10 dB". The 10 dB is our judgement. If no usable constant can be opened, show differences between designs only, and tell the owner.
- Calculated band: root sum of squares of the model error and the effect of speed error, `60·log₁₀(1 + δ)`; 20% in speed is 4.8 dB. δ comes from the grid comparison and is never below 10%.
- Differences between designs get their own figure, since the constant cancels. Take it from the comparison below.
- Never show a narrower band because it looks better.

**Comparison:** Bezzola (2019), slotted ports with continuous flare, 180 mm (3:1) and 240 mm (4:1), noise in an octave around f₁ against drive.
- Ranking of straight and flared ports, and of the three flares.
- Place of the peak: about 950 and 715 Hz. The paper takes f₁ as c/2L without end corrections; ours includes them and will be lower.
- Growth with drive level, read off figures 9 and 11.
- The paper gives no air speeds and, in the text read so far, not the drivers' data; absolute level cannot be checked. The figures have not been looked at yet.

**Views:** source strength on the port's edges and jets in the model; spectrum with shaded band and, on the same axes, the bass level; level against drive voltage. Scaling from one solution to other voltages is approximate: mark solved points and draw the rest as a dashed line. State that masking by the music is not calculated.

**Also** replace the `MISSING_DATA.md` entry that says no noise level will be shown, and describe there how to measure: known box and port, sine at tuning at five or more voltages, microphone at 1 m off the jet axis, background level, calibrated level, plus port speed if possible.

### Stage 9. Air speed by section
- [x] Done

- Sections: inside end, inner flare, throat, bend, outer flare, outside end. Leave out those a port does not have.
- For each: peak area-average speed at its narrowest place, `flow / area`; after a solve also the highest local speed.
- Labels: Low under 10 m/s, Moderate from 10, High from 17. Text and symbol, not color alone. The limits are shown with their origin: 17 m/s is the customary 5% of the speed of sound, 10 m/s a cautious mark.
- After a solve, a section can also be **raised** by what was calculated, never lowered: separation at the edge, and that section's noise. Starting limits, ours: Moderate from 25 dB(A) at 1 m, High from 35. The row says why it was raised.
- State the boundary-layer Reynolds number's meaning (turbulent above about 500–550) as information only.
- On the model: labels at the sections, which can be switched off.

- When the error range reaches into the next level, say so: "Moderate, may be High".

**Accept when** boundary values, missing sections, several ports and a missing tuning are tested, and flow through all sections of one port is equal.

### Stage 10. Port losses in the graphs
- [x] Done

- From a solution, take the part of the pressure across the port in phase with the flow at the driving frequency. Subtract the linear loss already in `port.js`. Express the rest as a loss coefficient K in `Δp = ½ρK|u|u`; for a sine its equivalent resistance is `(8/3π)·½ρK·û` per unit area.
- `box.js` repeats the sweep until port speed and resistance agree. Limit the repeats and report if they do not settle.
- Graphs: "With solved losses" beside the original curves. It is exact only at the solved frequency and level; dashed beyond half an octave from it.
- Out-of-date solutions are not used.

**Accept when** K = 0 gives the original curves exactly, and power balance still holds.

### Stage 11. Retire the quick airflow view
- [x] Done

Only after 7b has passed. Remove the quick view, `airflow-gpu.js`, those functions of `physics/airflow.js` that nothing uses any more, its preferences and its tests. Keep the tests that apply to the replay. Move its entries in `ENGINEERING.md` and `REFERENCES.md` to a short note on what was replaced and why.

### Stage 12. Review and validation
- [x] Done

1. All tests, syntax checks, and the feature list worked through in Edge, including files saved before this work.
2. **Reviewer agent:** the full diff, for errors, regressions, dead code and departures from AGENTS.md. Read only.
3. **Validator agent**, separate and without the reviewer's findings: re-derives formulas, repeats solver and noise checks from the definitions, tries extreme inputs, compares page and docs with what the code does, and checks that every result has an error label whose figure matches its evidence. The owner asked for both agents.
4. Fix confirmed findings, add a test for each, run everything again.
5. Report what was checked, what was not, and what remains uncertain.

## 6. Results that will change

Tell the owner again when they do.

| Result | Change | Reason |
|---|---|---|
| Tuning and room results | About 0.3% at default air | One air model |
| Port air speed | Often different with driver data, lower or higher | No longer sets the air of the port equal to that of the cone at full travel |
| Response graphs | Additional curve after a solve | Losses at high speed |
| Builds with conflicting cone data | Driver value used, with a message | Entered once |

## 7. Risks

| Risk | Answer |
|---|---|
| Solver slower than projected | Accepted by the owner. Measure at 7a, update the table |
| Solver inaccurate at the port edge | Grid comparison decides; report the error rather than the hope |
| Shader faults differ between graphics cards | Compare with the reference version at first use on a card; only this computer can be tested here |
| No source for the noise constant | Show differences only, and say so |
| Memory runs out at Maximum | Check limits first, offer the next lower quality |
| Merging pages breaks tests tied to element names | Keep the element ids |
| Work grows too large for one session | Each stage stands alone; stop between stages, update the Log |

## 8. Sources

Move each to `REFERENCES.md` when it is first used.

| Source | For | Status |
|---|---|---|
| A. Bezzola, "Optimal Bass Reflex Loudspeaker Port Design", COMSOL Conference (2019). [PDF](https://www.comsol.com/paper/download/679311/bezzola_paper.pdf) | Noise comparison | Section on noise measurements read as extracted text. Figures not viewed |
| A. Salvatti, D. Button, A. Devantier (1998), in `REFERENCES.md` | Compression, distortion against level | Searched for noise: the authors left non-harmonic noise out of the experiment |
| NASA report [19690002231](https://ntrs.nasa.gov/api/citations/19690002231/downloads/19690002231.pdf), noise of flow from a pipe | Scaling law | **Only a search summary seen**: eighth power at higher speed, tending to the sixth at lower |
| [Confined low-Mach jets, JASA (2002)](https://www.surgery.medsch.ucla.edu/spl/papers/2002JASA08.pdf) | Scaling law | Only a search summary seen |
| N. B. Roozen et al., "Vortex sound in bass-reflex ports of loudspeakers", parts I and II, JASA 104 (1998). [Part II record](https://research.tue.nl/en/publications/vortex-sound-in-bass-reflex-ports-of-loudspeakers-part-ii-a-metho/) | Separation judged by a Strouhal number on the edge radius | Only a search summary seen |
| [core.ac.uk 87652199](https://core.ac.uk/download/87652199.pdf) | Flow in ports | Refused access |
| [web.dev, WebGPU in major browsers](https://web.dev/blog/webgpu-supported-major-browsers) | Browser support | Only a search summary seen |

## Log

Date, stage, what was done, what departed from the plan and why.

- 2026-12-26: Plan written. Speed of the graphics card measured. No code changed.
- 2026-12-26, stage 1: Done. The build export, the CSV export and every number on the page were compared in four states with the original and are identical. All 175 tests kept.
  Departure: twelve test files instead of about six, because the vortex ring tests alone took over a minute in one file. The suite went from 157 s to about 52 s.
- 2026-12-26, stage 2: Done. Checked in Edge at 1440, 1050 and 390 px, light and dark, by keyboard and with reduced motion; a build saved by the original program opens.
  Departures: the port length calculator is shown with a selected port, because that is where Ports are edited. Port shape keeps its row of port buttons besides the tree. Graphs below and beside the model keep separate sizes.
- 2026-12-26, stage 3: Done. Tuning at the default air moves by 0.25% (343 to 343.86 m/s). Both former halves now integrate the port once and agree to rounding error, also with filling.
  Departures: (1) *Effective length* is labelled ±12%, not ±6%: length counts twice as much as tuning, so the 6% in tuning could be 12% in length. (2) *Clearances* use the largest amount by which a
  skin can come nearer between two measured points (0.5 to 1.5 mm on the default model), not the spacing itself, which would read ±14 mm. (3) The error of the impedance *peaks* is one of frequency, so the band slides the part of the curve
  that comes from the cone along the frequency axis. (4) Vented boxes were never measured, so their level is Estimated with a further ±2.5 dB, our judgement. (5) A tolerance for panel material (±10%) was added; the plan had none.
  (6) The box resonance in the sound and airflow views takes its sharpness from the driver calculation too, because the calculated travel alone would have made the ports far too quiet.
- 2026-12-26, stage 4: Done. 393 random ports without rounding match the former shape code to 1e-13. The curves were compared with 29 separate potential-flow solutions, not the seven asked for, because free ends needed several wall thicknesses.
  A fitted term of 0.05 mouth radii was needed at free ends, see `ENGINEERING.md`. Departure: ports are "closed without gaps" except that the wall ends in a sharp edge where the curve is at least as wide as the wall is thick.
  Found and left alone: plain free ends ignore the thickness of the wall, up to 0.09 radii for very thick ones. Changing it would change results that this stage must keep.
- 2026-12-26, stage 5: Done. All formats read in Edge; a cube and a hollow box give their volumes to 1e-6. r128 still has the loaders as plain scripts, so nothing was converted.
  Departures: (1) The 3MF loader ignores the unit of the file, so it is read here. (2) A GLB file cannot load anything from the internet. (3) Shells are told apart by which lies in which, not by the direction of their faces, so an outer and an inner box exported as two bodies work too; loose solids inside are taken off the volume.
  (4) With one outside shell, the inside follows from moving every face inward by the wall. (5) Clearances to a mesh use a search tree. With 1.9 million triangles an import took 57 s before and 8 s now; results are the same as from trying every triangle.
  (6) Speaker fields added: side of the file that is the front, move forward, part that moves.
- 2026-12-26, stage 6: Done. No vertex leaves the recess in 630 drivers of extreme sizes, at rest and at full travel both ways. Frame time in Edge is the display's 16.7 ms before and after, so the change is not measurable there.
  Departures: a drawn cone stops where it would leave its recess, which only happens when the entered travel does not fit. The recess outline is a switch per speaker and is saved. Slices show the simplified solids as planned, so motor parts are covered by the hatching of the recess.
- 2026-12-26, stage 7: Done. Checks and results are in `ENGINEERING.md`. The quality table above now holds measured values.
  Draft, Standard and Fine give 20.96, 20.40 and 19.92 m/s for the default port. Fine does not settle fully, so no order can be stated; Draft reads 5 to 9% high. The estimate before a run was 25 to 45 s for one that took 49 s. Solved in Edge as the page opens, with driver data, and with an imported hollow box; a reload keeps the solution. Opened as a file, the page says that it needs a web server.
  Found by the grid comparison and corrected: air in narrow leftover slits beside curved walls ran up to three times too fast (78 m/s in a port with 25 m/s). Such faces now move with the air of the same bore.
  Departures: (1) No multigrid. The compression of the air makes the pressure equation easy, and Chebyshev relaxation takes about 15 sweeps. (2) The transposed part of the viscous stress is left out. (3) The first two cycles are guided by a simple model, and at least four are solved instead of three; a start from rest took far longer to settle.
  (4) Fewer cells than projected, because the grid grows faster away from the ports. (5) An extra file `flow-case.js` turns a build into a case. (6) A mesh is solved from its closed surface. Where the space found differs by over 15% from the volume in use, for example with a mesh of several rooms, it says so and does not run. Meshes over 300,000 triangles are refused.
  (7) The comparison of card and processor runs at the first use of a card in each visit and takes about 5 s.
- 2026-12-26, stage 8: Done. NASA SP-189 (Gordon) was opened and gives usable constants, so a level is shown, ±12 dB.
  Of the five ports of the paper, the straight ones come out loudest and rounding helps, as measured. The order of the three flares is wrong, so the page says that only differences over 6 dB count.
  Departures: (1) The turbulence calculated by the solver is not used, because the published laws need speeds, not turbulence; the highest local speed stands for the jet. (2) The paper gives no spectrum for noise from an edge; the shape for separated air is used for both. (3) The constants were read off a printed figure. (4) Without driver data the drive axis shows the share of the entered travel, not volts.
  (5) Growth of the noise with drive was not compared with the paper, which gives neither air speeds nor driver data.
- 2026-12-26, stage 9: Done. An extra file `port-speed.js` holds the limits. In a flare the label shows the speed at its narrow end, so it equals that of the throat. The factor 1.3 by which local air must exceed the average to raise a section is ours.
- 2026-12-26, stage 10: Done. The effect on the air mass is left out; only the loss is fed back.
- 2026-12-26, stage 11: Done, in the same step as 7c, because two airflow views side by side could not have shared their controls. The quick view, its two files and six test files are gone; what replaced it and why is in `ENGINEERING.md`.
- 2026-12-26, **correction to a decision:** the air speed without driver data was to be labelled an upper estimate. That is wrong. It takes the port to move as much air as the cone, but near the tuning the port moves more: the example driver, played until its travel is used up above the tuning, gives about 32 m/s before losses, where this figure says 9.6. It now says "rough estimate" and why.
  Also corrected in the browser check: labels and noise bands on the model were drawn at the wrong depth or not at all, the bar was too wide between 1331 and 1475 px and at 390 px, and the error of a level change now grows with the change.
- 2026-12-26, stage 12, reviewer: found one crash and ten smaller faults, all confirmed and corrected, those in the calculation and the page logic with tests. A port with a flare that does not widen broke the page once it was solved; the length calculator makes such ports. Dragging a slider repeated the sweep with losses at every step. With a driver count other than the number of driving speakers, the solver moved a different amount of air than the driver calculation. The frequency field was overwritten while typing during a run. Undo worked behind the import dialog. Reset left the frequency. Noise bands stayed when the airflow was hidden. The slice of rectangular ports used a round radius. A note denied the noise level. The memory limit of the card was not checked. Unused code was removed.
  The browser pass over the feature list found one more: labels on the model could stop the page for ever when they overlapped (from a change of the same day). Five builds saved by the original program open with the same volume and a tuning within 0.3%.
- 2026-12-26, stage 12, validator: loss loop, power balance, noise laws, grid geometry, tuning and mass balance agree with its own derivations. Corrected, with tests: labels of solved results left out the errors of the entries; the bass is far less certain below the tuning than the fixed ±2 dB said; a few results had no label; two Reynolds numbers used different diameters; a port without length gave a misleading message; a box without air showed a negative volume; a loss too small to tell read as exactly 0.
  Two solver checks were documented with wrong figures. The tube test sampled cut cells more finely than the program did; the program now does the same, and the comparison runs were repeated. The cylinder test left out a term and drifted; corrected, it converges to within 1.2%.
  Not corrected, inside the stated error: the gain of the noise from the inside end can be up to 3 dB low.

## Appendices

### A. The owner's words

Quoted as written, in order.

**First request, with the picture**
> Make this website more professional. I've attached an image with ideas I want to pull into this site. I want the components and physics tabs on the left. I want the tool bar on the top. I want speaker models to be more realistic like shown in the image. The current airflow simulation also needs some tweaking. The speed control does not seem to impact the speed but actually changes how the visualized air moves. I'm not sure if I like the graphs in the bottom (like the image) or on the side (like it is now). You do not need to follow the image, that is just reference idea and not how I want my site to look or work like. I don't need the real-time airflow, but a solver like a CFD would. I think real time sacrifices accuracy (if you think thats not true then we can keep realtime). No current features should be removed, ensure working condition of all features. Run a reviewer and validator. Use AGENTS.md. Create a plan first and then ask me to confirm before you make the changes.

**After the first plan**
> You said: "If Standard isn't practical in a browser", I don't mind if computer resources are used like a regular app would in the browser (browser should be able to do this calculation even if it takes resources/time).
>
> You said: "won't predict chuffing noise", I'd like to predict the noise and have a visualization for it. Add a note indicating +- error.
>
> Replan and also note what you would like to change but can't because of my instruction to not remove any existing features and not to touch anything existing.

**After the second plan**
> make sure to include estimated time to render for the flow solver. "Replace the 10 and 17 m/s warnings", I want to keep some sort of warning at least to indicate what is a high or low air speed for each section. I also want to include the mesh import feature in this (you can decide best import file types). I want an option on the port geometry to add a radius or curve on the inside of the mouth of the flares/end of the port. I'll approve the other changes i wouldnt allow before so make a new plan. make no actual changes yet

**After the third plan:** asked for it as a file. **After reading the file:** "Yeah this looks good", and asked for the missing details, which are these appendices.

**Later**
> i want error labels wherever there can be error within a caclulation. So if its +-0.3% or +-3db whatever. add that to the plan

"No current features should be removed" still holds for everything except the changes in [appendix C](#c-why-each-change-was-approved).

### B. The reference picture

A mock desktop program, "SONUS CAE Studio v4.5", dark theme. It is in the repository. Its numbers and labels are invented and partly misspelled; take nothing from them. Do not take UI style from the reference image. Keep current styles for buttons, colors, sliders, etc.

| In the picture | Use |
|---|---|
| Left: tabs Components and Physics, search box, tree (enclosure, baffle, bracing, port, woofer, midrange, tweeter, damping) | Yes, tabs and tree. No search: our trees are short. No bracing or damping |
| Top: menu bar, icon toolbar with file, cut, copy, undo, redo, Run solver, Pause, time step, frequency, panel toggles | Toolbar yes, without a menu bar or cut, copy and paste. The time step is set by the solver, not the user |
| Middle: clear cabinet with drivers, port and wood walls; small view tools; axis marker | Clear cabinet and detailed drivers yes. The axis marker is optional |
| Drivers: woven cone, rubber surround, basket, copper coil, stacked magnet, screws | Yes, this is the level of detail wanted |
| Flow: coloured streamlines through driver, box and port with curls at both ends; velocity scale from blue to red, 0–32 m/s | Yes, from solved data only. Never add decorative curls |
| Below the model: transport bar with scrubber and "Frame 248 / 500" | Yes, for the replay, showing the phase or time in the cycle |
| Bottom: three graphs side by side: level, impedance, port velocity | Yes, as the default place for graphs |
| Right: a short list of results: mesh size, port speed, Reynolds number, tuning, chuffing risk, box pressure | Yes, the solver results. Our existing results stay too |
| Status bar | Yes, for solver progress and messages |

### C. Why each change was approved

The owner was shown this list of things held back by their earlier instruction, and then approved them. The exception is the speed warning, which they want kept in some form.

| Change | Reason given |
|---|---|
| Retire the quick airflow view with its Low quality and acceleration options | Two airflow views can disagree. It goes only after the solver passes its checks, so the site is never without an airflow view. Its speed control is not repaired first, because the replay replaces it |
| Merge Geometry and Response | One design split over two pages. The graphs can fill the window, so nothing the Response page offers is lost |
| Replace Geometry's port air speed | It assumes full cone travel at tuning, which overstates speed. One figure with its origin stated, because two side by side would conflict |
| One air model | Geometry fixes the speed of sound at 343 m/s, Response uses the entered air; tunings differ by about 0.3% |
| Combine duplicate driver inputs | Cone size and travel are entered separately for the model and the driver |
| 10 and 17 m/s warnings | Rules of thumb that ignore port shape. **Kept**, per section, and refined by the solve |
| Solved port losses in the response graphs | Those graphs ignore losses at high air speed |
| Split `app.js` | About 2,600 lines in one file |

These stay as they are: room, sound view, slicing, clearances, driver library, exports and themes.

### D. Features that must survive

A start for `docs/FEATURES.md`, taken from the code at `35ac0d8`. Complete it by going through the page before stage 1.

- **Cabinet:** size, wall thickness, opacity, clearance goal; STL import with scale, rotation, offset, entered volume and removal.
- **Speakers:** add, remove, name, color, three recess shapes, active or not, travel; position by center or edge, by picking in the model, and with the arrow keys (Shift for 5 mm, Alt for 0.5 mm).
- **Ports:** several, add as a copy, remove, round and rectangular, flares with three shapes and separate mouths, straights, bends in four directions, color; length calculator for 0, 1 or 2 flares and a target tuning; the seven layout presets (`presets` in `app.js`).
- **Additional areas** on six faces; **slice planes** in three directions with flip and hatching.
- **Room:** size, position, rotation, absorption, obstructions; clearances, boundary gain chart, modes, decay time.
- **Results:** tuning, effective length, pipe resonance, net volume, clearances with status, air speed, headline values, notes with equations.
- **Views:** six directions, Room, orbit, pan, zoom, gap labels, animated moves with respect for reduced motion.
- **Sound view:** tone and pulse, pressure and loudness, height, upright slice, speed, frequency, pause, step, reset.
- **Airflow view:** pause, step, reset, speed, frequency, tracers, trail length: these move to the replay. Quality and acceleration are retired.
- **Response:** Guided and All parameters; ported, sealed, passive radiator, infinite baffle; large wall or free-standing; units typed after numbers; driver checks; impedance file fit; driver library with save, load, replace, remove and exchange as files; example drivers; drive level; air; panel resonances.
- **Charts:** level, baffle step, cone and radiator travel, port air speed, impedance and phase, group delay, acoustic phase, shared pointer; CSV export.
- **Files and page:** save and open builds, older builds included; light, dark and system theme.

### E. Published port-noise data

From Bezzola (2019), read as text extracted from the PDF. Check against the PDF before using it in a test, the table above all: its columns were scrambled by the extraction.

- Ports 3D-printed, in MDF boxes with two 10-inch drivers, 30.6 L (3:1) and 24.6 L (4:1). Mounted in the reflecting wall of a hemi-anechoic room. Microphone 10 cm from the exit at 45°.
- 3:1 ports, 180 mm long: three with continuous flare (57, 59, 61 mm), one straight, one straight with rounded ends (blend radius 8.4 mm). Multitone 20–160 Hz, 1 to 44 V. Noise near 950 Hz.
- 4:1 ports, 240 mm long: 57, 59, 61 mm flares. 40 Hz sine. Noise near 715 Hz.
- Measure used: level in one octave around f₁ relative to the whole spectrum.
- Result: the 59 mm flare is quietest and its noise starts at the highest drive; more or less flare is worse; straight ports are clearly worst. In listening tests with 3:1 ports the straight ones had to be played at least 10 dB lower for equal noise, the 57 and 61 mm ones about 1.5 dB lower.
- The straight port with and without rounded ends is also a useful check for the rounded ends of stage 4.

Also seen, only as a search summary: a pipe with fully developed flow radiates about 9 dB more than a uniform jet. If confirmed, it shows how far a noise constant can shift with the state of the flow, and supports an error note as wide as ±10 dB.

Practical: the web-fetch agent cannot decode these PDFs. Download them and use `pdftotext -layout`, which Git Bash has here; `pdftoppm` is missing, so figures need another viewer.
