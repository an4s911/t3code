import { describe, expect, it } from "vite-plus/test";

import { fallbackChanges, normalizeModelChanges, parseReviewDiff } from "./changeReviewDiff.ts";

const patch = [
  "diff --git a/src/price.ts b/src/price.ts",
  "index 111..222 100644",
  "--- a/src/price.ts",
  "+++ b/src/price.ts",
  "@@ -1,3 +1,3 @@",
  " export function priceFor(plan) {",
  "-  return plan.monthly",
  "+  return plan.monthly * 10",
  " }",
  "@@ -20,2 +20,3 @@ export const x = 1",
  " const a = 1",
  "+const b = 2",
  "diff --git a/src/Pricing.tsx b/src/Pricing.tsx",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/src/Pricing.tsx",
  "@@ -0,0 +1 @@",
  "+export const Pricing = () => null",
  "diff --git a/logo.png b/logo.png",
  "Binary files a/logo.png and b/logo.png differ",
  "",
].join("\n");

describe("parseReviewDiff", () => {
  it("splits files and numbers hunks in diff order", () => {
    const { files, truncated } = parseReviewDiff({
      diff: patch,
      repositories: [
        {
          name: "lib",
          repositoryPath: "/repo/lib",
          relativePath: "lib",
          diff: [
            "diff --git a/a.ts b/b.ts",
            "similarity index 90%",
            "rename from a.ts",
            "rename to b.ts",
            "--- a/a.ts",
            "+++ b/b.ts",
            "@@ -1 +1 @@",
            "-old",
            "+new",
          ].join("\n"),
        },
      ],
    });
    expect(truncated).toBe(false);
    expect(
      files.map((file) => ({
        path: file.path,
        previousPath: file.previousPath,
        status: file.status,
        binary: file.binary,
        counts: [file.additions, file.deletions],
        hunks: file.hunks.map((hunk) => hunk.id),
      })),
    ).toEqual([
      {
        path: "src/price.ts",
        previousPath: undefined,
        status: "modified",
        binary: undefined,
        counts: [2, 1],
        hunks: ["h1", "h2"],
      },
      {
        path: "src/Pricing.tsx",
        previousPath: undefined,
        status: "added",
        binary: undefined,
        counts: [1, 0],
        hunks: ["h3"],
      },
      {
        path: "logo.png",
        previousPath: undefined,
        status: "modified",
        binary: true,
        counts: [0, 0],
        hunks: [],
      },
      {
        path: "lib/b.ts",
        previousPath: "lib/a.ts",
        status: "renamed",
        binary: undefined,
        counts: [1, 1],
        hunks: ["h4"],
      },
    ]);
    expect(files[0]?.hunks[0]?.lines).toBe(
      " export function priceFor(plan) {\n-  return plan.monthly\n+  return plan.monthly * 10\n }",
    );
  });
});

describe("normalizeModelChanges", () => {
  const { files } = parseReviewDiff({ diff: patch });

  it("keeps the model's grouping and shows every hunk it skipped", () => {
    const changes = normalizeModelChanges(
      {
        title: "Yearly prices",
        changes: [
          {
            kind: "minor",
            secondaryKind: null,
            title: "Tidied a constant",
            why: "",
            details: [],
            parts: [{ title: "", before: "", after: "", example: null, hunks: ["h2"] }],
          },
          {
            kind: "logic",
            secondaryKind: "logic",
            title: "Added yearly prices",
            why: "So customers can pay yearly.",
            details: [" Monthly prices are unchanged. ", ""],
            parts: [
              {
                title: "Every plan has a yearly price",
                before: "One monthly price.",
                after: "A yearly price too.",
                example: "Team: $240 a year",
                hunks: ["[h1]", "h2", "h99"],
              },
            ],
          },
          {
            kind: "visual",
            secondaryKind: null,
            title: "Nothing real",
            why: "",
            details: [],
            parts: [{ title: "Ghost", before: "", after: "", example: null, hunks: ["h42"] }],
          },
        ],
      },
      files,
    );
    expect(
      changes.map((change) => ({
        kind: change.kind,
        secondaryKind: change.secondaryKind,
        title: change.title,
        details: change.details,
        hunks: change.parts.flatMap((part) => part.hunkIds),
      })),
    ).toEqual([
      {
        kind: "logic",
        secondaryKind: undefined,
        title: "Added yearly prices",
        details: ["Monthly prices are unchanged."],
        hunks: ["h1"],
      },
      {
        kind: "visual",
        secondaryKind: "logic",
        title: "Added Pricing.tsx",
        details: [],
        hunks: ["h3"],
      },
      {
        kind: "visual",
        secondaryKind: undefined,
        title: "Updated logo.png",
        details: [],
        hunks: [],
      },
      {
        kind: "minor",
        secondaryKind: undefined,
        title: "Tidied a constant",
        details: [],
        hunks: ["h2"],
      },
    ]);
  });

  it("returns nothing when no change is usable, so the caller falls back", () => {
    expect(normalizeModelChanges({ title: "", changes: [] }, files)).toEqual([]);
  });
});

describe("fallbackChanges", () => {
  it("makes one change per file with minor files last", () => {
    const { files } = parseReviewDiff({ diff: patch });
    expect(fallbackChanges(files).map((change) => [change.kind, change.title])).toEqual([
      ["logic", "Updated price.ts"],
      ["visual", "Added Pricing.tsx"],
      ["visual", "Updated logo.png"],
    ]);
  });
});
