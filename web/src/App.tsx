import { useEffect, useState } from "react";
import { NavLink, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { api, setToken, token } from "./api";
import { en } from "./copy";
import { flushQueue } from "./offline";
import {
  AddBillPage,
  AdminPage,
  BillDetailPage,
  BillsPage,
  BiltyPage,
  CreateBillPage,
  CustomerHome,
  DocsPage,
  LocalBillPage,
  OrderDetailPage,
  OrdersPage,
  LoginPage,
  LookPage,
  Onboarding,
  MerchantHome,
  PlansPage,
  ProfilePage,
  PublicBillPage,
  PublicBusinessPage,
  QuickBillPage,
  ScanPage,
  SearchPage,
  SpendingPage,
  SetupPage,
  SpeakPage,
  UploadPage,
  WalletDetail,
} from "./pages";
import { SessionContext } from "./session";

export function App() {
  return (
    <Routes>
      <Route path="/welcome" element={<Onboarding />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/s/:token" element={<PublicBillPage />} />
      <Route path="/b/:token" element={<PublicBusinessPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/*" element={<Authed />} />
    </Routes>
  );
}

function Authed() {
  const navigate = useNavigate();
  const [user, setUser] = useState<any>(null);
  const [ready, setReady] = useState(false);
  const [guest, setGuest] = useState<string[]>([]);

  async function refresh() {
    const me = await api("/api/me");
    setUser(me);
  }

  useEffect(() => {
    if (!token()) {
      navigate(localStorage.getItem("mybill_seen_guide") ? "/login" : "/welcome");
      return;
    }
    refresh().then(() => setReady(true)).catch(() => { setToken(""); navigate("/login"); });
    flushQueue().catch(() => undefined);
    setGuest(JSON.parse(localStorage.getItem("mybill_guest") || "[]"));
  }, [navigate]);

  if (!ready || !user) return <main className="app-bg" />;
  const business = user.businesses.find((item: any) => item.id === user.context.businessId) || user.businesses[0] || null;
  const merchant = user.context.mode === "merchant" && business;

  async function mergeGuest() {
    for (const saved of guest) await api("/api/wallet", { method: "POST", body: JSON.stringify({ token: saved }) }).catch(() => undefined);
    localStorage.removeItem("mybill_guest");
    setGuest([]);
  }

  return (
    <SessionContext.Provider value={{ user, business: merchant ? business : business, refresh }}>
      <main className="app-bg">
        <div className="shell">
          <header className="topbar">
            <div className="brand">My<span>Bill</span></div>
            <div className="pill">{merchant ? en.merchant : en.customer}</div>
          </header>
          <div className="screen">
          {guest.length ? <div className="warn between"><span>{en.mergeGuest}</span><button className="btn-dark" type="button" onClick={mergeGuest}>{en.yesSave}</button></div> : null}
          <Routes>
            <Route path="/" element={merchant ? <MerchantHome /> : <CustomerHome />} />
            <Route path="/setup" element={<SetupPage />} />
            <Route path="/quick" element={<QuickBillPage />} />
            <Route path="/new" element={<CreateBillPage />} />
            <Route path="/speak" element={<SpeakPage />} />
            <Route path="/scan" element={<ScanPage />} />
            <Route path="/upload" element={<UploadPage />} />
            <Route path="/bilty" element={<BiltyPage />} />
            <Route path="/look" element={<LookPage />} />
            <Route path="/bill/:id" element={<BillDetailPage />} />
            <Route path="/local/:key" element={<LocalBillPage />} />
            <Route path="/add" element={<AddBillPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/spending" element={<SpendingPage />} />
            <Route path="/bills" element={<BillsPage />} />
            <Route path="/wallet" element={<CustomerHome />} />
            <Route path="/documents" element={<DocsPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/orders/:id" element={<OrderDetailPage />} />
            <Route path="/plans" element={<PlansPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/wallet/:id" element={<WalletRoute />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </div>
          <nav className="nav">
            <NavLink to="/" end className={({ isActive }) => isActive ? "on" : ""}>{en.home}</NavLink>
            <NavLink to={merchant ? "/bills" : "/wallet"} className={({ isActive }) => isActive ? "on" : ""}>{merchant ? en.bills : en.myBills}</NavLink>
            <NavLink to="/orders" className={({ isActive }) => isActive ? "on" : ""}>{en.orders}</NavLink>
            <NavLink to="/profile" className={({ isActive }) => isActive ? "on" : ""}>{en.profile}</NavLink>
          </nav>
        </div>
      </main>
    </SessionContext.Provider>
  );
}

function WalletRoute() {
  const { id = "" } = useParams();
  return <WalletDetail entryId={id} />;
}
