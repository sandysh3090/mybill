import express from "express";
import {
  PLAN_LIMITS,
  PLANS,
  defaultLayout,
  parseBillText,
  priceDocument,
  suggestLayoutFromText,
  todayKey,
} from "../shared/bill.mjs";
import {
  audit,
  businessFor,
  checkPassword,
  hashPassword,
  id,
  mobileHash,
  nowIso,
  publicToken,
  readFileRow,
  saveBytes,
  userByToken,
} from "./db.mjs";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "mybill-local";

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function parse(row, field) {
  if (!row || !row[field]) return null;
  return JSON.parse(row[field]);
}

function monthKey(date = new Date()) {
  return todayKey(date).slice(0, 7);
}

export function refreshSubscription(db, userId, clock = new Date()) {
  const sub = db.prepare("SELECT * FROM subscriptions WHERE user_id = ?").get(userId);
  if (!sub) return null;
  const now = clock.getTime();
  if (sub.status === "trialing" && sub.trial_ends_at && new Date(sub.trial_ends_at).getTime() <= now) {
    db.prepare("UPDATE subscriptions SET status = 'expired' WHERE id = ?").run(sub.id);
    sub.status = "expired";
  }
  if (sub.status === "past_due" && sub.past_due_until && new Date(sub.past_due_until).getTime() <= now) {
    db.prepare("UPDATE subscriptions SET status = 'expired' WHERE id = ?").run(sub.id);
    sub.status = "expired";
  }
  if (sub.status === "active" && sub.period_ends_at && new Date(sub.period_ends_at).getTime() <= now) {
    const past = new Date(now + 48 * 60 * 60 * 1000).toISOString();
    db.prepare("UPDATE subscriptions SET status = 'past_due', past_due_until = ? WHERE id = ?").run(past, sub.id);
    sub.status = "past_due";
    sub.past_due_until = past;
  }
  return db.prepare("SELECT * FROM subscriptions WHERE user_id = ?").get(userId);
}

function canCreate(sub) {
  return sub && ["trialing", "active", "past_due"].includes(sub.status);
}

function limitsFor(sub) {
  if (!sub || sub.status === "expired") return PLAN_LIMITS.expired;
  if (sub.status === "trialing") return PLAN_LIMITS.trial;
  return PLAN_LIMITS[sub.plan] || PLAN_LIMITS.plus;
}

function usage(db, userId, clock = new Date()) {
  const month = monthKey(clock);
  const businesses = db.prepare("SELECT COUNT(*) AS n FROM businesses WHERE owner_user_id = ?").get(userId).n;
  const documents = db.prepare(`
    SELECT COUNT(*) AS n FROM documents
    WHERE owner_user_id = ? AND origin = 'merchant_issued' AND substr(issued_on, 1, 7) = ?
  `).get(userId, month).n;
  const ocr = db.prepare(`
    SELECT COUNT(*) AS n FROM extraction_jobs
    WHERE user_id = ? AND status = 'done' AND substr(created_at, 1, 7) = ?
  `).get(userId, month.slice(0, 7) === month ? month : month).n;
  return { businesses, documents, ocr };
}

function nextNumber(db, businessId, kind) {
  db.prepare("INSERT INTO counters (business_id, kind, n) VALUES (?, ?, 0) ON CONFLICT(business_id, kind) DO NOTHING").run(businessId, kind);
  const row = db.prepare("UPDATE counters SET n = n + 1 WHERE business_id = ? AND kind = ? RETURNING n").get(businessId, kind);
  const prefix = kind === "bilty" ? "LR" : kind === "order" ? "ORD" : "BILL";
  return `${prefix}-${String(row.n).padStart(6, "0")}`;
}

function layoutRow(db, businessId, family) {
  return db.prepare("SELECT * FROM layouts WHERE business_id = ? AND family = ?").get(businessId, family);
}

function knownSnapshot(db, businessId, family, snapshot) {
  if (!snapshot || !snapshot.version) return null;
  const current = layoutRow(db, businessId, family);
  if (!current) return null;
  if (current.version === snapshot.version) return JSON.parse(current.document);
  const version = db.prepare("SELECT document FROM layout_versions WHERE layout_id = ? AND version = ?").get(current.id, snapshot.version);
  return version ? JSON.parse(version.document) : null;
}

function publicView(doc, business) {
  const payload = JSON.parse(doc.payload);
  delete payload.customerMobile;
  return {
    token: doc.public_token,
    origin: doc.origin,
    docType: doc.doc_type,
    displayNumber: doc.display_number,
    issuedAt: doc.issued_at,
    amountPaise: doc.amount_paise,
    version: doc.version,
    voided: Boolean(doc.voided_at),
    payload,
    layout: doc.layout_snapshot ? JSON.parse(doc.layout_snapshot) : null,
    business: business ? {
      name: business.name,
      type: business.type,
      address: business.address,
      mobile: business.mobile,
      gstin: business.gstin,
      paymentInstruction: business.payment_instruction,
      logoDataUrl: business.logo_data_url,
    } : null,
  };
}

function requireUser(db, req, res) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const user = userByToken(db, token);
  if (!user) {
    fail(res, 401, "auth_required");
    return null;
  }
  return user;
}

