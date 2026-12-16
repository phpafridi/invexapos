'use client';
import "../../saas.css";
import { useCallback, useEffect, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import PasswordInput from "@/components/shared/PasswordInput";

type Info = { email: string; two_factor_enabled: boolean; backup_left: number; password_changed_at: string | null; required: boolean; logins: { ip_address: string; success: boolean; attempted_at: string }[] };
const post = async (body: object) => (await fetch("/api/account/security", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();

// Settings → Security: two-step login, password, log out everywhere, recent logins. For everyone, platform owner included.
export default function SecurityPage() {
  const { data: session } = useSession();
  const [info, setInfo] = useState<Info | null>(null);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState(""); const [pw, setPw] = useState(""); const [npw, setNpw] = useState(""); const [npw2, setNpw2] = useState("");
  const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const load = useCallback(async () => { const j = await (await fetch("/api/account/security")).json(); if (j.success) setInfo(j.data); }, []);
  useEffect(() => { load(); }, [load]);
  const requiredNow = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("required") === "1";
  const home = (session?.user as any)?.is_platform_admin ? "/platform" : "/dashboard";
  const run = async (body: object, ok: string, after?: (d: any) => void) => {
    setErr(""); setMsg("");
    const j = await post(body);
    if (j.success) { setMsg(ok); after?.(j.data); load(); } else setErr(j.error);
  };
  if (!info) return <div className="sx"><div className="sx-center">Loading…</div></div>;
  return (
    <div className="sx"><div className="sx-wrap" style={{ maxWidth: 760, margin: "0 auto", padding: "24px 16px" }}>
      <div className="sx-row sx-between" style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}>🔒 Security</h2>
        {!(info.required && !info.two_factor_enabled) && <a className="sx-btn" href={home}>← Back</a>}
      </div>
      {(requiredNow || (info.required && !info.two_factor_enabled)) && <div className="sx-banner warn">Your account must use two-step login. Set it up below (takes 1 minute) to continue.</div>}
      {msg && <div className="sx-banner ok" role="status" data-testid="sec-msg">{msg}</div>}
      {err && <div className="sx-banner bad" role="alert" data-testid="sec-err">{err}</div>}

      <div className="sx-card" style={{ marginBottom: 16 }}>
        <h3>Two-step login {info.two_factor_enabled ? <span className="sx-badge ok">ON</span> : <span className="sx-badge warn">OFF</span>}</h3>
        <p className="sx-muted sx-small">After your password you also type a 6-digit code from an app on your phone (Google Authenticator, Microsoft Authenticator or Authy). Even if someone learns your password they cannot log in.</p>
        {!info.two_factor_enabled && !setup && <button className="sx-btn primary" data-testid="start-2fa" onClick={() => run({ action: "start_2fa" }, "", (d) => setSetup(d))}>Turn on two-step login</button>}
        {setup && !info.two_factor_enabled && (
          <ol style={{ lineHeight: 1.7, paddingLeft: 18 }}>
            <li>Install <b>Google Authenticator</b> (or any authenticator app) on your phone.</li>
            <li>In the app press <b>+</b> → <b>Scan a QR code</b> and scan this:<br /><img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} style={{ margin: "8px 0", border: "1px solid #e5e7eb", borderRadius: 8 }} /><br /><span className="sx-small sx-muted">Can’t scan? Type this key: <span className="sx-code" data-testid="totp-secret">{setup.secret}</span></span></li>
            <li>Type the 6-digit code the app shows: <span className="sx-row" style={{ display: "inline-flex", marginTop: 6 }}><input className="sx-input" style={{ width: 140, letterSpacing: 3 }} inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" data-testid="enable-code" /><button className="sx-btn primary" data-testid="enable-2fa" onClick={() => run({ action: "enable_2fa", code }, "Two-step login is ON.", (d) => { setCodes(d.backup_codes); setSetup(null); setCode(""); })}>Turn on</button></span></li>
          </ol>
        )}
        {codes && (
          <div className="sx-banner info" data-testid="backup-codes">
            <b>Your backup codes — write them down now.</b> Each works once if you lose your phone. They will not be shown again.
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, auto)", gap: 6, marginTop: 8, fontFamily: "monospace", fontSize: 15 }}>{codes.map((c) => <span key={c}>{c}</span>)}</div>
            <button className="sx-btn sm" style={{ marginTop: 8 }} onClick={() => window.print()}>Print</button>
            {info.required && <a className="sx-btn sm primary" style={{ marginTop: 8, marginLeft: 6 }} href={home}>Continue</a>}
          </div>
        )}
        {info.two_factor_enabled && (
          <div>
            <p className="sx-small">Backup codes left: <b>{info.backup_left}</b></p>
            <div className="sx-row" style={{ alignItems: "flex-end" }}>
              <div className="sx-field" style={{ marginBottom: 0 }}><label>Password</label><input type="password" className="sx-input" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></div>
              <button className="sx-btn" onClick={() => run({ action: "backup_codes", password: pw }, "New backup codes made — the old ones no longer work.", (d) => setCodes(d.backup_codes))}>New backup codes</button>
              {!info.required && <>
                <div className="sx-field" style={{ marginBottom: 0 }}><label>Code</label><input className="sx-input" style={{ width: 120 }} value={code} onChange={(e) => setCode(e.target.value)} /></div>
                <button className="sx-btn danger" onClick={() => run({ action: "disable_2fa", password: pw, code }, "Two-step login is OFF.")}>Turn off</button>
              </>}
            </div>
          </div>
        )}
      </div>

      <div className="sx-card" style={{ marginBottom: 16 }}>
        <h3>Change password</h3>
        <p className="sx-muted sx-small">{info.password_changed_at ? `Last changed ${new Date(info.password_changed_at).toLocaleDateString("en-GB")}.` : ""} After changing it you log in again on every device.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", gap: 10 }}>
          <div className="sx-field"><label>Current password</label><input type="password" className="sx-input" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" data-testid="cur-pw" /></div>
          <div className="sx-field"><label>New password</label><PasswordInput value={npw} onChange={setNpw} showMeter /></div>
          <div className="sx-field"><label>Type it again</label><PasswordInput value={npw2} onChange={setNpw2} /></div>
        </div>
        <button className="sx-btn primary" data-testid="change-pw" onClick={() => { if (npw !== npw2) return setErr("The two new passwords are not the same."); run({ action: "change_password", password: pw, new_password: npw }, "Password changed. Logging you out…", () => setTimeout(() => signOut({ callbackUrl: "/" }), 1500)); }}>Change password</button>
      </div>

      <div className="sx-card" style={{ marginBottom: 16 }}>
        <h3>Log out everywhere</h3>
        <p className="sx-muted sx-small">Lost a phone or used a shared computer? This logs your account out of every device within a minute (you too).</p>
        <button className="sx-btn danger" onClick={() => { if (!pw) return setErr("Type your current password in the box above first."); run({ action: "logout_all", password: pw }, "Done — every device is being logged out.", () => setTimeout(() => signOut({ callbackUrl: "/" }), 1500)); }}>Log out all devices</button>
      </div>

      <div className="sx-card">
        <h3>Recent logins</h3>
        <table><thead><tr><th>When</th><th>Network (IP)</th><th>Result</th></tr></thead>
          <tbody>{info.logins.map((l, i) => <tr key={i}><td>{new Date(l.attempted_at).toLocaleString("en-GB")}</td><td className="sx-code">{l.ip_address}</td><td>{l.success ? <span className="sx-badge ok">OK</span> : <span className="sx-badge bad">wrong password</span>}</td></tr>)}</tbody></table>
        <p className="sx-small sx-muted" style={{ marginTop: 8 }}>Don’t recognise one? Change your password and turn on two-step login.</p>
      </div>
    </div></div>
  );
}
