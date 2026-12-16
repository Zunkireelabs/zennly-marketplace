import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { POSTS_DIR, postSchema } from "./posts";

describe("business blog posts", () => {
  const files = readdirSync(POSTS_DIR);

  it.each(files)("%s is a valid blog", (file) => {
    expect(file).toMatch(/^[a-z0-9-]+\.json$/);
    const result = postSchema.safeParse(JSON.parse(readFileSync(path.join(POSTS_DIR, file), "utf8")));
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it.each(['<script>x</script>', '<p style="color:red">x</p>', '<div>x</div>', '<a href="javascript:x">x</a>', '<p onclick="x()">x</p>'])(
    "rejects %s",
    (body) => expect(postSchema.shape.body.safeParse(body).success).toBe(false),
  );

  it("has no blogs left in the old Eleventy format", () => {
    const old = path.join(process.cwd(), "marketing", "src", "blog");
    let njk: string[] = [];
    try {
      njk = readdirSync(old).filter((f) => f.endsWith(".njk"));
    } catch {}
    expect(njk, "add blogs as JSON in src/content/business-blog/, see docs/adding-a-blog.md").toEqual([]);
  });
});
