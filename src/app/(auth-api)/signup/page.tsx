'use client';
import "../saas.css";
import { useEffect, useState } from "react";
import PasswordInput from "@/components/shared/PasswordInput";
import BusinessTypePicker from "@/components/shared/BusinessTypePicker";
import { BUSINESS_TYPES } from "@/lib/businessTypes";
import Link from "next/link";

export default function Signup() {
  const [f, setF] = useState({ business_name: "", owner_name: "", email: "", phone: "", password: "", business_type: "", instalments: "" as "" | "yes" | "no", kitchen: "" as "" | "simple" | "full" });
  const [step, setStep] = useState<1 | 2>(1);
  const [pub, setPub] = useState<{ app_name: string; demo_hours: number; signup_enabled: boolean; password_min?: number }>({ app_name: "", demo_hours: 24, signup_enabled: true });
  const [token, setToken] = useState("");
  // From a plan's "Buy" button on the home page: a real account that goes straight to payment — no demo.
  const [buy, setBuy] = useState<{ code: string; name: string } | null>(null);
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("plan");
    if (!code) return;
    setBuy({ code, name: "" });
    fetch("/api/public/plans").then((r) => r.json()).then((j) => { const p = j.success && j.data.find((x: any) => x.plan_code === code); setBuy(p ? { code, name: p.name } : null); }).catch(() => {});
  }, []);
  const [website, setWebsite] = useState(""); // honeypot: real users never see or fill this
  useEffect(() => { fetch("/api/signup/token").then((r) => r.json()).then((j) => setToken(j.token || "")).catch(() => {}); }, []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [already, setAlready] = useState(false);
  const [done, setDone] = useState<{ slug: string; trial: string; verify: boolean; buying?: boolean } | null>(null);
  const [note, setNote] = useState("");
  // Step 2 starts with the email: it must be new, and it decides the shop's login address.
  const [mail, setMail] = useState<{ email: string; slug: string } | null>(null);
  const [checking, setChecking] = useState(false);
  async function checkEmail(e?: React.FormEvent) {
    e?.preventDefault(); setErr(""); setAlready(false); setChecking(true);
    try {
      const r = await fetch("/api/signup/check-email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: f.email }) });
      const j = await r.json();
      if (!j.success) { setErr(j.error || "Please check the email"); return; }
      if (j.data.registered) { setErr("This email already has an account. Log in to choose a plan (your demo can only be used once)."); setAlready(true); return; }
      setMail({ email: f.email.trim().toLowerCase(), slug: j.data.login_slug });
    } catch { setErr("Network error — please try again."); } finally { setChecking(false); }
  }
  useEffect(() => { fetch("/api/public/settings").then((r) => r.json()).then((j) => j.success && setPub(j.data)).catch(() => {}); }, []);
  const demoLabel = pub.demo_hours % 24 === 0 ? `${pub.demo_hours / 24}-day` : `${pub.demo_hours}-hour`;
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("verify");
    if (v) setErr(v === "expired" ? "That confirmation link has expired. Enter your email below and press \"Resend\"." : "That confirmation link is not valid.");
  }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const r = await fetch("/api/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, plan_code: buy?.code, instalments: f.instalments === "yes", ingredient_stock: f.kitchen ? f.kitchen === "full" : undefined, token, website }) });
      const j = await r.json();
      if (!j.success) { setErr(j.error || "Signup failed"); setAlready(j.code === "ALREADY_REGISTERED"); return; }
      setDone({ slug: j.data.login_slug, trial: new Date(j.data.trial_ends_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }), verify: Boolean(j.data.needs_verification), buying: Boolean(j.data.buying) });
    } catch { setErr("Network error — please try again."); } finally { setBusy(false); }
  }

  return (
    <div className="sx"><div className="sx-center"><div className="sx-card" style={{ width: "100%", maxWidth: !done && step === 1 ? 760 : 460 }}>
      {done ? (
        <>
          {done.verify ? (
            <>
              <h3 style={{ fontSize: 22 }}>Check your email ✉️</h3>
              <p className="sx-muted" style={{ margin: "8px 0 16px" }}>We sent a confirmation link to <b>{f.email}</b>. Click it to activate your account — then log in{done.buying ? " and pay for your plan" : ""}. The link works for 48 hours.</p>
              {note && <div className="sx-banner ok" role="status">{note}</div>}
              <button className="sx-btn" style={{ width: "100%" }} onClick={async () => { const r = await fetch("/api/signup/resend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: f.email }) }); const j = await r.json(); setNote(j.message || j.error || ""); }}>Resend the email</button>
            </>
          ) : (<>
          <h3 style={{ fontSize: 22 }}>{done.buying ? "Account created — now pay 💳" : "You're all set 🎉"}</h3>
          {done.buying
            ? <p className="sx-muted" style={{ margin: "8px 0 16px" }} data-testid="buy-next">Log in with the email and password you just chose — you go straight to the payment page with <b>{buy?.name || "your plan"}</b> selected. Your shop opens as soon as the payment is confirmed.</p>
            : <p className="sx-muted" style={{ margin: "8px 0 16px" }}>Your free demo is ready until <b>{done.trial}</b> — it comes with sample products so you can try a sale right away. Log in with the email and password you just chose.</p>}
          <p className="sx-small sx-muted">Your shop's login page:</p>
          <p style={{ margin: "4px 0 18px" }}><span className="sx-code">/login/{done.slug}</span></p>
          <a className="sx-btn primary" style={{ width: "100%" }} href={`/login/${done.slug}`}>{done.buying ? "Log in and pay" : "Go to login"}</a>
          <p className="sx-small sx-muted" style={{ marginTop: 12 }}>Save this link — it's how you and your staff log in.</p>
          </>)}
        </>
      ) : !pub.signup_enabled ? (
        <><h3 style={{ fontSize: 22 }}>Signups are closed</h3><p className="sx-muted">New accounts are not being opened right now. Please contact us.</p><p><Link href="/">← Back</Link></p></>
      ) : step === 1 ? (
        <>
          <h3 style={{ fontSize: 22, marginBottom: 4 }}>What kind of business do you run?</h3>
          <p className="sx-muted sx-small" style={{ marginBottom: 14 }}>We set up your {pub.app_name || "shop"} for it — {buy ? <>the right screens and categories for your shop. You are buying <b>{buy.name || buy.code}</b>.</> : <>the right screens, categories and sample products for your free {demoLabel} demo.</>} You can change it later.</p>
          <BusinessTypePicker value={f.business_type} onChange={(v) => setF({ ...f, business_type: v })} />
          {(f.business_type === "restaurant" || f.business_type === "bakery") && (
            <div style={{ marginTop: 16 }} data-testid="ask-kitchen">
              <b>Ingredients (flour, oil, chicken…): how do you want to keep them?</b>
              <p className="sx-small sx-muted" style={{ margin: "2px 0 8px" }}>You can change this any time.</p>
              <div className="sx-row" style={{ flexWrap: "wrap" }}>
                <button type="button" className={`sx-btn ${f.kitchen === "simple" ? "primary" : ""}`} onClick={() => setF({ ...f, kitchen: "simple" })} data-testid="kitchen-simple">Simple — I just record what I spend</button>
                <button type="button" className={`sx-btn ${f.kitchen === "full" ? "primary" : ""}`} onClick={() => setF({ ...f, kitchen: "full" })} data-testid="kitchen-full">Full — keep ingredient stock with recipes</button>
              </div>
            </div>
          )}
          {f.business_type && f.business_type !== "restaurant" && f.business_type !== "bakery" && (
            <div style={{ marginTop: 16 }} data-testid="ask-instalments">
              <b>Do you sell on instalments (qist)?</b>
              <p className="sx-small sx-muted" style={{ margin: "2px 0 8px" }}>e.g. a phone or fridge paid monthly — with plans, recovery list and reminders.</p>
              <div className="sx-row">
                <button type="button" className={`sx-btn ${f.instalments === "yes" ? "primary" : ""}`} onClick={() => setF({ ...f, instalments: "yes" })} data-testid="inst-yes">Yes</button>
                <button type="button" className={`sx-btn ${f.instalments === "no" ? "primary" : ""}`} onClick={() => setF({ ...f, instalments: "no" })} data-testid="inst-no">No</button>
              </div>
            </div>
          )}
          <button className="sx-btn primary" style={{ width: "100%", marginTop: 16 }} disabled={!f.business_type || (f.business_type !== "restaurant" && f.business_type !== "bakery" && !f.instalments)} onClick={() => setStep(2)} data-testid="bt-next">Next</button>
          <p className="sx-small sx-muted" style={{ marginTop: 14, textAlign: "center" }}><Link href="/">← Back</Link></p>
        </>
      ) : (
        <form onSubmit={mail ? submit : checkEmail}>
          <h3 style={{ fontSize: 22, marginBottom: 4 }}>{buy ? `Create your account — ${buy.name || "your plan"}` : `Try it free — ${demoLabel} demo`}</h3>
          <p className="sx-small" style={{ marginBottom: 8 }}>{BUSINESS_TYPES.find((b) => b.key === f.business_type)?.emoji} <b>{BUSINESS_TYPES.find((b) => b.key === f.business_type)?.label}</b> · <a href="#" onClick={(e) => { e.preventDefault(); setStep(1); }}>change</a></p>
          <p className="sx-muted sx-small" style={{ marginBottom: 18 }}>{buy ? <>After this you pay for your plan (Easypaisa, JazzCash, bank or card) and your shop opens. <a href="/signup">Want to try it free first?</a></> : "No card needed. Your demo shop comes with sample products and a step-by-step guide. Keep everything by choosing a plan."}</p>
          {err && <div className="sx-banner bad" role="alert">{err}</div>}
          {already && <p className="sx-small" style={{ marginTop: -6, marginBottom: 12 }}><Link href="/" className="sx-btn sm primary">Log in to my account</Link></p>}
          <div className="sx-field"><label htmlFor="em">Your email (this is your login)</label>
            <input id="em" type="email" className="sx-input" required autoFocus value={f.email} onChange={(e) => { setF({ ...f, email: e.target.value }); if (mail) setMail(null); }} />
          </div>
          {!mail ? (
            <button className="sx-btn primary" style={{ width: "100%" }} disabled={checking || !f.email} data-testid="email-next">{checking ? "Checking…" : "Next"}</button>
          ) : (<>
            <div className="sx-banner ok" role="status" data-testid="login-preview" style={{ marginTop: -4 }}>
              ✓ Email is free. Your shop&apos;s login page will be <span className="sx-code">/login/{mail.slug}</span>
            </div>
            <div className="sx-field"><label htmlFor="bn">Business name</label><input id="bn" className="sx-input" required minLength={2} value={f.business_name} onChange={set("business_name")} />
              <p className="sx-small sx-muted" style={{ margin: "4px 2px 0" }}>Shown on your bills. Other shops may have the same name — that&apos;s fine.</p></div>
            <div className="sx-field"><label htmlFor="on">Your name</label><input id="on" className="sx-input" value={f.owner_name} onChange={set("owner_name")} /></div>
            <div className="sx-field"><label htmlFor="ph">Mobile number</label><input id="ph" className="sx-input" inputMode="tel" value={f.phone} onChange={set("phone")} placeholder="03xx xxxxxxx" /></div>
            <div className="sx-field"><label htmlFor="pw">Password (letters and numbers, {pub.password_min || 8}+ characters)</label><PasswordInput id="pw" value={f.password} onChange={(v) => setF({ ...f, password: v })} showMeter /></div>
            <div aria-hidden="true" style={{ position: "absolute", left: -9999, height: 0, overflow: "hidden" }}><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label></div>
            <button className="sx-btn primary" style={{ width: "100%" }} disabled={busy || !token}>{busy ? "Creating your shop…" : buy ? "Create account and pay" : "Create account"}</button>
          </>)}
          <p className="sx-small sx-muted" style={{ marginTop: 14, textAlign: "center" }}><Link href="/">← Back</Link></p>
        </form>
      )}
    </div></div></div>
  );
}
