# Missing data

What the program still needs from outside, what each item is for, and how to get it. Remove an item once it is in use, and record its source in
[REFERENCES.md](REFERENCES.md). Planned features that only need programming are in the roadmap in [ENGINEERING.md](ENGINEERING.md).

## Most useful first

| | What is missing | What it is for | Until then |
|---|---|---|---|
| 1 | **Impedance of a finished ported speaker**, with the box and port dimensions and the driver's own free-air impedance | Shows whether tuning, both impedance peaks and the losses are right for a complete speaker | Ported results are checked against theory and against ports alone. The one published box has doubtful driver data |
| 2 | **Near-field level of cone and port** of the same speaker | Ported bass response, −3 dB point, share of the port | Never compared with a measurement |
| 3 | **Level at 1 m of a box standing free**, outdoors or in an anechoic room, with outside dimensions and driver position | Baffle step | Compared with a published thin panel only, within 1.3 dB from 400 Hz to 1 kHz |
| 4 | **Cone travel** against voltage at a few frequencies | Excursion chart, "reaches Xmax" voltage | Never compared with a measurement |
| 5 | **Port air speed, or port level against voltage** (for example 1, 2, 5, 10 and 20 V at tuning) | Air speed chart, airflow solution and the losses it adds to the graphs | Air speed is unchecked. Compression follows from the solution only and was never compared |
| 6 | **Port noise** against voltage, see below | Port noise estimate | An estimate with ±12 dB, from pipes with steady flow. Nothing was compared with a port |
| 7 | **Resonance of a cabinet panel** with known sheet, size and braces | Cabinet panel section | Checked against theory only |

## How to measure items 1 and 2

One session covers both. All dimensions in millimetres.

**Impedance** (DATS, or a sound card with a resistor and REW):
1. The driver alone in free air, away from surfaces, after some hours of use. 10 Hz to 20 kHz, with phase, at a low level. Save as ZMA or text.
2. The same driver in the finished box with the port open, without crossover.
3. The same with the port sealed airtight. This separates box losses from driver errors.
4. Re with an ohmmeter, minus the resistance of the leads.

**Moving mass**, without which level and box volume effects depend on the datasheet: repeat step 1 with a weighed lump of putty on the cone, about as heavy as
half of Mms. Note the mass in grams.

**Near field**, microphone a few millimetres from the middle of the cone, then level with the port mouth, at the same voltage and gain. Note the voltage.

**Written down with it:** inside width, height and depth; what is inside (braces, driver, crossover, filling); port shape, diameter or sides, length, flares, bends and where it
ends; cone diameter from middle to middle of the surround; temperature. The exported build file can hold the geometry.

## How to measure port noise (item 6)

1. A box and port of known shape, with the build file exported. A straight port and a flared one of about the same tuning show most.
2. A sine at the tuning, at five or more voltages from quiet to clearly audible noise. Note each voltage.
3. Microphone 1 m from the port mouth, off the axis of the jet (45° or more), so that no air blows on it. Away from walls, or note the distances.
4. The background level with the amplifier on and no signal, at the same gain.
5. A calibrated level, or a calibrator tone recorded at the same gain.
6. Record at 48 kHz and keep the files. Third octaves from 100 Hz up can be taken from them; the harmonics of the tone must be left out.
7. If possible the port speed as well: a hot-wire or Pitot probe, or the near-field level of the port, from which it follows.

## Per driver

An impedance curve does not contain cone area, moving mass, Vas, Xmax or power. These are what is missing for the drivers in the folders supplied:

| Driver | Have | Missing | For |
|---|---|---|---|
| Dayton RST28A-4 | Fs, Re, Q, Le, Sd, power | Moving mass or Vas, and Xmax; the maker states "N/A" | Simulating the tweeter; its drawn 1 mm excursion is a placeholder |
| Dayton RS100-4 | Parameters, impedance, level | Baffle used for the level measurement | Explaining the 2 to 5 dB error below 60 Hz |
| Dayton ND13FA-4 | Impedance, level | Cone area and moving mass | Any level or excursion prediction |
| FRD-ZMA collection | Curves | Measurement conditions, box or free air, parameters | Use as anything more than statistics |

## Data for features not built yet

| Feature | Needs |
|---|---|
| Power compression, coil temperature | Thermal resistances and time constants of coil and magnet, or impedance against time at a known power |
| Large-signal behaviour | Bl(x), Cms(x) and Le(x) curves, for example a Klippel report. Not found in ordinary datasheets |
| Material presets for panels | An openable source for bending stiffness, density and damping of MDF, plywood and chipboard. The USDA handbook refused access |
| Damping material | Impedance of one box, empty and filled, with the weight and kind of material. Everything the page says about damping material stays Estimated until then. Flow resistivity and density now come from published samples of similar materials; those of your own can be entered under Custom |
| Transmission line, bandpass, open baffle | One measured example of each with full dimensions |
| Off-axis sound | Level at 0, 15, 30, 45, 60 and 90 degrees around a box of known size |

## Texts cited but not read

Standard equations were used from general knowledge and checked by calculation. Reading these would confirm the citations: Thiele (1971), Small (1972–73),
Levine and Schwinger (1948), Warburton (1954), Hino et al. (1976), and for the flow solver Nicoud and Ducros (1999) and Werner and Wengle (1991). Hino et al. matters most: it supports the turbulence mark in the port results, which was only looked up.
