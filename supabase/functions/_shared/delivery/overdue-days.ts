const TAIPEI_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Taipei",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const DAY_IN_UTC_DAYS = 86_400_000;

function taipeiDay(value: Date): number | null {
  const [year, month, day] = TAIPEI_DATE.format(value).split("-").map(Number);
  return year && month && day ? Date.UTC(year, month - 1, day) / DAY_IN_UTC_DAYS : null;
}

export function getOverdueDays(
  boundary: string,
  reference: Date = new Date(),
  boundaryStartsNextDay = false,
): number | null {
  const boundaryAt = Date.parse(boundary);
  if (!Number.isFinite(boundaryAt)) return null;

  const boundaryDay = taipeiDay(new Date(boundaryAt));
  const today = taipeiDay(reference);
  return boundaryDay === null || today === null
    ? null
    : Math.max(today - boundaryDay + (boundaryStartsNextDay ? 1 : 0), 1);
}
