"use client";
import { signOut } from "next-auth/react";

// Shown to a staff login that has no pages assigned yet (it used to bounce between "/" and "/dashboard" forever).
export default function NoAccessPage() {
  return (
    <div style={{ maxWidth: 460, margin: "80px auto", padding: 24, textAlign: "center", fontFamily: "system-ui, sans-serif" }}>
      <h2 style={{ marginBottom: 8 }}>No pages assigned yet</h2>
      <p style={{ color: "#555" }}>Your login works, but your shop has not given you access to any screen. Ask the shop owner or admin to tick your permissions under <strong>Employee Management</strong>, then log in again.</p>
      <button onClick={() => signOut({ callbackUrl: "/" })} style={{ marginTop: 16, padding: "8px 18px", borderRadius: 6, border: "1px solid #ccc", background: "#fff", cursor: "pointer" }}>Log out</button>
    </div>
  );
}
