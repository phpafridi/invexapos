'use client';
import "../saas.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { signOut } from "next-auth/react";
import { BUSINESS_TYPES, businessType } from "@/lib/businessTypes";

/* ---------- types ---------- */
type Access = { allowed: boolean; state: string; daysLeft: number | null; message: string };
type Tenant = {
  tenant_id: number; tenant_code: string; business_name: string; business_type?: string; owner_name: string | null; owner_email: string; owner_phone: string | null;
  status: string; billing_cycle: string; plan: string | null; auto_block: boolean; tailor_enabled: boolean; fbr_enabled: boolean; instalments_enabled?: boolean; restaurant_enabled?: boolean; is_demo?: boolean; grace_days: number; trial_ends_at: string | null; current_period_end: string | null;
  access: Access; shops: number; users: number; last_payment: { amount: number; paid_at: string; gateway: string } | null; created_at: string;
};
type Summary = { total: number; active: number; trial: number; grace: number; blocked: number; expiring_7d: number; pending_confirmations: number; revenue_this_month: number };
type Payment = { payment_id: number; reference: string; amount: number; gateway: string; status: string; billing_cycle: string; proof_note: string | null; has_proof?: boolean; account_label?: string | null; reject_reason?: string | null; proof_uploaded_at?: string | null; created_at: string; paid_at: string | null; tenant: { business_name: string; owner_email: string; owner_phone: string | null }; plan: { name: string } | null };
type Plan = { plan_code: string; name: string; description: string | null; price_monthly: number; price_semiannual: number; price_yearly: number; max_shops: number; max_users: number; is_active: boolean; sort_order: number; customers: number };

const pkr = (n: number) => `PKR ${Math.round(n).toLocaleString("en-PK")}`;
const date = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const STATE: Record<string, [string, string]> = {
  active: ["Paid", "ok"], trial: ["Trial", "info"], grace: ["Overdue (grace)", "warn"], expired: ["Blocked – unpaid", "bad"],
  trial_expired: ["Blocked – trial over", "bad"], suspended: ["Suspended", "bad"], cancelled: ["Cancelled", "mute"],
};
async function api(url: string, method = "GET", body?: unknown) {
  const r = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  return r.json();
}

