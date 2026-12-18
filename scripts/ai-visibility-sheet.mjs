// Writes docs/ai-visibility-measurements.csv from docs/ai-visibility-prompts.md: one row per prompt x engine, results blank.
// Re-test: run this, fill the blanks, save a copy named with the date. Never edit the prompts here, edit the .md.
import { readFileSync, writeFileSync } from "node:fs";
const engines = ["ChatGPT", "Gemini", "Perplexity", "Google"];
const rows = readFileSync("docs/ai-visibility-prompts.md", "utf8").split("\n")
  .map((l) => l.match(/^\| (.+?) \| (\/\S*) \|$/)).filter(Boolean).map((m) => [m[1], m[2]]);
const q = (v) => `"${String(v).replaceAll('"', '""')}"`;
const out = [["id", "prompt", "expected_page", "engine", "date_asked", "result (named/linked/absent)", "cited_url", "notes"].join(",")];
rows.forEach(([prompt, url], i) => engines.forEach((e) => out.push([i + 1, q(prompt), url, e, "", "", "", ""].join(","))));
writeFileSync("docs/ai-visibility-measurements.csv", out.join("\n") + "\n");
console.log(`${rows.length} prompts x ${engines.length} engines = ${rows.length * engines.length} rows`);
