import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { seedProviders } from "@/lib/providers-seed";
import { Overview } from "./sections";

// Save/Share needs the auth and router providers; it isn't what this test is about.
vi.mock("./hero-actions", () => ({ SaveShare: () => null }));

const withTags = seedProviders.find((p) => p.greatFor.length > 0)!;

describe("Overview 'Great for' row", () => {
  it("shows the label and every tag when the studio has tags", () => {
    const html = renderToStaticMarkup(<Overview provider={withTags} />);
    expect(html).toContain("Great for");
    for (const tag of withTags.greatFor) expect(html).toContain(tag);
  });
  it("hides the row, label included, when greatFor is empty", () => {
    const html = renderToStaticMarkup(<Overview provider={{ ...withTags, greatFor: [] }} />);
    expect(html).not.toContain("Great for");
  });
});