/* ---------- page ---------- */
export default function Platform() {
  const [tab, setTab] = useState<"customers" | "payments" | "plans" | "accounts" | "settings" | "security">("customers");
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [pfilter, setPfilter] = useState("pending");
  const [manage, setManage] = useState<Tenant | null>(null);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState("");

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(""), 3500); };
  const loadTenants = useCallback(async () => { const j = await api("/api/platform/tenants"); if (j.success) { setTenants(j.data); setSummary(j.summary); } }, []);
  const loadPayments = useCallback(async () => { const j = await api(`/api/platform/payments${pfilter === "all" ? "" : `?status=${pfilter}`}`); if (j.success) setPayments(j.data); }, [pfilter]);
  const loadPlans = useCallback(async () => { const j = await api("/api/platform/plans"); if (j.success) setPlans(j.data); }, []);
  useEffect(() => { loadTenants(); loadPlans(); }, [loadTenants, loadPlans]);
  useEffect(() => { if (tab === "payments") loadPayments(); }, [tab, loadPayments]);

  const shown = useMemo(() => tenants.filter((t) => {
    const s = t.access.state;
    if (filter === "paid" && s !== "active") return false;
    if (filter === "overdue" && s !== "grace") return false;
    if (filter === "blocked" && t.access.allowed) return false;
    if (filter === "trial" && s !== "trial") return false;
    if (filter === "expiring" && !(t.access.allowed && t.access.daysLeft !== null && t.access.daysLeft <= 7 && s !== "grace")) return false;
    const n = q.trim().toLowerCase();
    return !n || [t.business_name, t.owner_email, t.owner_phone, t.tenant_code].some((v) => (v || "").toLowerCase().includes(n));
  }), [tenants, filter, q]);

  const refreshAll = () => { loadTenants(); loadPayments(); loadPlans(); };

  return (
    <div className="sx"><div className="sx-wrap" style={{ paddingBottom: 60 }}>
      <nav className="sx-nav">
        <span className="sx-logo">Invex<b>a</b> <span className="sx-badge info" style={{ marginLeft: 6 }}>Platform admin</span></span>
        <button className="sx-btn sm" onClick={() => signOut({ callbackUrl: "/" })}>Log out</button>
      </nav>
      {toast && <div className="sx-banner ok" role="status">{toast}</div>}

      {summary && (
        <div className="sx-grid c4">
          <Stat n={summary.total} l="Customers" /><Stat n={summary.active} l="Paid & active" /><Stat n={summary.trial} l="On free trial" />
          <Stat n={summary.grace} l="Overdue (grace period)" warn={summary.grace > 0} /><Stat n={summary.blocked} l="Blocked" warn={summary.blocked > 0} />
          <Stat n={summary.expiring_7d} l="Expiring in 7 days" /><Stat n={summary.pending_confirmations} l="Transfers to confirm" warn={summary.pending_confirmations > 0} />
          <Stat n={pkr(summary.revenue_this_month)} l="Collected this month" />
        </div>
      )}

      <div className="sx-tabs" role="tablist">
        {(["customers", "payments", "plans", "accounts", "security", "settings"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} data-testid={`tab-${t}`} className={`sx-tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>{t === "customers" ? "Customers" : t === "payments" ? `Payments${summary?.pending_confirmations ? ` (${summary.pending_confirmations})` : ""}` : t === "plans" ? "Plans & prices" : t === "accounts" ? "Bank accounts" : t === "security" ? "Security" : "Settings"}</button>)}
      </div>

      {tab === "customers" && (<>
        <div className="sx-row sx-between" style={{ marginBottom: 12 }}>
          <div className="sx-row">
            <input className="sx-input" style={{ width: 240 }} placeholder="Search name, email, phone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search customers" />
            <select className="sx-input" style={{ width: 190 }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter">
              <option value="all">All customers</option><option value="paid">Paid</option><option value="overdue">Overdue (grace)</option><option value="blocked">Blocked</option><option value="trial">On trial</option><option value="expiring">Expiring in 7 days</option>
            </select>
          </div>
          <button className="sx-btn primary" onClick={() => setAdding(true)}>+ Add customer</button>
        </div>
        <div className="sx-table-wrap"><table>
          <thead><tr><th>Customer</th><th>Plan</th><th>Status</th><th>Access until</th><th>Last payment</th><th>Shops / users</th><th></th></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={7} className="sx-muted">No customers match.</td></tr>}
            {shown.map((t) => {
              const [label, tone] = STATE[t.access.state] ?? [t.status, "mute"];
              const end = t.status === "trial" ? t.trial_ends_at : t.current_period_end;
              return (
                <tr key={t.tenant_id}>
                  <td><b>{t.business_name}</b> <span className="sx-small" title={businessType(t.business_type).label}>{businessType(t.business_type).emoji}</span><div className="sx-small sx-muted">{t.owner_email}{t.owner_phone ? ` · ${t.owner_phone}` : ""}</div></td>
                  <td>{t.plan ?? "—"}<div className="sx-small sx-muted">{t.billing_cycle}</div></td>
                  <td><span className={`sx-badge ${tone}`}>{label}</span>{t.is_demo && t.status === "trial" && <span className="sx-badge mute" style={{ marginLeft: 4 }}>demo</span>}{!t.auto_block && <div className="sx-small sx-muted">auto-block off</div>}</td>
                  <td>{date(end)}<div className="sx-small sx-muted">{t.access.daysLeft === null ? "no expiry" : t.access.daysLeft >= 0 ? `${t.access.daysLeft} day(s) left` : `${-t.access.daysLeft} day(s) ago`}</div></td>
                  <td>{t.last_payment ? <>{pkr(t.last_payment.amount)}<div className="sx-small sx-muted">{date(t.last_payment.paid_at)} · {t.last_payment.gateway}</div></> : <span className="sx-muted">none</span>}</td>
                  <td>{t.shops} / {t.users}</td>
                  <td><button className="sx-btn sm" onClick={() => setManage(t)}>Manage</button></td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </>)}

      {tab === "payments" && (<>
        <div className="sx-row" style={{ marginBottom: 12 }}>
          <select className="sx-input" style={{ width: 200 }} value={pfilter} onChange={(e) => setPfilter(e.target.value)} aria-label="Payment status">
            <option value="pending">Pending (to confirm)</option><option value="paid">Paid</option><option value="failed">Failed</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option><option value="all">All</option>
          </select>
          <button className="sx-btn" onClick={loadPayments}>Refresh</button>
        </div>
        <div className="sx-table-wrap"><table>
          <thead><tr><th>Date</th><th>Customer</th><th>Reference</th><th>Amount</th><th>Method</th><th>Proof</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {payments.length === 0 && <tr><td colSpan={8} className="sx-muted">Nothing here.</td></tr>}
            {payments.map((p) => (
              <tr key={p.payment_id}>
                <td>{date(p.paid_at || p.created_at)}</td>
                <td><b>{p.tenant.business_name}</b><div className="sx-small sx-muted">{p.tenant.owner_phone || p.tenant.owner_email}</div></td>
                <td><span className="sx-code">{p.reference}</span></td>
                <td>{pkr(p.amount)}<div className="sx-small sx-muted">{p.plan?.name} · {p.billing_cycle}</div></td>
                <td>{p.gateway === "manual" ? "Transfer" : p.gateway}{p.account_label && <div className="sx-small sx-muted">to {p.account_label}</div>}</td>
                <td>{p.has_proof ? <a className="sx-btn sm" href={`/api/billing/proof/${p.reference}`} target="_blank" rel="noreferrer" data-testid="view-proof">View screenshot</a> : <span className="sx-muted sx-small">{p.gateway === "manual" && p.status === "pending" ? "not sent yet" : "—"}</span>}
                  {p.proof_note && <div className="sx-small">Txn: {p.proof_note}</div>}</td>
                <td><span className={`sx-badge ${p.status === "paid" ? "ok" : p.status === "pending" ? "warn" : "bad"}`}>{p.status === "pending" && p.has_proof ? "to check" : p.status}</span>{p.reject_reason && <div className="sx-small sx-muted">{p.reject_reason}</div>}</td>
                <td>{p.status === "pending" && <div className="sx-row">
                  <button className="sx-btn sm primary" onClick={async () => { if (!confirm(`Confirm ${pkr(p.amount)} received from ${p.tenant.business_name}? This activates their account.`)) return; const j = await api("/api/platform/payments", "POST", { action: "confirm", reference: p.reference, txn_id: p.proof_note }); flash(j.success ? (j.emailed ? "Payment confirmed — account activated and the customer was emailed" : "Payment confirmed — account activated (email not sent: mail is not set up)") : j.error); refreshAll(); }}>Confirm</button>
                  <button className="sx-btn sm danger" onClick={async () => { const reason = prompt("Why are you rejecting this payment? The customer will receive this in an email.", "Payment not received in our account"); if (!reason) return; const j = await api("/api/platform/payments", "POST", { action: "reject", reference: p.reference, reason }); flash(j.success ? (j.emailed ? "Rejected — the customer was emailed the reason" : "Rejected") : j.error); refreshAll(); }}>Reject</button>
                </div>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </>)}

      {tab === "accounts" && <PayAccounts flash={flash} />}
      {tab === "settings" && <PlatformSettings flash={flash} />}
      {tab === "security" && <SecurityTab flash={flash} />}

      {tab === "plans" && <Plans plans={plans} onSaved={() => { loadPlans(); flash("Plan saved — applies to future invoices"); }} />}

      {manage && <Manage t={manage} plans={plans} onClose={() => setManage(null)} onDone={(m) => { flash(m); setManage(null); refreshAll(); }} />}
      {adding && <AddCustomer plans={plans} onClose={() => setAdding(false)} onDone={() => { setAdding(false); flash("Customer created"); refreshAll(); }} />}
    </div></div>
  );
}

function Stat({ n, l, warn }: { n: number | string; l: string; warn?: boolean }) {
  return <div className="sx-stat"><div className="n" style={warn ? { color: "var(--warn)" } : undefined}>{n}</div><div className="l">{l}</div></div>;
}
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  return <div className="sx-modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="sx-modal" role="dialog" aria-modal="true" aria-label={title}>
    <div className="sx-row sx-between" style={{ marginBottom: 14 }}><h3 style={{ fontSize: 19 }}>{title}</h3><button className="sx-btn sm" onClick={onClose} aria-label="Close">✕</button></div>{children}
  </div></div>;
}

/* ---------- manage a customer ---------- */
function Manage({ t, plans, onClose, onDone }: { t: Tenant; plans: Plan[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [err, setErr] = useState("");
  const [pay, setPay] = useState({ plan_code: plans.find((p) => p.plan_code && p.name === t.plan)?.plan_code || plans[0]?.plan_code || "", cycle: "monthly", channel: "cash", txn_id: "" });
  const [ext, setExt] = useState({ n: 7, unit: "days" });
  // the exact end date, editable (fixes a wrong extension in one step)
  const [endDate, setEndDate] = useState(() => { const e = t.status === "trial" ? t.trial_ends_at : t.current_period_end; return e ? new Date(e).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" }) : ""; });
  const [reason, setReason] = useState("");
  const [grace, setGrace] = useState(t.grace_days);
  const [detail, setDetail] = useState<{ events: { event_id: number; type: string; message: string; actor: string; created_at: string }[]; admin_notes: string | null; shops?: { shop_id: number; is_head_office: boolean; login_slug: string | null; shop_name: string }[] } | null>(null);
  const [notes, setNotes] = useState("");
  useEffect(() => { api(`/api/platform/tenants/${t.tenant_id}`).then((j) => { if (j.success) { setDetail(j.data); setNotes(j.data.admin_notes || ""); } }); }, [t.tenant_id]);

  const patch = async (body: object, ok: string) => { setErr(""); const j = await api(`/api/platform/tenants/${t.tenant_id}`, "PATCH", body); j.success ? onDone(ok) : setErr(j.error || "Failed"); };
  const [label, tone] = STATE[t.access.state] ?? [t.status, "mute"];

  return (
    <Modal title={t.business_name} onClose={onClose}>
      <div className="sx-row" style={{ marginBottom: 6 }}><span className={`sx-badge ${tone}`}>{label}</span><span className="sx-muted sx-small">{t.owner_email}{t.owner_phone ? ` · ${t.owner_phone}` : ""}</span></div>
      <p className="sx-muted sx-small" style={{ marginBottom: 14 }}>{t.access.message}</p>
      {err && <div className="sx-banner bad" role="alert">{err}</div>}

      <Section title="Record a payment you received">
        <div className="sx-row">
          <select className="sx-input" style={{ width: 140 }} value={pay.plan_code} onChange={(e) => setPay({ ...pay, plan_code: e.target.value })} aria-label="Plan">{plans.map((p) => <option key={p.plan_code} value={p.plan_code}>{p.name}</option>)}</select>
          <select className="sx-input" style={{ width: 130 }} value={pay.cycle} onChange={(e) => setPay({ ...pay, cycle: e.target.value })} aria-label="Period"><option value="monthly">Monthly</option><option value="semiannual">6 months</option><option value="yearly">Yearly</option></select>
          <select className="sx-input" style={{ width: 130 }} value={pay.channel} onChange={(e) => setPay({ ...pay, channel: e.target.value })} aria-label="Channel"><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="manual">Easypaisa/JazzCash</option></select>
        </div>
        <div className="sx-row" style={{ marginTop: 8 }}>
          <input className="sx-input" style={{ flex: 1 }} placeholder="Transaction ID / note (optional)" value={pay.txn_id} onChange={(e) => setPay({ ...pay, txn_id: e.target.value })} />
          <button className="sx-btn primary" onClick={async () => { setErr(""); const j = await api("/api/platform/record-payment", "POST", { tenant_id: t.tenant_id, ...pay }); j.success ? onDone("Payment recorded — account active") : setErr(j.error || "Failed"); }}>Mark as paid</button>
        </div>
      </Section>

      <Section title="Access">
        <div className="sx-row">
          <input className="sx-input" type="number" min={1} style={{ width: 80 }} value={ext.n} onChange={(e) => setExt({ ...ext, n: Math.abs(Number(e.target.value)) })} aria-label="Amount" />
          <select className="sx-input" style={{ width: 110 }} value={ext.unit} onChange={(e) => setExt({ ...ext, unit: e.target.value })} aria-label="Unit"><option value="days">days</option><option value="months">months</option></select>
          <button className="sx-btn" onClick={() => patch({ action: "extend", [ext.unit]: ext.n }, "Access extended")}>+ Add</button>
          <button className="sx-btn" onClick={() => { if (confirm(`Take ${ext.n} ${ext.unit} away from this customer's access?`)) patch({ action: "extend", [ext.unit]: -ext.n }, "Access shortened"); }}>− Remove</button>
        </div>
        <div className="sx-row" style={{ marginTop: 8 }}>
          <span className="sx-small sx-muted">Access ends</span>
          <input className="sx-input" type="date" style={{ width: 170 }} value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-label="Access end date" />
          <button className="sx-btn" disabled={!endDate} onClick={() => patch({ action: "set_end_date", date: endDate }, "End date saved")}>Set date</button>
        </div>
        <div className="sx-row" style={{ marginTop: 8 }}>
          {t.status === "suspended"
            ? <button className="sx-btn primary" onClick={() => patch({ action: "reactivate" }, "Account reactivated")}>Unblock account</button>
            : <><input className="sx-input" style={{ flex: 1 }} placeholder="Reason (shown in history)" value={reason} onChange={(e) => setReason(e.target.value)} /><button className="sx-btn danger" onClick={() => patch({ action: "suspend", reason }, "Account blocked")}>Block now</button></>}
        </div>
      </Section>

      <Section title="Plan & rules">
        <div className="sx-row">
          <select className="sx-input" style={{ width: 160 }} value={plans.find((p) => p.name === t.plan)?.plan_code ?? ""} onChange={(e) => patch({ action: "set_plan", plan_code: e.target.value }, "Plan changed")} aria-label="Change plan"><option value="" disabled>Change plan…</option>{plans.map((p) => <option key={p.plan_code} value={p.plan_code}>{p.name}</option>)}</select>
          <label className="sx-row sx-small"><input type="checkbox" checked={t.tailor_enabled} onChange={(e) => patch({ action: "update", tailor_enabled: e.target.checked }, e.target.checked ? "Tailor module enabled" : "Tailor module disabled")} /> Tailor module</label>
          <span className="sx-row sx-small"><button className="sx-btn sm" data-testid="logout-all" onClick={() => confirm(`Log out every user of ${t.business_name}?`) && patch({ action: "update", logout_all: true }, "All their users are being logged out")}>Log out all users</button>
            <button className="sx-btn sm" onClick={() => confirm("Turn off the owner's two-step login (they lost their phone)? They should turn it on again after logging in.") && patch({ action: "update", reset_owner_2fa: true }, "Owner's two-step login reset")}>Reset owner 2-step login</button></span>
          <label className="sx-row sx-small">Business <select className="sx-input" style={{ width: "auto", padding: "2px 6px" }} data-testid="manage-btype" value={t.business_type || "general"} onChange={(e) => patch({ action: "update", business_type: e.target.value }, "Business type changed")}>{BUSINESS_TYPES.map((b) => <option key={b.key} value={b.key}>{b.emoji} {b.label}</option>)}</select></label>
          <label className="sx-row sx-small"><input type="checkbox" data-testid="restaurant-switch" checked={Boolean(t.restaurant_enabled)} onChange={(e) => patch({ action: "update", restaurant_enabled: e.target.checked }, e.target.checked ? "Restaurant enabled" : "Restaurant disabled")} /> Restaurant</label>
          <label className="sx-row sx-small"><input type="checkbox" checked={Boolean(t.instalments_enabled)} onChange={(e) => patch({ action: "update", instalments_enabled: e.target.checked }, e.target.checked ? "Instalments enabled" : "Instalments disabled")} /> Instalments</label>
          <label className="sx-row sx-small"><input type="checkbox" checked={t.fbr_enabled} onChange={(e) => patch({ action: "update", fbr_enabled: e.target.checked }, e.target.checked ? "FBR integration enabled" : "FBR integration disabled")} /> FBR (tax POS)</label>
          <label className="sx-row sx-small"><input type="checkbox" checked={t.auto_block} onChange={(e) => patch({ action: "update", auto_block: e.target.checked }, "Saved")} /> Auto-block when overdue</label>
        </div>
        <div className="sx-row" style={{ marginTop: 8 }}>
          <span className="sx-small sx-muted">Grace days after expiry</span>
          <input className="sx-input" type="number" min={0} max={60} style={{ width: 80 }} value={grace} onChange={(e) => setGrace(Number(e.target.value))} aria-label="Grace days" />
          <button className="sx-btn sm" onClick={() => patch({ action: "update", grace_days: grace }, "Saved")}>Save</button>
        </div>
        <textarea className="sx-input" style={{ marginTop: 8 }} rows={2} placeholder="Private notes about this customer" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (detail?.admin_notes || "") && patch({ action: "update", admin_notes: notes }, "Notes saved")} />
      </Section>

      {detail?.shops && detail.shops.length > 0 && !detail.shops.some((s) => s.is_head_office) && (
        <Section title="Shops">
          <p className="sx-small sx-muted" style={{ marginBottom: 8 }}>This customer has a single shop and no Head Office. To give them several shops, convert the account: a Head Office is added above their shop, and the owner logs into it. Their shop, data and staff stay as they are, but the owner will need a shop-admin login for it (Employee Management).</p>
          <button className="sx-btn sm" onClick={async () => {
            if (!window.confirm(`Convert ${t.business_name} to multi-shop? Do this together with a Business/Pro plan.`)) return;
            setErr(""); const j = await api(`/api/platform/tenants/${t.tenant_id}`, "PATCH", { action: "convert_to_multi_shop" });
            j.success ? onDone(`Head Office created: /login/${j.data.login_slug}. Tell the owner to create a login for their existing shop (/login/${j.data.previous_shop?.login_slug ?? ""}).`) : setErr(j.error || "Failed");
          }}>Convert to multi-shop…</button>
        </Section>
      )}

      <Section title="Data">
        <div className="sx-row">
          <a className="sx-btn sm" href={`/api/backup/export-excel?tenant_id=${t.tenant_id}`}>Excel export</a>
          <a className="sx-btn sm" href={`/api/backup/export?tenant_id=${t.tenant_id}`}>JSON backup</a>
          <label className="sx-btn sm danger" style={{ cursor: "pointer" }}>Restore from JSON…
            <input type="file" accept="application/json" style={{ display: "none" }} onChange={async (e) => {
              const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
              const word = `RESTORE ${t.tenant_code}`;
              if (window.prompt(`This REPLACES all of ${t.business_name}'s data with the file. Type ${word} to continue.`) !== word) return;
              setErr("");
              try { const body = JSON.parse(await file.text()); body.confirm = word; const j = await api(`/api/platform/tenants/${t.tenant_id}/restore`, "POST", body); j.success ? onDone(`Restored ${j.data.inserted} rows`) : setErr(j.error || "Restore failed"); }
              catch { setErr("That file is not a valid backup."); }
            }} />
          </label>
        </div>
      </Section>

      <Section title="History">
        <div style={{ maxHeight: 180, overflow: "auto" }} className="sx-small">
          {(detail?.events ?? []).map((e) => <div key={e.event_id} style={{ padding: "5px 0", borderBottom: "1px solid var(--line)" }}><span className="sx-muted">{date(e.created_at)}</span> · <b>{e.type.replace("_", " ")}</b> — {e.message} <span className="sx-muted">({e.actor})</span></div>)}
          {detail && detail.events.length === 0 && <span className="sx-muted">No history yet.</span>}
        </div>
      </Section>
    </Modal>
  );
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div style={{ marginTop: 16 }}><div className="sx-small sx-muted" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 8 }}>{title}</div>{children}</div>;
}

