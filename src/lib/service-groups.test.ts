import { describe, expect, it } from "vitest";
import { withoutStudioName } from "./service-groups";

describe("ZMKT-200: a service name without the studio's own name", () => {
  it.each([
    ["Nuad Thai Spa Signature", "Massage", "Nuad Thai Spa", "Signature"],
    ["Nuad Thai Massage", "Massage", "Nuad Thai Spa", "Thai Massage"],
    ["Facial by Nuad - 60 min", "Facial", "Nuad Thai Spa", "Facial - 60 min"],
    ["Samis Lash Lift", "Lashes", "Sami's Brow and Lashes", "Lash Lift"],
    ["Brow Lamination", "Brow Services", "Brow Bar", "Brow Lamination"],
    ["Nuad 60 min", "Massage", "Nuad Thai Spa", "Nuad 60 min"],
    ["Head Massage", "Massage", "Nuad Thai Spa", "Head Massage"],
  ])("%s (%s) at %s → %s", (name, category, studio, out) => {
    expect(withoutStudioName(name, category, studio)).toBe(out);
  });
});
