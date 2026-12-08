# Zennly architecture map

One diagram of the whole system: the zennly.io marketplace, the bookX back office, and how they connect.
Open the CURRENT file in any browser. It is a single self-contained HTML file and works offline.

**CURRENT: v1 (2026-12-08, main @ 73dfb59)**: [zennly-architecture-v1.html](zennly-architecture-v1.html)

## Versions

| Version | Date | Describes | What changed |
|---|---|---|---|
| v1 | 2026-12-08 | marketplace main @ 73dfb59, bookX origin/main @ b90220cc | First map: both systems, who owns which data, every marketplace → bookX call, key journeys, facts, unverified list. |

## The rule

**A PR that changes a data flow, an external service or a database also adds a new `vN` file and moves CURRENT.**

1. Copy the current file to `zennly-architecture-vN.html` and make the changes in the new file.
2. Set its top label to `vN · CURRENT · as of <date> · main @ <sha>`.
3. In the old file, change **only** the top label, to `SUPERSEDED by vN`.
4. Add a row to the table above and move the CURRENT line.

Old versions are never edited (apart from that label) or deleted.

Evidence rules: every box names its source file. Anything not proven from code goes in a grey "unverified" box.
Never put values of secrets, keys, emails or phone numbers in these files: names only.

## Next

v2: the bookX Supabase project moves to the Mumbai region on 15 Dec.