/* ---------- add customer ---------- */
function AddCustomer({ plans, onClose, onDone }: { plans: Plan[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ business_name: "", owner_name: "", owner_email: "", owner_phone: "", password: "", plan_code: plans[0]?.plan_code || "starter", business_type: "general", trial_days: 14, tailor_enabled: false, fbr_enabled: false, instalments_enabled: false, restaurant_enabled: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Add customer" onClose={onClose}>
      {err && <div className="sx-banner bad" role="alert">{err}</div>}
      <div className="sx-field"><label htmlFor="a1">Business name</label><input id="a1" className="sx-input" value={f.business_name} onChange={set("business_name")} /></div>
      <div className="sx-row"><div className="sx-field" style={{ flex: 1 }}><label htmlFor="a2">Owner name</label><input id="a2" className="sx-input" value={f.owner_name} onChange={set("owner_name")} /></div><div className="sx-field" style={{ flex: 1 }}><label htmlFor="a3">Mobile</label><input id="a3" className="sx-input" value={f.owner_phone} onChange={set("owner_phone")} /></div></div>
      <div className="sx-field"><label htmlFor="a4">Owner email (their login)</label><input id="a4" type="email" className="sx-input" value={f.owner_email} onChange={set("owner_email")} /></div>
      <div className="sx-field"><label htmlFor="a5">Starting password (min 8)</label><input id="a5" type="text" className="sx-input" value={f.password} onChange={set("password")} /></div>
      <div className="sx-field"><label htmlFor="a5b">Type of business</label><select id="a5b" className="sx-input" data-testid="add-btype" value={f.business_type} onChange={(e) => setF({ ...f, business_type: e.target.value })}>{BUSINESS_TYPES.map((b) => <option key={b.key} value={b.key}>{b.emoji} {b.label}</option>)}</select></div>
      <div className="sx-row"><div className="sx-field" style={{ flex: 1 }}><label htmlFor="a6">Plan</label><select id="a6" className="sx-input" value={f.plan_code} onChange={set("plan_code")}>{plans.map((p) => <option key={p.plan_code} value={p.plan_code}>{p.name}</option>)}</select></div><div className="sx-field" style={{ flex: 1 }}><label htmlFor="a7">Trial days</label><input id="a7" type="number" min={0} className="sx-input" value={f.trial_days} onChange={set("trial_days")} /></div></div>
      <label className="sx-row sx-small" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.tailor_enabled} onChange={(e) => setF({ ...f, tailor_enabled: e.target.checked })} /> Enable Tailor module</label>
      <label className="sx-row sx-small" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.fbr_enabled} onChange={(e) => setF({ ...f, fbr_enabled: e.target.checked })} /> Enable FBR integration (Pakistan tax POS)</label>
      <label className="sx-row sx-small" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.restaurant_enabled} onChange={(e) => setF({ ...f, restaurant_enabled: e.target.checked })} /> Enable Restaurant (tables, KOT, waiter app, recipes, expenses)</label>
      <label className="sx-row sx-small" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.instalments_enabled} onChange={(e) => setF({ ...f, instalments_enabled: e.target.checked })} /> Enable Instalments (qist sales)</label>
      <button className="sx-btn primary" disabled={busy} onClick={async () => { setBusy(true); setErr(""); const j = await api("/api/platform/tenants", "POST", f); setBusy(false); j.success ? onDone() : setErr(j.error || "Failed"); }}>Create customer</button>
    </Modal>
  );
}

