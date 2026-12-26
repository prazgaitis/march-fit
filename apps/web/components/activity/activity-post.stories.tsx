import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import {
  activityStats,
  activityTitle,
  activityWhen,
  pointsBreakdown,
} from "@/lib/activity-summary";
import {
  ActivityHeading,
  ActivityStats,
  PointsBreakdown,
} from "./activity-post";
import { RouteMap } from "./route-map";

type Example = {
  size: "feed" | "page";
  type: { name: string; scoringConfig?: Record<string, unknown> };
  isNegative?: boolean;
  route?: string;
  activity: {
    loggedDate: number;
    localTime?: string;
    source: string;
    notes?: string;
    pointsEarned: number;
    metrics: Record<string, unknown>;
    triggeredBonuses?: { description: string; bonusPoints: number }[];
  };
};

/** The text and numbers of a workout, as the feed and its own page show them. */
function ActivityExample({ size, type, isNegative, route, activity }: Example) {
  const { title, subtitle, notesAreTitle } = activityTitle(activity, type);
  const stats = activityStats(activity, type);
  return (
    <div className="w-[360px] max-w-full space-y-3 bg-background p-4 text-foreground">
      <p className="text-xs text-muted-foreground">
        {activityWhen(activity, "2027-03-11")}
      </p>
      <div className="space-y-1">
        <ActivityHeading size={size} title={title} subtitle={subtitle} />
        {!notesAreTitle && activity.notes && (
          <p className="text-sm text-foreground/80">{activity.notes}</p>
        )}
      </div>
      <ActivityStats
        stats={size === "feed" ? stats.slice(0, 2) : stats}
        points={activity.pointsEarned}
        isNegative={isNegative}
      />
      {size === "page" && route && <RouteMap route={route} />}
      {size === "page" && (
        <PointsBreakdown
          lines={pointsBreakdown(activity, type)}
          total={activity.pointsEarned}
        />
      )}
    </div>
  );
}

const meta: Meta<typeof ActivityExample> = {
  title: "Activity/Post",
  component: ActivityExample,
  parameters: { layout: "centered" },
};

export default meta;
type Story = StoryObj<typeof meta>;

const run: Example = {
  size: "feed",
  type: { name: "Run", scoringConfig: { unit: "miles", pointsPerUnit: 7.5 } },
  // Google's documented sample line, not a real workout.
  route: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
  activity: {
    loggedDate: Date.UTC(2027, 2, 11),
    localTime: "09:12",
    source: "strava",
    notes: "Morning Run",
    pointsEarned: 37.58,
    metrics: {
      miles: 5.01,
      moving_minutes: 50,
      minutes: 52,
      average_pace_min_per_km: "6:15",
      average_heartrate: 148.2,
      elevation_gain_m: 26,
    },
  },
};

export const RunInFeed: Story = { args: run };
export const RunPage: Story = { args: { ...run, size: "page" } };
export const NoPhotoWithNotes: Story = {
  args: {
    size: "feed",
    type: {
      name: "Yoga",
      scoringConfig: { unit: "minutes", pointsPerUnit: 0.5 },
    },
    activity: {
      loggedDate: Date.UTC(2027, 2, 10),
      source: "manual",
      notes: "Hips are finally loosening up.",
      pointsEarned: 22.5,
      metrics: { minutes: 45 },
    },
  },
};
export const WithBonuses: Story = {
  args: {
    ...run,
    size: "page",
    activity: {
      ...run.activity,
      pointsEarned: 42.58,
      triggeredBonuses: [{ description: "5 mile bonus", bonusPoints: 5 }],
    },
  },
};
export const LongTitle: Story = {
  args: {
    ...run,
    size: "page",
    activity: {
      ...run.activity,
      notes:
        "Easy miles with the Thursday crew before the big one on Sunday morning",
    },
  },
};
export const PointsOnly: Story = {
  args: {
    size: "feed",
    type: { name: "Cold plunge", scoringConfig: { unit: "completion" } },
    activity: {
      loggedDate: Date.UTC(2027, 2, 9),
      source: "manual",
      pointsEarned: 10,
      metrics: { completion: 1 },
    },
  },
};
export const Penalty: Story = {
  args: {
    size: "feed",
    isNegative: true,
    type: { name: "Drinks", scoringConfig: { unit: "drinks" } },
    activity: {
      loggedDate: Date.UTC(2027, 2, 9),
      source: "manual",
      pointsEarned: -3,
      metrics: { drinks: 3 },
    },
  },
};
