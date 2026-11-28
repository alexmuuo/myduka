import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import api from "../api/api";
import { supabase } from "../supabaseClient";

function CashierProtectedRoute() {
  const location = useLocation();
  const [access, setAccess] = useState("checking");

  useEffect(() => {
    let active = true;

    const verifyWorkspace = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const session = data?.session;
        const cashier = JSON.parse(localStorage.getItem("cashier") || "null");
        const businessId = localStorage.getItem("mydukaBusinessId");
        const branchId = localStorage.getItem("mydukaBranchId");

        if (
          !session?.user?.id ||
          !cashier?.user_id ||
          cashier.user_id !== session.user.id ||
          !businessId ||
          !branchId ||
          cashier.business_id !== businessId ||
          cashier.branch_id !== branchId
        ) {
          if (active) setAccess("denied");
          return;
        }

        const businessesResponse = await api.get("/businesses");
        const membership = (businessesResponse.data?.businesses || []).find(
          (business) => business.id === businessId
        );

        if (
          !membership ||
          !["owner", "admin", "manager", "cashier"].includes(
            String(membership.role || "").toLowerCase()
          )
        ) {
          if (active) setAccess("denied");
          return;
        }

        const branchesResponse = await api.get(
          "/businesses/" + businessId + "/branches"
        );
        const assignedBranch = (branchesResponse.data?.branches || []).find(
          (branch) => branch.id === branchId && branch.is_active !== false
        );

        if (!assignedBranch) {
          if (active) setAccess("denied");
          return;
        }

        if (active) setAccess("allowed");
      } catch {
        if (active) setAccess("denied");
      }
    };

    verifyWorkspace();
    return () => { active = false; };
  }, []);

  if (access === "checking") {
    return (
      <div style={{ padding: 30, color: "var(--text-secondary)" }}>
        Verifying your cashier workspace…
      </div>
    );
  }

  if (access !== "allowed") {
    return (
      <Navigate
        to="/cashier-login"
        replace
        state={{ from: location }}
      />
    );
  }

  return <Outlet />;
}

export default CashierProtectedRoute;
