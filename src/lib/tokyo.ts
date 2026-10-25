const WEEKDAY_JA = {
  Sun: "日",
  Mon: "月",
  Tue: "火",
  Wed: "水",
  Thu: "木",
  Fri: "金",
  Sat: "土",
} as const;

type WeekdayEn = keyof typeof WEEKDAY_JA;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function part(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes): string {
  return parts.find((item) => item.type === type)?.value ?? "";
}

/** `YYYY-MM-DDTHH:mm` を日本時間の壁時計として解釈する。 */
export function parseTokyoLocal(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return null;
  }

  const date = new Date(Date.UTC(year, month - 1, day, hour - 9, minute, 0, 0));
  if (Number.isNaN(date.getTime())) return null;

  const formatted = formatTokyoLocal(date);
  const expected = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}`;
  return formatted === expected ? date : null;
}

export function formatTokyoLocal(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  let hour = part(parts, "hour");
  if (hour === "24") hour = "00";

  return `${part(parts, "year")}-${part(parts, "month")}-${part(parts, "day")}T${hour}:${part(parts, "minute")}`;
}

export function tokyoDateString(date: Date): string {
  return formatTokyoLocal(date).slice(0, 10);
}

export function tokyoClock(date: Date): string {
  return formatTokyoLocal(date).slice(11, 16);
}

export function tokyoWeekday(date: Date): (typeof WEEKDAY_JA)[WeekdayEn] {
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    weekday: "short",
  }).format(date) as WeekdayEn;

  return WEEKDAY_JA[label];
}

export function minutesBetween(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 60000);
}

export function nextTokyoMidnight(date: Date): Date {
  const [year, month, day] = tokyoDateString(date).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1, -9, 0, 0, 0));
}

export function splitTokyoStay(entry: Date, exit: Date): { start: Date; end: Date }[] {
  const slices: { start: Date; end: Date }[] = [];
  let cursor = entry;

  while (cursor < exit) {
    const boundary = nextTokyoMidnight(cursor);
    const end = boundary < exit ? boundary : exit;
    slices.push({ start: cursor, end });
    cursor = end;
  }

  return slices;
}
