import {
  BooleanProperty,
  createObservableArray,
  DerivedProperty,
  NumberProperty,
  type ObservableArray,
  Property,
  StringProperty,
  type TReadOnlyProperty,
} from "scenerystack/axon";
import { Bounds2, roundSymmetric, Vector2, Vector2Property } from "scenerystack/dot";
import type { TModel } from "scenerystack/joist";
import { CHARGE_PRESETS, type ChargePreset, isChargePreset } from "../../common/model/ChargePresets.js";
import type { FieldDisplayPreferences } from "../../common/model/FieldDisplayOptions.js";
import {
  EXPLORE_MODEL_COORDINATES,
  EXPLORE_MODEL_SETTINGS,
  GRID_MINOR_LINES_PER_MAJOR,
  GRID_SPACING_M,
} from "../../ElectricFieldMapperConstants.js";
import electricFieldMapperQueryParameters from "../../preferences/electricFieldMapperQueryParameters.js";
import {
  CHARGE_RADIUS,
  combineCoincidentCharges,
  type FieldBounds,
  type Point,
  traceEquipotential,
  traceFieldLine,
} from "./FieldPhysics.js";

/** Why a requested field line or equipotential cannot be drawn. */
export type LineRefusal = "noNetCharge" | "onCharge" | "zeroField";
export type LineResult = "added" | LineRefusal;

/** Opening checkbox and configuration state. Omitted fields use the page query parameters. */
export type ExploreLaunchOptions = {
  showVectors: boolean;
  showLines: boolean;
  automaticLines: boolean;
  showVoltage: boolean;
  showValues: boolean;
  showGrid: boolean;
  snapToGrid: boolean;
  drawMode: boolean;
  preset: ChargePreset;
};

function launchFromQuery(): ExploreLaunchOptions {
  const parameters = electricFieldMapperQueryParameters;
  const preset = parameters.preset;
  return {
    showVectors: parameters.showVectors,
    showLines: parameters.showLines,
    automaticLines: parameters.automaticLines,
    showVoltage: parameters.showVoltage,
    showValues: parameters.showValues,
    showGrid: parameters.showGrid,
    snapToGrid: parameters.snapToGrid,
    drawMode: parameters.drawMode,
    preset: isChargePreset(preset) ? preset : "dipole",
  };
}

/**
 * Initial field area, before the view reports how much of the model the browser window shows.
 * @internal Exported for unit tests; not part of the application API.
 */
export const FIELD_BOUNDS: FieldBounds = { minX: -4, maxX: 4, minY: -3, maxY: 3 };

/** The field never extends past these bounds, however wide or tall the window becomes (metres). */
export const ENLARGED_FIELD_BOUNDS = new Bounds2(-16, -12, 16, 12);

/** Distance keyboard drags keep from the edge of the field (metres). */
const KEYBOARD_DRAG_MARGIN: number = EXPLORE_MODEL_SETTINGS.KEYBOARD_DRAG_MARGIN;

/** Model position where the voltmeter appears when placed from the keyboard. */
const VOLTMETER_DEFAULT_POSITION = new Vector2(0, EXPLORE_MODEL_SETTINGS.VOLTMETER_INITIAL_Y);

/** Measuring tape when placed from the keyboard: one major grid square, clear of the dipole. */
const MEASURING_TAPE_BASE = new Vector2(0, EXPLORE_MODEL_COORDINATES.MEASURING_TAPE_BASE_Y);
const MEASURING_TAPE_TIP = new Vector2(GRID_SPACING_M, EXPLORE_MODEL_COORDINATES.MEASURING_TAPE_TIP_Y);

export class PointCharge {
  public readonly positionProperty: Vector2Property;
  public readonly q: 1 | -1;
  public constructor(q: 1 | -1, position: Point) {
    this.q = q;
    this.positionProperty = new Vector2Property(new Vector2(position.x, position.y));
  }
  public dispose(): void {
    this.positionProperty.dispose();
  }
}

