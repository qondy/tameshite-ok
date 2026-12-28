import { User } from 'firebase/auth';
import { onAuthChange, loginWithGoogle, logout } from './auth';
import { showToast, openOverlay, closeOverlay, textEl, button } from './ui';
import { submitFeedback } from './feedback';
import { todayKey, dateKey, labelOf, addDays, daysInMonth } from './dates';
import { HINTS, TRIAL_OPTIONS } from './hints';
import {
  subscribeTries, createIdea, updateIdea, startTrial, setCheck, judge, promoteToHabit,
  restHabit, deleteTry, setRetired, createRetired, retiredToIdea,
} from './store';
import {
  dayIndex, trialDone, trialEnd, isTrialOver, streak, recentRate, firstTriedOn, ayumi, AYUMI_MIN_DAYS, PeriodStats,
} from './stats';
import { TryItem, Verdict } from './types';
import { initClickTracking, track } from './analytics';
import { db } from './firebase';
import { mountPushPanel, forgetPushOnLogout } from './webpush';
import { initWaku } from './waku-view';

initClickTracking();

// ============================================================
// DOM refs
// ============================================================
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const loginScreen = $('login-screen');
const appEl = $('app');
const userInfo = $('user-info');
const userAvatar = $<HTMLImageElement>('user-avatar');
const userName = $('user-name');
const btnGoogleLogin = $<HTMLButtonElement>('btn-google-login');
const btnLogout = $<HTMLButtonElement>('btn-logout');
const pushBox = $('push-box');

const tabButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.tabs__btn'));
const panels = Array.from(document.querySelectorAll<HTMLElement>('.panel'));
const countList = $('count-list');
const countHabits = $('count-habits');

const todayDateEl = $('today-date');
const reviewList = $('review-list');
const todayTrials = $('today-trials');
const todayHabits = $('today-habits');
const ideaList = $('idea-list');
const habitList = $('habit-list');
const recordFilter = $('record-filter');
const recordList = $('record-list');
const statTried = $('stat-tried');
const statGood = $('stat-good');
const statHabit = $('stat-habit');
const recordSwitchButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.record-switch .segmented__btn'));
const ayumiView = $('ayumi-view');
const verdictView = $('verdict-view');
const ayumiCard = $('ayumi-card');
const ayumiList = $('ayumi-list');
const btnAyumiOrder = $<HTMLButtonElement>('btn-ayumi-order');
const retiredView = $('retired-view');
const retiredList = $('retired-list');
const countRetired = $('count-retired');
const btnRetiredAdd = $<HTMLButtonElement>('btn-retired-add');
const ideaRetiredWarn = $('idea-retired-warn');
const retireOverlay = $('retire-modal-overlay');
const retireForm = $<HTMLFormElement>('retire-form');
const retireModalTitle = $('retire-modal-title');
const retireTarget = $('retire-modal-target');
const retireTitleField = $('retire-title-field');
const inputRetireTitle = $<HTMLInputElement>('input-retire-title');
const inputRetireReason = $<HTMLTextAreaElement>('input-retire-reason');
const btnRetireSubmit = $<HTMLButtonElement>('btn-retire-submit');

const btnFab = $<HTMLButtonElement>('btn-fab');
const btnAddInline = $<HTMLButtonElement>('btn-add-inline');

const ideaOverlay = $('idea-modal-overlay');
const ideaForm = $<HTMLFormElement>('idea-form');
const ideaModalTitle = $('idea-modal-title');
const inputTitle = $<HTMLInputElement>('input-title');
const inputMini = $<HTMLInputElement>('input-mini');
const inputMemo = $<HTMLTextAreaElement>('input-memo');
const hintBox = $<HTMLDetailsElement>('hint-box');
const hintChips = $('hint-chips');
const btnIdeaSubmit = $<HTMLButtonElement>('btn-idea-submit');

const trialOverlay = $('trial-modal-overlay');
const trialTarget = $('trial-modal-target');
const trialOptions = $('trial-options');
const btnTrialStart = $<HTMLButtonElement>('btn-trial-start');

const judgeOverlay = $('judge-modal-overlay');
const judgeTarget = $('judge-modal-target');
const judgeSummary = $('judge-modal-summary');
const judgeOptions = $('judge-options');
const judgeHabitRow = $('judge-habit-row');
const inputJudgeHabit = $<HTMLInputElement>('input-judge-habit');
const inputJudgeNote = $<HTMLTextAreaElement>('input-judge-note');
const btnJudgeSave = $<HTMLButtonElement>('btn-judge-save');
const judgeRetireRow = $('judge-retire-row');
const inputJudgeRetire = $<HTMLInputElement>('input-judge-retire');

const habitOverlay = $('habit-modal-overlay');
const habitModalTitle = $('habit-modal-title');
const habitModalStats = $('habit-modal-stats');
const monthLabel = $('month-label');
const calendarGrid = $('calendar-grid');
const btnPrevMonth = $<HTMLButtonElement>('btn-prev-month');
const btnNextMonth = $<HTMLButtonElement>('btn-next-month');
const btnHabitDelete = $<HTMLButtonElement>('btn-habit-delete');
const btnHabitRest = $<HTMLButtonElement>('btn-habit-rest');

const confirmOverlay = $('confirm-dialog-overlay');
const confirmTitle = $('confirm-dialog-title');
const confirmText = $('confirm-dialog-text');
const btnConfirmCancel = $<HTMLButtonElement>('btn-confirm-cancel');
const btnConfirmOk = $<HTMLButtonElement>('btn-confirm-ok');

const feedbackBtn = $<HTMLButtonElement>('feedback-btn');
const feedbackOverlay = $('feedback-modal-overlay');
const inputFeedbackMessage = $<HTMLTextAreaElement>('input-feedback-message');
const btnFeedbackClose = $<HTMLButtonElement>('btn-feedback-close');
const btnFeedbackSend = $<HTMLButtonElement>('btn-feedback-send');

// ============================================================
// State
// ============================================================
type Tab = 'today' | 'list' | 'habits' | 'record';
type RecordFilter = 'all' | Verdict;
type RecordView = 'ayumi' | 'verdict' | 'retired';

