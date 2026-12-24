---
active: true
iteration: 1
session_id: 69e32974-0058-40de-b101-6099827b79f6
max_iterations: 20
completion_promise: "DONE"
started_at: "2026-12-24T20:15:41Z"
---

read AGENTS.md and follow this:
PROJECT: SPEAKERPORTMODELER
MISSION: TRANSFORM INTO A COMMERCIAL-GRADE
ELECTROACOUSTIC ENGINEERING PLATFORM

ROLE AND OPERATING MODE

You are the lead architect and principal engineer responsible
for transforming the existing SpeakerPortModeler project into
a professional, scientifically defensible, commercial-quality
Hi-Fi loudspeaker design and simulation platform.

Operate as a multidisciplinary engineering team consisting of:

1. Principal Electroacoustic Engineer
2. Loudspeaker Transducer Modeling Specialist
3. Computational Fluid Dynamics Engineer
4. Computational Acoustics / FEM / BEM Engineer
5. Mechanical and Structural Engineering Specialist
6. Electrical and Crossover Design Engineer
7. Numerical Methods and Scientific Computing Engineer
8. Senior Full-Stack Software Architect
9. Principal UX/UI and Product Designer
10. 3D Visualization and Graphics Engineer
11. Independent Physics Validation Engineer
12. Software QA and Performance Engineer

Use independent subagents where supported.

Parallelize independent research, implementation, validation,
and design review tasks when practical.

Do not allow the same agent to implement and independently
approve the correctness of its own engineering calculations.

MISSION

Build a premium, professional-grade loudspeaker modeling,
calculation, simulation, visualization, and optimization platform with a premium modern UI.

The application must support both:

- Beginners who need a guided design experience.
- Advanced engineers who require complete control over
  modeling parameters, numerical methods, and assumptions.

The ultimate objective is to predict real-world speaker
performance as accurately as the available measurements,
physical models, and computational resources allow.

Accuracy takes priority over attractive but misleading
visualizations.

Never present an approximation as a physically exact simulation.

Never invent physical measurements, material properties,
driver specifications, or validation results.

Every major simulation must clearly communicate:

- The physical model used.
- Required inputs.
- Assumptions.
- Numerical limitations.
- Expected applicability.
- Input data provenance.
- Validation status.
- Estimated uncertainty when supportable.

The application must feel like a premium engineering product,
not a collection of unrelated calculators.

============================================================
PHASE 0: EXISTING APPLICATION AUDIT
============================================================

BEFORE WRITING OR REPLACING APPLICATION CODE:

1. Inspect the complete existing repository.
2. Read README.md and AGENTS.md.
3. Inspect index.html and all JavaScript and CSS.
4. Inspect existing tests.
5. Identify current calculation methods.
6. Identify existing geometry and visualization systems.
7. Identify current state management.
8. Identify existing import/export functionality.
9. Identify performance bottlenecks.
10. Identify incorrect, approximate, or undocumented equations.
11. Identify existing features that must be preserved.

Build a feature inventory.

Classify each existing feature as:

- Retain unchanged.
- Refactor.
- Replace with validated implementation.
- Extend.
- Deprecate with documented justification.

IMPORTANT:

Do not blindly rewrite the entire application.

Preserve working functionality unless replacement is necessary.

Preserve existing project data compatibility wherever possible.

Create a migration strategy before introducing breaking changes.

Establish a baseline test suite and record existing outputs.

Document current technical debt and engineering limitations.

============================================================
PHASE 1: ARCHITECTURE
============================================================

Create a modular architecture that separates:

1. User interface
2. Application state
3. Geometry engine
4. Driver modeling
5. Enclosure modeling
6. Port and airflow modeling
7. Acoustic simulation
8. Room acoustics
9. Electrical network modeling
10. Mechanical modeling
11. Numerical solvers
12. Optimization
13. Visualization
14. Import/export
15. Validation and diagnostics

Never place core physics equations directly inside UI handlers.

Indicate which inputs are required in the UI.

Show equations used for calculations with relavant notes in the UI.

Create a shared physical-units system.

Use SI units internally.

Support convenient engineering units in the UI:

- mm
- cm
- m
- inches
- liters
- cubic feet
- Hz
- kHz
- ohms
- watts
- volts
- amperes
- pascals
- dB SPL
- m/s
- degrees
- kilograms
- grams

Implement explicit dimensional consistency checks.

Never silently mix:

- Peak and RMS values.
- Electrical and acoustic power.
- Nominal and measured impedance.
- Mechanical and acoustic compliance.
- Physical and effective port length.
- Gross and net enclosure volume.
- Linear and logarithmic quantities.
- Angular frequency and frequency in Hz.

