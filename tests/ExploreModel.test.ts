import { Bounds2, Vector2 } from "scenerystack/dot";
import { describe, expect, it } from "vitest";
import { ExploreModel } from "../src/explore/model/ExploreModel.js";

describe("ExploreModel tools", () => {
  it("adds and removes any number of electric field sensors", () => {
    const model = new ExploreModel();
    const a = model.addSensor({ x: 0, y: 1 });
    model.addSensor({ x: 1, y: 1 });
    expect(model.sensors.length).toBe(2);
    model.removeSensor(a);
    expect(model.sensors.length).toBe(1);
  });

  it("plots equipotentials only from outside a charge disk", () => {
    const model = new ExploreModel();
    model.voltmeterPositionProperty.value =
      model.charges[0]?.positionProperty.value.copy() ?? model.voltmeterPositionProperty.value;
    model.addEquipotentialAtVoltmeter();
    expect(model.equipotentialSeeds).toHaveLength(0);
    model.voltmeterPositionProperty.reset();
    model.addEquipotentialAtVoltmeter();
    expect(model.equipotentialSeeds).toHaveLength(1);
    model.clearEquipotentials();
    expect(model.equipotentialSeeds).toHaveLength(0);
  });

  it("reset puts sensors and the voltmeter away and hides the voltage map", () => {
    const model = new ExploreModel();
    model.addSensor({ x: 0, y: 1 });
    model.voltmeterActiveProperty.value = true;
    model.measuringTapeActiveProperty.value = true;
    model.measuringTapeBasePositionProperty.value = new Vector2(1, 1);
    model.showVoltageProperty.value = true;
    model.showValuesProperty.value = true;
    model.addEquipotentialAtVoltmeter();
    model.reset();
    expect(model.sensors.length).toBe(0);
    expect(model.voltmeterActiveProperty.value).toBe(false);
    expect(model.measuringTapeActiveProperty.value).toBe(false);
    expect(model.measuringTapeBasePositionProperty.value.x).toBe(0);
    expect(model.measuringTapeBasePositionProperty.value.y).toBeCloseTo(1.2);
    expect(model.showVoltageProperty.value).toBe(false);
    expect(model.showValuesProperty.value).toBe(false);
    expect(model.equipotentialSeeds).toHaveLength(0);
    expect(model.charges.length).toBe(2);
  });

  it("cancels charges snapped to the same grid point and restores their fields when separated", () => {
    const model = new ExploreModel();
    for (const charge of [...model.charges]) {
      model.removeCharge(charge);
    }
    const positive = model.addCharge(1, { x: 0.48, y: -0.48 });
    const negative = model.addCharge(-1, { x: 0.52, y: -0.52 });
    expect(model.getSnapshot()).toHaveLength(2);
    model.snapToGridProperty.value = true;
    expect(positive.positionProperty.value.equals(negative.positionProperty.value)).toBe(true);
    expect(model.charges).toHaveLength(2);
    expect(model.getSnapshot()).toEqual([]);
    expect(model.isNearCharge({ x: 0.5, y: -0.5 })).toBe(false);

    negative.positionProperty.value = new Vector2(1, -0.5);
    expect(model.getSnapshot()).toEqual([
      { x: 0.5, y: -0.5, q: 1 },
      { x: 1, y: -0.5, q: -1 },
    ]);
    expect(model.isNearCharge({ x: 0.5, y: -0.5 })).toBe(true);
  });

  it("keeps snapped edge positions on grid points when visible bounds are between grid lines", () => {
    const model = new ExploreModel();
    model.fieldBoundsProperty.value = new Bounds2(-4.13, -3.27, 5.42, 3.19);
    expect(model.snapPosition({ x: -4, y: -3 })).toEqual(new Vector2(-3.5, -2.5));
    expect(model.snapPosition({ x: 5.3, y: 3.1 })).toEqual(new Vector2(4.5, 2.5));
    // Charges can still follow the pointer outside the field to reach the toolbox.
    expect(model.snapPosition({ x: -5, y: 4 })).toEqual(new Vector2(-5, 4));
  });

  it("snaps the measuring tape to minor grid lines only while the grid is shown", () => {
    const model = new ExploreModel();
    model.measuringTapeBasePositionProperty.value = new Vector2(0.13, 0.17);
    model.measuringTapeTipPositionProperty.value = new Vector2(0.44, 0.17);
    model.showGridProperty.value = false;
    model.snapToGridProperty.value = true;
    expect(model.measuringTapeBasePositionProperty.value.x).toBeCloseTo(0.13);
    model.showGridProperty.value = true;
    model.snapMeasuringTape();
    expect(model.measuringTapeBasePositionProperty.value.x).toBeCloseTo(0.1);
    expect(model.measuringTapeBasePositionProperty.value.y).toBeCloseTo(0.2);
    expect(model.measuringTapeTipPositionProperty.value.x).toBeCloseTo(0.4);
  });
});

/** A window like the default one, with the control panel covering its right side. */
const layOut = (model: ExploreModel): void => {
  model.fieldBoundsProperty.value = new Bounds2(-4.4, -3.4, 7.9, 4);
  model.controlsBoundsProperty.value = new Bounds2(4.5, -3.3, 7.7, 3.9);
};

