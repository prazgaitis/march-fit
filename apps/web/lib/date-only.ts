export function parseDateOnlyToUtcMs(dateString: string): number {
  if (!dateString) return NaN;
  const [yearStr, monthStr, dayStr] = dateString.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (!year || !month || !day) return NaN;
  return Date.UTC(year, month - 1, day);
}

export function parseDateOnlyToLocalDate(dateString: string): Date | undefined {
  if (!dateString) return undefined;
  const [yearStr, monthStr, dayStr] = dateString.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (!year || !month || !day) return undefined;
  return new Date(year, month - 1, day);
}

export function formatDateOnlyFromUtcMs(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) return "";
  const date = new Date(timestampMs);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDateOnlyFromLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function localDateToIsoNoon(date: Date): string {
  const withNoon = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    12,
    0,
    0,
  );
  return withNoon.toISOString();
}

export function dateOnlyToUtcMs(value: string | number): number {
  if (typeof value === "number") return value;
  return parseDateOnlyToUtcMs(value);
}

export function formatDateLongFromDateOnly(
  dateString: string,
  locale = "en-US",
): string {
  return formatDateLongFromUtcMs(parseDateOnlyToUtcMs(dateString), locale);
}

export function formatDateShortFromDateOnly(
  dateString: string,
  locale = "en-US",
): string {
  if (!dateString) return "";
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(parseDateOnlyToUtcMs(dateString)));
}

export function formatMonthDayFromUtcMs(
  timestampMs: number,
  locale = "en-US",
): string {
  if (!Number.isFinite(timestampMs)) return "";
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(new Date(timestampMs));
}

export function formatDateShortFromUtcMs(
  timestampMs: number,
  locale = "en-US",
): string {
  if (!Number.isFinite(timestampMs)) return "";
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(timestampMs));
}

export function formatDateLongFromUtcMs(
  timestampMs: number,
  locale = "en-US",
): string {
  if (!Number.isFinite(timestampMs)) return "";
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(timestampMs));
}

/** Compact relative time: "2m", "5h", "3d", "2w", "Jan 5" */
export function formatTimeAgo(date: Date | number): string {
  const now = Date.now();
  const ts = typeof date === "number" ? date : date.getTime();
  const diffMs = now - ts;
  const seconds = Math.floor(diffMs / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const weeks = Math.floor(days / 7);

  if (seconds < 60) return "just now";
  if (minutes < 60) return `${minutes}m`;
  if (hours < 24) return `${hours}h`;
  if (days < 7) return `${days}d`;
  if (weeks < 4) return `${weeks}w`;

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(new Date(ts));
}

/** Older records store dates as UTC timestamps instead of `YYYY-MM-DD`. */
export function toDateOnly(value: string | number): string {
  return typeof value === "string" ? value : formatDateOnlyFromUtcMs(value);
}

/** "March 1 to 30, 2027", or both months when the range crosses one. */
export function formatDateRange(start: string, end: string, locale = "en-US"): string {
  const format = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(
      new Date(parseDateOnlyToUtcMs(value)),
    );
  if (start.slice(0, 7) === end.slice(0, 7)) {
    return `${format(start, { month: "long", day: "numeric" })} to ${format(end, { day: "numeric" })}, ${end.slice(0, 4)}`;
  }
  const first = format(start, {
    month: "long",
    day: "numeric",
    ...(start.slice(0, 4) === end.slice(0, 4) ? {} : { year: "numeric" }),
  });
  return `${first} to ${format(end, { month: "long", day: "numeric", year: "numeric" })}`;
}
