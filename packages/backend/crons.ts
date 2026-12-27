import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Cron-only affinity updates keep likes/comments writes lightweight.
crons.interval(
  "recompute-user-affinities",
  { minutes: 15 },
  internal.mutations.follows.recomputeAffinitiesFromInteractions,
  {},
);

// Early morning in the US, before admins start their day.
crons.daily(
  "admin-summary",
  { hourUTC: 13, minuteUTC: 0 },
  internal.mutations.adminSummary.sendDaily,
  {},
);

export default crons;