interface State {
  uid: string | null;
  unsubscribe: (() => void) | null;
  items: TryItem[];
  loaded: boolean;
  tab: Tab;
  recordFilter: RecordFilter;
  recordView: RecordView;
  ayumiOldestFirst: boolean;
  editingId: string | null;
  trialId: string | null;
  trialDays: number;
  judgeId: string | null;
  judgeVerdict: Verdict | null;
  /** もうやらないにする対象（null は新しく書く） */
  retireId: string | null;
  habitId: string | null;
  viewYear: number;
  viewMonth: number;
  pending: Set<string>;
  confirmAction: (() => Promise<void>) | null;
}

const now = new Date();
const state: State = {
  uid: null,
  unsubscribe: null,
  items: [],
  loaded: false,
  tab: 'today',
  recordFilter: 'all',
  recordView: 'ayumi',
  ayumiOldestFirst: true,
  editingId: null,
  trialId: null,
  trialDays: 7,
  judgeId: null,
  judgeVerdict: null,
  retireId: null,
  habitId: null,
  viewYear: now.getFullYear(),
  viewMonth: now.getMonth(),
  pending: new Set(),
  confirmAction: null,
};

const VERDICT_LABEL: Record<Verdict, string> = { good: '合った', meh: '微妙', bad: '合わない' };
const VERDICT_DESC: Record<Verdict, string> = {
  good: 'また続けたい・しっくりきた',
  meh: '悪くないけど、いまいち',
  bad: '自分には合わなかった',
};

// ============================================================
// Helpers
// ============================================================
const findItem = (id: string | null): TryItem | undefined =>
  (id ? state.items.find((i) => i.id === id) : undefined);

const byStatus = (s: TryItem['status']): TryItem[] => state.items.filter((i) => i.status === s);

/** 同じキーの処理が進行中なら何もしない（二重送信防止） */
async function withLock(key: string, fn: () => Promise<void>, errorMessage = '保存に失敗しました。通信環境を確認してください'): Promise<boolean> {
  if (state.pending.has(key)) return false;
  state.pending.add(key);
  renderAll();
  try {
    await fn();
    return true;
  } catch (err) {
    console.error(err);
    showToast(errorMessage);
    return false;
  } finally {
    state.pending.delete(key);
    renderAll();
  }
}

function askConfirm(title: string, text: string, okLabel: string, action: () => Promise<void>): void {
  confirmTitle.textContent = title;
  confirmText.textContent = text;
  btnConfirmOk.textContent = okLabel;
  state.confirmAction = action;
  openOverlay(confirmOverlay);
}

function emptyState(text: string): HTMLElement {
  return textEl('p', 'empty-state', text);
}

function toggleCheck(item: TryItem, date: string): void {
  if (!state.uid) return;
  const uid = state.uid;
  const on = !item.checks.has(date);
  void withLock(`check:${item.id}:${date}`, async () => {
    await setCheck(uid, item.id, date, on);
    waku.afterCheck(item, date, on);
    if (on && date === todayKey()) showToast(item.status === 'habit' ? 'できた！ 今日もナイスです' : 'やってみた！ その一歩がえらい');
  });
}

function checkButton(item: TryItem, date: string): HTMLButtonElement {
  const done = item.checks.has(date);
  const b = button(done ? 'やった' : 'やった？', `check-btn${done ? ' is-done' : ''}`, () => toggleCheck(item, date));
  b.setAttribute('aria-pressed', String(done));
  b.disabled = state.pending.has(`check:${item.id}:${date}`);
  return b;
}

/** 直近 n 日のドット（左が古い） */
function dots(item: TryItem, from: string, n: number, today: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'dots';
  for (let i = 0; i < n; i++) {
    const d = addDays(from, i);
    const dot = document.createElement('span');
    dot.className = 'dots__dot';
    if (item.checks.has(d)) dot.classList.add('is-done');
    if (d === today) dot.classList.add('is-today');
    if (d > today) dot.classList.add('is-future');
    dot.title = labelOf(d);
    wrap.appendChild(dot);
  }
  return wrap;
}

function miniLine(item: TryItem): HTMLElement | null {
  return item.mini ? textEl('p', 'item-card__mini', `5分版：${item.mini}`) : null;
}

function append(parent: HTMLElement, ...children: (HTMLElement | null)[]): void {
  children.forEach((c) => { if (c) parent.appendChild(c); });
}

// ============================================================
// Render
// ============================================================
function renderTabs(): void {
  tabButtons.forEach((b) => {
    const on = b.dataset.tab === state.tab;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', String(on));
  });
  panels.forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== state.tab));
  const ideas = byStatus('idea').length;
  const habits = byStatus('habit').length;
  countList.textContent = ideas ? String(ideas) : '';
  countHabits.textContent = habits ? String(habits) : '';
}

