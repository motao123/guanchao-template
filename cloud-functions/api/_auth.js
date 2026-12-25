import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";

/* 观潮 · 账号体系工具：管理员账号（meta/auth.json）、密码哈希、会话 token、图形验证码
   所有签名与哈希只依赖 node:crypto，不引入外部服务。 */

export const AUTH_KEY = "meta/auth.json";

/* ---------- 管理员账号记录（实例内缓存，写入后 dropAuthCache） ---------- */

let authCache = { at: 0, value: null };

export function dropAuthCache() {
  authCache = { at: 0, value: null };
}

export async function readAuth(db, { refresh = false } = {}) {
  const now = Date.now();
  if (!refresh && authCache.value && now - authCache.at < 5000) return authCache.value;
  let value = null;
  try {
    value = await db.get(AUTH_KEY, { type: "json", consistency: "strong" });
  } catch (err) {
    value = null;
  }
  if (!value || typeof value !== "object" || !value.passHash || !value.username) value = null;
  // 只缓存已初始化的记录；未初始化时每次现读，避免部署后首次初始化被缓存挡住
  authCache = value ? { at: now, value } : { at: 0, value: null };
  return value;
}

/* ---------- 账号 / 密码规则 ---------- */

export function normalizeUsername(raw) {
  const s = String(raw == null ? "" : raw).trim();
  if (!/^[A-Za-z0-9_\u4e00-\u9fa5]{2,24}$/.test(s)) return null;
  return s;
}

export function validPassword(raw) {
  const s = String(raw == null ? "" : raw);
  return s.length >= 6 && s.length <= 64;
}

export function hashPassword(password, saltHex) {
  const salt = saltHex || randomBytes(16).toString("hex");
  const hash = scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex");
  return { salt, hash };
}

export function verifyPassword(password, salt, hash) {
  try {
    const got = scryptSync(String(password), String(salt), 32, { N: 16384, r: 8, p: 1 });
    const want = Buffer.from(String(hash), "hex");
    return got.length === want.length && timingSafeEqual(got, want);
  } catch (err) {
    return false;
  }
}

export function pwdVerOf(auth) {
  return String((auth && auth.passHash) || "").slice(0, 8);
}

/* ---------- 基础密钥：优先环境变量 HASH_SALT，否则用初始化时生成的随机盐 ---------- */

export function baseSecret(env, auth) {
  return (env && env.HASH_SALT) || (auth && auth.hashSalt) || "guanchao-2026-fallback";
}

function purposeKey(secret, purpose) {
  return createHmac("sha256", String(secret)).update("guanchao|" + purpose).digest();
}

/* ---------- 签名 token（无状态，HMAC 校验） ---------- */

export function signPayload(secret, purpose, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", purposeKey(secret, purpose)).update(body).digest("base64url");
  return body + "." + sig;
}

export function verifyPayload(secret, purpose, token, nowMs = Date.now()) {
  try {
    const s = String(token || "");
    const i = s.indexOf(".");
    if (i <= 0 || i === s.length - 1) return null;
    const body = s.slice(0, i);
    const sig = s.slice(i + 1);
    const want = createHmac("sha256", purposeKey(secret, purpose)).update(body).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(want);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || typeof payload !== "object") return null;
    if (payload.exp && Number(payload.exp) < nowMs) return null;
    return payload;
  } catch (err) {
    return null;
  }
}

export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;

export function makeSessionToken(auth, env, now = Date.now()) {
  const secret = baseSecret(env, auth);
  const payload = {
    u: auth.username,
    v: pwdVerOf(auth),
    iat: now,
    exp: now + SESSION_TTL_MS,
    n: randomBytes(6).toString("hex"),
  };
  return signPayload(secret, "session", payload);
}

export function verifySessionToken(auth, env, token, now = Date.now()) {
  if (!auth) return null;
  const secret = baseSecret(env, auth);
  const payload = verifyPayload(secret, "session", token, now);
  if (!payload) return null;
  if (payload.u !== auth.username || payload.v !== pwdVerOf(auth)) return null;
  return payload;
}

/* ---------- 访客哈希（与站点数据绑定；salt 来自环境变量或初始化盐）
   scope 传入「年-月」（按月加盐轮换）：同月内可做跨天去重与回访识别，次月自动换新。 */

