# Engineering notes

What the program calculates, how far each result can be trusted, and what is still to be built.
Update this file whenever a model or its status changes. Sources are listed in [REFERENCES.md](REFERENCES.md).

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
| Cabinet panels | `assets/js/physics/panel.js` | Lowest bending resonances. |
| Response workspace | `assets/js/simulation.js` | Inputs, unit conversion, charts, results. No equations beyond summaries of a sweep. |
| 3D model, clearances, room, airflow and sound views | `assets/js/app.js` | Existing program. Works in millimetres. |

Files in `physics/` never touch the page, run in Node, and state their inputs, assumptions and limits in their header.
A response sweep takes about 12 ms, so it runs on the page. Structural FEM and room solves for larger models should move to a Web Worker,
with progress and cancelling. WebAssembly or a server is not justified by any current calculation.

## Audit of the original program

Baseline: 66 tests, all passing, before any change.

| Feature | Decision | Reason |
|---|---|---|
| 3D cabinet, ports, slicing, picking, STL import | Retain | Tested and working. |
| Net volume, clearances, port overlap | Retain | Geometry based. Sampled, so narrow collisions can be missed; the page says so. |
| Tuning, effective length, length solver | Corrected | Flared ports were tuned too high: the bore was summed in flat slices, which leaves out the air's sideways motion. Straight ports are unchanged. Still a fixed 343 m/s; the response workspace uses the entered air, so tunings differ by about 0.3%. |
| Port air speed | Extend | Assumes full excursion at tuning, which overstates it. The response workspace now predicts it from driver data. |
| Room modes, boundary gain, decay | Retain | Documented and tested. |
| Airflow and sound views | Retain | Simplified flow and wave models, labelled as such. Not CFD. |
| Build files | Extend | Same format and version. New data is optional, so old files load; older copies of the program ignore it. |

Known debt: `app.js` holds state, geometry, solvers, drawing and page code in one closure. Split it only where a new feature needs the piece,
geometry first. The room mode solver runs on the page and pauses it after an edit.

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
| Cabinet panels | Thin isotropic plate, edges turning or rigid | Yes, exact and finite-difference solutions | Lowest resonance, spans over ten thicknesses, no cutouts |
| Port flow numbers | Mach, Reynolds, stroke | Definitions only | Diagnostics, not noise prediction |

The theory checks are in `tests/Physics.validation.test.cjs`, written separately from the code they check. Largest differences found:
vented box with all losses against a nodal solve 0.12%; port wall attenuation against the exact Bessel solution 1.3% at 20 Hz in a 40 mm port;
power balance 0.008%; Small's vented response 0.07 dB in its low-frequency limit and up to 0.65 dB near tuning at normal size, where Small leaves out
port wall and radiation losses. End-correction values are inputs to these checks and are not covered by them.
Passive radiator boxes match a nodal solve to rounding error. The flare factor was checked with a separate finite-element solver on ten round flares:
the end correction is within 0.044 mouth radii and tuning within 0.2%. Flared rectangular ports from 50 × 50 to 150 × 20 mm are within 0.8% in tuning.
Those finite-element runs were done once and are not part of the test files. Flares ending free inside the box were not covered by them.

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

1. Architecture: one air model for both workspaces; geometry moved out of `app.js`; unit choice in the Geometry workspace.
2. Driver: level for a free-standing box, with the baffle step; measured response import; moving mass from an added-mass or test-box impedance curve; coil heating and power compression; nonlinear Bl(x), Cms(x), Le(x)
   from measured curves only; driver body volume and frame geometry; mixed drivers.
3. Enclosures: bandpass and other multi-chamber boxes; isobaric; transmission lines; open baffle; itemised volume accounting
   with bracing and crossover; damping materials.
4. Ports: elliptical and imported shapes; ports folded more than once; entrance and exit loss and compression, once a published model has been
   checked; charts along the port; port-to-brace checks; comparison of port designs.
5. Cabinet structure: only the lowest resonance of plain panels exists. Forced vibration, sound from panels, cutouts, plywood stiffness by direction,
   real braces and FEM do not.
6. CFD: needs an external solver. A browser cannot run a trustworthy unsteady port simulation at useful cost; plan an export of geometry and
   boundary conditions first.
7. Validation against more measured speakers, with a measured driver in a box of known size. This matters most for the driver-dependent results above.
