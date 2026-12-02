import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../../api/api";
import { supabase } from "../../supabaseClient";
import AuthLayout, {
  AuthAlert,
  AuthField,
  AuthInput,
  AuthSelect,
  PasswordInput,
} from "../../components/AuthLayout";

function CashierLogin() {
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
    <AuthLayout
      logo="🛒"
      tagline="Cashier workspace"
      heading="Cashier sign-in"
      description="Sign in with your MyDuka account to access an assigned business branch."
      note="Authorized business members only."
    >
      {error && <AuthAlert>{error}</AuthAlert>}

      {!authUser ? (
        <form onSubmit={handleLogin}>
          <AuthField id="cashier-email" label="Email address">
            <AuthInput
              id="cashier-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Enter your work email"
              autoComplete="username"
              required
            />
          </AuthField>

          <AuthField id="cashier-password" label="Password">
            <PasswordInput
              id="cashier-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
          </AuthField>

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "Signing in…" : "Sign In"}
          </button>
        </form>
      ) : (
        <div>
          <div className="auth-info">
            Signed in as <strong>{authUser.email}</strong>
          </div>

          {businesses.length > 1 && (
            <AuthField id="cashier-business" label="Business workspace">
              <AuthSelect
                id="cashier-business"
                value={selectedBusinessId}
                onChange={(event) => setSelectedBusinessId(event.target.value)}
              >
                <option value="">Select a business</option>
                {businesses.map((business) => (
                  <option key={business.id} value={business.id}>
                    {business.name} · {business.role}
                  </option>
                ))}
              </AuthSelect>
            </AuthField>
          )}

          {businesses.length === 1 && (
            <div className="auth-info" style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
              <strong>{businesses[0].name}</strong>
              <span>{businesses[0].role}</span>
            </div>
          )}

          <AuthField id="cashier-branch" label="Assigned branch">
            <AuthSelect
              id="cashier-branch"
              value={selectedBranchId}
              onChange={(event) => setSelectedBranchId(event.target.value)}
              disabled={loadingBranches || branches.length === 0}
            >
              <option value="">
                {loadingBranches ? "Loading branches…" : "Select a branch"}
              </option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name}</option>
              ))}
            </AuthSelect>
          </AuthField>

          <button
            type="button"
            className="auth-submit"
            onClick={handleContinue}
            disabled={loadingBranches || !selectedBusinessId || !selectedBranchId}
          >
            Continue to POS
          </button>

          <button type="button" className="auth-secondary" onClick={changeAccount}>
            Sign in with a different account
          </button>
        </div>
      )}
    </AuthLayout>
  );
}

export default CashierLogin;
