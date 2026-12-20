import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { DoneStep } from "./done-step";

const flow = vi.hoisted(() => ({ value: {} as unknown }));
vi.mock("./flow", () => ({ useBookFlow: () => flow.value, useStoredBooked: () => null }));

const booked = { number: "T1", date: "2027-01-11", startTime: "18:30", serviceName: "Facial", amount: 100 };
const branch = { id: "b1", name: "Thamel", address: "Paryatan Marg 12, Thamel", mapsUrl: "https://share.google/abc" };
const render = (selectedBranch: unknown) => {
  flow.value = { provider: { slug: "s", name: "Studio", address: "Old studio page address" }, engine: { selectedBranch, cancelCutoffHours: 24 }, booked };
  return renderToStaticMarkup(<DoneStep />);
};

// ZMKT-141: the booked screen shows the booked branch as bookX has it.
test("shows the booked branch's bookX address, its Map link, and the email line", () => {
  const html = render(branch);
  expect(html).toContain("Paryatan Marg 12, Thamel");
  expect(html).toContain('href="https://share.google/abc"');
  expect(html).toContain("Get directions");
  expect(html).toContain("A confirmation is on its way to your email.");
  expect(html).not.toContain("Old studio page address");
});

test("no Map link: Get directions is the name + address search", () => {
  expect(render({ ...branch, mapsUrl: null })).toContain("https://www.google.com/maps/search/?api=1&amp;query=Studio%2C%20Paryatan%20Marg");
});

test("no address but a valid Map link: the branch name, and Get directions to that link", () => {
  const html = render({ ...branch, address: null });
  expect(html).toContain("Thamel");
  expect(html).not.toContain("Paryatan");
  expect(html).toContain('href="https://share.google/abc"');
  expect(html).toContain("Get directions");
});

test.each([[null], ["javascript:alert(1)"]])("no address and no usable Map link (%s): just the branch name, no directions link", (mapsUrl) => {
  const html = render({ ...branch, address: null, mapsUrl });
  expect(html).toContain("Thamel");
  expect(html).not.toContain("Get directions");
});
