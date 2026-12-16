'use client';
import "../../../../saas.css";
import { use, useEffect, useState } from "react";
import Link from "next/link";

type R = { receipt_no: string; business_name: string; owner_email: string; plan: string | null; billing_cycle: string; months: number; amount: number; currency: string; gateway: string; transaction_id: string | null; paid_at: string | null; period_start: string | null; period_end: string | null };
const d = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB") : "—");

export default function Receipt({ params }: { params: Promise<{ reference: string }> }) {
  const { reference } = use(params);
  const [r, setR] = useState<R | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/billing/receipt/${encodeURIComponent(reference)}`).then((x) => x.json()).then((j) => (j.success ? setR(j.data) : setErr(j.error || "Not found"))).catch(() => setErr("Network error"));
  }, [reference]);

  return (
    <div className="sx"><div className="sx-center"><div className="sx-card" style={{ width: "100%", maxWidth: 520 }}>
      {err && <div className="sx-banner bad">{err}</div>}
      {r && (
        <>
          <h3 style={{ fontSize: 22 }}>Payment receipt</h3>
          <p className="sx-muted sx-small" style={{ marginBottom: 16 }}>Receipt no. <span className="sx-code">{r.receipt_no}</span></p>
          <table className="sx-table"><tbody>
            <tr><td>Business</td><td>{r.business_name}</td></tr>
            <tr><td>Plan</td><td>{r.plan ?? "—"} ({r.months} month{r.months > 1 ? "s" : ""})</td></tr>
            <tr><td>Paid on</td><td>{d(r.paid_at)}</td></tr>
            <tr><td>Covers</td><td>{d(r.period_start)} → {d(r.period_end)}</td></tr>
            <tr><td>Method</td><td>{r.gateway}{r.transaction_id ? ` · ${r.transaction_id}` : ""}</td></tr>
            <tr><td><b>Amount</b></td><td><b>{r.currency} {r.amount.toLocaleString("en-PK")}</b></td></tr>
          </tbody></table>
          <div style={{ display: "flex", gap: 8, marginTop: 18 }} className="no-print">
            <button className="sx-btn primary" onClick={() => window.print()}>Print / save as PDF</button>
            <Link className="sx-btn" href="/account/billing">Back</Link>
          </div>
        </>
      )}
    </div></div></div>
  );
}