/** A movable point that reports the electric field vector where it sits. */
export class ElectricFieldSensor {
  public readonly positionProperty: Vector2Property;
  public constructor(position: Point) {
    this.positionProperty = new Vector2Property(new Vector2(position.x, position.y));
  }
  public dispose(): void {
    this.positionProperty.dispose();
  }
}

export class ExploreModel implements TModel {
  public readonly charges: ObservableArray<PointCharge> = createObservableArray<PointCharge>();
  public readonly sensors: ObservableArray<ElectricFieldSensor> = createObservableArray<ElectricFieldSensor>();
  public readonly changeCountProperty = new NumberProperty(0);
  /** Increments whenever a field sensor is added, moved, or removed. */
  public readonly sensorChangeCountProperty = new NumberProperty(0);
  public readonly showVectorsProperty: BooleanProperty;
  public readonly showLinesProperty: BooleanProperty;
  public readonly showVoltageProperty: BooleanProperty;
  /**
   * Numeric labels on field sensors (strength and angle) and on equipotential curves,
   * and the one-metre scale arrow on the grid. Off by default, as in Charges and Fields.
   * The voltmeter and measuring-tape readouts stay visible either way.
   */
  public readonly showValuesProperty: BooleanProperty;
  public readonly showGridProperty: BooleanProperty;
  public readonly snapToGridProperty: BooleanProperty;
  public readonly presetProperty: Property<ChargePreset>;
  public readonly drawModeProperty: BooleanProperty;
  public readonly linesPerNanocoulombProperty: TReadOnlyProperty<number>;
  public readonly voltageScaleProperty: TReadOnlyProperty<string>;
  public readonly arrowScaleProperty: TReadOnlyProperty<string>;
  public readonly fieldLineArrowheadsProperty: TReadOnlyProperty<boolean>;
  public readonly showFieldZerosProperty: TReadOnlyProperty<boolean>;
  public readonly automaticLinesProperty: BooleanProperty;
  /** True while the voltmeter is out of its toolbox and on the board. */
  public readonly voltmeterActiveProperty = new BooleanProperty(false);
  public readonly voltmeterPositionProperty = new Vector2Property(VOLTMETER_DEFAULT_POSITION);
  /** True while the measuring tape is out of its toolbox and on the board. */
  public readonly measuringTapeActiveProperty = new BooleanProperty(false);
  public readonly measuringTapeBasePositionProperty = new Vector2Property(MEASURING_TAPE_BASE);
  public readonly measuringTapeTipPositionProperty = new Vector2Property(MEASURING_TAPE_TIP);
  public readonly seedPoints: Point[] = [];
  public readonly equipotentialSeeds: Point[] = [];
  /** The visible part of the field (model metres); the view updates it as the window resizes. */
  public readonly fieldBoundsProperty = new Property<Bounds2>(
    new Bounds2(FIELD_BOUNDS.minX, FIELD_BOUNDS.minY, FIELD_BOUNDS.maxX, FIELD_BOUNDS.maxY),
  );
  /** The part of the field hidden behind the control panel (model metres), set by the view. */
  public readonly controlsBoundsProperty = new Property<Bounds2 | null>(null);
  /** Why the latest line request was refused, until the board or the voltmeter next changes. */
  public readonly lineRefusalProperty = new Property<LineRefusal | null>(null);
  /**
   * Keyboard drags stay on the field (keyboard users remove items with Delete), so a keyboard drag
   * never needs clamping when it ends. Pointer drags may leave the field to reach the toolboxes.
   */
  public readonly keyboardDragBoundsProperty: TReadOnlyProperty<Bounds2> = new DerivedProperty(
    [this.fieldBoundsProperty],
    (bounds) => bounds.eroded(KEYBOARD_DRAG_MARGIN),
  );
  private readonly chargePositionListeners = new Map<PointCharge, () => void>();
  /** True while charges move for a reason other than the user editing them, so the preset is kept. */
  private movingProgrammatically = false;
  /** Configuration restored by Reset All. Matches the query parameter when the page was opened. */
  private readonly initialPreset: ChargePreset;

