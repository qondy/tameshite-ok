import { runTest } from './_push';
import type { Req, Res } from './_push';

// アプリ名: ためしてOK
export default function handler(req: Req, res: Res): Promise<void> {
  return runTest(req, res, { title: 'ためしてOK', body: 'テスト通知です。この端末に通知が届いています。', tag: 'push-test' });
}
