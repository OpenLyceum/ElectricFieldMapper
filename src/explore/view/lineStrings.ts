import type { TReadOnlyProperty } from "scenerystack/axon";
import { StringManager } from "../../i18n/StringManager.js";
import type { LineRefusal } from "../model/ExploreModel.js";

/** The explanation shown and announced when a field line or equipotential cannot be drawn. */
export function lineRefusalStringProperty(refusal: LineRefusal): TReadOnlyProperty<string> {
  const refusals = StringManager.getInstance().getUiStrings().lineRefusals;
  return {
    noNetCharge: refusals.noNetChargeStringProperty,
    onCharge: refusals.onChargeStringProperty,
    zeroField: refusals.zeroFieldStringProperty,
  }[refusal];
}
