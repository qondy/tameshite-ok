// 毎晩21時ごろ（Vercel Cron・UTC 12時）、おためし中・習慣のうち今日まだ「やった」がないものを知らせる
import { runCron } from './_push';
import type { Req, Res } from './_push';
import { buildReminder } from './_reminder';
import type { TryLike } from './_reminder';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function handler(req: Req, res: Res): Promise<void> {
  return runCron(req, res, async (db, uid, today) => {
    const snap = await db.collection('users').doc(uid).collection('tries').get();
    const tries: TryLike[] = [];
    snap.forEach((d) => {
      const data = d.data();
      if (typeof data.title !== 'string' || !data.title) return;
      const checks =
        data.checks && typeof data.checks === 'object'
          ? Object.entries(data.checks as Record<string, unknown>)
              .filter(([k, v]) => v === true && DATE_RE.test(k))
              .map(([k]) => k)
          : [];
      tries.push({
        title: data.title,
        status: typeof data.status === 'string' ? data.status : 'idea',
        trialStart: typeof data.trialStart === 'string' && DATE_RE.test(data.trialStart) ? data.trialStart : null,
        trialDays: typeof data.trialDays === 'number' && data.trialDays > 0 ? Math.floor(data.trialDays) : 7,
        retired: data.retired === true,
        checks,
      });
    });
    const body = buildReminder(tries, today);
    if (!body) return null;
    return { title: 'ためしてOK', body, tag: 'daily-reminder' };
  });
}
