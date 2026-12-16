'use client';
import { useLive } from "@/lib/realtime/useRestaurantLive";
import BusinessTypeCard from "@/components/shared/BusinessTypeCard";
import "../../saas.css";
import { useCallback, useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import Link from "next/link";

type Plan = { plan_code: string; name: string; description: string | null; price_monthly: number; price_semiannual: number; price_yearly: number; max_shops: number; max_users: number };
type Data = {
  tenant: { business_name: string; status: string; is_demo?: boolean; buying?: boolean; billing_cycle: string; current_period_end: string | null; trial_ends_at: string | null; plan: string | null; plan_code: string | null };
  access: { allowed: boolean; state: string; daysLeft: number | null; accessUntil: string | null; message: string };
  plans: Plan[]; gateways: { id: string; label: string }[];
  payments: { reference: string; amount: number; gateway: string; status: string; has_proof?: boolean; reject_reason?: string | null; billing_cycle: string; created_at: string; paid_at: string | null; period_end: string | null }[];
};
type Cycle = "monthly" | "semiannual" | "yearly";
const pkr = (n: number) => `PKR ${n.toLocaleString("en-PK")}`;
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const CYCLE: Record<Cycle, string> = { monthly: "Monthly", semiannual: "6 months", yearly: "Yearly" };
const badge = (s: string) => (s === "paid" ? "ok" : s === "pending" ? "warn" : s === "failed" || s === "cancelled" ? "bad" : "mute");

type PayAccount = { id: number; kind: string; provider: string; account_title: string; account_number: string; iban: string | null; branch: string | null; instructions: string | null };

function CopyBtn({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="sx-btn sm" style={{ padding: "1px 8px", fontSize: 11 }} onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {}); }}>{done ? "Copied" : "Copy"}</button>;
}

