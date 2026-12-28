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
| Tang Band, W5-1138SMF datasheet. [Copy at Parts Express](https://www.parts-express.com/pedocs/specs/264-917-tang-band-w5-1138smf-specifications.pdf) | Every driver value of the library entry the page opens with | driver library, starting state | Opened. No measuring conditions stated. Its values do not agree fully: Fs and Mms give Cms 0.434 mm/N against the stated 0.369, and Vas 5.5 L against 4.85. Cms is left out of the entry, Vas is kept and shown as differing |
| Dealer page for the W5-1138SMF, [RumoH](https://www.rumoh.eu/speakers/woofer/woofer-5-inch/2734/tangband-w5-1138smf?c=99) | Overall diameter 155.8 mm, mounting depth 81 mm; same parameters as the datasheet | starting state in `app.js` | Opened. Other dealers list a depth of 3.67 in (93 mm), seen in a search summary only. The rear recess diameter is the cone diameter, our assumption |
| W5-1138 files of the project owner, `v3/tangbandw5` and `SpeakerV3.vxp` | Which W5 is meant: part 264-917, W5-1138SMF | nothing calculated | Opened. Impedance peak at 47 Hz, near the datasheet's Fs |
| Dayton Audio, RST28A-4 specification sheet. [Copy at BRL](https://www.brl.se/bilder/artiklar/pdf/860RST28A4.pdf) | Sd 6.6 cm² and power | driver library, starting state | Opened. States "N/A" for Mms, Cms, Vas, Bl and Xmax |
| Dealer page for the RST28A-4, [Audiophonics](https://www.audiophonics.fr/en/tweeter/dayton-audio-rst28a-4-p-22414.html) | Cutout 73 mm, depth 44.4 mm | starting state in `app.js` | Opened. It lists the truncated faceplate, 104 × 82.5 mm. The round one, 104.7 mm (4.125 in), is from a search summary of other dealers |
| Speakerbox Lite and loudspeakerdatabase.com pages for both drivers | Cross-check | nothing | Refused access. A search summary gives Bl 1.2 T·m and Vas 0.015 L for the RST28A-4 without a source; not used, because the maker states "N/A" |
| Dayton Audio, RST28A-4 (2018-04-20) and ND13FA-4 (2018-05-16) data packages | Trying the impedance fit on tweeters; Fs, Re, Q and Le of the RST28A-4 | driver library | Opened. They list no cone area or mass, so they cannot test level |
| "Driver FRD & ZMA files", [rjbaudio.com](https://www.rjbaudio.com/Audiofiles/Driver%20FRD%20files.html) (source named by the project owner) | Test cabinet sizes for Seas drivers, quoted there from Bjørn Magne Idland, lab technician at Seas | `tests/Measurements.test.cjs` | Opened. Says most of its curves were **traced from makers' plots**, mostly for an infinite baffle, some for a small one |
| Folder of FRD and ZMA files supplied by the project owner | How well the impedance fit works on 208 curves; spread between samples | `ENGINEERING.md` | Opened. It comes from rjbaudio.com according to the owner and a link inside it, but only three of its 304 curves have a name on that page today, and it holds numbered samples and traces by others. Conditions unknown for most, some in boxes. Used only for statistics |
| Seas datasheets L15RLY/P H1141, [July 2007](https://www.lautsprechershop.de/pdf/seas/speaker/h1141_l15rly_p_datasheet.pdf) and [August 2006](https://solen.ca/storage/media/qqLxv79w0PWnbUkS8kwk6vJtx1a0qalH0nwnIRC0.pdf) | Parameters, closed-box level, impedance curve | `tests/Measurements.test.cjs`, `ENGINEERING.md` | Opened, as copies at dealers. Conditions stated on the sheet. The editions show the same curve but state 7 L and 20 L; 7 L is used |
| Seas datasheets CA18RNX H1215, [July 2007](https://www.lautsprechershop.de/pdf/seas/speaker/h1215_cA18rnx_datasheet.pdf) and [August 2006](https://ritlab.jp/upb/upload/data_sheet/seas/woofer/ca18rnx.pdf) | Parameters, closed-box level | as above | Opened, as above; 12 L and 20 L, 12.3 L is used |
| T. Skogberg, "Loudspeaker Cabinet Diffraction", Ørsted·DTU, Technical University of Denmark (2006). [Copy read](https://www.linkwitzlab.com/Fitz/Loudspeaker%20Cabinet%20Diffraction.pdf) | On-axis gain of a 200 × 340 mm panel, figure 45 | `tests/Diffraction.test.cjs`, validation tests | Opened, chapter 3 only. Measured at 1.3 m (page 48). Anechoic room, read off low-resolution plots; panel thickness not stated |

## Flow solver and port noise

| Source | Used for | Used in | Status |
|---|---|---|---|
| FEATFLOW benchmark page, [flow around a cylinder, DFG 2D-1, Re 20](https://wwwold.mathematik.tu-dortmund.de/~featflow/en/benchmarks/cfdbenchmarking/flow/dfg_benchmark1_re20.html), TU Dortmund. It quotes M. Schäfer and S. Turek (1996), G. Nabh (1998) and V. John (2002) | Set-up and reference values: drag 5.5795, pressure difference 0.11752, lift 0.010619 | `tests/FlowCylinder.test.cjs` | **Opened.** The papers it quotes were not |
| C. G. Gordon, "A study of exhaust noise as it relates to the turbofan engine", NASA SP-189 (1968), pp. 319–334. [NASA 19690002231](https://ntrs.nasa.gov/api/citations/19690002231/downloads/19690002231.pdf) | Constant 2.5 × 10⁻⁴ of noise from separated flow, its spectrum (figure 11), and the sound power of a plain 2-inch pipe (figure 4), from which our two edge constants were read | `physics/noise.js`, `tests/Noise.test.cjs` | **Opened**, figures viewed. Measured at 50 to 300 m/s; used here below that. Figures read off to about 1 dB |
| Z. Zhang, L. Mongeau and S. H. Frankel, "Broadband sound generation by confined turbulent jets", JASA 112, 677–689 (2002). [Copy read](https://www.surgery.medsch.ucla.edu/spl/papers/2002JASA08.pdf) | Support for two choices: the source spectrum depends on the Strouhal number alone, and the tube acts as a separate acoustic response without feedback | `physics/noise.js` | **Opened.** No number taken from it. Its spectrum falls with the third to fifth power of the Strouhal number |
| A. Bezzola, "Optimal Bass Reflex Loudspeaker Port Design", COMSOL Conference (2019). [PDF](https://www.comsol.com/paper/download/679311/bezzola_paper.pdf) | Port shapes (tables 1 and 2) and which of them are noisier (figures 9 and 11), for comparison | `ENGINEERING.md` | **Opened**, figures viewed. Gives no air speeds or driver data, so levels cannot be compared |
| J. R. Womersley, J. Physiol. 127 (1955) | Exact oscillating flow in a tube | `tests/Flow.test.cjs` | Not opened. The solution was derived again from the Bessel equation |
| F. Nicoud and F. Ducros, WALE eddy viscosity, Flow Turbul. Combust. 62 (1999) | Turbulence smaller than the grid, constant 0.325 | `physics/flow-solver.js`, `solver/flow-gpu.js` | Not opened |
| H. Werner and H. Wengle (1991) | Friction at walls where the grid is coarser than the layer | the same files | Not opened. Its two-part law replaces the logarithmic one |
| B. Koren (1993) | Limiter of the transport term | the same files | Not opened. Order of accuracy tested |
| IEC 61672-1 | Formula of the A-weighting | `physics/noise.js` | Not opened. Checked against five known values of the standard's table |

Only facts (dimensions and readings) are reproduced. The papers are not stored in the repository because they are copyrighted.

## Damping material

| Source | Used for | Used in | Status |
|---|---|---|---|
| R. del Rey, A. Uris, J. Alba, P. Candelas, "Characterization of Sheep Wool as a Sustainable Material for Acoustic Applications", Materials 10, 1277 (2017). [Page](https://www.mdpi.com/1996-1944/10/11/1277) | Flow resistivity of wool: 7500 Pa·s/m² at 30 kg/m³, the mean of five samples and two methods. Range of densities. Fiber thickness 28 µm, the middle of the stated 16 to 40 | `physics/damping.js` | **Opened**, tables 2 and 3. The batts hold 20% polyester. The two methods differ by about 30%. The samples show no clear rise with density, so the rise is that of polyester, our assumption |
| T. Yang, F. Saati, K. V. Horoshenkov et al., "Study on the sound absorption behavior of multi-component polyester nonwovens", Textile Research Journal 89, 3342–3361 (2019). [Accepted version](https://eprints.whiterose.ac.uk/142018/1/Accepted%20version.pdf) | Polyester: σ = 1.3395 · 10⁻⁸ ρ^1.565 / d² (equation 10) with d = 15.94 µm; density of the fiber 1141.8 kg/m³; seven samples as a check. Table 1 quotes Garai and Pompoli (2005) with the power 1.404, used for wool | `physics/damping.js`, `tests/Damping.test.cjs` | **Opened.** Nonwovens for sound absorption, not pillow stuffing. Garai and Pompoli's own paper not opened |
| "Experimental and Numerical Investigation of Sound Absorption Characteristics of Rebonded Polyurethane Foam", Applied Sciences 12, 12936 (2022). [Page](https://www.mdpi.com/2076-3417/12/24/12936) | Foam: flow resistivity at 40, 55 and 80 kg/m³, porosity and thermal length, from which our fiber thickness of 24 µm and density of 1200 kg/m³ follow | the same files | **Opened**, both tables. Rebonded foam |
| "Fitting Methods for Empirical Models of Open-Pore Foams", Acoustics 7, 62 (2025). [Page](https://www.mdpi.com/2624-599X/7/4/62) | Cross-check: new foam of 22 and 26 kg/m³ has 3900 and 3800 Pa·s/m², more than our rule gives there (1600 and 2100) | nothing | **Opened**, table of materials. New foam is therefore more resistive than the preset at low density |
| "Effect of polydispersity on the transport and sound absorbing properties of three-dimensional random fibrous structures", [arXiv 2309.09388](https://arxiv.org/pdf/2309.09388) | Static thermal permeability of six felts, table 5, to check our own formula | `tests/Damping.test.cjs` | **Opened**, text extracted from the PDF |
| Matelys, Acoustical Porous Material Recipes, [Johnson–Champoux–Allard–Lafarge model](https://apmr.matelys.com/PropagationModels/MotionlessSkeleton/JohnsonChampouxAllardLafargeModel.html) | Equation of the bulk modulus (Lafarge et al. 1997) | `physics/damping.js` | **Opened.** The paper itself not. Its limits, isothermal when slow and adiabatic when fast, follow from the equation and are tested |
| Fire Safety Research Institute, materials database, [wool rug](https://materials.fsri.org/materialdetail/wool-rug) | Specific heat of wool, 1170 to 1258 J/(kg·K) at 20 °C, taken as 1200 | `physics/damping.js` | **Opened** |
| Engineering ToolBox, specific heat of [polymers](https://www.engineeringtoolbox.com/specific-heat-polymers-d_1862.html) and [common substances](https://www.engineeringtoolbox.com/specific-heat-capacity-d_391.html) | Specific heat of polyester 1030 and polyurethane 1800 J/(kg·K) | the same file | **Opened.** Its other page says 1250 for polyester. No original source given. The result hardly depends on it |
| Textile Learner, [properties of wool](https://textilelearner.net/?p=813) | Density of the wool fiber, 1310 kg/m³ | the same file | **Opened.** Not an original source |
| W. M. Leach, JAES 37 (1989), [record](https://secure.aes.org/forum/pubs/journal/?elib=6076); G. R. Putland, JAES 46 (1998), [record](https://www.aes.org/e-lib/browse.cfm?elib=12161); L. J. S. Bradbury, JAES (1976), [record](https://aes2.org/publications/elibrary-page/?id=2632) | Background: stuffing in loudspeaker boxes | nothing | Not opened, only a search summary was seen |

Our own: the heat flow from air to parallel fibers, solved for a fiber in its round share of the air. Checked against the felts above and a separate ring-by-ring solution. The specific heat and density of the fibers of a custom material (1200 J/(kg·K), 1300 kg/m³) are assumed; they hardly matter.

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
| H. A. Schenck, "Improved Integral Formulation for Acoustic Radiation Problems", JASA 44, 41–58 (1968) | Interior points that remove false solutions (CHIEF) | `physics/diffraction.js` | Not opened |
| A. W. Leissa, *Vibration of Plates*, NASA SP-160 (1969) | Reference values for clamped panels | validation tests | Not opened; values quoted from memory. The finite-difference solution is the independent check |

### Our own results, not from a source

- The air-mass factor for flares in `physics/port.js` is a second-order potential-flow term with a square root fitted to 30 axisymmetric solutions calculated here.
- The end corrections of rounded ends in `tests/RoundedEnds.test.cjs` and the 0.05 mouth radii in `geometry/port-shape.js` come from an axisymmetric potential-flow solver written for that check.
- The example driver in the Response workspace is made up.

- The reference values for a free-standing box in the validation tests come from a finite-difference time-domain solver written for that check, compared with the exact series for a rigid sphere.

### No source recorded yet

- Conditions of Dayton Audio's response measurements beyond the readme: two web searches found reviews and product pages, not the maker's method.
- Eddy-current inductance model with L2 and R2 (LR-2).
- The value 0.8216 radii for a flanged pipe, used only to check the reference solvers for flares and rounded ends.
- Customary values shown as defaults or guidance: QL = 7, the 10 m/s mark. The limit of 1.4 on the filling factor is the ratio of specific heats of air, which `physics/air.js` calculates.

## Theory cited by the Geometry workspace

Most of these citations are shown on the page. None was opened during this work, except where stated.

| Source | Used for |
|---|---|
| R. H. Small, "Vented-Box Loudspeaker Systems", JAES 21 (1973) | Tuning model, 17 m/s mark |
| Levine and Schwinger (1948); Rayleigh | End corrections, as above |
| R. V. Waterhouse, JASA 30, 4 (1958); R. F. Allison, JAES 22 (1974) | Power near room boundaries |
| H. Kuttruff, *Room Acoustics* | Modes of rectangular rooms |

## Used by the retired airflow view

The formula-based airflow view was replaced by the flow solver, so nothing in the program rests on these any more. The solver derives the laminar oscillating layer (Stokes) itself and tests it against its limits.

| Source | Was used for |
|---|---|
| M. Gharib, E. Rambod and K. Shariff, J. Fluid Mech. 360 (1998) | Slug model and four-diameter limit of vortex rings |
| R. Holman et al., AIAA Journal 43, 2110 (2005) | When an oscillating jet forms |
| J. Fung, J. Hunt, N. Malik and R. Perkins, "Kinematic simulation of homogeneous turbulence by unsteady random Fourier modes", J. Fluid Mech. 236, 281–318 (1992). [DOI](https://doi.org/10.1017/s0022112092001423) | Eddies in the airflow view, `physics/airflow.js`. Citation confirmed by search; the rate at which eddies change is from general knowledge |
| R. Bridson, J. Hourihan and M. Nordenstam, "Curl-Noise for Procedural Fluid Flow", ACM Trans. Graphics 26 (3) (2007) | Eddies as the curl of a potential that vanishes at walls. [The PDF](https://www.dneg.com/wp-content/uploads/2022/11/2007.pdf) refused access; checked by our own tests |
| J. Fredsøe and R. Deigaard, *Mechanics of Coastal Sediment Transport* (1992) | Thickness and friction of a turbulent oscillating layer, δ/a = 0.086 Re^−0.11 and f = 0.035 Re^−0.16. **Quoted from memory; a search did not confirm the numbers** |
| G. G. Stokes, oscillating laminar layer (1851) | Air next to a surface. Checked against the equation of motion |
| J. D. A. Walker, C. R. Smith, A. W. Cerra and T. L. Doligalski, "The impact of a vortex ring on a wall", J. Fluid Mech. 181, 99–140 (1987). [Abstract](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/abs/impact-of-a-vortex-ring-on-a-wall/3301F2290413497D9FA1C59E79ED36D1) | Background for rings breaking up at a wall. **Abstract opened**, paper not. The limit of twice the width is ours |
| T. Maxworthy, "Turbulent vortex rings", J. Fluid Mech. 64, 227–240 (1974). [Abstract](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/turbulent-vortex-rings/39D3083CD0F3EB6CF12EF9EFE250DAE4) | Abstract opened. Its entrainment (0.011) and drag (0.09) coefficients are for a single ring in still air; by our estimate they give a loss over about 29 radii, against the eight assumed for rings that follow each other in a port's reversing flow |

## Looked at and not used

| Source | Why not |
|---|---|
| Suyatno et al., "The Vented-box Effect on Thiele-small Parameter Loudspeaker", J. Phys.: Conf. Ser. 1825, 012002 (2021). [PDF](https://iopscience.iop.org/article/10.1088/1742-6596/1825/1/012002/pdf) | No box dimensions |
| V. H. Trinh et al., foam with membranes, [arXiv 1712.03849](https://arxiv.org/pdf/1712.03849); Polymers 14, 163 (2022), [page](https://www.mdpi.com/2073-4360/14/1/163); Buildings 15, 3590 (2025), [page](https://www.mdpi.com/2075-5309/15/19/3590) | Damping material. The first measured gelatin foam, the second gives no flow resistivity, and the foam of the third changes its value with thickness |
| R. Boulandet, "Sensorless Measurement of the Acoustic Impedance of a Loudspeaker", ICA 2019. [PDF](https://pub.dega-akustik.de/ICA2019/data/articles/001506.pdf) | Results only as curves |
| F. Dufberg and V. Hamberger, "Design Investigation of Passive Radiators in Loudspeakers", Lund University (2024). [PDF](https://lup.lub.lu.se/student-papers/record/9148050/file/9148052.pdf) | Measuring room not anechoic below 200 Hz |
| A. Ludwig, Thiele-Small analysis of an enclosure. [Copy](http://files.engineering.com/files/59d66ea1-aa7c-46da-a325-23247a0b6462/Ludwig_Thiele-Small_analysis_loudspeaker_enclosure_coupled_resonances_Silcom.com_101027.doc) | No usable data in the part that was read |
| J. Vanderkooy, "A Simple Theory of Cabinet Edge Diffraction", JAES 39 (12) (1991). | Only a search summary was seen. A sum over edge sources was considered for the free-standing box and dropped: by our own estimate it reads 1 to 2 dB high around 200 to 300 Hz |

## Could not be opened

Nothing was taken from these.

- B. L. Jensen, B. M. Sumer and J. Fredsøe, "Turbulent oscillatory boundary layers at high Reynolds numbers", J. Fluid Mech. (1989), [copy](https://data-ww3.ifremer.fr/BIB/Jensen_etal_JFM1989.pdf): site under maintenance. It would have confirmed the turbulent layer of the former airflow view.
- [arXiv 1405.3638](https://arxiv.org/pdf/1405.3638) on kinematic simulation: withdrawn.
- USDA Forest Products Laboratory, *Wood Handbook*, chapter 12 ([2010](https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr190/chapter_12.pdf), [2021](https://www.fpl.fs.usda.gov/documnts/fplgtr/fplgtr282/chapter_12_fpl_gtr282.pdf)): refused. This is why the panel calculation has no material presets.
- K. R. Holland, ["A simple model of cabinet edge diffraction"](https://www.ioa.org.uk/system/files/proceedings/kr_holland_a_simple_model_of_cabinet_edge_diffraction.pdf), Institute of Acoustics: page not found.
- [Ohio State University paper J52](https://mae.osu.edu/sites/default/files/2021-11/J52.pdf): refused.
- [Said, Politecnico di Milano thesis (2023)](https://www.politesi.polimi.it/retrieve/ae7b4fde-09ee-4c82-89f4-865c491eab71/2023_10_Said_Thesis_01.pdf): returned a web page, not the thesis.
- [Ludwig's original page](http://www.silcom.com/~aludwig/Sysdes/Thiel_small_analysis.htm): site no longer found.
- For damping material: O. Doutres and M. Ouisse et al. on polyurethane foam ([1](https://publiweb.femto-st.fr/tntnet/entries/8707/documents/author/data), [2](https://publiweb.femto-st.fr/tntnet/entries/5843/documents/author/data)): refused. [PMC 7569921](https://pmc.ncbi.nlm.nih.gov/articles/PMC7569921/), a search hit for fiber data: refused automated access. Hoang and Perrot on foam, [HAL 00812922](https://hal.archives-ouvertes.fr/hal-00812922), [HAL 00799631](https://hal.archives-ouvertes.fr/hal-00799631) and [core.ac.uk 201417789](https://core.ac.uk/download/201417789.pdf): returned a web page, not the text. [Sheep wool panels, Università della Campania](https://iris.unicampania.it/retrieve/dfd1c04b-7cc9-0799-e053-6605fe0a8ddb/Characterization%20of%20sheep%20wool%20panels%20for%20room%20poma.pdf): the same.
- [makerportal/thiele-small-parameters](https://github.com/makerportal/thiele-small-parameters): could not be downloaded.
## Software included

- [three.js](https://threejs.org/) r128, with OrbitControls, TransformControls (copied unchanged from `examples/js/controls` of the npm package `three` 0.128.0), STLLoader, OBJLoader, GLTFLoader and 3MFLoader. MIT License, in `assets/vendor/three/LICENSE.txt`. The last three were copied unchanged from [`examples/js/loaders`](https://github.com/mrdoob/three.js/tree/r128/examples/js/loaders) at tag r128.
- [fflate](https://github.com/101arrowz/fflate) 0.6.9, which unzips 3MF files, from [`examples/js/libs`](https://github.com/mrdoob/three.js/tree/r128/examples/js/libs) at the same tag. MIT License, in `assets/vendor/three/fflate-LICENSE.txt`.