/* ---------- plans ---------- */
function Plans({ plans, onSaved }: { plans: Plan[]; onSaved: () => void }) {
  const [edit, setEdit] = useState<Plan | null>(null);
  const blank: Plan = { plan_code: "", name: "", description: "", price_monthly: 0, price_semiannual: 0, price_yearly: 0, max_shops: 1, max_users: 5, is_active: true, sort_order: plans.length + 1, customers: 0 };
  return (<>
    <div className="sx-row sx-between" style={{ marginBottom: 12 }}><p className="sx-muted sx-small">Changing a price only affects future invoices. Existing paid periods are never changed. <b>Shops</b> = how many branches a customer may run (each with its own stock, staff and login); <b>Staff</b> = how many logins. Use 0 for unlimited.</p><button className="sx-btn primary" onClick={() => setEdit(blank)}>+ New plan</button></div>
    <div className="sx-table-wrap"><table>
      <thead><tr><th>Plan</th><th>Monthly</th><th>6 months</th><th>Yearly</th><th>Shops</th><th>Staff</th><th>Customers</th><th></th></tr></thead>
      <tbody>{plans.map((p) => <tr key={p.plan_code}><td><b>{p.name}</b> {!p.is_active && <span className="sx-badge mute">hidden</span>}<div className="sx-small sx-muted">{p.plan_code}</div></td><td>{pkr(p.price_monthly)}</td><td>{pkr(p.price_semiannual)}</td><td>{pkr(p.price_yearly)}</td><td>{p.max_shops || "∞"}</td><td>{p.max_users || "∞"}</td><td>{p.customers}</td><td><button className="sx-btn sm" onClick={() => setEdit(p)}>Edit</button></td></tr>)}</tbody>
    </table></div>
    {edit && <PlanForm plan={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onSaved(); }} />}
  </>);
}
function PlanForm({ plan, onClose, onSaved }: { plan: Plan; onClose: () => void; onSaved: () => void }) {
  const [p, setP] = useState(plan); const [err, setErr] = useState("");
  const num = (k: keyof Plan) => (e: React.ChangeEvent<HTMLInputElement>) => setP({ ...p, [k]: Number(e.target.value) });
  const isNew = !plan.plan_code;
  return (
    <Modal title={isNew ? "New plan" : `Edit ${plan.name}`} onClose={onClose}>
      {err && <div className="sx-banner bad" role="alert">{err}</div>}
      <div className="sx-row"><div className="sx-field" style={{ flex: 1 }}><label htmlFor="p1">Code</label><input id="p1" className="sx-input" disabled={!isNew} value={p.plan_code} onChange={(e) => setP({ ...p, plan_code: e.target.value })} /></div><div className="sx-field" style={{ flex: 2 }}><label htmlFor="p2">Name</label><input id="p2" className="sx-input" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></div></div>
      <div className="sx-field"><label htmlFor="p3">Description</label><input id="p3" className="sx-input" value={p.description || ""} onChange={(e) => setP({ ...p, description: e.target.value })} /></div>
      <div className="sx-row">{([["price_monthly", "Monthly PKR"], ["price_semiannual", "6 months PKR"], ["price_yearly", "Yearly PKR"]] as const).map(([k, l]) => <div className="sx-field" style={{ flex: 1 }} key={k}><label htmlFor={k}>{l}</label><input id={k} type="number" min={0} className="sx-input" value={p[k]} onChange={num(k)} /></div>)}</div>
      <div className="sx-row"><div className="sx-field" style={{ flex: 1 }}><label htmlFor="p4" title="How many branches/outlets this customer may run, each with its own stock, staff and login page. Head Office is not counted.">Shops / branches (0 = ∞)</label><input id="p4" type="number" min={0} className="sx-input" value={p.max_shops} onChange={num("max_shops")} /></div><div className="sx-field" style={{ flex: 1 }}><label htmlFor="p5">Max staff (0 = ∞)</label><input id="p5" type="number" min={0} className="sx-input" value={p.max_users} onChange={num("max_users")} /></div></div>
      <label className="sx-row sx-small" style={{ marginBottom: 14 }}><input type="checkbox" checked={p.is_active} onChange={(e) => setP({ ...p, is_active: e.target.checked })} /> Available to customers</label>
      <div className="sx-row sx-between">
        <button className="sx-btn primary" onClick={async () => { const j = await api("/api/platform/plans", "POST", p); j.success ? onSaved() : setErr(j.error || "Failed"); }}>Save plan</button>
        {!isNew && <button className="sx-btn danger" onClick={async () => { if (!confirm(`Delete the plan "${plan.name}"? This cannot be undone.`)) return; const j = await api(`/api/platform/plans?code=${encodeURIComponent(plan.plan_code)}`, "DELETE"); j.success ? onSaved() : setErr(j.error || "Failed"); }}>Delete plan</button>}
      </div>
    </Modal>
  );
}

