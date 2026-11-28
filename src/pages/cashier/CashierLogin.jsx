import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../api/api";
import { supabase } from "../../supabaseClient";

function CashierLogin() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [error, setError] = useState("");
  const [authUser, setAuthUser] = useState(null);
  const [businesses, setBusinesses] = useState([]);
  const [selectedBusinessId, setSelectedBusinessId] = useState("");
  const [branches, setBranches] = useState([]);
  const [selectedBranchId, setSelectedBranchId] = useState("");

  useEffect(() => {
    let active = true;

    const loadBranches = async () => {
      if (!authUser || !selectedBusinessId) {
        setBranches([]);
        setSelectedBranchId("");
        return;
      }

      setLoadingBranches(true);
      setError("");
      localStorage.setItem("mydukaBusinessId", selectedBusinessId);

      try {
        const { data } = await api.get(
          "/businesses/" + selectedBusinessId + "/branches"
        );
        if (!active) return;

        const available = (Array.isArray(data?.branches) ? data.branches : [])
          .filter((branch) => branch.is_active !== false);

        setBranches(available);
        setSelectedBranchId(
          available.length === 1 ? available[0].id : ""
        );

        if (available.length === 0) {
          setError(
            "No active branches are assigned to this account. Ask the business owner to assign you to a branch."
          );
        }
      } catch (requestError) {
        if (active) {
          setBranches([]);
          setSelectedBranchId("");
          setError(
            requestError?.response?.data?.message ||
            "Unable to load your assigned branches."
          );
        }
      } finally {
        if (active) setLoadingBranches(false);
      }
    };

    loadBranches();
    return () => { active = false; };
  }, [authUser, selectedBusinessId]);

  const handleLogin = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (authError) throw authError;
      if (!data?.user?.id) {
        throw new Error("Supabase did not return an authenticated user.");
      }

      const response = await api.get("/businesses");
      const available = (response.data?.businesses || []).filter((business) =>
        ["owner", "admin", "manager", "cashier"].includes(
          String(business.role || "").toLowerCase()
        )
      );

      if (available.length === 0) {
        await supabase.auth.signOut();
        throw new Error(
          "This account is not a member of a MyDuka business. Ask the owner to invite you first."
        );
      }

      setAuthUser(data.user);
      setBusinesses(available);
      setSelectedBusinessId(
        available.length === 1 ? available[0].id : ""
      );
      setBranches([]);
      setSelectedBranchId("");
      localStorage.removeItem("cashierToken");
    } catch (loginError) {
      setError(
        loginError?.response?.data?.message ||
        loginError?.message ||
        "Unable to sign in. Check your email and password."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleContinue = () => {
    const business = businesses.find(
      (item) => item.id === selectedBusinessId
    );
    const branch = branches.find(
      (item) => item.id === selectedBranchId
    );

    if (!business || !branch) {
      setError("Select a business and an assigned branch to continue.");
      return;
    }

    const cashier = {
      id: authUser.id,
      user_id: authUser.id,
      email: authUser.email,
      full_name:
        authUser.user_metadata?.full_name ||
        authUser.user_metadata?.name ||
        authUser.email,
      business_id: business.id,
      business_name: business.name,
      role: business.role,
      branch_id: branch.id,
      branch_name: branch.name,
    };

    localStorage.setItem("mydukaBusinessId", business.id);
    localStorage.setItem("mydukaBranchId", branch.id);
    localStorage.setItem("cashier", JSON.stringify(cashier));
    navigate("/cashier/pos", { replace: true });
  };

  const changeAccount = async () => {
    await supabase.auth.signOut();
    localStorage.removeItem("cashier");
    localStorage.removeItem("mydukaBusinessId");
    localStorage.removeItem("mydukaBranchId");
    setAuthUser(null);
    setBusinesses([]);
    setBranches([]);
    setSelectedBusinessId("");
    setSelectedBranchId("");
    setPassword("");
    setError("");
  };

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.icon}>🛒</div>
        <h1 style={styles.title}>Cashier Login</h1>
        <p style={styles.subtitle}>
          Sign in with your MyDuka account to access an assigned business branch.
        </p>

        {error && <div style={styles.error} role="alert">{error}</div>}

        {!authUser ? (
          <form onSubmit={handleLogin}>
            <label style={styles.label}>Email address</label>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Enter your work email"
              autoComplete="username"
              required
              style={styles.input}
            />

            <label style={styles.label}>Password</label>
            <div style={styles.passwordContainer}>
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                required
                style={styles.passwordInput}
              />
              <button
                type="button"
                onClick={() => setShowPassword((previous) => !previous)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                style={styles.toggleButton}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>

            <button
              type="submit"
              disabled={loading}
              style={{
                ...styles.button,
                opacity: loading ? 0.7 : 1,
                cursor: loading ? "not-allowed" : "pointer",
              }}
            >
              {loading ? "Signing in…" : "Sign In"}
            </button>
          </form>
        ) : (
          <div>
            <div style={styles.signedIn}>
              Signed in as <strong>{authUser.email}</strong>
            </div>

            {businesses.length > 1 && (
              <>
                <label style={styles.label}>Business workspace</label>
                <select
                  value={selectedBusinessId}
                  onChange={(event) => setSelectedBusinessId(event.target.value)}
                  style={styles.input}
                >
                  <option value="">Select a business</option>
                  {businesses.map((business) => (
                    <option key={business.id} value={business.id}>
                      {business.name} · {business.role}
                    </option>
                  ))}
                </select>
              </>
            )}

            {businesses.length === 1 && (
              <div style={styles.workspace}>
                <strong>{businesses[0].name}</strong>
                <span>{businesses[0].role}</span>
              </div>
            )}

            <label style={styles.label}>Assigned branch</label>
            <select
              value={selectedBranchId}
              onChange={(event) => setSelectedBranchId(event.target.value)}
              disabled={loadingBranches || branches.length === 0}
              style={styles.input}
            >
              <option value="">
                {loadingBranches ? "Loading branches…" : "Select a branch"}
              </option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleContinue}
              disabled={loadingBranches || !selectedBusinessId || !selectedBranchId}
              style={{
                ...styles.button,
                opacity: loadingBranches || !selectedBusinessId || !selectedBranchId ? 0.6 : 1,
                cursor: loadingBranches || !selectedBusinessId || !selectedBranchId ? "not-allowed" : "pointer",
              }}
            >
              Continue to POS
            </button>

            <button type="button" onClick={changeAccount} style={styles.changeAccount}>
              Sign in with a different account
            </button>
          </div>
        )}

        <p style={styles.footer}>Authorized business members only.</p>
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: "85vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "24px",
    background: "var(--background)",
  },
  card: {
    width: "100%",
    maxWidth: "440px",
    padding: "32px",
    background: "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: "16px",
    boxShadow: "var(--shadow-md)",
  },
  icon: { fontSize: "42px", textAlign: "center", marginBottom: "12px" },
  title: {
    textAlign: "center",
    color: "var(--primary)",
    fontSize: "28px",
    marginBottom: "8px",
  },
  subtitle: {
    textAlign: "center",
    color: "var(--text-secondary)",
    marginBottom: "24px",
    lineHeight: 1.5,
  },
  error: {
    padding: "12px",
    marginBottom: "16px",
    color: "var(--danger)",
    background: "var(--danger-bg)",
    borderRadius: "8px",
    fontSize: "14px",
  },
  label: {
    display: "block",
    marginBottom: "8px",
    marginTop: "16px",
    fontWeight: "600",
    color: "var(--text-primary)",
  },
  input: {
    width: "100%",
    padding: "12px",
    border: "1px solid var(--input-border)",
    borderRadius: "8px",
    fontSize: "15px",
    boxSizing: "border-box",
    background: "var(--input-background)",
    color: "var(--text-primary)",
  },
  passwordContainer: {
    display: "flex",
    width: "100%",
    border: "1px solid var(--input-border)",
    borderRadius: "8px",
    overflow: "hidden",
    boxSizing: "border-box",
    background: "var(--input-background)",
  },
  passwordInput: {
    flex: 1,
    minWidth: 0,
    padding: "12px",
    border: "none",
    outline: "none",
    fontSize: "15px",
    boxSizing: "border-box",
    background: "transparent",
    color: "var(--text-primary)",
  },
  toggleButton: {
    padding: "0 12px",
    border: "none",
    borderLeft: "1px solid var(--border)",
    background: "var(--surface-secondary)",
    color: "var(--text-primary)",
    fontSize: "14px",
    fontWeight: "600",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  button: {
    width: "100%",
    marginTop: "24px",
    padding: "13px",
    background: "var(--primary)",
    color: "var(--text-inverse)",
    border: "none",
    borderRadius: "8px",
    fontSize: "16px",
    fontWeight: "600",
  },
  signedIn: {
    padding: "12px",
    borderRadius: "9px",
    background: "var(--surface-secondary)",
    color: "var(--text-secondary)",
    fontSize: "13px",
    overflowWrap: "anywhere",
  },
  workspace: {
    display: "flex",
    justifyContent: "space-between",
    gap: "12px",
    marginTop: "14px",
    padding: "12px",
    border: "1px solid var(--border)",
    borderRadius: "9px",
    color: "var(--text-primary)",
  },
  changeAccount: {
    width: "100%",
    marginTop: "12px",
    padding: "10px",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    background: "transparent",
    color: "var(--text-secondary)",
    cursor: "pointer",
  },
  footer: {
    textAlign: "center",
    marginTop: "20px",
    color: "var(--text-secondary)",
    fontSize: "13px",
  },
};

export default CashierLogin;
