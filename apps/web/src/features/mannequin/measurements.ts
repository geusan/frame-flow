import type { CharacterProfile } from "@/lib/api";

export const sections = ["chest_cm", "underbust_cm", "waist_cm", "hip_cm"] as const;
export type Section = typeof sections[number];
export type Length = "height_cm" | "shoulder_cm" | Section;
export type Dimensions = Record<Length, number> & { weight_kg?: number };
export type BodyInput = Partial<Pick<CharacterProfile, Length | "weight_kg">>;

// Design limits of this fixed-topology standing form, expressed as fractions
// of height. They do not constrain what a character can store in its profile.
const ranges = {
  shoulder_cm: [.16, .31], chest_cm: [.35, .85], underbust_cm: [.32, .78],
  waist_cm: [.28, .85], hip_cm: [.36, .88],
} as const;

export function fitDimensions(input: BodyInput): { dimensions: Dimensions; invalid: (keyof Dimensions)[] } {
  const height = input.height_cm ?? 170;
  const chest = input.chest_cm ?? height * .53;
  const dimensions: Dimensions = {
    height_cm: height,
    shoulder_cm: input.shoulder_cm ?? height * .23,
    chest_cm: chest,
    underbust_cm: input.underbust_cm ?? Math.max(height * .33, chest * .89),
    waist_cm: input.waist_cm ?? height * .43,
    hip_cm: input.hip_cm ?? height * .56,
    weight_kg: input.weight_kg ?? undefined,
  };
  const invalid: (keyof Dimensions)[] = [];
  if (!Number.isFinite(height) || height < 30 || height > 300) invalid.push("height_cm");
  if (input.weight_kg != null && (!Number.isFinite(input.weight_kg) || input.weight_kg <= 0 || input.weight_kg > 9999)) invalid.push("weight_kg");
  for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const [min, max] = ranges[key];
    const ratio = dimensions[key] / height;
    if (!(ratio >= min && ratio <= max)) invalid.push(key);
  }
  return { dimensions, invalid };
}

export function supportedRange(key: keyof Dimensions, height: number) {
  if (key === "height_cm") return [30, 300];
  if (key === "weight_kg") return undefined;
  const [min, max] = ranges[key];
  return [Math.ceil(min * height * 10) / 10, Math.floor(max * height * 10) / 10];
}
