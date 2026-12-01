import test from "node:test";
import assert from "node:assert/strict";
import {
  halfUp,
  lineAmounts,
  priceDocument,
  projectDocument,
  defaultLayout,
  extractSpeech,
  LEGAL_BILL,
} from "./bill.mjs";

test("half-up rounds 0.5 paise away from zero", () => {
  assert.equal(halfUp(1.5), 2);
  assert.equal(halfUp(2.4), 2);
  assert.equal(halfUp(-1.5), -2);
});

test("itemised totals use shared half-up for quantity, discount, and tax", () => {
  const line = lineAmounts({ quantity: 1.5, ratePaise: 100, discountPaise: 10, taxPercent: 5 });
  assert.equal(line.ok, true);
  assert.equal(line.lineBase, 140);
  assert.equal(line.lineTax, 7);
  assert.equal(line.total, 147);
});

test("negative totals are rejected", () => {
  const line = lineAmounts({ quantity: 1, ratePaise: 100, discountPaise: 250 });
  assert.equal(line.ok, false);
  assert.equal(line.error, "negative_total");
});

test("quick bill requires an amount and has no lines", () => {
  const priced = priceDocument({ docType: "quick_bill", amountPaise: 50000 });
  assert.equal(priced.ok, true);
  assert.equal(priced.amountPaise, 50000);
  assert.deepEqual(priced.items, []);
});

test("speech extraction fills items and leaves totals to the calculator", () => {
  const draft = extractSpeech("Create a bill for Rahul, two shirts for 1200 rupees and one belt for 300 rupees. Paid by UPI.");
  assert.equal(draft.customerName, "Rahul");
  assert.equal(draft.paymentMode, "UPI");
  assert.equal(draft.items.length, 2);
  assert.equal(draft.items[0].name, "shirts");
  assert.equal(draft.items[0].quantity, 2);
  assert.equal(draft.items[0].rateRupees, 1200);
  const priced = priceDocument({
    docType: "itemised_bill",
    items: draft.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      ratePaise: Math.round(item.rateRupees * 100),
    })),
  });
  assert.equal(priced.amountPaise, 270000);
});

test("a quick bill omits empty item, customer, and note blocks", () => {
  const view = projectDocument(defaultLayout("bill"), { name: "Ramesh Stores", mobile: "9811111111" }, {
    docType: "quick_bill",
    amountPaise: 50000,
    items: [],
  });
  const ids = view.blocks.map((block) => block.id);
  assert.equal(ids.includes("items"), false);
  assert.equal(ids.includes("customer"), false);
  assert.equal(ids.includes("note"), false);
  assert.equal(ids.includes("total"), true);
  assert.equal(ids.at(-1), "legal");
});

test("the legal line stays when every hideable block is hidden", () => {
  const layout = defaultLayout("bill");
  layout.blocks = layout.blocks.map((block) => ({ ...block, visible: false }));
  layout.footerText = "";
  const view = projectDocument(layout, { name: "Ramesh Stores" }, { docType: "quick_bill", amountPaise: 100, items: [] });
  assert.deepEqual(view.blocks.map((block) => block.id), ["legal"]);
  assert.equal(view.blocks[0].text, LEGAL_BILL);
});