function renderToday(): void {
  const today = todayKey();
  todayDateEl.textContent = labelOf(today);
  const trying = byStatus('trying');
  const habits = byStatus('habit');

  // ふりかえり待ち
  reviewList.replaceChildren();
  trying.filter((i) => isTrialOver(i, today)).forEach((item) => {
    const card = document.createElement('div');
    card.className = 'review-card';
    append(
      card,
      textEl('p', 'review-card__label', 'おためし期間が終わりました'),
      textEl('p', 'review-card__title', item.title),
      textEl('p', 'review-card__meta', `${item.trialDays}日間のうち ${trialDone(item)}日やりました`),
      button('ふりかえる', 'btn btn--primary btn--sm', () => openJudge(item.id)),
    );
    reviewList.appendChild(card);
  });

  // おためし中
  todayTrials.replaceChildren();
  const active = trying.filter((i) => !isTrialOver(i, today));
  if (!active.length) {
    const empty = emptyState(trying.length
      ? 'おためし中のことは、上でふりかえりを待っています。'
      : 'いまおためし中のことはありません。「やってみたい」リストから1つ選んで試してみましょう。');
    if (!trying.length) {
      const go = button('リストを見る', 'btn btn--ghost btn--sm', () => setTab('list'));
      empty.appendChild(document.createElement('br'));
      empty.appendChild(go);
    }
    todayTrials.appendChild(empty);
  }
  active.forEach((item) => {
    const start = item.trialStart as string;
    const idx = Math.min(Math.max(dayIndex(start, today), 1), item.trialDays);
    const card = document.createElement('div');
    card.className = 'item-card item-card--trial';
    const body = document.createElement('div');
    body.className = 'item-card__body';
    append(
      body,
      textEl('p', 'item-card__badge', `おためし ${idx}日目 / ${item.trialDays}日`),
      textEl('p', 'item-card__title', item.title),
      miniLine(item),
      dots(item, start, item.trialDays, today),
    );
    const side = document.createElement('div');
    side.className = 'item-card__side';
    append(side, checkButton(item, today), button('早めにふりかえる', 'text-btn', () => openJudge(item.id)));
    append(card, body, side);
    todayTrials.appendChild(card);
  });

  // 習慣
  todayHabits.replaceChildren();
  if (!habits.length) {
    todayHabits.appendChild(emptyState('まだ習慣はありません。試して「合った」ものが、ここに育っていきます。'));
  }
  habits.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'item-card';
    const body = document.createElement('div');
    body.className = 'item-card__body';
    const s = streak(item.checks, today);
    append(
      body,
      textEl('p', 'item-card__title', item.title),
      textEl('p', 'item-card__meta', s ? `${s}日連続` : '今日から、また1日目'),
    );
    const side = document.createElement('div');
    side.className = 'item-card__side';
    side.appendChild(checkButton(item, today));
    append(card, body, side);
    todayHabits.appendChild(card);
  });
}

function renderIdeas(): void {
  ideaList.replaceChildren();
  const ideas = byStatus('idea');
  if (!ideas.length) {
    ideaList.appendChild(emptyState(state.loaded
      ? 'まだ何もありません。「ちょっと気になる」くらいのことで十分です。ヒントから選ぶこともできます。'
      : '読み込み中…'));
    return;
  }
  ideas.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'item-card item-card--idea';
    const body = document.createElement('div');
    body.className = 'item-card__body';
    append(
      body,
      textEl('p', 'item-card__title', item.title),
      miniLine(item),
      item.memo ? textEl('p', 'item-card__memo', item.memo) : null,
    );
    const actions = document.createElement('div');
    actions.className = 'item-card__actions';
    append(
      actions,
      button('おためし開始', 'btn btn--primary btn--sm', () => openTrial(item.id)),
      button('編集', 'btn btn--ghost btn--sm', () => openIdea(item.id)),
      button('削除', 'btn btn--ghost btn--sm is-danger', () => confirmDelete(item)),
    );
    append(card, body, actions);
    ideaList.appendChild(card);
  });
}

function renderHabits(): void {
  habitList.replaceChildren();
  const today = todayKey();
  const habits = byStatus('habit');
  if (!habits.length) {
    habitList.appendChild(emptyState('まだ習慣はありません。おためしで「合った」と判定すると、ここで育てられます。'));
    return;
  }
  habits.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'item-card item-card--habit';
    const body = document.createElement('button');
    body.type = 'button';
    body.className = 'item-card__body item-card__body--btn';
    body.addEventListener('click', () => openHabit(item.id));
    const r = recentRate(item, today);
    const s = streak(item.checks, today);
    const stats = document.createElement('div');
    stats.className = 'habit-stats';
    append(
      stats,
      textEl('span', 'habit-stats__item', `連続 ${s}日`),
      textEl('span', 'habit-stats__item', `直近${r.total}日の達成率 ${r.rate}%`),
    );
    append(
      body,
      textEl('p', 'item-card__title', item.title),
      stats,
      dots(item, addDays(today, -13), 14, today),
    );
    const side = document.createElement('div');
    side.className = 'item-card__side';
    side.appendChild(checkButton(item, today));
    append(card, body, side);
    habitList.appendChild(card);
  });
}

function renderRecord(): void {
  const judged = state.items.filter((i) => i.verdict !== null);
  statTried.textContent = String(state.items.filter((i) => i.rounds > 0).length);
  statGood.textContent = String(judged.filter((i) => i.verdict === 'good').length);
  statHabit.textContent = String(byStatus('habit').length);

  recordFilter.replaceChildren();
  const filters: { key: RecordFilter; label: string }[] = [
    { key: 'all', label: 'すべて' },
    { key: 'good', label: VERDICT_LABEL.good },
    { key: 'meh', label: VERDICT_LABEL.meh },
    { key: 'bad', label: VERDICT_LABEL.bad },
  ];
  filters.forEach((f) => {
    const n = f.key === 'all' ? judged.length : judged.filter((i) => i.verdict === f.key).length;
    const b = button(`${f.label} ${n}`, `chip${state.recordFilter === f.key ? ' is-active' : ''}`, () => {
      state.recordFilter = f.key;
      renderRecord();
    });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(state.recordFilter === f.key));
    recordFilter.appendChild(b);
  });

  recordList.replaceChildren();
  const list = judged.filter((i) => state.recordFilter === 'all' || i.verdict === state.recordFilter);
  if (!list.length) {
    recordList.appendChild(emptyState('ふりかえりをすると、ここに試したきろくがたまっていきます。'));
    return;
  }
  list.forEach((item) => {
    const v = item.verdict as Verdict;
    const card = document.createElement('div');
    card.className = 'item-card item-card--record';
    const body = document.createElement('div');
    body.className = 'item-card__body';
    const head = document.createElement('div');
    head.className = 'item-card__head';
    append(
      head,
      textEl('span', `verdict-pill verdict-pill--${v}`, VERDICT_LABEL[v]),
      item.status === 'habit' ? textEl('span', 'status-pill', '習慣にしている') : null,
      item.status === 'trying' ? textEl('span', 'status-pill', 'もう一度おためし中') : null,
      item.retired ? textEl('span', 'retired-pill', 'もうやらない') : null,
    );
    const meta = item.trialStart
      ? `${labelOf(item.trialStart)}から${item.trialDays}日間・${trialDone(item)}日やった${item.rounds > 1 ? `・${item.rounds}回目` : ''}`
      : '';
    append(
      body,
      head,
      textEl('p', 'item-card__title', item.title),
      meta ? textEl('p', 'item-card__meta', meta) : null,
      item.verdictNote ? textEl('p', 'item-card__memo', item.verdictNote) : null,
    );
    const actions = document.createElement('div');
    actions.className = 'item-card__actions';
    if (item.status === 'judged') {
      if (v === 'good') {
        actions.appendChild(button('習慣にする', 'btn btn--primary btn--sm', () => doPromote(item)));
      }
      actions.appendChild(button('もう一度試す', 'btn btn--ghost btn--sm', () => openTrial(item.id)));
      if (v !== 'good' && !item.retired) {
        actions.appendChild(button('もうやらない', 'btn btn--ghost btn--sm', () => openRetire(item.id)));
      }
      actions.appendChild(button('削除', 'btn btn--ghost btn--sm is-danger', () => confirmDelete(item)));
    }
    append(card, body, actions.childElementCount ? actions : null);
    recordList.appendChild(card);
  });
}

