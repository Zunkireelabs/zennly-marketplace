import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));
const findUnique = vi.fn();
vi.mock("@/lib/prisma", () => ({ prisma: { provider: { findUnique: (...a: unknown[]) => findUnique(...a) } } }));

import Go from "./page";

const run = (slug: string) => Go({ params: Promise.resolve({ slug }) });

beforeEach(() => findUnique.mockReset());

describe("/go/[slug]", () => {
  it("AC1: a linked bookX slug redirects to the studio's marketplace page", async () => {
    findUnique.mockResolvedValue({ slug: "sami-s-brow-and-lashes" });
    await expect(run("samis")).rejects.toThrow("REDIRECT:/providers/sami-s-brow-and-lashes");
    expect(findUnique).toHaveBeenCalledWith({ where: { engineProviderId: "samis" }, select: { slug: true } });
  });

  it("AC2: an unlinked slug is a not-found", async () => {
    findUnique.mockResolvedValue(null);
    await expect(run("khems-cleaning")).rejects.toThrow("NOT_FOUND");
  });

  it("AC3: an invalid slug is a not-found without touching the database", async () => {
    for (const bad of ["Bad_Slug!!", "a".repeat(65), "UPPER", ""]) {
      await expect(run(bad)).rejects.toThrow("NOT_FOUND");
    }
    expect(findUnique).not.toHaveBeenCalled();
  });
});
