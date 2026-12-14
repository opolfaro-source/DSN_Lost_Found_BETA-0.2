const encoder = new TextEncoder();
const decoder = new TextDecoder();
const STUDENT_COOKIE = "dsn_student";
const ADMIN_COOKIE = "dsn_admin";
const STUDENT_SESSION_SECONDS = 60 * 60 * 24 * 30;
const ADMIN_SESSION_SECONDS = 60 * 60 * 8;
const MAX_JSON_BYTES = 2_200_000;

export async function onRequest(context) {
  const { request, env } = context;
  try {
    if (!env.DB) return json({ error: "ยังไม่ได้ผูกฐานข้อมูล D1 (DB)" }, 503);
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api/, "");
    const method = request.method.toUpperCase();

    if (method !== "GET" && !sameOrigin(request, url)) {
      return json({ error: "คำขอจากเว็บไซต์อื่นไม่ได้รับอนุญาต" }, 403);
    }

    if (method === "GET" && path === "/session") {
      const student = await getStudentSession(request, env);
      return json(student ? { authenticated: true, profile: { name: student.full_name, room: student.classroom } } : { authenticated: false });
    }

    if (method === "POST" && path === "/checkin") return await checkin(request, env);
    if (method === "POST" && path === "/logout") return await studentLogout(request, env);
    if (method === "GET" && path === "/posts") return await getPosts(request, env);
    if (method === "POST" && path === "/posts") return await createPost(request, env);
    if (method === "POST" && path === "/reports") return await createReport(request, env);
    if (method === "POST" && path === "/responses") return await createResponse(request, env);
    if (method === "GET" && path === "/activity") return await getActivity(request, env, url);

    const postRoute = path.match(/^\/posts\/([A-Za-z0-9_-]+)(?:\/(like))?$/);
    if (postRoute) {
      const id = postRoute[1];
      if (postRoute[2] === "like" && method === "POST") return await toggleLike(request, env, id);
      if (!postRoute[2] && method === "PATCH") return await updatePost(request, env, id);
      if (!postRoute[2] && method === "DELETE") return await deleteOwnPost(request, env, id);
    }

    if (method === "GET" && path.startsWith("/media/")) return await getMedia(env, path.slice("/media/".length));
    if (method === "POST" && path === "/admin/login") return await adminLogin(request, env);
    if (method === "GET" && path === "/admin/session") {
      const admin = await getAdminSession(request, env);
      return admin ? json({ authenticated: true }) : json({ error: "กรุณายืนยันตัวตนผู้ดูแล" }, 401);
    }
    if (method === "POST" && path === "/admin/logout") return await adminLogout(request, env);
    if (method === "GET" && path === "/admin/students") return await getAdminStudents(request, env);
    if (method === "POST" && path === "/admin/roster") return await importRoster(request, env);
    if (method === "GET" && path === "/admin/reports") return await getAdminReports(request, env);

    const adminReview = path.match(/^\/admin\/reports\/([A-Za-z0-9_-]+)\/review$/);
    if (adminReview && method === "POST") return await reviewAdminReport(request, env, adminReview[1]);
    const adminPost = path.match(/^\/admin\/posts\/([A-Za-z0-9_-]+)$/);
    if (adminPost && method === "DELETE") return await adminDeletePost(request, env, adminPost[1]);

    return json({ error: "ไม่พบ API ที่ร้องขอ" }, 404);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error("DSN API error:", error?.stack || error);
    return json({ error: "ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง" }, 500);
  }
}

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extraHeaders },
  });
}
function sameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  return origin === url.origin || (!origin && fetchSite === "same-origin");
}
async function bodyJson(request) {
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_JSON_BYTES) throw new HttpError(413, "ข้อมูลที่ส่งมีขนาดใหญ่เกินไป");
  try { return await request.json(); } catch { throw new HttpError(400, "รูปแบบข้อมูลไม่ถูกต้อง"); }
}
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
function cookieValue(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return "";
}
function cookie(name, value, path, maxAge) {
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Strict; Path=${path}; Max-Age=${maxAge}`;
}
function clearCookie(name, path) { return `${name}=; HttpOnly; Secure; SameSite=Strict; Path=${path}; Max-Age=0`; }
function randomToken(bytes = 32) { const a = crypto.getRandomValues(new Uint8Array(bytes)); return toBase64Url(a); }
function toBase64Url(bytes) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
function fromBase64Url(value) { const s = value.replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(s + "=".repeat((4 - s.length % 4) % 4)); return Uint8Array.from(bin, c => c.charCodeAt(0)); }
function fromHex(value) { if (!/^[0-9a-fA-F]{64}$/.test(value || "")) throw new HttpError(503, "ผู้ดูแลระบบยังตั้งค่ากุญแจเข้ารหัสไม่ครบ"); return Uint8Array.from(value.match(/.{2}/g), x => parseInt(x, 16)); }
async function sha256(text) { const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text)); return toBase64Url(new Uint8Array(digest)); }
async function hmac(secretHex, text) {
  const keyBytes = fromHex(secretHex);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(text));
  return toBase64Url(new Uint8Array(signature));
}
function normalizeId(value) { return String(value || "").replace(/[\s-]/g, ""); }
function normalizeText(value) { return String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("th-TH"); }
function constantTimeEqual(a, b) {
  const aa = encoder.encode(String(a)); const bb = encoder.encode(String(b));
  let diff = aa.length ^ bb.length; const len = Math.max(aa.length, bb.length);
  for (let i = 0; i < len; i++) diff |= (aa[i % (aa.length || 1)] || 0) ^ (bb[i % (bb.length || 1)] || 0);
  return diff === 0;
}
async function encryptStudentId(env, id) {
  const key = await crypto.subtle.importKey("raw", fromHex(env.STUDENT_ID_ENCRYPTION_KEY), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(id));
  return { cipher: toBase64Url(new Uint8Array(encrypted)), iv: toBase64Url(iv) };
}
async function decryptStudentId(env, cipher, ivText) {
  const key = await crypto.subtle.importKey("raw", fromHex(env.STUDENT_ID_ENCRYPTION_KEY), "AES-GCM", false, ["decrypt"]);
  const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64Url(ivText) }, key, fromBase64Url(cipher));
  return decoder.decode(raw);
}
async function bumpRateKey(env, identity, bucketName, limit, windowSeconds) {
  const bucket = await hmac(env.STUDENT_ID_HASH_KEY, `${bucketName}:${identity}`);
  const now = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(now / windowSeconds) * windowSeconds;
  await env.DB.prepare("INSERT INTO rate_limits (bucket, window_start, attempts) VALUES (?, ?, 1) ON CONFLICT(bucket, window_start) DO UPDATE SET attempts = attempts + 1")
    .bind(bucket, windowStart).run();
  const row = await env.DB.prepare("SELECT attempts FROM rate_limits WHERE bucket = ? AND window_start = ?").bind(bucket, windowStart).first();
  if (Number(row?.attempts || 0) > limit) throw new HttpError(429, "มีการส่งคำขอหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่");
}
async function bumpRate(env, request, bucketName, limit, windowSeconds) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  return bumpRateKey(env, ip, bucketName, limit, windowSeconds);
}
async function getStudentSession(request, env) {
  const token = cookieValue(request, STUDENT_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  return await env.DB.prepare(`SELECT s.student_hash, s.full_name, s.classroom
    FROM student_sessions ss JOIN students s ON s.student_hash = ss.student_hash
    WHERE ss.token_hash = ? AND ss.expires_at > ?`).bind(tokenHash, now).first();
}
async function needStudent(request, env) {
  const student = await getStudentSession(request, env);
  if (!student) throw new HttpError(401, "กรุณากรอกข้อมูลนักเรียนเพื่อเข้าใช้งานอีกครั้ง");
  return student;
}
async function getAdminSession(request, env) {
  const token = cookieValue(request, ADMIN_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  return await env.DB.prepare("SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > ?").bind(tokenHash, now).first();
}
async function needAdmin(request, env) {
  const admin = await getAdminSession(request, env);
  if (!admin) throw new HttpError(401, "เซสชันผู้ดูแลหมดอายุ กรุณายืนยันตัวตนใหม่");
  return admin;
}
async function checkin(request, env) {
  await bumpRate(env, request, "checkin", 300, 600);
  const data = await bodyJson(request);
  const fullName = String(data.fullName || "").trim();
  const classroom = String(data.room || "").trim();
  const studentNumber = normalizeId(data.studentNumber);
  if (fullName.length < 3 || fullName.length > 100 || classroom.length < 2 || classroom.length > 20 || !/^\d{4,16}$/.test(studentNumber)) {
    throw new HttpError(400, "กรุณาตรวจสอบชื่อ ห้องเรียน และเลขประจำตัวให้ถูกต้อง");
  }
  if (!env.STUDENT_ID_HASH_KEY || !env.STUDENT_ID_ENCRYPTION_KEY) throw new HttpError(503, "ผู้ดูแลระบบยังตั้งค่ากุญแจรักษาความปลอดภัยไม่ครบ");
  const studentHash = await hmac(env.STUDENT_ID_HASH_KEY, studentNumber);
  await bumpRateKey(env, studentHash, "student-checkin-id", 8, 3600);
  const roster = await env.DB.prepare("SELECT full_name, classroom FROM roster WHERE student_hash = ?").bind(studentHash).first();
  if (!roster || normalizeText(roster.full_name) !== normalizeText(fullName) || normalizeText(roster.classroom) !== normalizeText(classroom)) {
    throw new HttpError(403, "ข้อมูลไม่ตรงกับทะเบียนนักเรียนของโรงเรียน กรุณาตรวจสอบหรือแจ้งครูผู้ดูแล");
  }
  const oldSession = cookieValue(request, STUDENT_COOKIE);
  if (oldSession) await env.DB.prepare("DELETE FROM student_sessions WHERE token_hash=?").bind(await sha256(oldSession)).run();
  const enc = await encryptStudentId(env, studentNumber);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(`INSERT INTO students (student_hash, student_number_cipher, student_number_iv, full_name, classroom, created_at, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_hash) DO UPDATE SET student_number_cipher=excluded.student_number_cipher, student_number_iv=excluded.student_number_iv, full_name=excluded.full_name, classroom=excluded.classroom, last_seen=excluded.last_seen`)
    .bind(studentHash, enc.cipher, enc.iv, roster.full_name, roster.classroom, now, now).run();
  const token = randomToken(); const tokenHash = await sha256(token); const expiry = now + STUDENT_SESSION_SECONDS;
  await env.DB.prepare("INSERT INTO student_sessions (token_hash, student_hash, expires_at, created_at) VALUES (?, ?, ?, ?)").bind(tokenHash, studentHash, expiry, now).run();
  return json({ ok: true, profile: { name: roster.full_name, room: roster.classroom } }, 200, { "Set-Cookie": cookie(STUDENT_COOKIE, token, "/api", STUDENT_SESSION_SECONDS) });
}

async function studentLogout(request, env) {
  const token = cookieValue(request, STUDENT_COOKIE);
  if (token) await env.DB.prepare("DELETE FROM student_sessions WHERE token_hash=?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie(STUDENT_COOKIE, "/api") });
}

async function getPosts(request, env) {
  const student = await needStudent(request, env);
  const result = await env.DB.prepare(`SELECT p.id,p.student_hash,p.type,p.title,p.category,p.date,p.place,p.caption,p.image_key,p.emoji,p.handover,p.author_name,p.classroom,p.created_at,p.likes_count,p.resolved,
      EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.student_hash=?) AS liked
    FROM posts p WHERE p.deleted=0 ORDER BY p.created_at DESC LIMIT 100`).bind(student.student_hash).all();
  const posts = (result.results || []).map(p => ({
    id: p.id, type: p.type, title: p.title, category: p.category, date: p.date, place: p.place, caption: p.caption,
    image: p.image_key ? `/api/media/${encodeURIComponent(p.image_key)}` : "", emoji: p.emoji, handover: p.handover,
    author: p.author_name, room: p.classroom, createdAt: p.created_at * 1000, likes: p.likes_count, liked: !!p.liked, resolved: !!p.resolved,
    isMine: p.student_hash === student.student_hash,
  }));
  return json({ posts });
}
async function createPost(request, env) {
  const student = await needStudent(request, env);
  await bumpRateKey(env, student.student_hash, "student-post", 5, 86400);
  const data = await bodyJson(request);
  const type = data.type === "found" ? "found" : data.type === "lost" ? "lost" : "";
  const title = String(data.title || "").trim(); const category = String(data.category || "อื่น ๆ").trim();
  const date = String(data.date || ""); const place = String(data.place || "").trim(); const caption = String(data.caption || "").trim();
  if (!type || title.length < 2 || title.length > 60 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !place || place.length > 80 || caption.length > 350) throw new HttpError(400, "ข้อมูลโพสต์ไม่ครบหรือยาวเกินกำหนด");
  let imageKey = "";
  let imageBytes = 0;
  if (data.imageData) {
    if (!env.IMAGES) throw new HttpError(503, "ยังไม่ได้ผูกพื้นที่จัดเก็บรูปภาพ R2");
    const image = parseImageData(data.imageData);
    if (image.bytes.byteLength > 850_000) throw new HttpError(413, "รูปที่ย่อแล้วมีขนาดใหญ่เกินกำหนด กรุณาเลือกรูปใหม่");
    const used = await env.DB.prepare("SELECT COALESCE(SUM(image_bytes),0) AS bytes FROM posts WHERE deleted=0").first();
    if (Number(used?.bytes || 0) + image.bytes.byteLength > 8 * 1024 * 1024 * 1024) throw new HttpError(507, "พื้นที่เก็บรูปภาพใกล้ถึงขีดจำกัด กรุณาติดต่อผู้ดูแลระบบ");
    const id = crypto.randomUUID(); imageKey = `post-${id}.${image.ext}`; imageBytes = image.bytes.byteLength;
    await env.IMAGES.put(imageKey, image.bytes, { httpMetadata: { contentType: image.contentType, cacheControl: "public, max-age=300" } });
  }
  const id = `DSN-${crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
  const emojiMap = { "กระเป๋":"🎒", "อุปกรณ์การเรียน":"✏️", "อุปกรณ์อิเล็กทรอนิกส์":"🎧", "เครื่องใช้ส่วนตัว":"🧴", "ขวดน้ำ":"🧴", "บัตร / เอกสาร":"🪪", "กุญแจ":"🔑", "เครื่องแต่งกาย":"🧥", "อื่น ๆ":"📦" };
  const now = Math.floor(Date.now() / 1000);
  try {
    await env.DB.prepare(`INSERT INTO posts (id,student_hash,type,title,category,date,place,caption,image_key,image_bytes,emoji,handover,author_name,classroom,created_at,likes_count,resolved,deleted)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,0)`).bind(id, student.student_hash, type, title, category, date, place, caption, imageKey, imageBytes, emojiMap[category] || "📦", type === "found" ? String(data.handover || "ยังอยู่กับฉัน") : "", student.full_name, student.classroom, now).run();
  } catch (error) {
    if (imageKey && env.IMAGES) await env.IMAGES.delete(imageKey);
    throw error;
  }
  return json({ ok: true, id });
}
function parseImageData(dataUrl) {
  if (typeof dataUrl !== "string") throw new HttpError(400, "รูปภาพไม่ถูกต้อง");
  const match = dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new HttpError(400, "รองรับเฉพาะ JPEG, PNG และ WEBP");
  const bin = atob(match[2]); const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  const type = match[1];
  // Check common file signatures rather than trusting the submitted MIME type.
  const valid = type === "jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    : type === "png" ? bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    : decoder.decode(bytes.slice(8, 12)) === "WEBP";
  if (!valid) throw new HttpError(400, "ชนิดไฟล์รูปภาพไม่ถูกต้อง");
  return { bytes, ext: type === "jpeg" ? "jpg" : type, contentType: type === "jpeg" ? "image/jpeg" : `image/${type}` };
}
async function getMedia(env, encodedKey) {
  if (!env.IMAGES) return new Response("Image storage unavailable", { status: 503 });
  const key = decodeURIComponent(encodedKey);
  if (!/^post-[a-f0-9-]+\.(jpg|png|webp)$/i.test(key)) return new Response("Not found", { status: 404 });
  const object = await env.IMAGES.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, { headers: { "Content-Type": object.httpMetadata?.contentType || "application/octet-stream", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } });
}
async function toggleLike(request, env, id) {
  const student = await needStudent(request, env);
  const post = await env.DB.prepare("SELECT id FROM posts WHERE id=? AND deleted=0").bind(id).first();
  if (!post) throw new HttpError(404, "ไม่พบโพสต์นี้");
  const exists = await env.DB.prepare("SELECT 1 AS found FROM likes WHERE post_id=? AND student_hash=?").bind(id, student.student_hash).first();
  if (exists) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM likes WHERE post_id=? AND student_hash=?").bind(id, student.student_hash),
      env.DB.prepare("UPDATE posts SET likes_count=MAX(0,likes_count-1) WHERE id=?").bind(id),
    ]);
  } else {
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO likes (post_id,student_hash) VALUES (?,?)").bind(id, student.student_hash),
      env.DB.prepare("UPDATE posts SET likes_count=likes_count+1 WHERE id=?").bind(id),
    ]);
  }
  return json({ ok: true });
}
async function updatePost(request, env, id) {
  const student = await needStudent(request, env); const data = await bodyJson(request);
  let result;
  if (data.action === "resolved") result = await env.DB.prepare("UPDATE posts SET resolved=1 WHERE id=? AND student_hash=? AND deleted=0").bind(id, student.student_hash).run();
  else if (data.action === "handover") result = await env.DB.prepare("UPDATE posts SET handover='ฝากไว้ที่จุดรับของแล้ว' WHERE id=? AND student_hash=? AND type='found' AND deleted=0").bind(id, student.student_hash).run();
  else throw new HttpError(400, "ไม่รู้จักคำสั่งนี้");
  if (!result.meta?.changes) throw new HttpError(403, "ไม่มีสิทธิ์แก้ไขโพสต์นี้");
  return json({ ok: true });
}
async function deleteOwnPost(request, env, id) {
  const student = await needStudent(request, env);
  const post = await env.DB.prepare("SELECT image_key FROM posts WHERE id=? AND student_hash=? AND deleted=0").bind(id, student.student_hash).first();
  if (!post) throw new HttpError(404, "ไม่พบโพสต์หรือคุณไม่มีสิทธิ์ลบโพสต์นี้");
  await env.DB.prepare("UPDATE posts SET deleted=1 WHERE id=? AND student_hash=?").bind(id, student.student_hash).run();
  if (post.image_key && env.IMAGES) await env.IMAGES.delete(post.image_key);
  return json({ ok: true });
}
async function createReport(request, env) {
  const student = await needStudent(request, env);
  await bumpRateKey(env, student.student_hash, "student-report", 10, 3600);
  const data = await bodyJson(request);
  const post = await env.DB.prepare("SELECT id FROM posts WHERE id=? AND deleted=0").bind(String(data.postId || "")).first();
  if (!post) throw new HttpError(404, "ไม่พบโพสต์ที่ต้องการรายงาน");
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO reports (id,post_id,reporter_hash,reason,detail,created_at,reviewed) VALUES (?,?,?,?,?,?,0)")
    .bind(id, post.id, student.student_hash, String(data.reason || "อื่น ๆ").slice(0, 80), String(data.detail || "").slice(0, 200), Math.floor(Date.now() / 1000)).run();
  return json({ ok: true });
}
async function createResponse(request, env) {
  const student = await needStudent(request, env);
  await bumpRateKey(env, student.student_hash, "student-response", 30, 3600);
  const data = await bodyJson(request);
  const post = await env.DB.prepare("SELECT id,student_hash,type FROM posts WHERE id=? AND deleted=0").bind(String(data.postId || "")).first();
  if (!post) throw new HttpError(404, "ไม่พบโพสต์นี้");
  const text = String(data.text || "").trim(); const contact = String(data.contact || "").trim();
  if (!text || text.length > 300 || !contact || contact.length > 60) throw new HttpError(400, "กรุณากรอกข้อมูลให้ครบและไม่เกินกำหนด");
  const type = post.type === "found" ? "claim" : "lead";
  await env.DB.prepare(`INSERT INTO claims (id,post_id,post_owner_hash,sender_hash,sender_name,sender_room,type,text,contact,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(), post.id, post.student_hash, student.student_hash, student.full_name, student.classroom, type, text, contact, Math.floor(Date.now() / 1000)).run();
  return json({ ok: true });
}
async function getActivity(request, env, url) {
  const student = await needStudent(request, env); const tab = url.searchParams.get("tab") || "posts";
  if (tab === "posts") {
    const r = await env.DB.prepare("SELECT id,type,title,created_at,resolved FROM posts WHERE student_hash=? AND deleted=0 ORDER BY created_at DESC LIMIT 100").bind(student.student_hash).all();
    return json({ items: (r.results || []).map(x => ({ id:x.id,type:x.type,title:x.title,createdAt:x.created_at*1000,resolved:!!x.resolved })) });
  }
  if (tab === "claims") {
    const r = await env.DB.prepare(`SELECT c.type,c.text,c.contact,c.created_at,p.title AS post_title,p.author_name AS post_author FROM claims c LEFT JOIN posts p ON p.id=c.post_id WHERE c.sender_hash=? ORDER BY c.created_at DESC LIMIT 100`).bind(student.student_hash).all();
    return json({ items: (r.results || []).map(x => ({ type:x.type,text:x.text,createdAt:x.created_at*1000,postTitle:x.post_title,postAuthor:x.post_author,contact:x.contact })) });
  }
  if (tab === "received") {
    const r = await env.DB.prepare(`SELECT c.type,c.text,c.contact,c.created_at,c.sender_name,c.sender_room,p.title AS post_title FROM claims c LEFT JOIN posts p ON p.id=c.post_id WHERE c.post_owner_hash=? ORDER BY c.created_at DESC LIMIT 100`).bind(student.student_hash).all();
    return json({ items: (r.results || []).map(x => ({ type:x.type,text:x.text,createdAt:x.created_at*1000,senderName:x.sender_name,senderRoom:x.sender_room,postTitle:x.post_title,contact:x.contact })) });
  }
  throw new HttpError(400, "ไม่รู้จักหมวดกิจกรรม");
}
async function adminLogin(request, env) {
  await bumpRate(env, request, "admin-login", 8, 900);
  const data = await bodyJson(request); const expected = env.ADMIN_ACCESS_CODE || "";
  if (expected.length < 24) throw new HttpError(503, "ผู้ดูแลระบบยังไม่ได้ตั้งรหัสเข้าถึงที่ปลอดภัย");
  if (!constantTimeEqual(String(data.code || ""), expected)) throw new HttpError(401, "รหัสเข้าถึงไม่ถูกต้อง");
  const token = randomToken(); const tokenHash = await sha256(token); const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("INSERT INTO admin_sessions (token_hash,created_at,expires_at) VALUES (?,?,?)").bind(tokenHash, now, now + ADMIN_SESSION_SECONDS).run();
  return json({ ok: true }, 200, { "Set-Cookie": cookie(ADMIN_COOKIE, token, "/api/admin", ADMIN_SESSION_SECONDS) });
}
async function adminLogout(request, env) {
  const token = cookieValue(request, ADMIN_COOKIE);
  if (token) await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "Set-Cookie": clearCookie(ADMIN_COOKIE, "/api/admin") });
}
async function getAdminStudents(request, env) {
  await needAdmin(request, env);
  const rows = await env.DB.prepare("SELECT student_hash,student_number_cipher,student_number_iv,full_name,classroom,last_seen FROM students ORDER BY classroom,full_name LIMIT 3000").all();
  const students = [];
  for (const row of rows.results || []) students.push({ studentNumber: await decryptStudentId(env, row.student_number_cipher, row.student_number_iv), fullName: row.full_name, classroom: row.classroom, lastSeen: row.last_seen * 1000 });
  await env.DB.prepare("INSERT INTO audit_logs (action,created_at) VALUES ('view_student_directory',?)").bind(Math.floor(Date.now() / 1000)).run();
  return json({ students });
}
function parseCsv(text) {
  const rows=[]; let row=[], field="", quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){if(ch==='"'&&text[i+1]==='"'){field+='"';i++;}else if(ch==='"')quoted=false;else field+=ch;}
    else if(ch==='"')quoted=true;
    else if(ch===','){row.push(field);field="";}
    else if(ch==='\n'){row.push(field);rows.push(row);row=[];field="";}
    else if(ch!=='\r')field+=ch;
  }
  row.push(field); if(row.some(x=>x.trim()))rows.push(row); return rows;
}
async function importRoster(request, env) {
  await needAdmin(request, env); const data=await bodyJson(request); const csv=String(data.csv||"");
  if(!csv||csv.length>2_000_000)throw new HttpError(400,"ไฟล์ CSV ว่างหรือมีขนาดใหญ่เกินไป");
  const rows=parseCsv(csv); if(rows.length<2)throw new HttpError(400,"ไม่พบข้อมูลนักเรียนในไฟล์ CSV");
  const header=rows[0].map(x=>x.trim().toLowerCase().replace(/^\ufeff/,""));
  const iId=header.indexOf("student_id"), iName=header.indexOf("full_name"), iRoom=header.indexOf("classroom");
  if(iId<0||iName<0||iRoom<0)throw new HttpError(400,"หัวตารางต้องเป็น student_id,full_name,classroom");
  const records=[]; const seen=new Set();
  for(const row of rows.slice(1)){
    const id=normalizeId(row[iId]||""), name=String(row[iName]||"").trim(), room=String(row[iRoom]||"").trim();
    if(!id&&!name&&!room)continue;
    if(!/^\d{4,16}$/.test(id)||name.length<3||name.length>100||room.length<2||room.length>20)throw new HttpError(400,"พบข้อมูลทะเบียนไม่ถูกต้อง กรุณาตรวจแถวที่มีเลขประจำตัว "+(id||"ว่าง"));
    const hash=await hmac(env.STUDENT_ID_HASH_KEY,id); if(seen.has(hash))throw new HttpError(400,"พบเลขประจำตัวซ้ำในไฟล์ CSV"); seen.add(hash);
    records.push({hash,name,room});
    if(records.length>5000)throw new HttpError(400,"นำเข้าได้ไม่เกิน 5,000 รายชื่อต่อครั้ง");
  }
  if(!records.length)throw new HttpError(400,"ไม่พบรายการนักเรียนที่ถูกต้อง");
  await env.DB.prepare("DELETE FROM roster").run();
  for (let i = 0; i < records.length; i += 100) {
    const batch = records.slice(i, i + 100).map(r => env.DB.prepare("INSERT INTO roster (student_hash,full_name,classroom) VALUES (?,?,?)").bind(r.hash,r.name,r.room));
    await env.DB.batch(batch);
  }
  await env.DB.prepare("DELETE FROM student_sessions WHERE student_hash NOT IN (SELECT student_hash FROM roster)").run();
  await env.DB.prepare("INSERT INTO audit_logs (action,created_at) VALUES ('import_student_roster',?)").bind(Math.floor(Date.now()/1000)).run();
  return json({ok:true,imported:records.length});
}
async function getAdminReports(request, env) {
  await needAdmin(request, env);
  const r=await env.DB.prepare(`SELECT r.id,r.post_id,r.reason,r.detail,r.created_at,p.title AS post_title,p.author_name AS owner_name,s.full_name AS reporter_name
    FROM reports r LEFT JOIN posts p ON p.id=r.post_id LEFT JOIN students s ON s.student_hash=r.reporter_hash
    WHERE r.reviewed=0 ORDER BY r.created_at DESC LIMIT 200`).all();
  return json({reports:(r.results||[]).map(x=>({id:x.id,postId:x.post_id,reason:x.reason,detail:x.detail,createdAt:x.created_at*1000,postTitle:x.post_title,ownerName:x.owner_name,reporterName:x.reporter_name}))});
}
async function reviewAdminReport(request, env, id) {
  await needAdmin(request, env); const r=await env.DB.prepare("UPDATE reports SET reviewed=1 WHERE id=?").bind(id).run();
  if(!r.meta?.changes)throw new HttpError(404,"ไม่พบรายงานนี้");
  await env.DB.prepare("INSERT INTO audit_logs (action,created_at) VALUES (?,?)").bind(`review_report:${id}`,Math.floor(Date.now()/1000)).run();
  return json({ok:true});
}
async function adminDeletePost(request, env, id) {
  await needAdmin(request, env); const p=await env.DB.prepare("SELECT image_key FROM posts WHERE id=? AND deleted=0").bind(id).first();
  if(!p)throw new HttpError(404,"ไม่พบโพสต์นี้");
  await env.DB.prepare("UPDATE posts SET deleted=1 WHERE id=?").bind(id).run();
  if(p.image_key&&env.IMAGES)await env.IMAGES.delete(p.image_key);
  await env.DB.prepare("INSERT INTO audit_logs (action,created_at) VALUES (?,?)").bind(`admin_delete_post:${id}`,Math.floor(Date.now()/1000)).run();
  return json({ok:true});
}
