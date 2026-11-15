// ためしてOKのワクワク要素: ランク・おためしガチャ・セット（ビルド）のコンボ。
// 保存データは増やさず、おためしの記録（tries）とセット（sets）から計算する。
import { TryItem } from './types';
import { TrySet } from './sets';
import { HINTS } from './hints';
import { RankDef, RankState, rankOf, Rarity, rollRarity, pickOne } from './wakuwaku';

// ============================================================
// セットのコンボ
// ============================================================
/** セットの中で、いま動いている（おためし中・習慣の）メンバー */
export function activeMembers(set: TrySet, items: TryItem[]): TryItem[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  return set.tryIds
    .map((id) => byId.get(id))
    .filter((i): i is TryItem => Boolean(i) && (i!.status === 'trying' || i!.status === 'habit'));
}

export function dayProgress(set: TrySet, items: TryItem[], date: string, extra?: { id: string; date: string }): { done: number; total: number } {
  const members = activeMembers(set, items);
  const done = members.filter((m) => m.checks.has(date) || (extra && extra.id === m.id && extra.date === date)).length;
  return { done, total: members.length };
}

/** メンバーが2つ以上のセットで、全員が「やった」日の数 */
export function comboDays(set: TrySet, items: TryItem[]): number {
  const members = activeMembers(set, items);
  if (members.length < 2) return 0;
  let n = 0;
  members[0].checks.forEach((d) => {
    if (members.every((m) => m.checks.has(d))) n += 1;
  });
  return n;
}

export function totalComboDays(sets: TrySet[], items: TryItem[]): number {
  return sets.reduce((sum, s) => sum + comboDays(s, items), 0);
}

// ============================================================
// ランク（経験値）
// ============================================================
export const RANKS: RankDef[] = [
  { name: '好奇心の芽', min: 0 },
  { name: 'ためし人', min: 60 },
  { name: '実験家', min: 160 },
  { name: '開拓者', min: 320 },
  { name: '習慣の匠', min: 560 },
  { name: 'ためしの賢者', min: 900 },
];

export interface TryProgress {
  xp: number;
  rank: RankState;
}

/** おためしを始めた回数×10 + やった日数×2 + ふりかえり×15 + 習慣にした×30 + コンボの日×5 */
export function computeProgress(items: TryItem[], sets: TrySet[]): TryProgress {
  let xp = 0;
  for (const it of items) {
    xp += it.rounds * 10;
    xp += it.checks.size * 2;
    if (it.verdict !== null) xp += 15;
    if (it.status === 'habit') xp += 30;
  }
  xp += totalComboDays(sets, items) * 5;
  return { xp, rank: rankOf(xp, RANKS) };
}

// ============================================================
// おためしガチャ
// ============================================================
export interface GachaResult {
  rarity: Rarity;
  kind: 'own' | 'hint' | 'mission';
  title: string;
  mini: string;
  text: string;
  /** kind === 'own' のとき、リストの項目ID */
  itemId?: string;
}

const MISSIONS: { title: string; mini: string }[] = [
  { title: '知らない曲を1曲だけ聴く', mini: 'ふだん選ばないジャンルを1曲' },
  { title: '近所を5分、目的なしで歩く', mini: '玄関を出て、気になる方へ' },
  { title: '1日だけスマホを置いて食べる', mini: '最初の3口だけでもOK' },
  { title: '誰かに「ありがとう」を伝える', mini: 'ひとことのメッセージで' },
  { title: '昔の写真を1枚見返す', mini: '1枚だけ選んで眺める' },
  { title: '食べたことのないものを買う', mini: 'コンビニで1つだけ' },
  { title: '夕方に空を見上げる', mini: '1分間、空だけを見る' },
  { title: '1つだけ「やめてみる」を決める', mini: '今日だけやらないことを1つ' },
  { title: '紙に今の気持ちを書き出す', mini: '思いついた言葉を3つ' },
  { title: '行ったことのない道を通る', mini: '帰り道を1本だけ変える' },
];

export function drawGacha(items: TryItem[], rand: () => number = Math.random): GachaResult {
  const ideas = items.filter((i) => i.status === 'idea');
  const known = new Set(items.map((i) => i.title.trim()));
  const hints = HINTS.filter((h) => !known.has(h.title));
  let wanted = rollRarity(rand);

  const own = (): GachaResult | null => {
    if (ideas.length === 0) return null;
    // 古い候補ほど出やすい（寝かせたままの「やってみたい」を思い出す）
    const weighted: TryItem[] = [];
    for (const it of ideas) {
      const ageDays = Math.max(0, Math.floor((Date.now() - it.createdAt) / 86400000));
      const w = 1 + Math.min(4, Math.floor(ageDays / 7));
      for (let i = 0; i < w; i += 1) weighted.push(it);
    }
    const it = pickOne(weighted, rand)!;
    const ageDays = Math.floor((Date.now() - it.createdAt) / 86400000);
    return {
      rarity: 'common', kind: 'own', title: it.title, mini: it.mini, itemId: it.id,
      text: ageDays >= 14 ? 'しばらく眠っていた候補です。今日が出番かも？' : 'リストの中から、今日の一枚です。',
    };
  };
  const hint = (): GachaResult | null => {
    const h = pickOne(hints, rand);
    return h ? { rarity: 'rare', kind: 'hint', title: h.title, mini: h.mini, text: 'リストにまだない、新しい候補です。入れてみますか？' } : null;
  };
  const mission = (): GachaResult => {
    const m = pickOne(MISSIONS, rand)!;
    return { rarity: 'super', kind: 'mission', title: m.title, mini: m.mini, text: '特別なお題です。1日だけでも、試すと世界が少し変わります。' };
  };

  if (wanted === 'super') return mission();
  if (wanted === 'rare') {
    const h = hint();
    if (h) return h;
    wanted = 'common';
  }
  return own() ?? hint() ?? mission();
}