  public constructor(display: Partial<FieldDisplayPreferences> = {}, launch: Partial<ExploreLaunchOptions> = {}) {
    const initial = { ...launchFromQuery(), ...launch };
    this.linesPerNanocoulombProperty =
      display.linesPerNanocoulombProperty ?? new NumberProperty(EXPLORE_MODEL_SETTINGS.LINES_PER_NANOCOULOMB_DEFAULT);
    this.voltageScaleProperty = display.voltageScaleProperty ?? new StringProperty("40");
    this.arrowScaleProperty = display.arrowScaleProperty ?? new StringProperty("compressed");
    this.fieldLineArrowheadsProperty = display.fieldLineArrowheadsProperty ?? new BooleanProperty(true);
    this.showFieldZerosProperty = display.showFieldZerosProperty ?? new BooleanProperty(false);
    this.showVectorsProperty = new BooleanProperty(initial.showVectors);
    this.showLinesProperty = new BooleanProperty(initial.showLines);
    this.showVoltageProperty = new BooleanProperty(initial.showVoltage);
    this.showValuesProperty = new BooleanProperty(initial.showValues);
    this.showGridProperty = new BooleanProperty(initial.showGrid);
    this.snapToGridProperty = new BooleanProperty(initial.snapToGrid);
    this.drawModeProperty = new BooleanProperty(initial.drawMode);
    this.automaticLinesProperty = new BooleanProperty(initial.automaticLines);
    this.presetProperty = new Property<ChargePreset>(initial.preset);
    this.initialPreset = initial.preset;
    this.presetProperty.link((preset) => {
      if (preset !== "custom" && !this.movingProgrammatically) {
        this.applyPreset(preset);
      }
    });
    const clearRefusal = (): void => {
      this.lineRefusalProperty.value = null;
    };
    this.voltmeterPositionProperty.lazyLink(clearRefusal);
    this.voltmeterActiveProperty.lazyLink(clearRefusal);
    this.snapToGridProperty.lazyLink((snap) => {
      if (snap) {
        for (const charge of this.charges) {
          const position = charge.positionProperty.value;
          const snapped = this.settlePosition(position, undefined, true);
          if (snapped.x !== position.x || snapped.y !== position.y) {
            charge.positionProperty.value = snapped;
          }
        }
        this.snapMeasuringTape();
      }
    });
  }

  public notifyChanged(): void {
    this.lineRefusalProperty.value = null;
    this.changeCountProperty.value++;
  }

  public addCharge(q: 1 | -1, point: Point): PointCharge {
    const charge = new PointCharge(q, this.snapToGridProperty.value ? this.snapPosition(point) : point);
    const onMove = () => {
      if (!this.movingProgrammatically) {
        this.presetProperty.value = "custom";
      }
    };
    charge.positionProperty.lazyLink(onMove);
    this.chargePositionListeners.set(charge, onMove);
    this.charges.push(charge);
    if (!this.movingProgrammatically) {
      this.presetProperty.value = "custom";
    }
    this.notifyChanged();
    return charge;
  }

  public removeCharge(charge: PointCharge): void {
    const onMove = this.chargePositionListeners.get(charge);
    if (onMove) {
      charge.positionProperty.unlink(onMove);
      this.chargePositionListeners.delete(charge);
    }
    this.charges.remove(charge);
    charge.dispose();
    if (!this.movingProgrammatically) {
      this.presetProperty.value = "custom";
    }
    this.notifyChanged();
  }

  public snapPosition(point: Point): Vector2 {
    const snap = (value: number, min: number, max: number) => {
      const rounded = roundSymmetric(value / GRID_SPACING_M) * GRID_SPACING_M;
      // Visible edges need not lie on the grid. Clamp to whole grid points inside the margin.
      const firstGridPoint = Math.ceil((min + GRID_SPACING_M) / GRID_SPACING_M) * GRID_SPACING_M;
      const lastGridPoint = Math.floor((max - GRID_SPACING_M) / GRID_SPACING_M) * GRID_SPACING_M;
      return value >= min && value <= max ? Math.max(firstGridPoint, Math.min(lastGridPoint, rounded)) : rounded;
    };
    const bounds = this.fieldBoundsProperty.value;
    return new Vector2(snap(point.x, bounds.minX, bounds.maxX), snap(point.y, bounds.minY, bounds.maxY));
  }

