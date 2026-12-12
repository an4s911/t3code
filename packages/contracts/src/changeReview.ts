import * as Schema from "effect/Schema";

import { NonNegativeInt, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";

/** Barmaja: a human review of what an agent changed in one thread, split into logical changes. */

export const ChangeReviewKind = Schema.Literals(["logic", "visual", "minor"]);
export type ChangeReviewKind = typeof ChangeReviewKind.Type;

export const ChangeReviewHunk = Schema.Struct({
  /** Stable within one review: `h<n>` in diff order. */
  id: TrimmedNonEmptyString,
  /** The `@@ -a,b +c,d @@` line. */
  header: Schema.String,
  /** The hunk's body lines as Git prints them, each starting with ` `, `+`, `-` or `\`. */
  lines: Schema.String,
  additions: NonNegativeInt,
  deletions: NonNegativeInt,
  /** The body was cut to keep the review small. */
  truncated: Schema.optionalKey(Schema.Boolean),
});
export type ChangeReviewHunk = typeof ChangeReviewHunk.Type;

export const ChangeReviewFile = Schema.Struct({
  path: TrimmedNonEmptyString,
  previousPath: Schema.optionalKey(TrimmedNonEmptyString),
  status: Schema.Literals(["added", "modified", "deleted", "renamed"]),
  additions: NonNegativeInt,
  deletions: NonNegativeInt,
  binary: Schema.optionalKey(Schema.Boolean),
  hunks: Schema.Array(ChangeReviewHunk),
});
export type ChangeReviewFile = typeof ChangeReviewFile.Type;

/** Reserved for screenshots; v1 never sets it. */
export const ChangeReviewImage = Schema.Struct({
  url: TrimmedNonEmptyString,
  alt: Schema.String,
});
export type ChangeReviewImage = typeof ChangeReviewImage.Type;

export const ChangeReviewPart = Schema.Struct({
  title: TrimmedNonEmptyString,
  before: Schema.String,
  after: Schema.String,
  example: Schema.optionalKey(Schema.String),
  hunkIds: Schema.Array(TrimmedNonEmptyString),
  beforeImage: Schema.optionalKey(ChangeReviewImage),
  afterImage: Schema.optionalKey(ChangeReviewImage),
});
export type ChangeReviewPart = typeof ChangeReviewPart.Type;

export const ChangeReviewChange = Schema.Struct({
  id: TrimmedNonEmptyString,
  kind: ChangeReviewKind,
  /** A logic change that also shows on screen, or the reverse. */
  secondaryKind: Schema.optionalKey(Schema.Literals(["logic", "visual"])),
  title: TrimmedNonEmptyString,
  why: Schema.String,
  details: Schema.Array(Schema.String),
  parts: Schema.Array(ChangeReviewPart),
});
export type ChangeReviewChange = typeof ChangeReviewChange.Type;

export const ChangeReview = Schema.Struct({
  threadId: ThreadId,
  toTurnCount: NonNegativeInt,
  /** Identifies the diff the review describes; a new diff gets a new review. */
  diffHash: TrimmedNonEmptyString,
  generatedAt: Schema.String,
  /** `fallback` when no model answer was usable; changes are then one per file. */
  source: Schema.Literals(["model", "fallback"]),
  fallbackReason: Schema.optionalKey(Schema.String),
  title: TrimmedNonEmptyString,
  files: Schema.Array(ChangeReviewFile),
  /** In story order. Minor changes are included with kind `minor`. */
  changes: Schema.Array(ChangeReviewChange),
  /** Some hunks were left out to keep the review small. */
  truncated: Schema.optionalKey(Schema.Boolean),
});
export type ChangeReview = typeof ChangeReview.Type;

export const ChangeReviewGetInput = Schema.Struct({
  threadId: ThreadId,
  /** Ignore a cached review for this diff and ask the model again. */
  regenerate: Schema.optionalKey(Schema.Boolean),
});
export type ChangeReviewGetInput = typeof ChangeReviewGetInput.Type;

export class ChangeReviewError extends Schema.TaggedError<ChangeReviewError>()(
  "ChangeReviewError",
  {
    message: TrimmedNonEmptyString,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

/** What the model returns; the server validates it against the diff before building a review. */
export const ChangeReviewModelOutput = Schema.Struct({
  title: Schema.String,
  changes: Schema.Array(
    Schema.Struct({
      kind: ChangeReviewKind,
      secondaryKind: Schema.NullOr(Schema.Literals(["logic", "visual"])),
      title: Schema.String,
      why: Schema.String,
      details: Schema.Array(Schema.String),
      parts: Schema.Array(
        Schema.Struct({
          title: Schema.String,
          before: Schema.String,
          after: Schema.String,
          example: Schema.NullOr(Schema.String),
          hunks: Schema.Array(Schema.String),
        }),
      ),
    }),
  ),
});
export type ChangeReviewModelOutput = typeof ChangeReviewModelOutput.Type;
