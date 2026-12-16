'use client';
import { signIn } from "next-auth/react";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { toast } from "sonner";

export default function FranchiseLogin() {
    const params = useParams();
    const slug = String(params.slug || "");

    const [error, setError] = useState("");
    const [shopName, setShopName] = useState("");
    const [shopLogo, setShopLogo] = useState("");
    const [isHeadOffice, setIsHeadOffice] = useState(false);
    const [notFound, setNotFound] = useState(false);
    const [loading, setLoading] = useState(false);
    const [checking, setChecking] = useState(true);
    const [needOtp, setNeedOtp] = useState(false);
    const [creds, setCreds] = useState<{ email: string; password: string } | null>(null);
    const [showPw, setShowPw] = useState(false);
    const [caps, setCaps] = useState(false);

    const router = useRouter();

    useEffect(() => {
        if (new URLSearchParams(window.location.search).get('verified') === '1') toast.success('Email confirmed — you can log in now.');
    }, []);

    useEffect(() => {
        const check = async () => {
            try {
                // One public lookup resolves franchise links, each customer's Head Office link and
                // the platform-admin link — no tenant data is touched before login.
                const res = await fetch(`/api/shops/by-slug/${encodeURIComponent(slug)}`)
                const json = await res.json()
                if (json.success) {
                    setShopName(json.data.shop_name)
                    if (json.data.logo) setShopLogo(json.data.logo)
                    setIsHeadOffice(Boolean(json.data.is_head_office))
                } else {
                    setNotFound(true)
                }
            } catch {
                setNotFound(true)
            } finally {
                setChecking(false)
            }
        }
        check()
    }, [slug]);

    const handleLogin = async (event: React.FormEvent) => {
        event.preventDefault();
        setLoading(true);

        const formData = new FormData(event.target as HTMLFormElement);
        const email = needOtp && creds ? creds.email : String(formData.get('email') || '');
        const password = needOtp && creds ? creds.password : String(formData.get('password') || '');
        const otp = String(formData.get('otp') || '');

        const res = await signIn("credentials", {
            redirect: false,
            email,
            password,
            ...(needOtp ? { otp } : {}),
            // Head Office logins don't pass shopSlug at all — Head Office
            // accounts are already exempt from the franchise-membership
            // check, and passing it here would incorrectly try to match
            // this slug against a real tbl_shop row that doesn't exist.
            ...(isHeadOffice ? {} : { shopSlug: slug }), // platform admin also sends the slug; the server checks it
        });

        if (res?.error) {
            // NextAuth passes through the message thrown inside authorize()
            // (e.g. the rate-limit message) as res.error — show that
            // directly when it's not just the generic "CredentialsSignin"
            // code, so someone actually sees "too many attempts" instead
            // of a misleading "wrong password".
            if (res.error === "OTP_REQUIRED") {
                setCreds({ email, password }); setNeedOtp(true); setError(""); setLoading(false);
                return;
            }
            if (res.error === "OTP_INVALID") {
                const m = "That code is not right. Use the newest 6-digit code from your authenticator app, or a backup code.";
                setError(m); toast.error(m); setLoading(false);
                return;
            }
            const isGenericCode = !res.error || res.error === "CredentialsSignin";
            const msg = isGenericCode
                ? (isHeadOffice
                    ? "Invalid email/password, or this account isn't a Head Office admin."
                    : "Invalid email/password, or this account doesn't belong to this franchise.")
                : res.error;
            setError(msg);
            toast.error(msg);
            setLoading(false);
        } else {
            toast.success("Login successful 🎉");
            router.push("/dashboard");
        }
    };

    if (checking) {
        return <div className="text-center" style={{ marginTop: 100, color: '#8a90a3' }}>Loading...</div>;
    }

    if (notFound) {
        return (
            <div className="login-box">
                <div className="login-box-body text-center">
                    <p>No franchise found for this login link.</p>
                    <a href="/">Go to the main login page</a>
                </div>
            </div>
        );
    }

    return (
        <div className="">
            {error && (
                <div role="alert" data-testid="login-error" className="text-center" style={{ background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca", borderRadius: 6, padding: "10px 14px", margin: "14px auto 0", maxWidth: 420 }}>{error}</div>
            )}

            <div className="login-box">
                <div className="login-logo animated fadeInDown" data-animation="fadeInDown">
                    {shopLogo && (
                        <img
                            src={`/api/uploads/${encodeURIComponent(shopLogo)}`}
                            alt=""
                            style={{ maxHeight: 70, maxWidth: '80%', objectFit: 'contain', display: 'block', margin: '0 auto 8px' }}
                            onError={() => setShopLogo('')}
                        />
                    )}
                    <a href="#"><b>{shopName}</b></a>
                    <div style={{ fontSize: 12, color: '#8a90a3', fontWeight: 400, marginTop: 4 }}>
                        {isHeadOffice ? 'Head Office Login' : 'Franchise Login'}
                    </div>
                </div>
                <div className="login-box-body  animated fadeInUp" data-animation="fadeInUp">
                    <form onSubmit={handleLogin}>
                        {needOtp ? (
                            <div className="form-group">
                                <p style={{ fontSize: 13 }}>🔐 Two-step login: open your authenticator app and type the 6-digit code for <b>{creds?.email}</b>. Lost your phone? Type one of your backup codes.</p>
                                <input name="otp" className="form-control input-lg text-center" placeholder="123 456" inputMode="numeric" autoComplete="one-time-code" autoFocus required data-testid="otp-input" style={{ letterSpacing: 4, fontSize: 22 }} />
                                <a href="#" style={{ fontSize: 12 }} onClick={(e) => { e.preventDefault(); setNeedOtp(false); setCreds(null); }}>← Use a different account</a>
                            </div>
                        ) : (<>
                        <div className="form-group has-feedback">
                            <input type="email" name="email" className="form-control" placeholder="Email" autoComplete="username" required />
                            <span className="glyphicon glyphicon-envelope form-control-feedback"></span>
                        </div>
                        <div className="form-group" style={{ position: 'relative' }}>
                            <input type={showPw ? "text" : "password"} name="password" className="form-control" placeholder="Password" autoComplete="current-password" required
                                onKeyUp={(e) => setCaps(e.getModifierState?.('CapsLock') ?? false)} style={{ paddingRight: 56 }} />
                            <button type="button" onClick={() => setShowPw(!showPw)} aria-label={showPw ? 'Hide password' : 'Show password'}
                                style={{ position: 'absolute', right: 8, top: 7, border: 'none', background: 'transparent', color: '#3c8dbc', fontSize: 12, fontWeight: 600 }}>{showPw ? 'Hide' : 'Show'}</button>
                            {caps && <div style={{ color: '#b45309', fontSize: 12, marginTop: 4 }}>⚠ Caps Lock is on</div>}
                        </div>
                        </>)}
                        <div className="form-group has-feedback">
                            <button
                                type="submit"
                                className="btn bg-orange btn-block btn-flat"
                                disabled={loading}
                            >
                                {loading ? "Processing..." : needOtp ? "Verify and log in" : "Login"}
                            </button>
                        </div>
                        <div className="text-center" style={{ fontSize: 13 }}>
                            <a href="/forgot-password" data-testid="forgot-link">Forgot password?</a>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
}
