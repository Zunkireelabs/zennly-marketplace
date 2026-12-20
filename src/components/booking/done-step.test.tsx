import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { studioBranches } from "@/lib/studio-branches";
import { DoneStep } from "./done-step";

const flow = vi.hoisted(() => ({ value: {} as unknown }));
vi.mock("./flow", () => ({ useBookFlow: () => flow.value, useStoredBooked: () => null }));

const booked = { number: "T1", date: "2027-01-11", startTime: "18:30", serviceName: "Facial", amount: 100 };
const render = (slug: string, branches: { id: string; name: string; address: string }[], selected: number) => {
  flow.value = {
    provider: { slug, name: "Studio", address: "Studio page address 44600" },
    engine: { branches, selectedBranch: branches[selected], cancelCutoffHours: 24 },
    booked,
  };
  return renderToStaticMarkup(<DoneStep />);
};

test("each Nuad outlet shows its own address and Maps listing", () => {
  const outlets = studioBranches["nuad-thai-spa"];
  const branches = outlets.map((o) => ({ id: o.id!, name: o.name, address: "from engine" }));
  outlets.forEach((o, i) => {
    const html = render("nuad-thai-spa", branches, i);
    expect(html).toContain(o.address.replaceAll("'", "&#x27;"));
    expect(html).toContain(`href="${o.googleUrl}"`);
  });
});

test("Sami's shows the Panipokhari address and its own map pin", () => {
  const html = render("sami-s-brow-and-lashes", [{ id: "s", name: "Lazimpat", address: "Lazimpat" }], 0);
  expect(html).toContain("Panipokhari, Lazimpat, Kathmandu 44600, Nepal");
  expect(html).toContain(`href="${studioBranches["sami-s-brow-and-lashes"][0].googleUrl}"`);
});

test("a studio with no outlet entry shows its studio page address", () => {
  const html = render("other", [{ id: "s", name: "Main", address: "Main" }], 0);
  expect(html).toContain("Studio page address 44600");
});