/* ---------- your bank / wallet accounts for transfers ---------- */
type PayAcc = { payment_account_id?: number; kind: string; provider: string; account_title: string; account_number: string; iban: string | null; branch: string | null; instructions: string | null; is_active: boolean; sort_order: number };
function PayAccounts({ flash }: { flash: (m: string) => void }) {
  const [rows, setRows] = useState<PayAcc[]>([]);
  const [edit, setEdit] = useState<PayAcc | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => { const j = await api("/api/platform/payment-accounts"); if (j.success) setRows(j.data); }, []);
  useEffect(() => { load(); }, [load]);
  const blank: PayAcc = { kind: "bank", provider: "", account_title: "", account_number: "", iban: "", branch: "", instructions: "", is_active: true, sort_order: rows.length + 1 };
  const set = (k: keyof PayAcc) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => edit && setEdit({ ...edit, [k]: e.target.value });
  return (<>
    <div className="sx-row sx-between" style={{ marginBottom: 12 }}>
      <p className="sx-muted sx-small">Customers who choose <b>Bank transfer / Easypaisa / JazzCash</b> see these accounts, pay, and upload a screenshot. You check it in <b>Payments</b> and confirm — they get an email.</p>
      <button className="sx-btn primary" onClick={() => { setErr(""); setEdit(blank); }}>+ Add account</button>
    </div>
    <div className="sx-table-wrap"><table>
      <thead><tr><th>Type</th><th>Bank / service</th><th>Account title</th><th>Account no.</th><th>IBAN</th><th>Shown</th><th></th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={7} className="sx-muted">No accounts yet — add your bank account so customers can pay you.</td></tr>}
        {rows.map((r) => <tr key={r.payment_account_id}>
          <td>{r.kind}</td><td><b>{r.provider}</b>{r.branch && <div className="sx-small sx-muted">{r.branch}</div>}</td><td>{r.account_title}</td><td className="sx-code">{r.account_number}</td><td className="sx-code">{r.iban || "—"}</td>
          <td>{r.is_active ? <span className="sx-badge ok">yes</span> : <span className="sx-badge mute">hidden</span>}</td>
          <td className="sx-row"><button className="sx-btn sm" onClick={() => { setErr(""); setEdit({ ...r, iban: r.iban || "", branch: r.branch || "", instructions: r.instructions || "" }); }}>Edit</button>
            <button className="sx-btn sm danger" onClick={async () => { if (!confirm(`Remove ${r.provider} ${r.account_number}?`)) return; const j = await api(`/api/platform/payment-accounts?id=${r.payment_account_id}`, "DELETE"); j.success ? (flash("Account removed"), load()) : flash(j.error); }}>Remove</button></td>
        </tr>)}
      </tbody>
    </table></div>
    {edit && <Modal title={edit.payment_account_id ? "Edit account" : "Add account"} onClose={() => setEdit(null)}>
      {err && <div className="sx-banner bad" role="alert">{err}</div>}
      <div className="sx-row">
        <div className="sx-field" style={{ flex: 1 }}><label htmlFor="pa1">Type</label><select id="pa1" className="sx-input" value={edit.kind} onChange={set("kind")}><option value="bank">Bank account</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="other">Other</option></select></div>
        <div className="sx-field" style={{ flex: 2 }}><label htmlFor="pa2">Bank / service name</label><input id="pa2" className="sx-input" placeholder="e.g. Meezan Bank" value={edit.provider} onChange={set("provider")} /></div>
      </div>
      <div className="sx-field"><label htmlFor="pa3">Account title (name on the account)</label><input id="pa3" className="sx-input" value={edit.account_title} onChange={set("account_title")} /></div>
      <div className="sx-row">
        <div className="sx-field" style={{ flex: 1 }}><label htmlFor="pa4">{edit.kind === "bank" ? "Account number" : "Mobile / wallet number"}</label><input id="pa4" className="sx-input" value={edit.account_number} onChange={set("account_number")} /></div>
        {edit.kind === "bank" && <div className="sx-field" style={{ flex: 1 }}><label htmlFor="pa5">IBAN (optional)</label><input id="pa5" className="sx-input" placeholder="PK36SCBL0000001123456702" value={edit.iban || ""} onChange={set("iban")} /></div>}
      </div>
      {edit.kind === "bank" && <div className="sx-field"><label htmlFor="pa6">Branch (optional)</label><input id="pa6" className="sx-input" value={edit.branch || ""} onChange={set("branch")} /></div>}
      <div className="sx-field"><label htmlFor="pa7">Note for customers (optional)</label><input id="pa7" className="sx-input" placeholder="e.g. Use Raast or IBFT; write your reference in the note" value={edit.instructions || ""} onChange={set("instructions")} /></div>
      <label className="sx-row sx-small" style={{ marginBottom: 12 }}><input type="checkbox" checked={edit.is_active} onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })} /> Show this account to customers</label>
      <button className="sx-btn primary" onClick={async () => { const j = await api("/api/platform/payment-accounts", "POST", { ...edit, id: edit.payment_account_id }); if (j.success) { setEdit(null); flash("Account saved"); load(); } else setErr(j.error || "Failed"); }}>Save account</button>
    </Modal>}
  </>);
}