  /**
   * Moves a point that lies behind the control panel to the nearest free place beside or below it. `step`
   * rounds that place outward to a grid; `offset` tests a second point carried along with the first.
   */
  private clearOfControls(point: Vector2, step = 0, offset: Vector2 = Vector2.ZERO): Vector2 {
    const covered = this.controlsBoundsProperty.value?.dilated(KEYBOARD_DRAG_MARGIN);
    const p = point.plus(offset);
    if (!covered || p.x <= covered.minX || p.x >= covered.maxX || p.y <= covered.minY || p.y >= covered.maxY) {
      return point;
    }
    const left = step > 0 ? Math.floor(covered.minX / step) * step : covered.minX;
    const below = step > 0 ? Math.ceil(covered.maxY / step) * step : covered.maxY;
    const hasRoomBelow = below + KEYBOARD_DRAG_MARGIN <= this.fieldBoundsProperty.value.maxY;
    return hasRoomBelow && below - p.y < p.x - left
      ? new Vector2(point.x, below - offset.y)
      : new Vector2(left - offset.x, point.y);
  }

  /** The nearest place an item may rest: `margin` inside the field, clear of the control panel, optionally on the grid. */
  public settlePosition(point: Vector2, margin: number = KEYBOARD_DRAG_MARGIN, snap = false): Vector2 {
    const settled = this.clearOfControls(this.fieldBoundsProperty.value.eroded(margin).closestPointTo(point));
    return snap ? this.clearOfControls(this.snapPosition(settled), GRID_SPACING_M) : settled;
  }

  /**
   * Where a charge or sensor added from the keyboard should appear: the first place tried, after snapping,
   * that is clear of every charge and sensor, or the emptiest one on a completely crowded board.
   */
  public findOpenPosition(kind: "charge" | "sensor"): Vector2 {
    const settings = EXPLORE_MODEL_SETTINGS;
    const isSensor = kind === "sensor";
    const candidates: Vector2[] = [];
    for (let i = 0; i < settings.PLACEMENT_STAGGER_COUNT; i++) {
      candidates.push(
        new Vector2(
          settings.PLACEMENT_START +
            settings.PLACEMENT_X_STEP * i +
            (isSensor ? settings.SENSOR_PLACEMENT_OFFSET_X : 0),
          settings.PLACEMENT_START +
            settings.PLACEMENT_Y_STEP * (i % settings.PLACEMENT_Y_CYCLE) +
            (isSensor ? settings.SENSOR_PLACEMENT_OFFSET_Y : 0),
        ),
      );
    }
    const bounds = this.keyboardDragBoundsProperty.value;
    for (let y = bounds.minY; y <= bounds.maxY; y += GRID_SPACING_M) {
      for (let x = bounds.minX; x <= bounds.maxX; x += GRID_SPACING_M) {
        candidates.push(new Vector2(x, y));
      }
    }
    const occupied = [...this.charges, ...this.sensors].map((item) => item.positionProperty.value);
    let best = Vector2.ZERO;
    let bestClearance = -1;
    for (const candidate of candidates) {
      const position = this.settlePosition(candidate, KEYBOARD_DRAG_MARGIN, !isSensor && this.snapToGridProperty.value);
      const clearance = Math.min(...occupied.map((other) => other.distance(position)));
      if (clearance >= settings.PLACEMENT_CLEARANCE) {
        return position;
      }
      if (clearance > bestClearance) {
        best = position;
        bestClearance = clearance;
      }
    }
    return best;
  }