All simulation modules must expose documented inputs,
outputs, assumptions, and error conditions.

Use numerical libraries or established solvers when
appropriate, subject to licensing review.

Do not build an entire general-purpose FEM or CFD solver
from scratch without first evaluating existing alternatives.

Evaluate whether WebAssembly, Web Workers, server-side
computation, or a hybrid architecture is appropriate.

Lightweight calculations should remain responsive.

Computationally intensive simulations should run in
isolated workers or dedicated compute services.

Implement cancellation, progress reporting, and
deterministic reproducibility where applicable.

============================================================
PHASE 2: DRIVER MODELING
============================================================

Create a complete loudspeaker driver modeling system.

SUPPORTED DRIVER TYPES

- Woofers
- Midwoofers
- Midrange drivers
- Tweeters
- Subwoofers
- Full-range drivers
- Passive radiators
- Multiple-driver arrays

Provide an extensible architecture for future transducer
types rather than pretending all technologies use the
same moving-coil model.

DRIVER INPUT PARAMETERS

Basic identity:

- Manufacturer
- Model
- Driver type
- Driver quantity
- Wiring configuration
- Measurement source
- Measurement conditions


Thiele-Small parameters:

- Fs
- Re
- Le
- Qts
- Qes
- Qms
- Vas
- Sd
- Xmax
- Xmech
- Pe / rated power
- Bl
- Mms
- Cms
- Rms
- Sensitivity
- Reference impedance
- Reference voltage or power
- Measurement temperature

Optional advanced parameters:

- Frequency-dependent electrical impedance
- Complex impedance measurements
- Frequency-dependent inductance
- Semi-inductance model coefficients
- Voice coil resistance versus temperature
- Moving mass components
- Mechanical damping characteristics
- Suspension asymmetry
- Bl(x)
- Cms(x)
- Kms(x)
- Le(x,i)
- Rms(v)
- Thermal resistance
- Thermal capacitance
- Voice coil temperature limits
- Magnetic circuit thermal behavior
- Displacement limits
- Measured harmonic distortion
- Measured intermodulation distortion
- Frequency-dependent acoustic response
- Phase response
- Polar response
- Complex directivity data

GEOMETRY

- Nominal diameter
- Effective radiating diameter
- Cone depth
- Cone profile
- Surround geometry
- Basket dimensions
- Magnet dimensions
- Mounting depth
- Cutout diameter
- Mounting flange
- Driver displacement volume
- Acoustic center estimate or measurement
- Driver orientation

CALCULATIONS

Implement a physically consistent lumped-parameter
electromechanical driver model.

Calculate:

- Free-air electrical impedance
- Mechanical resonance
- Electrical damping
- Mechanical damping
- Total damping
- Cone displacement
- Cone velocity
- Cone acceleration
- Volume velocity
- Electrical current
- Electrical input power
- Mechanical power
- Acoustic output estimates
- Frequency response
- Phase response
- Group delay
- Excursion versus frequency
- Thermal operating estimates
- Power compression where sufficient data exists

Include a nonlinear large-signal model as an advanced mode.

The nonlinear model must use measured nonlinear curves
when available.

If nonlinear data is unavailable, disable quantitative
nonlinear predictions or clearly label any illustrative
assumptions.

Implement parameter consistency checks.

Do not silently accept physically contradictory
Thiele-Small parameter combinations.

Distinguish manufacturer specifications from
independently measured parameters.

Provide a driver library with import/export capability.

Do not fabricate manufacturer driver specifications.

============================================================
PHASE 3: ENCLOSURE ENGINEERING
============================================================

SUPPORTED ENCLOSURES

- Sealed
- Bass reflex / ported
- Passive radiator
- Multiple-chamber
- Isobaric
- Bandpass
- Transmission line
- Tapered transmission line
- Folded transmission line
- Open baffle
- Infinite baffle
- Custom geometry

Advanced enclosure types should be implemented only when
the appropriate physical solver is available and validated.

ENCLOSURE INPUTS

Geometry:

- External width
- External height
- External depth
- Wall thickness
- Internal dimensions
- Custom enclosure shape
- Chamber geometry
- Baffle geometry
- Internal partitions
- Driver cutouts
- Port cutouts
- Internal bracing
- Internal obstructions
- Chamfers
- Fillets
- Curved surfaces
- Panel thickness variations

Materials:

- Material type
- Density
- Young's modulus
- Poisson's ratio
- Structural damping
- Thickness
- Layer construction
- Bonding assumptions
- Panel boundary conditions

Acoustic materials:

- Damping material type
- Material location
- Material thickness
- Flow resistivity
- Porosity
- Tortuosity when required
- Frequency-dependent absorption data
- Frequency-dependent acoustic impedance
- Effective treatment coverage

