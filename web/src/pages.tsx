import { FormEvent, useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import QRCode from "qrcode";
import { ACCENTS, defaultLayout, extractSpeech, formatIndianDate, formatInr, parseBillText, presets, priceDocument, samplePreviewDoc, suggestLayoutFromText, todayKey } from "@shared";
import { api, ApiError, paiseInput, rupeesToPaise, setToken, token } from "./api";
import { en } from "./copy";
import { useSession } from "./session";
import { BillPaper } from "./BillPaper";
import { isForcedOffline, localBills, queueBill, retryBill, setForcedOffline } from "./offline";
import { InstallCard } from "./install";
import { downloadBillPdf } from "./pdf";

const TYPES = ["retail", "grocery", "garment", "wholesale", "distributor", "manufacturer", "service", "transporter", "other"];
const PAYMENTS = ["Cash", "UPI", "Card", "Bank", "Credit", "Other"];
const BILTY_TITLES = ["LR / Bilty", "Transport receipt", "Consignment note", "Delivery challan", "Proof of delivery", "Freight receipt"];

const AUTH_ERRORS: Record<string, string> = {
  name_required: "Enter your name.",
  invalid_mobile: "Enter a 10-digit mobile number.",
  invalid_email: "Enter a valid email, or leave it blank.",
  weak_password: "Use at least 6 characters.",
  mobile_taken: "This mobile number already has an account. Log in.",
  invalid_login: "That mobile number and password do not match.",
  login_rate_limited: "Too many tries. Wait a few minutes.",
};

export function LoginPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<"create" | "login">("create");
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  if (!localStorage.getItem("mybill_seen_guide")) return <Navigate to="/welcome" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const path = mode === "create" ? "/api/auth/register" : "/api/auth/login";
      const result = await api<{ token: string }>(path, {
        method: "POST",
        body: JSON.stringify({ name, mobile, email, password }),
      });
      setToken(result.token);
      navigate("/");
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "request_failed";
      setError(AUTH_ERRORS[code] || "Something went wrong. Try again.");
    }
  }

  return (
    <main className="app-bg">
      <section className="auth">
        <div className="tiny">{en.brand}</div>
        <h1>{mode === "create" ? "Create your account" : "Welcome back"}</h1>
        <p className="muted">{en.customerPromise}</p>
        <form className="stack" onSubmit={submit}>
          {mode === "create" ? <label className="field"><span>{en.nameLabel}</span><input autoFocus value={name} onChange={(event) => setName(event.target.value)} /></label> : null}
          <label className="field"><span>{en.phoneLabel}</span><input inputMode="numeric" placeholder="98xxxxxxxx" value={mobile} onChange={(event) => setMobile(event.target.value)} /></label>
          {mode === "create" ? <label className="field"><span>{en.emailOptional}</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label> : null}
          <label className="field"><span>{en.passwordLabel}</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button className="btn-primary" type="submit">{mode === "create" ? en.createAccount : en.logIn}</button>
        </form>
        <button className="btn-ghost" type="button" onClick={() => { setMode(mode === "create" ? "login" : "create"); setError(""); }}>
          {mode === "create" ? en.haveAccount : en.newAccount}
        </button>
        {error ? <p className="error">{error}</p> : null}
      </section>
    </main>
  );
}

const GUIDE = [
  { kicker: "Your wallet", title: "Every bill, one place", body: "Add a bill, scan a QR, or keep a photo of a paper bill. Find it whenever you need it.", art: "₹" },
  { kicker: "Two profiles", title: "You start as a customer", body: "The same account can switch to Merchant when you want to create bills for your own shop.", art: "You" },
  { kicker: "Send", title: "Create a bill. Send it.", body: "Enter an amount, save, and share a link on WhatsApp. The other person can open it without installing anything.", art: "Send" },
  { kicker: "Your format", title: "Make the bill look like yours", body: "Set the bill look and the bilty look once. The next one you create uses that format.", art: "Bill" },
];

export function Onboarding() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const slide = GUIDE[step];
  const last = step === GUIDE.length - 1;

  function finish() {
    localStorage.setItem("mybill_seen_guide", "1");
    navigate("/login");
  }

  return (
    <main className="app-bg">
      <section className="onboard">
        <div className="between">
          <div className="brand">My<span>Bill</span></div>
          <button className="btn-ghost onboard-skip" type="button" onClick={finish}>{en.onboardSkip}</button>
        </div>
        <div className="guide-art" aria-hidden="true">{slide.art}</div>
        <div className="tiny">{slide.kicker}</div>
        <h1>{slide.title}</h1>
        <p className="muted">{slide.body}</p>
        <div className="dots" aria-hidden="true">{GUIDE.map((item, index) => <i key={item.title} className={index === step ? "on" : ""} />)}</div>
        <button className="btn-primary" type="button" onClick={() => last ? finish() : setStep(step + 1)}>{last ? en.onboardStart : en.onboardNext}</button>
        <InstallCard />
      </section>
    </main>
  );
}

export function SetupPage() {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [type, setType] = useState("retail");
  const [mobile, setMobile] = useState("");
  const [error, setError] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await api("/api/businesses", { method: "POST", body: JSON.stringify({ name, type, mobile }) });
      await refresh();
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "request_failed");
      if (err instanceof ApiError && err.code === "subscription_required") navigate("/plans");
    }
  }

  return (
    <section className="stack">
      <h1 className="screen-title">Your business</h1>
      <p className="muted">{en.merchantPromise}</p>
      <form className="card stack" onSubmit={save}>
        <label className="field"><span>{en.businessName}</span><input value={name} onChange={(event) => setName(event.target.value)} required /></label>
        <div className="field"><span>{en.businessType}</span><div className="chips">{TYPES.map((item) => <button type="button" key={item} className={item === type ? "chip on" : "chip"} onClick={() => setType(item)}>{item}</button>)}</div></div>
        <label className="field"><span>{en.phoneLabel}</span><input value={mobile} onChange={(event) => setMobile(event.target.value)} placeholder="Same as your account" /></label>
        <button className="btn-primary" type="submit">{en.startTrial}</button>
        {error ? <p className="error">{error}</p> : null}
      </form>
    </section>
  );
}

export function CustomerHome() {
  const { user } = useSession();
  const wallet = useWallet();
  const due = wallet.reminders.filter((item) => item.remind_on <= new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  return (
    <section className="stack">
      <h1 className="screen-title">{user.name ? `Hello, ${user.name}` : en.myBills}</h1>
      <p className="muted">{en.customerPromise}</p>
      {due.length ? <div className="warn"><strong>{en.dueSoon}</strong><div>{due.map((item) => <div key={item.id}>{item.kind} · {item.remind_on}</div>)}</div></div> : null}
      <Link className="btn-dark action-main" to="/spending">{en.spending}</Link>
      <InstallCard />
      <div className="actions">
        <Link className="btn-primary action-main" to="/add">{en.addBill}</Link>
        <div className="grid-2">
          <Link className="btn-line" to="/scan">{en.scanQr}</Link>
          <Link className="btn-line" to="/upload">{en.uploadPaper}</Link>
        </div>
      </div>
      <BillList entries={wallet.entries} />
    </section>
  );
}

const SPENDING_PERIODS = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "custom", label: "Custom" },
] as const;

function shiftDay(day: string, amount: number) {
  const date = new Date(`${day}T12:00:00+05:30`);
  date.setUTCDate(date.getUTCDate() + amount);
  return todayKey(date);
}

function spendingRange(period: string, from: string, to: string) {
  const today = todayKey();
  if (period === "today") return { start: today, end: today };
  if (period === "yesterday") {
    const day = shiftDay(today, -1);
    return { start: day, end: day };
  }
  if (period === "week") {
    const date = new Date(`${today}T12:00:00+05:30`);
    const offset = (date.getUTCDay() + 6) % 7;
    return { start: shiftDay(today, -offset), end: today };
  }
  if (period === "month") return { start: `${today.slice(0, 8)}01`, end: today };
  const start = from && to && from > to ? to : from;
  const end = from && to && from > to ? from : to;
  return { start, end };
}