  /** Limits a move of the tape base so that both ends stay on the field together, keeping the tape's length. */
  public fitMeasuringTapeBase(proposedBase: Vector2): Vector2 {
    const field = this.fieldBoundsProperty.value;
    const offset = this.measuringTapeTipPositionProperty.value.minus(this.measuringTapeBasePositionProperty.value);
    const range = field.intersection(field.shifted(offset.negated()));
    const base = this.clearOfControls(range.closestPointTo(proposedBase));
    return range.closestPointTo(this.clearOfControls(base, 0, offset));
  }

  /** Moves a released tape off the control panel: the whole tape for its base, or just the tip. */
  public settleMeasuringTape(end: "base" | "tip"): void {
    const base = this.measuringTapeBasePositionProperty.value;
    const tip = this.measuringTapeTipPositionProperty.value;
    if (end === "tip") {
      const settledTip = this.clearOfControls(tip);
      if (!settledTip.equals(tip)) {
        this.measuringTapeTipPositionProperty.value = settledTip;
      }
      return;
    }
    const settledBase = this.fitMeasuringTapeBase(base);
    if (!settledBase.equals(base)) {
      this.measuringTapeBasePositionProperty.value = settledBase;
      this.measuringTapeTipPositionProperty.value = settledBase.plus(tip.minus(base));
    }
  }

  /** Brings items back into view after the field shrinks, without counting as a user edit. */
  public keepItemsInField(): void {
    const bounds = this.fieldBoundsProperty.value.eroded(KEYBOARD_DRAG_MARGIN);
    if (!bounds.isValid()) {
      return;
    }
    const constrain = (property: Vector2Property): void => {
      const settled = this.settlePosition(property.value);
      if (!settled.equals(property.value)) {
        property.value = settled;
      }
    };
    this.movingProgrammatically = true;
    try {
      for (const charge of this.charges) {
        constrain(charge.positionProperty);
      }
    } finally {
      this.movingProgrammatically = false;
    }
    for (const sensor of this.sensors) {
      constrain(sensor.positionProperty);
    }
    constrain(this.voltmeterPositionProperty);
    constrain(this.measuringTapeBasePositionProperty);
    constrain(this.measuringTapeTipPositionProperty);
  }

  /**
   * Snaps the measuring tape to minor grid lines, as Charges and Fields does when Snap to Grid is on
   * and the grid is visible.
   */
  public snapMeasuringTape(end: "both" | "tip" = "both"): void {
    if (!(this.snapToGridProperty.value && this.showGridProperty.value)) {
      return;
    }
    if (end === "both") {
      this.snapTapeEnd(this.measuringTapeBasePositionProperty);
    }
    this.snapTapeEnd(this.measuringTapeTipPositionProperty);
  }

  private snapTapeEnd(positionProperty: Vector2Property): void {
    const snapped = this.snapToMinorGrid(positionProperty.value);
    if (!snapped.equals(positionProperty.value)) {
      positionProperty.value = snapped;
    }
  }

  private snapToMinorGrid(point: Point): Vector2 {
    const spacing = GRID_SPACING_M / GRID_MINOR_LINES_PER_MAJOR;
    const bounds = this.fieldBoundsProperty.value;
    const snap = (value: number, min: number, max: number): number => {
      const rounded = roundSymmetric(roundSymmetric(value / spacing) * spacing * 1e6) / 1e6;
      return Math.max(min, Math.min(max, rounded));
    };
    return new Vector2(snap(point.x, bounds.minX, bounds.maxX), snap(point.y, bounds.minY, bounds.maxY));
  }

  /** Replace charges with a named example. Drawn lines are cleared because their seeds refer to the old arrangement. */
  public applyPreset(preset: Exclude<ChargePreset, "custom">): void {
    this.replaceCharges(preset);
  }

  private replaceCharges(preset: ChargePreset): void {
    this.movingProgrammatically = true;
    try {
      for (const charge of [...this.charges]) {
        this.removeCharge(charge);
      }
      this.seedPoints.length = 0;
      this.equipotentialSeeds.length = 0;
      if (preset !== "custom") {
        for (const charge of CHARGE_PRESETS[preset]) {
          this.addCharge(charge.q, charge);
        }
      }
      this.presetProperty.value = preset;
    } finally {
      this.movingProgrammatically = false;
    }
    this.notifyChanged();
  }

