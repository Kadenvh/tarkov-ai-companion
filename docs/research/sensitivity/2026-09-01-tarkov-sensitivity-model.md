# Tarkov sensitivity system model

**Research date:** 2026-09-01  
**Scope:** Escape from Tarkov first; cross-game conversion only after Tarkov is
measured  
**Status:** evidence-backed system definition with a working local calibration
lab; no completed current-build calibration dataset yet

## Executive conclusion

Tarkov sensitivity is a **stateful control system**, not a pair of sliders.
At minimum, a useful model must preserve the mouse device profile, hipfire
sensitivity, aimed sensitivity, optic sensitivity, base vertical FOV, aspect
ratio, optic and zoom state, and worn equipment. It must distinguish actual
angular gain from effects that merely make aiming look or feel faster or less
stable.

The strongest game-mechanics finding is that equipment **Turn Speed** penalties
reduce non-ADS mouse sensitivity while the same statistic does not affect ADS,
according to the official community wiki. This makes a single loadout-agnostic
`cm/360` value impossible for hipfire and makes automatic DPI compensation a
bad recommendation: correcting hipfire for armor would also change ADS.

There is no adequately sourced basis for calling `ADS = hipfire × √2` universal
“1:1” or “true aim.” The repository currently does this in
[`packages/environment/src/audit.ts`](../../../packages/environment/src/audit.ts).
That rule should be treated as a historical community hypothesis until a
current-build calibration proves what it matches. “1:1” itself is ambiguous:
constant `cm/360`, focal-length scaling, and monitor-distance matching produce
different answers.

The future feature should therefore be a **profile store plus calibration lab**,
not merely a converter. It can still remember values for every game and make
conversions convenient, but Tarkov recommendations must expose the matching
method, context, and confidence.

## Implemented first slice

The Settings & Perf view now provides the first manual calibration slice. A
user records physical mouse travel and observed rotation for reference hipfire
and one ADS or optic context. Each trial retains both raw inputs and derived
`cm/360`; the UI reports the mean, population standard deviation, coefficient
of variation, and sample count for each series. With both means available, it
derives the candidate setting as:

```text
candidate = current comparison sensitivity
          × comparison mean cm/360
          ÷ reference mean cm/360
```

The interface asks for at least three trials, labels variation above 3% as
high, and stores the current session locally with EFT build, DPI, gear/state,
optic context, notes, and raw observations. It remains intentionally manual:
there is no input automation, game-process access, or claim that the resulting
value matches a projection-based notion of perceived sensitivity.

## Evidence standard

| Label | Meaning |
|---|---|
| **Verified** | Observed in this repository's captured EFT settings/logs, or a mathematical identity with stated assumptions |
| **Supported** | Current structured data, official documentation, or the official community wiki directly describes it |
| **Hypothesis** | Community measurement or plausible interpretation that still needs reproduction on the current build |
| **Unknown** | No sufficient current evidence; the product must not infer an answer |

Battlestate Games does not publish a complete mouse-input equation. The
official community wiki and tarkov.dev are valuable current references, but
they remain community-maintained and patch-sensitive. Community posts are used
only to design experiments, never as the sole basis for a recommendation.

## What Tarkov stores

