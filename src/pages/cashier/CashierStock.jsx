import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../api/api";

function formatQuantity(value) {
  const number = Number(value || 0);
  return Number.isFinite(number)
    ? number.toLocaleString("en-KE", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 3,
      })
    : "0";
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-KE", {
        dateStyle: "medium",
        timeStyle: "short",
      });
}

function CashierStock() {
  const businessId = localStorage.getItem("mydukaBusinessId");
  const branchId = localStorage.getItem("mydukaBranchId");
  const cashier = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("cashier") || "null");
    } catch {
      return null;
    }
  }, []);

  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadStock = useCallback(async () => {
    if (!businessId || !branchId) {
      setError("Your cashier workspace has expired. Sign in again.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const { data } = await api.get(
        "/businesses/" + businessId + "/pos/stock",
        { params: { branch_id: branchId } }
      );
      setProducts(
        Array.isArray(data?.stock)
          ? data.stock.map((row) => ({
              id: row.product_id,
              name: row.product_name || "Unnamed product",
              quantity: Number(row.quantity || 0),
              reorderLevel: Number(row.reorder_level || 0),
              updatedAt: row.updated_at,
            }))
          : []
      );
    } catch (requestError) {
      setProducts([]);
      setError(
        requestError?.response?.data?.message ||
        "Unable to load stock for this branch. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, [businessId, branchId]);

  useEffect(() => {
    loadStock();
  }, [loadStock]);

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products
      .filter((product) => !query || product.name.toLowerCase().includes(query))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [products, search]);

  const totalUnits = products.reduce((sum, item) => sum + item.quantity, 0);
  const lowStockCount = products.filter(
    (item) => item.reorderLevel > 0 && item.quantity <= item.reorderLevel
  ).length;

  return (
    <div className="cashier-stock-page">
      <style>{`
        .cashier-stock-page {
          min-height: calc(100vh - 70px);
          padding: 26px;
          background: var(--background);
          color: var(--text-primary);
        }
        .cashier-stock-wrap { max-width: 1180px; margin: 0 auto; }
        .cashier-stock-heading {
          display: flex; align-items: flex-start; justify-content: space-between;
          gap: 16px; margin-bottom: 22px;
        }
        .cashier-stock-heading h1 {
          margin: 0; font-size: 25px; font-weight: 800; color: var(--text-primary);
        }
        .cashier-stock-heading p {
          margin: 7px 0 0; color: var(--text-secondary); font-size: 13px;
        }
        .cashier-stock-branch {
          display: inline-flex; align-items: center; gap: 7px;
          margin-top: 12px; padding: 7px 11px; border-radius: 9px;
          color: var(--primary); background: var(--primary-light);
          font-size: 12px; font-weight: 700;
        }
        .cashier-stock-refresh {
          border: 1px solid var(--border); border-radius: 9px;
          padding: 10px 14px; background: var(--surface);
          color: var(--text-primary); font-weight: 700; cursor: pointer;
        }
        .cashier-stock-refresh:disabled { opacity: .55; cursor: wait; }
        .cashier-stock-stats {
          display: grid; grid-template-columns: repeat(3,minmax(0,1fr));
          gap: 14px; margin-bottom: 18px;
        }
        .cashier-stock-stat {
          padding: 17px; border: 1px solid var(--border);
          border-radius: 13px; background: var(--surface);
        }
        .cashier-stock-stat span { display:block; color:var(--text-secondary); font-size:12px; }
        .cashier-stock-stat strong { display:block; margin-top:7px; font-size:23px; }
        .cashier-stock-panel {
          overflow: hidden; border: 1px solid var(--border);
          border-radius: 14px; background: var(--surface);
        }
        .cashier-stock-toolbar {
          display:flex; align-items:center; justify-content:space-between;
          gap:12px; padding:16px; border-bottom:1px solid var(--border);
        }
        .cashier-stock-toolbar h2 { margin:0; font-size:15px; font-weight:800; }
        .cashier-stock-search {
          width:min(320px,100%); padding:10px 12px;
          border:1px solid var(--input-border); border-radius:9px;
          background:var(--input-background); color:var(--text-primary);
          outline:none;
        }
        .cashier-stock-table-wrap { overflow-x:auto; }
        .cashier-stock-table { width:100%; border-collapse:collapse; min-width:650px; }
        .cashier-stock-table th {
          padding:12px 16px; text-align:left; background:var(--surface-secondary);
          color:var(--text-secondary); font-size:10px; text-transform:uppercase;
          letter-spacing:.55px; white-space:nowrap;
        }
        .cashier-stock-table td {
          padding:14px 16px; border-top:1px solid var(--border);
          font-size:13px; color:var(--text-primary);
        }
        .cashier-stock-table tr:hover td { background:var(--surface-secondary); }
        .cashier-stock-status {
          display:inline-flex; padding:5px 8px; border-radius:7px;
          font-size:10px; font-weight:800;
        }
        .cashier-stock-status.low { color:var(--warning); background:var(--warning-bg); }
        .cashier-stock-status.ok { color:var(--success); background:var(--success-bg); }
        .cashier-stock-alert {
          margin-bottom:15px; padding:12px 14px; border-radius:10px;
          background:var(--danger-bg); color:var(--danger); font-size:13px;
        }
        .cashier-stock-empty { padding:36px 18px; text-align:center; color:var(--text-secondary); }
        @media(max-width:700px) {
          .cashier-stock-page { padding:16px; }
          .cashier-stock-heading { flex-direction:column; }
          .cashier-stock-stats { grid-template-columns:1fr; gap:10px; }
          .cashier-stock-toolbar { align-items:stretch; flex-direction:column; }
          .cashier-stock-search { width:100%; }
        }
      `}</style>

      <div className="cashier-stock-wrap">
        <div className="cashier-stock-heading">
          <div>
            <h1>Branch Stock</h1>
            <p>View current product availability for your assigned branch.</p>
            <div className="cashier-stock-branch">
              <span>●</span>
              {cashier?.branch_name || "Assigned branch"}
            </div>
          </div>
          <button
            className="cashier-stock-refresh"
            type="button"
            onClick={loadStock}
            disabled={loading}
          >
            {loading ? "Refreshing…" : "↻ Refresh stock"}
          </button>
        </div>

        {error && <div className="cashier-stock-alert" role="alert">{error}</div>}

        <div className="cashier-stock-stats">
          <div className="cashier-stock-stat">
            <span>Products at this branch</span>
            <strong>{products.length}</strong>
          </div>
          <div className="cashier-stock-stat">
            <span>Total units available</span>
            <strong>{formatQuantity(totalUnits)}</strong>
          </div>
          <div className="cashier-stock-stat">
            <span>Low-stock products</span>
            <strong>{lowStockCount}</strong>
          </div>
        </div>

        <div className="cashier-stock-panel">
          <div className="cashier-stock-toolbar">
            <h2>Current stock levels</h2>
            <input
              className="cashier-stock-search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search products…"
              aria-label="Search stock products"
            />
          </div>

          <div className="cashier-stock-table-wrap" tabIndex={0} role="region" aria-label="Stock table">
            <table className="cashier-stock-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Available quantity</th>
                  <th>Reorder level</th>
                  <th>Stock status</th>
                  <th>Last updated</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan="5" className="cashier-stock-empty">Loading branch stock…</td></tr>
                ) : filteredProducts.length === 0 ? (
                  <tr><td colSpan="5" className="cashier-stock-empty">No stock records match your search.</td></tr>
                ) : filteredProducts.map((product) => {
                  const low = product.reorderLevel > 0 && product.quantity <= product.reorderLevel;
                  return (
                    <tr key={product.id}>
                      <td><strong>{product.name}</strong></td>
                      <td>{formatQuantity(product.quantity)}</td>
                      <td>{formatQuantity(product.reorderLevel)}</td>
                      <td>
                        <span className={"cashier-stock-status " + (low ? "low" : "ok")}>
                          {low ? "Low stock" : "Available"}
                        </span>
                      </td>
                      <td>{formatDate(product.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <p style={{ marginTop: 14, color: "var(--text-secondary)", fontSize: 12 }}>
          Stock receipts, adjustments and transfers are managed by authorised business staff. This cashier view is read-only.
        </p>
      </div>
    </div>
  );
}

export default CashierStock;
