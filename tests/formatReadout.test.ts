import { describe, expect, it } from "vitest";
import { formatDirection } from "../src/explore/view/formatReadout.js";

// Model y points down, so a field pointing up the screen has a negative y component.
describe("formatDirection", () => {
  it("reads the four axis directions, including negative zero components", () => {
    expect(formatDirection({ x: 1, y: 0 })).toBe("0.0°");
    expect(formatDirection({ x: 1, y: -0 })).toBe("0.0°");
    expect(formatDirection({ x: 0, y: -1 })).toBe("90.0°");
    expect(formatDirection({ x: -1, y: 0 })).toBe("180.0°");
    expect(formatDirection({ x: -1, y: -0 })).toBe("180.0°");
    expect(formatDirection({ x: 0, y: 1 })).toBe("−90.0°");
  });

  it("rounds to 180 and 0 without a sign, and uses a true minus sign elsewhere", () => {
    expect(formatDirection({ x: -1, y: 1e-5 })).toBe("180.0°");
    expect(formatDirection({ x: -1, y: -1e-5 })).toBe("180.0°");
    expect(formatDirection({ x: 1, y: 1e-5 })).toBe("0.0°");
    expect(formatDirection({ x: 1, y: 1 })).toBe("−45.0°");
  });
});
