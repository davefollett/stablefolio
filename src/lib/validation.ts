import type { HeightUnit } from "@/db/schema/core.ts";

/**
 * Validates horse height values by unit.
 * - `hh` (hands high): 1 hand = 4 inches, so valid fractional inches are .0, .1, .2, .3
 *   (4 inches rolls over to the next whole hand, e.g. 16.3 -> 17.0).
 * - `cm`: standard metric range (50..250 cm).
 */
export function validateHorseHeight(
  value: number | null | undefined,
  unit: HeightUnit,
): string | null {
  if (value === null || value === undefined) return null;
  if (!Number.isFinite(value) || value <= 0) {
    return "Height must be a positive number.";
  }

  if (unit === "hh") {
    const whole = Math.floor(value);
    if (whole < 4 || whole > 24) {
      return "Height in hands (hh) must be between 4.0 and 24.3.";
    }
    const normalized = Number(value.toFixed(4)).toString();
    const parts = normalized.split(".");
    const frac = parts[1] ?? "0";
    if (!["0", "1", "2", "3"].includes(frac)) {
      return "Height in hands (hh) only allows .0, .1, .2, or .3 (4 inches rolls over to the next hand).";
    }
    return null;
  }

  if (value < 50 || value > 250) {
    return "Height in cm must be between 50 and 250.";
  }
  return null;
}