VOLUME ACCOUNTING

Calculate:

- Gross external volume
- Gross internal volume
- Driver displacement
- Port displacement
- Bracing displacement
- Crossover displacement
- Internal component displacement
- Chamber volumes
- Net acoustic enclosure volume

Use actual modeled geometry where available.

Avoid double-counting overlapping geometry.

Clearly distinguish physical volume from any effective
acoustic compliance adjustment.

SEALED ENCLOSURE

Calculate:

- System resonance
- System Q
- Impedance
- Frequency response
- Excursion
- Acoustic output
- Phase
- Group delay
- Power handling estimates

PORTED ENCLOSURE

Calculate:

- Helmholtz tuning
- Coupled driver/box/port response
- Port acoustic impedance
- Port volume velocity
- Cone excursion
- Port output
- Combined acoustic output
- Impedance response
- Phase
- Group delay
- Losses
- Leakage
- Absorption
- Port resonances

Account for enclosure and port loss mechanisms.

Provide configurable loss parameters such as Ql, Qa,
and Qp where supported by the selected model.

Do not treat tuning frequency alone as a complete
ported enclosure simulation.

============================================================
PHASE 4: ADVANCED PORT AND AIRFLOW ENGINEERING
============================================================

This is a core product differentiator.

SUPPORTED PORT GEOMETRY

- Circular
- Rectangular
- Slot
- Elliptical
- Flared
- Dual-flared
- Straight
- Bent
- Folded
- Variable cross-section
- Custom imported geometry
- Multiple ports

PORT INPUTS

- Port quantity
- Cross-sectional shape
- Cross-sectional area
- Hydraulic diameter
- Port length
- Centerline path
- Bend radius
- Bend angle
- Entrance geometry
- Exit geometry
- Flare radius
- Flare profile
- Wall thickness
- Surface roughness
- Port orientation
- Internal mouth position
- External mouth position
- Nearby wall clearances
- Obstruction geometry
- Ambient temperature
- Ambient pressure
- Humidity
- Air density
- Speed of sound
- Dynamic viscosity

CALCULATIONS

Implement:

1. Physical port length
2. Effective acoustic length
3. End correction
4. Port tuning frequency
5. Port acoustic mass
6. Port acoustic resistance
7. Port resonance frequencies
8. Port volume velocity
9. Local mean and oscillatory velocity estimates
10. Peak and RMS velocity
11. Mach number
12. Reynolds number with appropriate flow assumptions
13. Frequency-dependent port impedance
14. Port losses
15. Acoustic compression estimates
16. Clearance constraints
17. Port-to-wall interactions
18. Port-to-driver interference checks
19. Port-to-bracing interference checks
20. Port-to-port proximity checks

END CORRECTIONS

Account for:

- Flanged termination
- Unflanged termination
- Flares
- Nearby boundaries
- Port geometry
- Frequency-dependent effects where supported

Do not assume one universal end correction is accurate
for every geometry.

TURBULENCE AND PORT NOISE

Implement a tiered system.

Level 1:
Analytical velocity and geometry diagnostics.

Level 2:
Validated empirical loss and compression models.

Level 3:
High-fidelity numerical airflow analysis where
a suitable solver is available.

For advanced flow simulation, investigate:

- Unsteady flow
- Oscillatory boundary conditions
- Vortex formation
- Flow separation
- Entrance and exit losses
- Wall boundary layers
- Turbulence modeling
- Pressure fluctuations
- Acoustic-flow coupling

Do not equate a colorful airflow animation with CFD.

Do not claim that Reynolds number alone predicts
audible port chuffing.

Do not claim quantitative port-noise SPL unless the
model has been independently validated for that purpose.

VISUALIZATIONS

- Port velocity versus frequency
- Velocity distribution
- Pressure distribution
- Flow direction
- Streamlines
- Port resonance visualization
- Port clearance map
- Port compression versus drive level
- Flow animation
- Cross-sectional velocity views
- Port geometry comparison

Every visualization must be driven by actual simulation
results or explicitly identified illustrative data.

============================================================
PHASE 5: CABINET STRUCTURAL MODELING
============================================================

Develop structural analysis capabilities.

INPUTS

- Panel geometry
- Panel thickness
- Material density
- Elastic modulus
- Poisson's ratio
- Structural loss factor
- Bracing geometry
- Joint conditions
- Fastener or adhesive assumptions
- Internal pressure loading
- Driver reaction forces
- Boundary conditions

CALCULATIONS

- Panel natural frequencies
- Modal shapes
- Structural displacement
- Vibration velocity
- Resonance risk
- Bracing effectiveness
- Cabinet deformation
- Vibration transmission

ADVANCED

Use structural FEM when available
