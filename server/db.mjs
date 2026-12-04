import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Database from "better-sqlite3";

const FILES = path.resolve("data/files");

export function openDatabase(filename = path.resolve("data/mybill.db")) {
  if (filename !== ":memory:") fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.mkdirSync(FILES, { recursive: true });
  const db = new Database(filename);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  const columns = new Set(db.prepare("PRAGMA table_info(users)").all().map((column) => column.name));
  if (!columns.has("password_hash")) db.exec("ALTER TABLE users ADD COLUMN password_hash TEXT");
  if (!columns.has("onboarded_at")) db.exec("ALTER TABLE users ADD COLUMN onboarded_at TEXT");
  return db;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  mobile TEXT UNIQUE NOT NULL,
  email TEXT,
  name TEXT,
  created_at TEXT NOT NULL,
  last_context TEXT NOT NULL,
  consent_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE IF NOT EXISTS mobile_trials (
  hash TEXT PRIMARY KEY,
  used_at TEXT NOT NULL,
  retain_until TEXT
);
CREATE TABLE IF NOT EXISTS otp_challenges (
  id TEXT PRIMARY KEY,
  mobile TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  mobile TEXT,
  address TEXT,
  gstin TEXT,
  payment_instruction TEXT,
  logo_data_url TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL,
  plan TEXT NOT NULL,
  trial_ends_at TEXT,
  period_ends_at TEXT,
  past_due_until TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS layouts (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  family TEXT NOT NULL,
  version INTEGER NOT NULL,
  document TEXT NOT NULL,
  sample_file_id TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, family)
);
CREATE TABLE IF NOT EXISTS layout_versions (
  id TEXT PRIMARY KEY,
  layout_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  document TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  idem_scope TEXT NOT NULL,
  business_id TEXT,
  owner_user_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  doc_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  display_number TEXT,
  public_token TEXT UNIQUE,
  version INTEGER NOT NULL DEFAULT 1,
  amount_paise INTEGER NOT NULL DEFAULT 0,
  payload TEXT NOT NULL,
  layout_snapshot TEXT,
  issued_at TEXT NOT NULL,
  issued_on TEXT NOT NULL,
  voided_at TEXT,
  counts_as_sale INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(idem_scope, idempotency_key)
);
CREATE TABLE IF NOT EXISTS document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  layout_snapshot TEXT,
  amount_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS document_files (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  document_id TEXT,
  storage_key TEXT NOT NULL,
  mime TEXT,
  size INTEGER,
  checksum TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS wallet_entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  source_token TEXT,
  origin TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, idempotency_key)
);
CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  wallet_entry_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  remind_on TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS family_groups (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS family_members (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  mobile TEXT NOT NULL,
  user_id TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS family_shares (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  from_user_id TEXT NOT NULL,
  to_user_id TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS counters (
  business_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (business_id, kind)
);
CREATE TABLE IF NOT EXISTS extraction_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  business_id TEXT,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  error_code TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_failures (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  idempotency_key TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS billing_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  event_key TEXT UNIQUE NOT NULL,
  plan TEXT,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS abuse_reports (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL,
  reason TEXT NOT NULL,
  contact TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  subject TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_sessions (
  token TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  customer_user_id TEXT,
  customer_name TEXT NOT NULL,
  customer_mobile TEXT NOT NULL,
  location TEXT,
  preference TEXT NOT NULL,
  number TEXT NOT NULL,
  status TEXT NOT NULL,
  customer_note TEXT,
  shop_note TEXT,
  document_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS order_lines (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  quantity REAL NOT NULL,
  unit TEXT
);
CREATE INDEX IF NOT EXISTS orders_business ON orders (business_id, created_at);
CREATE INDEX IF NOT EXISTS orders_customer ON orders (customer_user_id);
`;

export function nowIso() {
  return new Date().toISOString();
}

export function id() {
  return crypto.randomUUID();
}

export function publicToken() {
  return crypto.randomBytes(16).toString("base64url");
}

export function mobileHash(mobile) {
  return crypto.createHash("sha256").update(String(mobile)).digest("hex");
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 32).toString("hex");
  return `${salt}:${hash}`;
}

export function checkPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash || hash.length !== 64) return false;
  const next = crypto.scryptSync(String(password), salt, 32).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(next, "hex"));
}

export function audit(db, actor, action, subject = "") {
  db.prepare("INSERT INTO audit_logs (id, actor, action, subject, created_at) VALUES (?, ?, ?, ?, ?)").run(id(), actor, action, subject, nowIso());
}

export function userByToken(db, token) {
  if (!token) return null;
  const row = db.prepare(`
    SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token = ? AND users.deleted_at IS NULL
  `).get(token);
  return row || null;
}

export function businessFor(db, userId, businessId) {
  return db.prepare("SELECT * FROM businesses WHERE id = ? AND owner_user_id = ?").get(businessId, userId) || null;
}

export function saveBytes(db, userId, { dataBase64, mime, filename, documentId }) {
  const buf = Buffer.from(String(dataBase64 || ""), "base64");
  if (!buf.length || buf.length > 10 * 1024 * 1024) {
    const error = new Error("file_too_large");
    error.status = 400;
    throw error;
  }
  const fileId = id();
  const key = fileId;
  fs.writeFileSync(path.join(FILES, key), buf);
  db.prepare(`INSERT INTO document_files (id, owner_user_id, document_id, storage_key, mime, size, checksum, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    fileId,
    userId,
    documentId || null,
    key,
    mime || "application/octet-stream",
    buf.length,
    crypto.createHash("sha256").update(buf).digest("hex"),
    nowIso(),
  );
  return { id: fileId, mime, filename, size: buf.length };
}

export function readFileRow(db, fileId) {
  const row = db.prepare("SELECT * FROM document_files WHERE id = ?").get(fileId);
  if (!row) return null;
  const abs = path.join(FILES, row.storage_key);
  if (!fs.existsSync(abs)) return null;
  return { row, bytes: fs.readFileSync(abs) };
}
