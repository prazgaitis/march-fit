"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Calendar, Check, CheckCircle, ChevronsUpDown, CreditCard, ImagePlus, Loader2, Lock, PlusCircle, UserPlus, X, Zap } from "lucide-react";
import { useAction, useMutation, useQuery } from "@/lib/convex-auth-react";
import { ConvexError } from "convex/values";
import { api } from "@repo/backend";
import type { Id, Doc } from "@repo/backend/_generated/dataModel";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from "@/components/ui/responsive-dialog";
import { RichTextEditor } from "@/components/editor/rich-text-editor";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DrawerNestedRoot,
  DrawerContent,
  DrawerTrigger,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useIsMobile } from "@/hooks/use-media-query";
import { useMentionableUsers } from "@/hooks/use-mentionable-users";
import { isEditorContentEmpty } from "@/lib/rich-text-utils";
import { RibbonMark } from "@/components/brand/ribbon-mark";
import { streakMilestone } from "@/lib/streak-milestone";
import { cn } from "@/lib/utils";
import {
  isMediaOptimizationEnabled,
  uploadOptimizedMedia,
} from "@/lib/media-optimizer";
import { PointsDisplay } from "@/components/ui/points-display";
import { formatPoints } from "@/lib/points";
import { format, isToday, isSameDay, subDays } from "date-fns";
import { formatDateOnlyFromLocalDate, formatDateShortFromDateOnly, parseDateOnlyToUtcMs } from "@/lib/date-only";

interface ActivityLogDialogProps {
  challengeId: string;
  challengeStartDate?: string;
  trigger?: React.ReactNode;
}

interface FormState {
  activityTypeId: string;
  metricValue: string;
  selectedVariant: string;
  selectedBonuses: string[];
  notes: string;
  loggedDate?: Date;
  taggedUserIds: string[];
}

function createInitialFormState(): FormState {
  return {
    activityTypeId: "",
    metricValue: "",
    selectedVariant: "",
    selectedBonuses: [],
    notes: "",
    loggedDate: new Date(),
    taggedUserIds: [],
  };
}

interface VariantOption {
  key: string;
  name: string;
  points?: number;
  pointsPerUnit?: number;
  unit?: string;
}

function toSentenceCase(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(.)/, (match) => match.toUpperCase());
}

