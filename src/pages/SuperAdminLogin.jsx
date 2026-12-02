import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabaseClient";
import api from "../api/api";
import AuthLayout, {
  AuthAlert,
  AuthField,
  AuthInput,
  PasswordInput,
} from "../components/AuthLayout";

function SuperAdminLogin() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (event) => {
    event.preventDefault();

    setError("");
    setLoading(true);

    try {
      const { data, error: loginError } =
        await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });

      if (loginError) {
        throw loginError;
      }

      if (!data.session?.access_token) {
        throw new Error("Unable to establish your session.");
      }

      // Verify that the authenticated user is a registered
      // and active platform administrator.
      try {
        await api.get("/superadmin/me", {
          headers: {
            Authorization: `Bearer ${data.session.access_token}`,
          },
        });
      } catch (verificationError) {
        console.error(
          "Super Admin verification failed:",
          verificationError.response?.data ||
            verificationError.message
        );

        await supabase.auth.signOut();

        const status = verificationError.response?.status;
        const serverMessage =
          verificationError.response?.data?.error ||
          verificationError.response?.data?.message;

        if (status === 401 || status === 403) {
          throw new Error(
            serverMessage ||
              "This account is not authorised to access Super Admin.",
            { cause: verificationError }
          );
        }

        throw new Error(
          serverMessage ||
            "Unable to verify Super Admin access. Please check that the MyDuka backend is running.",
          { cause: verificationError }
        );
      }

      // Successful authentication and platform-admin verification.
      navigate("/superadmin/dashboard", {
        replace: true,
      });
    } catch (err) {
      console.error("Super Admin login error:", err);

      setError(
        err.message || "Unable to sign in. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      tagline="Platform Administration"
      heading="Welcome back"
      description="Sign in to access your platform administration dashboard and manage MyDuka."
      note={<><span style={{ color: "var(--success)" }}>●</span> Restricted access · Authorised administrators only</>}
      footer={<Link to="/">← Return to MyDuka storefront</Link>}
    >
      {error && <AuthAlert>{error}</AuthAlert>}

      <form onSubmit={handleLogin}>
        <AuthField id="superadmin-email" label="Email address">
          <AuthInput
            id="superadmin-email"
            type="email"
            placeholder="Enter your administrator email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="username"
            required
          />
        </AuthField>

        <AuthField id="superadmin-password" label="Password">
          <PasswordInput
            id="superadmin-password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </AuthField>

        <button type="submit" className="auth-submit" disabled={loading}>
          {loading ? "Verifying administrator..." : "Sign In to Dashboard"}
        </button>
      </form>
    </AuthLayout>
  );
}

export default SuperAdminLogin;