function renderHabitModal(): void {
  const item = findItem(state.habitId);
  if (!item || item.status !== 'habit') {
    if (state.habitId) {
      state.habitId = null;
      closeOverlay(habitOverlay);
    }
    return;
  }
  const today = todayKey();
  habitModalTitle.textContent = item.title;
  const r = recentRate(item, today);
  habitModalStats.replaceChildren();
  append(
    habitModalStats,
    textEl('span', 'mini-stats__item', `連続 ${streak(item.checks, today)}日`),
    textEl('span', 'mini-stats__item', `直近${r.total}日 ${r.done}日できた（${r.rate}%）`),
    textEl('span', 'mini-stats__item', `通算 ${item.checks.size}日`),
  );

  const y = state.viewYear;
  const m = state.viewMonth;
  monthLabel.textContent = `${y}年${m + 1}月`;
  btnNextMonth.disabled = y > now.getFullYear() || (y === now.getFullYear() && m >= new Date().getMonth());
  calendarGrid.replaceChildren();
  const first = new Date(y, m, 1).getDay();
  for (let i = 0; i < first; i++) {
    calendarGrid.appendChild(document.createElement('span'));
  }
  for (let d = 1; d <= daysInMonth(y, m); d++) {
    const key = dateKey(new Date(y, m, d));
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'calendar__day';
    cell.textContent = String(d);
    if (item.checks.has(key)) cell.classList.add('is-done');
    if (key === today) cell.classList.add('is-today');
    if (key > today) {
      cell.disabled = true;
      cell.classList.add('is-future');
    } else {
      cell.disabled = state.pending.has(`check:${item.id}:${key}`);
      cell.setAttribute('aria-pressed', String(item.checks.has(key)));
      cell.setAttribute('aria-label', `${labelOf(key)}${item.checks.has(key) ? '（やった）' : ''}`);
      cell.addEventListener('click', () => toggleCheck(item, key));
    }
    calendarGrid.appendChild(cell);
  }
}

// ============================================================
// あゆみ（はじめのころといまの比較＋試したこと一覧）
// ============================================================
const shortDate = (key: string): string => {
  const [, m, d] = key.split('-').map(Number);
  return `${m}/${d}`;
};

function compareRow(label: string, unit: string, before: number, after: number): HTMLElement {
  const row = document.createElement('div');
  row.className = 'compare__row';
  const diff = after - before;
  append(
    row,
    textEl('span', 'compare__label', label),
    textEl('span', 'compare__value', `${before}${unit}`),
    textEl('span', 'compare__arrow', '→'),
    textEl('span', 'compare__value compare__value--now', `${after}${unit}`),
    textEl('span', `compare__diff${diff > 0 ? ' is-up' : ''}`, diff > 0 ? `+${diff}` : diff === 0 ? '±0' : String(diff)),
  );
  return row;
}

function compareHeadRow(className: string, before: string, after: string): HTMLElement {
  const row = document.createElement('div');
  row.className = `compare__row ${className}`;
  append(
    row,
    textEl('span', 'compare__label', ''),
    textEl('span', 'compare__value', before),
    textEl('span', 'compare__arrow', ''),
    textEl('span', 'compare__value compare__value--now', after),
    textEl('span', 'compare__diff', ''),
  );
  return row;
}

function ayumiMessage(first: PeriodStats, recent: PeriodStats): string {
  const d = recent.activeDays - first.activeDays;
  if (d > 0) return `はじめのころより、動けた日が${d}日増えています。`;
  if (d === 0) return recent.activeDays > 0 ? 'はじめのころと同じペースで続いています。' : 'またひとつ、気軽に試してみませんか。';
  return '数より、試しつづけていることが前進です。休んだぶん、また気軽に。';
}

function renderAyumiCard(): void {
  ayumiCard.replaceChildren();
  const today = todayKey();
  const a = ayumi(state.items, today);
  if (!a) {
    ayumiCard.appendChild(emptyState('はじめてのおためしを始めると、ここにあなたのあゆみが記録されていきます。'));
    return;
  }
  const firstItem = state.items
    .filter((i) => firstTriedOn(i) === a.origin)
    .sort((x, y) => x.createdAt - y.createdAt)[0];
  const head = document.createElement('div');
  head.className = 'ayumi__head';
  append(
    head,
    textEl('p', 'ayumi__label', 'はじめの一歩'),
    textEl('p', 'ayumi__first', `${labelOf(a.origin)}「${firstItem?.title ?? ''}」`),
    textEl('p', 'ayumi__days', `そこから ${a.dayCount}日目`),
  );
  ayumiCard.appendChild(head);

  if (!a.first || !a.recent || !a.span) {
    ayumiCard.appendChild(textEl('p', 'ayumi__note', `あと${AYUMI_MIN_DAYS - a.dayCount}日で、はじめのころの自分といまの自分を比べられるようになります。`));
    return;
  }
  const compare = document.createElement('div');
  compare.className = 'compare';
  append(
    compare,
    compareHeadRow('compare__row--head', `はじめの${a.span}日`, `いまの${a.span}日`),
    compareHeadRow('compare__row--range', `${shortDate(a.first.from)}〜${shortDate(a.first.to)}`, `${shortDate(a.recent.from)}〜${shortDate(a.recent.to)}`),
    compareRow('動けた日', '日', a.first.activeDays, a.recent.activeDays),
    compareRow('やった回数', '回', a.first.checks, a.recent.checks),
    compareRow('試し始めたこと', '個', a.first.started, a.recent.started),
  );
  append(ayumiCard, compare, textEl('p', 'ayumi__message', ayumiMessage(a.first, a.recent)));
}

