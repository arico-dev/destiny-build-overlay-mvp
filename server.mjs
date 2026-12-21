import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// .env local opcional (nunca sobrescribe variables ya definidas en el entorno).
function loadDotEnv() {
  if (process.env.D2_LOAD_DOTENV === '0') return;
  try {
    const text = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      let val = m[2].trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
  } catch { /* sin .env */ }
}
loadDotEnv();

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const BUNGIE = process.env.BUNGIE_BASE || 'https://www.bungie.net';
const CERT_DIR = path.join(__dirname, '.cert');
// En serverless (Vercel) el FS del proyecto es de solo lectura: si la caché
// preferida no es escribible, se usa el temporal del sistema.
const CACHE_DIR = (() => {
  const preferred = process.env.D2_CACHE_DIR ? path.resolve(process.env.D2_CACHE_DIR) : path.join(__dirname, '.cache');
  try { fs.mkdirSync(preferred, { recursive: true }); return preferred; } catch { /* fallback abajo */ }
  const fallback = path.join(os.tmpdir(), 'destiny-build-advisor-cache');
  try { fs.mkdirSync(fallback, { recursive: true }); } catch { /* se intentará al escribir */ }
  return fallback;
})();
const SESSIONS_FILE = path.join(CACHE_DIR, 'sessions.json');
const BUILDS_FILE = path.join(CACHE_DIR, 'builds.json');
const ADMINS_FILE = path.join(CACHE_DIR, 'admins.json');

// Config de servidor para hosting (opcional). Si BUNGIE_CLIENT_ID y BUNGIE_API_KEY
// están definidos, OAuth usa estas credenciales y el navegador no necesita enviarlas.
const SERVER_CLIENT_ID = String(process.env.BUNGIE_CLIENT_ID || '').trim();
const SERVER_API_KEY = String(process.env.BUNGIE_API_KEY || '').trim();
const OAUTH_REDIRECT_URI = String(process.env.OAUTH_REDIRECT_URI || '').trim();
const SERVER_OAUTH = !!(SERVER_CLIENT_ID || SERVER_API_KEY);

// Supabase (PostgREST, sin dependencias): si hay URL + secret key, builds y
// allowlist de admin viven en Postgres; si no, se usa el espejo local .cache/.
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
const SUPABASE_ENABLED = !!(SUPABASE_URL && SUPABASE_KEY);
let supabaseActive = false;
let likesActive = false;
let sessionsDbActive = false;
// TTL de lecturas desde Supabase: sin esto, cada request a builds/admin pega
// a la BD aunque nada haya cambiado (en serverless se paga red+consulta siempre).
const SUPABASE_CACHE_TTL_MS = 30000;
let buildsCacheAt = 0;
let likesCacheAt = 0;
let adminsCacheAt = 0;
// Clave para cifrar los tokens de sesión guardados en Supabase (AES-256-GCM).
// Sin ella, las sesiones quedan solo en el espejo local del servidor.
const SESSION_ENCRYPTION_KEY = String(process.env.SESSION_ENCRYPTION_KEY || '').trim();
let sessionKeyCache = null;
function getSessionKey() {
  if (!SESSION_ENCRYPTION_KEY) return null;
  if (!sessionKeyCache) sessionKeyCache = crypto.createHash('sha256').update(SESSION_ENCRYPTION_KEY).digest();
  return sessionKeyCache;
}
function hashId(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

// ---------- OAuth: sesiones por visitante (cookie HttpOnly -> fichero .cache/sessions.json) ----------
fs.mkdirSync(CACHE_DIR, { recursive: true });

const SID_COOKIE = 'd2_sid';
const SID_RE = /^[a-f0-9]{64}$/;
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 500;

function loadSessions() {
  const map = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [sid, s] of Object.entries(raw)) {
        if (SID_RE.test(sid) && s && typeof s === 'object' && typeof s.accessToken === 'string') map.set(sid, s);
      }
    }
  } catch { /* sin sesiones guardadas */ }
  return map;
}

function writeLocalSessions() {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const tmp = SESSIONS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(sessions), null, 2), 'utf8');
  try { fs.chmodSync(tmp, 0o600); } catch { /* ignorar en sistemas sin permisos POSIX */ }
  fs.renameSync(tmp, SESSIONS_FILE);
}

// Tokens cifrados en reposo (AES-256-GCM) cuando la sesión vive en Supabase.
// En BD solo hay sid hasheado + payload cifrado: ni el token ni la cookie en claro.
function encryptSession(sid, s) {
  const key = getSessionKey();
  if (!key) throw new Error('SESSION_ENCRYPTION_KEY no definida');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plain = JSON.stringify({ ...s, _sid: sid });
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
}

function decryptSession(dataEnc) {
  const key = getSessionKey();
  if (!key || !dataEnc) return null;
  try {
    const buf = Buffer.from(String(dataEnc), 'base64');
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    const obj = JSON.parse(plain);
    const sid = obj && typeof obj._sid === 'string' ? obj._sid : null;
    if (!sid || typeof obj.accessToken !== 'string') return null;
    delete obj._sid;
    return { sid, session: obj };
  } catch { return null; }
}

// Sincronización con Supabase por diferencias conocidas por esta instancia
// (seguro en serverless: una instancia nunca borra sesiones de otra).
const lastSyncedSessions = new Map(); // sidHash -> JSON de la sesión ya guardada
let sessionSyncTimer = null;
let sessionSyncPromise = null;

async function syncSessionsToSupabase() {
  if (!sessionsDbActive) return false;
  if (sessionSyncPromise) return sessionSyncPromise;
  sessionSyncPromise = (async () => {
    const current = new Map();
    for (const [sid, s] of sessions) current.set(hashId(sid), { sid, s, json: JSON.stringify(s) });
    for (const [h, cur] of current) {
      if (lastSyncedSessions.get(h) === cur.json) continue;
      await sbUpsertSession(cur.sid, cur.s);
      lastSyncedSessions.set(h, cur.json);
    }
    for (const h of [...lastSyncedSessions.keys()]) {
      if (current.has(h)) continue;
      await sbDeleteSessionHash(h);
      lastSyncedSessions.delete(h);
    }
    return true;
  })();
  try { return await sessionSyncPromise; } finally { sessionSyncPromise = null; }
}

function scheduleSessionSync() {
  if (sessionSyncTimer) clearTimeout(sessionSyncTimer);
  sessionSyncTimer = setTimeout(() => {
    sessionSyncTimer = null;
    syncSessionsToSupabase().catch(e => console.warn('[storage] No se pudieron guardar las sesiones en Supabase:', e.message));
  }, 200);
  if (typeof sessionSyncTimer.unref === 'function') sessionSyncTimer.unref();
}

// En serverless otra instancia puede haber creado/cerrado la sesión: se
// refresca solo la del visitante actual desde BD al empezar cada petición.
async function refreshSessionFromDb(sid) {
  if (!sessionsDbActive || !sid) return;
  try {
    const h = hashId(sid);
    const rows = await sbRequest(`sessions?sid_hash=eq.${h}&select=data_enc`);
    if (Array.isArray(rows) && rows.length) {
      const dec = decryptSession(rows[0].data_enc);
      if (dec && dec.sid === sid) {
        sessions.set(sid, dec.session);
        lastSyncedSessions.set(h, JSON.stringify(dec.session));
      }
    } else if (lastSyncedSessions.has(h)) {
      sessions.delete(sid);
      lastSyncedSessions.delete(h);
    }
  } catch { /* se sigue con la caché en memoria */ }
}

function persistSessions() {
  if (sessionsDbActive) { scheduleSessionSync(); return; }
  try { writeLocalSessions(); } catch (e) { console.warn('[storage] No se pudo guardar las sesiones locales:', e.message); }
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    let v = part.slice(i + 1).trim();
    try { v = decodeURIComponent(v); } catch { /* mantener valor crudo */ }
    out[k] = v;
  }
  return out;
}

function isSecureRequest(req) {
  if (req.socket && req.socket.encrypted) return true;
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https';
}

