import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../supabaseClient";
import api from "../api/api";
import AuthLayout, {
  AuthAlert,
  AuthField,
  AuthInput,
  AuthSelect,
  PasswordInput,
} from "../components/AuthLayout";

const readPendingBusiness = () => {
  try {
    const saved =
      localStorage.getItem("mydukaPendingBusiness") ||
      sessionStorage.getItem("mydukaPendingBusiness");

    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
};

const clearPendingBusiness = () => {
  localStorage.removeItem("mydukaPendingBusiness");
  sessionStorage.removeItem("mydukaPendingBusiness");
};

const getBusinessDetails = (user, pending) => {
  const metadata = user?.user_metadata || {};

  return {
    name: pending?.name || metadata.business_name || "",
    slug:
      pending?.slug ||
      metadata.business_slug ||
      "",
    phone:
      pending?.phone ||
      metadata.business_phone ||
      "",
    address:
      pending?.address ||
      metadata.business_address ||
      "",
  };
};

function AdminLogin() {
  const navigate = useNavigate();
  const processingRef = useRef(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [businesses, setBusinesses] = useState([]);
  const [selectedBusiness, setSelectedBusiness] = useState("");

  const [authenticatedUser, setAuthenticatedUser] = useState(null);

  const [setupDetails, setSetupDetails] = useState({
    name: "",
    slug: "",
    phone: "",
    address: "",
  });

  const [needsBusinessDetails, setNeedsBusinessDetails] =
    useState(false);

  const [showLogin, setShowLogin] = useState(true);

  const updateSetupField = (field, value) => {
    setSetupDetails((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const goToDashboard = useCallback(
    (businessId) => {
      localStorage.setItem("mydukaBusinessId", businessId);
      navigate("/admin", { replace: true });
    },
    [navigate]
  );

  const finishAuthenticatedLogin = useCallback(
    async (user) => {
      if (!user?.id) {
        throw new Error("Your authenticated account could not be verified.");
      }

      setAuthenticatedUser(user);
      setError("");
      setSuccess("");

      const pending = readPendingBusiness();
      const details = getBusinessDetails(user, pending);

      // Always check existing memberships first.
      // This prevents duplicate businesses if a previous request
      // created the business but the browser lost its response.
      const response = await api.get("/businesses");

      const availableBusinesses =
        response.data?.businesses || [];

      if (!Array.isArray(availableBusinesses)) {
        throw new Error("Unable to retrieve your business workspaces.");
      }

      // If the pending business already exists, reuse it.
      if (details.slug) {
        const existingBusiness = availableBusinesses.find(
          (business) =>
            business.slug?.toLowerCase() ===
            details.slug.toLowerCase()
        );

        if (existingBusiness) {
          clearPendingBusiness();
          setNeedsBusinessDetails(false);
          goToDashboard(existingBusiness.id);
          return;
        }
      }

      // A person who already belongs to a business signs straight in. The
      // saved registration details (kept in the account's metadata for good)
      // only matter while the account has no business at all.
      if (availableBusinesses.length > 0) {
        clearPendingBusiness();
        if (availableBusinesses.length === 1) {
          goToDashboard(availableBusinesses[0].id);
          return;
        }
        setBusinesses(availableBusinesses);
        setSelectedBusiness(availableBusinesses[0].id);
        setShowLogin(false);
        return;
      }

      // Recover missing business information after email confirmation.
      if (pending || details.name || availableBusinesses.length === 0) {
        if (details.name && details.slug) {
          try {
            const createResponse = await api.post("/businesses", {
              name: details.name,
              slug: details.slug,
              phone: details.phone || null,
              address: details.address || null,
            });

            const business = createResponse.data?.business;

            if (!business?.id) {
              throw new Error(
                "The server did not return the newly created business."
              );
            }

            clearPendingBusiness();
            setNeedsBusinessDetails(false);
            goToDashboard(business.id);
            return;
          } catch (creationError) {
            // The request may have succeeded even if the response
            // was interrupted. Check memberships again before failing.
            try {
              const retryResponse = await api.get("/businesses");

              const retryBusinesses =
                retryResponse.data?.businesses || [];

              const createdBusiness = retryBusinesses.find(
                (business) =>
                  business.slug?.toLowerCase() ===
                  details.slug.toLowerCase()
              );

              if (createdBusiness) {
                clearPendingBusiness();
                setNeedsBusinessDetails(false);
                goToDashboard(createdBusiness.id);
                return;
              }
            } catch {
              // Preserve the original registration error below.
            }

            throw creationError;
          }
        }

        // No complete business details survived the confirmation
        // redirect. Ask the authenticated user to complete them.
        if (details.name || pending) {
          setSetupDetails({
            name: details.name,
            slug: details.slug,
            phone: details.phone,
            address: details.address,
          });

          setNeedsBusinessDetails(true);
          setShowLogin(false);
          return;
        }
      }

      if (availableBusinesses.length === 0) {
        setError(
          "Your account is confirmed, but it does not belong to a business yet. Complete your business details below."
        );

        setSetupDetails({
          name: user.user_metadata?.business_name || "",
          slug: "",
          phone: "",
          address: "",
        });

        setNeedsBusinessDetails(true);
        setShowLogin(false);
        return;
      }

      if (availableBusinesses.length === 1) {
        goToDashboard(availableBusinesses[0].id);
        return;
      }

      setBusinesses(availableBusinesses);
      setSelectedBusiness(availableBusinesses[0].id);
      setShowLogin(false);
    },
    [goToDashboard]
  );

  const processAuthenticatedUser = useCallback(
    async (user) => {
      // Prevent simultaneous business creation requests.
      if (processingRef.current) {
        return processingRef.current;
      }

      const task = (async () => {
        setLoading(true);
        setError("");
        setSuccess("Verifying your account and business...");

        try {
          await finishAuthenticatedLogin(user);
        } catch (err) {
          console.error("MyDuka onboarding error:", err);

          setSuccess("");
          setError(
            err.response?.data?.message ||
              err.response?.data?.error ||
              err.message ||
              "Unable to complete your business setup."
          );
        } finally {
          setLoading(false);
        }
      })();

      processingRef.current = task;

      try {
        await task;
      } finally {
        processingRef.current = null;
      }
    },
    [finishAuthenticatedLogin]
  );

  // Recover a Supabase session after email confirmation.
  useEffect(() => {
    let active = true;

    const recoverSession = async () => {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        if (active && session?.user) {
          setEmail(session.user.email || "");
          await processAuthenticatedUser(session.user);
        }
      } catch (err) {
        if (active) {
          console.error("Session recovery error:", err);
          setError(
            "We couldn't restore your login session. Please sign in again."
          );
        }
      }
    };

    recoverSession();

    return () => {
      active = false;
    };
  }, [processAuthenticatedUser]);

  const handleLogin = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");
    setLoading(true);

    try {
      const { data, error: loginError } =
        await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });

      if (loginError) throw loginError;

      if (!data.user) {
        throw new Error("Supabase did not return an authenticated user.");
      }

      setSuccess("Login successful. Preparing your workspace...");

      await processAuthenticatedUser(data.user);
    } catch (err) {
      console.error("Login error:", err);

      setError(
        err.message ||
          "Unable to sign in. Please check your email and password."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteBusiness = async (event) => {
    event.preventDefault();

    setError("");
    setSuccess("");

    const details = {
      name: setupDetails.name.trim(),
      slug: setupDetails.slug
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, ""),
      phone: setupDetails.phone.trim(),
      address: setupDetails.address.trim(),
    };

    if (!details.name || !details.slug) {
      setError("Business name and store URL are required.");
      return;
    }

    if (details.name.length > 150) {
      setError("Business name cannot exceed 150 characters.");
      return;
    }

    if (details.slug.length > 60) {
      setError("Store URL cannot exceed 60 characters.");
      return;
    }

    setLoading(true);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;

      if (!session?.user) {
        throw new Error("Your session has expired. Please sign in again.");
      }

      // Check again before creating to avoid duplicates.
      const existingResponse = await api.get("/businesses");

      const existingBusinesses =
        existingResponse.data?.businesses || [];

      const existing = existingBusinesses.find(
        (business) =>
          business.slug?.toLowerCase() ===
          details.slug.toLowerCase()
      );

      if (existing) {
        clearPendingBusiness();
        goToDashboard(existing.id);
        return;
      }

      const response = await api.post("/businesses", {
        name: details.name,
        slug: details.slug,
        phone: details.phone || null,
        address: details.address || null,
      });

      const business = response.data?.business;

      if (!business?.id) {
        throw new Error(
          "Business creation did not return a valid business ID."
        );
      }

      clearPendingBusiness();
      setNeedsBusinessDetails(false);

      goToDashboard(business.id);
    } catch (err) {
      console.error("Business setup error:", err);

      setError(
        err.response?.data?.message ||
          err.response?.data?.error ||
          err.message ||
          "Unable to complete business registration."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBusinessSelection = () => {
    if (!selectedBusiness) {
      setError("Please select a business workspace.");
      return;
    }

    const exists = businesses.some(
      (business) => business.id === selectedBusiness
    );

    if (!exists) {
      setError("The selected business is invalid.");
      return;
    }

    goToDashboard(selectedBusiness);
  };

  const handleLogout = async () => {
    setLoading(true);

    try {
      await supabase.auth.signOut();
      localStorage.removeItem("mydukaBusinessId");

      setAuthenticatedUser(null);
      setBusinesses([]);
      setNeedsBusinessDetails(false);
      setShowLogin(true);
      setPassword("");
      setSuccess("");
      setError("");
    } catch (err) {
      setError(err.message || "Unable to sign out.");
    } finally {
      setLoading(false);
    }
  };

  const heading = needsBusinessDetails
    ? "Complete your business setup"
    : businesses.length
      ? "Choose your business"
      : authenticatedUser
        ? "Preparing your workspace"
        : "Welcome back";

  const description = needsBusinessDetails
    ? "Your account is authenticated. Complete the remaining business information to create your workspace."
    : businesses.length
      ? "Select the business workspace you want to access."
      : authenticatedUser
        ? "We're checking your account and restoring your business workspace."
        : "Sign in to access your business workspace.";

  let footer = null;
  if (!authenticatedUser) {
    footer = (
      <>
        Don't have an account?{" "}
        <Link to="/business-register">Create your business account</Link>
      </>
    );
  } else if (!needsBusinessDetails) {
    footer = <>Signed in as {authenticatedUser.email}</>;
  }

  return (
    <AuthLayout
      logo={<i className="bi bi-shop-window" />}
      tagline="Business admin"
      heading={heading}
      description={description}
      footer={footer}
      wide={needsBusinessDetails}
    >
      {error && <AuthAlert>{error}</AuthAlert>}
      {success && <AuthAlert tone="success">{success}</AuthAlert>}

      {needsBusinessDetails ? (
        <form onSubmit={handleCompleteBusiness}>
          <div className="auth-info">
            Your email account is confirmed. We just need your business details
            to finish registration. Your business will be linked to your
            authenticated account.
          </div>

          <AuthField id="setup-name" label="Business name *">
            <AuthInput
              id="setup-name"
              value={setupDetails.name}
              onChange={(event) => updateSetupField("name", event.target.value)}
              placeholder="e.g. My Retail Store"
              required
            />
          </AuthField>

          <AuthField id="setup-slug" label="Store URL slug *">
            <AuthInput
              id="setup-slug"
              value={setupDetails.slug}
              onChange={(event) => updateSetupField("slug", event.target.value)}
              placeholder="my-retail-store"
              required
            />
          </AuthField>

          <AuthField id="setup-phone" label="Business phone">
            <AuthInput
              id="setup-phone"
              type="tel"
              value={setupDetails.phone}
              onChange={(event) => updateSetupField("phone", event.target.value)}
              placeholder="Phone number"
            />
          </AuthField>

          <AuthField id="setup-address" label="Business address">
            <AuthInput
              id="setup-address"
              value={setupDetails.address}
              onChange={(event) => updateSetupField("address", event.target.value)}
              placeholder="Town or location"
            />
          </AuthField>

          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? "Creating your business..." : "Complete business registration"}
          </button>

          <button
            className="auth-secondary"
            type="button"
            onClick={handleLogout}
            disabled={loading}
          >
            Sign out
          </button>
        </form>
      ) : businesses.length > 0 ? (
        <div>
          <AuthField id="business-workspace" label="Business workspace">
            <AuthSelect
              id="business-workspace"
              value={selectedBusiness}
              onChange={(event) => setSelectedBusiness(event.target.value)}
            >
              <option value="">Select a business</option>
              {businesses.map((business) => (
                <option key={business.id} value={business.id}>
                  {business.name}
                </option>
              ))}
            </AuthSelect>
          </AuthField>

          <button
            className="auth-submit"
            type="button"
            onClick={handleBusinessSelection}
            disabled={loading}
          >
            Continue to dashboard
          </button>

          <button
            className="auth-secondary"
            type="button"
            onClick={handleLogout}
            disabled={loading}
          >
            Sign out
          </button>
        </div>
      ) : authenticatedUser ? (
        <button
          className="auth-submit"
          type="button"
          onClick={handleLogout}
          disabled={loading}
        >
          Sign out
        </button>
      ) : showLogin ? (
        <form onSubmit={handleLogin}>
          <AuthField id="admin-email" label="Email address">
            <AuthInput
              id="admin-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </AuthField>

          <AuthField id="admin-password" label="Password">
            <PasswordInput
              id="admin-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
          </AuthField>

          <button className="auth-submit" type="submit" disabled={loading}>
            {loading ? "Signing in..." : "Sign in to MyDuka"}
          </button>
        </form>
      ) : null}
    </AuthLayout>
  );
}

export default AdminLogin;
