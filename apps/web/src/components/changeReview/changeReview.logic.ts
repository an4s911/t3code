import type {
  ChangeReview,
  ChangeReviewChange,
  ChangeReviewFile,
  ChangeReviewPart,
} from "@t3tools/contracts";

export interface ChangeReviewSession {
  readonly viewed: ReadonlyArray<string>;
  /** Change id → the reviewer's comment. */
  readonly comments: Readonly<Record<string, string>>;
  /** Change id → what the reviewer wants changed. */
  readonly requests: Readonly<Record<string, string>>;
  readonly note: string;
  readonly showMinor: boolean;
  /** A change id, or `finish` for the summary page. */
  readonly position: string | null;
  readonly outcome: { readonly kind: "approved" | "requested"; readonly at: string } | null;
}

export const EMPTY_CHANGE_REVIEW_SESSION: ChangeReviewSession = {
  viewed: [],
  comments: {},
  requests: {},
  note: "",
  showMinor: false,
  position: null,
  outcome: null,
};

export const FINISH_POSITION = "finish";

/** The changes the progress bar walks: minor ones only when the reviewer asked for them. */
export function shownChanges(review: ChangeReview, showMinor: boolean) {
  return showMinor ? review.changes : review.changes.filter((change) => change.kind !== "minor");
}

export function minorChanges(review: ChangeReview) {
  return review.changes.filter((change) => change.kind === "minor");
}

/** Where the reviewer is: the saved change if it is still shown, else the first one. */
export function currentPosition(review: ChangeReview, session: ChangeReviewSession) {
  const changes = shownChanges(review, session.showMinor);
  if (session.position === FINISH_POSITION || changes.length === 0) return FINISH_POSITION;
  return changes.some((change) => change.id === session.position)
    ? (session.position as string)
    : (changes[0]?.id ?? FINISH_POSITION);
}

export function reviewTotals(files: ReadonlyArray<ChangeReviewFile>) {
  return files.reduce(
    (totals, file) => ({
      files: totals.files + 1,
      additions: totals.additions + file.additions,
      deletions: totals.deletions + file.deletions,
    }),
    { files: 0, additions: 0, deletions: 0 },
  );
}

export interface ChangeReviewCodeBlock {
  readonly file: ChangeReviewFile;
  readonly hunks: ChangeReviewFile["hunks"];
  readonly additions: number;
  readonly deletions: number;
}

/** A part's hunks grouped by file, in diff order. */
export function partCodeBlocks(
  files: ReadonlyArray<ChangeReviewFile>,
  part: ChangeReviewPart,
): Array<ChangeReviewCodeBlock> {
  const wanted = new Set(part.hunkIds);
  return files.flatMap((file) => {
    const hunks = file.hunks.filter((hunk) => wanted.has(hunk.id));
    // A file with no hunks (binary, rename only) is named by the part's title instead.
    const named = file.hunks.length === 0 && part.title === file.path;
    if (hunks.length === 0 && !named) return [];
    return [
      {
        file,
        hunks,
        additions: hunks.reduce((sum, hunk) => sum + hunk.additions, 0),
        deletions: hunks.reduce((sum, hunk) => sum + hunk.deletions, 0),
      },
    ];
  });
}

/** The files a change touches, for the message to the agent. */
function changeFilePaths(review: ChangeReview, change: ChangeReviewChange) {
  const ids = new Set(change.parts.flatMap((part) => part.hunkIds));
  const paths = review.files
    .filter((file) => file.hunks.some((hunk) => ids.has(hunk.id)))
    .map((file) => file.path);
  if (paths.length > 0) return paths;
  // Hunkless file changes are titled by their path.
  return change.parts
    .map((part) => part.title)
    .filter((title) => review.files.some((file) => file.path === title));
}

export function hasFeedback(session: ChangeReviewSession) {
  return (
    Object.values(session.requests).some((text) => text.trim().length > 0) ||
    Object.values(session.comments).some((text) => text.trim().length > 0) ||
    session.note.trim().length > 0
  );
}

/**
 * The follow-up message "Request changes" sends to the thread's agent. It stays English: it is
 * a prompt for the agent, not UI copy.
 */
export function buildChangeRequestMessage(review: ChangeReview, session: ChangeReviewSession) {
  const numberOf = new Map(review.changes.map((change, index) => [change.id, index + 1]));
  const describe = (change: ChangeReviewChange) => {
    const paths = changeFilePaths(review, change);
    return [
      `### Change ${numberOf.get(change.id)}: ${change.title}`,
      ...(paths.length === 0 ? [] : [`Files: ${paths.join(", ")}`]),
    ];
  };
  const requested = review.changes.filter(
    (change) => (session.requests[change.id] ?? "").trim().length > 0,
  );
  const commented = review.changes.filter(
    (change) => (session.comments[change.id] ?? "").trim().length > 0,
  );
  const note = session.note.trim();
  const lines = [
    "I reviewed the changes you made in this thread. Please update them as described below.",
    "",
  ];
  if (requested.length > 0) {
    lines.push("## Changes to make", "");
    for (const change of requested) {
      lines.push(...describe(change), `Requested: ${session.requests[change.id]?.trim()}`);
      const comment = session.comments[change.id]?.trim();
      if (comment) lines.push(`Comment: ${comment}`);
      lines.push("");
    }
  }
  const commentOnly = commented.filter((change) => !requested.includes(change));
  if (commentOnly.length > 0) {
    lines.push("## Comments", "Act on these only where they point to a real problem.", "");
    for (const change of commentOnly) {
      lines.push(...describe(change), `Comment: ${session.comments[change.id]?.trim()}`, "");
    }
  }
  if (note.length > 0) lines.push("## Overall note", note, "");
  lines.push(
    "Keep every other change as it is. When you are done, list what you changed for each item above.",
  );
  return lines.join("\n");
}
