export const xpForLevel = (level) =>
  5 * level * level + 50 * level + 100;

export function levelOf(totalXp = 0) {
  let level = 0;
  let rest = Math.max(0, Number(totalXp) || 0);

  while (rest >= xpForLevel(level)) {
    rest -= xpForLevel(level);
    level++;
  }

  return {
    level,
    into: rest,
    needed: xpForLevel(level)
  };
}

export function getMember(settings, userId) {
  settings.members ??= {};
  const member = settings.members[userId] ??= {};

  member.xp ??= 0;
  member.last ??= 0;
  member.messages ??= 0;
  member.studyMs ??= 0;
  member.studySessions ??= 0;
  member.days ??= {};
  member.streak ??= 0;
  member.bestStreak ??= 0;
  member.lastStreakDay ??= null;
  member.coins ??= 0;
  member.theme ??= 'galaxy';
  member.themes ??= ['galaxy'];
  member.exams ??= [];
  member.todos ??= [];
  member.taskCoins ??= { day: null, n: 0 };
  member.ownedRoles ??= [];

  return member;
}

// ترتيب العضو في السيرفر + إجمالي الأعضاء
export function getRank(settings, userId) {
  const sorted = Object.entries(settings.members ?? {})
    .sort((a, b) => (b[1].xp ?? 0) - (a[1].xp ?? 0));

  const position = sorted.findIndex(([id]) => id === userId);

  return {
    rank: position === -1 ? 0 : position + 1,
    total: sorted.length
  };
}

export function getStudyRoom(settings, channelId) {
  settings.studyRooms ??= {};

  const room = settings.studyRooms[channelId] ??= {
    focusMinutes: 25,
    breakMinutes: 5,
    style: 'night',
    panelMessageId: null,
    timer: null
  };

  room.focusMinutes ??= 25;
  room.breakMinutes ??= 5;
  room.style ??= 'night';
  room.panelMessageId ??= null;
  room.timer ??= null;

  return room;
}

export function formatStudyTime(ms = 0) {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes} دقيقة`;
  if (minutes === 0) return `${hours} ساعة`;

  return `${hours} ساعة و${minutes} دقيقة`;
}

export function formatClock(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function roundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.closePath();
}

export function seeded(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------
// الستريك + وقت المذاكرة الأسبوعي
// ---------------------------------------------------------------------
export const TIMEZONE = 'Africa/Cairo';

// أقل وقت مذاكرة في اليوم عشان اليوم يتحسب في الستريك
export const STREAK_MIN_MS = 10 * 60_000;

export function dayKey(ms = Date.now()) {
  return new Date(ms).toLocaleDateString('en-CA', { timeZone: TIMEZONE });
}

export function shiftDay(key, delta) {
  const date = new Date(`${key}T12:00:00Z`);

  date.setUTCDate(date.getUTCDate() + delta);

  return date.toISOString().slice(0, 10);
}

// بتسجل وقت المذاكرة في يوم النهاردة وتحدّث الستريك
export function addStudyTime(member, ms, at = Date.now()) {
  const result = { streakUp: false, streak: member.streak ?? 0 };

  if (!(ms > 0)) return result;

  member.days ??= {};

  const today = dayKey(at);

  member.days[today] = (member.days[today] ?? 0) + ms;

  const cutoff = shiftDay(today, -14);

  for (const key of Object.keys(member.days)) {
    if (key < cutoff) delete member.days[key];
  }

  if (
    member.days[today] >= STREAK_MIN_MS &&
    member.lastStreakDay !== today
  ) {
    member.streak = member.lastStreakDay === shiftDay(today, -1)
      ? (member.streak ?? 0) + 1
      : 1;

    member.lastStreakDay = today;
    member.bestStreak = Math.max(member.bestStreak ?? 0, member.streak);

    result.streakUp = true;
    result.streak = member.streak;
  }

  return result;
}

export function getStreak(member, now = Date.now()) {
  const today = dayKey(now);
  const alive =
    member.lastStreakDay === today ||
    member.lastStreakDay === shiftDay(today, -1);

  return {
    streak: alive ? member.streak ?? 0 : 0,
    best: member.bestStreak ?? 0,
    studiedToday: member.lastStreakDay === today
  };
}

// مجموع وقت المذاكرة في آخر 7 أيام (شامل النهاردة)
export function weeklyStudyMs(member, now = Date.now()) {
  const from = shiftDay(dayKey(now), -6);

  return Object.entries(member.days ?? {})
    .filter(([key]) => key >= from)
    .reduce((sum, [, ms]) => sum + ms, 0);
}
