// 夜の通知の判定（Firestore に触れない小さな関数。push-cron.ts から使う）
import { daysBetween } from './_push';

/** 直近この日数に記録がない人には送らない（使っていない人を追いかけない） */
export const ACTIVE_DAYS = 30;

/** users/{uid}/tries/{id} のうち判定に使う分（checks は「やった日 YYYY-MM-DD → true」） */
export interface TryLike {
  title: string;
  status: string;
  trialStart: string | null;
  trialDays: number;
  retired: boolean;
  checks: string[];
}

/** 今日チェックする対象か（おためし期間中、または習慣） */
export function isActiveToday(t: TryLike, today: string): boolean {
  if (t.retired) return false;
  if (t.status === 'habit') return true;
  if (t.status !== 'trying' || !t.trialStart) return false;
  const idx = daysBetween(t.trialStart, today);
  return !Number.isNaN(idx) && idx >= 0 && idx < t.trialDays;
}

/**
 * 今夜の文面を決める。
 * おためし中・習慣のうち今日まだ「やった」がないものがあれば知らせる。
 * 全部やった・対象がない・直近30日に1回も記録がない → null（送らない）
 */
export function buildReminder(tries: TryLike[], today: string): string | null {
  const recent = tries.some((t) =>
    t.checks.some((d) => {
      const diff = daysBetween(d, today);
      return !Number.isNaN(diff) && diff >= 0 && diff <= ACTIVE_DAYS;
    }),
  );
  if (!recent) return null;
  const left = tries.filter((t) => isActiveToday(t, today) && !t.checks.includes(today));
  if (left.length === 0) return null;
  // おためし中のものを先に出す
  left.sort((a, b) => (a.status === 'trying' ? 0 : 1) - (b.status === 'trying' ? 0 : 1));
  const first = left[0];
  if (left.length === 1) {
    if (first.status === 'trying' && first.trialStart) {
      const idx = daysBetween(first.trialStart, today) + 1;
      return `おためし${idx}日目「${first.title}」。今日はやってみましたか？ 5分だけでもOKです。`;
    }
    return `「${first.title}」、今日はできましたか？ できたらタップして記録しましょう。`;
  }
  return `「${first.title}」など${left.length}つが、今日まだです。5分だけでも、やったらタップして記録しましょう。`;
}
