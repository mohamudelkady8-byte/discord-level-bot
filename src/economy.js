// إعدادات العملات في مكان واحد (عدّل الأرقام براحتك)
export const COINS_PER_STUDY_MINUTE = 1;
export const STREAK_BONUS_PER_DAY = 10;
export const STREAK_BONUS_CAP = 100;
export const LEVEL_UP_BONUS = 50;
export const MESSAGE_COINS = 2;
export const TASK_COINS = 5;
export const TASK_COINS_DAILY_CAP = 30;

export function addCoins(member, amount) {
  member.coins = Math.max(0, (member.coins ?? 0) + Math.floor(amount));

  return member.coins;
}

export function studyCoins(ms) {
  return Math.floor(Math.max(0, ms) / 60_000) * COINS_PER_STUDY_MINUTE;
}

export function streakBonus(streak) {
  return Math.min(STREAK_BONUS_CAP, STREAK_BONUS_PER_DAY * streak);
}
