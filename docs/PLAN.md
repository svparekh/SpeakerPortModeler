# Implementation plan: view fixes, speaker settings, several drivers, damping

Written 2026-12-26 against commit `e5a4ec5` plus the owner's uncommitted changes of that day. Approved by the owner on the same day.

Follow [AGENTS.md](../AGENTS.md). Read [ENGINEERING.md](ENGINEERING.md) before touching a calculation. Tick the boxes as work finishes and record any departure under [Log](#log).
Line numbers drift; search for the function name. The previous plan is finished and archived in [completed_plans](completed_plans/).

**Status: see the boxes and the [Log](#log).**

## Contents

1. [Requests](#1-requests)
2. [Decisions](#2-decisions)
3. [Findings](#3-findings)
4. [Rules for every stage](#4-rules-for-every-stage)
5. [Stages](#5-stages)
6. [What must not change](#6-what-must-not-change)
7. [Risks](#7-risks)
8. [Log](#log)

## 1. Requests

| # | What the owner asked for | Stage |
|---|---|---|
| 1 | Components tab: no cone area, cone diameter or excursion on the speaker card. **Visual removal only**: the values are still needed and are entered under Physics | 3 |
| 2 | Components tab: show the speaker "Type" (Woofer, Tweeter and so on), as under Physics, and the driver library as a shortcut | 3 |
| 3 | A chosen component gets an edge highlight and move axes on the 3D model, instead of a stronger color on its recess | 3 |
| 4 | The recess is the estimate of the speaker's back and must be used for airflow and every other calculation that depends on the back | Already so; tests in 3 |
| 5 | Small progress bar beside the solver text at the bottom right | 1 |
| 6 | Graphs line up, and a legend does not run into the next graph | 1 |
| 7 | A legend with the color and label for "where the noise arises on the model", working with the existing toggles | 5 |
| 8 | The bar on the chosen row of the component tree is straight and stops before the rounded corners | 1 |
| 9 | Acoustic wool, pillow stuffing and similar as a component that counts in the calculations | 6 |
| 10 | Tracer dots do not jitter when they hardly move | 2 |
| 11 | The airflow popup and some sections of the results panel are formatted properly | 1 |
| 12 | No clipping or fighting between the **faces of objects** while orbiting | 2 |
| 13 | The drawn speaker fills its recess, for **every** recess shape | 2 |
| 14 | The drawn speaker is visual only. Note any calculation that uses it, change nothing | Noted in [3](#3-findings) |
| 15 | The port does not disappear where it passes through a wall | 2 |
| 16 | The airflow plane does not cover the border of the enclosure | 2 |
| 17 | Hiding the results panel gives its space to the rest of the page | 1 |
| 18 | A place under Physics for speakers that do not drive the ports | 3 |
| 19 | A switch on each speaker for driving the solver; several speakers can drive it | 3, 4 |
| 20 | A switch for speakers enclosed at the back, which do not affect the air in the box | 3 |

## 2. Decisions

| Topic | Decision | From |
|---|---|---|
| Airflow plane at the same place as a "Cut width" plane | They fight, but leave this alone. The owner means the faces of objects | Owner |
| Order of see-through faces | By planes, for each view. See stage 2. Not a fixed order, which would be wrong from some angles | Owner's objection, then approved |
| Rays from the camera to find the order | No. The order can differ at every pixel, so a few rays are not enough and one for each pixel is ray tracing | Discussed, approved |
| Weighted blending | No. It is approximate, and wrong colors would mislead here | Discussed, approved |
| Depth peeling | Fallback only, if visible errors remain after stage 2 | Discussed, approved |
| Rotation of parts | Left out for now. Move arrows only | Owner |
| "Type" | A label only; no calculation reads it. Shown in both tabs, one value | Owner |
| Speakers that do not drive the box | Each speaker gets its own driver data, and a speaker picker heads the Driver section under Physics. This replaces the "Other speakers" list first proposed | Approved |
| Driving switch | The check boxes under Air velocity ("Select the speakers that drive the ports") move to the speaker card as **Drives the box** | Approved |
| Sealed switch | **Sealed back**: the cone never moves air in the box. Turning it on turns "Drives the box" off. On for the tweeter the page opens with | Approved |
| Body of a sealed speaker | **Still counts** for net volume, clearance and the solid shape in the airflow solver. Only its cone is left out | Approved explicitly |
| Filling and absorption typed by hand | Win over the values worked out from a damping material | Approved |
| Damping preset without a source that can be opened | No made-up value. The user is asked to enter it | Approved |

## 3. Findings

Measured on 2026-12-26 in headless Edge, 1600 × 1000, with a made-up airflow solution. Baseline: 233 tests, all passing.

**Recess and drawn speaker**
- The recess already sets net volume (`calculate`), clearances (`speakerDistance`), overlap (`obstructionOverlap`), the solid shape in the solver (`recesses` in `flowProblem`) and where the back of the cone pushes air (`rear`, `back` of `cones`). It is left out only when a speaker's Enable is off.
- **No calculation uses the drawn speaker.** `speakerRadius` and `speakerProfile` sit in `speaker-model.js` and do feed calculations, but they describe the recess. `driverShape`, `drawSpeaker`, `coneParts` and imported speaker meshes only draw. The drawn cone's travel comes from the calculation, never the other way round.

**Layout**
- Results panel hidden: grid columns stay `330 6 888 6 370` px. `styles.css` sets `--left: 0` for a hidden left panel and has no such rule for the right. The 6 px divider column stays on both sides.
- Sound pressure legend: 333 px wide in a chart of 269 px, with `white-space: nowrap`. Captions have one or two lines, so plots start at different heights once titles wrap differently.
- Tree bar: an inset shadow on a row with a radius of 6 px.
- Air velocity: the note under a gauge has no `grid-column`, so it is squeezed into the first column. Status pills drop to a second line in the clearance table.

**3D view**
- Port in the wall: the lining of the back hole is drawn over the see-through port. With that lining hidden the port is complete.
- Border: the airflow plane has `renderOrder` 1 and writes no depth, so it paints over edges that are nearer.
- Order: three.js sorts by the origin of a part, not its middle. The port sorts at (0, 0, 0) while its middle is at (0, 321, −196). The order changes about 70 times in one turn; one change moved up to 9,700 pixels of 585,000.
- Depth range 1 to 100,000 mm: against a fitted range up to 1,500 pixels differ with the airflow on, at most 75 with it off. A smaller cause than the order.
- Tracers: `along` in the vertex shader falls back to (1, 0) under 0.01 px, and the head is stretched along it. In a replay about 5% of frames had a jump of over 45°, from 0.1 m/s up. The newest stored point meets the head every third step, so fast tracers are affected as well.
- Motor size follows the cone only, whatever the recess:

| Recess | Woofer: motor / recess front, back | Tweeter: motor / recess front, back |
|---|---|---|
| Trapezoid | 70 / 156, 109 mm | 38 / 105, 73 mm |
| Two cylinders | 70 / 156, 109 mm | 38 / 105, 73 mm |
| Cylinder | 70 / 156, 156 mm | 38 / 105, 105 mm |

**Noise bands** have no `clippingPlanes`, so slice planes do not cut them, and tone mapping shifts their purple away from `#a63fc4`.

**Several drivers:** every speaker that drives the ports takes Sd, Xmax and travel from the single driver under Physics. Two different speakers therefore give wrong results today.

## 4. Rules for every stage

- Smallest change that does the job, in the style of the file. No new dependency except `TransformControls` in stage 3.
- Tests for the behavior, then the full suite: `node --test tests/*.test.cjs`.
- Pictures before and after in a real browser, in the dark and the light theme, for anything visible.
- Calculations are checked against results worked out separately, never against the code itself.
- Build files saved earlier must load and give the same results.
- Update [FEATURES.md](FEATURES.md), [ENGINEERING.md](ENGINEERING.md), [MISSING_DATA.md](MISSING_DATA.md) and [REFERENCES.md](REFERENCES.md) in the same stage. Sources are listed as opened or not opened.
- Do not commit unless the owner asks.

## 5. Stages

### Stage 1. Layout

- [x] Hidden left or right panel: its column and its divider take no space, in every place of the graphs.
- [x] Graphs: header, legend and plot share rows across each line of charts. Legends wrap inside their chart. The values shown on hover do not move anything.
- [x] Tree: straight bar that ends before the corners.
- [x] Results panel: gauge notes over the full width; value, error and pill in line where there is room.
- [x] Airflow popup: Solve, Playback and Display groups, even spacing, time and memory on lines of their own, limited height.
- [x] Progress bar in the status bar, with the same value as the one in the popup. Runs without a value while the grid is prepared or the speed measured; hidden when nothing runs.

Done when: with the results panel hidden the 3D view reaches the edge of the window; plots of one row start at the same height; no legend is wider than its chart, with solved losses on and at the narrowest panel size.

### Stage 2. 3D drawing

- [x] **Order of see-through faces**, for each view:
  1. Solid parts first, as now.
  2. Split a see-through port where it crosses the back wall. Seen from behind, the part outside lies in front of the wall and the part inside behind it.
  3. For each wall face: what lies behind it, then the face, then what lies in front. The camera's side of the face decides, which is exact for the flat walls of the cabinet.
  4. Parts inside the box by their real middle, far to near; for each, its far side before its near side.
  5. Imported enclosures: faces turned away from the camera, then the contents, then faces turned toward it.
- [x] Depth range of the camera fitted to the scene as the camera moves, with the room on and off.
- [x] Back-hole lining only for cut faces, as the front holes have it.
- [x] Border of the enclosure in front of the airflow plane where it is nearer. Tracers behind the plane stay as they are.
- [x] Tracers: round when slow, stretched gradually with their movement on screen. The direction never comes from a length too small to have one.
- [x] Drawn drivers sized from the recess, cone and dome:
  - Trapezoid: the basket follows the slope, the motor fills the back.
  - Two cylinders: one part of the body for each cylinder.
  - Cylinder: the motor fills the full width.
  - Nothing leaves the recess, also at full travel; the existing test stays.

Done when: the same full turn as in [Findings](#3-findings) shows no jump at a change of order beyond that of the turn itself. If visible errors remain, tell the owner and consider depth peeling.

### Stage 3. Speaker settings and selection

- [x] Each speaker holds its own driver data. The former single driver goes to the speakers that drive the ports when an older build is opened, with the same results. The others keep their cone size and excursion.
- [x] Physics › Driver: speaker picker on top. Choosing a speaker under Components chooses it here.
- [x] Speaker card: add Type and Driver library, take away cone diameter, cone area and excursion. The values stay in the build.
- [x] Switches **Drives the box** and **Sealed back** on the card. Air velocity names the driving speakers instead of offering check boxes.
- [x] A speaker that neither drives the box nor is sealed is calculated with a still cone. Say so: a real one would move with the box pressure.
- [x] Edge outline around the chosen part, constant width on screen, for speakers, ports, areas, obstructions and the cabinet. The stronger color goes.
- [x] Move arrows: speakers X and height; ports X, height and depth; areas along their face; obstructions in three directions; slice planes along their axis. One drag is one undo step, and orbiting rests meanwhile. `TransformControls` of three.js r128, the version already used.
- [x] Tests that the recess, and not the drawn speaker, sets volume, clearance and the solver's case, for all three shapes and for a sealed speaker.

### Stage 4. Several speakers driving the box

- [x] `box.js`: groups of different drivers on one box pressure and one voltage. Each group has its own current, travel and limits; the flows add up.
- [x] Air velocity, airflow solver, sound view, drawn cones, charts, CSV and error labels use each speaker's own values.
- [x] A driving speaker with missing data: name what is missing and fall back to the rough estimate.
- [x] State on the page that there is no crossover: a tweeter set to drive the box gets the full bass signal.

Checks: a nodal solve written separately for two different drivers in sealed and ported boxes; two equal drivers as two groups give the same as `count` 2; one driver gives today's numbers.

### Stage 5. Legend

- [x] In the 3D view, listing only what is visible: where the noise arises (stronger color means louder), air speed labels, speaker recesses, open mesh edges.
- [x] Follows the toggles for noise marks, airflow, recess outline and air speed on the model. No noise entry when the solution is out of date.
- [x] Noise bands are cut by the slice planes, and their color matches the legend.

### Stage 6. Damping material

- [x] **Sources first.** Needed: flow resistivity and density of wool, polyester or pillow stuffing and foam, and a model for the springiness and loss of air in fibers at low frequency. Record each as opened or not opened.
- [x] Component "Damping" in the tree: wool, polyester or pillow stuffing, foam or custom; density; lining chosen walls at a thickness, or filling a share of the box. Saved in builds; older builds have none.
- [x] Response and tuning: effective compliance and absorption loss from the material, within the limit of 1.4. Values typed by hand win.
- [x] Airflow solver: drag in the filled cells, in `flow-solver.js` and `flow-gpu.js` together. Not inside recesses, ports or solids. The kept solution of a build without damping stays valid.
- [x] Results labelled Estimated until a measured box exists. Update item "Damping material" in [MISSING_DATA.md](MISSING_DATA.md).

Checks: limits by hand (no material gives exactly today's numbers; heavy filling approaches the isothermal limit); steady flow through a filled tube against Darcy's law; processor against graphics card within the existing limit.

## 6. What must not change

- Every feature in [FEATURES.md](FEATURES.md), except the check boxes that move in stage 3.
- Results of a build with one kind of driver and no damping.
- The drawn speaker stays out of every calculation.

## 7. Risks

| Risk | Answer |
|---|---|
| Each speaker with its own data touches builds, undo, library and errors | Stage 3 changes the storage only and must give today's numbers before stage 4 changes the solution |
| The order by planes is not exact inside a strongly bent port or an irregular imported enclosure | Measured after stage 2; depth peeling as the fallback |
| Material data cannot be opened | Custom values only, said on the page |
| Drag must agree on two implementations | The existing comparison of card and processor covers it |

## Log

- 2026-12-26: Plan approved and written.
- 2026-12-26: Stage 1 done. Columns with the results panel hidden: `330 6 1264 0 0`.
- 2026-12-26: Stage 2 done. The order lives in `assets/js/view/draw-order.js`. Along rays from 24 sides, every face further away is drawn first (`tests/DrawOrder.test.cjs`).
  - Full turn, half a degree at a time, same view drawn with the order of the step before and with its own: largest change 3,710 pixels of 271,068 before, 639 after; all changes together 35,748 before, 4,236 after.
  - What is left lies in one line on the screen, where the camera crosses the plane of an outer wall and sees that wall exactly edge-on, by at most 34 of 255 levels. Depth peeling is not needed.
  - Departure: see-through parts are also split at the airflow plane, because the plane passes through the port and the speakers. The airflow plane now ends at the outer faces of the cabinet; it was empty inside the walls already.
- 2026-12-26: Stage 3 done. Builds saved by the former program in 11 variants give identical numbers in both versions, to the last digit.
  - `simulation.driver` stays in the build file as the driver of the first speaker that drives the box, so a former copy of the program can still open it.
  - Speakers of an older build that do not drive the box get empty driver data and keep their saved cone and excursion as a stand-in.
  - Departure: the arrows are left out while a place is picked on the model. For the slice planes there is one set of arrows, which shows a direction for each plane that is switched on.
  - Outline and arrows are in `assets/js/view/selection.js`. Dragged with a real mouse in headless Edge: value follows, one undo step, camera stays.
- 2026-12-26: Stage 4 done. Different drivers against a solve with every single driver as its own unknown, sealed and ported, 15 to 900 Hz: largest difference 3 · 10⁻¹⁵. Two groups of one driver equal two of one kind within 10⁻⁶. Builds with one kind of driver are unchanged to the last digit.
  - Decision: speakers whose driver values are equal are one kind and keep the entered count and wiring. Different ones count once each, wired in parallel; the count field is then replaced by a note.
  - Decision: the airflow solver and the sound view move all cones in step, so each gets the part of its flow that is in step with the total. The parts add up to the calculated flow. The drawn cones use their full travel.
  - A closed box with different drivers has no single resonance or Q, so none is shown.
- 2026-12-26: Stage 5 done. A noise band at full strength is `#a63fc4` on the screen in both themes, read back from the picture.
- 2026-12-26: Stage 6 done. All three materials have measured values that could be opened, so each has a preset; Custom asks for flow resistivity and fiber thickness. Checks and results are in [ENGINEERING.md](ENGINEERING.md), "Damping material".
  - Decision: a share of the box lies at the back, over its whole width and height, because the airflow solver has to know where the material is.
  - Decision: a filling factor of 1 counts as not entered, so builds saved earlier can be given a material.
  - Departure: the box pressure of an airflow solution is that of the air outside the material. Otherwise its loss would count twice.
  - Saved builds without material give identical numbers, and their kept airflow solutions stay valid.
- 2026-12-26: Two reviews of the finished work, one of the page and one of the physics. Found and fixed:
  - Page: undo changed which speaker's driver was shown; a drag rounded coordinates that had not moved; the view did not fit furniture; error labels ran out of a narrow panel; names in the speaker list went stale; the damping card did not say when values were entered by hand.
  - A port mouth inside the material was nearly closed in the solver, while tuning and response did not show it. It is now reported, and no loss factor is taken from such a solution. The default share went from 50% to 30%, because 50% reached the mouth of the opening design.
  - Material in an imported mesh was placed by the entered wall thickness even when the mesh has an inner surface. It now follows that surface.
  - The port length for a target kept the label "Measured" with material in the box; it is now "Estimated".
  - Two different drivers under one speaker name could not be told apart in charts and the CSV file; they are now numbered.
  - Not changed then: with no speaker driving the box, the graphs still showed the first speaker's driver. Changed the same day, see below.
- 2026-12-26: Changes asked for by the owner after the plan.
  - The graphs are empty when no speaker drives the box. With several, one can be shown by itself.
  - A speaker that is turned off changes nothing. "Drives the box" cannot be chosen with a sealed back.
  - A speaker with missing or impossible driver values is left out and named, and Run solver asks first.
  - The number of drivers is no longer entered; it follows from the model. A saved build with another number says so when it is loaded, and its results then change.
  - A build without any usable driver can no longer run the airflow solver. It used to move the cones by their full travel.
