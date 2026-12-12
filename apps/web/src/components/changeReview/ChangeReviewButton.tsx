import type { ScopedThreadRef } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ListChecksIcon } from "lucide-react";

import { reviewEnvironment } from "~/state/review";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** Barmaja: opens the change review for a thread's changes. */
export function useOpenChangeReview() {
  const navigate = useNavigate();
  return (threadRef: ScopedThreadRef) =>
    navigate({
      to: "/review/$environmentId/$threadId",
      params: { environmentId: threadRef.environmentId, threadId: threadRef.threadId },
    });
}

export function ChangeReviewButton({ threadRef }: { threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const openChangeReview = useOpenChangeReview();
  const allowed = useAtomValue(
    reviewEnvironment.changeReview.permissionAtom(threadRef.environmentId),
  );
  if (!allowed) return null;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={gt`Review changes`}
          onClick={() => void openChangeReview(threadRef)}
        />
      }
      label={gt`Review the thread's changes one by one`}
    >
      <ListChecksIcon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}
