import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../api/api";

const quantity = (value) =>
  Number(value || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });

const formatDate = (value) => {
  if (!value) return "—";

  return new Date(value).toLocaleDateString("en-KE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const formatDateTime = (value) => {
  if (!value) return "—";

  return new Date(value).toLocaleString("en-KE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const statusDetails = {
  pending: {
    label: "Pending",
    color: "orange",
  },
  dispatched: {
    label: "In transit",
    color: "blue",
  },
  completed: {
    label: "Completed",
    color: "green",
  },
  cancelled: {
    label: "Cancelled",
    color: "red",
  },
};

const emptyForm = {
  product: "",
  sourceBranch: "",
  destinationBranch: "",
  quantity: "",
  reference: "",
  notes: "",
};

export default function StockTransfers() {
  const businessId = localStorage.getItem("mydukaBusinessId");
  const [transfers, setTransfers] = useState([]);
  const [products, setProducts] = useState([]);
  const [branchOptions, setBranchOptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");

  const [showModal, setShowModal] = useState(false);
  const [selectedTransfer, setSelectedTransfer] = useState(null);

  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [branchFilter, setBranchFilter] = useState("all");

  const [activeTab, setActiveTab] = useState("all");

  const loadTransfers = useCallback(async () => {
    if (!businessId) {
      setPageError("Select a business before managing stock transfers.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setPageError("");
    try {
      const base = "/businesses/" + businessId;
      const [transferResponse, productResponse, branchResponse] = await Promise.all([
        api.get(base + "/inventory/transfers", { params: { limit: 200 } }),
        api.get(base + "/products"),
        api.get(base + "/branches"),
      ]);
      const rows = Array.isArray(transferResponse.data?.transfers)
        ? transferResponse.data.transfers
        : [];
      setTransfers(rows.map((row) => ({
        id: row.id,
        reference: row.reference,
        product: row.product_names || (Number(row.product_count) === 1 ? "1 product" : Number(row.product_count || 0) + " products"),
        productCount: Number(row.product_count || 0),
        sourceBranch: row.from_branch_name,
        sourceBranchId: row.from_branch_id,
        destinationBranch: row.to_branch_name,
        destinationBranchId: row.to_branch_id,
        quantity: Number(row.total_quantity || 0),
        transferDate: row.completed_at || row.initiated_at,
        status: row.status,
        createdAt: row.initiated_at,
        completedAt: row.completed_at,
        notes: row.notes || "",
      })));
      setProducts(Array.isArray(productResponse.data?.products) ? productResponse.data.products : []);
      setBranchOptions(Array.isArray(branchResponse.data?.branches) ? branchResponse.data.branches : []);
    } catch (requestError) {
      setPageError(
        requestError?.response?.data?.message ||
        "Unable to load stock transfers. Check your branch permissions and try again."
      );
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    loadTransfers();
  }, [loadTransfers]);

  const branches = useMemo(
    () => branchOptions.map((branch) => branch.name),
    [branchOptions]
  );

  const summary = useMemo(() => {
    return {
      total: transfers.length,
      completed: transfers.filter((item) => item.status === "completed").length,
      products: transfers.reduce((sum, item) => sum + Number(item.productCount || 0), 0),
      quantity: transfers.reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    };
  }, [transfers]);

  const filteredTransfers = useMemo(() => {
    const term = search.trim().toLowerCase();

    return [...transfers]
      .filter((item) => {
        const matchesSearch =
          !term ||
          [
            item.reference,
            item.product,
            item.sourceBranch,
            item.destinationBranch,
            item.notes,
            item.id,
          ]
            .filter(Boolean)
            .some((value) =>
              String(value).toLowerCase().includes(term)
            );

        const matchesStatus =
          statusFilter === "all" ||
          item.status === statusFilter;

        const matchesBranch =
          branchFilter === "all" ||
          item.sourceBranch === branchFilter ||
          item.destinationBranch === branchFilter;

        const matchesTab =
          activeTab === "all" ||
          item.status === activeTab;

        return (
          matchesSearch &&
          matchesStatus &&
          matchesBranch &&
          matchesTab
        );
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() -
          new Date(a.createdAt).getTime()
      );
  }, [
    transfers,
    search,
    statusFilter,
    branchFilter,
    activeTab,
  ]);

  const showSuccess = (message) => {
    setSuccessMessage(message);

    window.setTimeout(() => {
      setSuccessMessage("");
    }, 3500);
  };

  const updateForm = (field, value) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const openCreateModal = () => {
    setForm(emptyForm);
    setFormError("");
    setShowModal(true);
  };

  const closeCreateModal = () => {
    setShowModal(false);
    setFormError("");
  };

  const createTransfer = async (event) => {
    event.preventDefault();
    setFormError("");

    const productId = form.product;
    const sourceBranchId = form.sourceBranch;
    const destinationBranchId = form.destinationBranch;
    const transferQuantity = Number(form.quantity);

    if (!productId) {
      setFormError("Select a product from the catalogue.");
      return;
    }
    if (!sourceBranchId || !destinationBranchId) {
      setFormError("Select both source and destination branches.");
      return;
    }
    if (sourceBranchId === destinationBranchId) {
      setFormError("The source and destination branches must be different.");
      return;
    }
    if (!Number.isFinite(transferQuantity) || transferQuantity <= 0) {
      setFormError("Enter a valid transfer quantity.");
      return;
    }
    if (!businessId) {
      setFormError("Select a business before creating a transfer.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        from_branch_id: sourceBranchId,
        to_branch_id: destinationBranchId,
        reference: form.reference.trim() || null,
        notes: form.notes.trim() || null,
        items: [{ product_id: productId, quantity: transferQuantity }],
      };
      const { data } = await api.post(
        "/businesses/" + businessId + "/inventory/transfers",
        payload
      );
      await loadTransfers();
      setForm(emptyForm);
      setShowModal(false);
      showSuccess(data?.message || "Stock transferred successfully.");
    } catch (requestError) {
      setFormError(
        requestError?.response?.data?.message ||
        "Unable to complete this stock transfer."
      );
    } finally {
      setSaving(false);
    }
  };

  const openTransferDetails = async (transfer) => {
    setPageError("");
    try {
      const { data } = await api.get(
        "/businesses/" + businessId + "/inventory/transfers/" + transfer.id
      );
      const detail = data.transfer || {};
      setSelectedTransfer({
        ...transfer,
        items: Array.isArray(detail.items) ? detail.items : [],
        notes: detail.notes || transfer.notes,
        createdAt: detail.initiated_at || transfer.createdAt,
        completedAt: detail.completed_at || transfer.completedAt,
      });
    } catch (requestError) {
      setPageError(
        requestError?.response?.data?.message ||
        "Unable to load transfer details."
      );
    }
  };

  const exportCSV = () => {
    if (filteredTransfers.length === 0) return;

    const headers = [
      "Transfer ID",
      "Reference",
      "Product",
      "Source Branch",
      "Destination Branch",
      "Quantity",
      "Transfer Date",
      "Status",
      "Created At",
      "Completed At",
      "Notes",
    ];

    const rows = filteredTransfers.map((item) => [
      item.id,
      item.reference,
      item.product,
      item.sourceBranch,
      item.destinationBranch,
      item.quantity,
      formatDate(item.transferDate),
      statusDetails[item.status]?.label || item.status,
      formatDateTime(item.createdAt),
      formatDateTime(item.completedAt),
      item.notes,
    ]);

    const escapeCSV = (value) =>
      `"${String(value ?? "").replace(/"/g, '""')}"`;

    const csv = [
      headers.map(escapeCSV).join(","),
      ...rows.map((row) =>
        row.map(escapeCSV).join(",")
      ),
    ].join("\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `MyDuka_Stock_Transfers_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
  };

  const renderStatus = (status) => {
    const details = statusDetails[status] || {
      label: status,
      color: "blue",
    };

    return (
      <span className={`st-badge st-${details.color}`}>
        {details.label}
      </span>
    );
  };

  return (
    <div className="md-stock-transfers">
      <style>{`
        .md-stock-transfers {
          --st-primary: var(--primary);
          --st-text: var(--text-primary);
          --st-muted: var(--text-secondary);
          --st-border: var(--border-color);
          --st-card: var(--card-bg);
          --st-bg: var(--background);
          width: 100%;
          min-width: 0;
          color: var(--st-text);
          padding: 4px 0 35px;
        }

        .md-stock-transfers * {
          box-sizing: border-box;
        }

        .md-stock-transfers button,
        .md-stock-transfers input,
        .md-stock-transfers select,
        .md-stock-transfers textarea {
          font: inherit;
        }

        .st-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 16px;
          margin-bottom: 22px;
        }

        .st-title {
          font-size: 25px;
          font-weight: 750;
          letter-spacing: -0.7px;
          margin: 0 0 6px;
        }

        .st-subtitle {
          color: var(--st-muted);
          font-size: 13px;
          line-height: 1.6;
          margin: 0;
        }

        .st-button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          padding: 10px 14px;
          border: 1px solid var(--st-border);
          background: var(--st-card);
          color: var(--st-text);
          border-radius: 9px;
          font-size: 12px;
          font-weight: 650;
          cursor: pointer;
        }

        .st-button:hover {
          border-color: var(--st-primary);
        }

        .st-button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .st-primary {
          background: var(--st-primary);
          color: var(--text-inverse);
          border-color: var(--st-primary);
        }

        .st-danger {
          color: var(--danger);
          border-color: var(--danger-bg);
        }

        .st-preview {
          display: flex;
          gap: 11px;
          align-items: flex-start;
          padding: 13px 15px;
          border-radius: 10px;
          border: 1px solid var(--border-strong);
          background: var(--info-bg);
          color: var(--info);
          font-size: 12px;
          line-height: 1.6;
          margin-bottom: 21px;
        }

        .st-preview strong {
          display: block;
          margin-bottom: 2px;
        }

        .st-stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
          margin-bottom: 23px;
        }

        .st-stat {
          background: var(--st-card);
          border: 1px solid var(--st-border);
          border-radius: 12px;
          padding: 17px;
          min-width: 0;
        }

        .st-stat-label {
          color: var(--st-muted);
          font-size: 12px;
          margin-bottom: 10px;
        }

        .st-stat-value {
          font-size: 24px;
          font-weight: 750;
        }

        .st-stat-note {
          color: var(--st-muted);
          font-size: 11px;
          margin-top: 6px;
        }

        .st-panel {
          background: var(--st-card);
          border: 1px solid var(--st-border);
          border-radius: 12px;
          overflow: hidden;
        }

        .st-panel-heading {
          padding: 17px 18px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
          border-bottom: 1px solid var(--st-border);
        }

        .st-panel-heading h3 {
          font-size: 14px;
          font-weight: 750;
          margin: 0 0 4px;
        }

        .st-panel-heading p {
          color: var(--st-muted);
          font-size: 11px;
          margin: 0;
        }

        .st-tabs {
          display: flex;
          gap: 22px;
          padding: 0 18px;
          border-bottom: 1px solid var(--st-border);
          overflow-x: auto;
        }

        .st-tab {
          border: none;
          background: transparent;
          color: var(--st-muted);
          font-size: 12px;
          font-weight: 650;
          padding: 14px 2px;
          border-bottom: 2px solid transparent;
          white-space: nowrap;
          cursor: pointer;
        }

        .st-tab.active {
          color: var(--st-primary);
          border-bottom-color: var(--st-primary);
        }

        .st-filters {
          display: flex;
          flex-wrap: wrap;
          gap: 9px;
          padding: 14px 17px;
          border-bottom: 1px solid var(--st-border);
        }

        .st-input,
        .st-select,
        .st-textarea {
          width: 100%;
          min-width: 0;
          padding: 10px 11px;
          background: var(--st-card);
          color: var(--st-text);
          border: 1px solid var(--st-border);
          border-radius: 8px;
          font-size: 12px;
          outline: none;
        }

        .st-input:focus,
        .st-select:focus,
        .st-textarea:focus {
          border-color: var(--st-primary);
          box-shadow: 0 0 0 3px rgba(var(--primary-rgb), .09);
        }

        .st-search {
          flex: 1 1 220px;
          max-width: 350px;
        }

        .st-filter {
          flex: 0 1 180px;
        }

        .st-table-wrap {
          width: 100%;
          overflow-x: auto;
        }

        .st-table {
          width: 100%;
          min-width: 950px;
          border-collapse: collapse;
          text-align: left;
        }

        .st-table th {
          padding: 12px 14px;
          background: var(--st-bg);
          color: var(--st-muted);
          font-size: 10px;
          font-weight: 750;
          letter-spacing: .5px;
          text-transform: uppercase;
          white-space: nowrap;
        }

        .st-table td {
          padding: 14px;
          border-top: 1px solid var(--st-border);
          font-size: 12px;
          white-space: nowrap;
        }

        .st-table tbody tr:hover {
          background: var(--st-bg);
        }

        .st-product {
          font-weight: 700;
        }

        .st-muted {
          color: var(--st-muted);
          font-size: 11px;
          margin-top: 4px;
        }

        .st-badge {
          display: inline-flex;
          align-items: center;
          padding: 5px 8px;
          border-radius: 20px;
          font-size: 10px;
          font-weight: 750;
        }

        .st-orange {
          color: var(--warning);
          background: var(--warning-bg);
        }

        .st-blue {
          color: var(--info);
          background: var(--info-bg);
        }

        .st-green {
          color: var(--success);
          background: var(--success-bg);
        }

        .st-red {
          color: var(--danger);
          background: var(--danger-bg);
        }

        .st-empty {
          text-align: center;
          padding: 55px 20px;
        }

        .st-empty-icon {
          width: 54px;
          height: 54px;
          display: grid;
          place-items: center;
          margin: 0 auto 14px;
          border-radius: 15px;
          background: var(--st-bg);
          font-size: 24px;
        }

        .st-empty h3 {
          font-size: 14px;
          margin: 0 0 7px;
        }

        .st-empty p {
          color: var(--st-muted);
          font-size: 12px;
          line-height: 1.7;
          max-width: 420px;
          margin: 0 auto 17px;
        }

        .st-link {
          border: none;
          padding: 0;
          background: transparent;
          color: var(--st-primary);
          font-weight: 700;
          font-size: 11px;
          cursor: pointer;
        }

        .st-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 9999;
          background: var(--overlay);
          display: flex;
          justify-content: center;
          align-items: center;
          padding: 18px;
          overflow-y: auto;
        }

        .st-modal {
          width: 100%;
          max-width: 620px;
          max-height: calc(100vh - 36px);
          overflow-y: auto;
          background: var(--st-card);
          color: var(--st-text);
          border: 1px solid var(--st-border);
          border-radius: 15px;
          box-shadow: 0 20px 60px var(--shadow-color);
        }

        .st-modal-header {
          padding: 19px 21px;
          border-bottom: 1px solid var(--st-border);
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 15px;
        }

        .st-modal-header h2 {
          font-size: 17px;
          margin: 0 0 5px;
        }

        .st-modal-header p {
          font-size: 11px;
          color: var(--st-muted);
          line-height: 1.6;
          margin: 0;
        }

        .st-close {
          width: 32px;
          height: 32px;
          border: none;
          border-radius: 8px;
          background: var(--st-bg);
          color: var(--st-text);
          font-size: 19px;
          cursor: pointer;
        }

        .st-modal-body {
          padding: 20px;
        }

        .st-form-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 15px;
        }

        .st-field {
          min-width: 0;
        }

        .st-field.full {
          grid-column: 1 / -1;
        }

        .st-field label {
          display: block;
          font-size: 11px;
          font-weight: 700;
          margin-bottom: 7px;
        }

        .st-field label span {
          color: var(--danger);
        }

        .st-field small {
          display: block;
          font-size: 10px;
          color: var(--st-muted);
          margin-top: 5px;
          line-height: 1.5;
        }

        .st-textarea {
          resize: vertical;
          min-height: 80px;
        }

        .st-error {
          background: var(--danger-bg);
          color: var(--danger);
          border-radius: 8px;
          padding: 10px 12px;
          font-size: 11px;
          margin-bottom: 15px;
        }

        .st-info {
          grid-column: 1 / -1;
          padding: 12px;
          border-radius: 9px;
          border: 1px solid var(--border-strong);
          background: var(--info-bg);
          color: var(--info);
          font-size: 11px;
          line-height: 1.6;
        }

        .st-modal-footer {
          padding: 15px 20px;
          border-top: 1px solid var(--st-border);
          display: flex;
          justify-content: flex-end;
          gap: 9px;
          flex-wrap: wrap;
        }

        .st-detail-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }

        .st-detail {
          padding: 12px;
          background: var(--st-bg);
          border-radius: 9px;
          min-width: 0;
        }

        .st-detail.full {
          grid-column: 1 / -1;
        }

        .st-detail-label {
          font-size: 10px;
          color: var(--st-muted);
          margin-bottom: 6px;
        }

        .st-detail-value {
          font-size: 13px;
          font-weight: 700;
          overflow-wrap: anywhere;
        }

        .st-timeline {
          border-left: 2px solid var(--st-border);
          margin: 17px 0 0 7px;
          padding-left: 18px;
        }

        .st-timeline-item {
          position: relative;
          padding-bottom: 17px;
        }

        .st-timeline-item::before {
          content: "";
          position: absolute;
          left: -24px;
          top: 3px;
          width: 9px;
          height: 9px;
          border-radius: 50%;
          background: var(--st-primary);
        }

        .st-timeline-item strong {
          display: block;
          font-size: 12px;
          margin-bottom: 4px;
        }

        .st-timeline-item span {
          color: var(--st-muted);
          font-size: 10px;
        }

        .st-success {
          position: fixed;
          right: 22px;
          bottom: 22px;
          z-index: 10001;
          background: var(--success);
          color: var(--text-inverse);
          padding: 13px 17px;
          border-radius: 10px;
          font-size: 12px;
          font-weight: 650;
          box-shadow: 0 8px 25px var(--shadow-color);
        }

        @media (max-width: 900px) {
          .st-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 600px) {
          .st-header {
            flex-direction: column;
          }

          .st-header .st-button {
            width: 100%;
          }

          .st-title {
            font-size: 22px;
          }

          .st-stats {
            gap: 9px;
          }

          .st-stat {
            padding: 13px;
          }

          .st-stat-value {
            font-size: 20px;
          }

          .st-panel-heading {
            align-items: flex-start;
            flex-direction: column;
          }

          .st-form-grid {
            grid-template-columns: 1fr;
          }

          .st-field.full,
          .st-info {
            grid-column: auto;
          }

          .st-detail-grid {
            grid-template-columns: 1fr;
          }

          .st-detail.full {
            grid-column: auto;
          }

          .st-modal-backdrop {
            padding: 9px;
          }

          .st-modal {
            max-height: calc(100vh - 18px);
          }
        }
      `}</style>

      <div className="st-header">
        <div>
          <h1 className="st-title">Stock Transfers</h1>
          <p className="st-subtitle">
            Move inventory between authorised branches while preserving each source batch's original cost, selling price and expiry.
          </p>
        </div>

        <button
          className="st-button st-primary"
          onClick={openCreateModal}
        >
          + New Transfer
        </button>
      </div>

      {pageError && (
        <div className="st-preview" role="alert">
          <span>!</span><div>{pageError}</div>
        </div>
      )}
      {loading && (
        <div className="st-preview" role="status">
          <span>…</span><div>Loading business stock transfers…</div>
        </div>
      )}

      <div className="st-stats">
        <div className="st-stat">
          <div className="st-stat-label">Total transfers</div>
          <div className="st-stat-value">{summary.total}</div>
          <div className="st-stat-note">All recorded transfers</div>
        </div>
        <div className="st-stat">
          <div className="st-stat-label">Completed</div>
          <div className="st-stat-value">{summary.completed}</div>
          <div className="st-stat-note">Stock moved successfully</div>
        </div>
        <div className="st-stat">
          <div className="st-stat-label">Products moved</div>
          <div className="st-stat-value">{summary.products}</div>
          <div className="st-stat-note">Across completed transfers</div>
        </div>
        <div className="st-stat">
          <div className="st-stat-label">Total quantity moved</div>
          <div className="st-stat-value">{quantity(summary.quantity)}</div>
          <div className="st-stat-note">Units transferred</div>
        </div>
      </div>

      <div className="st-panel">
        <div className="st-panel-heading">
          <div>
            <h3>Transfer records</h3>
            <p>
              Monitor transfers between your business branches.
            </p>
          </div>

          <button
            className="st-button"
            onClick={exportCSV}
            disabled={filteredTransfers.length === 0}
          >
            ↓ Export CSV
          </button>
        </div>

        <div className="st-tabs">
          {[
            { id: "all", label: "All transfers" },
            { id: "completed", label: "Completed" },
          ].map((tab) => (
            <button
              key={tab.id}
              className={`st-tab ${
                activeTab === tab.id ? "active" : ""
              }`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="st-filters">
          <input
            className="st-input st-search"
            placeholder="Search product, reference or branch..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />

          <select
            className="st-select st-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="completed">Completed</option>
          </select>

          <select
            className="st-select st-filter"
            value={branchFilter}
            onChange={(event) => setBranchFilter(event.target.value)}
          >
            <option value="all">All branches</option>
            {branches.map((branch) => (
              <option key={branch} value={branch}>
                {branch}
              </option>
            ))}
          </select>
        </div>

        {filteredTransfers.length === 0 ? (
          <div className="st-empty">
            <div className="st-empty-icon">⇄</div>

            <h3>
              {transfers.length === 0
                ? "No stock transfers yet"
                : "No matching transfers"}
            </h3>

            <p>
              {transfers.length === 0
                ? "Create your first transfer to move products between branches. Transfers execute immediately and preserve the original batch prices."
                : "Try changing your search or filters."}
            </p>

            {transfers.length === 0 && (
              <button
                className="st-button st-primary"
                onClick={openCreateModal}
              >
                + Create First Transfer
              </button>
            )}
          </div>
        ) : (
          <div className="st-table-wrap">
            <table className="st-table">
              <thead>
                <tr>
                  <th>Transfer reference</th>
                  <th>Product</th>
                  <th>Source branch</th>
                  <th>Destination branch</th>
                  <th>Quantity</th>
                  <th>Transfer date</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {filteredTransfers.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="st-product">
                        {item.reference}
                      </div>
                      <div className="st-muted">{item.id}</div>
                    </td>

                    <td className="st-product">{item.product}</td>
                    <td>{item.sourceBranch}</td>
                    <td>{item.destinationBranch}</td>
                    <td>{quantity(item.quantity)}</td>
                    <td>{formatDate(item.transferDate)}</td>
                    <td>{renderStatus(item.status)}</td>

                    <td>
                      <button
                        className="st-link"
                        onClick={() => openTransferDetails(item)}
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* CREATE TRANSFER */}

      {showModal && (
        <div
          className="st-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeCreateModal();
            }
          }}
        >
          <form className="st-modal" onSubmit={createTransfer}>
            <div className="st-modal-header">
              <div>
                <h2>Create stock transfer</h2>
                <p>
                  Specify the product, source branch, destination and
                  quantity to transfer.
                </p>
              </div>

              <button
                type="button"
                className="st-close"
                onClick={closeCreateModal}
              >
                ×
              </button>
            </div>

            <div className="st-modal-body">
              {formError && (
                <div className="st-error">{formError}</div>
              )}

              <div className="st-form-grid">
                <div className="st-field full">
                  <label>
                    Product <span>*</span>
                  </label>
                  <select
                    className="st-select"
                    value={form.product}
                    onChange={(event) => updateForm("product", event.target.value)}
                    required
                  >
                    <option value="">Select a product</option>
                    {products.filter((product) => product.is_active).map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}{product.sku ? " · " + product.sku : ""}
                      </option>
                    ))}
                  </select>
                  <small>Select an existing product from your catalogue.</small>
                </div>

                <div className="st-field">
                  <label>
                    Source branch <span>*</span>
                  </label>
                  <select
                    className="st-select"
                    value={form.sourceBranch}
                    onChange={(event) => updateForm("sourceBranch", event.target.value)}
                    required
                  >
                    <option value="">Select source branch</option>
                    {branchOptions.filter((branch) => branch.is_active).map((branch) => (
                      <option key={branch.id} value={branch.id}>{branch.name}</option>
                    ))}
                  </select>
                </div>

                <div className="st-field">
                  <label>
                    Destination branch <span>*</span>
                  </label>
                  <select
                    className="st-select"
                    value={form.destinationBranch}
                    onChange={(event) => updateForm("destinationBranch", event.target.value)}
                    required
                  >
                    <option value="">Select destination branch</option>
                    {branchOptions.filter((branch) => branch.is_active).map((branch) => (
                      <option key={branch.id} value={branch.id}>{branch.name}</option>
                    ))}
                  </select>
                </div>

                <div className="st-field">
                  <label>
                    Quantity to transfer <span>*</span>
                  </label>
                  <input
                    className="st-input"
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={form.quantity}
                    onChange={(event) =>
                      updateForm("quantity", event.target.value)
                    }
                    placeholder="0.000"
                    required
                  />
                </div>

                <div className="st-field">
                  <label>Transfer processing</label>
                  <input className="st-input" value="Executed immediately when saved" disabled />
                </div>

                <div className="st-field full">
                  <label>Transfer reference</label>
                  <input
                    className="st-input"
                    value={form.reference}
                    onChange={(event) =>
                      updateForm("reference", event.target.value)
                    }
                    placeholder="Optional reference number"
                  />
                  <small>
                    If left blank, the system generates a transfer
                    reference.
                  </small>
                </div>

                <div className="st-field full">
                  <label>Notes</label>
                  <textarea
                    className="st-textarea"
                    value={form.notes}
                    onChange={(event) =>
                      updateForm("notes", event.target.value)
                    }
                    placeholder="Additional transfer instructions..."
                  />
                </div>

                <div className="st-info">
                  <strong>Immediate, batch-preserving transfer</strong>
                  <br />
                  Saving executes the transfer immediately. Source stock is reduced and destination batches inherit the original buying price, selling price and expiry details. Completed transfers cannot be cancelled from this screen.
                </div>
              </div>
            </div>

            <div className="st-modal-footer">
              <button
                type="button"
                className="st-button"
                onClick={closeCreateModal}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="st-button st-primary"
                disabled={saving}
              >
                {saving ? "Transferring…" : "Transfer Stock"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TRANSFER DETAILS */}

      {selectedTransfer && (
        <div
          className="st-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedTransfer(null);
            }
          }}
        >
          <div className="st-modal">
            <div className="st-modal-header">
              <div>
                <h2>Transfer details</h2>
                <p>
                  Review the completed stock movement and original batch lineage.
                </p>
              </div>

              <button
                className="st-close"
                onClick={() => setSelectedTransfer(null)}
              >
                ×
              </button>
            </div>

            <div className="st-modal-body">
              <div style={{ marginBottom: 17 }}>
                {renderStatus(selectedTransfer.status)}
              </div>

              <div className="st-detail-grid">
                <div className="st-detail">
                  <div className="st-detail-label">
                    Transfer reference
                  </div>
                  <div className="st-detail-value">
                    {selectedTransfer.reference}
                  </div>
                </div>

                <div className="st-detail">
                  <div className="st-detail-label">Transfer ID</div>
                  <div className="st-detail-value">
                    {selectedTransfer.id}
                  </div>
                </div>

                <div className="st-detail">
                  <div className="st-detail-label">Products transferred</div>
                  <div className="st-detail-value">
                    {selectedTransfer.product || "—"}
                  </div>
                </div>

                <div className="st-detail">
                  <div className="st-detail-label">Quantity</div>
                  <div className="st-detail-value">
                    {quantity(selectedTransfer.quantity)}
                  </div>
                </div>

                <div className="st-detail">
                  <div className="st-detail-label">
                    Source branch
                  </div>
                  <div className="st-detail-value">
                    {selectedTransfer.sourceBranch}
                  </div>
                </div>

                <div className="st-detail">
                  <div className="st-detail-label">
                    Destination branch
                  </div>
                  <div className="st-detail-value">
                    {selectedTransfer.destinationBranch}
                  </div>
                </div>

                <div className="st-detail">
                  <div className="st-detail-label">
                    Completed date
                  </div>
                  <div className="st-detail-value">
                    {formatDate(selectedTransfer.transferDate)}
                  </div>
                </div>

                <div className="st-detail">
                  <div className="st-detail-label">
                    Created on
                  </div>
                  <div className="st-detail-value">
                    {formatDateTime(selectedTransfer.createdAt)}
                  </div>
                </div>

                <div className="st-detail full">
                  <div className="st-detail-label">Notes</div>
                  <div className="st-detail-value">
                    {selectedTransfer.notes || "No additional notes."}
                  </div>
                </div>
              </div>

              <h3 style={{ fontSize: 13, margin: "22px 0 0" }}>
                Transfer timeline
              </h3>

              <div className="st-timeline">
                <div className="st-timeline-item">
                  <strong>Transfer initiated</strong>
                  <span>{formatDateTime(selectedTransfer.createdAt)}</span>
                </div>
                <div className="st-timeline-item">
                  <strong>Stock moved and received</strong>
                  <span>{formatDateTime(selectedTransfer.completedAt)}</span>
                </div>
              </div>

              <h3 style={{ fontSize: 13, margin: "22px 0 10px" }}>
                Transferred batch lines
              </h3>
              {selectedTransfer.items?.length ? (
                <div className="st-table-wrap">
                  <table className="st-table" style={{ minWidth: 620 }}>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Quantity</th>
                        <th>BP</th>
                        <th>SP</th>
                        <th>Source batch</th>
                        <th>Destination batch</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedTransfer.items.map((item) => (
                        <tr key={item.id}>
                          <td>{item.product_name}</td>
                          <td>{quantity(item.quantity)}</td>
                          <td>KSh {Number(item.buying_price || 0).toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
                          <td>KSh {Number(item.selling_price || 0).toLocaleString("en-KE", { minimumFractionDigits: 2 })}</td>
                          <td>{item.source_batch_number || "—"}</td>
                          <td>{item.destination_batch_number || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="st-muted">No transfer line details were returned.</p>
              )}
            </div>

            <div className="st-modal-footer">
              <button
                className="st-button"
                onClick={() => setSelectedTransfer(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="st-success">{successMessage}</div>
      )}
    </div>
  );
}
