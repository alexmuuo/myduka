import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabaseClient";
import AuthLayout, {
  AuthAlert,
  AuthField,
  AuthInput,
  PasswordInput,
} from "../components/AuthLayout";

function BusinessRegister() {
  const navigate = useNavigate();

  const [form, setForm] = useState({
    ownerName: "",
    businessName: "",
    slug: "",
    email: "",
    phone: "",
    address: "",
    password: "",
    confirmPassword: "",
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const updateField = (field, value) => {
    setForm((previous) => ({ ...previous, [field]: value }));
  };

  const createSlug = (value) =>
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

  const handleBusinessName = (value) => {
    setForm((previous) => ({
      ...previous,
      businessName: value,
      slug: createSlug(value),
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (form.password.length < 8) {
      setError("Your password must contain at least 8 characters.");
      return;
    }

    if (form.password !== form.confirmPassword) {
      setError("Your passwords do not match.");
      return;
    }

    if (!form.businessName.trim() || !form.slug.trim()) {
      setError("Please enter a valid business name.");
      return;
    }

    if (!form.ownerName.trim() || !form.email.trim()) {
      setError("Please provide your name and email address.");
      return;
    }

    setLoading(true);

    try {
      // Use the configured production URL.
      // If not configured, use the current website origin.
      const appUrl = (
        import.meta.env.VITE_APP_URL || window.location.origin
      ).replace(/\/+$/, "");

      const confirmationRedirect = `${appUrl}/admin-login`;

      const pendingBusiness = {
        name: form.businessName.trim(),
        slug: form.slug.trim(),
        phone: form.phone.trim(),
        address: form.address.trim(),
        ownerName: form.ownerName.trim(),
        email: form.email.trim().toLowerCase(),
        createdAt: new Date().toISOString(),
      };

      // Save before signup so the information survives
      // opening the confirmation email in another tab.
      localStorage.setItem(
        "mydukaPendingBusiness",
        JSON.stringify(pendingBusiness)
      );

      const { data, error: signupError } =
        await supabase.auth.signUp({
          email: form.email.trim().toLowerCase(),
          password: form.password,
          options: {
            emailRedirectTo: confirmationRedirect,
            data: {
              full_name: form.ownerName.trim(),
              business_name: form.businessName.trim(),
            },
          },
        });

      if (signupError) {
        localStorage.removeItem("mydukaPendingBusiness");
        throw signupError;
      }

      if (data.session) {
        setSuccess(
          "Your account has been created. Setting up your business..."
        );

        setTimeout(() => {
          navigate("/admin-login", { replace: true });
        }, 1200);
      } else {
        setSuccess(
          "Your account has been created. Check your email and confirm your email address. After confirmation, return to MyDuka and sign in to finish setting up your business."
        );
      }
    } catch (err) {
      setError(
        err.message ||
          "We could not create your account. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const grid = {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
    columnGap: 16,
  };
  const section = {
    margin: "18px 0 10px",
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.08em",
    textTransform: "uppercase",
    color: "var(--text-secondary)",
  };

  return (
    <AuthLayout
      logo={<i className="bi bi-shop-window" />}
      tagline="Create your business account"
      heading="Create your business account"
      description="Set up your MyDuka account and register your business workspace."
      footer={
        <>
          Already have an account? <Link to="/admin-login">Sign in</Link>
        </>
      }
      wide
    >
      {error && <AuthAlert>{error}</AuthAlert>}
      {success && <AuthAlert tone="success">{success}</AuthAlert>}

      <form onSubmit={handleSubmit}>
        <div style={section}>Account information</div>
        <div style={grid}>
            <AuthField id="reg-name" label="Your full name *">
              <AuthInput
                id="reg-name"
                value={form.ownerName}
                onChange={(e) => updateField("ownerName", e.target.value)}
                placeholder="Full name"
                autoComplete="name"
                required
              />
            </AuthField>
            <AuthField id="reg-email" label="Email address *">
              <AuthInput
                id="reg-email"
                value={form.email}
                onChange={(e) => updateField("email", e.target.value)}
                placeholder="you@example.com"
                type="email"
                autoComplete="email"
                required
              />
            </AuthField>
            <AuthField id="reg-password" label="Password *">
              <PasswordInput
                id="reg-password"
                value={form.password}
                onChange={(e) => updateField("password", e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                required
              />
            </AuthField>

            <AuthField id="reg-confirm" label="Confirm password *">
              <PasswordInput
                id="reg-confirm"
                value={form.confirmPassword}
                onChange={(e) => updateField("confirmPassword", e.target.value)}
                placeholder="Confirm password"
                autoComplete="new-password"
                required
              />
            </AuthField>
          </div>

          <div style={section}>Business information</div>
          <div style={grid}>
            <AuthField id="reg-business" label="Business name *">
              <AuthInput
                id="reg-business"
                value={form.businessName}
                onChange={(e) => handleBusinessName(e.target.value)}
                placeholder="e.g. Retail Store"
                required
              />
            </AuthField>
            <AuthField id="reg-slug" label="Store URL slug *">
              <AuthInput
                id="reg-slug"
                value={form.slug}
                onChange={(e) => updateField("slug", createSlug(e.target.value))}
                placeholder="retail-store"
                required
              />
              <small style={{ display: "block", marginTop: 6, color: "var(--text-secondary)" }}>
                Used to identify your store. You can customise it later.
              </small>
            </AuthField>
            <AuthField id="reg-phone" label="Business phone *">
              <AuthInput
                id="reg-phone"
                value={form.phone}
                onChange={(e) => updateField("phone", e.target.value)}
                placeholder="Business phone number"
                type="tel"
                required
              />
            </AuthField>
            <AuthField id="reg-address" label="Business address">
              <AuthInput
                id="reg-address"
                value={form.address}
                onChange={(e) => updateField("address", e.target.value)}
                placeholder="Town, location or address"
              />
            </AuthField>
          </div>

          <button className="auth-submit" disabled={loading} type="submit">
            {loading ? "Creating your account..." : "Create business account"}
          </button>
        </form>
    </AuthLayout>
  );
}

export default BusinessRegister;
