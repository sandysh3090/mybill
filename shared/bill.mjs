export const LEGAL_BILL = "This is a bill for sharing. It is not a GST e-invoice.";
export const LEGAL_BILTY = "Shared transport note. Not an e-way bill.";

export const ACCENTS = [
  { id: "forest", label: "Forest", hex: "#1F6B4A" },
  { id: "ink", label: "Ink", hex: "#1C1915" },
  { id: "saffron", label: "Saffron", hex: "#C65A1E" },
  { id: "indigo", label: "Indigo", hex: "#243E73" },
  { id: "maroon", label: "Maroon", hex: "#7A2E3A" },
  { id: "teal", label: "Teal", hex: "#0F6E6E" },
];

export const BILL_BLOCKS = [
  "logo_name",
  "address_phone",
  "gstin",
  "title_number_date",
  "customer",
  "items",
  "total",
  "payment",
  "note",
  "payment_instruction",
  "footer",
  "signature",
];

export const BILTY_BLOCKS = [
  "logo_name",
  "address_phone",
  "title_number_date",
  "consignor",
  "consignee",
  "from_to",
  "vehicle_driver",
  "goods",
  "freight",
  "note",
  "footer",
  "signature",
];

export const ITEM_COLUMNS = ["item", "qty", "rate", "discount", "tax", "amount"];

const NUMBER_WORDS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

export function halfUp(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.sign(value) * Math.floor(Math.abs(value) + 0.5);
}

export function lineAmounts({ quantity, ratePaise, discountPaise = 0, taxPercent = 0 }) {
  const qty = Number(quantity);
  const rate = Math.round(Number(ratePaise) || 0);
  const discount = Math.round(Number(discountPaise) || 0);
  const tax = Number(taxPercent) || 0;
  if (!Number.isFinite(qty) || qty < 0 || rate < 0 || discount < 0 || tax < 0) {
    return { ok: false, error: "invalid_line" };
  }
  const lineBase = halfUp(qty * rate) - discount;
  const lineTax = tax ? halfUp((lineBase * tax) / 100) : 0;
  const total = lineBase + lineTax;
  if (lineBase < 0 || total < 0) return { ok: false, error: "negative_total" };
  return { ok: true, lineBase, lineTax, total };
}

export function priceDocument(doc) {
  if (doc.docType === "quick_bill") {
    const amount = Math.round(Number(doc.amountPaise) || 0);
    if (amount < 0) return { ok: false, error: "negative_total" };
    if (!amount) return { ok: false, error: "amount_required" };
    return { ok: true, amountPaise: amount, items: [] };
  }
  if (doc.docType === "transport_note") {
    const freight = Math.round(Number(doc.transport?.freightPaise) || 0);
    const advance = Math.round(Number(doc.transport?.advancePaise) || 0);
    if (freight < 0 || advance < 0 || advance > freight) return { ok: false, error: "invalid_freight" };
    return { ok: true, amountPaise: freight, items: [], balancePaise: freight - advance };
  }
  const items = [];
  let amount = 0;
  for (const raw of doc.items || []) {
    const line = lineAmounts(raw);
    if (!line.ok) return line;
    if (!String(raw.name || "").trim()) return { ok: false, error: "item_name_required" };
    items.push({
      name: String(raw.name).trim(),
      quantity: Number(raw.quantity),
      ratePaise: Math.round(Number(raw.ratePaise) || 0),
      discountPaise: Math.round(Number(raw.discountPaise) || 0),
      taxPercent: Number(raw.taxPercent) || 0,
      lineBase: line.lineBase,
      lineTax: line.lineTax,
      total: line.total,
    });
    amount += line.total;
  }
  if (!items.length) return { ok: false, error: "items_required" };
  return { ok: true, amountPaise: amount, items };
}