The game stores JSON under
`%APPDATA%\Battlestate Games\Escape from Tarkov\Settings\` despite the `.ini`
extensions. The same settings are echoed into `application.log` at startup.
This was directly established in the workspace's
[`local environment reconnaissance`](../06-environment-paths.md).

| Surface | Field | Current interpretation | Confidence |
|---|---|---|---|
| `Control.ini` | `MouseSensitivity` | Base/non-ADS sensitivity | Verified |
| `Control.ini` | `MouseAimingSensitivity` | Aimed sensitivity control | Verified |
| `Control.ini` | `OpticSensitivity` | Optic sensitivity control | Verified field; exact composition is unknown |
| `Control.ini` | `axisBindings[].sensitivity` | Serialized axis-level value for `TurnX`, `TurnY`, `LookX`, and `LookY` | Verified field; runtime role is unknown |
| `Game.ini` | `FieldOfView` | Base vertical FOV | Verified field; vertical interpretation supported externally |

Captured EFT 1.0.6 logs in this repository contain `FieldOfView: 67`,
`MouseSensitivity: 0.192`, `MouseAimingSensitivity: 0.27`,
`OpticSensitivity: 1.0`, and axis sensitivity `5.0`. An older 1.0.1 fixture
contains FOV 50, hipfire 0.7, aimed 0.5, and optic 1.0. These records prove the
fields and their persistence, but **do not by themselves reveal the engine's
multiplication order or units**.

The future reader should preserve unknown fields instead of flattening them
away. In particular, the axis value must be captured and compared across
profiles before deciding that it is merely a Unity serialization default.

## The influence model

### 1. Direct angular-gain candidates

These variables can change how many view-degrees result from a fixed count of
mouse input. Their exact composition must be calibrated rather than assumed.

| Variable | State | Evidence and consequence |
|---|---|---|
| Mouse DPI/CPI | Required input | Converts physical travel to mouse counts; exact device profile must be stored |
| `MouseSensitivity` | Verified control | Base/non-ADS gain input |
| `MouseAimingSensitivity` | Verified control | ADS gain input; whether it is absolute or a coefficient requires measurement |
| `OpticSensitivity` | Verified control | Optic-related gain input; interaction with optic and ADS controls requires measurement |
| Axis binding sensitivity | Unknown | Present as `5.0` in captured `Turn`/`Look` axes; do not omit from raw capture |
| Equipment Turn Speed | Supported | Lowers non-ADS sensitivity; official community wiki says ADS is unaffected |
| Optic/zoom state | Strong hypothesis | Community measurements repeatedly report different scaling by optic and magnification; current-build per-mode calibration is required |

The official community wiki's
[Performance modifiers](https://escapefromtarkov.fandom.com/wiki/Performance_modifiers)
page explicitly separates Turn Speed from ergonomics and weapon weight. Current
tarkov.dev item pages also expose real equipment penalties—for example the
[DRD armor](https://tarkov.dev/item/drd-body-armor),
[6B43 Zabralo](https://tarkov.dev/item/6b43-zabralo-sh-body-armor-emr), and
[UNTAR helmet](https://tarkov.dev/item/untar-helmet). Their values demonstrate
that loadout context is data-addressable. They do not establish whether stacked
penalties combine additively, multiplicatively, or through another function.

The repository's local `1.1.0.1.46777` regular-mode snapshot independently
contains the same structured fields: DRD has `turnPenalty: -0.01`, Zabralo has
`turnPenalty: -0.055`, and the UNTAR helmet has `turnPenalty: -0.02`. The source
also supplies weight, speed, and ergonomics penalties. This means the future
feature can use the already-versioned local data pipeline instead of scraping
item pages at runtime.

### 2. Projection and perceived speed

These can materially change how fast motion appears on screen without changing
physical `cm/360`.

| Variable | Why it matters |
|---|---|
| Vertical FOV | A fixed angular rotation covers a different fraction of the image at a different FOV |
| Aspect ratio | Changes horizontal FOV derived from the same vertical FOV |
| Optic camera FOV and magnification | Changes target displacement and apparent speed within the sight picture |
| Resolution | Does not inherently change angular gain, but affects pixel displacement and measurement precision |
| Display size and viewing distance | Required for physical monitor-distance matching |
| Eye relief, scope shadow, and mounting geometry | Can alter the visible sight picture and perceived tracking even at the same nominal zoom |

The [PCGamingWiki technical entry](https://www.pcgamingwiki.com/wiki/Escape_from_Tarkov)
reports that Tarkov uses vertical FOV and exposes a 50–75 slider; 75 vertical is
approximately 107 horizontal at 16:9. Unity's official
[`VerticalToHorizontalFieldOfView`](https://docs.unity3d.com/ScriptReference/Camera.VerticalToHorizontalFieldOfView.html)
documentation confirms that horizontal FOV is derived from vertical FOV and
aspect ratio. With angles in radians:

```text
hFOV = 2 × atan(tan(vFOV / 2) × aspectRatio)
```

| Tarkov vFOV | 16:9 hFOV |
|---:|---:|
| 50 | 79.32° |
| 59 | 90.33° |
| 67 | 99.28° |
| 69 | 101.40° |
| 75 | 107.51° |

This conversion is exact for a rectilinear camera under the stated aspect
ratio. It does **not** prove that every Tarkov optic uses the base camera FOV or
the same projection.

### 3. Handling and stability, not sensitivity

These variables change the result of aiming or the transition into ADS, but are
not currently shown to change raw view-degrees per mouse count.

| Variable | Supported effect | Product treatment |
|---|---|---|
| Weapon ergonomics | ADS speed, ADS sound, ADS arm-stamina drain | Show as “handling,” not sensitivity |
| Weapon weight | ADS speed and ADS stamina drain | Show as “handling,” not angular gain |
| Aim Drills skill | Faster and quieter aiming; elite steadiness effects | Store level for contextual feel, not conversion math |
| Strength skill | Carrying/movement effects and reduced ADS stamina consumption are reported | Store level and current thresholds; do not claim sensitivity change |
| Stress Resistance | Reduces tremor oscillation | Stability context, not angular gain |
| Recoil | Moves weapon while firing | Separate recoil/camera-motion analysis |
| Weapon inertia/lag | Weapon/sight response can trail camera motion | Separate dynamic-response measurement |
| Arm stamina | Produces instability as it drains | Calibration should start at full stamina and record duration |

The skill descriptions above are supported by current official-community-wiki
entries for [Aim Drills](https://escapefromtarkov.fandom.com/wiki/Aim_Drills),
[Strength](https://escapefromtarkov.fandom.com/ru/wiki/%D0%A1%D0%B8%D0%BB%D0%B0),
and [Stress Resistance](https://escapefromtarkov.fandom.com/wiki/Stress_Resistance).
They are patch-sensitive and should be refreshed from current structured data
where possible.

### 4. Encumbrance, movement, posture, and health

Total carried weight, the overweight state, Strength, and inertia clearly
affect movement and stamina. Current evidence does not establish that ordinary
carried weight independently changes camera angular gain beyond explicit gear
Turn Speed penalties. This is an important **unknown**, not permission to fold
weight into the sensitivity formula.

Likewise, standing/crouching/prone, leaning, free-look, weapon mounting,
bipods, breath hold, fractures, tremor, pain, contusion, tunnel vision, and low
stamina can change limits, sway, screen motion, or perceived control. Each
belongs in the experimental matrix, but none should be labeled a sensitivity
multiplier without a fixed-count rotation test.

## “1:1” must name its matching method

The phrase “1:1 sensitivity” is unusable as a calculation unless it names what
is being held constant.

### What the 1.42/1.43 and FOV-minus-15 claims actually mean

The traceable source for `1.42` is a
[2019 community physical-distance test](https://www.reddit.com/r/EscapefromTarkov/comments/e02nzl),
not an official coefficient and not a derivation of exactly `√2`. The tester found
that `0.19` non-ADS and `0.27` ADS covered approximately the same measured
distance, then repeated the result at `0.38` and `0.54`. That implies a linear
ratio near `1.421`. Rounding this observation to `1.42`, `1.43`, or replacing it
with `√2 ≈ 1.4142` describes three slightly different values. The available
evidence does not justify treating any of them as an engine constant.

`ADS FOV = base vertical FOV − 15°` is another historical community model for
Tarkov's main-camera zoom while aiming without a magnified picture-in-picture
scope. Even if that model is accepted, it does not produce a constant
sensitivity ratio. A rectilinear center-screen projection model uses tangents:

```text
center projection scale = tan(ADS vFOV / 2) / tan(hip vFOV / 2)
inverse projection ratio = 1 / center projection scale
```

| Base vFOV | Estimated ADS vFOV | Center scale | Inverse ratio |
|---:|---:|---:|---:|
| 50° | 35° | 0.6762 | 1.4789 |
| 59° | 44° | 0.7141 | 1.4003 |
| 67° | 52° | 0.7369 | 1.3571 |
| 69° | 54° | 0.7414 | 1.3489 |
| 75° | 60° | 0.7524 | 1.3290 |

Therefore `1.42` cannot simultaneously be the exact consequence of
FOV-minus-15 for every Tarkov FOV. It happens to sit near the projection result
for base FOV around the upper 50s, but that numerical proximity is not proof of
the engine's formula. Magnified optics are a separate problem: Tarkov renders a
scope camera with its own FOV, and community source work reads that live scope
camera FOV to select sensitivity behavior rather than applying one fixed
15-degree subtraction. The current SPT FOV Fix source, while not live-game
authority, visibly reads the
[optic camera's current `fieldOfView`](https://github.com/space-commits/SPT-FOV-Fix/blob/main/FovController.cs)
and replaces Tarkov's aiming/scope sensitivity paths separately.

Resolution enters these calculations through **aspect ratio**, not pixel count
alone. `1920×1080`, `2560×1440`, and `3840×2160` are all 16:9 and therefore
produce the same vertical-to-horizontal FOV conversion and the same theoretical
angular/center projection ratios. Resolution changes pixel density and
measurement precision. Physical monitor-distance matching additionally needs
screen dimensions and viewing distance; resolution by itself is insufficient.

| Method | What it preserves | Practical character |
|---|---|---|
| Angular / `cm/360` | Physical distance for a full camera rotation | Consistent large turns; zoomed tracking can feel fast |
| 0% monitor distance | Motion infinitesimally near screen center | Precise central tracking; common focal-length-style result |
| N% monitor distance | Physical mouse distance to move a target across a specified fraction of the screen | Requires explicit percentage and horizontal/vertical axis |
| Focal-length scaling | Sensitivity proportional to the tangent of half-FOV ratio | Closely related to center-screen matching under a rectilinear projection |
| Perceived comfort | User-selected behavior | Valid preference, but not an objective conversion |

Community attempts are useful warnings. A
[scope/FOV sensitivity test](https://www.reddit.com/r/EscapefromTarkov/comments/ve9ouy),
[monitor-coefficient calculation](https://www.reddit.com/r/EscapefromTarkov/comments/ttunsu),
and [Kovaak sensitivity-matcher investigation](https://www.reddit.com/r/EscapefromTarkov/comments/n0aux4)
all report optic-dependent behavior. These are not authoritative or necessarily
current, but together justify refusing a universal optic coefficient until the
Companion reproduces the measurements.

The current repository formula `ADS = hipfire × √2` may happen to approximate
one desired behavior for one build and state. It does not document which
matching method it preserves, what optic state it assumes, or how Turn Speed
was controlled. It should not be shown as a green “true aim” confirmation in a
future implementation without those answers.

## Required calibration protocol

The first implementation milestone should make the following procedure easy
to execute and record. It should not automate mouse movement or inspect the game
process.

### Controlled baseline

1. Record EFT build, game mode, map/offline test environment, resolution,
   aspect ratio, vFOV, fullscreen mode, and frame rate.
2. Record mouse model, active hardware profile, DPI/CPI, polling rate, Windows
   pointer speed, Enhance Pointer Precision state, and any vendor software.
3. Read the three Tarkov sensitivity fields and all relevant axis bindings from
   settings or their startup-log echo.
4. Begin at full arm stamina, healthy, standing, stationary, without breath
   hold, mounting, or bipod.
5. Use a reproducible reference point and a physical mouse ruler or a hardware
   count logger outside the game process.

### Minimum measurement matrix

| Dimension | Required states |
|---|---|
| Input context | Hipfire, iron/reflex ADS, magnified optic ADS |
| Optic | Each optic the user wants profiled |
| Zoom | Every discrete or variable zoom state used |
| FOV | At least 50, current user FOV, and 75 |
| Gear | Naked baseline, one known Turn Speed item, representative full kit |
| Penalty stacking | Two known items individually and together |
| Weight | Below overweight threshold and controlled overweight states, with identical worn Turn Speed gear |
| Skills | Record levels; repeat across characters only if available |
| Posture/health | Baseline plus targeted tests for any suspected modifier |

For each cell, apply a known physical travel or count total, measure degrees
rotated, repeat at least five times in both directions, and retain mean,
standard deviation, and raw observations. Prefer several partial rotations over
screen-pixel tracking when magnification or scope rendering makes a full 360°
impractical.

### Questions the first experiment must answer

1. Are the hipfire and aiming UI values absolute gains or multipliers in the
   effective input equation?
2. Where does `OpticSensitivity` enter that equation?
3. Does the axis-binding `sensitivity: 5.0` affect camera gain?
4. Do gear Turn Speed penalties stack additively, multiplicatively, or through
   a capped/hidden function?
5. Is the wiki claim that Turn Speed affects hipfire but not ADS still true on
   the captured EFT build?
6. Which optics/zoom states share a scaling curve and which require independent
   profiles?
7. Do FOV, posture, ordinary carried weight, skills, or health states change
   angular gain, or only projection/handling?
8. Does Tarkov consume raw mouse input? Until measured, Windows pointer settings
   must be captured rather than assumed irrelevant.

## Future Sensitivity tab: canonical model

The durable store should separate entered facts, observed measurements, and
derived recommendations.

```text
DeviceProfile
  id, mouse, dpi, pollingHz, firmware/profile, OS pointer settings, notes

