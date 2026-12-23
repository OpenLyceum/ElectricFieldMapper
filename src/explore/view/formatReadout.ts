import { toFixed } from "scenerystack/dot";
import { FORMAT_READOUT_SETTINGS } from "../../ElectricFieldMapperConstants.js";
import type { Point } from "../model/FieldPhysics.js";

/**
 * Formats a meter reading with about `digits` significant figures, as Charges and Fields does:
 * large readings drop decimals, small readings keep them.
 */
export function formatSignificant(value: number, digits: number = FORMAT_READOUT_SETTINGS.DEFAULT_DIGITS): string {
  if (Number.isNaN(value)) {
    return "–";
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? "∞" : "−∞";
  }
  const exponent = value === 0 ? 0 : Math.floor(Math.log10(Math.abs(value)));
  const decimals = Math.max(0, Math.min(digits, digits - 1 - exponent));
  return toFixed(value, decimals).replace("-", "−");
}

/**
 * Direction of a field vector in degrees, counterclockwise from +x with one decimal, in (−180, 180].
 * Model y points down like the view, so it is flipped to read as on paper.
 */
export function formatDirection(e: Point): string {
  const degrees = toFixed((Math.atan2(-e.y, e.x) * 180) / Math.PI, 1);
  if (degrees === "-180.0") {
    return "180.0°";
  }
  return `${degrees === "-0.0" ? "0.0" : degrees.replace("-", "−")}°`;
}
