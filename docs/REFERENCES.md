# References

Every outside source used in this project: what it supplied, where it is used, and whether it was actually opened.
Add a source here in the same change that starts using it, including sources that were tried and rejected.

**Opened** means the text was read during this work. **Not opened** means the equation or value is standard and was written from general knowledge;
the citation says where it is published, but nobody compared this program with that text. Such entries are checked by calculation instead, where stated.

## Measurements and published data

| Source | Used for | Used in | Status |
|---|---|---|---|
| A. Salvatti, D. Button, A. Devantier, "Maximizing Performance from Loudspeaker Ports", AES Convention 105, preprint 4855 (1998). Also JAES 50 (1/2), 19–45 (2002). [Copy read](https://jahonen.kapsi.fi/Audio/Papers/AES_PortPaper.pdf), [AES preprint record](https://www.aes.org/e-lib/browse.cfm?elib=8325), [AES journal record](https://www.aes.org/e-lib/browse.cfm?elib=11094) | Tuning of three ports in 59 L; effective area of ports with circular flares, read off figure 26 | `tests/Measurements.test.cjs` | Opened. The copy was not compared with the 2002 journal text |
| T. Jerome, "Loudspeaker Enclosures", Physics 406 report, University of Illinois (spring 2016). [PDF](https://courses.physics.illinois.edu/phys406/sp2017/Student_Projects/Spring16/Thomas_Jerome_Physics_406_Final_Report_Sp16.pdf) | Altec 755-C driver values, box and vent dimensions, impedance peaks | `tests/Measurements.test.cjs` | Opened. Student work, not peer reviewed; the author doubted the free-air resonance and did not measure Vas |
| Dayton Audio, RS100-4 driver data package, revision 2014-10-31 (supplied by the project owner; [product page](https://daytonaudio.com/product/89/rs100-4-4-reference-full-range-driver-4-ohm)) | Parameters, impedance curve and on-axis level | `tests/Measurements.test.cjs`, driver library | Opened. Maker's own data. Stated: impedance in free air at 0.28 V RMS after 4 h of exercise; level at 2.83 V and 1 m, near field below 450 Hz, 1/24 octave. Not stated: baffle, room, temperature |
| Dayton Audio, RS100-4 specification sheet (older, no date seen) | Xmax and power for the library entry; spread between two sets of the maker's own parameters | driver library, `ENGINEERING.md` | Opened. Says its response below 200 Hz "is not an actual representation" |
| Dayton Audio, RST28A-4 (2018-04-20) and ND13FA-4 (2018-05-16) data packages | Trying the impedance fit on tweeters | not in the tests | Opened. They list no cone area or mass, so they cannot test level |
| "Driver FRD & ZMA files", [rjbaudio.com](https://www.rjbaudio.com/Audiofiles/Driver%20FRD%20files.html) (source named by the project owner) | Test cabinet sizes for Seas drivers, quoted there from Bjørn Magne Idland, lab technician at Seas | `tests/Measurements.test.cjs` | Opened. Says most of its curves were **traced from makers' plots**, mostly for an infinite baffle, some for a small one |
| Folder of FRD and ZMA files supplied by the project owner | How well the impedance fit works on 208 curves; spread between samples | `ENGINEERING.md` | Opened. It comes from rjbaudio.com according to the owner and a link inside it, but only three of its 304 curves have a name on that page today, and it holds numbered samples and traces by others. Conditions unknown for most, some in boxes. Used only for statistics |
| Seas datasheets L15RLY/P H1141, [July 2007](https://www.lautsprechershop.de/pdf/seas/speaker/h1141_l15rly_p_datasheet.pdf) and [August 2006](https://solen.ca/storage/media/qqLxv79w0PWnbUkS8kwk6vJtx1a0qalH0nwnIRC0.pdf) | Parameters, closed-box level, impedance curve | `tests/Measurements.test.cjs`, `ENGINEERING.md` | Opened, as copies at dealers. Conditions stated on the sheet. The editions show the same curve but state 7 L and 20 L; 7 L is used |
| Seas datasheets CA18RNX H1215, [July 2007](https://www.lautsprechershop.de/pdf/seas/speaker/h1215_cA18rnx_datasheet.pdf) and [August 2006](https://ritlab.jp/upb/upload/data_sheet/seas/woofer/ca18rnx.pdf) | Parameters, closed-box level | as above | Opened, as above; 12 L and 20 L, 12.3 L is used |

Only facts (dimensions and readings) are reproduced. The papers are not stored in the repository because they are copyrighted.

## Theory used by the Response workspace

| Source | Used for | Used in | Status |
|---|---|---|---|
| A. N. Thiele, "Loudspeakers in Vented Boxes", JAES 19 (1971) | Driver and box model | `physics/driver.js`, `physics/box.js` | Not opened. Checked against a separate nodal solution |
| R. H. Small, papers on direct-radiator, closed-box and vented-box systems, JAES 20–21 (1972–73) | Driver parameters, closed-box Q, vented response, 17 m/s mark | `physics/driver.js`, `physics/box.js`, validation tests | Not opened. Checked as above |
| G. Kirchhoff, sound in tubes with viscosity and heat conduction (1868), wide-tube limit | Port wall losses | `physics/port.js` | Not opened. Checked against exact Bessel functions |
| H. Levine and J. Schwinger, Phys. Rev. 73, 383 (1948) | Free end correction, 0.6133 radii | `physics/port.js`, `app.js` | Not opened |
| Lord Rayleigh, *The Theory of Sound* | Baffled piston end correction, 8/(3π) radii | `app.js` | Not opened. An upper bound for a flanged pipe |
| M. Hino, M. Sawamoto and S. Takasu, J. Fluid Mech. 75 (1976) | Boundary-layer Reynolds number of about 500–550 for turbulence | `physics/port.js` | Paper not opened; looked up through a web search |
| A. L. Buck (1981, revised 1996) | Saturation pressure of water | `physics/air.js` | Not opened. Checked against steam-table values |
| Sutherland's law | Viscosity of dry air | `physics/air.js` | Not opened |
| A. Picard et al., "CIPM-2007", Metrologia 45 (2008) | Reference for air density | validation tests | No record of it being opened |
| O. Cramer, JASA 93, 2510 (1993) | Reference for the speed of sound | validation tests | No record of it being opened |
| IAPWS-95 steam tables | Reference for water vapour pressure | validation tests | No record of them being opened |
| G. B. Warburton, "The Vibration of Rectangular Plates", Proc. IMechE 168, 371–384 (1954). [DOI](https://doi.org/10.1243/pime_proc_1954_168_040_02) | Panels with clamped edges | `physics/panel.js` | Paper not opened; citation confirmed by search, but not its coefficients 1.506 and 1.248. Checked against a finite-difference solution, within 1% |
| A. W. Leissa, *Vibration of Plates*, NASA SP-160 (1969) | Reference values for clamped panels | validation tests | Not opened; values quoted from memory. The finite-difference solution is the independent check |

### Our own results, not from a source

- The air-mass factor for flares in `physics/port.js` is a second-order potential-flow term with a square root fitted to 30 axisymmetric solutions calculated here.
- The example driver in the Response workspace is made up.

### No source recorded yet

- Conditions of Dayton Audio's response measurements beyond the readme: two web searches found reviews and product pages, not the maker's method.
- Eddy-current inductance model with L2 and R2 (LR-2).
- The value 0.8216 radii for a flanged pipe, used only to check the reference solver for flares.
- Customary values shown as defaults or guidance: QL = 7, the 10 m/s mark and the limit of 1.4 on the filling factor (the ratio of specific heats of air).

## Theory cited by the Geometry workspace

These citations are shown on the page. None was opened during this work.

| Source | Used for |
|---|---|
| R. H. Small, "Vented-Box Loudspeaker Systems", JAES 21 (1973) | Tuning model, 17 m/s mark |
| Levine and Schwinger (1948); Rayleigh | End corrections, as above |
| R. V. Waterhouse, JASA 30, 4 (1958); R. F. Allison, JAES 22 (1974) | Power near room boundaries |
| H. Kuttruff, *Room Acoustics* | Modes of rectangular rooms |
| M. Gharib, E. Rambod and K. Shariff, J. Fluid Mech. 360 (1998) | Slug model and four-diameter limit of vortex rings |
| R. Holman et al., AIAA Journal 43, 2110 (2005) | When an oscillating jet forms |

## Looked at and not used

| Source | Why not |
|---|---|
| Suyatno et al., "The Vented-box Effect on Thiele-small Parameter Loudspeaker", J. Phys.: Conf. Ser. 1825, 012002 (2021). [PDF](https://iopscience.iop.org/article/10.1088/1742-6596/1825/1/012002/pdf) | No box dimensions |
| R. Boulandet, "Sensorless Measurement of the Acoustic Impedance of a Loudspeaker", ICA 2019. [PDF](https://pub.dega-akustik.de/ICA2019/data/articles/001506.pdf) | Results only as curves |
| F. Dufberg and V. Hamberger, "Design Investigation of Passive Radiators in Loudspeakers", Lund University (2024). [PDF](https://lup.lub.lu.se/student-papers/record/9148050/file/9148052.pdf) | Measuring room not anechoic below 200 Hz |
| A. Bezzola, "Optimal Bass Reflex Loudspeaker Port Design", COMSOL conference paper (2019). [PDF](https://www.comsol.com//paper/download/679311/bezzola_paper.pdf) | Its ports were tuned by simulation, so it is not independent evidence. Useful later for port noise |
| A. Ludwig, Thiele-Small analysis of an enclosure. [Copy](http://files.engineering.com/files/59d66ea1-aa7c-46da-a325-23247a0b6462/Ludwig_Thiele-Small_analysis_loudspeaker_enclosure_coupled_resonances_Silcom.com_101027.doc) | No usable data in the part that was read |

## Could not be opened

Nothing was taken from these.

- USDA Forest Products Laboratory, *Wood Handbook*, chapter 12 ([2010](https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr190/chapter_12.pdf), [2021](https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/chapter_12_fpl_gtr282.pdf)): refused. This is why the panel calculation has no material presets.
- [Ohio State University paper J52](https://mae.osu.edu/sites/default/files/2021-11/J52.pdf): refused.
- [Said, Politecnico di Milano thesis (2023)](https://www.politesi.polimi.it/retrieve/ae7b4fde-09ee-4c82-89f4-865c491eab71/2023_10_Said_Thesis_01.pdf): returned a web page, not the thesis.
- [Ludwig's original page](http://www.silcom.com/~aludwig/Sysdes/Thiel_small_analysis.htm): site no longer found.
- [makerportal/thiele-small-parameters](https://github.com/makerportal/thiele-small-parameters): could not be downloaded.

## Software included

- [three.js](https://threejs.org/), with OrbitControls and STLLoader. MIT License, in `assets/vendor/three/LICENSE.txt`.