const smallestSeparation = (model: ExploreModel): number => {
  const positions = [...model.charges, ...model.sensors].map((item) => item.positionProperty.value);
  return Math.min(...positions.flatMap((a, i) => positions.slice(i + 1).map((b) => a.distance(b))));
};

describe("placing items from the keyboard", () => {
  for (const snap of [false, true]) {
    it(`never stacks charges or sensors with snapping ${snap ? "on" : "off"}`, () => {
      const model = new ExploreModel({}, { preset: "custom", snapToGrid: snap });
      layOut(model);
      for (let i = 0; i < 40; i++) {
        model.addCharge(i % 2 === 0 ? 1 : -1, model.findOpenPosition("charge"));
        if (i % 4 === 0) {
          model.addSensor(model.findOpenPosition("sensor"));
        }
      }
      expect(model.getSnapshot()).toHaveLength(40);
      expect(smallestSeparation(model)).toBeGreaterThanOrEqual(0.3);
    });

    it(`stays clear after add, remove, add with snapping ${snap ? "on" : "off"}`, () => {
      const model = new ExploreModel({}, { snapToGrid: snap });
      layOut(model);
      const original = model.charges[0];
      model.addCharge(1, model.findOpenPosition("charge"));
      if (original) {
        model.removeCharge(original);
      }
      model.addCharge(-1, model.findOpenPosition("charge"));
      expect(model.getSnapshot()).toHaveLength(3);
      expect(smallestSeparation(model)).toBeGreaterThanOrEqual(0.3);
    });
  }
});

describe("requesting lines", () => {
  it("refuses a line on a charge, at a field zero, and without net charge", () => {
    const model = new ExploreModel({}, { preset: "likePair" });
    model.voltmeterPositionProperty.value = new Vector2(-1.5, 0);
    expect(model.addEquipotentialAtVoltmeter()).toBe("onCharge");
    expect(model.addSeed({ x: -1.5, y: 0 })).toBe("onCharge");
    expect(model.lineRefusalProperty.value).toBe("onCharge");
    model.voltmeterPositionProperty.value = new Vector2(0, 0);
    expect(model.lineRefusalProperty.value).toBeNull();
    expect(model.addEquipotentialAtVoltmeter()).toBe("zeroField");
    expect(model.addSeed({ x: 0, y: 0 })).toBe("zeroField");
    for (const charge of [...model.charges]) {
      model.removeCharge(charge);
    }
    expect(model.hasNetCharge()).toBe(false);
    expect(model.addEquipotentialAtVoltmeter()).toBe("noNetCharge");
    expect(model.addSeed({ x: 1, y: 1 })).toBe("noNetCharge");
    expect(model.seedPoints).toHaveLength(0);
    expect(model.equipotentialSeeds).toHaveLength(0);
  });

  it("shows field lines when one is drawn", () => {
    const model = new ExploreModel({}, { showLines: false });
    expect(model.addSeed({ x: 0, y: 1 })).toBe("added");
    expect(model.showLinesProperty.value).toBe(true);
  });
});

describe("the control panel", () => {
  it("keeps released items beside it, on the grid when snapping", () => {
    const model = new ExploreModel();
    layOut(model);
    expect(model.settlePosition(new Vector2(6, 1)).x).toBeCloseTo(4.32);
    expect(model.settlePosition(new Vector2(6, 1), undefined, true)).toEqual(new Vector2(4, 1));
    expect(model.settlePosition(new Vector2(4.4, 1), undefined, true)).toEqual(new Vector2(4, 1));
    expect(model.settlePosition(new Vector2(1, 1))).toEqual(new Vector2(1, 1));
    const charge = model.addCharge(1, { x: 4.3, y: 1 });
    model.snapToGridProperty.value = true;
    expect(charge.positionProperty.value).toEqual(new Vector2(4, 1));
  });

  it("lets items rest below it in a tall window", () => {
    const model = new ExploreModel();
    layOut(model);
    model.fieldBoundsProperty.value = new Bounds2(-4.4, -3.4, 7.9, 8);
    expect(model.settlePosition(new Vector2(6, 6))).toEqual(new Vector2(6, 6));
    expect(model.settlePosition(new Vector2(6, 3.8)).y).toBeCloseTo(4.08);
  });

  it("keeps the tape length when its base is pushed against any edge", () => {
    const model = new ExploreModel();
    layOut(model);
    const base = model.measuringTapeBasePositionProperty;
    const tip = model.measuringTapeTipPositionProperty;
    const offset = tip.value.minus(base.value);
    for (const target of [new Vector2(-9, 1), new Vector2(9, 1), new Vector2(0, -9), new Vector2(0, 9)]) {
      const fitted = model.fitMeasuringTapeBase(target);
      const field = model.fieldBoundsProperty.value;
      expect(field.containsPoint(fitted)).toBe(true);
      expect(field.containsPoint(fitted.plus(offset))).toBe(true);
    }
    expect(model.fitMeasuringTapeBase(new Vector2(9, 1)).x).toBeCloseTo(3.82);
  });
});
