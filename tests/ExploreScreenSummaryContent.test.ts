import { Vector2 } from "scenerystack/dot";
import { localeProperty } from "scenerystack/joist";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { ExploreModel } from "../src/explore/model/ExploreModel.js";
import { ExploreScreenSummaryContent } from "../src/explore/view/ExploreScreenSummaryContent.js";

const summaries: ExploreScreenSummaryContent[] = [];
const originalStrings = window.phet["chipper"].strings;

// The shared setup registers only English. Register the simulation's other locales for this suite
// so the framework's locale validation does not fall back to English on a language change.
beforeAll(() => {
  window.phet["chipper"].strings = { ...originalStrings, fr: {}, es: {} };
});

afterAll(() => {
  window.phet["chipper"].strings = originalStrings;
});

afterEach(() => {
  for (const summary of summaries) {
    summary.dispose();
  }
  summaries.length = 0;
  localeProperty.value = "en";
});

const createSummary = (model: ExploreModel): ExploreScreenSummaryContent => {
  const summary = new ExploreScreenSummaryContent(model);
  summaries.push(summary);
  return summary;
};

// PatternStringProperty surrounds interpolated numbers with Unicode direction markers.
const readDetails = (summary: ExploreScreenSummaryContent): string | undefined =>
  summary.getVoicingDetailsString()?.replace(/[\u202a\u202c]/g, "");

describe("live screen summary", () => {
  it("updates counts and descriptions when tools, overlays, and drawn lines change", () => {
    const model = new ExploreModel();
    const summary = createSummary(model);
    expect(readDetails(summary)).toContain("Charges: 2. Electric field sensors: 0.");
    model.addCharge(1, { x: 0, y: 1 });
    const sensor = model.addSensor({ x: 0, y: 1 });
    model.voltmeterActiveProperty.value = true;
    model.measuringTapeActiveProperty.value = true;
    model.showVoltageProperty.value = true;
    model.showValuesProperty.value = true;
    model.addSeed({ x: 0, y: 0 });
    model.addEquipotentialAtVoltmeter();
    expect(readDetails(summary)).toBe(
      "Charges: 3. Electric field sensors: 1. Sensor 1: No field reading inside a charge. " +
        "Voltmeter on the board, reading 16.3 V. Measuring tape on the board, reading 50.0 cm. " +
        "Voltage map shown. Numeric values shown. Drawn field lines: 1. Equipotential lines: 1.",
    );
    sensor.positionProperty.value = new Vector2(0, 0);
    expect(readDetails(summary)).toContain("Sensor 1: Field strength 12.0 V/m, direction 48.4°.");
    model.measuringTapeTipPositionProperty.value = new Vector2(1, 1.2);
    expect(readDetails(summary)).toContain("reading 100.0 cm.");
    model.reset();
    expect(readDetails(summary)).toBe(
      "Charges: 2. Electric field sensors: 0. Voltmeter in the toolbox. Measuring tape in the toolbox. " +
        "Voltage map hidden. Numeric values hidden. Drawn field lines: 0. Equipotential lines: 0.",
    );
  });

  it("rereads a sensor when a charge moves and says when the field is zero", () => {
    const model = new ExploreModel({}, { preset: "likePair" });
    const summary = createSummary(model);
    model.addSensor({ x: 0, y: 0 });
    expect(readDetails(summary)).toContain("Sensor 1: Field strength zero, no direction.");
    const charge = model.charges[0];
    if (!charge) {
      throw new Error("The preset must contain charges");
    }
    charge.positionProperty.value = new Vector2(-1, 0);
    // On screen, the charge's node reports the move.
    model.notifyChanged();
    expect(readDetails(summary)).toMatch(/Sensor 1: Field strength 4\.99 V\/m, direction 0\.0°\./);
  });

  it("changes language immediately and keeps subsequent state updates translated", () => {
    const model = new ExploreModel();
    const summary = createSummary(model);
    localeProperty.value = "fr";
    expect(readDetails(summary)).toContain("Capteurs de champ électrique : 0.");
    expect(readDetails(summary)).toContain("Le voltmètre est dans la boîte à outils.");
    model.voltmeterActiveProperty.value = true;
    model.showVoltageProperty.value = true;
    expect(readDetails(summary)).toContain("Le voltmètre est dans la zone du champ et indique 0.00 V.");
    expect(readDetails(summary)).toContain("La carte de tension est affichée.");
    localeProperty.value = "es";
    expect(readDetails(summary)).toContain("Cargas: 2. Sensores de campo eléctrico: 0.");
    expect(readDetails(summary)).toContain("El voltímetro está en el tablero y marca 0.00 V.");
    model.showValuesProperty.value = true;
    expect(readDetails(summary)).toContain("Los valores numéricos están visibles.");
  });
});
