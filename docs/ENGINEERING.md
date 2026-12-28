# Engineering notes

What the program calculates, how far each result can be trusted, and what is still to be built.
Update this file whenever a model or its status changes. Sources are listed in [REFERENCES.md](REFERENCES.md),
measurements still needed in [MISSING_DATA.md](MISSING_DATA.md).

## Structure

A static site with plain scripts, no build step and no server. It is published as files (see `CNAME`).

| Part | File | Rule |
|---|---|---|
| Units | `assets/js/physics/units.js` | Conversion only at the edge. Mixing dimensions throws. |
| Air | `assets/js/physics/air.js` | SI in, SI out. |
| Driver | `assets/js/physics/driver.js` | Parameter solving and consistency checks. |
| Driver values from an impedance curve | `assets/js/physics/impedance.js` | Reads ZMA, FRD, CLIO and DATS text; least-squares fit. |
| Ports | `assets/js/physics/port.js` | Lossy transmission line, flow numbers. |
| Driver, box and port or passive radiator together | `assets/js/physics/box.js` | Frequency sweep. |
| Sound around a free-standing box | `assets/js/physics/diffraction.js` | Boundary elements, once per box shape. |
| Damping material | `assets/js/physics/damping.js` | Softer air and loss of wool, stuffing or foam, and where it lies. |
| Cabinet panels | `assets/js/physics/panel.js` | Lowest bending resonances. |
| Error figures | `assets/js/physics/uncertainty.js` | The only place with such figures, each with its source. How parts are combined. |
| Error labels | `assets/js/view/error-label.js` | The label beside a value and what it shows on hover, focus or tap. |
| Airflow solver | `assets/js/physics/flow-grid.js`, `flow-case.js`, `flow-solver.js` | Grid, the build as a case, and the reference calculation. SI units, runs in Node. |
| The same on the graphics card, in a worker | `assets/js/solver/flow-gpu.js`, `worker.js` | Repeats `flow-solver.js` in WebGPU shaders. Change both together. |
| Port noise, air speed by section | `assets/js/physics/noise.js`, `port-speed.js` | Estimates from a solution, and the limits for the labels. |
| Port shape | `assets/js/geometry/port-shape.js` | Radius, area, path, effective length and duct. Pure functions in millimetres, runs in Node. |
| Imported mesh | `assets/js/geometry/mesh.js` | Distances and crossings, with a search tree over the triangles. |
| Mesh files | `assets/js/geometry/mesh-file.js`, `assets/js/view/mesh-import.js` | Reading 3MF, OBJ, GLB and STL; closed-surface check, shells and air volume; the import dialog. The first file runs in Node. |
| Drawn drivers | `assets/js/view/speaker-model.js` | Cone and dome drivers sized from the recess, cone and dome, for display only. |
| Line and arrows of the chosen component | `assets/js/view/selection.js` | The component is drawn alone into a mask; every pixel just beside it is colored. The arrows are `TransformControls` of three.js. |
| Order of see-through faces | `assets/js/view/draw-order.js` | For each view, by the planes of the walls and of the airflow slice. |
| Drawn driver, sound view, airflow replay, noise, playback panel | `assets/js/view/speaker-model.js`, `sound-view.js`, `flow-replay.js`, `noise-view.js`, `panels.js` | Drawing only. Each gets the shared tools it needs from `app.js`. |
| Page frame | `assets/js/view/workspace.js` | Toolbar buttons, tabs, panel sizes, component tree. Sizes are kept in the browser, not in builds. |
| Undo and redo | `assets/js/history.js` | Whole-build snapshots when an edit finishes, up to 50. The mesh is held by reference. |
| Driver simulation on the page | `assets/js/simulation.js` | Inputs, unit conversion, charts, results. No equations beyond summaries of a sweep. |
| State, 3D model, clearances, room | `assets/js/app.js` | Works in millimetres. |

