import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./http.mjs";
import { openDatabase } from "./db.mjs";

async function listen() {
  const app = createApp(openDatabase(":memory:"));
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

async function login(base, mobile, name = "Tester") {
  const registered = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mobile, password: "billbook" }),
  });
  const body = await registered.json();
  return body.token;
}

function auth(token) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

async function shop(base, token, name, type = "grocery") {
  const created = await fetch(`${base}/api/businesses`, { method: "POST", headers: auth(token), body: JSON.stringify({ name, type, address: "Market road" }) });
  return (await created.json()).business;
}

const list = [{ name: "aata", quantity: 2, unit: "kg" }, { name: "rice", quantity: 2, unit: "kg" }, { name: "sugar", quantity: 4, unit: "kg" }];

test("a guest can send an order without a user row being created", async () => {
  const api = await listen();
  const owner = await login(api.base, "9811111111", "Sharma");
  const business = await shop(api.base, owner, "Sharma Kirana");
  const before = await fetch(`${api.base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mobile: "9898989898", password: "billbook" }) });
  assert.equal(before.status, 401);
  const sent = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Sandeep Sharma", customerMobile: "9898989898", location: "Lane 3", preference: "delivery", lines: list }),
  });
  assert.equal(sent.status, 201);
  const order = (await sent.json()).order;
  assert.equal(order.customerName, "Sandeep Sharma");
  assert.equal(order.lines.length, 3);
  const users = await fetch(`${api.base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mobile: "9898989898", password: "billbook" }) });
  assert.equal(users.status, 401);
  await api.close();
});

test("an order note can be sent without item rows", async () => {
  const api = await listen();
  const owner = await login(api.base, "9811111111");
  const business = await shop(api.base, owner, "Sharma Kirana");
  const sent = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Sandeep Sharma", customerMobile: "9898989898", preference: "delivery", customerNote: "2 kg aata, 2 kg rice, 4 kg sugar", lines: [] }),
  });
  assert.equal(sent.status, 201);
  const order = (await sent.json()).order;
  assert.equal(order.lines.length, 0);
  assert.equal(order.customerNote, "2 kg aata, 2 kg rice, 4 kg sugar");
  const empty = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Sandeep Sharma", customerMobile: "9797979797", preference: "pickup", lines: [] }),
  });
  assert.equal(empty.status, 400);
  await api.close();
});

test("an order is visible only to that business", async () => {
  const api = await listen();
  const owner = await login(api.base, "9811111111");
  const other = await login(api.base, "9822222222");
  const business = await shop(api.base, owner, "Sharma Kirana");
  const otherShop = await shop(api.base, other, "Other Store");
  const sent = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Sandeep Sharma", customerMobile: "9898989898", preference: "pickup", lines: list }),
  });
  const order = (await sent.json()).order;
  const mine = await fetch(`${api.base}/api/orders?businessId=${business.id}`, { headers: auth(owner) });
  assert.equal((await mine.json()).orders.length, 1);
  const stolenList = await fetch(`${api.base}/api/orders?businessId=${business.id}`, { headers: auth(other) });
  assert.equal(stolenList.status, 404);
  const stolen = await fetch(`${api.base}/api/orders/${order.id}`, { headers: auth(other) });
  assert.equal(stolen.status, 404);
  const theirs = await fetch(`${api.base}/api/orders?businessId=${otherShop.id}`, { headers: auth(other) });
  assert.equal((await theirs.json()).orders.length, 0);
  await api.close();
});

test("a second send from the same mobile while one is open adds lines", async () => {
  const api = await listen();
  const owner = await login(api.base, "9811111111");
  const business = await shop(api.base, owner, "Sharma Kirana");
  const body = { customerName: "Sandeep Sharma", customerMobile: "9898989898", preference: "delivery", lines: [{ name: "rice", quantity: 1, unit: "kg" }] };
  const first = await fetch(`${api.base}/api/public/business/${business.id}/orders`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const second = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, lines: [{ name: "sugar", quantity: 0.5, unit: "kg" }] }),
  });
  const a = await first.json();
  const b = await second.json();
  assert.equal(second.status, 200);
  assert.equal(a.order.id, b.order.id);
  assert.equal(b.order.lines.length, 2);
  await api.close();
});

