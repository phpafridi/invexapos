'use client';
import "../../saas.css";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

// What the customer sees when they tap the WhatsApp link: one big button that sends their phone's location.
export default function ShareLocation() {
  const token = String(useParams().token || "");
  const [info, setInfo] = useState<{ order_no: number; shop: string; shop_phone: string; delivered: boolean; sent: boolean } | null>(null);
  const [err, setErr] = useState(""); const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  useEffect(() => { fetch(`/api/public/location?t=${encodeURIComponent(token)}`).then((r) => r.json()).then((j) => (j.success ? setInfo(j.data) : setErr(j.error))).catch(() => setErr("Network error")); }, [token]);
  const send = () => {
    setErr("");
    if (!navigator.geolocation) return setErr("Your phone did not allow location. Please send your location on WhatsApp instead (📎 → Location).");
    setState("busy");
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const j = await (await fetch("/api/public/location", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t: token, lat: pos.coords.latitude, lng: pos.coords.longitude }) })).json();
      if (j.success) setState("done"); else { setErr(j.error); setState("idle"); }
    }, () => { setErr("Location was not allowed. Tap the button again and choose “Allow”, or send your location on WhatsApp (📎 → Location)."); setState("idle"); }, { enableHighAccuracy: true, timeout: 20000 });
  };
  return (
    <div className="sx"><div className="sx-center"><div className="sx-card" style={{ maxWidth: 420, textAlign: "center" }}>
      {!info && !err && <p>Loading…</p>}
      {err && !info && <><div style={{ fontSize: 40 }}>🔗</div><p>{err}</p></>}
      {info && (state === "done" || (info.sent && state === "idle" && !err) ? (
        <><div style={{ fontSize: 48 }}>✅</div><h3>Thank you!</h3><p className="sx-muted">Your location reached {info.shop}. The rider will find you on the map.</p>
          {state !== "done" && <button className="sx-btn" style={{ marginTop: 10 }} onClick={send}>Send again (I moved)</button>}</>
      ) : info.delivered ? <p>This order is already delivered. 😊</p> : (
        <>
          <div style={{ fontSize: 48 }}>📍</div>
          <h3 style={{ fontSize: 20 }}>{info.shop}</h3>
          <p className="sx-muted" style={{ margin: "6px 0 16px" }}>Order #{info.order_no} — send your exact location so the rider can reach you quickly.</p>
          {err && <div className="sx-banner bad" role="alert">{err}</div>}
          <button className="sx-btn primary" style={{ width: "100%", fontSize: 18, padding: "14px" }} onClick={send} disabled={state === "busy"} data-testid="send-location">{state === "busy" ? "Finding you…" : "📍 Send my location"}</button>
          <p className="sx-small sx-muted" style={{ marginTop: 10 }}>Only this order&apos;s rider sees it.{info.shop_phone ? <> Questions? Call <a href={`tel:${info.shop_phone}`}>{info.shop_phone}</a>.</> : null}</p>
        </>
      ))}
    </div></div></div>
  );
}