type SettingRow = { key: string; group: string; label: string; help?: string; secret?: boolean; type?: string; options?: { value: string; label: string }[]; placeholder?: string; value: string; isSet: boolean; masked: string; source: "portal" | "env" | "none" };

function PlatformSettings({ flash }: { flash: (m: string) => void }) {
  const [rows, setRows] = useState<SettingRow[]>([]);
  const [server, setServer] = useState<{ key: string; value: string }[]>([]);
  const [login, setLogin] = useState("");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState("");
  const load = useCallback(async () => {
    const j = await api("/api/platform/settings");
    if (j.success) { setRows(j.data.settings); setServer(j.data.server); setLogin(j.data.platform_login); setVals(Object.fromEntries(j.data.settings.map((r: SettingRow) => [r.key, r.secret ? "" : r.source === "portal" ? r.value : ""]))); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const groups = Array.from(new Set(rows.map((r) => r.group)));
  const save = async (keys: string[]) => {
    setErr(""); setBusy(true);
    const values = Object.fromEntries(keys.map((k) => [k, vals[k] ?? ""]));
    const slugChanging = keys.includes("PLATFORM_LOGIN_SLUG") && vals.PLATFORM_LOGIN_SLUG && `/login/${vals.PLATFORM_LOGIN_SLUG}` !== login;
    if (slugChanging && !confirm(`Your login address becomes /login/${vals.PLATFORM_LOGIN_SLUG}. The old one (${login}) stops working right away. Continue?`)) { setBusy(false); return; }
    const j = await api("/api/platform/settings", "PATCH", { values });
    setBusy(false);
    if (j.success) { flash(slugChanging ? `Saved. Your login address is now ${j.data.platform_login}` : "Settings saved"); load(); } else setErr(j.error || "Failed");
  };
  const clear = async (key: string) => { const j = await api("/api/platform/settings", "PATCH", { values: {}, clear: [key] }); j.success ? (flash("Removed — using .env value"), load()) : setErr(j.error); };
  return (<>
    <p className="sx-muted sx-small">Everything from the server&apos;s <code>.env</code> file can be set here. A value saved here is used instead of <code>.env</code>; leave a box empty to use <code>.env</code>. Passwords and keys are stored encrypted and never shown again.</p>
    {err && <div className="sx-banner bad" role="alert">{err}</div>}
    <div className="sx-card" style={{ marginBottom: 14 }}><b>Your login address:</b> <span className="sx-code" data-testid="platform-login">{login}</span></div>
    {groups.map((g) => {
      const items = rows.filter((r) => r.group === g);
      return (
        <div key={g} className="sx-card" style={{ marginBottom: 14 }} data-testid={`settings-${g}`}>
          <div className="sx-row sx-between"><h3 style={{ margin: "0 0 8px" }}>{g}</h3><button className="sx-btn primary sm" disabled={busy} onClick={() => save(items.map((i) => i.key))} data-testid={`save-${g}`}>Save {g}</button></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(260px,1fr))", gap: 10 }}>
            {items.map((r) => (
              <div className="sx-field" key={r.key} style={{ marginBottom: 0 }}>
                <label htmlFor={`st-${r.key}`}>{r.label} <span className={`sx-badge ${r.source === "portal" ? "ok" : r.source === "env" ? "mute" : "warn"}`} style={{ fontSize: 10 }}>{r.source === "portal" ? "set here" : r.source === "env" ? "from .env" : "not set"}</span></label>
                {r.options ? (
                  <select id={`st-${r.key}`} className="sx-input" value={vals[r.key] ?? ""} onChange={(e) => setVals({ ...vals, [r.key]: e.target.value })}>
                    <option value="">{r.source === "env" ? `(.env: ${r.value || "—"})` : "— default —"}</option>
                    {r.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : (
                  <input id={`st-${r.key}`} className="sx-input" type={r.secret ? "password" : r.type === "number" ? "number" : "text"} autoComplete="off"
                    placeholder={r.secret ? (r.isSet ? `${r.masked} — type to change` : "not set") : r.source === "env" ? `.env: ${r.value}` : r.placeholder || ""}
                    value={vals[r.key] ?? ""} onChange={(e) => setVals({ ...vals, [r.key]: e.target.value })} data-testid={`st-${r.key}`} />
                )}
                <div className="sx-small sx-muted">{r.help}{r.source === "portal" && <> <a href="#" onClick={(e) => { e.preventDefault(); clear(r.key); }}>use .env instead</a></>}</div>
              </div>
            ))}
          </div>
          {g === "Email (SMTP)" && <div className="sx-row" style={{ marginTop: 10 }}>
            <input className="sx-input" style={{ maxWidth: 260 }} placeholder="send test to (email)" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
            <button className="sx-btn sm" onClick={async () => { const j = await api("/api/platform/settings", "POST", { action: "test_email", to: testTo }); j.success ? flash(`Test email sent to ${j.data.to}`) : setErr(j.error); }}>Send test email</button>
          </div>}
        </div>
      );
    })}
    <div className="sx-card" style={{ marginBottom: 14 }}><b>Two-step login, recent logins, log out everywhere:</b> <a className="sx-btn sm primary" href="/account/security" data-testid="my-security">Open my security page</a></div>
    <OwnerLogin flash={flash} />
    <div className="sx-card" style={{ marginBottom: 14 }}>
      <h3 style={{ margin: "0 0 8px" }}>Server-only (in .env)</h3>
      <p className="sx-small sx-muted">The app needs these before it can open the database, so they can only be changed in the server&apos;s <code>.env</code> file (then <code>pm2 restart all</code>).</p>
      <table><tbody>{server.map((s) => <tr key={s.key}><td className="sx-code">{s.key}</td><td className="sx-code">{s.value || "—"}</td></tr>)}</tbody></table>
    </div>
  </>);
}

function OwnerLogin({ flash }: { flash: (m: string) => void }) {
  const [f, setF] = useState({ current: "", email: "", password: "", password2: "" });
  const [err, setErr] = useState("");
  return (
    <div className="sx-card" style={{ marginBottom: 14 }}>
      <h3 style={{ margin: "0 0 8px" }}>Your login (email &amp; password)</h3>
      {err && <div className="sx-banner bad" role="alert">{err}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: 10 }}>
        <div className="sx-field"><label>Current password</label><input type="password" className="sx-input" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} data-testid="own-current" /></div>
        <div className="sx-field"><label>New email (optional)</label><input className="sx-input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
        <div className="sx-field"><label>New password (optional)</label><input type="password" className="sx-input" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} data-testid="own-new" /></div>
        <div className="sx-field"><label>Repeat new password</label><input type="password" className="sx-input" value={f.password2} onChange={(e) => setF({ ...f, password2: e.target.value })} data-testid="own-new2" /></div>
      </div>
      <button className="sx-btn primary sm" data-testid="own-save" onClick={async () => {
        setErr("");
        if (f.password && f.password !== f.password2) return setErr("The new passwords do not match.");
        const j = await api("/api/platform/settings/owner", "POST", { current: f.current, email: f.email, password: f.password });
        if (j.success) { if (f.email) { alert("Email changed. Please log in again with the new email."); signOut({ callbackUrl: "/" }); return; } flash("Password updated — use it next time you log in"); setF({ current: "", email: "", password: "", password2: "" }); } else setErr(j.error);
      }}>Update my login</button>
    </div>
  );
}

type SecData = { locked_emails: { email: string; failures: number }[]; locked_ips: { ip: string; failures: number }[]; recent: { attempt_id: number; email: string; ip_address: string; success: boolean; attempted_at: string }[]; failed_24h: number; two_factor_users: number; active_users: number; lock_minutes: number };

function SecurityTab({ flash }: { flash: (m: string) => void }) {
  const [d, setD] = useState<SecData | null>(null);
  const load = useCallback(async () => { const j = await api("/api/platform/security"); if (j.success) setD(j.data); }, []);
  useEffect(() => { load(); }, [load]);
  const unlock = async (body: object) => { const j = await api("/api/platform/security", "POST", body); j.success ? (flash("Unlocked"), load()) : flash(j.error); };
  if (!d) return <p className="sx-muted">Loading…</p>;
  return (<>
    <div className="sx-grid c4" style={{ marginBottom: 14 }}>
      <div className="sx-stat"><div className="l">Failed logins (24 h)</div><div className="n">{d.failed_24h}</div></div>
      <div className="sx-stat"><div className="l">Locked accounts</div><div className="n">{d.locked_emails.length}</div></div>
      <div className="sx-stat"><div className="l">Locked networks</div><div className="n">{d.locked_ips.length}</div></div>
      <div className="sx-stat"><div className="l">Users with 2-step login</div><div className="n">{d.two_factor_users} / {d.active_users}</div></div>
    </div>
    <p className="sx-small sx-muted">Accounts and networks unlock by themselves after {d.lock_minutes} minutes. Change the limits in Settings → Security.</p>
    {(d.locked_emails.length > 0 || d.locked_ips.length > 0) && <div className="sx-card" style={{ marginBottom: 14 }}>
      <h3>Locked right now</h3>
      <table><tbody>
        {d.locked_emails.map((r) => <tr key={r.email}><td>👤 {r.email}</td><td>{r.failures} wrong passwords</td><td><button className="sx-btn sm" data-testid="unlock-email" onClick={() => unlock({ unlock_email: r.email })}>Unlock</button></td></tr>)}
        {d.locked_ips.map((r) => <tr key={r.ip}><td>🌐 {r.ip}</td><td>{r.failures} wrong passwords</td><td><button className="sx-btn sm" onClick={() => unlock({ unlock_ip: r.ip })}>Unlock</button></td></tr>)}
      </tbody></table>
    </div>}
    <div className="sx-card"><h3>Logins in the last 24 hours</h3>
      <div className="sx-table-wrap"><table><thead><tr><th>When</th><th>Email</th><th>Network</th><th>Result</th></tr></thead>
        <tbody>{d.recent.map((r) => <tr key={r.attempt_id}><td>{new Date(r.attempted_at).toLocaleString("en-GB")}</td><td>{r.email}</td><td className="sx-code">{r.ip_address}</td><td>{r.success ? <span className="sx-badge ok">OK</span> : <span className="sx-badge bad">failed</span>}</td></tr>)}</tbody></table></div>
    </div>
  </>);
}
