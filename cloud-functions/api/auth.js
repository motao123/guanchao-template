import { randomBytes } from "node:crypto";
import { getDb, json, adminDenied, clientIp, sameSecret } from "./_core.js";
import {
  AUTH_KEY,
  readAuth,
  dropAuthCache,
  normalizeUsername,
  validPassword,
  hashPassword,
  verifyPassword,
  baseSecret,
  makeSessionToken,
  checkCaptcha,
} from "./_auth.js";

/* 观潮 · 管理员账号与登录：POST /api/auth
   action:
     status           读取是否已初始化、是否需要部署口令
     setup            首次初始化管理员账号（部署口令 + 账号 + 密码 + 验证码）
     login            账号 + 密码 + 验证码 登录，返回会话 token
     change-password  修改密码（需已登录，返回新 token）
     reset            用部署口令重设密码（需环境变量 ADMIN_TOKEN） */

/* 同一实例内限制尝试频率：每 IP 每分钟最多 30 次，挡住脚本爆破 */
const attempts = new Map();
function tooMany(ip, now) {
  if (!ip) return false;
  let b = attempts.get(ip);
  if (!b || now - b.at > 60 * 1000) {
    b = { at: now, n: 0 };
    attempts.set(ip, b);
    if (attempts.size > 4000) {
      for (const [k, v] of attempts) if (now - v.at > 120 * 1000) attempts.delete(k);
      if (attempts.size > 4000) attempts.clear();
    }
  }
  b.n += 1;
  return b.n > 30;
}

function bad(msg, status = 400) {
  return json({ ok: false, error: msg }, status);
}

export async function onRequestPost({ request, env }) {
  let body = {};
  try {
    body = await request.json();
  } catch (err) {
    body = {};
  }
  if (!body || typeof body !== "object") body = {};

  const action = String(body.action || "");
  const db = getDb();
  const now = Date.now();
  const ip = clientIp(request);
  const master = env && env.ADMIN_TOKEN;

  try {
    if (action === "status") {
      const auth = await readAuth(db, { refresh: true });
      return json({ ok: true, initialized: !!auth, needSetupToken: !!master });
    }

    if (action === "setup") {
      const existing = await readAuth(db, { refresh: true });
      if (existing) return bad("管理员账号已经设置过了，请直接登录。", 409);
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
      if (master && !sameSecret(String(body.setupToken || ""), master)) {
        return bad("部署口令不正确。", 401);
      }
      const username = normalizeUsername(body.username);
      if (!username) return bad("账号需为 2–24 位中文、字母、数字或下划线。");
      if (!validPassword(body.password)) return bad("密码长度需为 6–64 位。");
      const secret = baseSecret(env, existing);
      if (!checkCaptcha(secret, body.captchaId, body.captchaAnswer, now)) {
        return bad("验证码不正确或已过期，请重新获取。");
      }
      const { salt, hash } = hashPassword(body.password);
      const record = {
        v: 1,
        username,
        passSalt: salt,
        passHash: hash,
        hashSalt: randomBytes(24).toString("hex"),
        createdAt: now,
        updatedAt: now,
      };
      await db.setJSON(AUTH_KEY, record);
      dropAuthCache();
      const token = makeSessionToken(record, env, now);
      return json({ ok: true, token, username });
    }

    if (action === "login") {
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
      const auth = await readAuth(db, { refresh: true });
      if (!auth) return bad("管理员账号还没有设置，请先完成初始化。", 409);
      const secret = baseSecret(env, auth);
      if (!checkCaptcha(secret, body.captchaId, body.captchaAnswer, now)) {
        return bad("验证码不正确或已过期，请重新获取。");
      }
      const username = String(body.username || "").trim();
      const password = String(body.password || "");
      const userOk = !!username && sameSecret(username, auth.username);
      const passOk = verifyPassword(password, auth.passSalt, auth.passHash);
      if (!userOk || !passOk) return bad("账号或密码不正确。", 401);
      const token = makeSessionToken(auth, env, now);
      return json({ ok: true, token, username: auth.username });
    }

    if (action === "change-password") {
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
      const denied = await adminDenied(request, env, body.token);
      if (denied) return bad(denied, 401);
      const auth = await readAuth(db, { refresh: true });
      if (!auth) return bad("管理员账号还没有设置。", 409);
      const secret = baseSecret(env, auth);
      if (!checkCaptcha(secret, body.captchaId, body.captchaAnswer, now)) {
        return bad("验证码不正确或已过期，请重新获取。");
      }
      if (!verifyPassword(String(body.oldPassword || ""), auth.passSalt, auth.passHash)) {
        return bad("当前密码不正确。");
      }
      if (!validPassword(body.newPassword)) return bad("新密码长度需为 6–64 位。");
      const { salt, hash } = hashPassword(body.newPassword);
      const next = { ...auth, passSalt: salt, passHash: hash, updatedAt: now };
      await db.setJSON(AUTH_KEY, next);
      dropAuthCache();
      const token = makeSessionToken(next, env, now);
      return json({ ok: true, token, username: next.username });
    }

    if (action === "reset") {
      if (!master) return bad("没有配置部署口令，无法在线重设密码；请在 README 里查看重置方法。");
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
      const auth = await readAuth(db, { refresh: true });
      if (!auth) return bad("管理员账号还没有设置，请先完成初始化。", 409);
      if (!sameSecret(String(body.setupToken || ""), master)) return bad("部署口令不正确。", 401);
      const secret = baseSecret(env, auth);
      if (!checkCaptcha(secret, body.captchaId, body.captchaAnswer, now)) {
        return bad("验证码不正确或已过期，请重新获取。");
      }
      if (!validPassword(body.password)) return bad("新密码长度需为 6–64 位。");
      const { salt, hash } = hashPassword(body.password);
      const next = { ...auth, passSalt: salt, passHash: hash, updatedAt: now };
      await db.setJSON(AUTH_KEY, next);
      dropAuthCache();
      const token = makeSessionToken(next, env, now);
      return json({ ok: true, token, username: next.username });
    }

    return bad("不支持的操作。");
  } catch (err) {
    return bad("操作失败，请稍后再试。", 500);
  }
}

export async function onRequestGet() {
  return json({ ok: false, error: "账号接口只接受 POST。" }, 405);
}