  public addSensor(point: Point): ElectricFieldSensor {
    const sensor = new ElectricFieldSensor(point);
    const notifySensorChanged = (): void => {
      this.sensorChangeCountProperty.value++;
    };
    sensor.positionProperty.lazyLink(notifySensorChanged);
    this.sensors.push(sensor);
    notifySensorChanged();
    return sensor;
  }

  public removeSensor(sensor: ElectricFieldSensor): void {
    this.sensors.remove(sensor);
    sensor.dispose();
    this.sensorChangeCountProperty.value++;
  }

  /** True when some visible charge is not cancelled by another at the same place. */
  public hasNetCharge(): boolean {
    return this.getSnapshot().length > 0;
  }

  /** Stores a seed only if the line it would draw exists; otherwise records and returns the reason. */
  private addLineSeed(seeds: Point[], point: Point, trace: typeof traceFieldLine): LineResult {
    const charges = this.getSnapshot();
    let refusal: LineRefusal | null = null;
    if (charges.length === 0) {
      refusal = "noNetCharge";
    } else if (this.isNearCharge(point)) {
      refusal = "onCharge";
    } else if (trace(charges, point, this.fieldBoundsProperty.value).length < 2) {
      refusal = "zeroField";
    }
    if (refusal) {
      this.lineRefusalProperty.value = refusal;
      return refusal;
    }
    seeds.push({ x: point.x, y: point.y });
    this.notifyChanged();
    return "added";
  }

  /** Adds a hand-drawn field line through a point, showing field lines so that the new one is visible. */
  public addSeed(point: Point): LineResult {
    const result = this.addLineSeed(this.seedPoints, point, traceFieldLine);
    if (result === "added") {
      this.showLinesProperty.value = true;
    }
    return result;
  }

  public clearSeeds(): void {
    this.seedPoints.length = 0;
    this.notifyChanged();
  }

  /** Records an equipotential through the voltmeter crosshair, where one can be drawn. */
  public addEquipotentialAtVoltmeter(): LineResult {
    return this.addLineSeed(this.equipotentialSeeds, this.voltmeterPositionProperty.value, traceEquipotential);
  }

  public clearEquipotentials(): void {
    this.equipotentialSeeds.length = 0;
    this.notifyChanged();
  }

  public reset(): void {
    this.replaceCharges(this.initialPreset);
    for (const sensor of [...this.sensors]) {
      this.removeSensor(sensor);
    }
    this.showVectorsProperty.reset();
    this.showLinesProperty.reset();
    this.showVoltageProperty.reset();
    this.showValuesProperty.reset();
    this.showGridProperty.reset();
    this.snapToGridProperty.reset();
    this.drawModeProperty.reset();
    this.automaticLinesProperty.reset();
    this.voltmeterActiveProperty.reset();
    this.voltmeterPositionProperty.reset();
    this.measuringTapeActiveProperty.reset();
    this.measuringTapeBasePositionProperty.reset();
    this.measuringTapeTipPositionProperty.reset();
    this.notifyChanged();
  }

  /** Net field sources; the individual draggable charges remain in the model. */
  public getSnapshot() {
    return combineCoincidentCharges(
      this.charges
        .filter((charge) => this.fieldBoundsProperty.value.containsPoint(charge.positionProperty.value))
        .map((charge) => ({
          q: charge.q,
          x: charge.positionProperty.value.x,
          y: charge.positionProperty.value.y,
        })),
    );
  }
  public isNearCharge(point: Point): boolean {
    return this.getSnapshot().some(
      (charge) =>
        Math.hypot(point.x - charge.x, point.y - charge.y) <
        CHARGE_RADIUS * EXPLORE_MODEL_SETTINGS.CHARGE_PICK_RADIUS_FACTOR,
    );
  }
  public step(_dt: number): void {
    /* Static electrostatics. */
  }
}
