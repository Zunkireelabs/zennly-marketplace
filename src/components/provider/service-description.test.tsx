import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ServiceDescription } from "./service-description";

describe("ServiceDescription", () => {
  it("renders the text on one line (truncate) and no toggle before it is measured as cut off", () => {
    const html = renderToStaticMarkup(<ServiceDescription text="A very long description" />);
    expect(html).toContain("A very long description");
    expect(html).toContain("truncate");
    expect(html).not.toContain("View more");
  });
  it("renders nothing for an empty description", () => {
    expect(renderToStaticMarkup(<ServiceDescription text="" />)).toBe("");
  });
});