function billDay(entry: any) {
  const raw = entry.snapshot?.issuedAt || entry.createdAt;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? "" : todayKey(date);
}

export function SpendingPage() {
  const wallet = useWallet();
  const [period, setPeriod] = useState<(typeof SPENDING_PERIODS)[number]["id"]>("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const range = spendingRange(period, from, to);
  const ready = Boolean(range.start && range.end);
  const rows = wallet.entries.filter((entry) => {
    const snap = entry.snapshot || {};
    if (snap.voided || snap.confirmed === false) return false;
    const day = billDay(entry);
    return ready && day >= range.start && day <= range.end;
  });
  const total = rows.reduce((sum, entry) => sum + (Number(entry.snapshot.amountPaise) || 0), 0);
  return (
    <section className="stack">
      <h1 className="screen-title">{en.spending}</h1>
      <div className="chips">
        {SPENDING_PERIODS.map((item) => (
          <button type="button" key={item.id} className={period === item.id ? "chip on" : "chip"} onClick={() => setPeriod(item.id)}>{item.label}</button>
        ))}
      </div>
      {period === "custom" ? (
        <div className="grid-2">
          <label className="field"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="field"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
      ) : null}
      <div className="card">
        <div className="tiny">{ready ? `${formatIndianDate(`${range.start}T12:00:00+05:30`)} – ${formatIndianDate(`${range.end}T12:00:00+05:30`)}` : "Pick a start and end date"}</div>
        <div className="stat-number">{formatInr(total)}</div>
        <p className="muted">{en.includesConfirmed}</p>
      </div>
      <div className="list">
        {rows.map((entry) => (
          <Link className="row-card" key={entry.id} to={`/wallet/${entry.id}`}>
            <span>{entry.snapshot.business?.name || entry.snapshot.businessName || "Bill"}<br /><span className="muted">{formatIndianDate(entry.snapshot.issuedAt || entry.createdAt)}</span></span>
            <strong>{formatInr(entry.snapshot.amountPaise || 0)}</strong>
          </Link>
        ))}
      </div>
      {ready && !rows.length ? <p className="muted">{en.noBills}</p> : null}
    </section>
  );
}

export function MerchantHome() {
  const { business, user } = useSession();
  const docs = useDocs();
  const local = useLocal();
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!business) return;
    api<{ orders: any[] }>(`/api/orders?businessId=${business.id}`).then((result) => setWaiting(result.orders.filter((order) => order.status === "open").length)).catch(() => undefined);
  }, [business]);
  const sub = user.subscription;
  const days = sub?.status === "trialing" ? Math.max(0, Math.ceil((new Date(sub.trial_ends_at).getTime() - Date.now()) / 86400000)) : null;
  return (
    <section className="home-grid">
      <div className="stack">
        <div className="between">
          <h1 className="screen-title">{business?.name}</h1>
          <span className={sub?.status === "expired" ? "pill bad" : "pill good"}>{days !== null ? `${days} ${en.daysLeft}` : sub?.status === "expired" ? en.trialEnded : sub?.plan}</span>
        </div>
        <div className="card">
          <div className="tiny">{en.today}</div>
          <div className="stat-number">{formatInr(docs.today.totalPaise || 0)}</div>
          <div className="between"><span>{docs.today.count === 1 ? "1 bill" : `${docs.today.count || 0} bills`}</span><SyncState count={local.length} /></div>
        </div>
        <Link className="btn-primary action-main" to="/new">{en.createBill}</Link>
        {waiting ? <Link to="/orders">{waiting === 1 ? "1 order request" : `${waiting} order requests`}</Link> : null}
        <InstallCard />
        <div className="grid-2">
          <Link className="btn-line" to="/quick">{en.quickBill}</Link>
          <Link className="btn-line" to="/speak">{en.speakBill}</Link>
          <Link className="btn-line" to="/upload">{en.scanPaper}</Link>
          <Link className="btn-line" to="/bilty">{en.createBilty}</Link>
        </div>
        {local.length === 0 && docs.documents.length > 0 ? null : <p className="muted"><Link to="/look">{en.legalHint}</Link></p>}
      </div>
      <div className="stack">
        <h2>{en.bills}</h2>
        {local.map((bill) => <Link key={bill.idempotencyKey} to={`/local/${bill.idempotencyKey}`} className="row-card"><span>{bill.title}</span><span>{bill.status === "failed" ? en.syncFailed : en.savedPhone}</span></Link>)}
        {docs.documents.map((doc) => <DocLink key={doc.id} doc={doc} />)}
        {!docs.documents.length && !local.length ? <p className="muted">{en.noBills}</p> : null}
      </div>
    </section>
  );
}