function sessionCookie(req, sid, clear = false) {
  const parts = [`${SID_COOKIE}=${clear ? '' : sid}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  parts.push(clear ? 'Max-Age=0' : `Max-Age=${Math.floor(SESSION_MAX_AGE_MS / 1000)}`);
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function getSid(req) {
  const sid = parseCookies(req)[SID_COOKIE];
  return sid && SID_RE.test(sid) ? sid : null;
}

function newSid() {
  return crypto.randomBytes(32).toString('hex');
}

function setSidCookie(req, res, sid, clear = false) {
  res.setHeader('Set-Cookie', sessionCookie(req, sid, clear));
}

// ---------- Admin: allowlist de cuentas de Bungie + builds publicadas ----------
// La allowlist son membershipId de Destiny 2 (no nombres visibles). Fuentes:
// variable ADMIN_MEMBERSHIP_IDS (separados por comas) y .cache/admins.json.
function loadAdminIds() {
  const ids = new Set();
  for (const id of String(process.env.ADMIN_MEMBERSHIP_IDS || '').split(/[\s,;]+/)) {
    const clean = id.trim();
    if (clean) ids.add(clean);
  }
  try {
    const raw = JSON.parse(fs.readFileSync(ADMINS_FILE, 'utf8'));
    const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.membershipIds) ? raw.membershipIds : []);
    for (const id of arr) {
      const clean = String(id || '').trim();
      if (clean) ids.add(clean);
    }
  } catch { /* allowlist vacía */ }
  return ids;
}

function adminBootstrapAllowed() {
  return String(process.env.ADMIN_BOOTSTRAP || '1') !== '0';
}

// Cachés en memoria: se inicializan desde el espejo local y, si Supabase está
// activo, initSupabaseStorage() las precarga/sincroniza desde Postgres al arrancar.
const adminIdsCache = loadAdminIds();

function readLocalAdminBuilds() {
  try {
    const raw = JSON.parse(fs.readFileSync(BUILDS_FILE, 'utf8'));
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(b => b && typeof b === 'object' && typeof b.id === 'string' && typeof b.name === 'string')
      .map(b => ({ ...b, source: 'admin' }));
  } catch {
    return [];
  }
}

let adminBuildsCache = readLocalAdminBuilds();

function loadAdminBuilds() {
  return adminBuildsCache;
}

function persistAdminBuilds(list) {
  adminBuildsCache = list;
  // Espejo local: respaldo si Supabase no está configurado o cae.
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    const tmp = BUILDS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, BUILDS_FILE);
  } catch (e) {
    console.warn('[storage] No se pudo escribir el espejo local de builds:', e.message);
  }
}

// Bootstrap: si la allowlist está vacía, la primera cuenta de Bungie que completa
// OAuth (o importa su perfil) se registra como admin. Pensado para hacerlo antes
// de exponer el servidor al público; en producción fija ADMIN_MEMBERSHIP_IDS.
async function maybeBootstrapAdmin(membershipId) {
  const id = String(membershipId || '').trim();
  if (!id || !adminBootstrapAllowed()) return false;
  if (supabaseActive) { try { await refreshAdminIdsFromDbIfStale(true); } catch { /* caché local */ } }
  if (adminIdsCache.size > 0) return false;
  adminIdsCache.add(id);
  try {
    if (supabaseActive) {
      await sbInsertAdmin(id);
    } else {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const tmp = ADMINS_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify([id], null, 2), 'utf8');
      fs.renameSync(tmp, ADMINS_FILE);
    }
    console.log(`[admin] Allowlist vacía: registrado como admin el primer perfil de Bungie conectado (membershipId ${id}).`);
    return true;
  } catch (e) {
    adminIdsCache.delete(id);
    console.warn('[admin] No se pudo guardar la allowlist:', e.message);
    return false;
  }
}

function isAdminMembership(membershipId) {
  const id = String(membershipId || '').trim();
  return !!id && adminIdsCache.has(id);
}

// ---------- Supabase (PostgREST vía fetch; la secret key nunca sale del servidor) ----------
async function sbRequest(pathname, { method = 'GET', body = null, prefer = null } = {}) {
  const headers = {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    Accept: 'application/json'
  };
  if (body !== null) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathname}`, {
    method,
    headers,
    body: body === null ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* sin cuerpo JSON */ }
  if (!res.ok) {
    throw new Error(`Supabase HTTP ${res.status}: ${String(data?.message || data?.hint || text || '').slice(0, 180)}`);
  }
  return data;
}

async function sbUpsertBuild(build) {
  await sbRequest('admin_builds?on_conflict=id', {
    method: 'POST',
    body: [{ id: build.id, data: build, updated_at: new Date().toISOString() }],
    prefer: 'resolution=merge-duplicates,return=minimal'
  });
  buildsCacheAt = Date.now();
}

async function sbDeleteBuild(id) {
  await sbRequest(`admin_builds?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    prefer: 'return=minimal'
  });
  buildsCacheAt = Date.now();
}

async function sbInsertAdmin(membershipId) {
  await sbRequest('admin_allowlist?on_conflict=membership_id', {
    method: 'POST',
    body: [{ membership_id: String(membershipId) }],
    prefer: 'resolution=ignore-duplicates,return=minimal'
  });
  adminsCacheAt = Date.now();
}

async function sbUpsertSession(sid, s) {
  await sbRequest('sessions?on_conflict=sid_hash', {
    method: 'POST',
    body: [{ sid_hash: hashId(sid), data_enc: encryptSession(sid, s), expires_at: Number(s?.expiresAt) || 0, updated_at: new Date().toISOString() }],
    prefer: 'resolution=merge-duplicates,return=minimal'
  });
}

async function sbDeleteSessionHash(sidHash) {
  await sbRequest(`sessions?sid_hash=eq.${encodeURIComponent(sidHash)}`, {
    method: 'DELETE',
    prefer: 'return=minimal'
  });
}

// Reaper: borra sesiones caducadas y estados OAuth pending abandonados.
async function cleanupExpiredSessionRows() {
  if (!SUPABASE_ENABLED || !getSessionKey()) return false;
  await sbRequest(`sessions?expires_at=lt.${Date.now()}`, {
    method: 'DELETE',
    prefer: 'return=minimal'
  });
  return true;
}

// Refrescos desde BD (serverless: otra instancia puede haber escrito después
// de que esta arrancara; la caché en memoria no basta por sí sola).
async function refreshAdminIdsFromDb() {
  const rows = await sbRequest('admin_allowlist?select=membership_id');
  const ids = loadAdminIds();
  for (const r of (Array.isArray(rows) ? rows : [])) {
    const clean = String(r?.membership_id || '').trim();
    if (clean) ids.add(clean);
  }
  adminIdsCache.clear();
  for (const id of ids) adminIdsCache.add(id);
  return adminIdsCache;
}

async function refreshBuildsFromDb() {
  const rows = await sbRequest('admin_builds?select=data&order=created_at.asc');
  const builds = (Array.isArray(rows) ? rows : [])
    .map(r => r?.data)
    .filter(b => b && typeof b === 'object' && typeof b.id === 'string' && typeof b.name === 'string')
    .map(b => ({ ...b, source: 'admin' }));
  adminBuildsCache = builds;
  return adminBuildsCache;
}

// Likes compartidos: solo se guarda el hash del votante, nunca su id en claro.
let likeCountsCache = new Map(); // buildId -> nº de votos
const likedByVoterCache = new Map(); // voterHash -> Set(buildId)

function rebuildLikes(rows) {
  likeCountsCache = new Map();
  likedByVoterCache.clear();
  for (const r of (Array.isArray(rows) ? rows : [])) {
    const buildId = String(r?.build_id || '');
    const voter = String(r?.voter_hash || '');
    if (!buildId || !voter) continue;
    if (!likedByVoterCache.has(voter)) likedByVoterCache.set(voter, new Set());
    likedByVoterCache.get(voter).add(buildId);
  }
  for (const builds of likedByVoterCache.values()) {
    for (const id of builds) likeCountsCache.set(id, (likeCountsCache.get(id) || 0) + 1);
  }
}

async function refreshLikesFromDb() {
  const rows = await sbRequest('build_likes?select=build_id,voter_hash');
  rebuildLikes(rows);
  likesCacheAt = Date.now();
  return likeCountsCache;
}

// Variantes con TTL: solo pegan a Supabase si la caché lleva >TTL vencida.
async function refreshBuildsFromDbIfStale() {
  if (buildsCacheAt && Date.now() - buildsCacheAt < SUPABASE_CACHE_TTL_MS) return adminBuildsCache;
  const builds = await refreshBuildsFromDb();
  buildsCacheAt = Date.now();
  return builds;
}

async function refreshLikesFromDbIfStale() {
  if (likesCacheAt && Date.now() - likesCacheAt < SUPABASE_CACHE_TTL_MS) return likeCountsCache;
  return refreshLikesFromDb();
}

async function refreshAdminIdsFromDbIfStale(force = false) {
  if (!force && adminsCacheAt && Date.now() - adminsCacheAt < SUPABASE_CACHE_TTL_MS) return adminIdsCache;
  const ids = await refreshAdminIdsFromDb();
  adminsCacheAt = Date.now();
  return ids;
}

async function sbSetLike(buildId, voterHash, liked) {
  if (liked) {
    await sbRequest('build_likes?on_conflict=build_id,voter_hash', {
      method: 'POST',
      body: [{ build_id: buildId, voter_hash: voterHash }],
      prefer: 'resolution=ignore-duplicates,return=minimal'
    });
  } else {
    await sbRequest(`build_likes?build_id=eq.${encodeURIComponent(buildId)}&voter_hash=eq.${encodeURIComponent(voterHash)}`, {
      method: 'DELETE',
      prefer: 'return=minimal'
    });
  }
  likesCacheAt = Date.now();
}

// Artefactos derivados del manifest (índice de ítems y modificadores) en
// Supabase Storage: datos públicos del juego, compartidos entre instancias
// serverless en vez de descargarse completos en cada arranque en frío.
const ARTIFACT_BUCKET = 'artifacts';
let artifactBucketReady = false;

async function ensureArtifactBucket() {
  if (artifactBucketReady) return true;
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
  const getRes = await fetch(`${SUPABASE_URL}/storage/v1/bucket/${ARTIFACT_BUCKET}`, {
    headers, signal: AbortSignal.timeout(8000)
  });
  if (getRes.ok) { artifactBucketReady = true; return true; }
  // Ojo: un bucket inexistente devuelve 400 con statusCode 404 en el body.
  if (getRes.status !== 404 && getRes.status !== 400) throw new Error(`Storage bucket HTTP ${getRes.status}`);
  const postRes = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: ARTIFACT_BUCKET, name: ARTIFACT_BUCKET, public: true }),
    signal: AbortSignal.timeout(8000)
  });
  if (postRes.ok || postRes.status === 409) { artifactBucketReady = true; return true; }
  throw new Error(`Storage crear bucket HTTP ${postRes.status}`);
}

async function sbStorageDownload(objectPath) {
  if (!SUPABASE_ENABLED) return null;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${ARTIFACT_BUCKET}/${objectPath}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
    signal: AbortSignal.timeout(20000)
  });
  return res.ok ? res : null;
}

async function sbStorageUpload(objectPath, bodyText, contentType = 'application/json') {
  if (!SUPABASE_ENABLED) return false;
  await ensureArtifactBucket();
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${ARTIFACT_BUCKET}/${objectPath}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': contentType,
      'x-upsert': 'true'
    },
    body: bodyText,
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) throw new Error(`Storage upload HTTP ${res.status}`);
  return true;
}

// Precarga al arrancar: si las tablas existen, Supabase manda (con unión de la
// allowlist local); si está vacío, siembra desde el espejo local. Si falla,
// se sigue con el espejo local sin romper la app.
async function initSupabaseStorage() {
  if (!SUPABASE_ENABLED) return false;
  try {
    const [adminRows, buildRows] = await Promise.all([
      sbRequest('admin_allowlist?select=membership_id'),
      sbRequest('admin_builds?select=data')
    ]);
    const remoteAdmins = new Set(
      (Array.isArray(adminRows) ? adminRows : []).map(r => String(r?.membership_id || '').trim()).filter(Boolean)
    );
    const localAdmins = new Set(adminIdsCache);
    for (const id of remoteAdmins) adminIdsCache.add(id);
    const remoteBuilds = (Array.isArray(buildRows) ? buildRows : [])
      .map(r => r?.data)
      .filter(b => b && typeof b === 'object' && typeof b.id === 'string' && typeof b.name === 'string')
      .map(b => ({ ...b, source: 'admin' }));
    if (remoteBuilds.length) {
      adminBuildsCache = remoteBuilds;
    } else if (adminBuildsCache.length) {
      for (const b of adminBuildsCache) await sbUpsertBuild(b);
    }
    for (const id of localAdmins) {
      if (!remoteAdmins.has(id)) await sbInsertAdmin(id);
    }
    supabaseActive = true;
    buildsCacheAt = Date.now();
    adminsCacheAt = Date.now();
    // Likes: si la tabla aún no existe, builds/admins siguen funcionando.
    try {
      await refreshLikesFromDb();
      likesActive = true;
    } catch (e) {
      likesActive = false;
      console.warn('[storage] Likes no disponibles (¿falta ejecutar el SQL actualizado?):', e.message);
    }
    // Sesiones cifradas en Supabase: requieren clave propia y la tabla sessions.
    if (getSessionKey()) {
      try {
        const rows = await sbRequest('sessions?select=sid_hash,data_enc,expires_at');
        let restored = 0;
        for (const row of (Array.isArray(rows) ? rows : [])) {
          const dec = decryptSession(row?.data_enc);
          if (!dec) continue;
          // Filas pending:<state> = estados OAuth en curso, no sesiones.
          if (dec.sid.startsWith('pending:')) {
            if (Number(row.expires_at) > 0 && Number(row.expires_at) < Date.now()) {
              await sbDeleteSessionHash(String(row.sid_hash || hashId(dec.sid))).catch(() => {});
            }
            continue;
          }
          if (!SID_RE.test(dec.sid)) continue;
          sessions.set(dec.sid, dec.session);
          lastSyncedSessions.set(String(row.sid_hash || hashId(dec.sid)), JSON.stringify(dec.session));
          restored++;
        }
        pruneSessions();
        sessionsDbActive = true;
        await syncSessionsToSupabase();
        await cleanupExpiredSessionRows().catch(() => {});
        console.log(`[storage] Sesiones en Supabase (cifradas): ${restored} restaurada(s).`);
      } catch (e) {
        sessionsDbActive = false;
        console.warn('[storage] Sesiones en Supabase no disponibles, usando espejo local:', e.message);
      }
    } else {
      console.warn('[storage] SESSION_ENCRYPTION_KEY no definida: sesiones solo en el espejo local del servidor.');
    }
    const totalLikes = [...likeCountsCache.values()].reduce((a, n) => a + n, 0);
    console.log(`[storage] Supabase activo: ${adminBuildsCache.length} build(s), ${adminIdsCache.size} admin(s), ${likesActive ? totalLikes + ' like(s)' : 'likes no activos'}, sesiones ${sessionsDbActive ? 'en Supabase (cifradas)' : 'locales'}.`);
    return true;
  } catch (e) {
    console.warn('[storage] Supabase no disponible, usando .cache local:', e.message);
    supabaseActive = false;
    return false;
  }
}

const ADMIN_CLASSES = ['Cualquiera', 'Titán', 'Cazador', 'Hechicero'];
const ADMIN_SUBCLASSES = ['A elección', 'Cualquiera', 'Solar', 'Arco', 'Vacío', 'Atadura', 'Estasis', 'Prismática'];
const ADMIN_FOCUS = ['survivability', 'dps', 'adclear', 'support', 'balanced', 'duel', 'neutral'];
const ADMIN_TAGS = [
  'pve', 'pvp', 'pvevp', 'endgame', 'champions', 'team', 'solo_friendly', 'density', 'casual',
  'invasion', 'duel', 'neutral', 'control', 'match_game', 'dps', 'adclear', 'support',
  'survivability', 'strand', 'void', 'solar', 'arc', 'stasis', 'prismatic'
];
const ADMIN_COUNTERS = ['anti_barrier', 'anti_overload', 'anti_unstoppable', 'shield_match'];
const ADMIN_SLOTS = ['Subclase', 'Exótico', 'Arma', 'Primaria', 'Energética', 'Especial', 'Pesada', 'Alternativa', 'Mods', 'Stats'];
const SAFE_ID_RE = /^[a-z0-9_]{2,48}$/i;

function normalizeSearchText(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function flattenAdminList(value, allowed, max = 20) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const v of value) {
    const s = String(v || '').trim();
    if (!s) continue;
    if (allowed && !allowed.includes(s)) continue;
    if (out.includes(s)) continue;
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

function normalizeAdminBuild(input, existing = null) {
  const src = input && typeof input === 'object' ? input : {};
  const name = String(src.name || '').trim().slice(0, 80);
  if (name.length < 3) throw new Error('El nombre de la build es obligatorio (mínimo 3 caracteres).');
  const author = String(src.author || '').trim().slice(0, 60) || 'Admin';
  const cls = ADMIN_CLASSES.includes(src.class) ? src.class : 'Cualquiera';
  const subclass = ADMIN_SUBCLASSES.includes(src.subclass) ? src.subclass : 'A elección';
  const focus = flattenAdminList(src.focus, ADMIN_FOCUS, 8);
  const tags = flattenAdminList(src.tags, ADMIN_TAGS, 20);
  const counters = flattenAdminList(src.counters, ADMIN_COUNTERS, 8);
  const itemIds = (v) => flattenAdminList(v, null, 12).filter(id => SAFE_ID_RE.test(id));
  const required = itemIds(src.required);
  const recommended = itemIds(src.recommended).filter(id => !required.includes(id));

  const loadout = [];
  for (const row of (Array.isArray(src.loadout) ? src.loadout : [])) {
    if (!row || typeof row !== 'object') continue;
    const item = String(row.item || '').trim().slice(0, 180);
    if (!item) continue;
    const entry = { slot: ADMIN_SLOTS.includes(row.slot) ? row.slot : 'Arma', item };
    if (row.id && SAFE_ID_RE.test(String(row.id))) entry.id = String(row.id);
    loadout.push(entry);
    if (loadout.length >= 12) break;
  }
  if (!loadout.length) throw new Error('Añade al menos una fila al loadout.');

  const whyRaw = Array.isArray(src.why) ? src.why : String(src.why || '').split(/\r?\n/);
  const why = whyRaw.map(x => String(x || '').trim().slice(0, 240)).filter(Boolean).slice(0, 6);
  if (!why.length) why.push('Build publicada desde el panel de admin.');

  // Set bonus de armadura (meta actual): nombre + piezas + descripción, opcional.
  const setBonusName = String(src.setBonusName || src.setBonus?.name || '').trim().slice(0, 80);
  const setBonusPiecesRaw = Number(src.setBonusPieces ?? src.setBonus?.pieces ?? 0);
  const setBonusPieces = [2, 4].includes(setBonusPiecesRaw) ? setBonusPiecesRaw : 0;
  const setBonusText = String(src.setBonusText || src.setBonus?.description || '').trim().slice(0, 300);
  if ((setBonusText || setBonusPieces) && !setBonusName) {
    throw new Error('Ponle un nombre al set bonus o déjalo vacío.');
  }
  const setBonus = setBonusName ? { name: setBonusName, pieces: setBonusPieces, description: setBonusText } : null;

  // Metadatos de ítems del manifest completo (ids itm_<hash>): nombre/icono
  // para que la checklist pueda nombrarlos sin el catálogo curado local.
  const normalizeItemMeta = (value, allowedIds) => {
    if (!Array.isArray(value)) return [];
    const out = [];
    for (const raw of value) {
      if (!raw || typeof raw !== 'object') continue;
      const id = String(raw.id || '').trim();
      const name = String(raw.name || '').trim().slice(0, 80);
      if (!SAFE_ID_RE.test(id) || !name || !allowedIds.includes(id)) continue;
      if (out.some(x => x.id === id)) continue;
      const nameEn = String(raw.nameEn || '').trim().slice(0, 80);
      let icon = String(raw.icon || '').trim().slice(0, 300);
      const iconOk = icon.startsWith('/common/') || /^https:\/\/www\.bungie\.net\//.test(icon);
      if (!iconOk) icon = '';
      out.push({ id, name, ...(nameEn ? { nameEn } : {}), ...(icon ? { icon } : {}) });
      if (out.length >= 12) break;
    }
    return out;
  };
  const requiredItems = normalizeItemMeta(src.requiredItems, required);
  const recommendedItems = normalizeItemMeta(src.recommendedItems, recommended);

  const videoUrlRaw = String(src.videoUrl || '').trim().slice(0, 300);
  let videoUrl = '';
  if (videoUrlRaw) {
    let u;
    try { u = new URL(videoUrlRaw); } catch { throw new Error('La URL de YouTube no es válida.'); }
    const host = u.hostname.replace(/^(www\.|m\.)/, '');
    if (u.protocol !== 'https:' || !['youtube.com', 'youtu.be'].includes(host)) {
      throw new Error('La URL de YouTube no es válida.');
    }
    videoUrl = u.toString();
  }

  const now = Date.now();
  return {
    id: existing?.id || `admin_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    name,
    author,
    class: cls,
    subclass,
    focus,
    tags,
    counters,
    required,
    recommended,
    loadout,
    why,
    ...(videoUrl ? { videoUrl } : {}),
    ...(setBonus ? { setBonus } : {}),
    ...(requiredItems.length ? { requiredItems } : {}),
    ...(recommendedItems.length ? { recommendedItems } : {}),
    source: 'admin',
    createdAt: existing?.createdAt || now,
    updatedAt: now
  };
}

let sessions = loadSessions();

function pruneSessions() {
  const now = Date.now();
  const entries = [...sessions.entries()].filter(([, s]) => !s.connectedAt || now - s.connectedAt < SESSION_MAX_AGE_MS);
  entries.sort((a, b) => (a[1].connectedAt || 0) - (b[1].connectedAt || 0));
  while (entries.length >= MAX_SESSIONS) entries.shift();
  sessions = new Map(entries);
}

const pendingAuth = new Map(); // state -> { clientId, apiKey, redirectUri, sid, createdAt }

function cleanupPending() {
  const cutoff = Date.now() - 15 * 60 * 1000;
  for (const [key, val] of pendingAuth) {
    if (val.createdAt < cutoff) pendingAuth.delete(key);
  }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(body);
}

// Rate limit best-effort por instancia (ventana fija por IP+ruta). En serverless
// no es global, pero corta el abuso simple y el coste de endpoints caros.
const RATE_LIMITS = {
  'oauth-start': { limit: 10, windowMs: 60000 },
  'oauth-callback': { limit: 20, windowMs: 60000 },
  'profile': { limit: 10, windowMs: 60000 },
  'manifest': { limit: 30, windowMs: 60000 },
  'likes': { limit: 60, windowMs: 60000 },
  'admin-read': { limit: 120, windowMs: 60000 },
  'admin-mutation': { limit: 60, windowMs: 60000 },
  'auth-mutation': { limit: 30, windowMs: 60000 },
  'builds-read': { limit: 300, windowMs: 60000 },
  'proxy-platform': { limit: 120, windowMs: 60000 },
  'proxy-common': { limit: 300, windowMs: 60000 }
};
const rateBuckets = new Map();

function getClientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || String(req.headers['x-real-ip'] || '').trim() || (req.socket && req.socket.remoteAddress) || 'unknown';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

function checkRateLimit(bucket, req, res) {
  const cfg = RATE_LIMITS[bucket];
  if (!cfg) return true;
  const now = Date.now();
  if (rateBuckets.size > 1000) {
    for (const [k, v] of rateBuckets) if (v.resetAt <= now) rateBuckets.delete(k);
  }
  const key = bucket + ':' + getClientIp(req);
  let entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + cfg.windowMs };
    rateBuckets.set(key, entry);
  }
  entry.count++;
  if (entry.count > cfg.limit) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.resetAt - now) / 1000))));
    sendJson(res, 429, { error: 'rate_limited', message: 'Demasiadas solicitudes. Inténtalo de nuevo en un momento.' });
    return false;
  }
  return true;
}

