# Features

Every control, view, import, export and shortcut of the program, taken from commit `35ac0d8` before the work in [PLAN.md](PLAN.md).
It is the checklist for the final review. The last column is filled in as stages finish.

| # | Feature | Details | Status |
|---|---|---|---|
| | **Cabinet** | | |
| 1 | Size and look | Width, height, depth, wall thickness, wall opacity, clearance goal | Kept |
| 2 | Imported enclosure | STL, 3MF, OBJ or GLB file through a dialog with role, units, up axis and checks; scale, rotation and offset on three axes, entered volume, back to the rectangular cabinet | Kept |
| | **Speakers** | | |
| 3 | Add and remove | Any number | Kept |
| 4 | Fields | Name, color, frame diameter, cone diameter or cone area, excursion, rear recess diameter, depth, X, height, recess shape (3), outside cylinder depth, Enable | Kept |
| 5 | Choice of speakers that drive the ports | Check boxes under Air velocity | Kept |
| | **Ports** | | |
| 6 | Add as a copy in a free spot, select, remove | Any number | Kept |
| 7 | Fields | Name, round or rectangular, throat sizes, thickness, flare length, outer and inner straight, bend angle, radius and direction (4), inside and outside mouth ×, flare shape (3), color | Kept |
| 46 | Speaker from a file | Mesh in place of the drawn driver, its front side, move forward, part that moves with the cone; saved in the build | New |
| 47 | Drawn drivers | Cone or dome, automatic by name or size; recess as a faint shell that can be hidden | New |
| 45 | Rounded port ends | Inside and outside end: none, radius or elliptical curve, with length and width | New |
| 8 | Length calculator | Target tuning, 0, 1 or 2 flares, apply | Kept |
| | **Position** | | |
| 9 | Target | Any port or speaker | Kept. Shown for the port or speaker chosen in the tree |
| 10 | Move | Fields, nudge buttons of 0.5, 1 and 5 mm, picking on the model, edge distance, four edge gaps | Kept |
| 11 | Presets | Seven port layouts | Kept |
| 12 | Keyboard | Arrows 1 mm, Shift 5 mm, Alt 0.5 mm, Escape stops picking | Kept |
| | **Additional areas and slices** | | |
| 13 | Areas | Six faces, name, position, size, depth, add, remove | Kept |
| 14 | Slice planes | Width, height and depth, position, flip, hatched cut faces in each part's color | Kept |
| | **Room** | | |
| 15 | Room | On or off, size, absorption, speaker location, base height, rotation | Kept |
| 16 | Obstructions | Sofa, table, bookcase, bed, box; name, size, place, absorption, remove | Kept |
| | **Results of the model** | | |
| 17 | Headline | Tuning, net volume, port air speed, tightest clearance | Kept. Air speed from the driver when its data are complete |
| 18 | Tuning | Net volume, port length, effective length, mouth depth and height, pipe resonance, warnings | Kept |
| 19 | Clearances | Every port to walls, recesses, areas, mesh and other ports; bend radius; status pills | Kept |
| 20 | Air speed | Per port and section (ends, flares, throat, bend), low, moderate or high with gauge and marks at 10 and 17 m/s; written on the model, can be switched off | Kept, refined by the airflow solution |
| 21 | Room results | Distances, port exit, tuning shift, modes, decay, wall gain chart | Kept |
| 22 | Notes and equations | Under every group | Kept |
| | **3D view** | | |
| 23 | Camera | Iso, front, back, left, right, top, room; orbit, pan, zoom; animated unless motion is reduced | Kept |
| 24 | Labels | Distance to the nearest walls | Kept |
| 25 | Airflow view | Pause, step, reset, speed, frequency, tracers, trail length; new: moment in the cycle, slice with speed or pressure | Kept. Shows a calculated solution instead of a drawing by formulas |
| 26 | Airflow quality and hardware acceleration | High and low quality | Retired with the former view, as approved. Quality is now that of the calculation; the graphics card is used when there is one |
| 48 | Flow solver | Run, pause, resume, cancel; four qualities with time and memory; imported enclosures too; last solution kept in the browser | New |
| 49 | Airflow results | Port and local speed, Reynolds number, loss factor, box pressure, charts over the cycle, grid and leftover | New |
| 50 | Port noise | Level at 1 m, spectrum, noise against drive, places on the model; an estimate | New |
| 51 | Solved losses in the graphs | Second curve for level, cone travel, air speed and impedance | New |
| 27 | Sound view | Pressure or loudness, tone or pulse, speed, frequency, slice height, upright slice, pause, step, reset | Kept |
| | **Driver and box simulation** | | |
| 28 | Guided and All parameters | | Kept, under Physics. The separate Geometry and Response pages are merged into one |
| 29 | Driver | All values, units typed after numbers, checks against each other | Kept |
| 30 | Driver library | Two built-in drivers, save, replace, remove, import and export as files, clear | Kept |
| 31 | Impedance file | ZMA and text files, fit, fit again with fixed Re, chart | Kept |
| 32 | Enclosure | Ported, sealed, passive radiator, infinite baffle; large wall or free-standing; losses; filling; several drivers | Kept |
| 33 | Drive level and air | Voltage, source resistance, temperature, pressure, humidity | Kept |
| 34 | Cabinet panels | Material, braces, lowest resonance of each panel | Kept |
| 35 | Charts | Level, baffle step, cone and radiator travel, port air speed, impedance, impedance phase, group delay, acoustic phase; shared pointer | Kept |
| 36 | Results | Performance, limits, port flow numbers, driver values, model and confidence | Kept |
| 37 | CSV export | One row per frequency | Kept. Lower and upper limits follow after the former columns |
| 44 | Error labels | Beside every calculated result; bands in the charts; editable tolerances | New |
| | **Files and page** | | |
| 41 | Undo and redo | Buttons, Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z. Fifty steps | New |
| 42 | Component tree | Choose, add, copy, remove, show or hide | New |
| 43 | Panels | Resize with pointer or arrow keys, close; graphs below, beside or full window; choice of graphs | New |
| 38 | Builds | Import and export, older files included, bad files change nothing | Kept |
| 39 | Theme | System, light, dark, remembered | Kept |
| 40 | Starting state | Room off, airflow on | Kept |

## Results without an error label

These follow exactly from the entries, or are settings:

- Port length (physical), interior flare axis depth, interior mouth height, bend radius and its ratio.
- Mouth to throat area ratios, exit area over mouth area.
- Distances from the cabinet, the port mouth and obstructions to walls; air volume of the room.
- Values marked "entered", counts, and the frequency at which a labelled value occurs.
- The share of each port in the flow: exact for ports of one shape, otherwise as good as their effective lengths.
- The difference between an impedance curve and its fit, which describes the fit itself.
