import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "../supabaseClient";
import api from "../api/api";

const ROLE_LABELS = { manager: "Manager", cashier: "Cashier", admin: "Manager", owner: "Owner" };

function messageFrom(err, fallback) {
  return err?.response?.data?.message || err?.message || fallback;
}

// The invitation token travels in the URL fragment (#token=...) so it is
// never sent to a server or written to access logs.
function readToken() {
  const hash = window.location.hash.replace(/^#/, "");
  return new URLSearchParams(hash).get("token") || "";
}

const styles = {
  page: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "var(--background, #f5f6f8)" },
  card: { width: "100%", maxWidth: 440, background: "var(--surface, #fff)", color: "var(--text-primary, #172033)", border: "1px solid var(--border, #e2e8f0)", borderRadius: "var(--radius-lg, 14px)", padding: 28, boxShadow: "var(--shadow-md, 0 10px 30px rgba(0,0,0,.08))" },
  input: { width: "100%", padding: "10px 12px", margin: "6px 0 14px", borderRadius: "var(--radius-md, 8px)", border: "1px solid var(--input-border, #c9ced6)", background: "var(--input-background, #fff)", color: "var(--input-text, #172033)", fontSize: 15, boxSizing: "border-box" },
  btn: { width: "100%", padding: "11px 14px", borderRadius: "var(--radius-md, 8px)", border: 0, background: "var(--primary, #635bff)", color: "var(--text-inverse, #fff)", fontSize: 15, cursor: "pointer" },
  link: { background: "none", border: 0, color: "var(--primary, #635bff)", cursor: "pointer", padding: 0, fontSize: 14 },
  alert: { padding: "10px 12px", borderRadius: "var(--radius-md, 8px)", marginBottom: 14, fontSize: 14 },
  error: { background: "var(--danger-bg, #fde8e8)", color: "var(--danger, #9b1c1c)" },
  success: { background: "var(--success-bg, #e6f4ea)", color: "var(--success, #14532d)" },
};

export default function AcceptInvitation() {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const businessId = params.get("business") || "";
  const invitationId = params.get("invitation") || "";
  const [token] = useState(readToken);

  const [state, setState] = useState("loading"); // loading | invalid | ready | done
  const [invitation, setInvitation] = useState(null);
  const [session, setSession] = useState(null);
  const [mode, setMode] = useState("signin");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      if (!businessId || !invitationId || !token) {
        setState("invalid");
        return;
      }

      try {
        const [preview, current] = await Promise.all([
          api.post(`/businesses/${businessId}/staff/invitations/${invitationId}/preview`, { token }),
          supabase.auth.getSession(),
        ]);

        if (!active) return;
        setInvitation(preview.data.invitation);
        setSession(current.data?.session || null);
        setState("ready");
      } catch {
        if (active) setState("invalid");
      }
    }

    load();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      if (active) setSession(next || null);
    });

    return () => {
      active = false;
      listener?.subscription?.unsubscribe();
    };
  }, [businessId, invitationId, token]);

  const signedInEmail = session?.user?.email?.toLowerCase();
  const wrongAccount = Boolean(session) && signedInEmail !== invitation?.email;

  async function authenticate(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    try {
      if (mode === "signin") {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: invitation.email, password });
        if (signInError) throw signInError;
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({ email: invitation.email, password });
        if (signUpError) throw signUpError;

        if (!data.session) {
          setNotice("Account created. Confirm your email address using the message we sent, then return to this page and sign in.");
          setMode("signin");
        }
      }
      setPassword("");
    } catch (err) {
      setError(messageFrom(err, "Unable to sign in."));
    } finally {
      setBusy(false);
    }
  }

  async function accept() {
    setBusy(true);
    setError("");

    try {
      const response = await api.post(
        `/businesses/${businessId}/staff/invitations/${invitationId}/accept`,
        { token }
      );

      try {
        localStorage.setItem("mydukaBusinessId", response.data.membership.business_id);
      } catch {
        // Storage can be unavailable; the user can still pick the business after signing in.
      }

      // Drop the token from the address bar and history.
      window.history.replaceState(null, "", window.location.pathname);
      setState("done");
    } catch (err) {
      setError(messageFrom(err, "Unable to accept the invitation."));
    } finally {
      setBusy(false);
    }
  }

  async function switchAccount() {
    await supabase.auth.signOut();
    setSession(null);
  }

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <h1 style={{ marginTop: 0, fontSize: 22 }}>Team invitation</h1>

        {state === "loading" && <p>Checking your invitation…</p>}

        {state === "invalid" && (
          <>
            <p>This invitation link is not valid. It may have expired, been revoked or already been used.</p>
            <p>Ask the business owner to send you a new invitation.</p>
            <Link to="/">Return home</Link>
          </>
        )}

        {state === "done" && (
          <>
            <p>You have joined <strong>{invitation.business_name}</strong> as {ROLE_LABELS[invitation.role] || invitation.role}.</p>
            <button style={styles.btn} onClick={() => navigate("/admin")}>Continue</button>
          </>
        )}

        {state === "ready" && invitation && (
          <>
            <p>
              You have been invited to join <strong>{invitation.business_name}</strong> as a{" "}
              <strong>{ROLE_LABELS[invitation.role] || invitation.role}</strong>.
            </p>
            <p style={{ fontSize: 14 }}>Invitation for: <strong>{invitation.email}</strong></p>

            {error && <div role="alert" style={{ ...styles.alert, ...styles.error }}>{error}</div>}
            {notice && <div role="status" style={{ ...styles.alert, ...styles.success }}>{notice}</div>}

            {session && !wrongAccount && (
              <button style={styles.btn} onClick={accept} disabled={busy}>
                {busy ? "Joining…" : "Accept invitation"}
              </button>
            )}

            {session && wrongAccount && (
              <>
                <p>You are signed in as {signedInEmail}, but this invitation is for {invitation.email}.</p>
                <button style={styles.btn} onClick={switchAccount}>Sign out and use the invited email</button>
              </>
            )}

            {!session && (
              <form onSubmit={authenticate}>
                <label>Email
                  <input style={styles.input} value={invitation.email} readOnly />
                </label>
                <label>Password
                  <input
                    style={styles.input}
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={8}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    required
                  />
                </label>
                <button style={styles.btn} type="submit" disabled={busy}>
                  {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
                </button>
                <p style={{ textAlign: "center", marginBottom: 0 }}>
                  <button type="button" style={styles.link} onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(""); setNotice(""); }}>
                    {mode === "signin" ? "New to MyDuka? Create an account" : "Already have an account? Sign in"}
                  </button>
                </p>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
