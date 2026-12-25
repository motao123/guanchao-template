import { getDb, json } from "./_core.js";
import { readAuth, baseSecret, makeCaptcha } from "./_auth.js";

/* 观潮 · 图形验证码：GET /api/captcha → { id, svg }
   无状态：答案与过期时间签在 id 里，5 分钟内有效 */

export async function onRequestGet({ env }) {
  try {
    const db = getDb();
    const auth = await readAuth(db);
    const secret = baseSecret(env, auth);
    const { id, svg } = makeCaptcha(secret, Date.now());
    return json({ ok: true, id, svg });
  } catch (err) {
    return json({ ok: false, error: "验证码生成失败，请稍后再试。" }, 500);
  }
}

export async function onRequestPost() {
  return json({ ok: false, error: "验证码接口只接受 GET。" }, 405);
}
