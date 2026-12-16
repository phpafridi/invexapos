'use client';
import "../../saas.css";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type Key = { key_id: number; name: string; key_prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null };
const when = (s: string | null) => (s ? new Date(s).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "never");

export default function ApiKeys() {
  const [keys, setKeys] = useState<Key[]>([]);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const j = await (await fetch("/api/account/api-keys", { cache: "no-store" })).json();
    if (j.success) setKeys(j.data); else setErr(j.error || "Could not load keys");
  }, []);
  useEffect(() => { load(); setOrigin(window.location.origin); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setCopied(false);
    const j = await (await fetch("/api/account/api-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) })).json();
    if (!j.success) { setErr(j.error || "Failed"); return; }
    setFresh(j.data.key); setName(""); load();
  }
  async function revoke(id: number) {
    if (!confirm("Revoke this key? Any website using it will stop working immediately.")) return;
    await fetch(`/api/account/api-keys?id=${id}`, { method: "DELETE" }); load();
  }

  return (
    <div className="sx"><div className="sx-wrap" style={{ paddingBottom: 60, maxWidth: 820 }}>
      <nav className="sx-nav"><span className="sx-logo">Invex<b>a</b> <span className="sx-muted" style={{ fontWeight: 500, fontSize: 14 }}>· API keys</span></span><Link href="/dashboard" className="sx-btn sm">Back to dashboard</Link></nav>
      <p className="sx-muted" style={{ marginBottom: 18 }}>Use a key so your own website can show customers the status of their tailoring orders. Keep keys secret — call the API from your server, never from a web page.</p>
      {err && <div className="sx-banner bad" role="alert">{err}</div>}

      {fresh && (
        <div className="sx-banner ok" role="status">
          <div style={{ marginBottom: 8 }}>Your new key — copy it now, it won't be shown again:</div>
          <div className="sx-row"><span className="sx-code" style={{ wordBreak: "break-all", flex: 1 }}>{fresh}</span>
            <button className="sx-btn sm" onClick={() => { navigator.clipboard?.writeText(fresh); setCopied(true); }}>{copied ? "Copied ✓" : "Copy"}</button></div>
        </div>
      )}

      <form onSubmit={create} className="sx-card sx-row" style={{ marginBottom: 20 }}>
        <input className="sx-input" style={{ flex: 1, minWidth: 220 }} placeholder="Key name, e.g. Website order tracking" value={name} onChange={(e) => setName(e.target.value)} aria-label="Key name" />
        <button className="sx-btn primary" disabled={name.trim().length < 2}>Create key</button>
      </form>

      <div className="sx-table-wrap"><table>
        <thead><tr><th>Name</th><th>Key</th><th>Created</th><th>Last used</th><th></th></tr></thead>
        <tbody>
          {keys.length === 0 && <tr><td colSpan={5} className="sx-muted">No keys yet.</td></tr>}
          {keys.map((k) => (
            <tr key={k.key_id} style={k.revoked_at ? { opacity: .55 } : undefined}>
              <td><b>{k.name}</b>{k.revoked_at && <> <span className="sx-badge mute">revoked</span></>}</td>
              <td><span className="sx-code">{k.key_prefix}…</span></td><td>{when(k.created_at)}</td><td>{when(k.last_used_at)}</td>
              <td>{!k.revoked_at && <button className="sx-btn sm danger" onClick={() => revoke(k.key_id)}>Revoke</button>}</td>
            </tr>
          ))}
        </tbody>
      </table></div>

      <div className="sx-card" style={{ marginTop: 22 }}>
        <h3 style={{ marginBottom: 8 }}>Quick start</h3>
        <pre className="sx-code" style={{ whiteSpace: "pre-wrap", display: "block", padding: 12 }}>{`curl "${origin}/api/public/v1/tailor/orders?phone=03001234567" \\
  -H "Authorization: Bearer YOUR_KEY"`}</pre>
        <p className="sx-muted sx-small" style={{ marginTop: 8 }}>Search by <span className="sx-code">email</span>, <span className="sx-code">phone</span> or <span className="sx-code">order_number</span>. Full reference: docs/tailor-api.md in your project.</p>
      </div>
    </div></div>
  );
}
