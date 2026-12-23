"use client";

import { useState } from "react";
import { Heart, Loader2 } from "lucide-react";
import { api } from "@repo/backend";
import {
  AGE_DECADES,
  HIGH_INTENSITY_SHARE,
  MAX_HEART_RATE_LIMITS,
  ageDecadeLabel,
  suggestedMaxHeartRate,
} from "@repo/backend/lib/heartRate";

import { useMutation, useQuery } from "@/lib/convex-auth-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface HeartRate {
  ageDecade: number | null;
  maxHeartRate: number | null;
}

export function HeartRateSection() {
  const saved = useQuery(api.queries.users.heartRate, {});
  if (!saved) return null;
  return <HeartRateForm saved={saved} />;
}

function HeartRateForm({ saved }: { saved: HeartRate }) {
  const [decade, setDecade] = useState(saved.ageDecade?.toString() ?? "none");
  const [max, setMax] = useState(saved.maxHeartRate?.toString() ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const update = useMutation(api.mutations.users.updateHeartRate);

  const ageDecade = decade === "none" ? null : Number(decade);
  const maxHeartRate = max.trim() === "" ? null : Number(max);
  const { min, max: limit } = MAX_HEART_RATE_LIMITS;
  const valid =
    maxHeartRate === null ||
    (Number.isInteger(maxHeartRate) && maxHeartRate >= min && maxHeartRate <= limit);
  const suggested = ageDecade === null ? null : suggestedMaxHeartRate(ageDecade);

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await update({ ageDecade, maxHeartRate });
      setMessage({ text: "Saved. This applies to workouts imported from now on." });
    } catch {
      setMessage({ text: "Couldn\u2019t save your heart rate. Please try again.", error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Heart className="h-5 w-5" />
          Max heart rate
        </CardTitle>
        <CardDescription>
          Optional. Imported cardio counts as Hi-Intensity when your average heart rate is
          above 75% of your max. Without a max, it counts as Lo-Intensity.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="ageDecade">Age range</Label>
          <Select value={decade} onValueChange={setDecade}>
            <SelectTrigger id="ageDecade">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Not set</SelectItem>
              {AGE_DECADES.map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {ageDecadeLabel(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="maxHeartRate">Max heart rate (bpm)</Label>
          <Input
            id="maxHeartRate"
            type="number"
            inputMode="numeric"
            min={min}
            max={limit}
            value={max}
            onChange={(event) => setMax(event.target.value)}
            placeholder="Not set"
            aria-describedby="maxHeartRateHelp"
          />
          <p id="maxHeartRateHelp" className="text-xs text-muted-foreground">
            {!valid
              ? `Enter a whole number from ${min} to ${limit}.`
              : maxHeartRate !== null
                ? `Hi-Intensity is an average above ${Math.floor(maxHeartRate * HIGH_INTENSITY_SHARE)} bpm.`
                : suggested
                  ? `Usually ${suggested.low}\u2013${suggested.high} at your age. Use a measured number if you have one.`
                  : "Choose an age range to see a typical max."}
          </p>
        </div>

        <p className="text-xs text-muted-foreground">Other members can&apos;t see your max heart rate.</p>

        <Button onClick={save} disabled={saving || !valid} className="w-full sm:w-auto">
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save
        </Button>
        {message && (
          <p className={`text-sm ${message.error ? "text-red-600" : "text-green-600"}`}>
            {message.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