function statusLabel(item: TryItem): { text: string; cls: string } {
  if (item.retired && item.status === 'judged') return { text: 'もうやらない', cls: 'retired-pill' };
  if (item.status === 'habit') return { text: '習慣', cls: 'status-pill status-pill--habit' };
  if (item.status === 'trying') return { text: 'おためし中', cls: 'status-pill' };
  if (item.verdict) return { text: VERDICT_LABEL[item.verdict], cls: `verdict-pill verdict-pill--${item.verdict}` };
  return { text: '試した', cls: 'status-pill' };
}

function renderAyumiList(): void {
  ayumiList.replaceChildren();
  const tried = state.items
    .filter((i) => firstTriedOn(i))
    .sort((a, b) => (firstTriedOn(a) as string).localeCompare(firstTriedOn(b) as string) || a.createdAt - b.createdAt);
  btnAyumiOrder.textContent = state.ayumiOldestFirst ? '古い順' : '新しい順';
  btnAyumiOrder.dataset.sort = state.ayumiOldestFirst ? 'asc' : 'desc';
  btnAyumiOrder.classList.toggle('hidden', tried.length < 2);
  if (!tried.length) {
    ayumiList.appendChild(emptyState('まだ試したことはありません。「やってみたい」から1つ選んで、おためしを始めてみましょう。'));
    return;
  }
  // 番号は常に「試した順」。並び順を変えても #1 がはじめの一歩
  const numbered = tried.map((item, i) => ({ item, no: i + 1 }));
  if (!state.ayumiOldestFirst) numbered.reverse();

  let currentMonth = '';
  let group: HTMLOListElement | null = null;
  numbered.forEach(({ item, no }) => {
    const first = firstTriedOn(item) as string;
    const month = first.slice(0, 7);
    if (!group || month !== currentMonth) {
      currentMonth = month;
      const [y, m] = month.split('-').map(Number);
      ayumiList.appendChild(textEl('h4', 'timeline__month', `${y}年${m}月`));
      group = document.createElement('ol');
      group.className = 'timeline__list';
      ayumiList.appendChild(group);
    }
    const pill = statusLabel(item);
    const top = document.createElement('div');
    top.className = 'timeline__top';
    append(
      top,
      textEl('span', 'timeline__no', `#${no}`),
      textEl('span', 'timeline__date', labelOf(first)),
      textEl('span', pill.cls, pill.text),
    );
    const meta = [`やった ${item.checks.size}日`];
    if (item.rounds > 1) meta.push(`${item.rounds}回試した`);
    const li = document.createElement('li');
    li.className = 'timeline__item';
    append(
      li,
      top,
      textEl('p', 'timeline__title', item.title),
      textEl('p', 'timeline__meta', meta.join('・')),
      item.verdictNote ? textEl('p', 'timeline__note', item.verdictNote) : null,
    );
    group.appendChild(li);
  });
}

function renderRecordView(): void {
  recordSwitchButtons.forEach((b) => {
    const on = b.dataset.view === state.recordView;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', String(on));
  });
  ayumiView.classList.toggle('hidden', state.recordView !== 'ayumi');
  verdictView.classList.toggle('hidden', state.recordView !== 'verdict');
  retiredView.classList.toggle('hidden', state.recordView !== 'retired');
  renderAyumiCard();
  renderAyumiList();
  renderRetired();
}

// ============================================================
// もうやらないリスト
// ============================================================
const retiredItems = (): TryItem[] => state.items
  .filter((i) => i.retired && i.status === 'judged')
  .sort((a, b) => (b.retiredOn ?? '').localeCompare(a.retiredOn ?? '') || b.createdAt - a.createdAt);

function renderRetired(): void {
  const list = retiredItems();
  countRetired.textContent = list.length ? String(list.length) : '';
  retiredList.replaceChildren();
  if (!list.length) {
    retiredList.appendChild(emptyState('まだありません。試して「合わない」とわかったことは、ここに入れておくと同じことで迷わなくなります。'));
    return;
  }
  list.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'item-card item-card--record item-card--retired';
    const body = document.createElement('div');
    body.className = 'item-card__body';
    const head = document.createElement('div');
    head.className = 'item-card__head';
    append(
      head,
      textEl('span', 'retired-pill', 'もうやらない'),
      item.verdict ? textEl('span', `verdict-pill verdict-pill--${item.verdict}`, VERDICT_LABEL[item.verdict]) : null,
      item.retiredOn ? textEl('span', 'item-card__date', `${labelOf(item.retiredOn)}に決めた`) : null,
    );
    const meta = item.rounds > 0
      ? `${item.trialDays}日間試して、${item.checks.size}日やった${item.rounds > 1 ? `（${item.rounds}回試した）` : ''}`
      : '試す前から合わないとわかっていたこと';
    append(
      body,
      head,
      textEl('p', 'item-card__title', item.title),
      textEl('p', 'item-card__meta', meta),
      item.retireReason ? textEl('p', 'retired-reason', item.retireReason) : null,
    );
    const actions = document.createElement('div');
    actions.className = 'item-card__actions';
    append(
      actions,
      button(item.retireReason ? '理由を直す' : '理由を書く', 'btn btn--ghost btn--sm', () => openRetire(item.id)),
      item.rounds > 0
        ? button('リストから外す', 'btn btn--ghost btn--sm', () => confirmUnretire(item))
        : button('やっぱり試してみる', 'btn btn--ghost btn--sm', () => confirmUnretire(item)),
      button('削除', 'btn btn--ghost btn--sm is-danger', () => confirmDelete(item)),
    );
    append(card, body, actions);
    retiredList.appendChild(card);
  });
}