The drawn driver is for display only and affects no result. Its cone, cap, surround and frame come from one outline in `drawSpeaker`, which also makes the closed solids that slices hatch: the driver as a skin in gray, and the rest of the recess in the speaker's color. Skin thickness is illustrative. The body stays inside the recess: the basket follows a sloped recess, and the motor fills its back.

See-through faces are drawn from far to near. The flat walls decide: what lies behind a wall face as seen from the camera, then the face, then what lies in front of it. A part that passes through a wall or the airflow slice is drawn in pieces, one for each side. Inside a strongly bent port or an irregular imported enclosure this is not exact.

Files in `physics/` never touch the page, run in Node, and state their inputs, assumptions and limits in their header.
The airflow solver runs in a Web Worker. A response sweep takes about 12 ms, so it runs on the page. A free-standing box adds about 0.1 s, or up to 0.7 s for one over a metre high, when its shape or the parts' positions change. Structural FEM and room solves for larger models should move to a Web Worker,
with progress and cancelling. WebAssembly or a server is not justified by any current calculation.

## Audit of the original program

Baseline: 66 tests, all passing, before any change.

| Feature | Decision | Reason |
|---|---|---|
| 3D cabinet, ports, slicing, picking, mesh import | Retain | Tested and working. |
| Net volume, clearances, port overlap | Retain | Geometry based. Sampled, so narrow collisions can be missed; the page says so. |
| Tuning, effective length, length solver | Corrected | Flared ports were tuned too high: the bore was summed in flat slices, which leaves out the air's sideways motion. Straight ports are unchanged. Now uses the entered air instead of 343 m/s, and the same air mass as the response model. |
| Port air speed | Corrected | Took the port to move as much air as the cone at full travel. With driver data it is now the highest speed of the sweep; without, the old figure remains, labelled as a rough estimate. It is no upper limit: near the tuning the port moves more air than the cone. The example driver, played until its travel is used up above the tuning, gives 32 m/s where this figure says 9.6. |
| Room modes, boundary gain, decay | Retain | Documented and tested. |
| Sound view | Extend | Simplified wave model, labelled as such. |
| Airflow view | Replaced | It was built from formulas and predicted nothing. The view now replays a flow calculation, see [below](#airflow-solution). |
| Build files | Extend | Same format and version. New data is optional, so old files load; older copies of the program ignore it. |

Known debt: `app.js` still holds state, room solvers, drawing and page code in one closure. Split it only where a new feature needs the piece. The room mode solver runs on the page and pauses it after an edit.

## Models and status

"Checked against theory" means automated tests compare it with separately derived results. Port tuning, a few
impedance peaks and the level of three drivers, two of them in closed boxes, have been compared with measurements; see below.

| Model | Method | Checked against theory | Valid for |
|---|---|---|---|
| Moist air | Ideal-gas mixture, Sutherland viscosity | Yes | 0–50 °C, near sea level |
| Driver | Linear lumped, optional LR-2 inductance | Yes | Small signal, below cone breakup |
| Sealed, vented, passive radiator, infinite baffle | Lumped box with QL, QA, QP; ports as below | Yes | Box and cone under about a quarter wavelength |
| Port | Transmission line with boundary-layer losses | Yes | Plane waves, smooth walls, low air speed |
| Air mass in a flare | Second-order potential flow, levelled off with one fitted constant | Yes | Round flares. A rectangular flare is treated as a round one of equal area |
| Rounded port end | A quarter ellipse on every side; the flare factor along it, and 0.05 mouth radii more at a free end | Yes, separate potential-flow solutions | Curves of 0.05 to 1 bore radii. Round ports; a rectangular one counts as a round one of equal area |
| Free-standing box | Boundary elements over the rigid outside, by reciprocity | Yes, a separate time-domain solution | On the front axis, far away, to 1 kHz |
| Cabinet panels | Thin isotropic plate, edges turning or rigid | Yes, exact and finite-difference solutions | Lowest resonance, spans over ten thicknesses, no cutouts |
| Port flow numbers | Mach, Reynolds, stroke | Definitions only | Diagnostics, not noise prediction |
| Airflow | Unsteady flow on a grid, with compression | Yes, see [below](#airflow-solution). Never compared with a measured port | One frequency and drive at a time |
| Port noise | Published laws for steady flow leaving a pipe, applied to the airflow | Laws against the published points only | An estimate, ±12 dB. See [below](#port-noise) |

The theory checks are in `tests/Physics.validation.test.cjs`, written separately from the code they check. Largest differences found:
vented box with all losses against a nodal solve 0.12%; port wall attenuation against the exact Bessel solution 1.3% at 20 Hz in a 40 mm port;
power balance 0.008%; Small's vented response 0.07 dB in its low-frequency limit and up to 0.65 dB near tuning at normal size, where Small leaves out
port wall and radiation losses. End-correction values are inputs to these checks and are not covered by them.
Passive radiator boxes match a nodal solve to rounding error. The flare factor was checked with a separate finite-element solver on ten round flares:
the end correction is within 0.044 mouth radii and tuning within 0.2%. Flared rectangular ports from 50 × 50 to 150 × 20 mm are within 0.8% in tuning.
The free-standing box was checked with a finite-difference time-domain solver that uses neither reciprocity nor boundary elements, itself within 0.2 dB of the
exact series for a rigid sphere: within 0.3 dB for an ordinary cabinet, front and back, 0.45 dB near its corners. Larger boxes are less exact, see the page notes.
The finite-element runs were done once and are not part of the test files. Flares ending free inside the box were not covered by them.

**Rounded ends.** A separate axisymmetric finite-volume solver (three grids, extrapolated, repeatable within about 0.01 radii) gave the end correction of 29 ends. It finds 0.8215 radii for a plain flush pipe, where 0.8217 is known.
- Flush ends, five curves: the flare factor alone is within 0.02 mouth radii.
- Free ends, 18 curves with walls of 0.05 to 0.4 bore radii: without a term the program reads low by 0.02 to 0.09 mouth radii, over the limit of 0.06 set for this check. A constant 0.05 mouth radii, coming in over the first 0.05 bore radii of width, brings all of them within 0.045. That figure is part of the error label.
- Plain free ends keep the value for a very thin wall, 0.6133. The same solver finds 0.64, 0.65, 0.68 and 0.70 radii for walls of 0.05, 0.1, 0.2 and 0.4, so a thick plain wall tunes slightly lower than shown. This is unchanged from before and inside the ±12% on effective length.
- The values are constants in `tests/RoundedEnds.test.cjs`; the solver itself is not part of the repository.

### Several drivers

Speakers with equal driver values are one kind; their number is the count, and the wiring in series is entered. Different ones are groups wired in parallel on one voltage E, one box pressure and one source resistance R. There is no crossover, and the page says so. For each kind, with Z the coil, M the moving parts and Zbox the box:

- D = M + Bl² / Z, velocity v = Bl E / (s Z D) − Sd Zbox U / D, with U the flow of all cones and s the coils in series.
- Summing N Sd v over the kinds gives U; the currents follow, and with R the voltage E.

Checked against a solve in which every single driver has its own current and velocity as unknowns, sealed and ported, two cases of wiring, 15 to 900 Hz: largest difference 3 · 10⁻¹⁵. Two groups of one driver equal two of one kind.

- Limits are those of the first driver to reach them. A closed box has no single resonance or Q then, so none is shown. The box losses still need a reference: the acoustic masses of all cones in parallel on their suspensions and the box.
- The airflow solver and the sound view move every cone in step. Each gets the part of its flow that is in step with the total, negative for a cone working against it. The parts add up to the calculated flow. The drawn cones move by their full travel.
- **Who takes part.** `inUse()` in `app.js` is the one rule: a speaker counts when it is turned on, set to drive the box, and its driver can be calculated. Graphs, air speed, airflow solver, noise and sound view all use it. A sealed back excludes driving the box. A speaker that is turned off is the same as one that was removed.
- **Errors.** Missing or impossible values leave that speaker out: its cone stands still, its body stays. The page names it, and a solver run asks first. When no driver can be calculated, the solver does not run; the air speed table and the sound view then keep the rough estimate from full cone travel.
- **One speaker in the graphs** is what it adds while all of them play, not the box with that speaker alone. The box is linear, so its flow U₁ gives the part U₁ / U of the box pressure, the port flow and the sound. Travel is its own; impedance is that at its own terminals, without the source resistance. With solved port losses the parts are taken at the loss of the whole flow. Checked: the parts add up to the whole in sound, port flow and cone flow, and their impedances in parallel give that of the box, within 10⁻⁶, for five boxes at four frequencies.

### Damping material

`physics/damping.js`. The component gives a material, its density and where it lies: a share of the box at the back, or a lining. It changes three things:

- **Softer air.** Fibers hold the air at one temperature while it is squeezed slowly, so it gives way up to γ = 1.4 times more. Bulk modulus K = γP₀ / (γ − (γ − 1)T), with T the share of the free warming that is left. For fibers of constant temperature T = Θ, from 1/Θ = 1 − iX√(1 + iY) (Lafarge). The fibers warm up too, by the share S = (1 − Θ)/(F/c + 1 − Θ), with F their heat per volume and c that of the air; then T = S + Θ(1 − S). The static thermal permeability in X and Y is our own: heat flow to a fiber in its round share of the air.
- **Loss.** A layer of thickness L with flow resistivity σ follows with tanh(g)/g of its air, g² = iωσL²/K. Layers and open air lie side by side; together they are a compliance and QA at the tuning, which `box.js` then uses at every frequency.
- **Drag in the airflow solver**, −(σ/ρ)u in every cell of the box whose middle lies in the material, implicit in time like the wall friction, in `flow-solver.js` and `flow-gpu.js`. The box pressure is then that of the open air, so that the loss inside the material is not counted as a loss of the port. A box filled completely has no open air: there the mean of all is used, and the port loss may count some drag that QA has already.
- **Port mouth in the material.** The solver then finds the port nearly closed, while tuning and response know nothing of it. The page says so at the tuning and at the material, for every port whose inner mouth touches a layer, and takes no loss factor from such a solution. A mouth just in front of a layer is not reported. The default share of 30% leaves the mouth of the opening design free.
- **Place in an imported mesh.** Layers are measured from the bounds of the inner surface. A mesh without one is taken as the outside, as in the solver, and the wall thickness is taken off.

A filling factor other than 1, or QA, entered by hand takes the place of the calculated one in tuning and response. The airflow solver keeps the drag of the material and the entered filling factor; an entered QA changes its result only through the cone and port flow of the response. The tuning depends on the softness and the softness on the tuning; both halves of the program repeat this with the same function.

| Check | Result |
|---|---|
| Flow resistivity against published samples | Polyester within 20%, seven samples; foam within 20%, three. Wool is the mean of its samples |
| Thermal permeability against six felts, one fiber radius for each kind | Within 18% |
| Thermal length of foam from a 24 µm fiber, three densities | Within 5% |
| Softness against a ring-by-ring solution of the heat equation, 10 to 400 Hz | Within 0.03 |
| Limits | Slow: by hand from the heat capacities. Fast: unchanged air. Dense fine fibers: γ |
| Solver: steady flow through material against Darcy's law | Within 1% |
| Solver: closed box with a layer against the line formula | Lost part 3.3% high at four cells across the layer, 1.2% at eight |
| Graphics card (Radeon RX 5700 XT) against the reference, four cases | At most 8 · 10⁻⁵ |
| No material | Results identical to before |

The first version used σL/(3A) for the drag. The solver gave 15% less loss for a thick, dense layer and was right.

Left out: movement of the material, which matters for loose stuffing at low frequencies; unevenness; heat loss in the airflow solver, which has only the softer air and the drag; damping of standing waves in the box. Nothing was compared with a measured box, so the softening and the loss are marked as estimated, and tuning, response and port length carry the label Estimated. Values with no model error of their own keep their label, such as "Inputs only".

### Error labels

Every calculated result that can be off carries a label such as ±6% or +0.5 / −5 dB: how far the true value may lie from the one shown. It also says what the figure rests on: Measured, Checked, Estimated, or
Inputs only ("at least"). Exact results have none; they are listed in [FEATURES.md](FEATURES.md).

- **Model part:** the largest difference in the comparisons [below](#compared-with-published-measurements), or our stated judgement. Never narrower without new evidence. A model that reads high has the larger figure on the minus side.
- **Input part:** each entry is moved by its tolerance and the calculation repeated: dimensions once, because the effect is proportional; driver values both ways, one independent value at a time, with the dependent ones solved again.
  Tolerances are entered under Physics. The starting values are assumptions: 0.5 mm, volume 2%, driver values 10% (5% for own measurements), Vas 20%, panel material 10%.
- **Together:** root sum of squares, each side by itself. There are too few comparisons to call it a confidence level.
- **Results of the airflow solution:** the model part, and the same input part as the air speed without it. Bass is worked out again with the port flow moved by its error, because port and cone partly cancel below the tuning.
- **Cost:** about 80 ms after an edit with driver data. Nothing is repeated while a slider moves. A free-standing solve is kept while driver values vary, so a change of cone area leaves out its small effect on diffraction.
- **Limits:** correlated errors, such as one scale error in all driver values, are not followed. The temperature, pressure, humidity and voltage entered count as exact.

Cone size is entered once: with Sd, the speakers that drive the port use 2√(Sd/π). A saved cone size that differs by over 2% is kept in the file and named on the page. Travel comes from the calculation at the entered voltage when driver data are complete.

### Airflow solution

The air in the box, in the ports and around them, calculated on a grid until it repeats from cycle to cycle, then replayed. Nothing in the replay is decoration: tracers and slices use the calculated speeds only.

| Part | Method |
|---|---|
| Equations | Unsteady flow of air at constant density, with the compression of the air kept in the pressure equation. Box pressure, port flow and tuning come out of it; only the cone movement is given |
| Grid | Cells along three axes, even across the ports and their mouths, growing by 7% of the distance outside. Curved walls cut cells: the open shares of faces and volumes are kept, and small pieces move together with a neighbor |
| Accuracy | Second order in time (backward differences) and space (Koren limiter) |
| Turbulence | WALE eddy viscosity for what is smaller than the grid. The transposed part of the stress is left out |
| Walls | The laminar oscillating layer in closed form where the cells are thicker than it, or the Werner and Wengle law where that gives more friction |
| Pressure | Red–black relaxation with Chebyshev acceleration to a leftover of 10⁻⁴ of the largest cell flow. Compression makes the equation easy enough that multigrid was not needed (about 15 sweeps a step) |
| Outside | Open to eight mouth diameters from the ports and one and a half cone diameters from the cones. Room walls and obstructions within that count |
| Start | The first two cycles are driven so that a simple model would reach its steady swing at once. At least four cycles, then until the port flow changes by under 1% per cycle, ten at most. What it settles at does not depend on the simple model |
| Where | `physics/flow-grid.js`, `flow-case.js` (the build as a case), `flow-solver.js` (reference in plain JavaScript, also without WebGPU), `solver/flow-gpu.js` (the same in shaders), `solver/worker.js`, `view/flow-replay.js` |

An imported enclosure is solved from its closed surface: with an outer and an inner shell as they are, with a single outer shell with the entered wall thickness. If the air space found differs by over 15% from the volume in use, it says so instead of calculating.

**Checks.** Tolerances were set before running.

| Check | Result |
|---|---|
| Oscillating flow in a tube against Womersley's solution | Womersley numbers 20, 40 and 100 (R√(ω/ν)) with 10 to 12 cells across: wall loss +5.0%, −0.2% and −1.6%, flow within 0.3%. The default port at 37 Hz has 80. The first is just inside the tolerance of 5% |
| Decaying Taylor–Green vortex | Order 1.8 or better in space, 2 in time |
| Closed box with a piston | Exact pressure |
| Box and port at small amplitude against `port.js` | Tuning −2% at 6 cells across the bore, −1.2% at 8; damping within 15% |
| Mass: cones, ports, leak and stored air | Balance in every step to the stated leftover |
| Cylinder at Reynolds number 20, published benchmark | Drag −4.0%, pressure difference −3.2% at 10 cells across the cylinder; +0.5% and +1.2% at 20. The pressure is solved to 10⁻⁶ here |
| Port turned left against down; mirror halves | Same |
| Graphics card against the reference | Within 10⁻⁴ in port flow and pressure. Repeated at the first run on every card; one that differs by over 0.1% is not used |

Default port at 37 Hz and about 21 m/s, on a Radeon RX 5700 XT:

| | Cells across | Cells | Steps a cycle | Time | Port air | Loss resistance | Mass reactance | Fastest air |
|---|---|---|---|---|---|---|---|---|
| Draft | 10 | 1.13 M | 864 | 105 s | 20.96 m/s | 4161 | 25738 Pa·s/m³ | 23.8 m/s |
| Standard | 16 | 2.31 M | 1344 | 261 s | 20.40 m/s | 3807 | 25131 | 23.4 m/s |
| Fine | 25 | 4.67 M | 2112 | 801 s | 19.92 m/s | 3500 | 24568 | 23.7 m/s |

Draft and Standard settled in 7 and 8 cycles. Fine still changed by 2% in the ninth. The same runs with cut cells sampled at 6 instead of 8 points a side gave 20.98, 20.43 and 20.20 m/s, with 25.0 m/s for the fastest air at Fine: at Fine, two runs can differ by 1.5% because the flow never repeats exactly.
An order of convergence therefore cannot be stated. A straight line through Draft and Fine ends at 19.2 m/s, so Draft reads 5 to 9% high. The loss falls by 16% from Draft to Fine and may fall further. Maximum (40 cells across, 10.2 M) was only started: 107 ms a step, so about 40 minutes for seven cycles.
These runs, the comparison of card and processor and the ports below need a graphics card and are not part of the test files.

An early run had air at 78 m/s in a port with 25 m/s: narrow slits left beside curved walls. Faces under 5% open now move with a neighbor, and first with one between the same two air spaces.

Not exact: fine turbulence, the transition to turbulence, and where air leaves a smooth curve. The flow in a fast port is never exactly periodic, so two runs may differ by the change shown on the page. Nothing was compared with a measured port.

**Losses in the graphs.** The part of the box pressure in step with the port flow, less the still-air loss of `port.js`, gives a loss factor K in Δp = ½ρK|u|u. For a sine this is a resistance 4ρKQ/(3πS²). `box.js` repeats each frequency until flow and loss agree. The change in air mass is left out. Exact only at the solved frequency and drive; dashed beyond half an octave.

**What it replaced.** Until stage 11 the page had a real-time airflow view built from formulas: pistons, vortex rings, wall layers and random eddies. It looked plausible but predicted nothing, and its speed control changed how the drawn air moved. Two airflow views could also have disagreed. It is in the history of the repository up to commit 35ac0d8.

### Port noise

An estimate from the airflow solution, never compared with a measured port. Its own error is put at ±10 dB, our judgement; with the effect of 20% in speed, 60·log(1.2) = 4.8 dB, the label reads ±12 dB or more: errors of the entries are added to that of the speed.

| Part | How |
|---|---|
| Separated air | Where the fastest air in the port is faster than the average there, the difference is taken as lost: W = k Δp³D²/(ρ²c³) with Δp = ½ρ(fastest − average)², with the spectrum of Gordon's figure 11, whose sum gives his k = 2.5 × 10⁻⁴. In the range shown for a 41 mm port the bands add up to about 4 dB less |
| Edge the air leaves by | W = ρD²(A U⁶/c³ + B U⁸/c⁵), A = 6.4 × 10⁻⁶ and B = 2 × 10⁻⁵ read from Gordon's figure 4, within 2.5 dB of its points. The paper gives no spectrum for it, so the same shape is used |
| Cycle | Power, not speed, is averaged over 48 moments |
| Port resonances | Radiation from each end through `port.js`, against an endless pipe of the same bore. Inside the box the end is treated as open to free space |
| Range | 100 Hz to the first cross mode of the bore, 1.84c/(2πa), about 5 kHz for 41 mm |
| Level | At 1 m, for a large wall or free-standing as chosen for the response |

Used outside its range: Gordon measured steady flow at 50 to 300 m/s in a 2-inch pipe. Port flow is slower and reverses. Turbulence calculated by the solver is not used, only the highest local speeds. Over the range shown the noise grows with about the 7th power of the speed. The gain of the inside end leaves out that a flush outside end radiates into half a space, up to 3 dB.

**Compared with published ports.** Bezzola measured five ports of 180 mm in one box. Each was solved at 40 Hz (Draft) and scaled to the same flow, 0.05 m³/s:

| Port, bore / mouth in mm | Fastest air, at 20 to 38 m/s in the bore | dB(A) at 1 m, same flow | In the paper, played for equal noise |
|---|---|---|---|
| 69 straight, sharp | 1.7 × average | 27.1 | at least 10 dB lower |
| 69 straight, edges rounded by 8.4 mm | 1.6 × | 24.2 | at least 10 dB lower |
| 57 / 177 flared | 1.1 × | 18.0 | about 1.5 dB lower |
| 59 / 117 flared | 1.1 × | 15.8 | loudest playback, so quietest |
| 61 / 97 flared | 1.1 × | 12.5 | about 1.5 dB lower |

Straight ports come out loudest and rounding helps, as measured. The order of the three flares is wrong by up to about 5 dB. So the page says that two designs can only be told apart by more than 6 dB, our judgement. The 10 dB for straight ports suggest that the real gap to flared ones is wider than here.
The first pipe resonance shows as a peak in the third octaves at 800 to 1000 Hz; the paper names 950 Hz from c/2L without end corrections. Growth with drive and absolute level cannot be compared: the paper gives no air speeds and no driver data.

### Air speed by section

`physics/port-speed.js`. The average speed at the narrowest place of each section: low under 10 m/s, moderate from 10, high from 17 (5% of the speed of sound, after Small). A fresh solution can raise a section, never lower it: where the fastest air is over 1.3 times the average it counts with its own speed, and from 25 or 35 dB(A) at 1 m the section is moderate or high. The factor 1.3 and both noise limits are ours.

### Compared with published measurements

`tests/Measurements.test.cjs` holds the dimensions and readings. Nothing in the model was adjusted to them.

| Source | Quantity | Result |
|---|---|---|
| Salvatti, Button and Devantier, AES preprint 4855 (1998): straight, rounded and elliptical 120 mm ports in 59 L | Tuning | Within 1.5%. The paper does not say outright whether its table was measured or calculated |
| Same paper, five circular flares, read off a graph | Change in tuning against a straight port | Within 4%. Also passes without the flare correction, so only the first row is evidence for that |
| T. Jerome, University of Illinois Physics 406 report (2016): one vented box | Lower impedance peak | Within 1% |
| Same box | Tuning | 6% high |
| Same box | Upper impedance peak, sealed-box peak | **15% and 21% high.** Vas was not measured and the author doubted the free-air resonance |
| Dayton Audio RS100-4, maker's package (2014): impedance curve | Fs, Qms and Qes from our fit, with the maker's Re held | Within 1%, 4% and 1% of the maker's own fit |
| Dayton RST28A-4 and ND13FA-4 tweeters, same method | Fs; Qms; Qes | Within 2.1%; **+15% and −5%; +31% and +10%**. Their peaks are low, which leaves Q poorly determined |
| Same package: level at 1 m, 2.83 V, from the maker's parameters | 80 Hz to 1 kHz | Within 1.5 dB, and nearly always too high, by about 1 dB |
| Same | 50 Hz, 31.5 Hz | **2 dB and 5.4 dB too high** |
| Seas L15RLY/P in 7 L and CA18RNX in 12.3 L, closed, maker's datasheets | Level, 63 to 250 Hz | Within 1 dB, after taking 6.0 dB off for a box in free field |
| Same | 50 Hz; 40 and 31.5 Hz; 25 Hz | Within 0.3 dB; 0.4 to 1.2 dB too high; **2.6 and 2.9 dB too high** |
| T. Skogberg, Technical University of Denmark (2006), figure 45: panel of 200 × 340 mm, on axis | 400 Hz to 1 kHz, two source positions | Within 1.3 dB. Panel thickness not stated, 20 mm assumed |
| Same | 63 to 200 Hz | Measured about 1 to 2 dB more. The 1.3 m distance explains 0.6 dB at 63 Hz and about half of it at 200 Hz |

For the Seas boxes, theory gives the 6.0 dB: a small box radiates into full space, this model into half space. The measured difference is 5.2 to 5.9 dB for both drivers.
Seas's own dotted line for an infinite baffle lies 0.4 to 2.1 dB below ours. It would fit a drive of 1 W into 5.5 Ω better than the stated 2.83 V, but the sheet does not say.
The sheet for the L15RLY/P also contradicts itself: its force factor and mass imply Qes 0.38, its table says 0.43, and our fit to its impedance curve gives 0.36 to 0.39.

The RS100-4 comparison uses a driver on its own, not a box. The maker's readme gives the voltage, distance, smoothing and near-field range, but not the baffle, so the
misses below 60 Hz cannot be explained. The maker's older sheet for the same model warns that its response below 200 Hz "is not an actual representation".
That sheet also lists other parameters (Fs 80.2 against 84.8 Hz, Vas 2.0 against 1.45 L). Using them instead moves the predicted level by about 1 dB above 60 Hz and 1.6 dB at 40 Hz:
no prediction is better than that uncertainty in the driver data. Samples differ as well: four Dayton RS150T-8 curves in the collection described in `REFERENCES.md` fit to Fs from 59 to 67 Hz.

Of the 208 ZMA curves in that collection 192 could be fitted. The median difference between fit and curve is 2.6% and one in ten is above 5.7%. The worst, above 30%, show two
peaks, so they were measured in a vented box. The page warns above 6%. A curve measured in a closed box cannot be recognised: it fits just as well, with a wrong Fs and Q.

Six more flares in the first paper follow an unpublished profile and could not be used. Response of a vented box, excursion, air speed, losses and panel resonances
have not been compared with any measurement.

Known inconsistency: a port that sticks out radiates with the resistance of a source in full space, while levels are given for half space.

Run every test with `node --test tests/*.test.cjs`.

## Roadmap

Requested scope that does **not** exist yet:

1. Architecture: unit choice for the dimensions of the model.
2. Driver: measured response import; moving mass from an added-mass or test-box impedance curve; coil heating and power compression; nonlinear Bl(x), Cms(x), Le(x)
   from measured curves only; driver body volume and frame geometry; mixed drivers.
3. Enclosures: bandpass and other multi-chamber boxes; isobaric; transmission lines; open baffle; itemised volume accounting
   with bracing and crossover.
4. Ports: elliptical and imported shapes; ports folded more than once; entrance and exit loss without a flow calculation, once a published model has been
   checked; charts along the port; port-to-brace checks; comparison of port designs.
5. Cabinet structure: only the lowest resonance of plain panels exists. Forced vibration, sound from panels, cutouts, plywood stiffness by direction,
   real braces and FEM do not.
6. Airflow: comparison with a measured port, above all its losses at high level and its noise. Export of geometry and boundary conditions for an outside solver.
7. Validation against more measured speakers, with a measured driver in a box of known size. This matters most for the driver-dependent results above.
