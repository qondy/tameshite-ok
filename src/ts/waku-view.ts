// ためしてOKのワクワク画面部分（ランク・おためしガチャ・セット）。
// ユーザー入力（項目名・セット名）は textContent / value だけで表示する。
import { TryItem } from './types';
import {
  MAX_SET_ITEMS, MAX_SET_NAME, MAX_SETS, TrySet, createSet, deleteSet, subscribeSets, updateSet,
} from './sets';
import {
  GachaResult, activeMembers, comboDays, computeProgress, dayProgress, drawGacha,
} from './tameshite-waku';
import { celebrate, rarityLabelText, rarityOddsText, showPopup } from './wakuwaku';
import { createIdea } from './store';

export interface WakuDeps {
  getUid: () => string | null;
  getItems: () => TryItem[];
  todayKey: () => string;
  openTrial: (id: string) => void;
  showToast: (message: string) => void;
  openOverlay: (el: HTMLElement) => void;
  closeOverlay: (el: HTMLElement) => void;
  askConfirm: (title: string, text: string, okLabel: string, action: () => Promise<void>) => void;
  withLock: (key: string, fn: () => Promise<void>, errorMessage?: string) => Promise<unknown>;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} not found`);
  return el as T;
};

function el(tag: string, className = '', text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function btn(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

export function initWaku(deps: WakuDeps): {
  setUser: (uid: string | null) => void;
  render: () => void;
  onItemsChanged: () => void;
  afterCheck: (item: TryItem, date: string, on: boolean) => void;
} {
  const rankBox = $('rank-box');
  const gachaBox = $('gacha-box');
  const todaySets = $('today-sets');
  const setList = $('set-list');
  const setOverlay = $('set-modal-overlay');
  const setForm = $<HTMLFormElement>('set-form');
  const setTitleEl = $('set-modal-title');
  const setNameInput = $<HTMLInputElement>('input-set-name');
  const setPick = $('set-pick');

  let sets: TrySet[] = [];
  // おためし・セットの両方が読み込まれる前にランクを判定すると、途中の値で「ランクアップ」と誤判定してしまう
  let setsReady = false;
  let itemsReady = false;
  let unsubscribe: (() => void) | null = null;
  let editingId = '';
  const picked = new Set<string>();

  // ============================================================
  // ランク
  // ============================================================
  const rankKey = (): string => `tameshite-rank-${deps.getUid() ?? ''}`;

  function renderRank(): void {
    const p = computeProgress(deps.getItems(), sets);
    const r = p.rank;
    rankBox.textContent = '';
    const top = el('div', 'waku-rank__top');
    const title = el('div', 'waku-rank__title');
    title.append(el('span', 'waku-rank__lv', `Lv.${r.level}`), document.createTextNode(r.rank.name));
    top.append(title, el('div', 'waku-rank__xp', `${p.xp} XP`));
    const bar = el('div', 'waku-rank__bar');
    const fill = el('span', 'waku-rank__fill');
    fill.style.width = `${Math.round(r.ratio * 100)}%`;
    bar.append(fill);
    const next = el('div', 'waku-rank__next',
      r.next ? `次の「${r.next.name}」まで あと ${r.next.min - r.xp} XP（おためし開始 +10 / やった日 +2 / ふりかえり +15 / 習慣にした +30 / コンボの日 +5）` : '最高ランクです。これからも、気軽に試し続けましょう。');
    rankBox.append(top, bar, next);
  }

  /** ランクが上がっていたら、お祝いを出す（初回表示では出さない） */
  function checkRankUp(): void {
    const uid = deps.getUid();
    if (!uid || !setsReady || !itemsReady) return;
    const p = computeProgress(deps.getItems(), sets);
    let stored = -1;
    try {
      const raw = localStorage.getItem(rankKey());
      if (raw !== null) stored = Number(raw);
    } catch {
      // 保存できなくても動作には影響しない
    }
    if (Number.isFinite(stored) && stored >= 0 && p.rank.index > stored) {
      celebrate();
      showPopup(`ランクアップ！ ${p.rank.rank.name}`, `Lv.${p.rank.level} になりました。試した分だけ、世界が広がっています。`);
    }
    try {
      if (stored < p.rank.index) localStorage.setItem(rankKey(), String(p.rank.index));
    } catch {
      // 同上
    }
  }

  // ============================================================
  // おためしガチャ
  // ============================================================
  const gachaKey = (): string => `tameshite-gacha-${deps.todayKey()}`;
  let gacha: GachaResult | null = null;

  function loadGacha(): GachaResult | null {
    try {
      const raw = localStorage.getItem(gachaKey());
      if (!raw) return null;
      const v = JSON.parse(raw) as Partial<GachaResult>;
      if (!v || typeof v.title !== 'string' || typeof v.mini !== 'string' || typeof v.text !== 'string') return null;
      if (v.rarity !== 'common' && v.rarity !== 'rare' && v.rarity !== 'super') return null;
      if (v.kind !== 'own' && v.kind !== 'hint' && v.kind !== 'mission') return null;
      return {
        rarity: v.rarity, kind: v.kind, title: v.title.slice(0, 60), mini: v.mini.slice(0, 60), text: v.text.slice(0, 120),
        itemId: typeof v.itemId === 'string' ? v.itemId.slice(0, 40) : undefined,
      };
    } catch {
      return null;
    }
  }

  function renderGacha(): void {
    gachaBox.textContent = '';
    const wrap = el('div', 'waku-gacha');
    wrap.append(el('p', 'waku-gacha__lead', '何から試そう？ 迷ったら、ひとつ引いてみましょう。'));
    const draw = btn(gacha ? 'もう一度引く' : 'おためしを引く', 'waku-gacha__draw', () => {
      gacha = drawGacha(deps.getItems());
      try { localStorage.setItem(gachaKey(), JSON.stringify(gacha)); } catch { /* 保存できなくても表示はできる */ }
      renderGacha();
      if (gacha.rarity === 'super') celebrate(36);
    });
    draw.dataset.track = 'gacha_draw';
    wrap.append(draw);

    if (gacha) {
      const g = gacha;
      const card = el('div', `waku-card waku-card--${g.rarity}`);
      card.append(el('div', 'waku-card__rarity', rarityLabelText(g.rarity)));
      card.append(el('div', 'waku-card__title', g.title));
      if (g.mini) card.append(el('p', 'waku-card__text', `5分版：${g.mini}`));
      card.append(el('p', 'waku-card__text', g.text));
      const actions = el('div', 'waku-card__actions');
      if (g.kind === 'own' && g.itemId && deps.getItems().some((i) => i.id === g.itemId && i.status === 'idea')) {
        const go = btn('これを試す', 'btn btn--primary btn--sm', () => deps.openTrial(g.itemId!));
        go.dataset.track = 'gacha_use';
        actions.append(go);
      } else if (g.kind !== 'own') {
        const add = btn('リストに入れる', 'btn btn--primary btn--sm', () => {
          const uid = deps.getUid();
          if (!uid) return;
          void deps.withLock(`gacha-add:${g.title}`, async () => {
            await createIdea(uid, { title: g.title, mini: g.mini, memo: '' });
            deps.showToast('リストに入れました。「これを試す」から始められます');
          });
        });
        add.dataset.track = 'gacha_add';
        actions.append(add);
      }
      card.append(actions);
      wrap.append(card);
    }
    wrap.append(el('p', 'waku-gacha__odds', rarityOddsText()));
    gachaBox.append(wrap);
  }

  // ============================================================
  // セット（ビルド）
  // ============================================================
  function setCard(s: TrySet, compact: boolean): HTMLElement {
    const items = deps.getItems();
    const members = activeMembers(s, items);
    const today = deps.todayKey();
    const prog = dayProgress(s, items, today);
    const card = el('div', `set-card${compact ? ' set-card--compact' : ''}${prog.total >= 2 && prog.done === prog.total ? ' is-complete' : ''}`);
    const head = el('div', 'set-card__head');
    head.append(el('div', 'set-card__name', s.name));
    head.append(el('span', 'set-card__progress', prog.total === 0 ? 'メンバーなし' : `今日 ${prog.done} / ${prog.total}`));
    card.append(head);
    const chips = el('div', 'set-card__chips');
    for (const m of members) {
      chips.append(el('span', `set-chip${m.checks.has(today) ? ' is-done' : ''}`, m.title));
    }
    if (members.length === 0) chips.append(el('span', 'set-chip', '（おためし中・習慣の項目を選んでください）'));
    card.append(chips);
    const days = comboDays(s, items);
    card.append(el('p', 'set-card__combo', prog.total >= 2 && prog.done === prog.total ? 'コンボ達成！ 今日は全部できました' : `コンボ達成 ${days}日（セットの全部ができた日）`));
    if (!compact) {
      const actions = el('div', 'set-card__actions');
      actions.append(btn('編集', 'btn btn--ghost btn--sm', () => openSetEditor(s)));
      const del = btn('削除', 'btn btn--ghost btn--sm is-danger', () => {
        deps.askConfirm('セットを削除しますか？', `「${s.name}」を削除します。中の習慣やおためしは消えません。`, '削除する', async () => {
          const uid = deps.getUid();
          if (uid) await deleteSet(uid, s.id);
        });
      });
      actions.append(del);
      card.append(actions);
    }
    return card;
  }

  function renderSets(): void {
    setList.textContent = '';
    if (sets.length === 0) {
      setList.append(el('p', 'empty-state', 'セットはまだありません。おためし中・習慣を2〜5個組み合わせて、自分だけの「朝のセット」などを作れます。'));
    }
    for (const s of sets) setList.append(setCard(s, false));
    todaySets.textContent = '';
    const active = sets.filter((s) => activeMembers(s, deps.getItems()).length >= 2);
    todaySets.classList.toggle('hidden', active.length === 0);
    if (active.length > 0) {
      const head = el('div', 'section__head');
      head.append(el('h3', 'section__title', 'セット（コンボ）'), el('p', 'section__desc', 'セットの全部ができたら、コンボ達成です。'));
      todaySets.append(head);
      const list = el('div', 'card-list');
      for (const s of active) list.append(setCard(s, true));
      todaySets.append(list);
    }
    $('btn-set-new').toggleAttribute('disabled', false);
  }

  function renderPick(): void {
    setPick.textContent = '';
    const items = deps.getItems().filter((i) => i.status === 'trying' || i.status === 'habit');
    if (items.length === 0) {
      setPick.append(el('p', 'empty-state', 'おためし中・習慣の項目がまだありません。先に「やってみたい」から試し始めましょう。'));
      return;
    }
    for (const it of items) {
      const label = document.createElement('label');
      label.className = 'check-field';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = picked.has(it.id);
      cb.addEventListener('change', () => {
        if (cb.checked) {
          if (picked.size >= MAX_SET_ITEMS) {
            cb.checked = false;
            deps.showToast(`1つのセットには${MAX_SET_ITEMS}個までです`);
            return;
          }
          picked.add(it.id);
        } else {
          picked.delete(it.id);
        }
      });
      const span = el('span', '', `${it.title}（${it.status === 'habit' ? '習慣' : 'おためし中'}）`);
      label.append(cb, span);
      setPick.append(label);
    }
  }

  function openSetEditor(s?: TrySet): void {
    if (!s && sets.length >= MAX_SETS) { deps.showToast(`セットは${MAX_SETS}個までです`); return; }
    editingId = s?.id ?? '';
    picked.clear();
    s?.tryIds.forEach((id) => picked.add(id));
    setTitleEl.textContent = s ? 'セットを編集' : '新しいセットを組む';
    setNameInput.value = s?.name ?? '';
    setNameInput.maxLength = MAX_SET_NAME;
    renderPick();
    deps.openOverlay(setOverlay);
  }

  $('btn-set-new').addEventListener('click', () => openSetEditor());
  $('btn-set-close').addEventListener('click', () => deps.closeOverlay(setOverlay));
  $('btn-set-cancel').addEventListener('click', () => deps.closeOverlay(setOverlay));
  setForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const uid = deps.getUid();
    if (!uid) return;
    const name = setNameInput.value.trim();
    if (!name) { deps.showToast('セットの名前を入力してください'); setNameInput.focus(); return; }
    if (picked.size < 2) { deps.showToast('2つ以上選んでください'); return; }
    const ids = [...picked];
    void deps.withLock('set-save', async () => {
      if (editingId) await updateSet(uid, editingId, name, ids);
      else await createSet(uid, name, ids);
      deps.closeOverlay(setOverlay);
      deps.showToast('セットを保存しました');
    });
  });

  // ============================================================
  // まとめ
  // ============================================================
  function render(): void {
    renderRank();
    renderSets();
    if (!gacha) gacha = loadGacha();
    renderGacha();
  }

  function setUser(uid: string | null): void {
    unsubscribe?.();
    unsubscribe = null;
    sets = [];
    setsReady = false;
    itemsReady = false;
    gacha = null;
    deps.closeOverlay(setOverlay);
    if (!uid) return;
    unsubscribe = subscribeSets(
      uid,
      (list) => { sets = list; setsReady = true; render(); checkRankUp(); },
      () => deps.showToast('セットを読み込めませんでした'),
    );
  }

  /** おためしのデータが更新されたとき（表示の更新は renderAll 側で済んでいるので、ランクアップだけ確認する） */
  function onItemsChanged(): void {
    itemsReady = true;
    checkRankUp();
  }

  /** 「やった」を付けたあと、セットが全部そろったらコンボを祝う */
  function afterCheck(item: TryItem, date: string, on: boolean): void {
    if (!on || date !== deps.todayKey()) return;
    const items = deps.getItems();
    for (const s of sets) {
      if (!s.tryIds.includes(item.id)) continue;
      const before = dayProgress(s, items, date);
      const after = dayProgress(s, items, date, { id: item.id, date });
      if (after.total >= 2 && after.done === after.total && before.done < before.total) {
        celebrate(30);
        deps.showToast(`コンボ達成！「${s.name}」を全部できました`);
        return;
      }
    }
  }

  return { setUser, render, onItemsChanged, afterCheck };
}
