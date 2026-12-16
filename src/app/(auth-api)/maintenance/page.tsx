'use client';
import "../saas.css";
import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";

export default function Maintenance() {
  const [msg, setMsg] = useState("");
  useEffect(() => { fetch("/api/public/settings").then((r) => r.json()).then((j) => setMsg(j.data?.maintenance_message || "")).catch(() => {}); }, []);
  return (
    <div className="sx"><div className="sx-center"><div className="sx-card" style={{ maxWidth: 440, textAlign: "center" }}>
      <div style={{ fontSize: 46 }}>🛠️</div>
      <h3>We&apos;ll be right back</h3>
      <p className="sx-muted" style={{ margin: "10px 0 16px" }} data-testid="maint-msg">{msg || "We are improving the system. Your data is safe. Please try again in a little while."}</p>
      <div className="sx-row" style={{ justifyContent: "center" }}>
        <button className="sx-btn primary" onClick={() => (window.location.href = "/dashboard")}>Try again</button>
        <button className="sx-btn" onClick={() => signOut({ callbackUrl: "/" })}>Log out</button>
      </div>
    </div></div></div>
  );
}