export function QuickBillPage() {
  const [amount, setAmount] = useState("");
  const [open, setOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [note, setNote] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  return (
    <BillSaver docType="quick_bill" amount={amount} customerName={customerName} note={note} paymentMode={paymentMode} items={[]}>
      <h1 className="screen-title">{en.quickBill}</h1>
      <AmountPad value={amount} onChange={setAmount} />
      <button className="btn-ghost" type="button" onClick={() => setOpen((value) => !value)}>{en.optional}</button>
      {open ? <ExtraFields customerName={customerName} setCustomerName={setCustomerName} note={note} setNote={setNote} paymentMode={paymentMode} setPaymentMode={setPaymentMode} /> : null}
    </BillSaver>
  );
}

export function CreateBillPage() {
  const { business } = useSession();
  const [amount, setAmount] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [note, setNote] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  const [items, setItems] = useState<{ name: string; quantity: string; rate: string; discount: string; tax: string }[]>([]);
  const priced = priceDocument({
    docType: items.length ? "itemised_bill" : "quick_bill",
    amountPaise: rupeesToPaise(amount),
    items: items.map(toItem),
  });
  return (
    <BillSaver docType={items.length ? "itemised_bill" : "quick_bill"} amount={items.length ? paiseInput(priced.ok ? priced.amountPaise : 0) : amount} customerName={customerName} note={note} paymentMode={paymentMode} items={items.map(toItem)}>
      <h1 className="screen-title">{en.createBill}</h1>
      {!items.length ? <AmountPad value={amount} onChange={setAmount} /> : <div className="amount">{priced.ok ? formatInr(priced.amountPaise) : "—"}</div>}
      <ExtraFields customerName={customerName} setCustomerName={setCustomerName} note={note} setNote={setNote} paymentMode={paymentMode} setPaymentMode={setPaymentMode} />
      <div className="stack">
        {items.map((item, index) => (
          <div className="card stack" key={index}>
            <input placeholder={en.items} value={item.name} onChange={(event) => updateItem(setItems, index, { name: event.target.value })} />
            <div className="grid-2">
              <input placeholder={en.qty} value={item.quantity} onChange={(event) => updateItem(setItems, index, { quantity: event.target.value })} />
              <input placeholder={en.rate} value={item.rate} onChange={(event) => updateItem(setItems, index, { rate: event.target.value })} />
            </div>
            {business?.gstin ? <input placeholder="Tax %" value={item.tax} onChange={(event) => updateItem(setItems, index, { tax: event.target.value })} /> : null}
          </div>
        ))}
        <button className="btn-line" type="button" onClick={() => setItems((current) => [...current, { name: "", quantity: "1", rate: "", discount: "0", tax: "0" }])}>{en.addItem}</button>
      </div>
    </BillSaver>
  );
}

export function SpeakPage() {
  const [text, setText] = useState("");
  const draft = extractSpeech(text);
  const items = draft.items.map((item: { name: string; quantity: number; rateRupees: number }) => ({
    name: item.name,
    quantity: item.quantity,
    ratePaise: Math.round(item.rateRupees * 100),
    discountPaise: 0,
    taxPercent: 0,
  }));
  const [customerName, setCustomerName] = useState("");
  const [paymentMode, setPaymentMode] = useState("");
  useEffect(() => { setCustomerName(draft.customerName || ""); setPaymentMode(draft.paymentMode || ""); }, [draft.customerName, draft.paymentMode]);
  const amount = draft.amountRupees ? String(draft.amountRupees) : "";
  return (
    <BillSaver docType={items.length ? "itemised_bill" : "quick_bill"} amount={items.length ? "1" : amount} customerName={customerName} note={text} paymentMode={paymentMode} items={items} amountPaise={items.length ? undefined : rupeesToPaise(amount)}>
      <h1 className="screen-title">{en.speakBill}</h1>
      <button className="btn-dark" type="button" onClick={() => listen(setText)}>{en.listen}</button>
      <label className="field"><span>{en.typeInstead}</span><textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="Create a bill for Rahul, two shirts for 1200 rupees and one belt for 300 rupees. Paid by UPI." /></label>
      <label className="field"><span>{en.customerName}</span><input value={customerName} onChange={(event) => setCustomerName(event.target.value)} /></label>
      <div className="chips">{PAYMENTS.map((item) => <button type="button" key={item} className={item === paymentMode ? "chip on" : "chip"} onClick={() => setPaymentMode(item)}>{item}</button>)}</div>
      {items.map((item: { name: string; quantity: number; ratePaise: number }) => <div key={item.name} className="between card"><span>{item.quantity} × {item.name}</span><strong>{formatInr(item.ratePaise)}</strong></div>)}
      {!items.length && amount ? <div className="amount">₹{amount}</div> : null}
    </BillSaver>
  );
}

export function UploadPage() {
  const { user, business } = useSession();
  const navigate = useNavigate();
  const merchant = user.context.mode === "merchant";
  const [preview, setPreview] = useState("");
  const [file, setFile] = useState<{ dataBase64: string; mime: string; filename: string } | null>(null);
  const [amount, setAmount] = useState("");
  const [businessName, setBusinessName] = useState(merchant ? business?.name || "" : "");
  const [note, setNote] = useState("");
  const [record, setRecord] = useState(false);
  const [error, setError] = useState("");

  async function onFile(selected: File) {
    const dataBase64 = await fileToBase64(selected);
    setFile({ dataBase64, mime: selected.type, filename: selected.name });
    setPreview(URL.createObjectURL(selected));
    const text = selected.type.startsWith("text") ? await selected.text() : "";
    const parsed = parseBillText(text);
    if (parsed.amountRupees) setAmount(String(parsed.amountRupees));
    if (parsed.businessName && !merchant) setBusinessName(parsed.businessName);
  }

  async function save() {
    setError("");
    try {
      const ocr = await api<{ fileId?: string; suggestion: { amountRupees?: number; businessName?: string } }>("/api/ocr", { method: "POST", body: JSON.stringify({ ...file, businessId: merchant ? business?.id : undefined, text: note }) });
      if (!merchant) {
        await api("/api/wallet", { method: "POST", body: JSON.stringify({ manual: true, amountPaise: rupeesToPaise(amount || String(ocr.suggestion.amountRupees || "")), businessName: businessName || ocr.suggestion.businessName, note, fileId: ocr.fileId, idempotencyKey: crypto.randomUUID(), issuedAt: new Date().toISOString() }) });
        navigate("/");
        return;
      }
      await api("/api/documents", { method: "POST", body: JSON.stringify({ businessId: business.id, docType: "quick_bill", origin: "merchant_capture", amountPaise: rupeesToPaise(amount), note, idempotencyKey: crypto.randomUUID(), recordAsSale: record, fileId: ocr.fileId }) });
      navigate("/");
    } catch (err) {
      setError(err instanceof ApiError ? err.code : "request_failed");
    }
  }

  return (
    <section className="stack">
      <h1 className="screen-title">{merchant ? en.scanPaper : en.uploadPaper}</h1>
      <input type="file" accept="image/*,application/pdf,.txt" capture="environment" onChange={(event) => event.target.files?.[0] && onFile(event.target.files[0])} />
      {preview ? <img alt="" src={preview} style={{ width: "100%", borderRadius: 16, maxHeight: 240, objectFit: "cover" }} /> : null}
      <p className="warn">{merchant ? en.paperCopy : en.uploadCopy}</p>
      <label className="field"><span>{en.amount}</span><input value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      {!merchant ? <label className="field"><span>{en.businessName}</span><input value={businessName} onChange={(event) => setBusinessName(event.target.value)} /></label> : null}
      <label className="field"><span>{en.description}</span><textarea value={note} onChange={(event) => setNote(event.target.value)} /></label>
      {merchant ? <label className="row"><input type="checkbox" checked={record} onChange={(event) => setRecord(event.target.checked)} />{en.recordToday}</label> : null}
      <button className="btn-primary" type="button" onClick={save} disabled={!amount}>{en.save}</button>
      {error ? <p className="error">{error}</p> : null}
    </section>
  );
}

export function AddBillPage() {
  const navigate = useNavigate();
  const [amount, setAmount] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [note, setNote] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    await api("/api/wallet", { method: "POST", body: JSON.stringify({ manual: true, amountPaise: rupeesToPaise(amount), businessName, note, idempotencyKey: crypto.randomUUID(), issuedAt: new Date().toISOString() }) });
    navigate("/");
  }
  return (
    <form className="stack" onSubmit={save}>
      <h1 className="screen-title">{en.addBill}</h1>
      <AmountPad value={amount} onChange={setAmount} />
      <label className="field"><span>{en.businessName}</span><input value={businessName} onChange={(event) => setBusinessName(event.target.value)} /></label>
      <label className="field"><span>{en.description}</span><textarea value={note} onChange={(event) => setNote(event.target.value)} /></label>
      <button className="btn-primary" type="submit">{en.save}</button>
    </form>
  );
}

