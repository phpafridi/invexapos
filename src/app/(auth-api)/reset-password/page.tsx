'use client';
import "../saas.css";
import { useEffect, useState } from "react";
import Link from "next/link";
import PasswordInput, { strength } from "@/components/shared/PasswordInput";

export default function ResetPassword() {
  const [token, setToken] = useState(""); const [state, setState] = useState<{ valid: boolean; email: string | null } | null>(null);
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [err, setErr] = useState(""); const [done, setDone] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") || ""; setToken(t);
    fetch(`/api/password/reset?token=${encodeURIComponent(t)}`).then((r) => r.json()).then((j) => setState(j.data)).catch(() => setState({ valid: false, email: null }));
  }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    if (pw !== pw2) return setErr("The two passwords are not the same.");
    setBusy(true);
    const j = await (await fetch("/api/password/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: pw }) })).json();
    setBusy(false); j.success ? setDone(true) : setErr(j.error);
  };
  return (
    <div className="sx"><div className="sx-center"><div className="sx-card" style={{ width: "100%", maxWidth: 420 }}>
      {!state ? <p>Checking your link…</p> : done ? (<>
        <h3>Password changed ✅</h3><p className="sx-muted" style={{ margin: "8px 0 14px" }}>Everyone who was logged in with this account has been logged out. Log in with your new password.</p>
        <Link className="sx-btn primary" style={{ width: "100%" }} href="/">Go to login</Link>
      </>) : !state.valid ? (<>
        <h3>This link no longer works</h3><p className="sx-muted" style={{ margin: "8px 0 14px" }}>It was already used or is older than 1 hour.</p>
        <Link className="sx-btn primary" style={{ width: "100%" }} href="/forgot-password">Send me a new link</Link>
      </>) : (
        <form onSubmit={submit}>
          <h3 style={{ fontSize: 20 }}>Choose a new password</h3>
          <p className="sx-muted sx-small" style={{ margin: "6px 0 14px" }}>For {state.email}</p>
          {err && <div className="sx-banner bad" role="alert">{err}</div>}
          <div className="sx-field"><label htmlFor="np">New password</label><PasswordInput id="np" value={pw} onChange={setPw} showMeter /></div>
          <div className="sx-field"><label htmlFor="np2">Type it again</label><PasswordInput id="np2" value={pw2} onChange={setPw2} /></div>
          <button className="sx-btn primary" style={{ width: "100%" }} disabled={busy || strength(pw).score < 2} data-testid="reset-save">{busy ? "Saving…" : "Save new password"}</button>
        </form>
      )}
    </div></div></div>
  );
}
