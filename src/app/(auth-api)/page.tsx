'use client';
import "./saas.css";
import { useEffect, useState } from "react";
import Link from "next/link";

type Plan = { plan_code: string; name: string; description: string | null; price_monthly: number; price_semiannual: number; price_yearly: number; max_shops: number; max_users: number };
const pkr = (n: number) => `PKR ${n.toLocaleString("en-PK")}`;

export default function Landing() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [cycle, setCycle] = useState<"monthly" | "semiannual" | "yearly">("monthly");
  const [slug, setSlug] = useState("");
  const [trialHours, setTrialHours] = useState<number | null>(null);

  // the trial length comes from Platform → Settings, so the home page always says what signup really gives
  useEffect(() => { fetch("/api/public/settings").then((r) => r.json()).then((j) => j.success && setTrialHours(Number(j.data.demo_hours) || 24)).catch(() => setTrialHours(24)); }, []);
  const trial = trialHours === null ? "" : trialHours % 24 === 0 ? `${trialHours / 24}-day ` : `${trialHours}-hour `;
  useEffect(() => { fetch("/api/public/plans").then((r) => r.json()).then((j) => j.success && setPlans(j.data)).catch(() => {}); }, []);
  const price = (p: Plan) => (cycle === "monthly" ? p.price_monthly : cycle === "semiannual" ? p.price_semiannual : p.price_yearly);
  const per = cycle === "monthly" ? "/ month" : cycle === "semiannual" ? "/ 6 months" : "/ year";

  return (
    <div className="sx">
      <div className="sx-wrap">
        <nav className="sx-nav">
          <span className="sx-logo">Invex<b>a</b></span>
          <div className="sx-row">
            <a href="#pricing" className="sx-btn sm">Pricing</a>
            <Link href="/signup" className="sx-btn sm primary">Start {trial}free trial</Link>
          </div>
        </nav>

        <header className="sx-hero">
          <h1>Run your whole shop from one place.</h1>
          <p>Point of sale, stock, purchasing, customers and reports — with an optional tailoring module — built for shops in Pakistan. Works offline. Pay monthly, every 6 months, or yearly with Easypaisa, JazzCash or card.</p>
          <div className="sx-row" style={{ marginTop: 22 }}>
            <Link href="/signup" className="sx-btn primary" data-testid="hero-trial">Start {trial}free trial</Link>
            <a href="#login" className="sx-btn">I already have an account</a>
          </div>
        </header>

        <section id="pricing" style={{ padding: "28px 0" }}>
          <div className="sx-row sx-between" style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 24, fontWeight: 800 }}>Simple pricing</h2>
            <div className="sx-seg" role="group" aria-label="Billing period">
              {(["monthly", "semiannual", "yearly"] as const).map((c) => (
                <button key={c} className={cycle === c ? "on" : ""} onClick={() => setCycle(c)}>{c === "monthly" ? "Monthly" : c === "semiannual" ? "6 months" : "Yearly"}</button>
              ))}
            </div>
          </div>
          <div className="sx-grid c3">
            {plans.map((p) => (
              <div className="sx-card" key={p.plan_code}>
                <h3>{p.name}</h3>
                <p className="sx-muted sx-small">{p.description}</p>
                <div className="sx-price">{pkr(price(p))} <small>{per}</small></div>
                <ul className="sx-list">
                  <li>{p.max_shops === 0 ? "Unlimited shops" : `${p.max_shops} shop${p.max_shops > 1 ? "s" : ""}`}</li>
                  <li>{p.max_users === 0 ? "Unlimited staff accounts" : `${p.max_users} staff accounts`}</li>
                  <li>POS, stock, purchasing, reports</li>
                </ul>
                <Link href={`/signup?plan=${encodeURIComponent(p.plan_code)}`} className="sx-btn primary" style={{ marginTop: 16, width: "100%" }} data-testid={`buy-${p.plan_code}`}>Buy {p.name}</Link>
              </div>
            ))}
          </div>
        </section>

        <section id="login" style={{ padding: "28px 0 60px" }}>
          <div className="sx-card" style={{ maxWidth: 520 }}>
            <h3>Log in to your shop</h3>
            <p className="sx-muted sx-small" style={{ margin: "4px 0 14px" }}>Enter your shop's login name (it was shown when you signed up, e.g. <span className="sx-code">my-shop</span>).</p>
            <form onSubmit={(e) => { e.preventDefault(); if (slug.trim()) window.location.href = `/login/${encodeURIComponent(slug.trim().toLowerCase())}`; }} className="sx-row">
              <input className="sx-input" style={{ flex: 1, minWidth: 180 }} value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="your-shop-name" aria-label="Shop login name" />
              <button className="sx-btn primary" type="submit">Continue</button>
            </form>
            <p className="sx-small" style={{ marginTop: 10 }}><a href="/forgot-password">Forgot your shop address or password?</a></p>
          </div>
        </section>
      </div>
    </div>
  );
}
