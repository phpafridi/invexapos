'use client';
import "../saas.css";
import { useState } from "react";
import Link from "next/link";

// Forgot password, and "I forgot my shop's login address".
export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"password" | "address">("password");
  const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(""); setMsg("");
    try {
      const r = await fetch(mode === "password" ? "/api/password/forgot" : "/api/password/find-shop", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const j = await r.json(); j.success ? setMsg(j.message) : setErr(j.error || "Something went wrong");
    } catch { setErr("Network error — try again."); } finally { setBusy(false); }
  };
  return (
    <div className="sx"><div className="sx-center"><div className="sx-card" style={{ width: "100%", maxWidth: 440 }}>
      <div className="sx-row" style={{ marginBottom: 14 }}>
        <button type="button" className={`sx-btn sm ${mode === "password" ? "primary" : ""}`} onClick={() => { setMode("password"); setMsg(""); }}>I forgot my password</button>
        <button type="button" className={`sx-btn sm ${mode === "address" ? "primary" : ""}`} onClick={() => { setMode("address"); setMsg(""); }} data-testid="mode-address">I forgot my shop address</button>
      </div>
      <h3 style={{ fontSize: 20 }}>{mode === "password" ? "Reset your password" : "Find your shop's login page"}</h3>
      <p className="sx-muted sx-small" style={{ margin: "6px 0 14px" }}>{mode === "password" ? "Type the email you log in with. We email you a link to choose a new password (it works once, for 1 hour)." : "Type your email. We send you the link to your shop's login page."}</p>
      {msg && <div className="sx-banner ok" role="status" data-testid="forgot-msg">{msg}</div>}
      {err && <div className="sx-banner bad" role="alert">{err}</div>}
      <form onSubmit={send}>
        <div className="sx-field"><label htmlFor="fe">Email</label><input id="fe" type="email" required className="sx-input" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <button className="sx-btn primary" style={{ width: "100%" }} disabled={busy} data-testid="forgot-send">{busy ? "Sending…" : "Send me the link"}</button>
      </form>
      <p className="sx-small sx-muted" style={{ marginTop: 14 }}>Staff without their own email: ask your shop owner to set a new password in <b>Settings → Staff</b>.</p>
      <p className="sx-small" style={{ marginTop: 8, textAlign: "center" }}><Link href="/">← Back</Link></p>
    </div></div></div>
  );
}