// Descarga con timeout y tope de tamaño (proxies): aborta si se supera.
async function fetchWithLimit(url, headers, maxBytes = 5 * 1024 * 1024) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
  const declared = Number(res.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new Error('Respuesta demasiado grande');
  if (!res.body || typeof res.body.getReader !== 'function') {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('Respuesta demasiado grande');
    return { status: res.status, contentType: res.headers.get('content-type') || '', body: buf };
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Respuesta demasiado grande');
    }
    chunks.push(Buffer.from(value));
  }
  return { status: res.status, contentType: res.headers.get('content-type') || '', body: Buffer.concat(chunks) };
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > 1024 * 1024) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

// ---------- Bungie token handling ----------
async function exchangeCode({ code, clientId, redirectUri, apiKey }) {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: clientId
  });
  if (redirectUri) params.set('redirect_uri', redirectUri);
  const r = await fetch(`${BUNGIE}/platform/app/oauth/token/`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'X-API-Key': apiKey,
      'Accept': 'application/json'
    },
    body: params.toString()
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  if (!r.ok || !json || !json.access_token) {
    throw new Error(`Token exchange falló (HTTP ${r.status}): ${json?.error_description || json?.error || text.slice(0, 200)}`);
  }
  return json;
}

async function refreshAccessToken(s) {
  if (!s?.refreshToken) return null;
  try {
    const params = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: s.refreshToken,
      client_id: s.clientId
    });
    const r = await fetch(`${BUNGIE}/platform/app/oauth/token/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-API-Key': s.apiKey,
        'Accept': 'application/json'
      },
      body: params.toString()
    });
    const json = await r.json();
    if (!r.ok || !json.access_token) return null;
    s.accessToken = json.access_token;
    if (json.refresh_token) s.refreshToken = json.refresh_token;
    s.expiresAt = Date.now() + (Number(json.expires_in) || 3600) * 1000;
    return s;
  } catch {
    return null;
  }
}

function isSessionActive(s) {
  return !!(s && s.expiresAt && Date.now() < s.expiresAt - 30000);
}

// Devuelve la sesión activa del visitante (cookie d2_sid), refrescándola si se puede.
async function getValidSession(req) {
  const sid = getSid(req);
  if (!sid) return null;
  const s = sessions.get(sid);
  if (!s) return null;
  if (isSessionActive(s)) return s;
  const refreshed = await refreshAccessToken(s);
  if (!refreshed) return null;
  sessions.set(sid, refreshed);
  persistSessions();
  return refreshed;
}

// Lee la cuenta Destiny 2 principal del token de Bungie y la guarda en la sesión.
async function hydrateSessionMembership(s, { bootstrap = true } = {}) {
  try {
    const headers = {
      Authorization: `Bearer ${s.accessToken}`,
      'X-API-Key': s.apiKey,
      Accept: 'application/json'
    };
    const memRes = await fetch(`${BUNGIE}/Platform/User/GetMembershipsForCurrentUser/`, { headers });
    const memJson = await memRes.json().catch(() => null);
    if (!memJson || memJson.ErrorCode !== 1) return null;
    const memberships = memJson.Response?.destinyMemberships || [];
    if (!memberships.length) return null;
    const primaryId = memJson.Response.primaryMembershipId;
    const member = memberships.find(m => m.membershipId === primaryId) || memberships[0];
    if (!member) return null;
    s.displayName = member.displayName || s.displayName || '';
    s.membershipType = member.membershipType ?? null;
    s.membershipId = member.membershipId || null;
    if (bootstrap) await maybeBootstrapAdmin(s.membershipId);
    return member;
  } catch {
    return null;
  }
}

// Autorización de admin: sesión OAuth activa (cookie d2_sid) + membershipId en la allowlist.
async function getAdminAuth(req) {
  const sid = getSid(req);
  let s = sid ? sessions.get(sid) : null;
  if (!sid || !s) {
    return { ok: false, status: 401, error: 'reauth', message: 'Conecta tu cuenta de Bungie para administrar.' };
  }
  if (!isSessionActive(s)) {
    // Si Bungie entregó refresh token, intentamos renovar la sesión antes de rechazar.
    const refreshed = await refreshAccessToken(s);
    if (!refreshed) {
      return { ok: false, status: 401, error: 'reauth', message: 'Tu sesión de Bungie caducó. Vuelve a conectar tu cuenta.' };
    }
    s = refreshed;
    sessions.set(sid, s);
    persistSessions();
  }
  if (!s.membershipId) {
    await hydrateSessionMembership(s, { bootstrap: true });
    sessions.set(sid, s);
    persistSessions();
  }
  if (!s.membershipId) {
    return { ok: false, status: 401, error: 'reauth', message: 'No se pudo verificar tu cuenta de Bungie. Vuelve a conectar.' };
  }
  if (supabaseActive) { try { await refreshAdminIdsFromDbIfStale(); } catch { /* caché local */ } }
  if (!isAdminMembership(s.membershipId)) {
    return { ok: false, status: 403, error: 'forbidden', message: 'Esta cuenta de Bungie no tiene permiso de administrador.' };
  }
  return { ok: true, sid, session: s };
}

function isSameOriginRequest(req) {
  const fetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') return false;
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return o.host === host;
  } catch {
    return false;
  }
}

// ---------- Manifest item definitions (cached) ----------
// v2: nombre en español (si está disponible) + nombre en inglés para mapear el catálogo,
// además de rareza (tierType), tipo y clase para filtrar el inventario en la UI.
const ITEM_INDEX_SCHEMA = 'v3';
let itemIndexCache = { version: null, data: null };
const modCache = new Map(); // `${version}:${lang}` -> modifiers list

function manifestUrl(p) {
  if (!p) return '';
  // jsonWorldComponentContentPaths suele devolver rutas relativas sin "/" inicial
  // (ej. "common/destiny2_content/json/en/..."), por eso normalizamos la URL.
  return /^https?:\/\//i.test(p) ? p : `${BUNGIE}/${String(p).replace(/^\/+/, '')}`;
}

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

function writeLocalItemIndex(indexPath, index) {
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(indexPath, JSON.stringify(index), 'utf8');
    const indexName = path.basename(indexPath);
    for (const f of fs.readdirSync(CACHE_DIR)) {
      if (f.startsWith('items-index-') && f !== indexName) {
        try { fs.unlinkSync(path.join(CACHE_DIR, f)); } catch { /* ignore */ }
      }
    }
  } catch { /* cache write failures are non-fatal */ }
}

async function getItemIndex(apiKey) {
  const mRes = await fetch(`${BUNGIE}/Platform/Destiny2/Manifest/`, {
    headers: { 'X-API-Key': apiKey, 'Accept': 'application/json' }
  });
  if (!mRes.ok) throw new Error('No se pudo obtener el manifest (HTTP ' + mRes.status + ')');
  const mJson = await mRes.json();
  if (mJson.ErrorCode !== 1 || !mJson.Response) throw new Error(mJson.Message || 'Manifest inválido');
  const version = mJson.Response.version || 'unknown';

  if (itemIndexCache.version === version && itemIndexCache.data) return itemIndexCache.data;

  const indexName = `items-index-${ITEM_INDEX_SCHEMA}-${version}.json`;
  const indexPath = path.join(CACHE_DIR, indexName);
  if (fs.existsSync(indexPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      itemIndexCache = { version, data };
      return data;
    } catch { /* re-download below */ }
  }

  if (SUPABASE_ENABLED) {
    try {
      const artRes = await sbStorageDownload(`items-index/${indexName}`);
      if (artRes) {
        const data = await artRes.json().catch(() => null);
        if (data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).length > 1000) {
          itemIndexCache = { version, data };
          writeLocalItemIndex(indexPath, data);
          return data;
        }
      }
    } catch (e) {
      console.warn('[storage] Artefacto de índice no disponible:', e.message);
    }
  }

  const paths = mJson.Response.jsonWorldComponentContentPaths || {};
  const enPaths = paths.en || {};
  const esPaths = paths.es || paths['es-mx'] || enPaths;
  const mxPaths = paths['es-mx'] || esPaths;
  const enItemPath = enPaths.DestinyInventoryItemDefinition;
  const esItemPath = esPaths.DestinyInventoryItemDefinition;
  const mxItemPath = mxPaths.DestinyInventoryItemDefinition;
  if (!enItemPath) throw new Error('No se encontró DestinyInventoryItemDefinition en el manifest');

  const enUrl = manifestUrl(enItemPath);
  const esUrl = esItemPath ? manifestUrl(esItemPath) : enUrl;
  const mxUrl = mxItemPath ? manifestUrl(mxItemPath) : esUrl;
  const downloadCache = new Map();
  const loadDefs = (url) => {
    if (!downloadCache.has(url)) {
      downloadCache.set(url, fetchJson(url).then(
        value => ({ status: 'fulfilled', value }),
        reason => ({ status: 'rejected', reason })
      ));
    }
    return downloadCache.get(url);
  };
  const enResult = await loadDefs(enUrl);
  if (enResult.status !== 'fulfilled') {
    throw new Error('No se pudieron descargar las definiciones de ítems (' + (enResult.reason?.message || 'error') + ')');
  }
  const defsEn = enResult.value;
  const esResult = await loadDefs(esUrl);
  let defsEs = null;
  if (esResult.status === 'fulfilled') defsEs = esResult.value;
  else console.warn('No se pudo descargar el manifest en español; usando nombres en inglés:', esResult.reason?.message || 'error');
  const mxResult = await loadDefs(mxUrl);
  let defsMx = null;
  if (mxResult.status === 'fulfilled') defsMx = mxResult.value;
  else console.warn('No se pudo descargar el manifest es-mx; usando nombres es/en:', mxResult.reason?.message || 'error');

  const index = {};
  for (const [hash, def] of Object.entries(defsEn || {})) {
    const esDef = defsEs ? defsEs[hash] : null;
    const mxDef = defsMx ? defsMx[hash] : null;
    const nameEn = def?.displayProperties?.name || '';
    const nameEs = esDef?.displayProperties?.name || '';
    const name = nameEs || nameEn;
    if (!name) continue;
    const nameMx = mxDef?.displayProperties?.name || nameEs || nameEn;
    index[hash] = {
      name,
      nameMx,
      nameEn: nameEn || name,
      icon: def?.displayProperties?.icon || esDef?.displayProperties?.icon || '',
      itemType: def?.itemType ?? -1,
      itemTypeDisplayName: esDef?.itemTypeDisplayName || def?.itemTypeDisplayName || '',
      tierType: def?.inventory?.tierType ?? 0,
      tierTypeName: esDef?.inventory?.tierTypeName || def?.inventory?.tierTypeName || '',
      classType: def?.classType ?? 3
    };
  }

  writeLocalItemIndex(indexPath, index);

  if (SUPABASE_ENABLED) {
    try {
      await sbStorageUpload(`items-index/${indexName}`, JSON.stringify(index));
    } catch (e) {
      console.warn('[storage] No se pudo subir el artefacto de índice:', e.message);
    }
  }

  itemIndexCache = { version, data: index };
  return index;
}

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https://www.bungie.net data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
};

function applySecurityHeaders(res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    try { res.setHeader(k, v); } catch { /* respuesta ya enviada */ }
  }
}

// Identidad del votante para likes: cuenta conectada o cookie anónima, siempre
// hasheada (en BD nunca va el membershipId ni el sid en claro).
function getVoterHash(req, res) {
  const sid = getSid(req);
  const s = sid ? sessions.get(sid) : null;
  if (s && isSessionActive(s) && s.membershipId) return hashId('m:' + s.membershipId);
  if (sid) return hashId('a:' + sid);
  const freshSid = newSid();
  if (res) setSidCookie(req, res, freshSid);
  return hashId('a:' + freshSid);
}

// ---------- HTTP(S) request handler ----------
async function handler(req, res) {
  try {
    applySecurityHeaders(res);
    const url = new URL(req.url, `https://${HOST}:${PORT}`);
    const pathname = url.pathname;

    // En serverless, la sesión puede vivir en otra instancia: refrescar solo
    // la del visitante actual antes de despachar la API.
    if (pathname.startsWith('/api/') && sessionsDbActive) {
      const sid0 = getSid(req);
      if (sid0) await refreshSessionFromDb(sid0);
    }

    // ---- Health (para plataformas de despliegue): sin datos sensibles ----
    if (pathname === '/healthz' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        storage: { supabase: supabaseActive, likes: likesActive, sessionsDb: sessionsDbActive }
      });
    }

    // ---- OAuth: start ----
    if (pathname === '/api/oauth/start' && req.method === 'POST') {
      if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'origin', message: 'Origen no permitido.' });
      if (!checkRateLimit('oauth-start', req, res)) return;
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: 'bad_request', message: e.message }); }
      let clientId, apiKey, redirectUri;
      if (SERVER_OAUTH) {
        // Modo servidor (hosting): credenciales solo en variables de entorno.
        if (!SERVER_CLIENT_ID || !SERVER_API_KEY) {
          return sendJson(res, 400, { error: 'server_config', message: 'Faltan BUNGIE_CLIENT_ID o BUNGIE_API_KEY en el servidor.' });
        }
        clientId = SERVER_CLIENT_ID;
        apiKey = SERVER_API_KEY;
        if (OAUTH_REDIRECT_URI) {
          redirectUri = OAUTH_REDIRECT_URI;
        } else {
          const proto = isSecureRequest(req) ? 'https' : 'http';
          const host = String(req.headers['x-forwarded-host'] || req.headers.host || `${HOST}:${PORT}`).split(',')[0].trim();
          // Ojo: la raíz la sirve el estático en Vercel; el callback va a ruta dedicada.
          redirectUri = `${proto}://${host}/oauth/callback`;
        }
        try {
          if (new URL(redirectUri).protocol !== 'https:') throw new Error('https');
        } catch {
          return sendJson(res, 400, { error: 'redirect', message: 'OAUTH_REDIRECT_URI debe ser una URL https válida (o define OAUTH_REDIRECT_URI).' });
        }
      } else {
        // Modo local: el navegador envía su client_id, API key y redirect https local.
        clientId = String(body.clientId || '').trim();
        apiKey = String(body.apiKey || '').trim();
        redirectUri = String(body.redirectUri || '').trim();
        if (!clientId || !apiKey) return sendJson(res, 400, { error: 'missing', message: 'Faltan OAuth Client ID o API key.' });
        try {
          const u = new URL(redirectUri);
          if (u.protocol !== 'https:' || !['127.0.0.1', 'localhost'].includes(u.hostname)) {
            throw new Error('redirect_uri no permitido');
          }
        } catch {
          return sendJson(res, 400, { error: 'redirect', message: 'Redirect URL inválida. Debe ser https://127.0.0.1:8787/ (la registrada en Bungie).' });
        }
      }
      cleanupPending();
      const state = crypto.randomBytes(24).toString('hex');
      // Reutiliza el sid actual solo para poder borrar su sesión anterior en el callback.
      const sid = getSid(req) || newSid();
      const pendingRec = { state, clientId, apiKey, redirectUri, sid, createdAt: Date.now() };
      pendingAuth.set(state, pendingRec);
      // En serverless el callback puede caer en otra instancia: guardar también
      // el estado (cifrado) en Supabase bajo un hash derivado del state.
      if (sessionsDbActive) {
        try {
          await sbUpsertSession('pending:' + state, {
            accessToken: '',
            pendingAuth: pendingRec,
            expiresAt: Date.now() + 15 * 60 * 1000
          });
          if (Math.random() < 0.05) await cleanupExpiredSessionRows().catch(() => {});
        } catch (e) {
          console.warn('[oauth] No se pudo guardar el estado en Supabase:', e.message);
        }
      }
      setSidCookie(req, res, sid);
      const authUrl = new URL(`${BUNGIE}/en/oauth/authorize`);
      authUrl.searchParams.set('client_id', clientId);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      return sendJson(res, 200, { authUrl: authUrl.toString() });
    }

    // ---- OAuth: callback ----
    // Bungie redirige a la Redirect URL registrada (p. ej. https://tu-dominio/ o
    // https://127.0.0.1:8787/), así que el callback llega a la raíz con
    // ?code=...&state=.... También aceptamos /oauth/callback.
    const isRootCallback = pathname === '/' && (
      url.searchParams.has('code') || url.searchParams.has('state') || url.searchParams.has('error')
    );
    if ((pathname === '/oauth/callback' || isRootCallback) && req.method === 'GET') {
      if (!checkRateLimit('oauth-callback', req, res)) return;
      const err = url.searchParams.get('error');
      if (err) {
        const msg = url.searchParams.get('error_description') || err;
        res.writeHead(302, { Location: `/?oauth=error&message=${encodeURIComponent(msg)}` });
        return res.end();
      }
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      let pending = state ? pendingAuth.get(state) : null;
      if (state) pendingAuth.delete(state);
      if (state && sessionsDbActive) {
        try {
          const pendingHash = hashId('pending:' + state);
          const rows = await sbRequest(`sessions?sid_hash=eq.${pendingHash}&select=data_enc`);
          await sbDeleteSessionHash(pendingHash).catch(() => {});
          if (!pending && Array.isArray(rows) && rows[0]) {
            const dec = decryptSession(rows[0].data_enc);
            const pa = dec && dec.session ? dec.session.pendingAuth : null;
            if (pa && pa.state === state && Date.now() - Number(pa.createdAt || 0) < 15 * 60 * 1000) pending = pa;
          }
        } catch (e) {
          console.warn('[oauth] No se pudo recuperar el estado desde Supabase:', e.message);
        }
      }
      if (pending && pending.sid && getSid(req) !== pending.sid) pending = null;
      if (!code || !pending) {
        res.writeHead(302, { Location: `/?oauth=error&message=${encodeURIComponent('Estado OAuth inválido o caducado. Inténtalo de nuevo.')}` });
        return res.end();
      }
      try {
        const token = await exchangeCode({
          code,
          clientId: pending.clientId,
          redirectUri: pending.redirectUri,
          apiKey: pending.apiKey
        });
        // Rotamos el id de sesión al autenticar (evita fijación de sesión).
        if (pending.sid) sessions.delete(pending.sid);
        const sid = newSid();
        const fresh = {
          accessToken: token.access_token,
          refreshToken: token.refresh_token || null,
          expiresAt: Date.now() + (Number(token.expires_in) || 3600) * 1000,
          bungieMembershipId: token.membership_id || null,
          clientId: pending.clientId,
          apiKey: pending.apiKey,
          redirectUri: pending.redirectUri,
          connectedAt: Date.now(),
          displayName: '',
          membershipType: null,
          membershipId: null
        };
        // Resuelve la cuenta Destiny 2 y aplica el bootstrap de admin (si la allowlist está vacía).
        await hydrateSessionMembership(fresh, { bootstrap: true });
        sessions.set(sid, fresh);
        pruneSessions();
        persistSessions();
        if (sessionsDbActive) { try { await syncSessionsToSupabase(); } catch { /* se reintenta en el siguiente guardado */ } }
        setSidCookie(req, res, sid);
        res.writeHead(302, { Location: '/?oauth=ok' });
        return res.end();
      } catch (e) {
        console.error('OAuth callback error:', e.message);
        res.writeHead(302, { Location: `/?oauth=error&message=${encodeURIComponent(e.message)}` });
        return res.end();
      }
    }

    // ---- OAuth: status ----
    if (pathname === '/api/oauth/status' && req.method === 'GET') {
      const sid = getSid(req);
      const s = sid ? sessions.get(sid) : null;
      const active = isSessionActive(s);
      // Si por alguna razón la sesión aún no tiene membershipId, intentamos resolverlo.
      if (active && !s.membershipId) {
        await hydrateSessionMembership(s, { bootstrap: true });
        if (s.membershipId) { sessions.set(sid, s); persistSessions(); }
      }
      const hasSession = !!s;
      const expired = hasSession && !active;
      if (active && supabaseActive) { try { await refreshAdminIdsFromDbIfStale(); } catch { /* caché local */ } }
      return sendJson(res, 200, {
        connected: active,
        expired,
        needsReauth: hasSession && expired && !s.refreshToken,
        refreshable: !!(hasSession && s.refreshToken),
        displayName: s?.displayName || '',
        expiresAt: s?.expiresAt || null,
        membershipType: s?.membershipType ?? null,
        membershipId: s?.membershipId || null,
        isAdmin: active && isAdminMembership(s.membershipId),
        serverConfig: { oauth: SERVER_OAUTH, apiKey: !!SERVER_API_KEY }
      });
    }

    // ---- OAuth: logout ----
    if (pathname === '/api/oauth/logout' && req.method === 'POST') {
      if (!isSameOriginRequest(req)) return sendJson(res, 403, { error: 'origin', message: 'Origen no permitido.' });
      if (!checkRateLimit('auth-mutation', req, res)) return;
      const sid = getSid(req);
      if (sid) sessions.delete(sid);
      persistSessions();
      if (sessionsDbActive) { try { await syncSessionsToSupabase(); } catch { /* se reintenta en el siguiente guardado */ } }
      setSidCookie(req, res, '', true);
      return sendJson(res, 200, { ok: true });
    }

    // ---- Builds publicadas por admin (lectura pública) + likes compartidos ----
    if (pathname === '/api/builds' && req.method === 'GET') {
      if (!checkRateLimit('builds-read', req, res)) return;
      if (supabaseActive) {
        try { await refreshBuildsFromDbIfStale(); } catch (e) { console.warn('[storage] GET builds desde Supabase:', e.message); }
      }
      if (likesActive) {
        try { await refreshLikesFromDbIfStale(); }
        catch (e) { likesActive = false; console.warn('[storage] GET likes desde Supabase:', e.message); }
      }
      const voterHash = likesActive ? getVoterHash(req, null) : null;
      return sendJson(res, 200, {
        ok: true,
        builds: loadAdminBuilds(),
        likeCounts: likesActive ? Object.fromEntries(likeCountsCache) : {},
        likedIds: voterHash ? [...(likedByVoterCache.get(voterHash) || [])] : []
      });
    }

    // ---- Like/unlike de build: un voto por visitante (hash), conteo real ----
    if (pathname === '/api/likes' && req.method === 'POST') {
      if (!checkRateLimit('likes', req, res)) return;
      if (!isSameOriginRequest(req)) {
        return sendJson(res, 403, { error: 'origin', message: 'Origen no permitido.' });
      }
      let body;
      try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: 'bad_request', message: e.message }); }
      const buildId = String(body.buildId || '').trim();
      const liked = body.liked === true;
      if (!/^[a-z0-9_-]{1,80}$/i.test(buildId) || typeof body.liked !== 'boolean') {
        return sendJson(res, 400, { error: 'validation', message: 'Falta buildId o liked.' });
      }
      if (!likesActive) {
        return sendJson(res, 501, { error: 'likes_unavailable', message: 'Los likes no están disponibles en este servidor.' });
      }
      const voterHash = getVoterHash(req, res);
      try {
        await sbSetLike(buildId, voterHash, liked);
      } catch (e) {
        console.error('[storage] POST like en Supabase:', e.message);
        return sendJson(res, 500, { error: 'storage', message: 'No se pudo guardar el like.' });
      }
      // Recalcular el conteo de esta build desde la caché actualizada.
      if (!likedByVoterCache.has(voterHash)) likedByVoterCache.set(voterHash, new Set());
      const mine = likedByVoterCache.get(voterHash);
      if (liked) mine.add(buildId); else mine.delete(buildId);
      let count = 0;
      for (const set of likedByVoterCache.values()) if (set.has(buildId)) count++;
      likeCountsCache.set(buildId, count);
      return sendJson(res, 200, { ok: true, buildId, liked, likes: count });
    }

    // ---- Admin: CRUD de builds (sesión OAuth activa + membershipId en allowlist) ----
    if (pathname === '/api/admin/verify' && req.method === 'GET') {
      if (!checkRateLimit('admin-read', req, res)) return;
      const auth = await getAdminAuth(req);
      if (!auth.ok) return sendJson(res, auth.status, { error: auth.error, message: auth.message });
      return sendJson(res, 200, { ok: true, membershipId: auth.session.membershipId, displayName: auth.session.displayName || '' });
    }
    // ---- Admin: buscador del catálogo completo (manifest) para los pickers ----
    if (pathname === '/api/admin/catalog' && req.method === 'GET') {
      if (!checkRateLimit('admin-read', req, res)) return;
      const auth = await getAdminAuth(req);
      if (!auth.ok) return sendJson(res, auth.status, { error: auth.error, message: auth.message });
      try {
        const apiKey = auth.session.apiKey || SERVER_API_KEY;
        const index = await getItemIndex(apiKey);
        const hashOnly = String(url.searchParams.get('hash') || '').trim();
        const q = normalizeSearchText(url.searchParams.get('q') || '');
        const limit = Math.max(1, Math.min(30, Number(url.searchParams.get('limit') || 20) || 20));
        const entries = Object.entries(index || {});
        let matches = [];
        if (hashOnly) {
          matches = entries.filter(([hash]) => hash === hashOnly).slice(0, 1);
        } else if (q.length >= 2) {
          matches = entries
            .filter(([, def]) => def && (def.itemType === 2 || def.itemType === 3))
            .filter(([, def]) => {
              const hay = normalizeSearchText(`${def.name || ''} ${def.nameMx || ''} ${def.nameEn || ''} ${def.itemTypeDisplayName || ''}`);
              return hay.includes(q);
            })
            .sort(([ha, a], [hb, b]) => {
              const rank = (def) => {
                const n = normalizeSearchText(def.name || '');
                const ne = normalizeSearchText(def.nameEn || '');
                if (n.startsWith(q) || ne.startsWith(q)) return 0;
                return 1;
              };
              return rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || ''));
            })
            .slice(0, limit);
        }
        const items = matches.map(([hash, def]) => ({
          id: `itm_${hash}`,
          hash: String(hash),
          name: def.name || '',
          nameMx: def.nameMx || def.name || '',
          nameEn: def.nameEn || def.name || '',
          icon: def.icon ? (String(def.icon).startsWith('http') ? def.icon : `${BUNGIE}${def.icon}`) : '',
          itemType: def.itemType,
          tierType: def.tierType ?? 0,
          tierTypeName: def.tierTypeName || '',
          classType: def.classType ?? 3
        })).filter(it => it.name);
        return sendJson(res, 200, { ok: true, items });
      } catch (e) {
        console.error('Admin catalog error:', e.message);
        return sendJson(res, 502, { error: 'catalog', message: 'No se pudo cargar el catálogo de ítems.' });
      }
    }
    if (pathname === '/api/admin/builds' || pathname.startsWith('/api/admin/builds/')) {
      if (!checkRateLimit(req.method === 'GET' ? 'admin-read' : 'admin-mutation', req, res)) return;
      const auth = await getAdminAuth(req);
      if (!auth.ok) return sendJson(res, auth.status, { error: auth.error, message: auth.message });
      if (req.method !== 'GET' && !isSameOriginRequest(req)) {
        return sendJson(res, 403, { error: 'origin', message: 'Origen no permitido.' });
      }
      if (supabaseActive) {
        try { await refreshBuildsFromDbIfStale(); }
        catch (e) { console.warn('[storage] Admin builds desde Supabase:', e.message); }
      }
      const list = loadAdminBuilds();
      if (pathname === '/api/admin/builds' && req.method === 'POST') {
        let body;
        try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: 'bad_request', message: e.message }); }
        let build;
        try { build = normalizeAdminBuild(body); } catch (e) { return sendJson(res, 400, { error: 'validation', message: e.message }); }
        if (supabaseActive) {
          try { await sbUpsertBuild(build); }
          catch (e) { console.error('[storage] POST build en Supabase:', e.message); return sendJson(res, 500, { error: 'storage', message: 'No se pudo guardar la build en Supabase.' }); }
        }
        list.push(build);
        persistAdminBuilds(list);
        return sendJson(res, 201, { ok: true, build });
      }
      const prefix = '/api/admin/builds/';
      if (pathname.startsWith(prefix)) {
        let id = '';
        try { id = decodeURIComponent(pathname.slice(prefix.length)); } catch { /* invalid id */ }
        const idx = list.findIndex(b => b.id === id);
        if (idx === -1) return sendJson(res, 404, { error: 'not_found', message: 'Build no encontrada.' });
        if (req.method === 'PUT') {
          let body;
          try { body = await readJsonBody(req); } catch (e) { return sendJson(res, 400, { error: 'bad_request', message: e.message }); }
          let build;
          try { build = normalizeAdminBuild(body, list[idx]); } catch (e) { return sendJson(res, 400, { error: 'validation', message: e.message }); }
          if (supabaseActive) {
            try { await sbUpsertBuild(build); }
            catch (e) { console.error('[storage] PUT build en Supabase:', e.message); return sendJson(res, 500, { error: 'storage', message: 'No se pudo guardar la build en Supabase.' }); }
          }
          list[idx] = build;
          persistAdminBuilds(list);
          return sendJson(res, 200, { ok: true, build });
        }
        if (req.method === 'DELETE') {
          if (supabaseActive) {
            try { await sbDeleteBuild(id); }
            catch (e) { console.error('[storage] DELETE build en Supabase:', e.message); return sendJson(res, 500, { error: 'storage', message: 'No se pudo borrar la build en Supabase.' }); }
          }
          list.splice(idx, 1);
          persistAdminBuilds(list);
          return sendJson(res, 200, { ok: true });
        }
      }
      return sendJson(res, 405, { error: 'method', message: 'Método no permitido.' });
    }

    // ---- Profile import (read-only) ----
    if (pathname === '/api/profile' && req.method === 'GET') {
      if (!checkRateLimit('profile', req, res)) return;
      const s = await getValidSession(req);
      if (!s) {
        return sendJson(res, 401, {
          error: 'reauth',
          message: 'No hay sesión de Bungie activa o caducó. Pulsa "Conectar con Bungie" de nuevo.'
        });
      }
      const headers = {
        Authorization: `Bearer ${s.accessToken}`,
        'X-API-Key': s.apiKey,
        'Accept': 'application/json'
      };

      const memRes = await fetch(`${BUNGIE}/Platform/User/GetMembershipsForCurrentUser/`, { headers });
      const memJson = await memRes.json().catch(() => null);
      if (!memJson || memJson.ErrorCode !== 1) {
        if (memRes.status === 401) return sendJson(res, 401, { error: 'reauth', message: 'La sesión de Bungie caducó. Vuelve a conectar.' });
        return sendJson(res, 400, { error: 'bungie', message: memJson?.Message || 'No se pudieron leer tus cuentas de Bungie.' });
      }
      const memberships = memJson.Response?.destinyMemberships || [];
      if (!memberships.length) {
        return sendJson(res, 400, { error: 'nomembership', message: 'No se encontró una cuenta de Destiny 2 en este perfil.' });
      }
      const primaryId = memJson.Response.primaryMembershipId;
      const member = memberships.find(m => m.membershipId === primaryId) || memberships[0];

      const profRes = await fetch(
        `${BUNGIE}/Platform/Destiny2/${member.membershipType}/Profile/${member.membershipId}/?components=100,102,200,201,205`,
        { headers }
      );
      const profJson = await profRes.json().catch(() => null);
      if (!profJson || profJson.ErrorCode !== 1) {
        if (profRes.status === 401) return sendJson(res, 401, { error: 'reauth', message: 'La sesión de Bungie caducó. Vuelve a conectar.' });
        const status = profJson?.ErrorStatus || '';
        let msg = profJson?.Message || 'No se pudo leer tu perfil de Destiny 2.';
        if (/privacy/i.test(status) || /privacy/i.test(msg)) {
          msg = 'Tu perfil/inventario de Destiny 2 es privado. Activa el acceso en bungie.net (Cuenta > Privacidad) o en el juego (Ajustes > Privacidad).';
        }
        return sendJson(res, 400, { error: 'bungie', message: msg });
      }

      const data = profJson.Response || {};
      const characters = Object.values(data.characters?.data || {}).map(c => ({
        characterId: c.characterId,
        classType: c.classType,
        light: c.light,
        emblemPath: c.emblemPath || ''
      }));

      // Collect item instances across profile (vault etc.), character inventories and equipment
      const instances = new Map(); // itemHash -> { itemHash, bucketHash, equipped, count }
      function collect(list, isEquipped = false) {
        for (const it of list || []) {
          const hash = it.itemHash;
          if (!hash) continue;
          const prev = instances.get(hash);
          if (!prev) {
            instances.set(hash, { itemHash: hash, bucketHash: it.bucketHash, equipped: !!(isEquipped || it.equipped), count: 1 });
          } else {
            prev.count += 1;
            if (isEquipped || it.equipped) prev.equipped = true;
          }
        }
      }
      collect(data.profileInventory?.data?.items);
      for (const block of Object.values(data.characterInventories?.data || {})) collect(block?.items);
      for (const block of Object.values(data.characterEquipment?.data || {})) collect(block?.items, true);

      let itemIndex;
      try {
        itemIndex = await getItemIndex(s.apiKey);
      } catch (e) {
        console.error('Item manifest error:', e.message);
        return sendJson(res, 500, { error: 'manifest', message: 'No se pudo cargar el catálogo de ítems del manifest.' });
      }

      const ownedItems = [];
      for (const [hash, meta] of instances) {
        const def = itemIndex[String(hash)];
        if (!def) continue;
        // Solo armas (3) y armaduras (2): materiales, consumibles, naves, etc. no van al caso.
        if (def.itemType !== 2 && def.itemType !== 3) continue;
        ownedItems.push({
          hash,
          name: def.name,
          nameMx: def.nameMx || def.name,
          nameEn: def.nameEn || def.name,
          icon: def.icon,
          itemType: def.itemType,
          itemTypeDisplayName: def.itemTypeDisplayName,
          tierType: def.tierType ?? 0,
          tierTypeName: def.tierTypeName || '',
          classType: def.classType ?? 3,
          equipped: meta.equipped,
          count: meta.count
        });
      }

      s.displayName = member.displayName || '';
      s.membershipType = member.membershipType;
      s.membershipId = member.membershipId;
      await maybeBootstrapAdmin(s.membershipId);
      persistSessions();

      return sendJson(res, 200, {
        ok: true,
        account: {
          displayName: member.displayName || '',
          membershipType: member.membershipType,
          membershipId: member.membershipId
        },
        characters,
        ownedItems
      });
    }

    // ---- Proxy Bungie Platform (solo lectura, allowlist cerrada) ----
    // El navegador solo necesita datos públicos de manifest; el resto de
    // llamadas a Bungie las hace el servidor por sus rutas /api/*.
    if (pathname.startsWith('/Platform/')) {
      if (!checkRateLimit('proxy-platform', req, res)) return;
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'method', message: 'Método no permitido.' });
      const isManifestRoot = pathname === '/Platform/Destiny2/Manifest' || pathname === '/Platform/Destiny2/Manifest/';
      const isManifestEntity = /^\/Platform\/Destiny2\/Manifest\/[^/]+\/[^/]+\/?$/.test(pathname);
      if (!isManifestRoot && !isManifestEntity) {
        return sendJson(res, 404, { error: 'not_found', message: 'Recurso no encontrado.' });
      }
      if (!SERVER_API_KEY) return sendJson(res, 400, { error: 'missing_api_key', message: 'Missing API key' });
      try {
        const r = await fetchWithLimit(BUNGIE + pathname, {
          'Accept': 'application/json',
          'X-API-Key': SERVER_API_KEY
        });
        res.writeHead(r.status, {
          'content-type': r.contentType || 'application/json',
          'cache-control': 'no-store'
        });
        res.end(r.body);
      } catch (e) {
        console.error('Platform proxy error:', e.message);
        return sendJson(res, 502, { error: 'proxy', message: 'No se pudo contactar a Bungie.' });
      }
      return;
    }

    // ---- Proxy static Bungie content (iconos) ----
    if (pathname.startsWith('/common/')) {
      if (!checkRateLimit('proxy-common', req, res)) return;
      if (req.method !== 'GET') return sendJson(res, 405, { error: 'method', message: 'Método no permitido.' });
      if (!pathname.startsWith('/common/destiny2_content/')) {
        return sendJson(res, 404, { error: 'not_found', message: 'Recurso no encontrado.' });
      }
      try {
        const r = await fetchWithLimit(BUNGIE + pathname, {});
        res.writeHead(r.status, {
          'content-type': r.contentType || 'application/octet-stream',
          'cache-control': 'public, max-age=86400, immutable'
        });
        res.end(r.body);
      } catch (e) {
        console.error('Common proxy error:', e.message);
        return sendJson(res, 502, { error: 'proxy', message: 'No se pudo contactar a Bungie.' });
      }
      return;
    }

    // ---- Bungie manifest -> activity modifiers (JSON) ----
    if (pathname === '/api/manifest/modifiers' && req.method === 'GET') {
      if (!checkRateLimit('manifest', req, res)) return;
      const langRaw = String(url.searchParams.get('lang') || 'es').toLowerCase();
      const lang = langRaw.startsWith('en') ? 'en' : (langRaw === 'es-mx' || langRaw === 'es-419' ? 'es-mx' : 'es');
      const apiKey = String(process.env.BUNGIE_API_KEY || '').trim();
      if (!apiKey) return sendJson(res, 400, { error: 'missing_api_key', message: 'Missing API key' });
      try {
        const mRes = await fetch(`${BUNGIE}/Platform/Destiny2/Manifest/`, { headers: { 'X-API-Key': apiKey, 'Accept': 'application/json' } });
        if (!mRes.ok) throw new Error('Manifest fetch failed (HTTP ' + mRes.status + ')');
        const mJson = await mRes.json();
        if (mJson.ErrorCode !== 1 || !mJson.Response) throw new Error(mJson.Message || 'Invalid manifest response');
        const version = mJson.Response.version || 'unknown';
        const cacheKey = `${version}:${lang}`;
        if (modCache.has(cacheKey)) return sendJson(res, 200, { version, lang, modifiers: modCache.get(cacheKey), source: 'cache' });

        if (SUPABASE_ENABLED) {
          try {
            const artRes = await sbStorageDownload(`modifiers/modifiers-${version}-${lang}.json`);
            if (artRes) {
              const data = await artRes.json().catch(() => null);
              if (Array.isArray(data) && data.length > 10) {
                modCache.set(cacheKey, data);
                return sendJson(res, 200, { version, lang, modifiers: data, source: 'storage' });
              }
            }
          } catch (e) {
            console.warn('[storage] Artefacto de modificadores no disponible:', e.message);
          }
        }

        const paths = mJson.Response.jsonWorldComponentContentPaths || {};
        const langPaths = paths[lang] || paths.es || paths.en || {};
        const defPath = langPaths.DestinyActivityModifierDefinition;
        if (!defPath) throw new Error('DestinyActivityModifierDefinition not found in manifest');
        const defs = await fetchJson(manifestUrl(defPath));
        const mods = Object.values(defs)
          .filter(d => d && d.displayProperties && d.displayProperties.name)
          .map(d => ({
            id: String(d.hash),
            name: d.displayProperties.name,
            description: d.displayProperties.description || '',
            icon: d.displayProperties.icon ? (String(d.displayProperties.icon).startsWith('http') ? d.displayProperties.icon : `${BUNGIE}${d.displayProperties.icon}`) : ''
          }))
          .filter(m => m.name && !/^classified/i.test(m.name))
          .sort((a, b) => a.name.localeCompare(b.name));

        modCache.set(cacheKey, mods);
        if (SUPABASE_ENABLED) {
          try {
            await sbStorageUpload(`modifiers/modifiers-${version}-${lang}.json`, JSON.stringify(mods));
          } catch (e) {
            console.warn('[storage] No se pudo subir el artefacto de modificadores:', e.message);
          }
        }
        return sendJson(res, 200, { version, lang, modifiers: mods, source: 'manifest' });
      } catch (e) {
        console.error('Manifest modifiers error:', e.message);
        return sendJson(res, 500, { error: 'manifest', message: 'No se pudo cargar el manifest de modificadores.' });
      }
    }

    // ---- Static files ----
    const decoded = decodeURIComponent(pathname);
    if (decoded.startsWith('/.cert') || decoded.startsWith('/.cache') || decoded.includes('/.')) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Forbidden');
    }
    const filePath = path.join(__dirname, decoded === '/' ? '/index.html' : decoded);
    if (!filePath.startsWith(__dirname + path.sep) && filePath !== __dirname) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Forbidden');
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const cacheControl = (ext === '.js' || ext === '.css')
      ? 'public, max-age=300, stale-while-revalidate=86400'
      : (ext === '.png' || ext === '.html' ? 'no-store' : 'no-store');
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': cacheControl });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error('Server error:', err);
    try {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Error interno del servidor.');
    } catch { /* ignore */ }
  }
}