export function createApp(db, { clock } = {}) {
  const app = express();
  app.use(express.json({ limit: "12mb" }));
  const now = () => (clock ? clock() : new Date());

  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  app.post("/api/auth/register", (req, res) => {
    const name = String(req.body.name || "").trim();
    const mobile = cleanMobile(req.body.mobile);
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    if (name.length < 2) return fail(res, 400, "name_required");
    if (!mobile) return fail(res, 400, "invalid_mobile");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(res, 400, "invalid_email");
    if (password.length < 6) return fail(res, 400, "weak_password");
    if (db.prepare("SELECT id FROM users WHERE mobile = ? AND deleted_at IS NULL").get(mobile)) return fail(res, 409, "mobile_taken");
    const userId = id();
    const stamp = nowIso();
    db.prepare(`INSERT INTO users (id, mobile, email, name, password_hash, created_at, last_context, consent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, mobile, email || null, name, hashPassword(password), stamp, JSON.stringify({ mode: "customer" }), stamp);
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
    audit(db, userId, "register", mobile);
    attachOrdersForMobile(db, user);
    res.status(201).json(openSession(db, user));
  });

  app.post("/api/auth/login", (req, res) => {
    const mobile = cleanMobile(req.body.mobile);
    const password = String(req.body.password || "");
    if (!mobile) return fail(res, 400, "invalid_mobile");
    const recent = db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE actor = ? AND action = 'login_failed' AND created_at > ?").get(mobile, new Date(Date.now() - 10 * 60 * 1000).toISOString()).n;
    if (recent >= 8) return fail(res, 429, "login_rate_limited");
    const user = db.prepare("SELECT * FROM users WHERE mobile = ? AND deleted_at IS NULL").get(mobile);
    if (!user || !checkPassword(password, user.password_hash)) {
      audit(db, mobile, "login_failed", mobile);
      return fail(res, 401, "invalid_login");
    }
    audit(db, user.id, "login", mobile);
    attachOrdersForMobile(db, user);
    res.json(openSession(db, user));
  });

  app.post("/api/auth/logout", (req, res) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (token) db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    res.json({ ok: true });
  });

  app.get("/api/me", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    res.json(presentUser(db, user));
  });

  app.post("/api/me/onboarding", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    db.prepare("UPDATE users SET onboarded_at = ? WHERE id = ?").run(nowIso(), user.id);
    audit(db, user.id, "onboarding_done", user.id);
    res.json(presentUser(db, db.prepare("SELECT * FROM users WHERE id = ?").get(user.id)));
  });

  app.post("/api/me/context", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const mode = req.body.mode === "merchant" ? "merchant" : "customer";
    let businessId = req.body.businessId || null;
    if (mode === "merchant") {
      const owned = businessId ? businessFor(db, user.id, businessId) : db.prepare("SELECT * FROM businesses WHERE owner_user_id = ? ORDER BY created_at LIMIT 1").get(user.id);
      if (!owned) return fail(res, 404, "business_required");
      businessId = owned.id;
    } else businessId = null;
    const context = { mode, businessId };
    db.prepare("UPDATE users SET last_context = ? WHERE id = ?").run(JSON.stringify(context), user.id);
    res.json({ context });
  });

  app.delete("/api/me", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const retain = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
    db.prepare("UPDATE mobile_trials SET retain_until = ? WHERE hash = ?").run(retain, mobileHash(user.mobile));
    db.prepare("UPDATE users SET deleted_at = ?, mobile = ?, email = NULL, name = NULL WHERE id = ?").run(nowIso(), `deleted-${user.id}`, user.id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(user.id);
    audit(db, user.id, "account_delete", user.id);
    res.json({ ok: true, undoDays: 7 });
  });

  app.get("/api/me/export", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const businesses = db.prepare("SELECT id, name, type, mobile, address, gstin FROM businesses WHERE owner_user_id = ?").all(user.id);
    const documents = db.prepare("SELECT id, origin, doc_type, display_number, amount_paise, payload, issued_at, voided_at FROM documents WHERE owner_user_id = ?").all(user.id)
      .map((doc) => ({ ...doc, payload: JSON.parse(doc.payload) }));
    const wallet = db.prepare("SELECT id, origin, snapshot, created_at FROM wallet_entries WHERE user_id = ?").all(user.id)
      .map((entry) => ({ ...entry, snapshot: JSON.parse(entry.snapshot) }));
    audit(db, user.id, "export", user.id);
    res.json({ exportedAt: nowIso(), businesses, documents, wallet });
  });

  app.post("/api/businesses", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const name = String(req.body.name || "").trim();
    const type = String(req.body.type || "retail");
    const mobile = String(req.body.mobile || user.mobile);
    if (!name) return fail(res, 400, "name_required");
    const sub = ensureSubscription(db, user, now());
    const limit = limitsFor(sub);
    const count = db.prepare("SELECT COUNT(*) AS n FROM businesses WHERE owner_user_id = ?").get(user.id).n;
    if (!canCreate(sub) || count >= limit.businesses) return fail(res, 402, "subscription_required");
    const businessId = id();
    const stamp = nowIso();
    db.prepare(`INSERT INTO businesses (id, owner_user_id, name, type, mobile, address, gstin, payment_instruction, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(businessId, user.id, name, type, mobile, req.body.address || "", req.body.gstin || "", req.body.paymentInstruction || "", stamp);
    for (const family of ["bill", "bilty"]) {
      const layout = defaultLayout(family, type);
      const layoutId = id();
      db.prepare(`INSERT INTO layouts (id, business_id, family, version, document, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
        .run(layoutId, businessId, family, layout.version, JSON.stringify(layout), stamp);
      db.prepare("INSERT INTO layout_versions (id, layout_id, version, document, created_at) VALUES (?, ?, ?, ?, ?)")
        .run(id(), layoutId, layout.version, JSON.stringify(layout), stamp);
    }
    db.prepare("UPDATE users SET last_context = ? WHERE id = ?").run(JSON.stringify({ mode: "merchant", businessId }), user.id);
    res.status(201).json({ business: presentBusiness(db.prepare("SELECT * FROM businesses WHERE id = ?").get(businessId)), subscription: refreshSubscription(db, user.id, now()) });
  });

  app.get("/api/businesses", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    res.json({ businesses: db.prepare("SELECT * FROM businesses WHERE owner_user_id = ? ORDER BY created_at").all(user.id).map(presentBusiness) });
  });

  app.patch("/api/businesses/:id", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const business = businessFor(db, user.id, req.params.id);
    if (!business) return fail(res, 404, "not_found");
    const next = {
      name: req.body.name ?? business.name,
      address: req.body.address ?? business.address,
      gstin: req.body.gstin ?? business.gstin,
      mobile: req.body.mobile ?? business.mobile,
      payment_instruction: req.body.paymentInstruction ?? business.payment_instruction,
      logo_data_url: req.body.logoDataUrl ?? business.logo_data_url,
    };
    db.prepare(`UPDATE businesses SET name = ?, address = ?, gstin = ?, mobile = ?, payment_instruction = ?, logo_data_url = ? WHERE id = ?`)
      .run(next.name, next.address, next.gstin, next.mobile, next.payment_instruction, next.logo_data_url, business.id);
    res.json({ business: presentBusiness(db.prepare("SELECT * FROM businesses WHERE id = ?").get(business.id)) });
  });

  app.get("/api/layouts", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const business = businessFor(db, user.id, req.query.businessId);
    if (!business) return fail(res, 404, "not_found");
    const rows = db.prepare("SELECT * FROM layouts WHERE business_id = ?").all(business.id);
    res.json({
      layouts: rows.map((row) => ({
        id: row.id,
        family: row.family,
        version: row.version,
        document: JSON.parse(row.document),
        sampleFileId: row.sample_file_id,
      })),
    });
  });

  app.put("/api/layouts/:family", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const family = req.params.family === "bilty" ? "bilty" : "bill";
    const business = businessFor(db, user.id, req.body.businessId);
    if (!business) return fail(res, 404, "not_found");
    const current = layoutRow(db, business.id, family);
    const document = { ...req.body.layout, family, version: (current?.version || 0) + 1 };
    document.blocks = (document.blocks || []).filter((block) => block.id !== "legal");
    const stamp = nowIso();
    db.prepare("UPDATE layouts SET version = ?, document = ?, updated_at = ? WHERE id = ?").run(document.version, JSON.stringify(document), stamp, current.id);
    db.prepare("INSERT INTO layout_versions (id, layout_id, version, document, created_at) VALUES (?, ?, ?, ?, ?)").run(id(), current.id, document.version, JSON.stringify(document), stamp);
    const old = db.prepare("SELECT id FROM layout_versions WHERE layout_id = ? ORDER BY version DESC").all(current.id);
    for (const extra of old.slice(20)) db.prepare("DELETE FROM layout_versions WHERE id = ?").run(extra.id);
    if (req.body.applyToDocumentId) {
      const doc = db.prepare("SELECT * FROM documents WHERE id = ? AND owner_user_id = ?").get(req.body.applyToDocumentId, user.id);
      if (doc) db.prepare("UPDATE documents SET layout_snapshot = ? WHERE id = ?").run(JSON.stringify(document), doc.id);
    }
    res.json({ layout: document });
  });

  app.post("/api/layouts/:family/sample", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const family = req.params.family === "bilty" ? "bilty" : "bill";
    const business = businessFor(db, user.id, req.body.businessId);
    if (!business) return fail(res, 404, "not_found");
    const sub = refreshSubscription(db, user.id, now());
    const used = usage(db, user.id, now());
    if (used.ocr >= limitsFor(sub).ocr) return fail(res, 402, "ocr_limit");
    let file = null;
    if (req.body.dataBase64) file = saveBytes(db, user.id, req.body);
    const suggestion = suggestLayoutFromText(req.body.text || "", family);
    db.prepare("INSERT INTO extraction_jobs (id, user_id, business_id, kind, status, created_at) VALUES (?, ?, ?, 'sample', 'done', ?)").run(id(), user.id, business.id, nowIso());
    if (file) db.prepare("UPDATE layouts SET sample_file_id = ? WHERE business_id = ? AND family = ?").run(file.id, business.id, family);
    res.json({ suggestion, fileId: file?.id || null });
  });

  app.post("/api/ocr", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const sub = refreshSubscription(db, user.id, now());
    if (req.body.businessId && !canCreate(sub)) return fail(res, 402, "subscription_required");
    const used = usage(db, user.id, now());
    if (used.ocr >= limitsFor(sub).ocr && req.body.businessId) return fail(res, 402, "ocr_limit");
    let file = null;
    if (req.body.dataBase64) file = saveBytes(db, user.id, req.body);
    const suggestion = parseBillText(req.body.text || "");
    db.prepare("INSERT INTO extraction_jobs (id, user_id, business_id, kind, status, created_at) VALUES (?, ?, ?, 'paper', 'done', ?)").run(id(), user.id, req.body.businessId || null, nowIso());
    res.json({ suggestion, fileId: file?.id || null });
  });

  app.post("/api/documents", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const result = createMerchantDocument(db, user, req.body, now());
    if (result.error) return fail(res, result.status, result.error);
    res.status(result.created ? 201 : 200).json(result.body);
  });

  app.post("/api/sync", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const results = [];
    for (const item of req.body.documents || []) {
      const result = createMerchantDocument(db, user, item, now());
      results.push(result.error ? { idempotencyKey: item.idempotencyKey, error: result.error } : { idempotencyKey: item.idempotencyKey, document: result.body.document });
      if (result.error) {
        db.prepare("INSERT INTO sync_failures (id, user_id, idempotency_key, error_code, created_at) VALUES (?, ?, ?, ?, ?)").run(id(), user.id, item.idempotencyKey || "", result.error, nowIso());
      }
    }
    res.json({ results });
  });

  app.get("/api/documents", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const business = businessFor(db, user.id, req.query.businessId);
    if (!business) return fail(res, 404, "not_found");
    const q = String(req.query.q || "").trim().replace(/[%_]/g, "");
    const rows = db.prepare("SELECT * FROM documents WHERE business_id = ? ORDER BY created_at DESC").all(business.id)
      .filter((doc) => !q || JSON.stringify(doc).toLowerCase().includes(q.toLowerCase()));
    res.json({
      documents: rows.map((doc) => ({
        ...summarize(doc),
        payload: JSON.parse(doc.payload),
        layout: doc.layout_snapshot ? JSON.parse(doc.layout_snapshot) : null,
      })),
      today: todayStats(db, business.id, now()),
    });
  });

  app.get("/api/documents/:docId", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const doc = db.prepare("SELECT * FROM documents WHERE id = ? AND owner_user_id = ?").get(req.params.docId, user.id);
    if (!doc) return fail(res, 404, "not_found");
    const business = doc.business_id ? db.prepare("SELECT * FROM businesses WHERE id = ?").get(doc.business_id) : null;
    res.json({ document: { ...summarize(doc), payload: JSON.parse(doc.payload), layout: doc.layout_snapshot ? JSON.parse(doc.layout_snapshot) : null, business } });
  });

  app.patch("/api/documents/:docId", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const doc = db.prepare("SELECT * FROM documents WHERE id = ? AND owner_user_id = ?").get(req.params.docId, user.id);
    if (!doc || doc.voided_at) return fail(res, 404, "not_found");
    const current = JSON.parse(doc.payload);
    const next = { ...current, ...req.body.payload };
    const priced = priceDocument({ ...next, docType: doc.doc_type });
    if (!priced.ok) return fail(res, 400, priced.error);
    const version = doc.version + 1;
    db.prepare("INSERT INTO document_versions (id, document_id, version, payload, layout_snapshot, amount_paise, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id(), doc.id, doc.version, doc.payload, doc.layout_snapshot, doc.amount_paise, nowIso());
    db.prepare("UPDATE documents SET payload = ?, amount_paise = ?, version = ? WHERE id = ?")
      .run(JSON.stringify({ ...next, items: priced.items, amountPaise: priced.amountPaise }), priced.amountPaise, version, doc.id);
    res.json({ document: summarize(db.prepare("SELECT * FROM documents WHERE id = ?").get(doc.id)) });
  });

  app.post("/api/documents/:docId/void", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const doc = db.prepare("SELECT * FROM documents WHERE id = ? AND owner_user_id = ?").get(req.params.docId, user.id);
    if (!doc) return fail(res, 404, "not_found");
    db.prepare("UPDATE documents SET voided_at = ?, counts_as_sale = 0 WHERE id = ?").run(nowIso(), doc.id);
    audit(db, user.id, "void", doc.id);
    res.json({ ok: true });
  });

  app.post("/api/documents/:docId/revoke", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const doc = db.prepare("SELECT * FROM documents WHERE id = ? AND owner_user_id = ?").get(req.params.docId, user.id);
    if (!doc) return fail(res, 404, "not_found");
    const token = publicToken();
    db.prepare("UPDATE documents SET public_token = ? WHERE id = ?").run(token, doc.id);
    audit(db, user.id, "revoke_token", doc.id);
    res.json({ token });
  });

  app.get("/api/public/:token", (req, res) => {
    const doc = db.prepare("SELECT * FROM documents WHERE public_token = ?").get(req.params.token);
    if (!doc) return fail(res, 404, "not_found");
    const business = doc.business_id ? db.prepare("SELECT * FROM businesses WHERE id = ?").get(doc.business_id) : null;
    res.json(publicView(doc, business));
  });

  app.get("/api/public/business/:token", (req, res) => {
    const business = db.prepare("SELECT * FROM businesses WHERE id = ?").get(req.params.token);
    if (!business) return fail(res, 404, "not_found");
    res.json({ name: business.name, type: business.type, mobile: business.mobile || "", address: business.address || "" });
  });

  app.post("/api/public/business/:token/orders", (req, res) => {
    const business = db.prepare("SELECT * FROM businesses WHERE id = ?").get(req.params.token);
    if (!business) return fail(res, 404, "not_found");
    const result = placeOrder(db, business, req.body, optionalUser(db, req));
    if (result.error) return fail(res, result.status, result.error);
    res.status(result.created ? 201 : 200).json({ order: result.order, created: result.created });
  });

  app.get("/api/businesses/search", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const q = String(req.query.q || "").trim().replace(/[%_]/g, "");
    if (q.length < 2) return res.json({ businesses: [] });
    const rows = db.prepare("SELECT id, name, type, mobile, address FROM businesses WHERE name LIKE ? COLLATE NOCASE ORDER BY name LIMIT 8").all(`%${q}%`);
    res.json({ businesses: rows.map((row) => ({ id: row.id, name: row.name, type: row.type, mobile: row.mobile || "", address: row.address || "" })) });
  });

  app.get("/api/orders", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    if (String(req.query.mine || "") === "1") {
      const rows = db.prepare("SELECT * FROM orders WHERE customer_user_id = ? ORDER BY updated_at DESC").all(user.id);
      return res.json({ orders: rows.map((order) => presentOrder(db, order)) });
    }
    const business = businessFor(db, user.id, req.query.businessId);
    if (!business) return fail(res, 404, "not_found");
    const rows = db.prepare("SELECT * FROM orders WHERE business_id = ? ORDER BY updated_at DESC").all(business.id);
    res.json({ orders: rows.map((order) => presentOrder(db, order)) });
  });

  app.get("/api/orders/:orderId", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const order = orderForUser(db, user, req.params.orderId);
    if (!order) return fail(res, 404, "not_found");
    res.json({ order: presentOrder(db, order) });
  });

  app.patch("/api/orders/:orderId", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(req.params.orderId);
    const business = order && businessFor(db, user.id, order.business_id);
    if (!order || !business) return fail(res, 404, "not_found");
    const result = updateOrder(db, order, req.body);
    if (result.error) return fail(res, result.status, result.error);
    res.json({ order: presentOrder(db, result.order) });
  });

  app.post("/api/orders/:orderId/bill", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(req.params.orderId);
    const business = order && businessFor(db, user.id, order.business_id);
    if (!order || !business) return fail(res, 404, "not_found");
    const result = billOrder(db, user, order, business, req.body, now());
    if (result.error) return fail(res, result.status, result.error);
    res.status(result.created ? 201 : 200).json(result.body);
  });

  app.post("/api/orders/:orderId/link", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(req.params.orderId);
    const business = order && businessFor(db, user.id, order.business_id);
    if (!order || !business) return fail(res, 404, "not_found");
    const doc = db.prepare("SELECT * FROM documents WHERE id = ? AND business_id = ?").get(req.body.documentId, business.id);
    if (!doc) return fail(res, 404, "not_found");
    if (!["delivered", "picked_up", "billed"].includes(order.status)) return fail(res, 400, "not_ready");
    if (order.document_id && order.document_id !== doc.id) return fail(res, 409, "already_billed");
    finishOrderBill(db, order, doc);
    res.json({ order: presentOrder(db, db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id)), document: summarize(doc) });
  });

  app.post("/api/abuse", (req, res) => {
    const token = String(req.body.token || "");
    if (!token) return fail(res, 400, "token_required");
    db.prepare("INSERT INTO abuse_reports (id, token, reason, contact, created_at) VALUES (?, ?, ?, ?, ?)").run(id(), token, String(req.body.reason || "other").slice(0, 200), String(req.body.contact || "").slice(0, 80), nowIso());
    res.json({ ok: true });
  });

  app.post("/api/wallet", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    if (req.body.manual) {
      const entryId = id();
      const key = req.body.idempotencyKey || entryId;
      const snapshot = {
        origin: "customer_upload",
        businessName: String(req.body.businessName || "Paper bill"),
        amountPaise: Math.max(0, Math.round(Number(req.body.amountPaise) || 0)),
        issuedAt: req.body.issuedAt || nowIso(),
        note: String(req.body.note || ""),
        confirmed: true,
        fileId: req.body.fileId || null,
      };
      const existing = db.prepare("SELECT * FROM wallet_entries WHERE user_id = ? AND idempotency_key = ?").get(user.id, key);
      if (existing) return res.json({ entry: { ...existing, snapshot: JSON.parse(existing.snapshot) }, created: false });
      db.prepare("INSERT INTO wallet_entries (id, user_id, origin, snapshot, idempotency_key, created_at) VALUES (?, ?, 'customer_upload', ?, ?, ?)").run(entryId, user.id, JSON.stringify(snapshot), key, nowIso());
      return res.status(201).json({ entry: { id: entryId, origin: "customer_upload", snapshot }, created: true });
    }
    const doc = db.prepare("SELECT * FROM documents WHERE public_token = ?").get(req.body.token);
    if (!doc) return fail(res, 404, "not_found");
    const existing = db.prepare("SELECT * FROM wallet_entries WHERE user_id = ? AND idempotency_key = ?").get(user.id, doc.public_token);
    if (existing) return res.json({ entry: { ...existing, snapshot: JSON.parse(existing.snapshot) }, created: false });
    const business = doc.business_id ? db.prepare("SELECT * FROM businesses WHERE id = ?").get(doc.business_id) : null;
    const view = publicView(doc, business);
    const snapshot = { ...view, savedVersion: doc.version, confirmed: true };
    const entryId = id();
    db.prepare("INSERT INTO wallet_entries (id, user_id, source_token, origin, snapshot, idempotency_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(entryId, user.id, doc.public_token, "merchant_issued", JSON.stringify(snapshot), doc.public_token, nowIso());
    res.status(201).json({ entry: { id: entryId, origin: "merchant_issued", snapshot }, created: true });
  });

  app.get("/api/wallet", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const q = String(req.query.q || "").trim().toLowerCase();
    const entries = db.prepare("SELECT * FROM wallet_entries WHERE user_id = ? ORDER BY created_at DESC").all(user.id)
      .map((entry) => ({ id: entry.id, origin: entry.origin, createdAt: entry.created_at, snapshot: JSON.parse(entry.snapshot) }))
      .filter((entry) => !q || JSON.stringify(entry.snapshot).toLowerCase().includes(q));
    const month = monthKey(now());
    const spending = entries.reduce((sum, entry) => {
      const snap = entry.snapshot;
      const issued = String(snap.issuedAt || entry.createdAt || "");
      const on = issued.slice(0, 7) === month || todayKey(new Date(issued)).slice(0, 7) === month;
      if (!on || !snap.confirmed || snap.voided) return sum;
      return sum + (Number(snap.amountPaise) || 0);
    }, 0);
    res.json({ entries, spendingPaise: spending });
  });

  app.delete("/api/wallet/:entryId", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    db.prepare("DELETE FROM wallet_entries WHERE id = ? AND user_id = ?").run(req.params.entryId, user.id);
    res.json({ ok: true });
  });

  app.post("/api/reminders", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const entry = db.prepare("SELECT * FROM wallet_entries WHERE id = ? AND user_id = ?").get(req.body.walletEntryId, user.id);
    if (!entry) return fail(res, 404, "not_found");
    const reminderId = id();
    db.prepare("INSERT INTO reminders (id, user_id, wallet_entry_id, kind, remind_on, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(reminderId, user.id, entry.id, req.body.kind === "return" ? "return" : "warranty", req.body.remindOn, req.body.note || "", nowIso());
    res.status(201).json({ id: reminderId });
  });

  app.get("/api/reminders", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const today = todayKey(now());
    const rows = db.prepare("SELECT * FROM reminders WHERE user_id = ? ORDER BY remind_on").all(user.id);
    res.json({ reminders: rows, dueSoon: rows.filter((row) => row.remind_on <= today || row.remind_on <= addDays(today, 7)) });
  });

  app.post("/api/family", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    let group = db.prepare("SELECT * FROM family_groups WHERE owner_user_id = ?").get(user.id);
    if (!group) {
      group = { id: id(), owner_user_id: user.id, created_at: nowIso() };
      db.prepare("INSERT INTO family_groups (id, owner_user_id, created_at) VALUES (?, ?, ?)").run(group.id, user.id, group.created_at);
    }
    res.json({ group });
  });

  app.post("/api/family/invite", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const group = db.prepare("SELECT * FROM family_groups WHERE owner_user_id = ?").get(user.id);
    if (!group) return fail(res, 404, "group_required");
    const mobile = String(req.body.mobile || "").replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(mobile) || mobile === user.mobile) return fail(res, 400, "invalid_mobile");
    const memberId = id();
    db.prepare("INSERT INTO family_members (id, group_id, mobile, status, created_at) VALUES (?, ?, ?, 'invited', ?)").run(memberId, group.id, mobile, nowIso());
    res.status(201).json({ id: memberId });
  });

  app.post("/api/family/accept", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const member = db.prepare("SELECT * FROM family_members WHERE id = ? AND mobile = ?").get(req.body.memberId, user.mobile);
    if (!member) return fail(res, 404, "not_found");
    db.prepare("UPDATE family_members SET status = 'accepted', user_id = ? WHERE id = ?").run(user.id, member.id);
    res.json({ ok: true });
  });

  app.get("/api/family", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const group = db.prepare("SELECT * FROM family_groups WHERE owner_user_id = ?").get(user.id);
    const members = group ? db.prepare("SELECT id, mobile, status FROM family_members WHERE group_id = ?").all(group.id) : [];
    const invites = db.prepare("SELECT family_members.id, family_members.status, users.mobile AS fromMobile FROM family_members LEFT JOIN family_groups ON family_groups.id = family_members.group_id LEFT JOIN users ON users.id = family_groups.owner_user_id WHERE family_members.mobile = ?").all(user.mobile);
    res.json({ group, members, invites });
  });

  app.post("/api/family/share", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const entry = db.prepare("SELECT * FROM wallet_entries WHERE id = ? AND user_id = ?").get(req.body.walletEntryId, user.id);
    const member = db.prepare("SELECT * FROM family_members WHERE id = ? AND status = 'accepted'").get(req.body.memberId);
    if (!entry || !member || !member.user_id) return fail(res, 404, "not_found");
    const snapshot = { ...JSON.parse(entry.snapshot), origin: "family_copy", sharedBy: user.mobile };
    db.prepare("INSERT INTO wallet_entries (id, user_id, origin, snapshot, idempotency_key, created_at) VALUES (?, ?, 'family_copy', ?, ?, ?)").run(id(), member.user_id, JSON.stringify(snapshot), `family-${entry.id}-${member.user_id}`, nowIso());
    db.prepare("INSERT INTO family_shares (id, group_id, from_user_id, to_user_id, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id(), member.group_id, user.id, member.user_id, JSON.stringify(snapshot), nowIso());
    res.status(201).json({ ok: true });
  });

  app.get("/api/files/:fileId", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const file = readFileRow(db, req.params.fileId);
    if (!file || file.row.owner_user_id !== user.id) return fail(res, 404, "not_found");
    res.setHeader("Content-Type", file.row.mime || "application/octet-stream");
    res.send(file.bytes);
  });

  app.get("/api/billing", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    res.json({ subscription: refreshSubscription(db, user.id, now()), plans: PLANS, usage: usage(db, user.id, now()), limits: limitsFor(refreshSubscription(db, user.id, now())) });
  });

  app.post("/api/billing/checkout", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    const plan = PLANS.find((item) => item.id === req.body.plan);
    if (!plan) return fail(res, 400, "unknown_plan");
    const eventKey = req.body.eventKey || id();
    const existing = db.prepare("SELECT * FROM billing_events WHERE event_key = ?").get(eventKey);
    if (!existing) {
      db.prepare("INSERT INTO billing_events (id, user_id, event_key, plan, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id(), user.id, eventKey, plan.id, JSON.stringify({ provider: "local-test", amountPaise: plan.pricePaise }), nowIso());
      const period = new Date(now().getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare("UPDATE subscriptions SET status = 'active', plan = ?, period_ends_at = ?, past_due_until = NULL WHERE user_id = ?").run(plan.id, period, user.id);
      audit(db, user.id, "subscription_paid", plan.id);
    }
    res.json({ subscription: refreshSubscription(db, user.id, now()), testPayment: true });
  });

  app.post("/api/billing/expire", (req, res) => {
    const user = requireUser(db, req, res);
    if (!user) return;
    db.prepare("UPDATE subscriptions SET status = 'expired', trial_ends_at = ? WHERE user_id = ?").run(new Date(Date.now() - 1000).toISOString(), user.id);
    res.json({ subscription: refreshSubscription(db, user.id, now()) });
  });

  app.post("/api/admin/login", (req, res) => {
    if (req.body.password !== ADMIN_PASSWORD) return fail(res, 401, "invalid_admin");
    const token = publicToken();
    db.prepare("INSERT INTO admin_sessions (token, created_at) VALUES (?, ?)").run(token, nowIso());
    audit(db, "admin", "admin_login", "");
    res.json({ token });
  });

  app.get("/api/admin/overview", (req, res) => {
    const token = (req.headers.authorization || "").replace("Bearer ", "");
    if (!db.prepare("SELECT token FROM admin_sessions WHERE token = ?").get(token)) return fail(res, 401, "admin_required");
    audit(db, "admin", "admin_read", "overview");
    res.json({
      users: db.prepare("SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL").get().n,
      businesses: db.prepare("SELECT COUNT(*) AS n FROM businesses").get().n,
      documents: db.prepare("SELECT COUNT(*) AS n FROM documents").get().n,
      syncFailures: db.prepare("SELECT COUNT(*) AS n FROM sync_failures").get().n,
      ocrJobs: db.prepare("SELECT status, COUNT(*) AS n FROM extraction_jobs GROUP BY status").all(),
      subscriptions: db.prepare("SELECT status, COUNT(*) AS n FROM subscriptions GROUP BY status").all(),
      abuseReports: db.prepare("SELECT COUNT(*) AS n FROM abuse_reports").get().n,
    });
  });

  return app;
}

function addDays(day, days) {
  const date = new Date(`${day}T00:00:00+05:30`);
  date.setDate(date.getDate() + days);
  return todayKey(date);
}

function presentBusiness(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    mobile: row.mobile,
    address: row.address || "",
    gstin: row.gstin || "",
    paymentInstruction: row.payment_instruction || "",
    logoDataUrl: row.logo_data_url || "",
  };
}

function cleanMobile(value) {
  const mobile = String(value || "").replace(/\D/g, "").slice(-10);
  return /^[6-9]\d{9}$/.test(mobile) ? mobile : "";
}

function openSession(db, user) {
  const token = publicToken() + publicToken();
  db.prepare("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)").run(token, user.id, nowIso());
  return { token, user: presentUser(db, user) };
}

function presentUser(db, user) {
  const businesses = db.prepare("SELECT * FROM businesses WHERE owner_user_id = ? ORDER BY created_at").all(user.id).map(presentBusiness);
  return {
    id: user.id,
    name: user.name || "",
    mobile: user.mobile,
    email: user.email,
    needsOnboarding: !user.onboarded_at,
    context: JSON.parse(user.last_context),
    businesses,
    subscription: refreshSubscription(db, user.id),
  };
}

function ensureSubscription(db, user, clock) {
  let sub = refreshSubscription(db, user.id, clock);
  if (sub) return sub;
  const hash = mobileHash(user.mobile);
  const prior = db.prepare("SELECT * FROM mobile_trials WHERE hash = ?").get(hash);
  const retained = prior?.retain_until && new Date(prior.retain_until).getTime() > clock.getTime();
  const trialBlocked = prior && (!prior.retain_until || retained);
  const status = trialBlocked ? "expired" : "trialing";
  const trialEnds = new Date(clock.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare("INSERT INTO subscriptions (id, user_id, status, plan, trial_ends_at, created_at) VALUES (?, ?, ?, 'trial', ?, ?)").run(id(), user.id, status, trialEnds, nowIso());
  if (!prior) db.prepare("INSERT INTO mobile_trials (hash, used_at) VALUES (?, ?)").run(hash, nowIso());
  return refreshSubscription(db, user.id, clock);
}

function summarize(doc) {
  return {
    id: doc.id,
    businessId: doc.business_id,
    origin: doc.origin,
    docType: doc.doc_type,
    displayNumber: doc.display_number,
    publicToken: doc.public_token,
    amountPaise: doc.amount_paise,
    issuedAt: doc.issued_at,
    voided: Boolean(doc.voided_at),
    version: doc.version,
    status: "synced",
    countsAsSale: Boolean(doc.counts_as_sale),
  };
}

function todayStats(db, businessId, clock) {
  const day = todayKey(clock);
  const rows = db.prepare(`
    SELECT amount_paise FROM documents
    WHERE business_id = ? AND issued_on = ? AND origin = 'merchant_issued' AND counts_as_sale = 1 AND voided_at IS NULL AND doc_type != 'transport_note'
  `).all(businessId, day);
  return {
    count: rows.length,
    totalPaise: rows.reduce((sum, row) => sum + row.amount_paise, 0),
  };
}

function optionalUser(db, req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return token ? userByToken(db, token) : null;
}

function orderLines(db, orderId) {
  return db.prepare("SELECT id, name, quantity, unit, position FROM order_lines WHERE order_id = ? ORDER BY position").all(orderId);
}

function presentOrder(db, order) {
  const business = db.prepare("SELECT id, name, type, mobile, address FROM businesses WHERE id = ?").get(order.business_id);
  return {
    id: order.id,
    businessId: order.business_id,
    number: order.number,
    status: order.status,
    customerName: order.customer_name,
    customerMobile: order.customer_mobile,
    location: order.location || "",
    preference: order.preference,
    customerNote: order.customer_note || "",
    shopNote: order.shop_note || "",
    documentId: order.document_id || "",
    createdAt: order.created_at,
    business: business ? { id: business.id, name: business.name, type: business.type, mobile: business.mobile || "", address: business.address || "" } : null,
    lines: orderLines(db, order.id),
  };
}

function orderForUser(db, user, orderId) {
  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId);
  if (!order) return null;
  if (order.customer_user_id === user.id) return order;
  if (businessFor(db, user.id, order.business_id)) return order;
  return null;
}

function parseOrderLines(raw) {
  if (!Array.isArray(raw)) return { lines: [] };
  const lines = [];
  for (const row of raw) {
    const name = String(row?.name || "").trim().slice(0, 80);
    if (!name) continue;
    const quantity = Math.round(Number(row.quantity) * 1000) / 1000;
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) return { error: "invalid_line" };
    lines.push({ name, quantity, unit: String(row.unit || "").trim().slice(0, 8) });
  }
  if (lines.length > 40) return { error: "items_required" };
  return { lines };
}

function insertOrderLines(db, orderId, lines, start) {
  const insert = db.prepare("INSERT INTO order_lines (id, order_id, position, name, quantity, unit) VALUES (?, ?, ?, ?, ?, ?)");
  lines.forEach((line, index) => insert.run(id(), orderId, start + index, line.name, line.quantity, line.unit));
}

function placeOrder(db, business, body, actor) {
  const name = String(body.customerName || actor?.name || "").trim().slice(0, 80);
  const mobile = cleanMobile(body.customerMobile || actor?.mobile);
  const preference = body.preference === "pickup" ? "pickup" : body.preference === "delivery" ? "delivery" : "";
  const parsed = parseOrderLines(body.lines);
  const note = String(body.customerNote || "").trim().slice(0, 1000);
  if (name.length < 2) return { error: "name_required", status: 400 };
  if (!mobile) return { error: "invalid_mobile", status: 400 };
  if (!preference) return { error: "preference_required", status: 400 };
  if (parsed.error) return { error: parsed.error, status: 400 };
  if (!parsed.lines.length && !note) return { error: "order_required", status: 400 };
  const location = String(body.location || "").trim().slice(0, 160);
  const actorId = actor && actor.mobile === mobile ? actor.id : null;
  const stamp = nowIso();
  const open = db.prepare("SELECT * FROM orders WHERE business_id = ? AND customer_mobile = ? AND status = 'open'").get(business.id, mobile);
  if (open) {
    const count = db.prepare("SELECT COUNT(*) AS n FROM order_lines WHERE order_id = ?").get(open.id).n;
    insertOrderLines(db, open.id, parsed.lines, count);
    db.prepare(`UPDATE orders SET customer_name = ?, location = ?, preference = ?, customer_note = ?, customer_user_id = COALESCE(customer_user_id, ?), updated_at = ? WHERE id = ?`)
      .run(name, location, preference, note || open.customer_note || "", actorId, stamp, open.id);
    return { created: false, order: presentOrder(db, db.prepare("SELECT * FROM orders WHERE id = ?").get(open.id)) };
  }
  const orderId = id();
  const number = nextNumber(db, business.id, "order");
  db.prepare(`INSERT INTO orders (
    id, business_id, customer_user_id, customer_name, customer_mobile, location, preference, number, status, customer_note, shop_note, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, '', ?, ?)`).run(orderId, business.id, actorId, name, mobile, location, preference, number, note, stamp, stamp);
  insertOrderLines(db, orderId, parsed.lines, 0);
  return { created: true, order: presentOrder(db, db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId)) };
}

function updateOrder(db, order, body) {
  const stamp = nowIso();
  if (Object.prototype.hasOwnProperty.call(body, "shopNote")) {
    if (!["open", "accepted"].includes(order.status)) return { error: "not_ready", status: 400 };
    const shopNote = String(body.shopNote || "").trim().slice(0, 280);
    db.prepare("UPDATE orders SET shop_note = ?, updated_at = ? WHERE id = ?").run(shopNote, stamp, order.id);
  }
  const status = String(body.status || "");
  const allowed = {
    open: ["accepted", "rejected"],
    accepted: ["delivered", "picked_up"],
  };
  if (status) {
    if (!(allowed[order.status] || []).includes(status)) return { error: "not_ready", status: 400 };
    db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(status, stamp, order.id);
  }
  return { order: db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id) };
}

function walletFromDocument(db, userId, doc) {
  if (!doc || !userId) return;
  const existing = db.prepare("SELECT id FROM wallet_entries WHERE user_id = ? AND idempotency_key = ?").get(userId, doc.public_token);
  if (existing) return;
  const business = doc.business_id ? db.prepare("SELECT * FROM businesses WHERE id = ?").get(doc.business_id) : null;
  const view = publicView(doc, business);
  const snapshot = { ...view, savedVersion: doc.version, confirmed: true };
  db.prepare("INSERT INTO wallet_entries (id, user_id, source_token, origin, snapshot, idempotency_key, created_at) VALUES (?, ?, ?, 'merchant_issued', ?, ?, ?)").run(id(), userId, doc.public_token, JSON.stringify(snapshot), doc.public_token, nowIso());
}

function finishOrderBill(db, order, doc) {
  db.prepare("UPDATE orders SET document_id = ?, status = 'billed', updated_at = ? WHERE id = ?").run(doc.id, nowIso(), order.id);
  const matched = order.customer_user_id
    ? db.prepare("SELECT * FROM users WHERE id = ? AND deleted_at IS NULL").get(order.customer_user_id)
    : db.prepare("SELECT * FROM users WHERE mobile = ? AND deleted_at IS NULL").get(order.customer_mobile);
  if (matched) {
    if (!order.customer_user_id) db.prepare("UPDATE orders SET customer_user_id = ? WHERE id = ?").run(matched.id, order.id);
    walletFromDocument(db, matched.id, doc);
  }
}

function attachOrdersForMobile(db, user) {
  const orders = db.prepare("SELECT * FROM orders WHERE customer_mobile = ? AND (customer_user_id IS NULL OR customer_user_id = '')").all(user.mobile);
  for (const order of orders) {
    db.prepare("UPDATE orders SET customer_user_id = ? WHERE id = ?").run(user.id, order.id);
    if (order.document_id) walletFromDocument(db, user.id, db.prepare("SELECT * FROM documents WHERE id = ?").get(order.document_id));
  }
}

function billOrder(db, user, order, business, body, clock) {
  if (business.type === "transporter") return { error: "use_bilty", status: 400 };
  if (!["delivered", "picked_up", "billed"].includes(order.status)) return { error: "not_ready", status: 400 };
  const payment = body.paymentMode === "Udhaar" || body.paymentMode === "Credit" ? "Credit" : ["Cash", "UPI"].includes(body.paymentMode) ? body.paymentMode : "";
  if (!payment) return { error: "payment_required", status: 400 };
  const result = createMerchantDocument(db, user, {
    businessId: business.id,
    docType: "quick_bill",
    amountPaise: body.amountPaise,
    idempotencyKey: `order:${order.id}`,
    customerName: order.customer_name,
    customerMobile: order.customer_mobile,
    paymentMode: payment,
    note: order.number,
  }, clock);
  if (result.error) return result;
  const doc = db.prepare("SELECT * FROM documents WHERE id = ?").get(result.body.document.id);
  if (!order.document_id) finishOrderBill(db, order, doc);
  return { created: result.created, body: { document: result.body.document, order: presentOrder(db, db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id)) } };
}

function createMerchantDocument(db, user, body, clock) {
  const business = businessFor(db, user.id, body.businessId);
  if (!business) return { error: "not_found", status: 404 };
  const key = String(body.idempotencyKey || "");
  if (!key) return { error: "idempotency_required", status: 400 };
  const existing = db.prepare("SELECT * FROM documents WHERE idem_scope = ? AND idempotency_key = ?").get(business.id, key);
  if (existing) return { created: false, body: { document: { ...summarize(existing), payload: JSON.parse(existing.payload), layout: existing.layout_snapshot ? JSON.parse(existing.layout_snapshot) : null } } };
  const sub = refreshSubscription(db, user.id, clock);
  if (!canCreate(sub)) return { error: "subscription_required", status: 402 };
  const limit = limitsFor(sub);
  if (usage(db, user.id, clock).documents >= limit.documents) return { error: "document_limit", status: 402 };
  const docType = ["quick_bill", "itemised_bill", "transport_note"].includes(body.docType) ? body.docType : "";
  if (!docType) return { error: "doc_type_required", status: 400 };
  const origin = body.origin === "merchant_capture" ? "merchant_capture" : "merchant_issued";
  const priced = priceDocument({
    docType,
    amountPaise: body.amountPaise,
    items: body.items,
    transport: body.transport,
  });
  if (!priced.ok) return { error: priced.error, status: 400 };
  const family = docType === "transport_note" ? "bilty" : "bill";
  const current = layoutRow(db, business.id, family);
  const snapshot = knownSnapshot(db, business.id, family, body.layoutSnapshot) || JSON.parse(current.document);
  const payload = {
    customerName: String(body.customerName || "").trim(),
    customerMobile: String(body.customerMobile || "").trim(),
    paymentMode: String(body.paymentMode || "").trim(),
    note: String(body.note || "").trim(),
    items: priced.items,
    transport: body.transport || null,
    title: body.title || (docType === "transport_note" ? "LR / Bilty" : "Bill"),
    fileId: body.fileId || null,
  };
  const counts = origin === "merchant_issued" && docType !== "transport_note" && body.recordAsSale !== false;
  const docId = id();
  const stamp = (clock instanceof Date ? clock : new Date()).toISOString();
  const number = nextNumber(db, business.id, docType === "transport_note" ? "bilty" : "bill");
  db.prepare(`INSERT INTO documents (
    id, idem_scope, business_id, owner_user_id, origin, doc_type, idempotency_key, display_number, public_token,
    version, amount_paise, payload, layout_snapshot, issued_at, issued_on, counts_as_sale, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`).run(
    docId, business.id, business.id, user.id, origin, docType, key, number, publicToken(),
    priced.amountPaise, JSON.stringify(payload), JSON.stringify(snapshot), stamp, todayKey(clock), counts ? 1 : 0, stamp,
  );
  const doc = db.prepare("SELECT * FROM documents WHERE id = ?").get(docId);
  return { created: true, body: { document: { ...summarize(doc), payload, layout: snapshot, business: presentBusiness(business) } } };
}
