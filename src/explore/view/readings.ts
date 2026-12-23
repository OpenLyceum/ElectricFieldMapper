import { toFixed, type Vector2 } from "scenerystack/dot";
import { StringUtils } from "scenerystack/phetcommon";
import { FORMAT_READOUT_SETTINGS } from "../../ElectricFieldMapperConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { ExploreModel } from "../model/ExploreModel.js";
import { electricField, electricPotential, type Point } from "../model/FieldPhysics.js";
import { formatDirection, formatSignificant } from "./formatReadout.js";

export type FieldReading = {
  field: Point;
  /** Field strength in V/m; exactly 0 at a field zero and not finite inside a charge disk. */
  magnitude: number;
  strengthText: string;
  /** Empty at a field zero, where the field has no direction. */
  directionText: string;
  /** The same reading in words, in the current language. */
  description: string;
};

/** The electric field at a sensor, as drawn beside it and as described to screen readers. */
export function readField(model: ExploreModel, position: Vector2): FieldReading {
  const responses = StringManager.getInstance().getExploreA11yStrings().responses;
  const field = electricField(model.getSnapshot(), position);
  const magnitude = Math.hypot(field.x, field.y);
  if (!Number.isFinite(magnitude)) {
    // Inside a charge disk the point-charge field is undefined.
    return {
      field,
      magnitude,
      strengthText: "–",
      directionText: "–",
      description: responses.fieldSensorOnChargeStringProperty.value,
    };
  }
  if (magnitude < FORMAT_READOUT_SETTINGS.ZERO_FIELD_MAGNITUDE) {
    return {
      field,
      magnitude: 0,
      strengthText: `${formatSignificant(0)} V/m`,
      directionText: "",
      description: responses.fieldSensorZeroStringProperty.value,
    };
  }
  const strengthText = `${formatSignificant(magnitude)} V/m`;
  const directionText = formatDirection(field);
  return {
    field,
    magnitude,
    strengthText,
    directionText,
    description: StringUtils.fillIn(responses.fieldSensorReadingStringProperty.value, {
      strength: strengthText,
      direction: directionText,
    }),
  };
}

/** The voltmeter readout, for example "12.3 V". */
export function readVoltmeter(model: ExploreModel): string {
  return `${formatSignificant(electricPotential(model.getSnapshot(), model.voltmeterPositionProperty.value))} V`;
}

/** The measuring tape readout in centimetres, matching the number drawn on the tape. */
export function readMeasuringTape(model: ExploreModel): string {
  const metres = model.measuringTapeBasePositionProperty.value.distance(model.measuringTapeTipPositionProperty.value);
  return `${toFixed(100 * metres, 1)} ${StringManager.getInstance().getUiStrings().centimeterUnitStringProperty.value}`;
}
