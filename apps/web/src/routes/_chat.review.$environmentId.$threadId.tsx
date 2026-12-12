import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { createFileRoute } from "@tanstack/react-router";

import { ChangeReviewPage } from "../components/changeReview/ChangeReviewPage";

// Barmaja: a human review of what the agent changed in one thread, shown over that thread.
export const Route = createFileRoute("/_chat/review/$environmentId/$threadId")({
  component: function ChangeReviewRoute() {
    const params = Route.useParams();
    return (
      <ChangeReviewPage
        key={`${params.environmentId}:${params.threadId}`}
        environmentId={params.environmentId as EnvironmentId}
        threadId={params.threadId as ThreadId}
      />
    );
  },
});
