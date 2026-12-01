import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./http.mjs";
import { openDatabase } from "./db.mjs";

async function listen(clock) {
  const app = createApp(openDatabase(":memory:"), clock ? { clock } : {});
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  return {
    server,
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function login(base, mobile) {
  const registered = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Tester", mobile, password: "billbook" }),
  });
  const body = await registered.json();
  return body.token;
}

function auth(token) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

test("a repeated idempotency key returns one document", async () => {
  const api = await listen();
  const token = await login(api.base, "9811111111");
  const created = await fetch(`${api.base}/api/businesses`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Ramesh Stores", type: "grocery" }) });
  const business = (await created.json()).business;
  const body = { businessId: business.id, docType: "quick_bill", amountPaise: 50000, idempotencyKey: "same-key" };
  const first = await fetch(`${api.base}/api/documents`, { method: "POST", headers: auth(token), body: JSON.stringify(body) });
  const second = await fetch(`${api.base}/api/documents`, { method: "POST", headers: auth(token), body: JSON.stringify(body) });
  const a = await first.json();
  const b = await second.json();
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(a.document.id, b.document.id);
  await api.close();
});

test("user A cannot read user B documents or wallet", async () => {
  const api = await listen();
  const tokenA = await login(api.base, "9811111111");
  const tokenB = await login(api.base, "9822222222");
  const created = await fetch(`${api.base}/api/businesses`, { method: "POST", headers: auth(tokenA), body: JSON.stringify({ name: "A Stores", type: "retail" }) });
  const business = (await created.json()).business;
  const saved = await fetch(`${api.base}/api/documents`, { method: "POST", headers: auth(tokenA), body: JSON.stringify({ businessId: business.id, docType: "quick_bill", amountPaise: 10000, idempotencyKey: "a-bill", customerMobile: "9999999999" }) });
  const doc = (await saved.json()).document;
  const stolen = await fetch(`${api.base}/api/documents/${doc.id}`, { headers: auth(tokenB) });
  assert.equal(stolen.status, 404);
  const pub = await fetch(`${api.base}/api/public/${doc.publicToken}`);
  const view = await pub.json();
  assert.equal(view.payload.customerMobile, undefined);
  assert.equal(JSON.stringify(view).includes("9999999999"), false);
  const layouts = await fetch(`${api.base}/api/layouts?businessId=${business.id}`, { headers: auth(tokenB) });
  assert.equal(layouts.status, 404);
  await api.close();
});

test("expired trial blocks new bills and leaves the wallet usable", async () => {
  const api = await listen();
  const token = await login(api.base, "9833333333");
  const created = await fetch(`${api.base}/api/businesses`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Trial Shop", type: "service" }) });
  const business = (await created.json()).business;
  const first = await fetch(`${api.base}/api/documents`, { method: "POST", headers: auth(token), body: JSON.stringify({ businessId: business.id, docType: "quick_bill", amountPaise: 25000, idempotencyKey: "before" }) });
  const doc = (await first.json()).document;
  await fetch(`${api.base}/api/billing/expire`, { method: "POST", headers: auth(token) });
  const blocked = await fetch(`${api.base}/api/documents`, { method: "POST", headers: auth(token), body: JSON.stringify({ businessId: business.id, docType: "quick_bill", amountPaise: 100, idempotencyKey: "after" }) });
  assert.equal(blocked.status, 402);
  const pub = await fetch(`${api.base}/api/public/${doc.publicToken}`);
  assert.equal(pub.status, 200);
  const wallet = await fetch(`${api.base}/api/wallet`, { method: "POST", headers: auth(token), body: JSON.stringify({ token: doc.publicToken }) });
  assert.equal(wallet.status, 201);
  await api.close();
});

test("a later layout edit does not change the issued snapshot", async () => {
  const api = await listen();
  const token = await login(api.base, "9844444444");
  const created = await fetch(`${api.base}/api/businesses`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Look Shop", type: "garment" }) });
  const business = (await created.json()).business;
  const saved = await fetch(`${api.base}/api/documents`, { method: "POST", headers: auth(token), body: JSON.stringify({ businessId: business.id, docType: "quick_bill", amountPaise: 80000, idempotencyKey: "look-1" }) });
  const doc = (await saved.json()).document;
  const oldFooter = doc.layout.footerText;
  const layout = { ...doc.layout, footerText: "Subject to Delhi jurisdiction" };
  await fetch(`${api.base}/api/layouts/bill`, { method: "PUT", headers: auth(token), body: JSON.stringify({ businessId: business.id, layout }) });
  const pub = await fetch(`${api.base}/api/public/${doc.publicToken}`);
  const view = await pub.json();
  assert.equal(view.layout.footerText, oldFooter);
  await api.close();
});

test("guest wallet merge does not duplicate a token", async () => {
  const api = await listen();
  const merchant = await login(api.base, "9855555555");
  const customer = await login(api.base, "9866666666");
  const created = await fetch(`${api.base}/api/businesses`, { method: "POST", headers: auth(merchant), body: JSON.stringify({ name: "Share Shop", type: "retail" }) });
  const business = (await created.json()).business;
  const saved = await fetch(`${api.base}/api/documents`, { method: "POST", headers: auth(merchant), body: JSON.stringify({ businessId: business.id, docType: "quick_bill", amountPaise: 15000, idempotencyKey: "share" }) });
  const token = (await saved.json()).document.publicToken;
  const first = await fetch(`${api.base}/api/wallet`, { method: "POST", headers: auth(customer), body: JSON.stringify({ token }) });
  const second = await fetch(`${api.base}/api/wallet`, { method: "POST", headers: auth(customer), body: JSON.stringify({ token }) });
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  const list = await fetch(`${api.base}/api/wallet`, { headers: auth(customer) });
  const body = await list.json();
  assert.equal(body.entries.length, 1);
  await api.close();
});