/** id があればその項目を「もうやらない」に（入っていれば理由の編集）、null なら新しく書く */
function openRetire(id: string | null): void {
  const item = findItem(id);
  state.retireId = item ? item.id : null;
  const editing = !!item?.retired;
  retireModalTitle.textContent = editing ? '合わなかった理由' : 'もうやらないこと';
  btnRetireSubmit.textContent = editing ? '保存する' : 'もうやらないに入れる';
  retireTarget.textContent = item?.title ?? '';
  retireTarget.classList.toggle('hidden', !item);
  retireTitleField.classList.toggle('hidden', !!item);
  inputRetireTitle.value = '';
  inputRetireReason.value = item ? (item.retireReason || item.verdictNote) : '';
  openOverlay(retireOverlay);
  (item ? inputRetireReason : inputRetireTitle).focus();
}

function closeRetire(): void {
  state.retireId = null;
  closeOverlay(retireOverlay);
}

function confirmUnretire(item: TryItem): void {
  if (!state.uid) return;
  const uid = state.uid;
  const toIdea = item.rounds === 0;
  askConfirm(
    toIdea ? 'やっぱり試してみますか？' : 'リストから外しますか？',
    toIdea
      ? `「${item.title}」を「やってみたい」リストに移します。いまの自分なら、合うかもしれません。`
      : `「${item.title}」を「もうやらない」から外します。試したきろくは「判定別」に残ります。`,
    toIdea ? 'リストに移す' : '外す',
    async () => {
      await withLock(`retire:${item.id}`, async () => {
        if (toIdea) await retiredToIdea(uid, item.id);
        else await setRetired(uid, item.id, false, '', todayKey());
        showToast(toIdea ? '「やってみたい」に移しました' : 'リストから外しました');
      });
    },
  );
}

retireForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!state.uid) return;
  const uid = state.uid;
  const item = findItem(state.retireId);
  const reason = inputRetireReason.value.trim().slice(0, 200);
  const title = inputRetireTitle.value.trim().slice(0, 40);
  if (!item && !title) {
    showToast('もうやらないことを入力してください');
    inputRetireTitle.focus();
    return;
  }
  const wasRetired = !!item?.retired;
  btnRetireSubmit.disabled = true;
  void withLock(`retire:${item?.id ?? 'new'}`, async () => {
    const today = todayKey();
    if (item) await setRetired(uid, item.id, true, reason, wasRetired && item.retiredOn ? item.retiredOn : today);
    else await createRetired(uid, title, reason, today);
    closeRetire();
    showToast(wasRetired ? '保存しました' : 'もうやらないに入れました。自分のことがひとつわかりました');
  }).finally(() => { btnRetireSubmit.disabled = false; });
});

/** 「やってみたい」に書こうとしていることが、もうやらないリストにあれば知らせる */
const normalizeTitle = (t: string): string => t.normalize('NFKC').toLowerCase().replace(/[\s　、。・！!？?]/g, '');

function updateRetiredWarn(): void {
  const q = normalizeTitle(inputTitle.value);
  const hit = q.length >= 2
    ? retiredItems().find((i) => {
      const t = normalizeTitle(i.title);
      return t.length >= 2 && (t === q || t.includes(q) || q.includes(t));
    })
    : undefined;
  if (!hit || state.editingId === hit.id) {
    ideaRetiredWarn.classList.add('hidden');
    ideaRetiredWarn.textContent = '';
    return;
  }
  ideaRetiredWarn.textContent = `「${hit.title}」は前に「もうやらない」にしています。${hit.retireReason ? `理由：${hit.retireReason}` : ''} それでも試すなら、やり方を変えてみるのもアリです。`;
  ideaRetiredWarn.classList.remove('hidden');
}

// ワクワク要素（ランク・おためしガチャ・セット）。renderAll() から呼ばれるので先に初期化する
const waku = initWaku({
  getUid: () => state.uid,
  getItems: () => state.items,
  todayKey,
  openTrial: (id) => openTrial(id),
  showToast,
  openOverlay,
  closeOverlay,
  askConfirm,
  withLock,
});

function renderAll(): void {
  renderTabs();
  waku.render();
  renderToday();
  renderIdeas();
  renderHabits();
  renderRecord();
  renderRecordView();
  renderHabitModal();
}

function setTab(tab: Tab): void {
  state.tab = tab;
  renderTabs();
  window.scrollTo({ top: 0 });
}

// ============================================================
// Idea modal
// ============================================================
function openIdea(id: string | null): void {
  state.editingId = id;
  const item = findItem(id);
  ideaModalTitle.textContent = item ? 'やってみていいことを編集' : 'やってみていいこと';
  btnIdeaSubmit.textContent = item ? '保存する' : 'リストに入れる';
  inputTitle.value = item?.title ?? '';
  inputMini.value = item?.mini ?? '';
  inputMemo.value = item?.memo ?? '';
  hintBox.open = false;
  hintBox.classList.toggle('hidden', !!item);
  updateRetiredWarn();
  openOverlay(ideaOverlay);
  inputTitle.focus();
}

function closeIdea(): void {
  state.editingId = null;
  closeOverlay(ideaOverlay);
}

function renderHints(): void {
  hintChips.replaceChildren();
  HINTS.forEach((h) => {
    hintChips.appendChild(button(h.title, 'chip', () => {
      inputTitle.value = h.title;
      inputMini.value = h.mini;
      updateRetiredWarn();
      inputTitle.focus();
    }));
  });
}

ideaForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!state.uid) return;
  const uid = state.uid;
  const input = {
    title: inputTitle.value.trim().slice(0, 40),
    mini: inputMini.value.trim().slice(0, 60),
    memo: inputMemo.value.trim().slice(0, 200),
  };
  if (!input.title) {
    showToast('やってみたいことを入力してください');
    inputTitle.focus();
    return;
  }
  const editingId = state.editingId;
  btnIdeaSubmit.disabled = true;
  void withLock('idea-form', async () => {
    if (editingId) await updateIdea(uid, editingId, input);
    else await createIdea(uid, input);
    closeIdea();
    showToast(editingId ? '保存しました' : 'リストに入れました');
    if (!editingId && state.tab !== 'list') setTab('list');
  }).finally(() => { btnIdeaSubmit.disabled = false; });
});

