import {
  type ChangeReview,
  ChangeReviewError,
  type ChangeReviewGetInput,
  type ThreadId,
} from "@t3tools/contracts";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveChangeReviewModelSelection } from "@t3tools/shared/serverSettings";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as CheckpointDiffQuery from "../checkpointing/CheckpointDiffQuery.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import {
  buildChangeReviewPrompt,
  fallbackChanges,
  normalizeModelChanges,
  parseReviewDiff,
  reviewDiffMaterial,
} from "./changeReviewDiff.ts";

// Reviews are cheap to keep and costly to regenerate; a restart drops them.
const MAX_CACHED_REVIEWS = 32;
const MAX_REQUEST_CONTEXT_CHARS = 4_000;

/** Barmaja: splits what an agent changed in a thread into logical changes for a human review. */
export class ChangeReviewService extends Context.Service<
  ChangeReviewService,
  {
    readonly get: (input: ChangeReviewGetInput) => Effect.Effect<ChangeReview, ChangeReviewError>;
  }
>()("t3/changeReview/ChangeReviewService") {}

const make = Effect.gen(function* () {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const checkpointDiffs = yield* CheckpointDiffQuery.CheckpointDiffQuery;
  const projects = yield* ProjectStore.ProjectStoreV2;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const providerRegistry = yield* ProviderRegistry.ProviderRegistry;
  const fileSystem = yield* FileSystem.FileSystem;
  const digest = yield* Digest.Digest;
  const scope = yield* Effect.scope;
  const reviews = new Map<string, Deferred.Deferred<ChangeReview>>();

  const remember = (key: string, deferred: Deferred.Deferred<ChangeReview>) => {
    reviews.delete(key);
    reviews.set(key, deferred);
    while (reviews.size > MAX_CACHED_REVIEWS) {
      const oldest = reviews.keys().next().value;
      if (oldest === undefined) break;
      reviews.delete(oldest);
    }
  };

  /** The last turn with a checkpoint, as the diff panel's latest turn. */
  const latestTurnCount = Effect.fn("ChangeReviewService.latestTurnCount")(function* (
    threadId: ThreadId,
  ) {
    const context = yield* threads
      .getCheckpointContext(threadId)
      .pipe(
        Effect.mapError(
          (cause) => new ChangeReviewError({ message: "This thread could not be found.", cause }),
        ),
      );
    const settledRuns = new Set(
      context.runs
        .filter(
          (run) =>
            run.status === "completed" ||
            run.status === "interrupted" ||
            run.status === "cancelled",
        )
        .map((run) => run.id),
    );
    return context.checkpoints.reduce(
      (max, checkpoint) =>
        (checkpoint.status === "ready" || checkpoint.status === "missing") &&
        checkpoint.runId !== null &&
        settledRuns.has(checkpoint.runId)
          ? Math.max(max, checkpoint.appRunOrdinal ?? 0)
          : max,
      0,
    );
  });

  const generate = Effect.fn("ChangeReviewService.generate")(function* (input: {
    readonly threadId: ThreadId;
    readonly toTurnCount: number;
    readonly diffHash: string;
    readonly parsed: ReturnType<typeof parseReviewDiff>;
  }) {
    const generatedAt = DateTime.formatIso(yield* DateTime.now);
    const records = yield* threads
      .getThreadRecords(input.threadId, ["messages"], { messageRoles: ["user"] })
      .pipe(Effect.option);
    const thread = Option.map(records, (value) => value.thread);
    const threadTitle = Option.match(thread, { onNone: () => "", onSome: (value) => value.title });
    const base = {
      threadId: input.threadId,
      toTurnCount: input.toTurnCount,
      diffHash: input.diffHash,
      generatedAt,
      title: threadTitle.trim().length > 0 ? threadTitle.trim() : "Thread changes",
      files: input.parsed.files,
      ...(input.parsed.truncated ? { truncated: true } : {}),
    };
    const fallback = (reason: string): ChangeReview => ({
      ...base,
      source: "fallback",
      fallbackReason: reason,
      changes: fallbackChanges(input.parsed.files),
    });
    if (input.parsed.files.length === 0) return { ...base, source: "model" as const, changes: [] };
    if (Option.isNone(records)) return fallback("The thread's details could not be read.");

    const { thread: threadRecord, messages } = records.value;
    const project = yield* projects.get(threadRecord.projectId).pipe(Effect.option);
    const workspaceRoot = Option.flatten(project).pipe(
      Option.map((value) => value.workspaceRoot),
      Option.getOrUndefined,
    );
    const worktreePath = threadRecord.worktreePath;
    const worktreeExists =
      worktreePath !== null &&
      (yield* fileSystem.exists(worktreePath).pipe(Effect.orElseSucceed(() => false)));
    const cwd = worktreeExists ? worktreePath : workspaceRoot;
    if (cwd === undefined) return fallback("The thread's project folder could not be found.");

    const settings = yield* serverSettings.getSettings.pipe(Effect.option);
    if (Option.isNone(settings)) return fallback("Settings could not be read.");
    const projectSettings = resolveProjectSettings(settings.value, threadRecord.projectId).settings;
    const request = messages
      .map((message) => message.text.trim())
      .filter((text) => text.length > 0)
      .join("\n\n")
      .slice(0, MAX_REQUEST_CONTEXT_CHARS);

    const generateChangeReview = textGeneration.generateChangeReview;
    if (generateChangeReview === undefined) {
      return fallback("This server cannot group changes for a review.");
    }
    return yield* generateChangeReview({
      cwd,
      prompt: buildChangeReviewPrompt({
        files: input.parsed.files,
        threadTitle,
        request,
      }),
      modelSelection: resolveChangeReviewModelSelection(
        projectSettings,
        yield* providerRegistry.getProviders,
      ),
      projectId: threadRecord.projectId,
      responseTimeout: "4 minutes",
    }).pipe(
      Effect.map((output): ChangeReview => {
        const changes = normalizeModelChanges(output, input.parsed.files);
        if (changes.length === 0) return fallback("The model returned no usable changes.");
        const title = output.title.trim();
        return {
          ...base,
          ...(title.length > 0 ? { title } : {}),
          source: "model",
          changes,
        };
      }),
      Effect.catchTags({
        TextGenerationError: (error) =>
          Effect.logWarning("Change review generation failed", {
            threadId: input.threadId,
            operation: error.operation,
          }).pipe(Effect.as(fallback(error.detail))),
      }),
    );
  });

  const get: ChangeReviewService["Service"]["get"] = Effect.fn("ChangeReviewService.get")(
    function* (input) {
      yield* Effect.annotateCurrentSpan({ "change_review.thread_id": input.threadId });
      const toTurnCount = yield* latestTurnCount(input.threadId);
      const diff = yield* checkpointDiffs
        .getFullThreadDiff({ threadId: input.threadId, toTurnCount })
        .pipe(
          Effect.mapError(
            (cause) =>
              new ChangeReviewError({ message: "The thread's changes could not be read.", cause }),
          ),
        );
      const diffHash = (yield* digest.digestHex(
        Digest.sha256,
        new TextEncoder().encode(reviewDiffMaterial(diff)),
      )).slice(0, 24);
      // A different review model writes a different review, so it gets its own cache entry.
      const settings = yield* serverSettings.getSettings.pipe(Effect.option);
      const model = Option.match(settings, {
        onNone: () => "",
        onSome: (value) => {
          const selection = value.changeReviewModelSelection ?? value.textGenerationModelSelection;
          return `${selection.instanceId}/${selection.model}`;
        },
      });
      const key = `${input.threadId}:${diffHash}:${model}`;
      const cached = reviews.get(key);
      if (cached !== undefined && input.regenerate !== true) return yield* Deferred.await(cached);

      const deferred = yield* Deferred.make<ChangeReview>();
      remember(key, deferred);
      const parsed = parseReviewDiff(diff);
      // Runs on the service's scope so closing the review mid-generation keeps the answer.
      yield* generate({ threadId: input.threadId, toTurnCount, diffHash, parsed }).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Change review failed", { threadId: input.threadId, cause }).pipe(
            Effect.andThen(DateTime.now),
            Effect.map((now): ChangeReview => ({
              threadId: input.threadId,
              toTurnCount,
              diffHash,
              generatedAt: DateTime.formatIso(now),
              title: "Thread changes",
              files: parsed.files,
              source: "fallback",
              fallbackReason: "The review could not be written.",
              changes: fallbackChanges(parsed.files),
            })),
          ),
        ),
        Effect.flatMap((review) => Deferred.succeed(deferred, review)),
        Effect.forkIn(scope),
      );
      return yield* Deferred.await(deferred);
    },
  );

  return ChangeReviewService.of({ get });
});

export const layer = Layer.effect(ChangeReviewService, make);