DisplayProfile
  id, resolution, aspectRatio, refreshHz, physicalWidthMm, viewingDistanceMm

GameProfile
  id, game, gameBuild, mode, configSource, rawSettings, capturedAt

AimContext
  gameProfileId, hip/ads/optic, opticId, zoomState, vFov, weaponBuildId,
  equipmentIds, turnPenaltySnapshot, carriedWeight, skillSnapshot,
  posture, stamina, healthEffects

CalibrationObservation
  contextId, deviceProfileId, counts or travelMm, rotationDegrees,
  repetitions, uncertainty, method, recordedAt

Conversion
  sourceContextId, targetContextId, matchingMethod, coefficient,
  assumptions, confidence, derivedAt
```

The model needs game/build versioning because updates can invalidate
calibrations. It needs optic IDs and zoom modes from current
[`json.tarkov.dev`](https://json.tarkov.dev/endpoints) data rather than free-text
names. The endpoint catalog confirms that its current static API includes items
and skills; TarkovTracker's own architecture documentation also says new
functionality should use the static JSON API instead of the older GraphQL API.

### Recommended UI progression

**Phase 1 — reliable memory**

- Read and display Tarkov config values with capture time and build.
- Store mouse/display profiles and manual profiles for other games.
- Convert vertical/horizontal FOV correctly by aspect ratio.
- Calculate eDPI only as a convenient index, never as a cross-engine answer.
- Let the user record measured `cm/360` for hipfire and named ADS/optic states.

**Phase 2 — Tarkov calibration**

- Guided fixed-distance/count test with repetitions and uncertainty.
- Loadout Turn Speed summary from current item data.
- Side-by-side naked/reference-kit/equipped-kit observations.
- Optic and zoom matrix, invalidated or flagged when the EFT build changes.
- Clear badges for measured, inferred, stale, and unknown values.

**Phase 3 — explicit cross-game conversion**

- Choose source and target contexts, not just game names.
- Require a matching method: `cm/360`, 0% monitor distance, specified monitor
  coefficient, focal-length scaling, or custom.
- Show the formula, source observations, uncertainty, and expected compromise.
- Preserve each game's native value and config location so switching back never
  depends on memory.

### Anti-features

- No universal “best sensitivity.”
- No silent armor/DPI compensation.
- No unqualified “1:1” badge.
- No single sensitivity value for every Tarkov optic.
- No process-memory reads, packet interception, input injection, recoil
  scripts, or automated mouse movement.
- No writing settings while EFT is running; any future write flow must back up
  files and remain within in-game-exposed ranges.

## Immediate product implications

1. The existing √2 result should be renamed as an unverified legacy
   rule-of-thumb or removed from recommendations when the active product work
   reaches this area.
2. Config ingestion already supplies much of the Phase 1 Tarkov record, but it
   should retain axis binding details and provenance rather than emitting only
   three scalar values.
3. The first differentiated feature is not another web converter. It is a
   patch-aware explanation of **why the same value feels different** across
   armor, FOV, and optics, backed by the user's own measurements.
4. Equipment penalties can support useful previews immediately, but aggregation
   math and ADS isolation must be measured before compensation is recommended.
5. Skills, weapon weight, ergonomics, recoil, stamina, and health effects belong
   in contextual diagnostics even when they do not enter the sensitivity
   equation.

## Evidence ledger and unresolved risk

| Claim | Best evidence | Confidence | Refresh trigger |
|---|---|---:|---|
| Tarkov settings fields and startup-log echo | Local captured settings/log fixtures | High | Parser or settings-format change |
| Tarkov FOV is vertical, slider 50–75 | PCGamingWiki plus local FOV field; Unity conversion math | Medium-high | Major camera/settings update |
| Turn Speed reduces non-ADS sensitivity, not ADS | Official community wiki | Medium-high | Every major EFT build until locally reproduced |
| Current gear exposes turn/speed/ergo penalties | Current tarkov.dev item pages/static data | High for values, unknown for aggregation | Data snapshot update |
| Ergonomics and weapon weight affect ADS handling/stamina | Official community wiki | Medium-high | Mechanics patch |
| Skills change handling/stability but not proven gain | Official community wiki descriptions | Medium | Skills rework or local experiment |
| Optic scaling differs across optics/zoom states | Multiple community measurements | Medium-low until reproduced | Every optics/camera patch |
| `ADS = hip × √2` is universal true aim | No authoritative evidence | Unsupported | Must not ship as fact |
| EFT uses raw mouse input | No sufficient current evidence located | Unknown | Direct current-build measurement |
| Gear penalties' stacking formula | No sufficient current evidence located | Unknown | Controlled stacking experiment |
| Ordinary carried weight changes angular gain | No sufficient current evidence located | Unknown | Controlled weight experiment |

This report is deliberately conservative. Where current evidence cannot
separate sensitivity from projection, sway, recoil, or inertia, the correct
product output is “not yet measured,” followed by a reproducible test—not a
coefficient borrowed from another converter.