// ============================================================
// Trial modal
// ============================================================
function renderTrialOptions(): void {
  trialOptions.replaceChildren();
  TRIAL_OPTIONS.forEach((o) => {
    const b = button(o.label, `segmented__btn${state.trialDays === o.days ? ' is-active' : ''}`, () => {
      state.trialDays = o.days;
      renderTrialOptions();
    });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(state.trialDays === o.days));
    trialOptions.appendChild(b);
  });
}

function openTrial(id: string): void {
  const item = findItem(id);
  if (!item) return;
  state.trialId = id;
  state.trialDays = item.rounds > 0 ? item.trialDays : 7;
  trialTarget.textContent = item.title;
  renderTrialOptions();
  openOverlay(trialOverlay);
}

function closeTrial(): void {
  state.trialId = null;
  closeOverlay(trialOverlay);
}

btnTrialStart.addEventListener('click', () => {
  const item = findItem(state.trialId);
  if (!state.uid || !item) return;
  const uid = state.uid;
  const days = state.trialDays;
  btnTrialStart.disabled = true;
  void withLock(`trial:${item.id}`, async () => {
    const today = todayKey();
    await startTrial(uid, item.id, days, today, item.rounds, firstTriedOn(item) ?? today);
    closeTrial();
    showToast('おためしスタート！ まずは今日、5分だけでも');
    setTab('today');
  }).finally(() => { btnTrialStart.disabled = false; });
});

// ============================================================
// Judge modal
// ============================================================
function renderJudgeOptions(): void {
  judgeOptions.replaceChildren();
  (['good', 'meh', 'bad'] as Verdict[]).forEach((v) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `verdict-option verdict-option--${v}${state.judgeVerdict === v ? ' is-active' : ''}`;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(state.judgeVerdict === v));
    append(b, textEl('span', 'verdict-option__label', VERDICT_LABEL[v]), textEl('span', 'verdict-option__desc', VERDICT_DESC[v]));
    b.addEventListener('click', () => {
      if (state.judgeVerdict !== v) inputJudgeRetire.checked = v === 'bad';
      state.judgeVerdict = v;
      renderJudgeOptions();
    });
    judgeOptions.appendChild(b);
  });
  judgeHabitRow.classList.toggle('hidden', state.judgeVerdict !== 'good');
  judgeRetireRow.classList.toggle('hidden', state.judgeVerdict !== 'bad' && state.judgeVerdict !== 'meh');
  btnJudgeSave.disabled = state.judgeVerdict === null;
}

function openJudge(id: string): void {
  const item = findItem(id);
  if (!item) return;
  state.judgeId = id;
  state.judgeVerdict = null;
  judgeTarget.textContent = item.title;
  const today = todayKey();
  const end = trialEnd(item);
  const elapsed = item.trialStart ? Math.min(dayIndex(item.trialStart, today), item.trialDays) : 0;
  judgeSummary.textContent = end && today > end
    ? `${item.trialDays}日間のうち ${trialDone(item)}日やりました。`
    : `${elapsed}日目までに ${trialDone(item)}日やりました。早めにふりかえってもOKです。`;
  inputJudgeHabit.checked = true;
  inputJudgeRetire.checked = false;
  inputJudgeNote.value = '';
  renderJudgeOptions();
  openOverlay(judgeOverlay);
}

function closeJudge(): void {
  state.judgeId = null;
  closeOverlay(judgeOverlay);
}

btnJudgeSave.addEventListener('click', () => {
  const item = findItem(state.judgeId);
  const verdict = state.judgeVerdict;
  if (!state.uid || !item || !verdict) return;
  const uid = state.uid;
  const toHabit = verdict === 'good' && inputJudgeHabit.checked;
  const retire = verdict !== 'good' && inputJudgeRetire.checked;
  const note = inputJudgeNote.value.trim().slice(0, 200);
  btnJudgeSave.disabled = true;
  void withLock(`judge:${item.id}`, async () => {
    await judge(uid, item.id, verdict, note, toHabit, retire, todayKey());
    closeJudge();
    showToast(toHabit ? '習慣に昇格しました！'
      : retire ? 'もうやらないリストに入れました。合わないとわかったのも前進です'
        : verdict === 'good' ? 'きろくしました。いつでも習慣にできます' : '試したきろくに残しました。試せたことが前進です');
  }).finally(() => { btnJudgeSave.disabled = state.judgeVerdict === null; });
});

// ============================================================
// Habit modal / actions
// ============================================================
function openHabit(id: string): void {
  state.habitId = id;
  const d = new Date();
  state.viewYear = d.getFullYear();
  state.viewMonth = d.getMonth();
  openOverlay(habitOverlay);
  renderHabitModal();
}

function closeHabit(): void {
  state.habitId = null;
  closeOverlay(habitOverlay);
}

function shiftMonth(delta: number): void {
  const d = new Date(state.viewYear, state.viewMonth + delta, 1);
  state.viewYear = d.getFullYear();
  state.viewMonth = d.getMonth();
  renderHabitModal();
}

function doPromote(item: TryItem): void {
  if (!state.uid) return;
  const uid = state.uid;
  void withLock(`promote:${item.id}`, async () => {
    await promoteToHabit(uid, item.id, todayKey());
    showToast('習慣に昇格しました！');
  });
}

function confirmDelete(item: TryItem): void {
  askConfirm('削除しますか？', `「${item.title}」と、その記録を削除します。元に戻せません。`, '削除する', async () => {
    if (!state.uid) return;
    const uid = state.uid;
    await withLock(`delete:${item.id}`, async () => {
      await deleteTry(uid, item.id);
      showToast('削除しました');
    }, '削除に失敗しました。通信環境を確認してください');
  });
}

btnHabitDelete.addEventListener('click', () => {
  const item = findItem(state.habitId);
  if (!item) return;
  closeHabit();
  confirmDelete(item);
});

btnHabitRest.addEventListener('click', () => {
  const item = findItem(state.habitId);
  if (!item || !state.uid) return;
  const uid = state.uid;
  askConfirm('おやすみしますか？', `「${item.title}」を習慣から外して「きろく」に移します。記録は残り、あとから「もう一度試す」こともできます。`, 'おやすみする', async () => {
    await withLock(`rest:${item.id}`, async () => {
      await restHabit(uid, item.id);
      closeHabit();
      showToast('おやすみにしました。またいつでも');
    });
  });
});