export default function Billing() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState("");
  const [plan, setPlan] = useState("");
  const [cycle, setCycle] = useState<Cycle>("monthly");
  const [gateway, setGateway] = useState("");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState<{ reference: string; amount: number; title: string; lines: string[]; accounts: PayAccount[] } | null>(null);
  const [acct, setAcct] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [txn, setTxn] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/billing/status", { cache: "no-store" });
    const j = await r.json();
    if (!j.success) { setErr(j.error || "Could not load billing"); return; }
    setD(j.data);
    setPlan((p) => p || j.data.tenant.plan_code || j.data.plans[0]?.plan_code || "");
    setGateway((g) => g || j.data.gateways[0]?.id || "");
  }, []);
  useEffect(() => {
    load();
    const q = new URLSearchParams(window.location.search);
    if (q.get("paid")) setNote("Thank you! We're confirming your payment — your account activates automatically within a minute.");
    if (q.get("failed") || q.get("cancelled")) setNote("The payment was not completed. You have not been charged. Please try again.");
  }, [load]);

  // a confirmed payment is pushed over the live connection → the page flips to "active" by itself (no polling)
  useLive(["billing", "session"], load);

  const sel = d?.plans.find((p) => p.plan_code === plan);
  const amount = sel ? (cycle === "monthly" ? sel.price_monthly : cycle === "semiannual" ? sel.price_semiannual : sel.price_yearly) : 0;

  async function pay() {
    setBusy(true); setErr(""); setManual(null);
    try {
      const r = await fetch("/api/billing/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan_code: plan, cycle, gateway }) });
      const j = await r.json();
      if (!j.success) { setErr(j.error || "Could not start payment"); return; }
      const a = j.data.action;
      if (a.kind === "redirect") { window.location.href = a.url; return; }
      if (a.kind === "post_form") {
        const form = document.createElement("form"); form.method = "POST"; form.action = a.action;
        Object.entries(a.fields as Record<string, string>).forEach(([k, v]) => { const i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = v; form.appendChild(i); });
        document.body.appendChild(form); form.submit(); return;
      }
      setManual({ reference: j.data.reference, amount: j.data.amount, title: a.instructions.title, lines: a.instructions.lines, accounts: a.accounts || [] });
      setAcct(a.accounts?.[0]?.id ?? null); setFile(null);
      load();
    } catch { setErr("Network error — please try again."); } finally { setBusy(false); }
  }

  async function sendProof() {
    if (!manual || !file) return;
    setSending(true); setErr("");
    try {
      const fd = new FormData();
      fd.append("reference", manual.reference); fd.append("file", file); fd.append("txn", txn);
      if (acct && acct > 0) fd.append("account_id", String(acct));
      const r = await fetch("/api/billing/proof", { method: "POST", body: fd });
      const j = await r.json();
      if (j.success) { setNote("Thank you! Your screenshot was sent. We will check it and email you as soon as your payment is confirmed."); setManual(null); setTxn(""); setFile(null); load(); window.scrollTo({ top: 0, behavior: "smooth" }); }
      else setErr(j.error || "Could not send the screenshot");
    } catch { setErr("Network error — please try again."); } finally { setSending(false); }
  }

  /** Come back later to a pending transfer and upload its screenshot. */
  async function resumeTransfer(p: { reference: string; amount: number }) {
    const j = await (await fetch("/api/billing/proof")).json();
    const accounts: PayAccount[] = j.success ? j.data : [];
    setManual({ reference: p.reference, amount: p.amount, title: "Pay by transfer", lines: [`Amount: PKR ${p.amount.toLocaleString("en-PK")}`, `Write this reference in the transfer note: ${p.reference}`, "After paying, upload the screenshot below."], accounts });
    setAcct(accounts[0]?.id ?? null); setFile(null);
    setTimeout(() => document.getElementById("transfer-card")?.scrollIntoView({ behavior: "smooth" }), 50);
  }


  if (!d) return <div className="sx"><div className="sx-center">{err ? <div className="sx-banner bad">{err}</div> : <p className="sx-muted">Loading…</p>}</div></div>;
  const a = d.access;

  return (
    <div className="sx"><div className="sx-wrap" style={{ paddingBottom: 60 }}>
      <nav className="sx-nav">
        <span className="sx-logo">Invex<b>a</b> <span className="sx-muted" style={{ fontWeight: 500, fontSize: 14 }}>· {d.tenant.business_name}</span></span>
        <div className="sx-row">
          {a.allowed && <Link href="/account/api-keys" className="sx-btn sm">API keys</Link>}
          {a.allowed && <Link href="/dashboard" className="sx-btn sm">Open dashboard</Link>}
          <button className="sx-btn sm" onClick={() => signOut({ callbackUrl: "/" })}>Log out</button>
        </div>
      </nav>

      {!a.allowed && d.tenant.buying && <div className="sx-banner ok" role="status" data-testid="buy-banner">👋 Welcome! Choose how to pay below — your shop opens as soon as the payment is confirmed.</div>}
      {!a.allowed && !d.tenant.buying && <div className="sx-banner bad" role="alert">🔒 {a.message}{/kept|safe/.test(a.message) ? "" : " Your data is safe."} Pay below and access returns immediately.</div>}
      {a.allowed && a.state === "grace" && <div className="sx-banner warn" role="alert">⚠️ {a.message}</div>}
      {a.allowed && (a.state === "active" || a.state === "trial") && a.daysLeft !== null && a.daysLeft <= 7 && <div className="sx-banner warn">⏰ {a.message}</div>}
      {note && <div className="sx-banner info" role="status">{note}</div>}
      {err && <div className="sx-banner bad" role="alert">{err}</div>}

      <div className="sx-grid c4" style={{ marginBottom: 22 }}>
        <div className="sx-stat"><div className="l">Status</div><div className="n" style={{ fontSize: 20 }}>{({ trial: d.tenant.is_demo ? "Free demo" : "Free trial", trial_expired: d.tenant.buying ? "Waiting for payment" : d.tenant.is_demo ? "Demo ended" : "Trial ended", active: "Active", grace: "Expired (grace)", expired: "Expired", suspended: "Blocked", cancelled: "Cancelled" } as Record<string, string>)[a.state] ?? a.state}</div></div>
        <div className="sx-stat"><div className="l">Plan</div><div className="n" style={{ fontSize: 20 }}>{d.tenant.plan ?? "—"}</div></div>
        <div className="sx-stat"><div className="l">{d.tenant.status === "trial" ? (d.tenant.is_demo ? "Demo ends" : "Trial ends") : "Paid until"}</div><div className="n" style={{ fontSize: 20 }}>{date(d.tenant.status === "trial" ? d.tenant.trial_ends_at : d.tenant.current_period_end)}</div></div>
        <div className="sx-stat"><div className="l">Days left</div><div className="n" style={{ fontSize: 20 }}>{a.daysLeft === null ? "∞" : Math.max(0, a.daysLeft)}</div></div>
      </div>

      <SupportLine />
      {d.tenant.status === "trial" && <BusinessTypeCard variant="saas" />}
      <div className="sx-card" style={{ marginBottom: 22 }}>
        <h3 style={{ marginBottom: 14 }}>{d.tenant.buying ? "Pay for your plan to open your shop" : d.tenant.status === "trial" ? "Choose a plan to keep your shop" : a.allowed ? "Renew or change plan" : "Renew to unlock your shop"}</h3>
        <div className="sx-seg" style={{ marginBottom: 16 }}>{(Object.keys(CYCLE) as Cycle[]).map((c) => <button key={c} className={cycle === c ? "on" : ""} onClick={() => setCycle(c)}>{CYCLE[c]}</button>)}</div>
        <div className="sx-grid c3" style={{ marginBottom: 18 }}>
          {d.plans.map((p) => {
            const price = cycle === "monthly" ? p.price_monthly : cycle === "semiannual" ? p.price_semiannual : p.price_yearly;
            return (
              <div key={p.plan_code} className="sx-pay" style={{ display: "block", cursor: "pointer", borderColor: plan === p.plan_code ? "var(--brand)" : undefined }} onClick={() => setPlan(p.plan_code)} role="radio" aria-checked={plan === p.plan_code} tabIndex={0} onKeyDown={(e) => (e.key === " " || e.key === "Enter") && setPlan(p.plan_code)}>
                <b>{p.name}</b> <span className="sx-muted sx-small">{p.max_shops === 0 ? "unlimited shops" : `${p.max_shops} shop${p.max_shops > 1 ? "s" : ""}`} · {p.max_users === 0 ? "unlimited staff" : `${p.max_users} staff`}</span>
                <div className="sx-price" style={{ fontSize: 22 }}>{pkr(price)}</div>
              </div>
            );
          })}
        </div>
        <h3 style={{ fontSize: 15, marginBottom: 10 }}>Pay with</h3>
        <div className="sx-grid" style={{ marginBottom: 16 }}>
          {d.gateways.map((g) => (
            <label key={g.id} className={`sx-pay ${gateway === g.id ? "on" : ""}`}><input type="radio" name="gw" checked={gateway === g.id} onChange={() => setGateway(g.id)} /> {g.label}</label>
          ))}
        </div>
        <button className="sx-btn primary" disabled={busy || !plan || !gateway} onClick={pay}>{busy ? "Please wait…" : `Pay ${pkr(amount)}`}</button>
      </div>

      {manual && (
        <div id="transfer-card" className="sx-card" style={{ marginBottom: 22, borderColor: "var(--brand)" }} data-testid="transfer-card">
          <h3>{manual.title} — {pkr(manual.amount)}</h3>
          <p className="sx-small sx-muted" style={{ margin: "4px 0 14px" }}>1. Send <b>{pkr(manual.amount)}</b> to one of these accounts. &nbsp;2. Take a screenshot of the successful payment. &nbsp;3. Upload it below.</p>
          {manual.accounts.length === 0 && <div className="sx-banner warn">Payment accounts have not been added yet. Please contact support.</div>}
          <div className="sx-grid" style={{ marginBottom: 14 }}>
            {manual.accounts.map((ac) => (
              <label key={ac.id} className={`sx-pay ${acct === ac.id ? "on" : ""}`} style={{ display: "block", cursor: "pointer" }} data-testid="pay-account">
                <div className="sx-row" style={{ gap: 8 }}>
                  <input type="radio" name="acct" checked={acct === ac.id} onChange={() => setAcct(ac.id)} />
                  <b>{ac.provider}</b><span className="sx-badge mute">{ac.kind === "bank" ? "Bank" : ac.kind === "easypaisa" ? "Easypaisa" : ac.kind === "jazzcash" ? "JazzCash" : "Other"}</span>
                </div>
                <div className="sx-small" style={{ marginTop: 6, lineHeight: 1.7 }}>
                  <div>Account title: <b>{ac.account_title}</b></div>
                  <div>Account no: <b className="sx-code">{ac.account_number}</b> <CopyBtn text={ac.account_number} /></div>
                  {ac.iban && <div>IBAN: <b className="sx-code">{ac.iban}</b> <CopyBtn text={ac.iban} /></div>}
                  {ac.branch && <div className="sx-muted">{ac.branch}</div>}
                  {ac.instructions && <div className="sx-muted">{ac.instructions}</div>}
                </div>
              </label>
            ))}
          </div>
          <div className="sx-banner info" style={{ marginBottom: 14 }}>Reference for the transfer note: <b className="sx-code">{manual.reference}</b> <CopyBtn text={manual.reference} /></div>
          <div className="sx-field"><label htmlFor="proof">Screenshot of your payment (JPG, PNG or PDF, max 5 MB)</label>
            <input id="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sx-input" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
          <div className="sx-field"><label htmlFor="txn">Transaction ID (optional)</label><input id="txn" className="sx-input" value={txn} onChange={(e) => setTxn(e.target.value)} placeholder="e.g. TID 01234567" /></div>
          <button className="sx-btn primary" disabled={!file || sending} onClick={sendProof}>{sending ? "Sending…" : "Send screenshot for confirmation"}</button>
          <button className="sx-btn" style={{ marginLeft: 8 }} onClick={() => setManual(null)}>Later</button>
        </div>
      )}

      <div className="sx-card" style={{ marginBottom: 22 }}>
        <h3>Your data is yours</h3>
        <p className="sx-muted sx-small" style={{ margin: "6px 0 12px" }}>Download everything — products, customers, sales, purchases, tailor orders, ledgers — as an Excel file at any time, even if your subscription has expired. Passwords are not included.</p>
        <a className="sx-btn" href="/api/backup/export-excel">Download my data (Excel)</a>{" "}
        <a className="sx-btn" href="/api/backup/export">Full backup (JSON)</a>
      </div>

      <h3 style={{ margin: "0 0 10px" }}>Payment history</h3>
      <div className="sx-table-wrap"><table>
        <thead><tr><th>Date</th><th>Reference</th><th>Amount</th><th>Period</th><th>Method</th><th>Status</th></tr></thead>
        <tbody>
          {d.payments.length === 0 && <tr><td colSpan={6} className="sx-muted">No payments yet.</td></tr>}
          {d.payments.map((p) => (
            <tr key={p.reference}><td>{date(p.paid_at || p.created_at)}</td><td><span className="sx-code">{p.reference}</span></td><td>{pkr(p.amount)}</td><td>{CYCLE[p.billing_cycle as Cycle] ?? p.billing_cycle}{p.period_end ? ` → ${date(p.period_end)}` : ""}</td><td>{p.gateway === "manual" ? "Transfer" : p.gateway}</td><td data-testid={`pay-status-${p.reference}`}>
              {p.status === "pending" && p.gateway === "manual"
                ? (p.has_proof
                  ? <span className="sx-badge warn">Waiting for confirmation</span>
                  : <button className="sx-btn sm primary" onClick={() => resumeTransfer(p)}>Upload screenshot</button>)
                : <span className={`sx-badge ${badge(p.status)}`}>{p.status === "rejected" ? "not confirmed" : p.status}</span>}
              {p.status === "paid" && <> <Link href={`/account/billing/receipt/${p.reference}`}>receipt</Link></>}
              {p.status === "rejected" && p.reject_reason && <div className="sx-small" style={{ color: "#b91c1c", marginTop: 4 }}>{p.reject_reason}</div>}
              {p.has_proof && <div className="sx-small"><a href={`/api/billing/proof/${p.reference}`} target="_blank" rel="noreferrer">view screenshot</a></div>}
            </td></tr>
          ))}
        </tbody>
      </table></div>
    </div></div>
  );
}

function SupportLine() {
  const [phone, setPhone] = useState<string | null>(null);
  useEffect(() => { fetch("/api/public/settings").then((r) => r.json()).then((j) => j.success && setPhone(j.data.support_phone)).catch(() => {}); }, []);
  if (!phone) return null;
  const wa = phone.replace(/\D/g, "").replace(/^0/, "92");
  return <p className="sx-small" style={{ margin: "0 0 14px" }}>Need help paying? WhatsApp / call <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer"><b>{phone}</b></a></p>;
}