export function visitorHashWithSalt(salt, siteId, scope, ip, ua) {
  return createHmac("sha256", String(salt || ""))
    .update(`${scope}|${siteId}|${ip || "-"}|${ua || "-"}`)
    .digest("hex")
    .slice(0, 14);
}

/* ---------- 图形验证码：4 位数字，七段笔画字形 + 干扰线，SVG 中不含 <text> ---------- */

const SEG = {
  t: [3, 3, 21, 3],
  tl: [3, 5, 3, 18],
  tr: [21, 5, 21, 18],
  m: [3, 19, 21, 19],
  bl: [3, 21, 3, 34],
  br: [21, 21, 21, 34],
  b: [3, 36, 21, 36],
};

const DIGIT_SEGS = {
  "0": ["t", "tl", "tr", "bl", "br", "b"],
  "1": ["tr", "br"],
  "2": ["t", "tr", "m", "bl", "b"],
  "3": ["t", "tr", "m", "br", "b"],
  "4": ["tl", "tr", "m", "br"],
  "5": ["t", "tl", "m", "br", "b"],
  "6": ["t", "tl", "m", "bl", "br", "b"],
  "7": ["t", "tr", "br"],
  "8": ["t", "tl", "tr", "m", "bl", "br", "b"],
  "9": ["t", "tl", "tr", "m", "br", "b"],
};

const CAPTCHA_COLORS = ["#0E4C66", "#12617F", "#17879B", "#0B6B5C", "#7A4A8C", "#B4402A"];
export const CAPTCHA_TTL_MS = 5 * 60 * 1000;

function randInt(min, max) {
  return randomInt(min, max + 1);
}

function captchaSvg(digits) {
  let items = "";
  for (let i = 0; i < digits.length; i++) {
    const d = digits[i];
    const x = 8 + i * 26 + randInt(-2, 2);
    const y = 4 + randInt(-2, 2);
    const rot = randInt(-13, 13);
    const color = CAPTCHA_COLORS[randInt(0, CAPTCHA_COLORS.length - 1)];
    const w = 3.2 + Math.random() * 0.8;
    items += `<g transform="translate(${x} ${y}) rotate(${rot} 12 20)" fill="none" stroke="${color}" stroke-width="${w.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round">`;
    for (const key of DIGIT_SEGS[d]) {
      const s = SEG[key];
      items += `<path d="M${s[0]} ${s[1]}L${s[2]} ${s[3]}"/>`;
    }
    items += "</g>";
  }
  // 干扰线
  let noise = "";
  for (let i = 0; i < 3; i++) {
    const color = CAPTCHA_COLORS[randInt(0, CAPTCHA_COLORS.length - 1)];
    noise += `<path d="M${randInt(2, 30)} ${randInt(6, 38)} Q${randInt(30, 80)} ${randInt(2, 42)} ${randInt(84, 114)} ${randInt(6, 38)}" fill="none" stroke="${color}" stroke-opacity="0.34" stroke-width="1.2"/>`;
  }
  for (let i = 0; i < 7; i++) {
    noise += `<circle cx="${randInt(4, 112)}" cy="${randInt(4, 40)}" r="${randInt(1, 2)}" fill="${CAPTCHA_COLORS[randInt(0, CAPTCHA_COLORS.length - 1)]}" fill-opacity="0.35"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 116 44" width="116" height="44" role="img" aria-label="图形验证码"><rect width="116" height="44" rx="10" fill="#F3F8FA"/>${noise}${items}<rect x="0.5" y="0.5" width="115" height="43" rx="10" fill="none" stroke="#D8E4EA"/></svg>`;
}

export function makeCaptcha(secret, now = Date.now()) {
  const digits = [];
  for (let i = 0; i < 4; i++) digits.push(String(randInt(0, 9)));
  const answer = digits.join("");
  const payload = { a: answer, exp: now + CAPTCHA_TTL_MS, n: randomBytes(4).toString("hex") };
  return { answer, id: signPayload(secret, "captcha", payload), svg: captchaSvg(digits) };
}

export function checkCaptcha(secret, id, answer, now = Date.now()) {
  const payload = verifyPayload(secret, "captcha", id, now);
  if (!payload || !payload.a) return false;
  return String(answer == null ? "" : answer).trim() === String(payload.a);
}

/* 用于日志/调试的短哈希，不暴露原值 */
export function shortHash(value) {
  return createHash("sha256").update(String(value)).digest("hex").slice(0, 8);
}