export default handler;

// Precarga de Supabase (si está configurado) antes de escuchar; con fallback local.
// En Vercel este módulo se importa como función serverless: precarga al arrancar
// en frío y no se abre ningún puerto (ver isMainModule abajo).
await initSupabaseStorage();

const isMainModule = (() => {
  try {
    return !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  } catch { return false; }
})();

// ---------- Start server (HTTPS if dev cert exists, else HTTP fallback) ----------
const pfxPath = path.join(CERT_DIR, 'dev.pfx');
const passPath = path.join(CERT_DIR, 'pass.txt');
let server;
let scheme = 'http';

if (fs.existsSync(pfxPath) && fs.existsSync(passPath)) {
  try {
    const pfx = fs.readFileSync(pfxPath);
    const passphrase = fs.readFileSync(passPath, 'utf8').trim();
    server = https.createServer({ pfx, passphrase }, handler);
    scheme = 'https';
  } catch (e) {
    console.warn('No se pudo cargar el certificado local, usando HTTP:', e.message);
  }
}
if (!server) {
  server = http.createServer(handler);
}

if (isMainModule) server.listen(PORT, HOST, () => {
  console.log(`Destiny Build Advisor: ${scheme}://${HOST}:${PORT}/`);
  if (scheme === 'https') {
    console.log('HTTPS activo con certificado autofirmado local (acepta el aviso del navegador la primera vez).');
  } else {
    console.log('AVISO: sin certificado local (.cert/dev.pfx). OAuth necesita HTTPS.');
  }
  console.log('Proxy de solo lectura a Bungie (manifest e iconos, con allowlist).');
  if (SERVER_OAUTH) {
    console.log(`OAuth de servidor activo (BUNGIE_CLIENT_ID / BUNGIE_API_KEY). Redirect: ${OAUTH_REDIRECT_URI || 'derivado del host de la petición (registra esa URL en Bungie)'}.`);
  } else {
    console.log('OAuth local: el navegador envía client_id y API key (modo desarrollo).');
  }
  const adminCount = adminIdsCache.size;
  if (adminCount) {
    console.log(`Admin: allowlist con ${adminCount} cuenta(s) de Bungie${supabaseActive ? ' (Supabase)' : ` (${ADMINS_FILE} / ADMIN_MEMBERSHIP_IDS)`}.`);
  } else {
    console.log(`Admin: allowlist vacía; la primera cuenta de Bungie que conecte será admin (${ADMINS_FILE})${adminBootstrapAllowed() ? '' : ' [bootstrap desactivado]'} .`);
  }
  const shutdown = () => {
    server.close(() => process.exit(0));
    const t = setTimeout(() => process.exit(0), 10000);
    if (typeof t.unref === 'function') t.unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
});
