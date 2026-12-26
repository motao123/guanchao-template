import { randomBytes } from "node:crypto";
import { getDb, json, adminDenied, clientIp, sameSecret, parseUa } from "./_core.js";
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
  verifyTotp,
  makeTotpSecret,
  totpUri,
  makeRecoveryCodes,
  hashRecovery,
  normRecovery,
  LOGIN_LOG_MAX,
  withLoginLog,
} from "./_auth.js";

/* 观潮 · 管理员账号与登录：POST /api/auth
   action:
     status           读取是否已初始化管理员账号
     setup            首次初始化管理员账号（账号 + 密码 + 验证码）
     login            账号 + 密码 + 验证码 登录，返回会话 token
     change-password  修改密码（需已登录，返回新 token） */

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

/* 追加一条登录记录（成功 / 失败、方式、浏览器与系统；不记录 IP），返回更新后的账号记录 */
async function recordLogin(db, auth, request, entry, strict = false) {
  try {
    const ua = parseUa(request.headers.get("user-agent") || "");
    const next = withLoginLog(auth, { t: Date.now(), ok: entry.ok, via: entry.via, b: ua.b, o: ua.o, note: entry.note || "" });
    await db.setJSON(AUTH_KEY, next);
    dropAuthCache();
    return next;
  } catch (err) {
    // 普通登录失败日志写不进去可以忽略；恢复码登录必须落盘成功，否则用过的恢复码会留在记录里可被重放
    if (strict) throw err;
    return auth;
  }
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

  try {
    if (action === "status") {
      const auth = await readAuth(db, { refresh: true });
      const on = !!(auth && auth.totp && auth.totp.enabled);
      return json({
        ok: true,
        initialized: !!auth,
        totp: on,
        recoveryLeft: on && Array.isArray(auth.totp.recovery) ? auth.totp.recovery.length : 0,
      });
    }

    if (action === "setup") {
      const existing = await readAuth(db, { refresh: true });
      if (existing) return bad("管理员账号已经设置过了，请直接登录。", 409);
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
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
      if (!userOk || !passOk) {
        await recordLogin(db, auth, request, { ok: false, via: "password", note: "账号或密码错误" });
        return bad("账号或密码不正确。", 401);
      }
      let via = "password";
      if (auth.totp && auth.totp.enabled) {
        const rawCode = String(body.totpCode || "").trim();
        if (!rawCode) {
          await recordLogin(db, auth, request, { ok: false, via: "totp", note: "未填写动态验证码" });
          return bad("请输入两步验证的动态验证码或恢复码。", 401);
        }
        const compact = rawCode.replace(/\s+/g, "");
        if (/^\d{6}$/.test(compact)) {
          if (!verifyTotp(auth.totp.secret, compact, now)) {
            await recordLogin(db, auth, request, { ok: false, via: "totp", note: "动态验证码错误" });
            return bad("动态验证码不正确，请核对手机时间后重试。", 401);
          }
          via = "totp";
        } else {
          // 非 6 位数字按备用恢复码校验：每个恢复码只能使用一次，用后从列表移除
          const h = hashRecovery(rawCode, auth.hashSalt);
          const list = Array.isArray(auth.totp.recovery) ? auth.totp.recovery : [];
          if (!h || !list.includes(h)) {
            const looks = /[A-Za-z-]/.test(rawCode) || normRecovery(rawCode).length === 8;
            await recordLogin(db, auth, request, { ok: false, via: "recovery", note: "恢复码不正确或已使用" });
            return bad(looks ? "恢复码不正确或已经用过。" : "动态验证码不正确，请核对手机时间后重试。", 401);
          }
          const rest = list.filter((x) => x !== h);
          const base = { ...auth, totp: { ...auth.totp, recovery: rest }, updatedAt: now };
          let next;
          try {
            next = await recordLogin(db, base, request, { ok: true, via: "recovery" }, true);
          } catch (err) {
            return bad("登录记录保存失败，请稍后重试。", 500);
          }
          const token = makeSessionToken(next, env, now);
          return json({ ok: true, token, username: next.username, recoveryUsed: true, recoveryLeft: rest.length });
        }
      }
      const next = await recordLogin(db, auth, request, { ok: true, via });
      const token = makeSessionToken(next, env, now);
      return json({ ok: true, token, username: next.username });
    }

    if (action === "login-log") {
      const denied = await adminDenied(request, env, body.token);
      if (denied) return bad(denied, 401);
      const auth = await readAuth(db, { refresh: true });
      if (!auth) return bad("管理员账号还没有设置。", 409);
      const list = Array.isArray(auth.logins) ? auth.logins.slice().reverse() : [];
      return json({ ok: true, logins: list.slice(0, LOGIN_LOG_MAX) });
    }

    if (action === "totp-setup") {
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
      const denied = await adminDenied(request, env, body.token);
      if (denied) return bad(denied, 401);
      const auth = await readAuth(db, { refresh: true });
      if (!auth) return bad("管理员账号还没有设置。", 409);
      if (auth.totp && auth.totp.enabled) return bad("两步验证已经开启。", 409);
      const secret = makeTotpSecret();
      const next = { ...auth, totp: { secret, enabled: false, createdAt: now }, updatedAt: now };
      await db.setJSON(AUTH_KEY, next);
      dropAuthCache();
      return json({ ok: true, secret, uri: totpUri(secret, auth.username) });
    }

    if (action === "totp-enable") {
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
      const denied = await adminDenied(request, env, body.token);
      if (denied) return bad(denied, 401);
      const auth = await readAuth(db, { refresh: true });
      if (!auth) return bad("管理员账号还没有设置。", 409);
      if (auth.totp && auth.totp.enabled) return bad("两步验证已经开启。", 409);
      if (!auth.totp || !auth.totp.secret) return bad("请先获取两步验证密钥。", 409);
      if (!verifyTotp(auth.totp.secret, body.totpCode, now)) return bad("动态验证码不正确，请核对手机时间后重试。", 400);
      const codes = makeRecoveryCodes(8);
      const recovery = codes.map((c) => hashRecovery(c, auth.hashSalt)).filter(Boolean);
      const next = { ...auth, totp: { ...auth.totp, enabled: true, enabledAt: now, recovery }, updatedAt: now };
      await db.setJSON(AUTH_KEY, next);
      dropAuthCache();
      return json({ ok: true, totp: true, recovery: codes });
    }

    if (action === "totp-recovery") {
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
      const denied = await adminDenied(request, env, body.token);
      if (denied) return bad(denied, 401);
      const auth = await readAuth(db, { refresh: true });
      if (!auth) return bad("管理员账号还没有设置。", 409);
      if (!auth.totp || !auth.totp.enabled) return bad("两步验证还没有开启。", 409);
      if (!verifyPassword(String(body.password || ""), auth.passSalt, auth.passHash)) return bad("当前密码不正确。", 400);
      const codes = makeRecoveryCodes(8);
      const recovery = codes.map((c) => hashRecovery(c, auth.hashSalt)).filter(Boolean);
      const next = { ...auth, totp: { ...auth.totp, recovery }, updatedAt: now };
      await db.setJSON(AUTH_KEY, next);
      dropAuthCache();
      return json({ ok: true, recovery: codes });
    }

    if (action === "totp-disable") {
      if (tooMany(ip, now)) return bad("尝试太频繁，请稍后再试。", 429);
      const denied = await adminDenied(request, env, body.token);
      if (denied) return bad(denied, 401);
      const auth = await readAuth(db, { refresh: true });
      if (!auth) return bad("管理员账号还没有设置。", 409);
      if (!auth.totp || !auth.totp.enabled) return bad("两步验证还没有开启。", 409);
      if (!verifyPassword(String(body.password || ""), auth.passSalt, auth.passHash)) return bad("当前密码不正确。", 400);
      const next = { ...auth, updatedAt: now };
      delete next.totp;
      await db.setJSON(AUTH_KEY, next);
      dropAuthCache();
      return json({ ok: true, totp: false });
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

    return bad("不支持的操作。");
  } catch (err) {
    return bad("操作失败，请稍后再试。", 500);
  }
}

export async function onRequestGet() {
  return json({ ok: false, error: "账号接口只接受 POST。" }, 405);
}
