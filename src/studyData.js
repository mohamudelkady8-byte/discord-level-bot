import { dayKey } from './helpers.js';

// ---------------------------------------------------------------------
// امتحانات + مهام: دوال بسيطة بتقرأ بيانات العضو بس (من غير ديسكورد)
// ---------------------------------------------------------------------
const DAY_MS = 86_400_000;

export function daysUntil(key, now = Date.now()) {
  return Math.round(
    (Date.parse(`${key}T12:00:00Z`) - Date.parse(`${dayKey(now)}T12:00:00Z`)) / DAY_MS
  );
}

export function sortedExams(member, now = Date.now()) {
  const today = dayKey(now);

  return (member.exams ?? [])
    .filter((exam) => exam.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((exam) => ({ ...exam, days: daysUntil(exam.date, now) }));
}

export function nextExam(member, now = Date.now()) {
  return sortedExams(member, now)[0] ?? null;
}

// النص اللي بيظهر على كارت البروفايل (إنجليزي بس عشان الخط)
export function examProfileLabel(exam) {
  if (!exam) return null;

  const latin = /^[\x20-\x7E]+$/.test(exam.subject);

  if (latin) {
    const subject = exam.subject.toUpperCase().slice(0, 14);

    return exam.days === 0 ? `${subject} • TODAY` : `${subject} • ${exam.days}D`;
  }

  if (exam.days === 0) return 'EXAM TODAY';

  return `EXAM IN ${exam.days} ${exam.days === 1 ? 'DAY' : 'DAYS'}`;
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

// بيقبل: 2027-01-15 أو 15/1/2027 أو 15/1 (أقرب مرة جاية)
export function parseExamDate(input, now = Date.now()) {
  const text = input
    .trim()
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[.\-]/g, '/');

  const today = dayKey(now);
  let y;
  let m;
  let d;
  let match;

  if ((match = text.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/))) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) {
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = text.match(/^(\d{1,2})\/(\d{1,2})$/))) {
    [d, m] = [Number(match[1]), Number(match[2])];
    y = Number(today.slice(0, 4));

    const candidate = new Date(Date.UTC(y, m - 1, d, 12)).toISOString().slice(0, 10);

    if (candidate < today) y += 1;
  } else {
    return null;
  }

  const date = new Date(Date.UTC(y, m - 1, d, 12));

  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }

  const key = date.toISOString().slice(0, 10);

  if (key < today || daysUntil(key, now) > 730) return null;

  return key;
}

// المهام: المنجز بتاع أيام فاتت بيتمسح لوحده
export function cleanupTodos(member) {
  const today = dayKey();

  member.todos = (member.todos ?? []).filter(
    (task) => !(task.done && task.doneDay !== today)
  );

  return member.todos;
}

export function todoStats(member) {
  const list = cleanupTodos(member);

  return {
    done: list.filter((task) => task.done).length,
    total: list.length
  };
}