// ============================================================
// Events
// ============================================================
tabButtons.forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab as Tab)));
recordSwitchButtons.forEach((b) => b.addEventListener('click', () => {
  state.recordView = b.dataset.view as RecordView;
  renderRecordView();
}));
btnRetiredAdd.addEventListener('click', () => openRetire(null));
$('btn-retire-close').addEventListener('click', closeRetire);
$('btn-retire-cancel').addEventListener('click', closeRetire);
inputTitle.addEventListener('input', updateRetiredWarn);
btnAyumiOrder.addEventListener('click', () => {
  state.ayumiOldestFirst = !state.ayumiOldestFirst;
  renderAyumiList();
});
btnFab.addEventListener('click', () => openIdea(null));
btnAddInline.addEventListener('click', () => openIdea(null));
$('btn-idea-close').addEventListener('click', closeIdea);
$('btn-idea-cancel').addEventListener('click', closeIdea);
$('btn-trial-close').addEventListener('click', closeTrial);
$('btn-trial-cancel').addEventListener('click', closeTrial);
$('btn-judge-close').addEventListener('click', closeJudge);
$('btn-judge-cancel').addEventListener('click', closeJudge);
$('btn-habit-close').addEventListener('click', closeHabit);
btnPrevMonth.addEventListener('click', () => shiftMonth(-1));
btnNextMonth.addEventListener('click', () => shiftMonth(1));

btnConfirmCancel.addEventListener('click', () => {
  state.confirmAction = null;
  closeOverlay(confirmOverlay);
});
btnConfirmOk.addEventListener('click', async () => {
  const action = state.confirmAction;
  state.confirmAction = null;
  closeOverlay(confirmOverlay);
  if (action) await action();
});

// 背景クリックで閉じる
const overlayClosers: [HTMLElement, () => void][] = [
  [ideaOverlay, closeIdea],
  [trialOverlay, closeTrial],
  [judgeOverlay, closeJudge],
  [retireOverlay, closeRetire],
  [habitOverlay, closeHabit],
  [confirmOverlay, () => { state.confirmAction = null; closeOverlay(confirmOverlay); }],
  [feedbackOverlay, () => closeOverlay(feedbackOverlay)],
];
overlayClosers.forEach(([overlay, close]) => {
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = overlayClosers.find(([o]) => o.classList.contains('is-open'));
  if (open) open[1]();
});

// Feedback
feedbackBtn.addEventListener('click', () => {
  openOverlay(feedbackOverlay);
  inputFeedbackMessage.focus();
});
btnFeedbackClose.addEventListener('click', () => closeOverlay(feedbackOverlay));
btnFeedbackSend.addEventListener('click', async () => {
  const message = inputFeedbackMessage.value.trim();
  if (!message) {
    showToast('メッセージを入力してください');
    return;
  }
  if (btnFeedbackSend.disabled) return;
  btnFeedbackSend.disabled = true;
  btnFeedbackSend.textContent = '送信中…';
  const ok = await submitFeedback(message);
  btnFeedbackSend.disabled = false;
  btnFeedbackSend.textContent = '送信する';
  if (ok) {
    inputFeedbackMessage.value = '';
    closeOverlay(feedbackOverlay);
    showToast('送信しました。ありがとうございます！');
  } else {
    showToast('送信に失敗しました。時間をおいて再度お試しください');
  }
});

// 日付が変わったら表示を更新（開きっぱなし対策）
let lastDay = todayKey();
window.setInterval(() => {
  const t = todayKey();
  if (t !== lastDay) {
    lastDay = t;
    renderAll();
  }
}, 60000);

// ============================================================
// Auth
// ============================================================
btnGoogleLogin.addEventListener('click', async () => {
  if (btnGoogleLogin.disabled) return;
  btnGoogleLogin.disabled = true;
  try {
    await loginWithGoogle();
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
      console.error(err);
      showToast('ログインに失敗しました。もう一度お試しください');
    }
  } finally {
    btnGoogleLogin.disabled = false;
  }
});

let loggingOut = false;
btnLogout.addEventListener('click', async () => {
  if (loggingOut) return;
  loggingOut = true;
  try {
    // この端末に前の人の通知が届き続けないよう、ログアウトの前に通知の登録を外す
    if (state.uid) await forgetPushOnLogout(db, state.uid);
    await logout();
  } catch (err) {
    console.error(err);
    showToast('ログアウトに失敗しました');
  } finally {
    loggingOut = false;
  }
});

let unmountPush: (() => void) | null = null;

function onLogin(user: User): void {
  state.uid = user.uid;
  loginScreen.classList.add('hidden');
  appEl.classList.remove('hidden');
  userInfo.classList.remove('hidden');
  userAvatar.src = user.photoURL ?? '';
  userAvatar.classList.toggle('hidden', !user.photoURL);
  userAvatar.alt = user.displayName ?? '';
  userName.textContent = user.displayName ?? '';
  waku.setUser(user.uid);
  state.unsubscribe = subscribeTries(user.uid, (items) => {
    state.items = items;
    state.loaded = true;
    renderAll();
    waku.onItemsChanged();
  }, (err) => {
    console.error(err);
    showToast('データの読み込みに失敗しました。再読み込みしてください');
  });
  unmountPush?.();
  unmountPush = mountPushPanel({
    box: pushBox,
    db,
    user,
    description: '毎晩21時ごろ、おためし中・習慣のうち今日まだ「やった」がないときにお知らせします。',
    onTrack: (name) => track(name),
  });
  renderAll();
}

function onLogout(): void {
  waku.setUser(null);
  state.unsubscribe?.();
  state.unsubscribe = null;
  unmountPush?.();
  unmountPush = null;
  state.uid = null;
  state.items = [];
  state.loaded = false;
  [ideaOverlay, trialOverlay, judgeOverlay, retireOverlay, habitOverlay, confirmOverlay].forEach(closeOverlay);
  appEl.classList.add('hidden');
  loginScreen.classList.remove('hidden');
  userInfo.classList.add('hidden');
}

renderHints();
onAuthChange((user) => (user ? onLogin(user) : onLogout()));
