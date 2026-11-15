// セット（ビルド）: おためし中・習慣の中から2〜5個を組み合わせて、名前をつけて保存する。
// データ: users/{uid}/sets/{id}
import {
  collection, doc, onSnapshot, addDoc, updateDoc, deleteDoc, serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';

export const MAX_SET_NAME = 24;
export const MAX_SET_ITEMS = 5;
export const MAX_SETS = 20;

export interface TrySet {
  id: string;
  name: string;
  tryIds: string[];
  createdAt: number;
}

const setsCol = (uid: string) => collection(db, 'users', uid, 'sets');
const setDocRef = (uid: string, id: string) => doc(db, 'users', uid, 'sets', id);

function cleanIds(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 40).slice(0, MAX_SET_ITEMS);
}

export function subscribeSets(uid: string, onData: (sets: TrySet[]) => void, onError: (e: Error) => void): () => void {
  return onSnapshot(setsCol(uid), (snap) => {
    const list: TrySet[] = [];
    snap.forEach((d) => {
      const data = d.data();
      if (typeof data.name !== 'string') return;
      const created = data.createdAt && typeof data.createdAt.toMillis === 'function' ? data.createdAt.toMillis() : Date.now();
      list.push({ id: d.id, name: data.name.slice(0, MAX_SET_NAME), tryIds: cleanIds(data.tryIds), createdAt: created });
    });
    list.sort((a, b) => b.createdAt - a.createdAt);
    onData(list);
  }, onError);
}

export async function createSet(uid: string, name: string, tryIds: string[]): Promise<void> {
  await addDoc(setsCol(uid), { name: name.trim().slice(0, MAX_SET_NAME), tryIds: cleanIds(tryIds), createdAt: serverTimestamp() });
}

export function updateSet(uid: string, id: string, name: string, tryIds: string[]): Promise<void> {
  return updateDoc(setDocRef(uid, id), { name: name.trim().slice(0, MAX_SET_NAME), tryIds: cleanIds(tryIds) });
}

export function deleteSet(uid: string, id: string): Promise<void> {
  return deleteDoc(setDocRef(uid, id));
}
