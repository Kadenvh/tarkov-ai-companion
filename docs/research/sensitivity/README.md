# Sensitivity research

This directory is the evidence base for the Companion **Sensitivity** surface.
It is intentionally separate from current product requirements: these
documents establish what Tarkov actually does before `SPEC.md` defines durable
product contracts.

## Current report

- [Tarkov sensitivity system model (2026-09-01)](./2026-09-01-tarkov-sensitivity-model.md)

## Research rules

1. Separate measured angular gain (`cm/360`) from perceived motion caused by
   field of view, magnification, display geometry, sway, recoil, and inertia.
2. Treat each game version, optic mode, equipment set, and character state as a
   potentially distinct measurement context.
3. Label claims as **verified**, **supported**, **hypothesis**, or **unknown**.
4. Never turn a community coefficient into a recommendation without a
   reproducible in-game measurement.
5. Keep raw device and game values. Derived conversions must record their
   method and assumptions.
6. The Companion may read settings and guide manual calibration. It must not
   inject input, read process memory, automate aiming, or alter files during a
   raid.

## Current implementation

The Settings & Perf view now includes an initial manual calibration lab. It
records two trial series (reference hipfire and ADS/optic comparison), derives
`cm/360` from each physical-distance/rotation observation, reports mean,
standard deviation, and coefficient of variation, and calculates a measured
candidate sensitivity. The session retains build, DPI, gear/state, optic
context, notes, and raw trials in browser-local storage.

This is an experimental local notebook, not yet the canonical profile store.
It deliberately does not automate input or inspect the EFT process.

## Planned durable records

Future calibration runs should be stored as dated, append-only records rather
than silently replacing this report. A run should identify the EFT build,
profile/mode, mouse, DPI, polling rate, display geometry, resolution, FOV,
three sensitivity settings, relevant axis bindings, optic and zoom state,
weapon build, equipment penalties, skills, carried weight, posture, health
effects, input counts, observed rotation, and uncertainty.