export function ScanPage() {
  const [link, setLink] = useState("");
  const navigate = useNavigate();
  function open(value: string) {
    const match = value.match(/\/s\/([^/?#]+)/) || value.match(/\/b\/([^/?#]+)/);
    if (match && value.includes("/b/")) navigate(`/b/${match[1]}`);
    else if (match) navigate(`/s/${match[1]}`);
  }
  return (
    <section className="stack">
      <h1 className="screen-title">{en.scanQr}</h1>
      <label className="field"><span>Paste a MyBill link</span><input value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://..." /></label>
      <button className="btn-primary" type="button" onClick={() => open(link)}>{en.continue}</button>
    </section>
  );
}

export function BiltyPage() {
  const { business } = useSession();
  const [params] = useSearchParams();
  const orderId = params.get("order") || "";
  const [title, setTitle] = useState(BILTY_TITLES[0]);
  const [form, setForm] = useState({ consignor: "", consignee: "", from: "", to: "", vehicleNumber: "", driverName: "", goods: "", quantity: "", freight: "", advance: "" });
  useEffect(() => {
    if (!orderId) return;
    api<{ order: any }>(`/api/orders/${orderId}`).then(({ order }) => {
      const goods = order.lines.length ? order.lines.map((line: any) => `${line.quantity}${line.unit ? ` ${line.unit}` : ""} ${line.name}`).join(", ") : order.customerNote || "";
      setForm((current) => ({ ...current, consignee: order.customerName, to: order.location || "", goods }));
    }).catch(() => undefined);
  }, [orderId]);
  const transport = {
    ...form,
    freightPaise: rupeesToPaise(form.freight),
    advancePaise: rupeesToPaise(form.advance),
  };
  return (
    <BillSaver docType="transport_note" amount={form.freight || "0"} customerName={form.consignee} note="" paymentMode="" items={[]} transport={transport} title={title} orderId={orderId}>
      <h1 className="screen-title">{en.createBilty}</h1>
      <div className="chips">{BILTY_TITLES.map((item) => <button type="button" key={item} className={item === title ? "chip on" : "chip"} onClick={() => setTitle(item)}>{item}</button>)}</div>
      {([
        ["consignor", "Consignor"],
        ["consignee", "Consignee"],
        ["from", "From"],
        ["to", "To"],
        ["vehicleNumber", "Vehicle number"],
        ["driverName", "Driver name"],
        ["goods", "Goods"],
        ["quantity", "Quantity"],
      ] as const).map(([key, label]) => (
        <label className="field" key={key}><span>{label}</span><input value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>
      ))}
      <div className="grid-2">
        <label className="field"><span>Freight</span><input value={form.freight} onChange={(event) => setForm({ ...form, freight: event.target.value })} /></label>
        <label className="field"><span>Advance</span><input value={form.advance} onChange={(event) => setForm({ ...form, advance: event.target.value })} /></label>
      </div>
      <p className="muted">{business?.name}</p>
    </BillSaver>
  );
}

export function LookPage() {
  const { business, refresh } = useSession();
  const [params] = useSearchParams();
  const [family, setFamily] = useState<"bill" | "bilty">("bill");
  const [layouts, setLayouts] = useState<any[]>([]);
  const [sample, setSample] = useState("");
  const [words, setWords] = useState("");
  const current = layouts.find((item) => item.family === family);
  const [layout, setLayout] = useState<any>(null);
  useEffect(() => { if (business) api<{ layouts: any[] }>(`/api/layouts?businessId=${business.id}`).then((result) => setLayouts(result.layouts)); }, [business]);
  useEffect(() => { if (current) setLayout(structuredClone(current.document)); }, [current?.version, family]);
  if (!layout || !business) return null;
  const previewDoc = samplePreviewDoc(family);
  async function save(apply: boolean) {
    await api(`/api/layouts/${family}`, { method: "PUT", body: JSON.stringify({ businessId: business.id, layout, applyToDocumentId: apply ? params.get("apply") : undefined }) });
    await refresh();
    const result = await api<{ layouts: any[] }>(`/api/layouts?businessId=${business.id}`);
    setLayouts(result.layouts);
  }
  async function useSample(file: File) {
    const dataBase64 = await fileToBase64(file);
    setSample(URL.createObjectURL(file));
    const text = file.type.startsWith("text") ? await file.text() : words;
    const result = await api<{ suggestion: any }>(`/api/layouts/${family}/sample`, { method: "POST", body: JSON.stringify({ businessId: business.id, dataBase64, mime: file.type, filename: file.name, text }) });
    setLayout({ ...result.suggestion, ...suggestLayoutFromText(`${text}\n${words}`, family), version: layout.version });
  }
  return (
    <section className="desktop-split">
      <div className="stack">
        <h1 className="screen-title">{en.myBillLook}</h1>
        <div className="chips">
          <button type="button" className={family === "bill" ? "chip on" : "chip"} onClick={() => setFamily("bill")}>Bill</button>
          <button type="button" className={family === "bilty" ? "chip on" : "chip"} onClick={() => setFamily("bilty")}>Bilty</button>
        </div>
        <div className="chips">{presets(family).map((preset: any) => <button type="button" key={preset.name} className="chip" onClick={() => setLayout({ ...preset, version: layout.version })}>{preset.name}</button>)}</div>
        <label className="field"><span>{en.useMySample}</span><input type="file" accept="image/*,application/pdf,.txt" onChange={(event) => event.target.files?.[0] && useSample(event.target.files[0])} /></label>
        <label className="field"><span>Words on the sample</span><input value={words} onChange={(event) => setWords(event.target.value)} placeholder="Subject to Delhi jurisdiction" /></label>
        <label className="field"><span>Footer</span><input value={layout.footerText || ""} onChange={(event) => setLayout({ ...layout, footerText: event.target.value })} /></label>
        <label className="field"><span>Header</span><input value={layout.headerText || ""} onChange={(event) => setLayout({ ...layout, headerText: event.target.value })} /></label>
        <div className="chips">{["80mm", "a5", "a4"].map((paper) => <button type="button" key={paper} className={layout.paper === paper ? "chip on" : "chip"} onClick={() => setLayout({ ...layout, paper })}>{paper}</button>)}</div>
        <div className="chips">{ACCENTS.map((accent) => <button type="button" key={accent.id} className={layout.accent === accent.id ? "chip on" : "chip"} onClick={() => setLayout({ ...layout, accent: accent.id })}>{accent.label}</button>)}</div>
        <div className="block-editor">
          {layout.blocks.map((block: any, index: number) => (
            <div className="line" key={block.id}>
              <span>{block.id}</span>
              <span className="row">
                <button type="button" className="chip" onClick={() => moveBlock(layout, setLayout, index, -1)}>Up</button>
                <button type="button" className="chip" onClick={() => moveBlock(layout, setLayout, index, 1)}>Down</button>
                <button type="button" className={block.visible ? "chip on" : "chip"} onClick={() => toggleBlock(layout, setLayout, index)}>{block.visible ? "Shown" : "Hidden"}</button>
              </span>
            </div>
          ))}
        </div>
        <button className="btn-primary" type="button" onClick={() => save(false)}>{en.save}</button>
        {params.get("apply") ? <button className="btn-line" type="button" onClick={() => save(true)}>{en.applyLook}</button> : null}
      </div>
      <div className="stack">
        {sample ? <img alt="Your sample" src={sample} style={{ width: "100%", borderRadius: 16 }} /> : null}
        <BillPaper layout={{ ...layout, family }} business={business} doc={{ ...previewDoc, title: family === "bilty" ? "LR / Bilty" : "Bill" }} />
      </div>
    </section>
  );
}

export function BillDetailPage() {
  const { id = "" } = useParams();
  const { business } = useSession();
  const [doc, setDoc] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => { api(`/api/documents/${id}`).then((result) => setDoc(result.document)).catch(() => setMissing(true)); }, [id]);
  if (missing) return <p className="muted">This bill could not be opened.</p>;
  if (!doc) return <p className="muted">Opening bill…</p>;
  const biz = business || doc.business || { name: "" };
  return <ShareView doc={{ ...doc.payload, ...doc, business: undefined }} business={biz} layout={doc.layout} shareToken={doc.publicToken} synced />;
}

export function LocalBillPage() {
  const { key = "" } = useParams();
  const { business } = useSession();
  const [bill, setBill] = useState<any>(null);
  useEffect(() => { localBills().then((rows) => setBill(rows.find((item) => item.idempotencyKey === key) || null)); }, [key]);
  if (!bill || !business) return null;
  return <ShareView doc={{ ...(bill.body as object), amountPaise: bill.amountPaise, displayNumber: "", issuedAt: bill.createdAt, origin: "merchant_issued" }} business={business} layout={(bill.body as any).layoutSnapshot} shareToken="" synced={false} failed={bill.status === "failed"} onRetry={() => retryBill(key)} />;
}

export function SearchPage() {
  const { user, business } = useSession();
  const [q, setQ] = useState("");
  const [docs, setDocs] = useState<any[]>([]);
  const [entries, setEntries] = useState<any[]>([]);
  useEffect(() => {
    if (user.context.mode === "merchant" && business) api(`/api/documents?businessId=${business.id}&q=${encodeURIComponent(q)}`).then((result) => setDocs(result.documents));
    else api(`/api/wallet?q=${encodeURIComponent(q)}`).then((result) => setEntries(result.entries));
  }, [q, user.context.mode, business]);
  return (
    <section className="stack">
      <h1 className="screen-title">{en.search}</h1>
      <input placeholder={en.searchBills} value={q} onChange={(event) => setQ(event.target.value)} />
      {docs.map((doc) => <DocLink key={doc.id} doc={doc} />)}
      <BillList entries={entries} />
    </section>
  );
}

export function ProfilePage() {
  const { user, refresh, business } = useSession();
  const navigate = useNavigate();
  const [family, setFamily] = useState<any>({ members: [], invites: [] });
  const [mobile, setMobile] = useState("");
  const [offline, setOffline] = useState(isForcedOffline());
  useEffect(() => { api("/api/family").then(setFamily); }, []);
  async function switchTo(mode: "customer" | "merchant") {
    if (mode === "merchant" && !user.businesses.length) return navigate("/setup");
    await api("/api/me/context", { method: "POST", body: JSON.stringify({ mode, businessId: user.businesses[0]?.id }) });
    await refresh();
    navigate("/");
  }
  return (
    <section className="stack">
      <h1 className="screen-title">{user.name || en.profile}</h1>
      <p className="muted">+91 {user.mobile}{user.email ? ` · ${user.email}` : ""}</p>
      <button className="btn-dark" type="button" onClick={() => switchTo(user.context.mode === "customer" ? "merchant" : "customer")}>{user.context.mode === "customer" ? en.switchToMerchant : en.switchToCustomer}</button>
      {user.context.mode === "merchant" && business ? <Link className="btn-line" to="/documents">{en.documents}</Link> : null}
      <Link className="btn-line" to="/search">{en.search}</Link>
      {user.businesses.length ? <Link className="btn-line" to="/look">{en.myBillLook}</Link> : null}
      <Link className="btn-line" to="/plans">{en.plansTitle}</Link>
      <button className="btn-ghost" type="button" onClick={() => { setForcedOffline(!offline); setOffline(!offline); }}>{offline ? en.backOnline : en.offlinePractice}</button>
      <div className="card stack">
        <strong>{en.family}</strong>
        <div className="row">
          <input value={mobile} onChange={(event) => setMobile(event.target.value)} placeholder="98xxxxxxxx" />
          <button className="btn-dark" type="button" onClick={async () => { await api("/api/family", { method: "POST" }); await api("/api/family/invite", { method: "POST", body: JSON.stringify({ mobile }) }); setFamily(await api("/api/family")); }}>{en.invite}</button>
        </div>
        {family.members?.map((member: any) => <div key={member.id}>{member.mobile} · {member.status}</div>)}
        {family.invites?.filter((invite: any) => invite.status === "invited").map((invite: any) => <button key={invite.id} className="btn-line" type="button" onClick={async () => { await api("/api/family/accept", { method: "POST", body: JSON.stringify({ memberId: invite.id }) }); setFamily(await api("/api/family")); }}>{en.accept} {invite.fromMobile}</button>)}
      </div>
      {business ? <p className="muted">Business link /b/{business.id}</p> : null}
      <button className="btn-ghost" type="button" onClick={async () => { const data = await api("/api/me/export"); downloadText("mybill-export.json", JSON.stringify(data, null, 2)); }}>{en.exportData}</button>
      <button className="btn-ghost" type="button" onClick={async () => { await api("/api/me", { method: "DELETE" }); setToken(""); navigate("/login"); }}>{en.deleteAccount}</button>
      <button className="btn-ghost" type="button" onClick={async () => { await api("/api/auth/logout", { method: "POST" }); setToken(""); navigate("/login"); }}>{en.logout}</button>
    </section>
  );
}

export function PlansPage() {
  const { user, refresh } = useSession();
  const [message, setMessage] = useState("");
  async function pay(plan: string) {
    await api("/api/billing/checkout", { method: "POST", body: JSON.stringify({ plan, eventKey: crypto.randomUUID() }) });
    await refresh();
    setMessage("Test payment recorded. Merchant features are on.");
  }
  return (
    <section className="stack">
      <h1 className="screen-title">{en.plansTitle}</h1>
      <p className="muted">{en.customerFree}</p>
      <div className="card"><strong>{en.plus}</strong><div className="stat-number">₹99</div><p>1 business · 300 bills a month</p><button className="btn-primary" type="button" onClick={() => pay("plus")}>{en.payTest}</button></div>
      <div className="card"><strong>{en.pro}</strong><div className="stat-number">₹199</div><p>5 businesses · 2,000 bills a month</p><button className="btn-dark" type="button" onClick={() => pay("pro")}>{en.payTest}</button></div>
      <p>Status: {user.subscription?.status || "none"}</p>
      {message ? <p className="warn">{message}</p> : null}
      <button className="btn-ghost" type="button" onClick={async () => { await api("/api/billing/expire", { method: "POST" }); await refresh(); }}>{en.endTrialPreview}</button>
    </section>
  );
}

export function DocsPage() {
  const docs = useDocs();
  const notes = docs.documents.filter((doc) => doc.docType === "transport_note");
  return (
    <section className="stack">
      <div className="between"><h1 className="screen-title">{en.documents}</h1><Link className="btn-primary" to="/bilty">{en.createBilty}</Link></div>
      {notes.map((doc) => <DocLink key={doc.id} doc={doc} />)}
      {!notes.length ? <p className="muted">{en.noBills}</p> : null}
    </section>
  );
}

export function BillsPage() {
  const docs = useDocs();
  return (
    <section className="stack">
      <h1 className="screen-title">{en.bills}</h1>
      {docs.documents.map((doc) => <DocLink key={doc.id} doc={doc} />)}
    </section>
  );
}

const ORDER_STATUS: Record<string, string> = {
  open: "Waiting for the shop",
  accepted: "Accepted",
  rejected: "Rejected",
  delivered: "Delivered",
  picked_up: "Picked up",
  billed: "Bill saved",
};

export function OrdersPage() {
  const { user, business } = useSession();
  const merchant = user.context.mode === "merchant" && business;
  const [orders, setOrders] = useState<any[]>([]);
  const [q, setQ] = useState("");
  const [shops, setShops] = useState<any[]>([]);
  const [searched, setSearched] = useState(false);
  const [copied, setCopied] = useState(false);
  function load() {
    const path = merchant ? `/api/orders?businessId=${business.id}` : "/api/orders?mine=1";
    api<{ orders: any[] }>(path).then((result) => setOrders(result.orders)).catch(() => setOrders([]));
  }
  useEffect(load, [merchant, business?.id]);
  useEffect(() => {
    if (merchant || q.trim().length < 2) { setShops([]); setSearched(false); return; }
    const timer = window.setTimeout(() => {
      api<{ businesses: any[] }>(`/api/businesses/search?q=${encodeURIComponent(q.trim())}`).then((result) => { setShops(result.businesses); setSearched(true); }).catch(() => { setShops([]); setSearched(true); });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [q, merchant]);
  async function copyLink() {
    if (!business) return;
    await navigator.clipboard.writeText(`${window.location.origin}/b/${business.id}`);
    setCopied(true);
  }
  return (
    <section className="stack">
      <div className="between"><h1 className="screen-title">{en.orders}</h1></div>
      {merchant ? <button className="btn-line" type="button" onClick={copyLink}>{copied ? en.orderLinkCopied : en.copyOrderLink}</button> : (
        <label className="field"><span>{en.findShop}</span><input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Sharma Kirana Store" /></label>
      )}
      {shops.length ? shops.map((shop) => (
        <Link className="row-card" key={shop.id} to={`/b/${shop.id}`}>
          <span>{shop.name}<br /><span className="muted">{shop.address || shop.type}</span></span>
        </Link>
      )) : searched && !merchant ? <p className="muted">{en.shopMissing}</p> : null}
      <div className="list">
        {orders.map((order) => (
          <Link className="row-card" key={order.id} to={`/orders/${order.id}`}>
            <span>{merchant ? order.customerName : order.business?.name}<br /><span className="muted">{order.preference === "pickup" ? en.pickup : en.delivery}{order.lines.length ? ` · ${order.lines.length} items` : order.customerNote ? ` · ${en.orderNote}` : ""}</span></span>
            <strong>{ORDER_STATUS[order.status] || order.status}</strong>
          </Link>
        ))}
      </div>
      {!orders.length ? <p className="muted">{en.noOrders}</p> : null}
    </section>
  );
}

export function OrderDetailPage() {
  const { id = "" } = useParams();
  const { user, business } = useSession();
  const [order, setOrder] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  const [shopNote, setShopNote] = useState("");
  const [amount, setAmount] = useState("");
  const [payment, setPayment] = useState("Cash");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const merchant = Boolean(order && business && order.businessId === business.id && user.context.mode === "merchant");
  function load() {
    api<{ order: any }>(`/api/orders/${id}`).then((result) => { setOrder(result.order); setShopNote(result.order.shopNote || ""); }).catch(() => setMissing(true));
  }
  useEffect(load, [id]);
  async function patch(body: object) {
    setError("");
    const result = await api<{ order: any }>(`/api/orders/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    setOrder(result.order);
  }
  async function createBill() {
    setError("");
    const paise = rupeesToPaise(amount);
    if (!paise) { setError("Enter an amount, then save."); return; }
    setSaving(true);
    try {
      const result = await api<any>(`/api/orders/${id}/bill`, { method: "POST", body: JSON.stringify({ amountPaise: paise, paymentMode: payment === "Udhaar" ? "Udhaar" : payment }) });
      setOrder(result.order);
    } catch (err) {
      setError(err instanceof TypeError ? en.orderNeedsConnection : "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  }
  if (missing) return <p className="muted">This order could not be opened.</p>;
  if (!order) return <p className="muted">Opening order…</p>;
  const phone = merchant ? order.customerMobile : order.business?.mobile;
  const ready = order.status === "delivered" || order.status === "picked_up";
  const transporter = order.business?.type === "transporter";
  return (
    <section className="stack">
      <h1 className="screen-title">{order.number}</h1>
      <p className="muted">{ORDER_STATUS[order.status]}</p>
      <div className="card stack">
        <strong>{merchant ? order.customerName : order.business?.name}</strong>
        <span>{order.preference === "pickup" ? en.pickup : en.delivery}</span>
        {order.location ? <span>{order.location}</span> : null}
        {phone ? <a className="btn-line" href={`tel:+91${phone}`}>{en.call} {phone}</a> : null}
      </div>
      {order.customerNote ? <div className="card stack"><span className="tiny">{en.orderNote}</span><p>{order.customerNote}</p></div> : null}
      <div className="list">
        {order.lines.map((line: any) => <div className="between card" key={line.id}><span>{line.name}</span><strong>{line.quantity} {line.unit}</strong></div>)}
      </div>
      {merchant && (order.status === "open" || order.status === "accepted") ? (
        <label className="field"><span>Shop note</span><input value={shopNote} onChange={(event) => setShopNote(event.target.value)} onBlur={() => patch({ shopNote })} /></label>
      ) : order.shopNote ? <p className="muted">{order.shopNote}</p> : null}
      {merchant && order.status === "open" ? (
        <div className="grid-2">
          <button className="btn-primary" type="button" onClick={() => patch({ status: "accepted" })}>{en.accept}</button>
          <button className="btn-ghost" type="button" onClick={() => patch({ status: "rejected" })}>{en.reject}</button>
        </div>
      ) : null}
      {merchant && order.status === "accepted" ? (
        <div className="grid-2">
          <button className="btn-primary" type="button" onClick={() => patch({ status: "delivered" })}>{en.delivered}</button>
          <button className="btn-line" type="button" onClick={() => patch({ status: "picked_up" })}>{en.pickedUp}</button>
        </div>
      ) : null}
      {merchant && ready && !transporter ? (
        <div className="card stack">
          <label className="field"><span>{en.amount}</span><input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="500" /></label>
          <div className="chips">
            {["Cash", "UPI", "Udhaar"].map((item) => <button type="button" key={item} className={payment === item ? "chip on" : "chip"} onClick={() => setPayment(item)}>{item === "Udhaar" ? en.udhaar : item}</button>)}
          </div>
          {error ? <p className="error">{error}</p> : null}
          <button className="btn-primary" type="button" onClick={createBill} disabled={saving}>{saving ? "Saving…" : en.createBill}</button>
        </div>
      ) : null}
      {merchant && ready && transporter ? <Link className="btn-primary" to={`/bilty?order=${order.id}`}>{en.createBilty}</Link> : null}
      {merchant && order.documentId ? <Link className="btn-line" to={`/bill/${order.documentId}`}>{en.bills}</Link> : null}
    </section>
  );
}

export function WalletDetail({ entryId }: { entryId: string }) {
  const wallet = useWallet();
  const entry = wallet.entries.find((item) => item.id === entryId);
  const [date, setDate] = useState("");
  const [kind, setKind] = useState("warranty");
  const [family, setFamily] = useState<any>({ members: [] });
  useEffect(() => { api("/api/family").then(setFamily); }, []);
  if (!entry) return null;
  const snap = entry.snapshot;
  return (
    <section className="stack">
      {snap.layout && snap.business ? <BillPaper layout={snap.layout} business={snap.business} doc={{ ...snap.payload, ...snap }} /> : <div className="card"><h2>{snap.businessName || snap.business?.name}</h2><div className="stat-number">{formatInr(snap.amountPaise || 0)}</div><p className="legal">{entry.origin === "customer_upload" ? en.uploadCopy : entry.origin === "family_copy" ? `Shared by ${snap.sharedBy}` : ""}</p></div>}
      <div className="card stack">
        <strong>{en.reminder}</strong>
        <div className="chips">
          <button type="button" className={kind === "warranty" ? "chip on" : "chip"} onClick={() => setKind("warranty")}>{en.warranty}</button>
          <button type="button" className={kind === "return" ? "chip on" : "chip"} onClick={() => setKind("return")}>{en.return}</button>
        </div>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        <button className="btn-primary" type="button" disabled={!date} onClick={() => api("/api/reminders", { method: "POST", body: JSON.stringify({ walletEntryId: entry.id, kind, remindOn: date }) })}>{en.save}</button>
      </div>
      {family.members?.filter((member: any) => member.status === "accepted").map((member: any) => <button key={member.id} className="btn-line" type="button" onClick={() => api("/api/family/share", { method: "POST", body: JSON.stringify({ walletEntryId: entry.id, memberId: member.id }) })}>{en.shareFamily} {member.mobile}</button>)}
    </section>
  );
}

export function PublicBillPage() {
  const { token: publicToken = "" } = useParams();
  const [view, setView] = useState<any>(null);
  const [message, setMessage] = useState("");
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api(`/api/public/${publicToken}`).then(setView).catch(() => setMissing(true));
  }, [publicToken]);
  if (missing) return <p className="auth">This link is not available.</p>;
  if (!view) return null;
  async function save() {
    if (!token()) {
      const guest = JSON.parse(localStorage.getItem("mybill_guest") || "[]");
      if (!guest.includes(publicToken)) guest.push(publicToken);
      localStorage.setItem("mybill_guest", JSON.stringify(guest));
      setMessage(en.guestSaved);
      return;
    }
    await api("/api/wallet", { method: "POST", body: JSON.stringify({ token: publicToken }) });
    setMessage("Saved to My Bills");
  }
  return (
    <main className="app-bg"><section className="shell stack">
      <div className="brand">My<span>Bill</span></div>
      {view.layout ? <BillPaper layout={view.layout} business={view.business || { name: view.payload?.businessName || "Bill" }} doc={{ ...view.payload, ...view }} /> : null}
      <button className="btn-primary" type="button" onClick={save}>{en.saveToBills}</button>
      {message ? <p className="warn">{message} {token() ? <Link to="/">{en.myBills}</Link> : <Link to="/login">{en.continue}</Link>}</p> : null}
      <button className="btn-ghost" type="button" onClick={() => api("/api/abuse", { method: "POST", body: JSON.stringify({ token: publicToken, reason: "unwanted" }) })}>{en.report}</button>
    </section></main>
  );
}

export function PublicBusinessPage() {
  const { token: businessId = "" } = useParams();
  const [view, setView] = useState<any>(undefined);
  const [lines, setLines] = useState([{ name: "", quantity: "", unit: "kg" }]);
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [location, setLocation] = useState("");
  const [preference, setPreference] = useState<"delivery" | "pickup">("delivery");
  const [note, setNote] = useState("");
  const [sent, setSent] = useState<any>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => { api(`/api/public/business/${businessId}`).then(setView).catch(() => setView(null)); }, [businessId]);
  useEffect(() => {
    if (!token()) return;
    api<any>("/api/me").then((me) => { setName(me.name || ""); setMobile(me.mobile || ""); }).catch(() => undefined);
  }, []);
  async function send(event: FormEvent) {
    event.preventDefault();
    setError("");
    const filled = lines.filter((line) => line.name.trim()).map((line) => ({ name: line.name.trim(), quantity: Number(line.quantity), unit: line.unit.trim() }));
    if (!filled.length && !note.trim()) { setError("Add an item, or write the order note."); return; }
    setSending(true);
    try {
      const result = await api<any>(`/api/public/business/${businessId}/orders`, { method: "POST", body: JSON.stringify({ customerName: name, customerMobile: mobile, location, preference, customerNote: note, lines: filled }) });
      setSent(result.order);
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(code === "invalid_mobile" ? "Enter a 10-digit mobile number." : code === "name_required" ? "Enter your name." : code === "order_required" ? "Add an item, or write the order note." : "Could not send the order. Try again.");
    } finally {
      setSending(false);
    }
  }
  if (view === undefined) return <main className="app-bg" />;
  if (!view) return <main className="app-bg"><section className="auth"><p className="muted">This shop could not be opened.</p></section></main>;
  return (
    <main className="app-bg">
      <section className="auth stack">
        <div className="tiny">{view.type}</div>
        <h1>{view.name}</h1>
        {view.address ? <p className="muted">{view.address}</p> : null}
        {view.mobile ? <a className="btn-line" href={`tel:+91${view.mobile}`}>{en.call} {view.mobile}</a> : null}
        {sent ? (
          <div className="card stack">
            <strong>{en.sentTo} {view.name}</strong>
            <p className="muted">{sent.number}</p>
            {sent.customerNote ? <p>{sent.customerNote}</p> : null}
            {sent.lines.map((line: any) => <div key={line.id} className="between"><span>{line.name}</span><span>{line.quantity} {line.unit}</span></div>)}
          </div>
        ) : (
          <form className="stack" onSubmit={send}>
            <h2>{en.placeOrder}</h2>
            <label className="field"><span>{en.orderNote}</span><textarea value={note} onChange={(event) => setNote(event.target.value)} placeholder={en.orderNoteHint} /></label>
            <p className="muted">{en.orAddItems}</p>
            {lines.map((line, index) => (
              <div className="stack" key={index}>
                <input placeholder={en.items} value={line.name} onChange={(event) => setLines(lines.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} />
                <div className="grid-2">
                  <input placeholder={en.qty} inputMode="decimal" value={line.quantity} onChange={(event) => setLines(lines.map((item, i) => i === index ? { ...item, quantity: event.target.value } : item))} />
                  <input placeholder="kg" value={line.unit} onChange={(event) => setLines(lines.map((item, i) => i === index ? { ...item, unit: event.target.value } : item))} />
                </div>
              </div>
            ))}
            <button className="btn-ghost" type="button" onClick={() => setLines([...lines, { name: "", quantity: "", unit: "kg" }])}>{en.addItem}</button>
            <label className="field"><span>{en.nameLabel}</span><input value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label className="field"><span>{en.phoneLabel}</span><input value={mobile} inputMode="numeric" onChange={(event) => setMobile(event.target.value)} /></label>
            <label className="field"><span>{en.location}</span><input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Lane 3, near Hanuman mandir" /></label>
            <div className="chips">
              <button type="button" className={preference === "delivery" ? "chip on" : "chip"} onClick={() => setPreference("delivery")}>{en.delivery}</button>
              <button type="button" className={preference === "pickup" ? "chip on" : "chip"} onClick={() => setPreference("pickup")}>{en.pickup}</button>
            </div>
            {error ? <p className="error">{error}</p> : null}
            <button className="btn-primary" type="submit" disabled={sending}>{sending ? "Sending…" : en.sendOrder}</button>
          </form>
        )}
      </section>
    </main>
  );
}

export function AdminPage() {
  const [password, setPassword] = useState("");
  const [adminToken, setAdminToken] = useState("");
  const [overview, setOverview] = useState<any>(null);
  async function login(event: FormEvent) {
    event.preventDefault();
    const result = await api<{ token: string }>("/api/admin/login", { method: "POST", body: JSON.stringify({ password }) });
    setAdminToken(result.token);
    const response = await fetch("/api/admin/overview", { headers: { Authorization: `Bearer ${result.token}` } });
    setOverview(await response.json());
  }
  return (
    <main className="app-bg"><section className="auth stack">
      <h1>MyBill admin</h1>
      <p className="muted">Counts only. Document contents stay private. Local password: mybill-local</p>
      {!overview ? <form className="stack" onSubmit={login}><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} /><button className="btn-dark" type="submit">{en.admin}</button></form> : <pre className="card">{JSON.stringify(overview, null, 2)}</pre>}
      {adminToken ? null : null}
    </section></main>
  );
}

const SAVE_ERRORS: Record<string, string> = {
  amount_required: "Enter an amount, then save.",
  item_name_required: "Give each item a name.",
  items_required: "Add an item, or enter an amount.",
  invalid_line: "Check the quantity and rate.",
  negative_total: "The total cannot be negative.",
  invalid_freight: "Check the freight and advance.",
  not_found: "This business could not be found. Go home and try again.",
  request_failed: "Could not save. Try again.",
};

function BillSaver({ children, docType, amount, customerName, note, paymentMode, items, transport, title, amountPaise, orderId }: any) {
  const { business } = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const layouts = useLayouts();
  async function save() {
    if (saving) return;
    if (!business) {
      setError("Add your business before saving a bill.");
      return;
    }
    const paise = amountPaise ?? rupeesToPaise(amount);
    const namedItems = (items || []).filter((item: { name?: string }) => String(item.name || "").trim());
    if (docType === "itemised_bill" && (items || []).some((item: { name?: string }) => !String(item.name || "").trim())) {
      setError(SAVE_ERRORS.item_name_required);
      return;
    }
    if (docType !== "transport_note" && docType !== "itemised_bill" && !paise) {
      setError(SAVE_ERRORS.amount_required);
      return;
    }
    if (docType === "itemised_bill" && !namedItems.length) {
      setError(SAVE_ERRORS.items_required);
      return;
    }
    setSaving(true);
    setError("");
    const family = docType === "transport_note" ? "bilty" : "bill";
    const layout = layouts.find((item: any) => item.family === family)?.document || defaultLayout(family, business.type);
    const key = orderId ? `order:${orderId}` : crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const body = { businessId: business.id, docType, amountPaise: paise, customerName, note, paymentMode, items, transport, title, idempotencyKey: key, layoutSnapshot: layout };
    try {
      if (isForcedOffline()) {
        if (orderId) { setError(en.orderNeedsConnection); return; }
        await queueBill({ idempotencyKey: key, body, status: "waiting", createdAt: new Date().toISOString(), amountPaise: paise, title: title || en.createBill, docType });
        navigate(`/local/${key}`);
        return;
      }
      const result = await api<any>("/api/documents", { method: "POST", body: JSON.stringify(body) });
      if (orderId) await api(`/api/orders/${orderId}/link`, { method: "POST", body: JSON.stringify({ documentId: result.document.id }) });
      navigate(`/bill/${result.document.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "subscription_required") navigate("/plans");
      else if (err instanceof TypeError) {
        await queueBill({ idempotencyKey: key, body, status: "waiting", createdAt: new Date().toISOString(), amountPaise: paise, title: title || en.createBill, docType });
        navigate(`/local/${key}`);
      } else {
        const code = err instanceof ApiError ? err.code : "request_failed";
        setError(SAVE_ERRORS[code] || "Could not save. Try again.");
      }
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="composer">
      <div className="composer-body stack">{children}</div>
      <div className="composer-bar">
        {error ? <p className="error">{error}</p> : null}
        <button className="btn-primary action-main" type="button" onClick={save} disabled={saving}>{saving ? "Saving…" : en.save}</button>
      </div>
    </section>
  );
}

function ShareView({ doc, business, layout, shareToken, synced, failed, onRetry }: any) {
  const url = shareToken ? `${window.location.origin}/s/${shareToken}` : "";
  const [qr, setQr] = useState("");
  useEffect(() => { if (url) QRCode.toDataURL(url, { margin: 1, width: 180 }).then(setQr); }, [url]);
  const lines = [business.name, doc.title || "Bill", doc.displayNumber || "Number pending", formatInr(doc.amountPaise || 0), doc.customerName || "", layout?.footerText || "", layout?.family === "bilty" ? en.notEway : en.notTax];
  return (
    <section className="stack">
      {layout ? <BillPaper layout={layout} business={business} doc={doc} /> : null}
      {synced ? <div className="pill good">{en.synced}</div> : <div className={failed ? "pill bad" : "pill"}>{failed ? en.syncFailed : en.savedPhone}</div>}
      {synced ? (
        <div className="actions">
          <a className="btn-primary" href={`https://wa.me/?text=${encodeURIComponent(`${business.name} ${url}`)}`} target="_blank" rel="noreferrer">{en.whatsapp}</a>
          <button className="btn-line" type="button" onClick={() => navigator.clipboard.writeText(url)}>{en.copyLink}</button>
          <button className="btn-line" type="button" onClick={() => downloadBillPdf(lines, `${doc.displayNumber || "bill"}.pdf`)}>{en.download}</button>
          {qr ? <img alt="Bill QR" src={qr} style={{ width: 160, margin: "0 auto" }} /> : null}
          <Link className="btn-ghost" to={`/look?apply=${doc.id}`}>{en.changeLook}</Link>
        </div>
      ) : <div className="warn">{en.sendAfterSync}{failed && onRetry ? <button className="btn-dark" type="button" onClick={onRetry}>{en.syncFailed}</button> : null}</div>}
    </section>
  );
}

function ExtraFields(props: any) {
  return (
    <div className="stack">
      <label className="field"><span>{en.customerName}</span><input value={props.customerName} onChange={(event) => props.setCustomerName(event.target.value)} placeholder={en.walkIn} /></label>
      <label className="field"><span>{en.description}</span><input value={props.note} onChange={(event) => props.setNote(event.target.value)} /></label>
      <div className="chips">{PAYMENTS.map((item) => <button type="button" key={item} className={item === props.paymentMode ? "chip on" : "chip"} onClick={() => props.setPaymentMode(item)}>{item}</button>)}</div>
    </div>
  );
}

function AmountPad({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  function press(key: string) {
    if (key === "del") return onChange(value.slice(0, -1));
    if (key === "." && value.includes(".")) return;
    const next = `${value}${key}`.replace(/^0+(?=\d)/, "");
    if (next.split(".")[1]?.length > 2) return;
    onChange(next);
  }
  return (
    <div className="stack">
      <div className="amount">{value ? `₹${value}` : "₹0"}</div>
      <div className="pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((key) => <button type="button" key={key} onClick={() => press(key)}>{key === "del" ? "⌫" : key}</button>)}
      </div>
    </div>
  );
}

function useDocs() {
  const { business } = useSession();
  const [state, setState] = useState<{ documents: any[]; today: { count: number; totalPaise: number } }>({ documents: [], today: { count: 0, totalPaise: 0 } });
  useEffect(() => {
    if (!business) return;
    api(`/api/documents?businessId=${business.id}`).then(setState);
  }, [business?.id]);
  return state;
}

function useWallet() {
  const [state, setState] = useState<{ entries: any[]; spendingPaise: number; reminders: any[] }>({ entries: [], spendingPaise: 0, reminders: [] });
  useEffect(() => {
    Promise.all([api<any>("/api/wallet"), api<any>("/api/reminders")]).then(([wallet, reminders]) => setState({ ...wallet, reminders: reminders.dueSoon || [] }));
  }, []);
  return state;
}

function useLayouts() {
  const { business } = useSession();
  const [layouts, setLayouts] = useState<any[]>([]);
  useEffect(() => { if (business) api(`/api/layouts?businessId=${business.id}`).then((result) => setLayouts(result.layouts)); }, [business?.id]);
  return layouts;
}

function useLocal() {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { localBills().then(setRows); }, []);
  return rows;
}

function DocLink({ doc }: { doc: any }) {
  const names: Record<string, string> = { quick_bill: "Quick Bill", itemised_bill: "Bill", transport_note: "Bilty" };
  return <Link className="row-card" to={`/bill/${doc.id}`}><span>{doc.displayNumber} · {names[doc.docType] || "Bill"}</span><strong>{formatInr(doc.amountPaise)}</strong></Link>;
}

function BillList({ entries }: { entries: any[] }) {
  return <div className="list">{entries.map((entry) => <Link key={entry.id} to={`/wallet/${entry.id}`}><span>{entry.snapshot.business?.name || entry.snapshot.businessName || "Bill"}</span><strong>{formatInr(entry.snapshot.amountPaise || 0)}</strong></Link>)}</div>;
}

function SyncState({ count }: { count: number }) {
  return <span className={count ? "pill bad" : "pill good"}>{isForcedOffline() ? en.offline : en.online}{count ? ` · ${count} ${en.pendingSync}` : ""}</span>;
}

function toItem(item: { name: string; quantity: string; rate: string; discount: string; tax: string }) {
  return { name: item.name, quantity: Number(item.quantity || 1), ratePaise: rupeesToPaise(item.rate), discountPaise: rupeesToPaise(item.discount || "0"), taxPercent: Number(item.tax || 0) };
}

function updateItem(setItems: any, index: number, patch: any) {
  setItems((current: any[]) => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
}

function moveBlock(layout: any, setLayout: any, index: number, direction: number) {
  const blocks = [...layout.blocks];
  const next = index + direction;
  if (next < 0 || next >= blocks.length) return;
  const [item] = blocks.splice(index, 1);
  blocks.splice(next, 0, item);
  setLayout({ ...layout, blocks });
}

function toggleBlock(layout: any, setLayout: any, index: number) {
  const blocks = layout.blocks.map((block: any, blockIndex: number) => blockIndex === index ? { ...block, visible: !block.visible } : block);
  setLayout({ ...layout, blocks });
}

function listen(setText: (value: string) => void) {
  const Speech = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Speech) return;
  const recognition = new Speech();
  recognition.lang = "en-IN";
  recognition.onresult = (event: any) => setText(event.results[0][0].transcript);
  recognition.start();
}

async function fileToBase64(file: File) {
  const data = await file.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(data);
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function downloadText(filename: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = filename;
  link.click();
}