export function formatInr(paise) {
  const rupees = (Number(paise) || 0) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function formatIndianDate(iso) {
  const date = iso ? new Date(iso) : new Date();
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

export function todayKey(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function accentHex(id) {
  return ACCENTS.find((item) => item.id === id)?.hex || ACCENTS[0].hex;
}

function blocksFor(ids) {
  return ids.map((id) => ({ id, visible: true }));
}

export function defaultLayout(family, businessType = "retail") {
  const wide = ["wholesale", "distributor", "manufacturer", "transporter"].includes(businessType);
  if (family === "bilty") {
    return {
      family: "bilty",
      version: 1,
      name: "Classic LR / Bilty",
      paper: "a4",
      accent: "indigo",
      headerText: "",
      footerText: "",
      labels: { goods: "Goods", qty: "Qty" },
      blocks: blocksFor(BILTY_BLOCKS),
      columns: ["item", "qty", "amount"],
    };
  }
  return {
    family: "bill",
    version: 1,
    name: wide ? "Shop bill" : "Simple receipt",
    paper: wide ? "a4" : "80mm",
    accent: "forest",
    headerText: "",
    footerText: "Thank you",
    labels: { item: "Item", qty: "Qty", rate: "Rate", discount: "Discount", tax: "Tax", amount: "Amount" },
    blocks: blocksFor(BILL_BLOCKS),
    columns: ["item", "qty", "rate", "amount"],
  };
}

export function presets(family) {
  if (family === "bilty") {
    return [
      defaultLayout("bilty"),
      {
        ...defaultLayout("bilty"),
        name: "Short transport receipt",
        paper: "a5",
        blocks: blocksFor(BILTY_BLOCKS).map((block) =>
          block.id === "vehicle_driver" || block.id === "signature" ? { ...block, visible: false } : block,
        ),
      },
    ];
  }
  const simple = defaultLayout("bill", "retail");
  const shop = defaultLayout("bill", "wholesale");
  const list = {
    ...shop,
    name: "Item list",
    columns: ["item", "qty", "rate", "discount", "amount"],
  };
  return [simple, shop, list];
}

function hasText(value) {
  return String(value || "").trim().length > 0;
}

export function projectDocument(layout, business, doc) {
  const labels = layout.labels || {};
  const transport = doc.transport || {};
  const items = doc.items || [];
  const blocks = [];
  for (const block of layout.blocks || []) {
    if (!block.visible) continue;
    if (block.id === "gstin" && !hasText(business.gstin)) continue;
    if (block.id === "customer" && !hasText(doc.customerName)) continue;
    if (block.id === "items" && !items.length) continue;
    if (block.id === "payment" && !hasText(doc.paymentMode)) continue;
    if (block.id === "note" && !hasText(doc.note)) continue;
    if (block.id === "payment_instruction" && !hasText(business.paymentInstruction)) continue;
    if (block.id === "footer" && !hasText(layout.footerText)) continue;
    if (block.id === "signature" && !hasText(business.signatureDataUrl)) continue;
    if (block.id === "address_phone" && !hasText(business.address) && !hasText(business.mobile)) continue;
    if (block.id === "consignor" && !hasText(transport.consignor)) continue;
    if (block.id === "consignee" && !hasText(transport.consignee)) continue;
    if (block.id === "from_to" && !hasText(transport.from) && !hasText(transport.to)) continue;
    if (block.id === "vehicle_driver" && !hasText(transport.vehicleNumber) && !hasText(transport.driverName)) continue;
    if (block.id === "goods" && !hasText(transport.goods) && !items.length) continue;
    if (block.id === "freight" && !doc.amountPaise && doc.docType === "transport_note") continue;
    blocks.push({ id: block.id, label: labels[block.id] || null });
  }
  blocks.push({
    id: "legal",
    fixed: true,
    text: layout.family === "bilty" ? LEGAL_BILTY : LEGAL_BILL,
  });
  return {
    paper: layout.paper || "80mm",
    accent: layout.accent || "forest",
    accentHex: accentHex(layout.accent),
    headerText: layout.headerText || "",
    footerText: layout.footerText || "",
    labels,
    columns: layout.columns || ["item", "qty", "rate", "amount"],
    blocks,
    totalText: formatInr(doc.amountPaise || 0),
  };
}

export function extractSpeech(text) {
  const source = String(text || "").trim();
  const customerMatch = source.match(/\bfor\s+([A-Za-z][A-Za-z]+)/);
  const customerName = customerMatch && !NUMBER_WORDS[customerMatch[1].toLowerCase()] ? customerMatch[1] : "";
  let paymentMode = "";
  if (/\bupi\b/i.test(source)) paymentMode = "UPI";
  else if (/\bcash\b/i.test(source)) paymentMode = "Cash";
  else if (/\bcard\b/i.test(source)) paymentMode = "Card";
  else if (/\bbank\b/i.test(source)) paymentMode = "Bank";
  else if (/\bcredit\b/i.test(source)) paymentMode = "Credit";
  const items = [];
  const re = /(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\s+([a-zA-Z][a-zA-Z ]{0,40}?)\s+(?:for|at)\s+(\d+(?:\.\d+)?)/gi;
  let match;
  while ((match = re.exec(source))) {
    const qty = NUMBER_WORDS[match[1].toLowerCase()] || Number(match[1]);
    const name = match[2].trim();
    const rateRupees = Number(match[3]);
    if (name && qty > 0 && rateRupees > 0) items.push({ name, quantity: qty, rateRupees });
  }
  let amountRupees = null;
  if (!items.length) {
    const amount = source.match(/(\d+(?:\.\d+)?)\s*(?:rupees|rs\.?|inr|₹)/i);
    if (amount) amountRupees = Number(amount[1]);
  }
  return { customerName, paymentMode, items, amountRupees, note: source };
}

export function parseBillText(text) {
  const source = String(text || "");
  const amount = source.match(/(?:total|amount|amt|grand)\s*[:\-]?\s*(?:rs\.?|inr|₹)?\s*(\d[\d,]*(?:\.\d+)?)/i)
    || source.match(/(?:rs\.?|inr|₹)\s*(\d[\d,]*(?:\.\d+)?)/i);
  const billNumber = source.match(/(?:bill|invoice|receipt)\s*(?:no|number|#)?\s*[:\-]?\s*([A-Z0-9\-\/]+)/i);
  const date = source.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/);
  const lines = source.split(/\n/).map((line) => line.trim()).filter(Boolean);
  return {
    amountRupees: amount ? Number(amount[1].replace(/,/g, "")) : null,
    billNumber: billNumber ? billNumber[1] : "",
    date: date ? date[1] : "",
    businessName: lines[0] || "",
    note: source.slice(0, 500),
  };
}

export function suggestLayoutFromText(text, family) {
  const source = String(text || "");
  const base = defaultLayout(family, family === "bilty" ? "transporter" : "retail");
  const lower = source.toLowerCase();
  if (family === "bilty") {
    base.blocks = base.blocks.map((block) => {
      if (block.id === "vehicle_driver" && !/vehicle|driver|truck/.test(lower)) return { ...block, visible: false };
      return block;
    });
    if (/said to contain/.test(lower)) base.labels.goods = "Said to contain";
  } else {
    if (/particular/.test(lower)) base.labels.item = "Particulars";
    if (/\bnos\b/.test(lower)) base.labels.qty = "Nos";
    if (/a4|tax|gst/.test(lower)) base.paper = "a4";
    const footer = source.match(/thank you[^\n]*/i);
    if (footer) base.footerText = footer[0].slice(0, 80);
  }
  const jurisdiction = source.match(/subject to [^\n]+/i);
  if (jurisdiction) base.footerText = jurisdiction[0].slice(0, 80);
  return base;
}

export function samplePreviewDoc(family) {
  if (family === "bilty") {
    return {
      docType: "transport_note",
      displayNumber: "LR-000018",
      issuedAt: new Date().toISOString(),
      amountPaise: 850000,
      note: "",
      transport: {
        consignor: "Sharma Traders",
        consignee: "Mehta Stores",
        from: "Delhi",
        to: "Jaipur",
        vehicleNumber: "DL 01 AB 2291",
        driverName: "Imran",
        goods: "Cartons of cloth",
        quantity: "12",
        freightPaise: 850000,
        advancePaise: 200000,
      },
      items: [],
    };
  }
  return {
    docType: "itemised_bill",
    displayNumber: "BILL-000024",
    issuedAt: new Date().toISOString(),
    customerName: "Rahul",
    paymentMode: "UPI",
    note: "",
    amountPaise: 150000,
    items: [
      { name: "Shirt", quantity: 2, ratePaise: 60000, discountPaise: 0, taxPercent: 0, lineBase: 120000, lineTax: 0, total: 120000 },
      { name: "Belt", quantity: 1, ratePaise: 30000, discountPaise: 0, taxPercent: 0, lineBase: 30000, lineTax: 0, total: 30000 },
    ],
  };
}

export const PLAN_LIMITS = {
  trial: { businesses: 5, documents: 2000, ocr: 300 },
  plus: { businesses: 1, documents: 300, ocr: 50 },
  pro: { businesses: 5, documents: 2000, ocr: 300 },
  expired: { businesses: 0, documents: 0, ocr: 0 },
};

export const PLANS = [
  { id: "plus", name: "Merchant Plus", pricePaise: 9900, period: "month" },
  { id: "pro", name: "Merchant Pro", pricePaise: 19900, period: "month" },
];
