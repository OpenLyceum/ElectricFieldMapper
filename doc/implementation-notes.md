# Electric Field Mapper — Implementation Notes

See the [model](model.md) for the sampling cutoffs and numerical limits.

## Architecture

On Explore, `ExploreModel` owns each charge's reactive position, overlay toggles (including Values for sensor and equipotential numbers and the grid scale arrow), field sensors, voltmeter and measuring tape state, equipotential seeds, and manual field-line seeds. `changeCountProperty` invalidates the canvas when a charge or seed changes. `ChargeNode` listens to charge positions and calls `notifyChanged()` during dragging; the pure model computes snapshots from the current positions. Snapshots exclude charges outside the visible field and combine coincident charges into net sources before applying singularity cutoffs. Vector arrows are sampled on a half-metre grid. Their length follows the Arrow length preference: compressed (the default logarithm), direction only, or clipped linear. Sensor and voltmeter readouts stay in physical units. The voltmeter ring uses the same voltage colour scale as the map.

## Key design decisions

Keep drawing seeds in model coordinates. `FieldPhysics.ts` retraces curves from the current snapshot, including a fresh target voltage for each equipotential. Caching an old polyline or even just its original voltage would leave a curve detached from its seed after a charge moves. Coincident sources must cancel before the singularity test so equal opposite charges leave no masked disk.

Named charge configurations live in `ChargePresets.ts`; the model rebuilds charges when one is selected and marks the arrangement Custom after a manual charge edit. The shared `GRID_SPACING_M` constant drives the 0.5 m major grid and charge snapping. `GRID_MINOR_LINES_PER_MAJOR` divides it into five 0.1 m intervals. The measuring tape snaps to minor lines on release when both the grid and snapping are enabled.

## Accessibility

A background rectangle receives taps when line drawing is selected. A button places a line at the voltmeter crosshair, giving keyboard users the same action. Charges, sensors, and the voltmeter use `RichDragListener` for pointer and keyboard dragging. The tape uses scenery-phet’s `MeasuringTapeNode`, with both ends keyboard accessible and units multiplied by 100 to display centimetres. Toolbox items forward pointer presses to newly placed tools, or place and focus them on a `click` event, which covers Enter, Space, and assistive technology. New charges and sensors take the first staggered place clear of every other one (`findOpenPosition`). Deleting an item returns focus to its toolbox button. `ElectricFieldMapperHotkeyData.ts` shares Delete/Backspace bindings between object listeners and the localized keyboard-help dialog. The screen summary describes charge and sensor counts, the current reading of each sensor and tool, voltage and Values state, and drawn field/equipotential counts. A wrapper Node supplies explicit PDOM order, with Reset All last.

## Field layout

The board fills `visibleBoundsProperty`, using a transform whose model origin is at design position (369, 284) and whose scale is 83 pixels per metre. Model y increases downward. The right panel, bottom hint, information button, and Reset All follow the visible edges. The view converts these bounds into `fieldBoundsProperty`, caps them at `ENLARGED_FIELD_BOUNDS` (±16 m horizontally and ±12 m vertically), and calls `keepItemsInField()` after resizing. The initial `FIELD_BOUNDS` is only the model’s fallback before layout. The rendering canvas, draggable charges, sensors, and voltmeter are separate nodes so tool hit testing is independent of the canvas drawing. Profile color properties supply both normal and projector palettes, including equipotential label backgrounds and voltmeter artwork. `potentialColor.ts` computes RGB blends from those profile colors; its generated CSS color is not a separate hardcoded palette. Rendering order is voltage map, grid, field lines, equipotentials, vectors, then field-zero markers. `GridScaleNode` draws the one-metre scale separately. A half-size `InfoButton` beside Reset All opens `FieldLinesInfoDialog` to explain lines approaching field zeros.

## Simulation preferences

These live under Preferences → Simulation, are shared with the Explore model, and survive Reset All. Each has a public query parameter.