test("accept locks the lines and the bill is created once", async () => {
  const api = await listen();
  const owner = await login(api.base, "9811111111");
  const business = await shop(api.base, owner, "Sharma Kirana");
  const sent = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Sandeep Sharma", customerMobile: "9898989898", preference: "delivery", lines: list }),
  });
  const order = (await sent.json()).order;
  const accepted = await fetch(`${api.base}/api/orders/${order.id}`, { method: "PATCH", headers: auth(owner), body: JSON.stringify({ status: "accepted" }) });
  assert.equal((await accepted.json()).order.status, "accepted");
  const extra = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Sandeep Sharma", customerMobile: "9898989898", preference: "delivery", lines: [{ name: "dal", quantity: 1, unit: "kg" }] }),
  });
  const added = await extra.json();
  assert.notEqual(added.order.id, order.id);
  const kept = await fetch(`${api.base}/api/orders/${order.id}`, { headers: auth(owner) });
  assert.equal((await kept.json()).order.lines.length, 3);
  const early = await fetch(`${api.base}/api/orders/${order.id}/bill`, { method: "POST", headers: auth(owner), body: JSON.stringify({ amountPaise: 50000, paymentMode: "UPI" }) });
  assert.equal(early.status, 400);
  await fetch(`${api.base}/api/orders/${order.id}`, { method: "PATCH", headers: auth(owner), body: JSON.stringify({ status: "delivered" }) });
  const first = await fetch(`${api.base}/api/orders/${order.id}/bill`, { method: "POST", headers: auth(owner), body: JSON.stringify({ amountPaise: 50000, paymentMode: "Udhaar" }) });
  const second = await fetch(`${api.base}/api/orders/${order.id}/bill`, { method: "POST", headers: auth(owner), body: JSON.stringify({ amountPaise: 50000, paymentMode: "Udhaar" }) });
  const bill = await first.json();
  const again = await second.json();
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(bill.document.id, again.document.id);
  assert.equal(bill.document.payload.paymentMode, "Credit");
  assert.equal(again.order.status, "billed");
  const walkIn = await fetch(`${api.base}/api/documents`, { method: "POST", headers: auth(owner), body: JSON.stringify({ businessId: business.id, docType: "quick_bill", amountPaise: 1000, idempotencyKey: "walk-in" }) });
  assert.equal(walkIn.status, 201);
  await api.close();
});

test("a transporter accept does not create a shop bill", async () => {
  const api = await listen();
  const owner = await login(api.base, "9811111111");
  const business = await shop(api.base, owner, "Sharma Transport", "transporter");
  const sent = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Sandeep Sharma", customerMobile: "9898989898", preference: "pickup", lines: [{ name: "boxes", quantity: 4, unit: "pc" }] }),
  });
  const order = (await sent.json()).order;
  await fetch(`${api.base}/api/orders/${order.id}`, { method: "PATCH", headers: auth(owner), body: JSON.stringify({ status: "accepted" }) });
  const docs = await fetch(`${api.base}/api/documents?businessId=${business.id}`, { headers: auth(owner) });
  assert.equal((await docs.json()).documents.length, 0);
  const bill = await fetch(`${api.base}/api/orders/${order.id}/bill`, { method: "POST", headers: auth(owner), body: JSON.stringify({ amountPaise: 50000, paymentMode: "Cash" }) });
  assert.equal(bill.status, 400);
  await api.close();
});

test("registering later with that mobile attaches the note and its bill", async () => {
  const api = await listen();
  const owner = await login(api.base, "9811111111");
  const business = await shop(api.base, owner, "Sharma Kirana");
  const sent = await fetch(`${api.base}/api/public/business/${business.id}/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customerName: "Sandeep Sharma", customerMobile: "9898989898", preference: "delivery", lines: list }),
  });
  const order = (await sent.json()).order;
  await fetch(`${api.base}/api/orders/${order.id}`, { method: "PATCH", headers: auth(owner), body: JSON.stringify({ status: "accepted" }) });
  await fetch(`${api.base}/api/orders/${order.id}`, { method: "PATCH", headers: auth(owner), body: JSON.stringify({ status: "picked_up" }) });
  await fetch(`${api.base}/api/orders/${order.id}/bill`, { method: "POST", headers: auth(owner), body: JSON.stringify({ amountPaise: 50000, paymentMode: "Cash" }) });
  const customer = await login(api.base, "9898989898", "Sandeep Sharma");
  const mine = await fetch(`${api.base}/api/orders?mine=1`, { headers: auth(customer) });
  const orders = (await mine.json()).orders;
  assert.equal(orders.length, 1);
  assert.equal(orders[0].id, order.id);
  const wallet = await fetch(`${api.base}/api/wallet`, { headers: auth(customer) });
  const entries = (await wallet.json()).entries;
  assert.equal(entries.length, 1);
  assert.equal(entries[0].snapshot.amountPaise, 50000);
  await api.close();
});
