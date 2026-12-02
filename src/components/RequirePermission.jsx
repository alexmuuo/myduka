import { Link } from "react-router-dom";
import { canAccess } from "../access/businessAccess";
import useBusinessAccess from "../access/useBusinessAccess";
import "./RequirePermission.css";

const ROLE_LABELS = {
  owner: "owner",
  admin: "manager",
  manager: "manager",
  cashier: "cashier",
};

// Wraps an admin page. When the signed-in user's role lacks the permission,
// the page explains it instead of loading and failing. If the permission list
// cannot be read, the page is shown (the backend still refuses the requests).
function RequirePermission({ permission, children }) {
  const { ready, access } = useBusinessAccess();

  if (!ready) {
    return (
      <div className="md-no-access-loading">
        <div className="spinner-border" role="status">
          <span className="visually-hidden">Loading...</span>
        </div>
      </div>
    );
  }

  if (canAccess(access, permission)) return children;

  const role = ROLE_LABELS[access?.role] || "current";
  const isCashier = access?.role === "cashier";

  return (
    <main className="md-no-access" role="alert">
      <div className="md-no-access-card">
        <i className="bi bi-lock" aria-hidden="true" />
        <h1>You do not have access to this page</h1>
        <p>
          Your {role} role cannot use this part of the business. Ask the
          business owner if you need it.
        </p>
        <Link
          to={isCashier ? "/cashier/pos" : "/admin"}
          className="md-no-access-link"
        >
          {isCashier ? "Open the cashier workspace" : "Back to dashboard"}
        </Link>
      </div>
    </main>
  );
}

export default RequirePermission;