- **Voltage color scale** (`voltageScale`): `10`, `40` (default), `200`, or `auto`. The map reaches full red or blue at that many volts. Automatic uses the 90th percentile of |V| on the visible board, clamped to 5–500 V. Sensor and voltmeter numbers stay unsaturated.
- **Arrow length** (`arrowScale`): `compressed` (default), `direction`, or `linear`. Linear arrows reach full length at 30 V/m and stay at least 3 px.
- **Arrowheads on field lines** (`fieldLineArrowheads`, default `true`). Arrowheads sit about every 0.65 m along automatic and hand-drawn lines, in the direction of E.
- **Lines per nanocoulomb** (`linesPerNanocoulomb`): `8`, `12` (default), `16`, or `24`. The count is illustrative. Hand-placed seeds are unaffected.
- **Mark field zeros** (`showFieldZeros`, default `false`). A Newton search marks isolated points where E cancels, such as between two like charges, at the centre of a quadrupole, and off the axis of an alternating line. A square of like charges has the centre plus four more. A dipole has no marker.

## Launch query parameters

Checkboxes, the configuration combo box, and the Simulation preferences take their opening state from the page URL. Each boolean is `true` or `false`. An unrecognized value is ignored and the control keeps its default. Reset All restores the checkboxes and configuration. Simulation preferences stay as they are.

| Parameter | Control | Default |
|---|---|---|
| `showVectors` | Field vectors | `true` |
| `showLines` | Field lines | `true` |
| `automaticLines` | Automatic lines | `true` |
| `showVoltage` | Voltage | `false` |
| `showValues` | Values | `false` |
| `showGrid` | Grid | `true` |
| `snapToGrid` | Snap charges to grid | `false` |
| `drawMode` | Tap to draw | `false` |
| `voltageScale` | Voltage color scale (Preferences) | `40` |
| `arrowScale` | Arrow length (Preferences) | `compressed` |
| `fieldLineArrowheads` | Arrowheads on field lines (Preferences) | `true` |
| `linesPerNanocoulomb` | Lines per nanocoulomb (Preferences) | `12` |
| `showFieldZeros` | Mark field zeros (Preferences) | `false` |
| `preset` | Configurations combo box | `dipole` |

`preset` is one of `custom`, `dipole`, `likePair`, `line`, `alternatingLine`, `square`, `quadrupole`, or `parallelPlates`. `custom` starts with an empty board. Example: `?preset=quadrupole&showVoltage=true&showVectors=false`.

## Rendering and input boundaries

The canvas clips its drawing to the visible field. Charges and tools sit above the canvas and panel so they can be dragged out of their boxes. Pointer dragging may leave the field to reach a toolbox; other releases, and cancelled drags, settle back inside and beside the control panel (`settlePosition`). Keyboard drags use the same mapping with an inset of 0.18 m, before optional grid snapping, and never put an item away. A keyboard drag of the tape base stops both ends together so that the length is kept. Snapped charges advance 0.5 m per key press or repeat even with Shift held. Other drags use smaller movements with Shift.

The voltmeter’s focusable handle and plotting buttons are siblings. Its drag listener targets the translated outer node, preserving the grab offset when the body is dragged. This prevents button keys from moving the tool. Sensors, the voltmeter and the tape announce readings on placement and release with `addAccessibleObjectResponse`; they do not rewrite PDOM content on each position change, which would rebuild the focused element and interrupt a keyboard drag. Putting a tool away interrupts its active drag.

## Testing

`tests/FieldPhysics.test.ts` checks superposition, cancellation, bidirectional tracing, equipotentials and isolated zeros. The like-pair axial trace should end at the null, while the square has five detected zeros. `tests/ExploreModel.test.ts` and `tests/queryParameters.test.ts` cover board state and launch options.

In `tests/browser/`, `charge-keyboard.spec.ts` holds keys at the boundary and toggles snapping mid-interaction, `tools.spec.ts` covers placement, removal, focus, cancelled touches and announcements for each item type, `keyboard-help.spec.ts` checks localized instructions, and `preferences.spec.ts` checks persistence across reset. For changes to the dynamic charge and sensor nodes, `tests/memory-leak.test.ts` checks listener counts against a live model. Removing an item must give its node a chance to unlink before the position property is disposed.