function parseNumber(value: unknown): number | null {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

interface MediaPreview {
  file: File;
  url: string;
  type: "image" | "video";
}

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const ACCEPTED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const ACCEPTED_TYPES = [...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_VIDEO_TYPES];

interface ActivityTypePickerProps {
  activityTypes: Doc<"activityTypes">[] | undefined;
  selectedId: string;
  isLoading: boolean;
  comboboxOpen: boolean;
  onComboboxOpenChange: (open: boolean) => void;
  onSelect: (type: Doc<"activityTypes">) => void;
  popoverContainer: HTMLElement | null;
}

function ActivityTypePickerContent({
  activityTypes,
  selectedId,
  onSelect,
}: Pick<ActivityTypePickerProps, "activityTypes" | "selectedId" | "onSelect">) {
  return (
    <Command className="h-auto">
      <CommandInput placeholder="Search activity type..." />
      <CommandList>
        <CommandEmpty>No activity type found.</CommandEmpty>
        <CommandGroup>
          {activityTypes?.map((type: Doc<"activityTypes">) => (
            <CommandItem
              key={type._id}
              value={type.name}
              onSelect={() => onSelect(type)}
            >
              <Check
                className={cn(
                  "mr-2 h-4 w-4",
                  selectedId === type._id ? "opacity-100" : "opacity-0"
                )}
              />
              <div className="flex flex-col">
                <span>{type.name}</span>
                <span className="text-xs text-muted-foreground">
                  {type.isNegative ? "Penalty" : "Workout"}
                  {type.contributesToStreak ? " • Counts toward streak" : ""}
                </span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

function ActivityTypePicker({
  activityTypes,
  selectedId,
  isLoading,
  comboboxOpen,
  onComboboxOpenChange,
  onSelect,
  popoverContainer,
}: ActivityTypePickerProps) {
  const isMobile = useIsMobile();

  const triggerButton = (
    <Button
      variant="outline"
      role="combobox"
      aria-expanded={comboboxOpen}
      className="w-full justify-between h-auto min-h-[44px] px-3 py-2 text-left font-normal"
      disabled={isLoading || (activityTypes && activityTypes.length === 0)}
    >
      {selectedId && activityTypes
        ? (() => {
            const type = activityTypes.find(
              (t: Doc<"activityTypes">) => t._id === selectedId
            );
            return type ? (
              <div className="flex flex-col items-start gap-0.5">
                <span className="font-medium">{type.name}</span>
                <span className="text-xs text-muted-foreground">
                  {type.isNegative ? "Penalty" : "Workout"}
                  {type.contributesToStreak ? " • Counts toward streak" : ""}
                </span>
              </div>
            ) : (
              "Select activity type..."
            );
          })()
        : "Select activity type..."}
      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
    </Button>
  );

  const handleSelect = (type: Doc<"activityTypes">) => {
    onSelect(type);
    onComboboxOpenChange(false);
  };

  if (isMobile) {
    return (
      <DrawerNestedRoot open={comboboxOpen} onOpenChange={onComboboxOpenChange}>
        <DrawerTrigger asChild>{triggerButton}</DrawerTrigger>
        <DrawerContent className="max-h-[85dvh]">
          <DrawerHeader>
            <DrawerTitle>Select activity type</DrawerTitle>
          </DrawerHeader>
          <div className="px-4 pb-4 flex-1 overflow-hidden">
            <ActivityTypePickerContent
              activityTypes={activityTypes}
              selectedId={selectedId}
              onSelect={handleSelect}
            />
          </div>
        </DrawerContent>
      </DrawerNestedRoot>
    );
  }

  return (
    <Popover open={comboboxOpen} onOpenChange={onComboboxOpenChange}>
      <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      <PopoverContent
        container={popoverContainer}
        className="z-[60] max-h-[60vh] w-[--radix-popover-trigger-width] overflow-hidden p-0"
        align="start"
      >
        <ActivityTypePickerContent
          activityTypes={activityTypes}
          selectedId={selectedId}
          onSelect={handleSelect}
        />
      </PopoverContent>
    </Popover>
  );
}

interface QuickDatePickerProps {
  value?: Date;
  onChange: (date: Date) => void;
}

function QuickDatePicker({ value, onChange }: QuickDatePickerProps) {
  const today = new Date();
  const options = [
    { label: "Today", date: today },
    { label: "Yesterday", date: subDays(today, 1) },
    { label: "2 days ago", date: subDays(today, 2) },
  ];

  return (
    <div className="space-y-2">
      <Label>Date</Label>
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {options.map((opt) => {
          const selected = value && isSameDay(value, opt.date);
          return (
            <button
              key={opt.label}
              type="button"
              onClick={() => onChange(opt.date)}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-lg border px-4 py-2 text-sm font-medium transition-colors shrink-0",
                selected
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-zinc-800 bg-zinc-900/50 text-zinc-400 active:bg-zinc-800"
              )}
            >
              <span>{opt.label}</span>
              <span className="text-[10px] font-normal text-muted-foreground">
                {format(opt.date, "MMM d")}
              </span>
            </button>
          );
        })}
      </div>
      {value && !isToday(value) && (
        <p className="mt-1 flex items-center gap-1.5 text-xs text-amber-400">
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
          Please try to log activities on the day you complete them.
        </p>
      )}
    </div>
  );
}

interface SuccessState {
  pointsEarned: number;
  activityName: string;
  basePoints: number;
  bonusPoints: number;
  triggeredBonuses: string[];
  isNegative: boolean;
  /** Set when this activity finished another full week of the streak. */
  streakMilestone: number | null;
}

export function ActivityLogDialog({ challengeId, challengeStartDate, trigger }: ActivityLogDialogProps) {
  const [open, setOpen] = useState(false);
  const [comboboxOpen, setComboboxOpen] = useState(false);
  const [popoverContainer, setPopoverContainer] = useState<HTMLElement | null>(null);
  const [form, setForm] = useState<FormState>(() => createInitialFormState());
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successState, setSuccessState] = useState<SuccessState | null>(null);
  const { users: mentionUsers } = useMentionableUsers(challengeId);
  const [notesIsEmpty, setNotesIsEmpty] = useState(true);
  const [mediaFiles, setMediaFiles] = useState<MediaPreview[]>([]);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dismissTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Derive the user's local date as UTC-midnight ms so week boundaries are
  // evaluated against the date being logged, not raw server time.  A user in
  // an earlier timezone may still be in week N when the server has already
  // ticked over to week N+1.
  const loggedDateMs = useMemo(() => {
    const d = form.loggedDate ?? new Date();
    return parseDateOnlyToUtcMs(formatDateOnlyFromLocalDate(d));
  }, [form.loggedDate]);

  const activityTypes = useQuery(
    api.queries.activityTypes.getVisibleByChallengeId,
    open ? { challengeId: challengeId as Id<"challenges">, todayDateMs: loggedDateMs } : "skip"
  );

  const currentUser = useQuery(api.queries.users.current);
  const logActivity = useMutation(api.mutations.activities.log);
  const createCheckoutSession = useAction(api.actions.payments.createCheckoutSession);
  const generateUploadUrl = useMutation(api.mutations.activities.generateUploadUrl);
  const createDirectUploadUrl = useAction(api.actions.cloudflareMedia.createDirectUploadUrl);
  const useMediaOptimizer = isMediaOptimizationEnabled(currentUser?.email);

  const paymentInfo = useQuery(api.queries.paymentConfig.getPublicPaymentInfo, {
    challengeId: challengeId as Id<"challenges">,
  });

  const participation = useQuery(
    api.queries.participations.getCurrentUserParticipation,
    { challengeId: challengeId as Id<"challenges"> }
  );

  const requiresPayment = Boolean(
    paymentInfo?.requiresPayment && paymentInfo.priceInCents > 0
  );

  const needsPayment =
    requiresPayment && participation && participation.paymentStatus !== "paid";

  const challengeNotStarted = challengeStartDate
    ? formatDateOnlyFromLocalDate(new Date()) < challengeStartDate
    : false;

  const formatPrice = (cents: number, currency: string = "usd") => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(cents / 100);
  };

  const handleCompletePayment = async () => {
    if (!paymentInfo) return;
    setFormError(null);
    setSubmitting(true);

    try {
      const result = await createCheckoutSession({
        challengeId: challengeId as Id<"challenges">,
        successUrl: `${window.location.origin}/challenges/${challengeId}/payment-success`,
        cancelUrl: `${window.location.origin}/challenges/${challengeId}/dashboard`,
      });

      if (result.url) {
        window.location.href = result.url;
      } else {
        throw new Error("Failed to create checkout session");
      }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Payment failed");
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (open) {
      setForm((prev) => ({
        ...prev,
        loggedDate: new Date(),
      }));
      setFormError(null);
      setSuccessState(null);
    } else {
      setFormError(null);
    }
  }, [open]);

  // Auto-dismiss after success (longer timeout if bonuses were earned)
  useEffect(() => {
    if (successState) {
      const timeout = successState.streakMilestone
        ? 5000
        : successState.triggeredBonuses.length > 0
          ? 3500
          : 2500;
      dismissTimeoutRef.current = setTimeout(() => {
        setOpen(false);
      }, timeout);
    }

    return () => {
      if (dismissTimeoutRef.current) {
        clearTimeout(dismissTimeoutRef.current);
      }
    };
  }, [successState]);

  const selectedActivityType = useMemo(
    () =>
      form.activityTypeId && activityTypes
        ? activityTypes.find((type: Doc<"activityTypes">) => type._id === form.activityTypeId) ?? null
        : null,
    [activityTypes, form.activityTypeId],
  );

  const metricKey = useMemo(() => {
    const config = (selectedActivityType?.scoringConfig as Record<string, unknown>) ?? undefined;
    if (!config) return null;

    // For tiered scoring, use the metric field
    const scoringType = config["type"] as string | undefined;
    if (scoringType === "tiered") {
      const metric = config["metric"] as string | undefined;
      return metric && metric.trim().length > 0 ? metric : null;
    }

    // For completion-type activities, no metric input needed
    if (scoringType === "completion" || scoringType === "variable") {
      return "completion";
    }

    // Standard unit-based scoring
    const unit = typeof config["unit"] === "string" ? config["unit"] : null;
    return unit && unit.trim().length > 0 ? unit : null;
  }, [selectedActivityType]);

  const isCompletionActivity = useMemo(() => {
    return metricKey === "completion" || metricKey === "completions";
  }, [metricKey]);

  // Extract variants from activity type config
  const activityVariants = useMemo((): VariantOption[] => {
    if (!selectedActivityType) return [];

    const config = (selectedActivityType.scoringConfig as Record<string, unknown>) ?? {};
    const variants = config["variants"] as Record<string, { name: string; points?: number; pointsPerUnit?: number; unit?: string }> | undefined;
    const defaultVariant = config["defaultVariant"] as string | undefined;

    if (!variants || typeof variants !== "object") return [];

    return Object.entries(variants).map(([key, variant]) => ({
      key,
      name: variant.name || key,
      points: variant.points,
      pointsPerUnit: variant.pointsPerUnit,
      unit: variant.unit,
      isDefault: key === defaultVariant,
    }));
  }, [selectedActivityType]);

  const hasVariants = activityVariants.length > 0;

  const previewMetrics = useMemo(() => {
    if (!selectedActivityType) return null;

    const metrics: Record<string, unknown> = {};

    if (metricKey && metricKey !== "completion") {
      const value = parseNumber(form.metricValue);
      if (value !== null) {
        metrics[metricKey] = value;
      }
    } else if (metricKey === "completion") {
      metrics["completion"] = 1;
    }

    if (form.selectedVariant) {
      metrics["variant"] = form.selectedVariant;
    }

    if (form.selectedBonuses.length > 0) {
      metrics["selectedBonuses"] = form.selectedBonuses;
    }

    return metrics;
  }, [
    selectedActivityType,
    metricKey,
    form.metricValue,
    form.selectedVariant,
    form.selectedBonuses,
  ]);

  const scorePreview = useQuery(
    api.queries.activities.previewScore,
    open && selectedActivityType && form.loggedDate
      ? {
          challengeId: challengeId as Id<"challenges">,
          activityTypeId: selectedActivityType._id,
          loggedDate: formatDateOnlyFromLocalDate(form.loggedDate),
          metrics: previewMetrics ?? {},
          hasMedia: mediaFiles.length > 0,
        }
      : "skip"
  );

  // Set default value for completion activities
  useEffect(() => {
    if (isCompletionActivity && form.metricValue === "") {
      setForm((prev) => ({
        ...prev,
        metricValue: "1",
      }));
    }
  }, [isCompletionActivity, form.metricValue]);

  // Auto-select default variant when activity type changes
  useEffect(() => {
    if (hasVariants && !form.selectedVariant) {
      const config = (selectedActivityType?.scoringConfig as Record<string, unknown>) ?? {};
      const defaultVariant = config["defaultVariant"] as string | undefined;
      if (defaultVariant) {
        setForm((prev) => ({
          ...prev,
          selectedVariant: defaultVariant,
        }));
      } else if (activityVariants.length > 0) {
        // Select first variant if no default
        setForm((prev) => ({
          ...prev,
          selectedVariant: activityVariants[0].key,
        }));
      }
    }
  }, [hasVariants, form.selectedVariant, selectedActivityType, activityVariants]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      // Clear auto-dismiss timeout
      if (dismissTimeoutRef.current) {
        clearTimeout(dismissTimeoutRef.current);
        dismissTimeoutRef.current = null;
      }
      setForm(createInitialFormState());
      setSuccessState(null);
      setNotesIsEmpty(true);
      setComboboxOpen(false);
      // Clean up media previews
      mediaFiles.forEach((media) => URL.revokeObjectURL(media.url));
      setMediaFiles([]);
      setUploadProgress(null);
    }
  };

  const handleFileSelect = useCallback((files: FileList | null) => {
    if (!files) return;

    const newFiles: MediaPreview[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];

      if (!ACCEPTED_TYPES.includes(file.type)) {
        setFormError(`File "${file.name}" is not a supported format`);
        continue;
      }

      if (file.size > MAX_FILE_SIZE) {
        setFormError(`File "${file.name}" exceeds 50MB limit`);
        continue;
      }

      const isVideo = ACCEPTED_VIDEO_TYPES.includes(file.type);
      newFiles.push({
        file,
        url: URL.createObjectURL(file),
        type: isVideo ? "video" : "image",
      });
    }

    setMediaFiles((prev) => [...prev, ...newFiles].slice(0, 4)); // Max 4 files
  }, []);

  const handleRemoveMedia = useCallback((index: number) => {
    setMediaFiles((prev) => {
      const removed = prev[index];
      if (removed) {
        URL.revokeObjectURL(removed.url);
      }
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (needsPayment) {
      setFormError("Complete payment to log activities in this challenge.");
      return;
    }

    if (!form.activityTypeId) {
      setFormError("Please select an activity type");
      return;
    }

    if (!form.loggedDate) {
      setFormError("Please choose when this activity happened");
      return;
    }

    const metrics: Record<string, unknown> = {};
    if (metricKey && metricKey !== "completion") {
      const value = parseNumber(form.metricValue);
      if (value === null) {
        setFormError(
          `Enter a numeric value for ${toSentenceCase(metricKey)}`,
        );
        return;
      }
      metrics[metricKey] = value;
    }

    // Include selected variant in metrics
    if (hasVariants && form.selectedVariant) {
      metrics["variant"] = form.selectedVariant;
    }

    // Include selected bonuses in metrics
    if (form.selectedBonuses.length > 0) {
      metrics["selectedBonuses"] = form.selectedBonuses;
    }

    setSubmitting(true);
    setFormError(null);
    setSuccessState(null);

    try {
      // Upload media files
      let mediaIds: Id<"_storage">[] | undefined;
      let optimizedMediaIds: string[] | undefined;
      if (mediaFiles.length > 0) {
        setUploadProgress(`Uploading ${mediaFiles.length} file(s)...`);

        if (useMediaOptimizer) {
          // Upload via Cloudflare direct creator upload (Images or Stream).
          optimizedMediaIds = [];
          for (let i = 0; i < mediaFiles.length; i++) {
            setUploadProgress(`Uploading file ${i + 1} of ${mediaFiles.length}...`);
            const result = await uploadOptimizedMedia(mediaFiles[i].file, createDirectUploadUrl);
            optimizedMediaIds.push(result.id);
          }
        } else {
          // Fallback: upload to Convex storage
          mediaIds = [];
          for (let i = 0; i < mediaFiles.length; i++) {
            setUploadProgress(`Uploading file ${i + 1} of ${mediaFiles.length}...`);
            const uploadUrl = await generateUploadUrl();
            const response = await fetch(uploadUrl, {
              method: "POST",
              headers: { "Content-Type": mediaFiles[i].file.type },
              body: mediaFiles[i].file,
            });
            if (!response.ok) {
              throw new Error(`Failed to upload file ${i + 1}`);
            }
            const { storageId } = await response.json();
            mediaIds.push(storageId);
          }
        }

        setUploadProgress(null);
      }

      // Capture browser timezone and local time (no permissions needed)
      const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const now = new Date();
      const localTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

      const result = await logActivity({
        challengeId: challengeId as Id<"challenges">,
        activityTypeId: form.activityTypeId as Id<"activityTypes">,
        loggedDate: formatDateOnlyFromLocalDate(form.loggedDate),
        metrics,
        notes: !notesIsEmpty && form.notes && !isEditorContentEmpty(form.notes) ? form.notes : undefined,
        mediaIds,
        optimizedMediaIds,
        timezone: browserTimezone,
        localTime,
        source: "manual",
        taggedUserIds: form.taggedUserIds.length > 0
          ? form.taggedUserIds as Id<"users">[]
          : undefined,
      });

      // Clean up media previews
      mediaFiles.forEach((media) => URL.revokeObjectURL(media.url));
      setMediaFiles([]);

      // Show success state (auto-dismisses)
      setSuccessState({
        pointsEarned: result.pointsEarned,
        activityName: selectedActivityType?.name ?? "Activity",
        basePoints: result.basePoints,
        bonusPoints: result.bonusPoints,
        triggeredBonuses: result.triggeredBonuses ?? [],
        isNegative: selectedActivityType?.isNegative ?? false,
        streakMilestone: streakMilestone(result.streakUpdate),
      });
    } catch (error) {
      console.error(error);
      if (
        error instanceof ConvexError &&
        typeof error.data === "object" &&
        error.data !== null &&
        (error.data as { code?: string }).code === "unauthenticated"
      ) {
        setFormError("session_expired");
      } else {
        const message =
          error instanceof ConvexError
            ? typeof error.data === "string"
              ? error.data
              : (error.data as { message?: string })?.message ?? "Something went wrong"
            : error instanceof Error
              ? error.message
              : "Something went wrong";
        setFormError(message);
      }
      setUploadProgress(null);
    } finally {
      setSubmitting(false);
    }
  };

  const isLoading = activityTypes === undefined;

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogTrigger asChild>
        {trigger ?? (
          <Button className="w-full" size="lg">
            <PlusCircle className="mr-2 h-4 w-4" /> Log activity
          </Button>
        )}
      </ResponsiveDialogTrigger>
      <ResponsiveDialogContent>
        <div ref={setPopoverContainer} className="flex min-h-0 flex-1 flex-col">
        {needsPayment ? (
          <div className="space-y-4">
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>Payment required</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                Complete payment before logging activities.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>

            <ResponsiveDialogBody className="space-y-4">
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
                <div className="flex items-center gap-2 font-semibold">
                  <Lock className="h-4 w-4" />
                  Payment needed to log activities
                </div>
                <p className="mt-2 text-xs text-amber-100/80">
                  {paymentInfo
                    ? `This challenge requires a ${formatPrice(
                        paymentInfo.priceInCents,
                        paymentInfo.currency
                      )} payment.`
                    : "This challenge requires payment."}
                </p>
                {participation?.paymentStatus === "failed" ? (
                  <p className="mt-2 text-xs text-red-200">
                    Your last payment attempt failed. Please try again.
                  </p>
                ) : null}
              </div>
              {formError ? (
                <Alert variant="destructive">
                  <AlertTitle>Payment error</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}
            </ResponsiveDialogBody>
            <ResponsiveDialogFooter>
              <Button
                onClick={handleCompletePayment}
                disabled={submitting}
                className="bg-amber-500 text-black hover:bg-amber-400"
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Redirecting...
                  </>
                ) : (
                  <>
                    <CreditCard className="mr-2 h-4 w-4" />
                    Complete payment
                  </>
                )}
              </Button>
            </ResponsiveDialogFooter>
          </div>
        ) : challengeNotStarted ? (
          <div className="space-y-4">
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>Challenge not started</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                This challenge has not started yet.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>

            <ResponsiveDialogBody>
              <div className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-4 text-sm text-zinc-300">
                <div className="flex items-center gap-2 font-semibold">
                  <Calendar className="h-4 w-4" />
                  Activities can be logged starting {challengeStartDate ? formatDateShortFromDateOnly(challengeStartDate) : "soon"}
                </div>
                <p className="mt-2 text-xs text-zinc-400">
                  Check back when the challenge begins to start logging your activities.
                </p>
              </div>
            </ResponsiveDialogBody>
          </div>
        ) : successState ? (
          // Success View
          <div className="flex flex-col items-center justify-center py-8 text-center">
            {successState.isNegative ? (
              <div className="mb-4 rounded-full bg-red-500/10 p-4">
                <CheckCircle className="h-12 w-12 text-red-500" />
              </div>
            ) : (
              <RibbonMark
                mode={successState.streakMilestone ? "handshake" : "bump"}
                className={cn("mb-6 h-20 w-24", successState.streakMilestone && "mt-14")}
              />
            )}
            <h3 className="text-xl font-semibold">
              {successState.isNegative
                ? "Penalty Logged"
                : successState.streakMilestone
                  ? `${successState.streakMilestone}-day streak!`
                  : "Activity Logged!"}
            </h3>
            <p className="mt-2 text-muted-foreground">
              {successState.activityName}
            </p>
            <PointsDisplay
              points={successState.pointsEarned}
              isNegative={successState.isNegative}
              size="xl"
              showSign={false}
              className="mt-1 font-bold"
            />
            {successState.triggeredBonuses.length > 0 && (
              <div className="mt-3 space-y-1">
                <p className="text-xs text-muted-foreground">
                  {formatPoints(successState.basePoints, 2)} base + {formatPoints(successState.bonusPoints, 2)} bonus
                </p>
                {successState.triggeredBonuses.map((bonus, i) => (
                  <Badge key={i} variant="secondary" className="bg-amber-500/10 text-amber-500">
                    {bonus}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        ) : (
          // Form View
          <>
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>Log manual activity</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>
                Record workouts and habits that are not automatically synced.
              </ResponsiveDialogDescription>
            </ResponsiveDialogHeader>

            <form className="flex flex-1 flex-col overflow-hidden" onSubmit={handleSubmit}>
              <ResponsiveDialogBody className="space-y-4">
                {formError === "session_expired" ? (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>
                      Your session has expired.{" "}
                      <Link href="/sign-in" className="underline font-medium">
                        Sign in again
                      </Link>{" "}
                      to continue logging activities.
                    </AlertDescription>
                  </Alert>
                ) : formError ? (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>{formError}</AlertDescription>
                  </Alert>
                ) : null}
            <div className="space-y-2">
              <Label htmlFor="activity-type">Activity type</Label>
              <ActivityTypePicker
                activityTypes={activityTypes}
                selectedId={form.activityTypeId}
                isLoading={isLoading}
                comboboxOpen={comboboxOpen}
                onComboboxOpenChange={setComboboxOpen}
                onSelect={(type) => {
                  setForm((prev) => ({
                    ...prev,
                    activityTypeId: type._id,
                    metricValue: "",
                    selectedVariant: "",
                    selectedBonuses: [],
                  }));
                }}
                popoverContainer={popoverContainer}
              />
              {!isLoading && activityTypes && activityTypes.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No activity types are available yet. Reach out to the
                  challenge organizer to configure them.
                </p>
              ) : null}
            </div>

            {selectedActivityType ? (
              <div className="rounded-lg border bg-muted/40 p-4 text-sm space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    variant={selectedActivityType.isNegative ? "destructive" : "secondary"}
                  >
                    {selectedActivityType.isNegative ? "Penalty" : "Points"}
                  </Badge>
                  <span>
                    {selectedActivityType.contributesToStreak
                      ? "Counts toward daily streak"
                      : "Does not affect streak"}
                  </span>
                </div>

                {/* Restriction badges */}
                {(selectedActivityType.maxPerChallenge || selectedActivityType.validWeeks) && (
                  <div className="flex flex-wrap gap-2">
                    {selectedActivityType.maxPerChallenge && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/10 px-2 py-0.5 text-xs text-purple-400">
                        <Lock className="h-3 w-3" />
                        {selectedActivityType.maxPerChallenge === 1 ? "One-time only" : `Max ${selectedActivityType.maxPerChallenge}x`}
                      </span>
                    )}
                    {selectedActivityType.validWeeks && selectedActivityType.validWeeks.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-0.5 text-xs text-blue-400">
                        <Calendar className="h-3 w-3" />
                        Week {selectedActivityType.validWeeks.join(", ")} only
                      </span>
                    )}
                  </div>
                )}

                <div className="text-muted-foreground">
                  {(() => {
                    const config = (selectedActivityType.scoringConfig as Record<string, unknown>) ?? {};
                    const scoringType = config["type"] as string | undefined;

                    if (scoringType === "tiered") {
                      return <span>Tiered scoring based on performance</span>;
                    }
                    if (scoringType === "completion") {
                      const fixedPoints = parseNumber(config["fixedPoints"]) ?? parseNumber(config["points"]) ?? 0;
                      return <span>Fixed {fixedPoints} points per completion</span>;
                    }
                    if (scoringType === "variable") {
                      return <span className="italic">Points awarded by admin</span>;
                    }
                    if (metricKey) {
                      const ppu = parseNumber(config["pointsPerUnit"]);
                      const maxUnits = config["maxUnits"] as number | undefined;
                      return (
                        <span>
                          Points per {metricKey}: {ppu?.toFixed(2) ?? "—"}
                          {maxUnits && ` (max ${maxUnits})`}
                        </span>
                      );
                    }
                    return <span>Fixed points activity</span>;
                  })()}
                </div>
              </div>
            ) : null}

            {/* Variant Selection */}
            {hasVariants && (
              <div className="space-y-2">
                <Label>Variant</Label>
                <div className="space-y-2">
                  {activityVariants.map((variant) => (
                    <label
                      key={variant.key}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors",
                        form.selectedVariant === variant.key
                          ? "border-primary bg-primary/5"
                          : "border-zinc-700 hover:border-zinc-500"
                      )}
                    >
                      <input
                        type="radio"
                        name="activity-variant"
                        value={variant.key}
                        checked={form.selectedVariant === variant.key}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            selectedVariant: e.target.value,
                          }))
                        }
                        className="h-4 w-4 text-primary"
                      />
                      <div className="flex-1">
                        <span className="font-medium">{variant.name}</span>
                        {variant.points !== undefined && (
                          <span className="ml-2 text-sm text-muted-foreground">
                            {variant.points} pts
                          </span>
                        )}
                        {variant.pointsPerUnit !== undefined && (
                          <span className="ml-2 text-sm text-muted-foreground">
                            {variant.pointsPerUnit} pts/{variant.unit || "unit"}
                          </span>
                        )}
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {/* Optional Bonuses Selection */}
            {selectedActivityType && (() => {
              const config = (selectedActivityType.scoringConfig as Record<string, unknown>) ?? {};
              const optionalBonuses = config["optionalBonuses"] as Array<{ name: string; bonusPoints: number; description: string }> | undefined;
              if (!optionalBonuses || optionalBonuses.length === 0) return null;
              return (
                <div className="space-y-2">
                  <Label>Optional Bonuses</Label>
                  <div className="space-y-2">
                    {optionalBonuses.map((bonus) => (
                      <label
                        key={bonus.name}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors",
                          form.selectedBonuses.includes(bonus.name)
                            ? "border-amber-500 bg-amber-500/10"
                            : "border-zinc-700 hover:border-zinc-500"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={form.selectedBonuses.includes(bonus.name)}
                          onChange={(e) => {
                            setForm((prev) => ({
                              ...prev,
                              selectedBonuses: e.target.checked
                                ? [...prev.selectedBonuses, bonus.name]
                                : prev.selectedBonuses.filter((b) => b !== bonus.name),
                            }));
                          }}
                          className="h-4 w-4 text-amber-500"
                        />
                        <div className="flex-1">
                          <span className="font-medium">{bonus.name}</span>
                          <span className="ml-2 text-sm text-amber-400">
                            +{bonus.bonusPoints} pts
                          </span>
                          {bonus.description && (
                            <p className="text-xs text-muted-foreground mt-0.5">{bonus.description}</p>
                          )}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })()}

            {selectedActivityType && (
              <div className={cn("rounded-lg border p-3 text-sm", selectedActivityType.isNegative ? "border-red-500/30" : "border-zinc-800")}>
                <div className="flex items-center justify-between">
                  <span className={cn("text-xs font-medium uppercase tracking-wider", selectedActivityType.isNegative ? "text-red-400" : "text-zinc-500")}>
                    {selectedActivityType.isNegative ? "Penalty" : "Est. points"}
                  </span>
                  {scorePreview ? (
                    <span className={cn("font-mono text-lg font-semibold", selectedActivityType.isNegative ? "text-red-400" : "text-foreground")}>
                      {formatPoints(scorePreview.pointsEarned, 2)} pts
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">Fill in details below</span>
                  )}
                </div>
                {(scorePreview?.triggeredBonuses.length ?? 0) > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {scorePreview!.triggeredBonuses.map((
                      bonus: { description: string; bonusPoints: number },
                      i: number
                    ) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs text-amber-500"
                      >
                        <Zap className="h-3 w-3" />
                        {bonus.description} (+{bonus.bonusPoints})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <QuickDatePicker
              value={form.loggedDate}
              onChange={(date) =>
                setForm((prev) => ({
                  ...prev,
                  loggedDate: date,
                }))
              }
            />

            {metricKey && !isCompletionActivity ? (
              <div className="space-y-2">
                <Label htmlFor="metric-value">
                  {toSentenceCase(metricKey)}
                </Label>
                <Input
                  id="metric-value"
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9]*\.?[0-9]*"
                  placeholder={`Enter ${toSentenceCase(metricKey)}`}
                  value={form.metricValue}
                  onChange={(event) => {
                    const val = event.target.value;
                    // Allow empty, digits, and one decimal point
                    if (val === "" || /^\d*\.?\d*$/.test(val)) {
                      setForm((prev) => ({
                        ...prev,
                        metricValue: val,
                      }));
                    }
                  }}
                  onFocus={(e) => {
                    // On mobile keyboards, ensure the input scrolls into view
                    // after the keyboard animation settles
                    setTimeout(() => {
                      e.target.scrollIntoView({ behavior: "smooth", block: "center" });
                    }, 300);
                  }}
                  required
                />
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="notes">Notes (optional)</Label>
              <RichTextEditor
                id="notes"
                value={form.notes}
                onChange={(content) =>
                  setForm((prev) => ({
                    ...prev,
                    notes: content,
                  }))
                }
                onIsEmptyChange={setNotesIsEmpty}
                placeholder="Add context or details for your teammates"
                mentionOptions={mentionUsers}
                className="mt-1"
              />
            </div>

            {/* Tag Users Section */}
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Tag people</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {form.taggedUserIds.map((userId) => {
                  const user = mentionUsers.find((u) => u.id === userId);
                  if (!user) return null;
                  return (
                    <span
                      key={userId}
                      className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-xs"
                    >
                      {user.name || user.username}
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            taggedUserIds: prev.taggedUserIds.filter((id) => id !== userId),
                          }))
                        }
                        className="ml-0.5 rounded-full p-0.5 text-zinc-400 hover:text-zinc-200"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
                {mentionUsers.filter((u) => u.id !== currentUser?._id && !form.taggedUserIds.includes(u.id)).length > 0 && (
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded-full border border-dashed border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 hover:border-zinc-500 hover:text-zinc-300 transition-colors"
                      >
                        <UserPlus className="h-3 w-3" />
                        Add
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      container={popoverContainer}
                      className="z-[60] w-[200px] p-0"
                      align="start"
                      side="top"
                      sideOffset={4}
                    >
                      <Command className="h-auto">
                        <CommandInput placeholder="Search..." className="h-8 text-xs" />
                        <CommandList className="max-h-[150px]">
                          <CommandEmpty>No people found.</CommandEmpty>
                          <CommandGroup>
                            {mentionUsers
                              .filter((u) => u.id !== currentUser?._id && !form.taggedUserIds.includes(u.id))
                              .map((user) => (
                                <CommandItem
                                  key={user.id}
                                  value={user.name || user.username}
                                  onSelect={() =>
                                    setForm((prev) => ({
                                      ...prev,
                                      taggedUserIds: [...prev.taggedUserIds, user.id],
                                    }))
                                  }
                                  className="text-xs"
                                >
                                  {user.name || user.username}
                                  {user.name && (
                                    <span className="ml-1 text-[10px] text-muted-foreground">
                                      @{user.username}
                                    </span>
                                  )}
                                </CommandItem>
                              ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                )}
              </div>
            </div>

            {/* Media Upload Section */}
            <div className="space-y-2">
              <Label>Photos & Videos (optional)</Label>
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_TYPES.join(",")}
                multiple
                className="hidden"
                onChange={(e) => handleFileSelect(e.target.files)}
              />

              {/* Preview Grid */}
              {mediaFiles.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  {mediaFiles.map((media, index) => (
                    <div
                      key={index}
                      className="group relative aspect-square overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900"
                    >
                      {media.type === "image" ? (
                        <img
                          src={media.url}
                          alt={`Upload preview ${index + 1}`}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <video
                          src={media.url}
                          className="h-full w-full object-cover"
                          muted
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => handleRemoveMedia(index)}
                        className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white sm:opacity-0 sm:transition sm:group-hover:opacity-100 hover:bg-black"
                      >
                        <X className="h-4 w-4" />
                      </button>
                      {media.type === "video" && (
                        <div className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white">
                          Video
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Add Media Button */}
              {mediaFiles.length < 4 && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-zinc-700 py-4 text-sm text-zinc-400 transition hover:border-zinc-500 hover:text-zinc-300"
                >
                  <ImagePlus className="h-5 w-5" />
                  <span>Add photos or videos</span>
                </button>
              )}
              <p className="text-xs text-muted-foreground">
                Up to 4 files. Max 50MB each. JPEG, PNG, GIF, WebP, MP4, MOV, WebM.
              </p>
            </div>

          </ResponsiveDialogBody>

          <ResponsiveDialogFooter>
            <Button type="submit" disabled={submitting || isLoading} className="w-full sm:w-auto">
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {uploadProgress ?? "Logging activity"}
                </>
              ) : (
                "Log activity"
              )}
            </Button>
          </ResponsiveDialogFooter>
        </form>
          </>
        )}
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
