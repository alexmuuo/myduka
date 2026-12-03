import { useCallback, useEffect, useMemo, useState } from "react";
import api from "../../api/api";

/*
  MYDUKA — INVENTORY MANAGEMENT

  IMPORTANT:
  Every stock receipt records its own:
  - Quantity
  - Buying price
  - Selling price
  - Supplier
  - Receiving branch
  - Date received
  - Invoice/reference
  - Notes

  Historical receipt prices are never overwritten.

  Quantities support up to 3 decimal places.
*/

const money = (value) =>
  Number(value || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const quantity = (value) =>
  Number(value || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });

const initialReceiptForm = {
  product: "",
  branch: "",
  quantity: "",
  buyingPrice: "",
  sellingPrice: "",
  batchNumber: "",
  expiryDate: "",
  reference: "",
  notes: "",
};

const initialAdjustForm = {
  branch: "",
  product: "",
  batch: "",
  direction: "remove",
  adjustmentType: "damage",
  quantity: "",
  reason: "",
};

const ADJUSTMENT_TYPE_OPTIONS = [
  { value: "damage", label: "Damaged or expired" },
  { value: "correction", label: "Stock count correction" },
  { value: "adjustment", label: "Other adjustment" },
];

export default function Inventory() {
  const businessId = localStorage.getItem("mydukaBusinessId");
  const [receipts, setReceipts] = useState([]);
  const [products, setProducts] = useState([]);
  const [branchOptions, setBranchOptions] = useState([]);
  const [stockLevels, setStockLevels] = useState([]);
  const [valuationRows, setValuationRows] = useState([]);
  const [batchRows, setBatchRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [activeTab, setActiveTab] = useState("overview");
  const [search, setSearch] = useState("");
  const [branchFilter, setBranchFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");

  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [showReceiptDetails, setShowReceiptDetails] = useState(null);

  const [receiptForm, setReceiptForm] = useState(initialReceiptForm);
  const [receiptError, setReceiptError] = useState("");

  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjustForm, setAdjustForm] = useState(initialAdjustForm);
  const [adjustError, setAdjustError] = useState("");
  const [savingAdjust, setSavingAdjust] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const loadInventory = useCallback(async () => {
    if (!businessId) {
      setLoadError("Select a business before managing inventory.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError("");

    try {
      const base = "/businesses/" + businessId;
      const [
        productsResponse,
        branchesResponse,
        stockResponse,
        valuationResponse,
        batchesResponse,
        receiptsResponse,
      ] = await Promise.all([
        api.get(base + "/products"),
        api.get(base + "/branches"),
        api.get(base + "/inventory/stock"),
        api.get(base + "/inventory/valuation"),
        api.get(base + "/inventory/batches", {
          params: { include_empty: true, limit: 200 },
        }),
        api.get(base + "/inventory/receipts", {
          params: { limit: 200 },
        }),
      ]);

      const rawBatches = Array.isArray(batchesResponse.data?.batches)
        ? batchesResponse.data.batches
        : [];
      const receiptHeaders = Array.isArray(receiptsResponse.data?.receipts)
        ? receiptsResponse.data.receipts
        : [];
      const receiptMap = new Map(
        receiptHeaders.map((receipt) => [receipt.id, receipt])
      );

      const normalizedBatches = rawBatches.map((batch) => {
        const header = receiptMap.get(batch.receipt_id) || {};
        return {
          id: batch.id,
          receiptId: batch.receipt_id,
          product: batch.product_name || "Unknown product",
          productId: batch.product_id,
          branch: batch.branch_name || "Unknown branch",
          branchId: batch.branch_id,
          quantity: Number(batch.quantity_received || 0),
          quantityRemaining: Number(batch.quantity_remaining || 0),
          buyingPrice: Number(batch.buying_price || 0),
          sellingPrice: Number(batch.selling_price || 0),
          batchNumber: batch.batch_number || "",
          expiryDate: batch.expiry_date || "",
          receivedDate: batch.received_at,
          createdAt: batch.received_at,
          reference: header.reference || batch.batch_number || "",
          supplier: header.supplier_name || "",
          notes: header.notes || "",
        };
      });

      setProducts(
        Array.isArray(productsResponse.data?.products)
          ? productsResponse.data.products
          : []
      );
      setBranchOptions(
        Array.isArray(branchesResponse.data?.branches)
          ? branchesResponse.data.branches
          : []
      );
      setStockLevels(
        Array.isArray(stockResponse.data?.stock)
          ? stockResponse.data.stock
          : []
      );
      setValuationRows(
        Array.isArray(valuationResponse.data?.valuation)
          ? valuationResponse.data.valuation
          : []
      );
      setBatchRows(rawBatches);
      setReceipts(normalizedBatches);
    } catch (requestError) {
      setLoadError(
        requestError?.response?.data?.message ||
        "Unable to load inventory data. Check your business access and try again."
      );
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory]);

  const stockRecords = useMemo(() => {
    return stockLevels.map((row) => {
      const valuation = valuationRows.find(
        (item) =>
          item.product_id === row.product_id &&
          item.branch_id === row.branch_id
      );
      const relatedBatches = batchRows.filter(
        (item) =>
          item.product_id === row.product_id &&
          item.branch_id === row.branch_id
      );
      const latestBatch = relatedBatches.reduce((latest, item) => {
        if (!latest) return item;
        return new Date(item.received_at || 0) > new Date(latest.received_at || 0)
          ? item
          : latest;
      }, null);
      const currentQuantity = Number(row.quantity || 0);
      const costValue = Number(valuation?.cost_value || 0);

      return {
        product: row.product_name || "Unknown product",
        productId: row.product_id,
        branch: row.branch_name || "Unknown branch",
        branchId: row.branch_id,
        stock: currentQuantity,
        totalBuyingValue: costValue,
        averageBuyingPrice: currentQuantity > 0 ? costValue / currentQuantity : 0,
        lastBuyingPrice: Number(latestBatch?.buying_price || 0),
        lastSellingPrice: Number(latestBatch?.selling_price || 0),
        lastReceived: latestBatch?.received_at || "",
        receipts: new Set(relatedBatches.map((item) => item.receipt_id)).size,
      };
    });
  }, [stockLevels, valuationRows, batchRows]);

  const branches = useMemo(
    () => branchOptions.map((branch) => branch.name),
    [branchOptions]
  );

  const filteredStock = useMemo(() => {
    return stockRecords.filter((item) => {
      const matchesSearch =
        item.product.toLowerCase().includes(search.toLowerCase()) ||
        item.branch.toLowerCase().includes(search.toLowerCase());

      const matchesBranch =
        branchFilter === "all" || item.branch === branchFilter;

      const matchesStock =
        stockFilter === "all" ||
        (stockFilter === "available" && item.stock > 0) ||
        (stockFilter === "out" && item.stock <= 0);

      return matchesSearch && matchesBranch && matchesStock;
    });
  }, [stockRecords, search, branchFilter, stockFilter]);

  const totalProducts = stockRecords.length;

  const totalUnits = stockRecords.reduce(
    (sum, item) => sum + item.stock,
    0
  );

  const totalStockValue = stockRecords.reduce(
    (sum, item) => sum + item.totalBuyingValue,
    0
  );

  const totalReceipts = new Set(receipts.map((item) => item.receiptId)).size;

  const ledger = useMemo(() => {
    const receiptEntries = receipts.map((item) => ({
      ...item,
      entryType: "receipt",
      sortDate: item.createdAt,
    }));

    return receiptEntries.sort(
      (a, b) => new Date(b.sortDate) - new Date(a.sortDate)
    );
  }, [receipts]);

  const filteredLedger = ledger.filter((item) => {
    const term = search.toLowerCase();

    return (
      item.product.toLowerCase().includes(term) ||
      item.branch.toLowerCase().includes(term) ||
      (item.reference || "").toLowerCase().includes(term) ||
      (item.supplier || "").toLowerCase().includes(term)
    );
  });

  const showSuccess = (message) => {
    setSuccessMessage(message);

    window.setTimeout(() => {
      setSuccessMessage("");
    }, 3500);
  };

  const updateReceiptForm = (field, value) => {
    setReceiptForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const submitReceipt = async (event) => {
    event.preventDefault();
    setReceiptError("");

    const productId = receiptForm.product;
    const branchId = receiptForm.branch;
    const qty = Number(receiptForm.quantity);
    const bp = Number(receiptForm.buyingPrice);
    const sp = Number(receiptForm.sellingPrice);

    if (!productId || !branchId) {
      setReceiptError("Select both a product and receiving branch.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setReceiptError("Enter a valid quantity greater than zero.");
      return;
    }
    if (!Number.isFinite(bp) || bp < 0) {
      setReceiptError("Enter a valid buying price.");
      return;
    }
    if (!Number.isFinite(sp) || sp < 0) {
      setReceiptError("Enter a valid selling price.");
      return;
    }
    if (!businessId) {
      setReceiptError("Select a business before receiving stock.");
      return;
    }

    setSavingReceipt(true);
    try {
      const payload = {
        branch_id: branchId,
        reference: receiptForm.reference.trim() || null,
        notes: receiptForm.notes.trim() || null,
        items: [{
          product_id: productId,
          quantity: qty,
          buying_price: bp,
          selling_price: sp,
          batch_number: receiptForm.batchNumber.trim() || null,
          expiry_date: receiptForm.expiryDate || null,
        }],
      };

      const { data } = await api.post(
        "/businesses/" + businessId + "/inventory/receipts",
        payload
      );

      await loadInventory();
      setReceiptForm(initialReceiptForm);
      setShowReceiptModal(false);
      showSuccess(data?.message || "Stock received and batch recorded successfully.");
    } catch (requestError) {
      setReceiptError(
        requestError?.response?.data?.message ||
        "Unable to record this stock receipt. Please try again."
      );
    } finally {
      setSavingReceipt(false);
    }
  };

  const openReceiptModal = () => {
    setReceiptError("");
    setReceiptForm(initialReceiptForm);
    setShowReceiptModal(true);
  };

  const updateAdjustForm = (field, value) => {
    setAdjustForm((previous) => {
      const next = { ...previous, [field]: value };
      if (field === "branch" || field === "product") next.batch = "";
      if (field === "direction" && value === "add" && previous.adjustmentType === "damage") {
        next.adjustmentType = "correction";
      }
      if (field === "adjustmentType" && value === "damage") next.direction = "remove";
      return next;
    });
  };

  const openAdjustModal = () => {
    setAdjustError("");
    setAdjustForm(initialAdjustForm);
    setShowAdjustModal(true);
  };

  const adjustBatches = batchRows.filter(
    (batch) =>
      batch.branch_id === adjustForm.branch &&
      batch.product_id === adjustForm.product &&
      (adjustForm.direction === "add" || Number(batch.quantity_remaining || 0) > 0)
  );
  const selectedBatch = adjustBatches.find((batch) => batch.id === adjustForm.batch);

  const submitAdjustment = async (event) => {
    event.preventDefault();
    setAdjustError("");

    const qty = Number(adjustForm.quantity);

    if (!adjustForm.branch || !adjustForm.product || !adjustForm.batch) {
      setAdjustError("Select a branch, a product and the batch to adjust.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setAdjustError("Enter a quantity greater than zero.");
      return;
    }
    if (
      adjustForm.direction === "remove" &&
      selectedBatch &&
      qty > Number(selectedBatch.quantity_remaining || 0)
    ) {
      setAdjustError("You cannot remove more than the " + quantity(selectedBatch.quantity_remaining) + " left in this batch.");
      return;
    }
    if (adjustForm.reason.trim().length < 3) {
      setAdjustError("Give a short reason (at least 3 characters).");
      return;
    }
    if (!businessId) {
      setAdjustError("Select a business before adjusting stock.");
      return;
    }

    setSavingAdjust(true);
    try {
      const { data } = await api.post(
        "/businesses/" + businessId + "/inventory/adjustments",
        {
          branch_id: adjustForm.branch,
          adjustment_type: adjustForm.adjustmentType,
          reason: adjustForm.reason.trim(),
          items: [{
            product_id: adjustForm.product,
            batch_id: adjustForm.batch,
            quantity_change: adjustForm.direction === "remove" ? -qty : qty,
          }],
        }
      );

      await loadInventory();
      setShowAdjustModal(false);
      showSuccess(data?.message || "Stock adjusted successfully.");
    } catch (requestError) {
      setAdjustError(
        requestError?.response?.data?.message ||
        "Unable to adjust this stock. Please try again."
      );
    } finally {
      setSavingAdjust(false);
    }
  };

  const formatDate = (date) => {
    if (!date) return "—";

    return new Date(date).toLocaleDateString("en-KE", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };

  const tabs = [
    { id: "overview", label: "Stock Overview" },
    { id: "receipts", label: "Stock Receipts" },
    { id: "history", label: "Stock History" },
  ];

  return (
    <div className="md-inventory">
      <style>{`
        .md-inventory {
          --inv-primary: var(--primary);
          --inv-text: var(--text-primary);
          --inv-muted: var(--text-secondary);
          --inv-border: var(--border-color);
          --inv-card: var(--card-bg);
          --inv-bg: var(--background);
          color: var(--inv-text);
          width: 100%;
          min-width: 0;
          padding: 4px 0 35px;
        }

        .md-inventory * {
          box-sizing: border-box;
        }

        .md-inventory button,
        .md-inventory input,
        .md-inventory select,
        .md-inventory textarea {
          font: inherit;
        }

        .md-inventory button {
          cursor: pointer;
        }

        .inv-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 18px;
          margin-bottom: 22px;
        }

        .inv-title {
          font-size: 25px;
          font-weight: 750;
          letter-spacing: -0.7px;
          margin: 0 0 6px;
        }

        .inv-subtitle {
          color: var(--inv-muted);
          font-size: 13px;
          margin: 0;
          line-height: 1.6;
        }

        .inv-actions {
          display: flex;
          gap: 9px;
          flex-wrap: wrap;
        }

        .inv-btn {
          border: 1px solid var(--inv-border);
          background: var(--inv-card);
          color: var(--inv-text);
          padding: 10px 14px;
          border-radius: 9px;
          font-size: 12px;
          font-weight: 650;
          display: inline-flex;
          justify-content: center;
          align-items: center;
          gap: 7px;
          transition: 0.15s ease;
        }

        .inv-btn:hover {
          transform: translateY(-1px);
          border-color: var(--inv-primary);
        }

        .inv-btn-primary {
          background: var(--inv-primary);
          border-color: var(--inv-primary);
          color: var(--text-inverse);
        }

        .inv-btn-primary:hover {
          opacity: 0.92;
        }

        .inv-btn-danger {
          color: var(--danger);
        }

        .inv-preview {
          display: flex;
          align-items: flex-start;
          gap: 11px;
          padding: 13px 15px;
          border-radius: 10px;
          border: 1px solid var(--border-strong);
          background: var(--info-bg);
          color: var(--info);
          font-size: 12px;
          line-height: 1.6;
          margin-bottom: 21px;
        }

        .inv-preview strong {
          display: block;
          margin-bottom: 2px;
        }

        .inv-stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
          margin-bottom: 23px;
        }

        .inv-stat {
          background: var(--inv-card);
          border: 1px solid var(--inv-border);
          border-radius: 12px;
          padding: 17px;
          min-width: 0;
        }

        .inv-stat-label {
          color: var(--inv-muted);
          font-size: 12px;
          margin-bottom: 10px;
        }

        .inv-stat-value {
          font-size: 23px;
          font-weight: 750;
          letter-spacing: -0.5px;
          overflow-wrap: anywhere;
        }

        .inv-stat-note {
          color: var(--inv-muted);
          font-size: 11px;
          margin-top: 6px;
        }

        .inv-tabs {
          display: flex;
          gap: 23px;
          border-bottom: 1px solid var(--inv-border);
          margin-bottom: 19px;
          overflow-x: auto;
        }

        .inv-tab {
          border: none;
          background: transparent;
          color: var(--inv-muted);
          padding: 0 2px 13px;
          font-size: 13px;
          font-weight: 650;
          white-space: nowrap;
          border-bottom: 2px solid transparent;
        }

        .inv-tab.active {
          color: var(--inv-primary);
          border-bottom-color: var(--inv-primary);
        }

        .inv-panel {
          background: var(--inv-card);
          border: 1px solid var(--inv-border);
          border-radius: 12px;
          overflow: hidden;
        }

        .inv-panel-heading {
          padding: 17px 18px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
          border-bottom: 1px solid var(--inv-border);
        }

        .inv-panel-heading h3 {
          font-size: 14px;
          font-weight: 750;
          margin: 0 0 4px;
        }

        .inv-panel-heading p {
          font-size: 11px;
          color: var(--inv-muted);
          margin: 0;
        }

        .inv-filters {
          display: flex;
          flex-wrap: wrap;
          gap: 9px;
          padding: 14px 17px;
          border-bottom: 1px solid var(--inv-border);
        }

        .inv-input,
        .inv-select,
        .inv-textarea {
          width: 100%;
          min-width: 0;
          padding: 10px 11px;
          background: var(--inv-card);
          color: var(--inv-text);
          border: 1px solid var(--inv-border);
          border-radius: 8px;
          outline: none;
          font-size: 12px;
        }

        .inv-input:focus,
        .inv-select:focus,
        .inv-textarea:focus {
          border-color: var(--inv-primary);
          box-shadow: 0 0 0 3px rgba(var(--primary-rgb), 0.09);
        }

        .inv-search {
          flex: 1 1 220px;
          max-width: 340px;
        }

        .inv-filter-select {
          flex: 0 1 175px;
        }

        .inv-table-wrap {
          width: 100%;
          overflow-x: auto;
        }

        .inv-table {
          width: 100%;
          border-collapse: collapse;
          text-align: left;
          min-width: 780px;
        }

        .inv-table th {
          background: var(--inv-bg);
          color: var(--inv-muted);
          font-size: 10px;
          font-weight: 750;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          padding: 12px 15px;
          white-space: nowrap;
        }

        .inv-table td {
          padding: 14px 15px;
          font-size: 12px;
          border-top: 1px solid var(--inv-border);
          white-space: nowrap;
        }

        .inv-table tbody tr:hover {
          background: var(--inv-bg);
        }

        .inv-main-cell {
          font-weight: 700;
          color: var(--inv-text);
        }

        .inv-secondary-cell {
          color: var(--inv-muted);
          font-size: 11px;
          margin-top: 4px;
        }

        .inv-badge {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 5px 8px;
          border-radius: 20px;
          font-size: 10px;
          font-weight: 750;
        }

        .inv-badge-green {
          background: var(--success-bg);
          color: var(--success);
        }

        .inv-badge-red {
          background: var(--danger-bg);
          color: var(--danger);
        }

        .inv-badge-blue {
          background: var(--info-bg);
          color: var(--info);
        }

        .inv-empty {
          text-align: center;
          padding: 54px 20px;
        }

        .inv-empty-icon {
          width: 53px;
          height: 53px;
          border-radius: 14px;
          background: var(--inv-bg);
          display: grid;
          place-items: center;
          margin: 0 auto 14px;
          font-size: 23px;
        }

        .inv-empty h3 {
          font-size: 14px;
          margin: 0 0 7px;
        }

        .inv-empty p {
          font-size: 12px;
          color: var(--inv-muted);
          line-height: 1.6;
          max-width: 390px;
          margin: 0 auto 17px;
        }

        .inv-modal-backdrop {
          position: fixed;
          inset: 0;
          background: var(--overlay);
          z-index: 9999;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 18px;
          overflow-y: auto;
        }

        .inv-modal {
          background: var(--inv-card);
          color: var(--inv-text);
          width: 100%;
          max-width: 650px;
          border-radius: 15px;
          border: 1px solid var(--inv-border);
          box-shadow: 0 20px 60px var(--shadow-color);
          max-height: calc(100vh - 36px);
          overflow-y: auto;
        }

        .inv-modal-header {
          padding: 19px 21px;
          border-bottom: 1px solid var(--inv-border);
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 15px;
        }

        .inv-modal-header h2 {
          font-size: 17px;
          margin: 0 0 5px;
        }

        .inv-modal-header p {
          font-size: 11px;
          color: var(--inv-muted);
          margin: 0;
          line-height: 1.5;
        }

        .inv-close {
          border: none;
          background: var(--inv-bg);
          color: var(--inv-text);
          border-radius: 8px;
          width: 32px;
          height: 32px;
          font-size: 19px;
        }

        .inv-modal-body {
          padding: 20px;
        }

        .inv-form-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 15px;
        }

        .inv-field {
          min-width: 0;
        }

        .inv-field.full {
          grid-column: 1 / -1;
        }

        .inv-field label {
          display: block;
          font-size: 11px;
          font-weight: 700;
          margin-bottom: 7px;
        }

        .inv-field label span {
          color: var(--danger);
        }

        .inv-field small {
          display: block;
          font-size: 10px;
          color: var(--inv-muted);
          margin-top: 5px;
          line-height: 1.5;
        }

        .inv-textarea {
          resize: vertical;
          min-height: 75px;
        }

        .inv-price-note {
          grid-column: 1 / -1;
          border: 1px solid var(--border-strong);
          background: var(--info-bg);
          color: var(--info);
          border-radius: 9px;
          padding: 12px;
          font-size: 11px;
          line-height: 1.6;
        }

        .inv-error {
          padding: 10px 12px;
          border-radius: 8px;
          background: var(--danger-bg);
          color: var(--danger);
          font-size: 11px;
          margin-bottom: 14px;
        }

        .inv-modal-footer {
          padding: 15px 20px;
          display: flex;
          justify-content: flex-end;
          gap: 9px;
          border-top: 1px solid var(--inv-border);
        }

        .inv-success {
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

        .inv-detail-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 13px;
        }

        .inv-detail {
          background: var(--inv-bg);
          border-radius: 9px;
          padding: 12px;
          min-width: 0;
        }

        .inv-detail-label {
          font-size: 10px;
          color: var(--inv-muted);
          margin-bottom: 6px;
        }

        .inv-detail-value {
          font-size: 13px;
          font-weight: 700;
          overflow-wrap: anywhere;
        }

        @media (max-width: 900px) {
          .inv-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 600px) {
          .inv-header {
            flex-direction: column;
          }

          .inv-actions {
            width: 100%;
          }

          .inv-actions .inv-btn {
            flex: 1;
          }

          .inv-title {
            font-size: 22px;
          }

          .inv-stats {
            gap: 9px;
          }

          .inv-stat {
            padding: 13px;
          }

          .inv-stat-value {
            font-size: 19px;
          }

          .inv-panel-heading {
            align-items: flex-start;
            flex-direction: column;
          }

          .inv-form-grid {
            grid-template-columns: 1fr;
          }

          .inv-field.full,
          .inv-price-note {
            grid-column: auto;
          }

          .inv-modal-backdrop {
            padding: 9px;
            align-items: flex-start;
          }

          .inv-modal {
            margin: auto 0;
            max-height: calc(100vh - 18px);
          }

          .inv-modal-body {
            padding: 15px;
          }

          .inv-detail-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      <div className="inv-header">
        <div>
          <h1 className="inv-title">Inventory</h1>
          <p className="inv-subtitle">
            Manage stock across your branches and preserve the exact prices recorded for every received batch.
          </p>
        </div>

        <div className="inv-actions">
          <button className="inv-btn" onClick={openAdjustModal}>
            ± Adjust Stock
          </button>

          <button
            className="inv-btn inv-btn-primary"
            onClick={openReceiptModal}
          >
            + Receive Stock
          </button>
        </div>
      </div>

      {loadError && (
        <div className="inv-preview" role="alert">
          <span>!</span>
          <div>{loadError}</div>
        </div>
      )}
      {loading && (
        <div className="inv-preview" role="status">
          <span>…</span>
          <div>Loading live stock levels, batches and valuation…</div>
        </div>
      )}

      <div className="inv-stats">
        <div className="inv-stat">
          <div className="inv-stat-label">Product / branch records</div>
          <div className="inv-stat-value">{totalProducts}</div>
          <div className="inv-stat-note">Inventory records created</div>
        </div>

        <div className="inv-stat">
          <div className="inv-stat-label">Total units in stock</div>
          <div className="inv-stat-value">{quantity(totalUnits)}</div>
          <div className="inv-stat-note">Across recorded branches</div>
        </div>

        <div className="inv-stat">
          <div className="inv-stat-label">Stock value at purchase</div>
          <div className="inv-stat-value">KSh {money(totalStockValue)}</div>
          <div className="inv-stat-note">Based on recorded receipts</div>
        </div>

        <div className="inv-stat">
          <div className="inv-stat-label">Stock receipts</div>
          <div className="inv-stat-value">
            {totalReceipts}
          </div>
          <div className="inv-stat-note">
            {totalReceipts} recorded receipts
          </div>
        </div>
      </div>

      <div className="inv-tabs">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            className={`inv-tab ${activeTab === tab.id ? "active" : ""}`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === "overview" && (
        <div className="inv-panel">
          <div className="inv-panel-heading">
            <div>
              <h3>Current stock levels</h3>
              <p>
                Stock is tracked separately for each product and branch.
              </p>
            </div>

            <button
              className="inv-btn inv-btn-primary"
              onClick={openReceiptModal}
            >
              + Receive Stock
            </button>
          </div>

          <div className="inv-filters">
            <input
              className="inv-input inv-search"
              placeholder="Search product or branch..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />

            <select
              aria-label="Filter by branch"
              className="inv-select inv-filter-select"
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

            <select
              aria-label="Filter by stock level"
              className="inv-select inv-filter-select"
              value={stockFilter}
              onChange={(event) => setStockFilter(event.target.value)}
            >
              <option value="all">All stock levels</option>
              <option value="available">Available stock</option>
              <option value="out">Out of stock</option>
            </select>
          </div>

          {filteredStock.length === 0 ? (
            <div className="inv-empty">
              <div className="inv-empty-icon">▤</div>
              <h3>
                {stockRecords.length === 0
                  ? "Your inventory is empty"
                  : "No matching stock records"}
              </h3>
              <p>
                {stockRecords.length === 0
                  ? "Receive your first stock delivery to start tracking product quantities, buying prices and selling prices."
                  : "Try changing your search or filters."}
              </p>

              {stockRecords.length === 0 && (
                <button
                  className="inv-btn inv-btn-primary"
                  onClick={openReceiptModal}
                >
                  + Receive Your First Stock
                </button>
              )}
            </div>
          ) : (
            <div className="inv-table-wrap">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Branch</th>
                    <th>Quantity available</th>
                    <th>Average buying price</th>
                    <th>Latest selling price</th>
                    <th>Stock value</th>
                    <th>Last received</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredStock.map((item, index) => (
                    <tr key={`${item.product}-${item.branch}-${index}`}>
                      <td>
                        <div className="inv-main-cell">{item.product}</div>
                        <div className="inv-secondary-cell">
                          {item.receipts} stock receipt
                          {item.receipts === 1 ? "" : "s"}
                        </div>
                      </td>

                      <td>{item.branch}</td>

                      <td>
                        <span
                          className={`inv-badge ${
                            item.stock > 0
                              ? "inv-badge-green"
                              : "inv-badge-red"
                          }`}
                        >
                          {quantity(item.stock)}
                        </span>
                      </td>

                      <td>KSh {money(item.averageBuyingPrice)}</td>

                      <td>KSh {money(item.lastSellingPrice)}</td>

                      <td>
                        KSh {money(item.totalBuyingValue)}
                      </td>

                      <td>{formatDate(item.lastReceived)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "receipts" && (
        <div className="inv-panel">
          <div className="inv-panel-heading">
            <div>
              <h3>Stock receipts</h3>
              <p>
                Each delivery has its own buying and selling price records.
              </p>
            </div>

            <button
              className="inv-btn inv-btn-primary"
              onClick={openReceiptModal}
            >
              + Record Stock Receipt
            </button>
          </div>

          {receipts.length === 0 ? (
            <div className="inv-empty">
              <div className="inv-empty-icon">↓</div>
              <h3>No stock receipts yet</h3>
              <p>
                Every new delivery will appear here with its own BP, SP,
                quantity, batch number, expiry date and reference details.
              </p>
              <button
                className="inv-btn inv-btn-primary"
                onClick={openReceiptModal}
              >
                + Record First Receipt
              </button>
            </div>
          ) : (
            <div className="inv-table-wrap">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>Receipt reference</th>
                    <th>Product</th>
                    <th>Branch</th>
                    <th>Quantity</th>
                    <th>Buying price</th>
                    <th>Selling price</th>
                    <th>Batch number</th>
                    <th>Date received</th>
                  </tr>
                </thead>

                <tbody>
                  {[...receipts]
                    .reverse()
                    .map((item) => (
                      <tr key={item.id}>
                        <td>
                          <button
                            className="inv-btn"
                            onClick={() => setShowReceiptDetails(item)}
                          >
                            {item.reference || item.id}
                          </button>
                        </td>

                        <td className="inv-main-cell">{item.product}</td>
                        <td>{item.branch}</td>
                        <td>{quantity(item.quantity)}</td>
                        <td>KSh {money(item.buyingPrice)}</td>
                        <td>KSh {money(item.sellingPrice)}</td>
                        <td>{item.batchNumber || "—"}</td>
                        <td>{formatDate(item.receivedDate)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === "history" && (
        <div className="inv-panel">
          <div className="inv-panel-heading">
            <div>
              <h3>Stock movement history</h3>
              <p>
                A chronological record of stock receipts and their batch-level prices.
              </p>
            </div>
          </div>

          <div className="inv-filters">
            <input
              className="inv-input inv-search"
              placeholder="Search transactions..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          {filteredLedger.length === 0 ? (
            <div className="inv-empty">
              <div className="inv-empty-icon">◷</div>
              <h3>No stock movements recorded</h3>
              <p>
                Each received batch will appear here with its original buying and selling prices.
              </p>
            </div>
          ) : (
            <div className="inv-table-wrap">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>Transaction</th>
                    <th>Product</th>
                    <th>Branch</th>
                    <th>Movement</th>
                    <th>Quantity</th>
                    <th>BP</th>
                    <th>SP</th>
                    <th>Reference / reason</th>
                    <th>Date</th>
                  </tr>
                </thead>

                <tbody>
                  {filteredLedger.map((item) => {
                    const isReceipt = item.entryType === "receipt";

                    return (
                      <tr key={item.id}>
                        <td>
                          <span
                            className={`inv-badge ${
                              isReceipt
                                ? "inv-badge-blue"
                                : "inv-badge-green"
                            }`}
                          >
                            {isReceipt ? "Stock in" : "Adjustment"}
                          </span>
                        </td>

                        <td className="inv-main-cell">{item.product}</td>
                        <td>{item.branch}</td>

                        <td>
                          {isReceipt
                            ? "Received"
                            : item.type === "increase"
                            ? "Increase"
                            : "Decrease"}
                        </td>

                        <td>
                          {isReceipt
                            ? `+${quantity(item.quantity)}`
                            : item.type === "increase"
                            ? `+${quantity(item.quantity)}`
                            : `-${quantity(item.quantity)}`}
                        </td>

                        <td>
                          {isReceipt
                            ? `KSh ${money(item.buyingPrice)}`
                            : "—"}
                        </td>

                        <td>
                          {isReceipt
                            ? `KSh ${money(item.sellingPrice)}`
                            : "—"}
                        </td>

                        <td>
                          {isReceipt
                            ? item.reference || item.batchNumber || "—"
                            : item.reason}
                        </td>

                        <td>
                          {formatDate(
                            isReceipt ? item.receivedDate : item.createdAt
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ADJUST STOCK MODAL */}

      {showAdjustModal && (
        <div
          className="inv-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowAdjustModal(false);
            }
          }}
        >
          <form className="inv-modal" onSubmit={submitAdjustment}>
            <div className="inv-modal-header">
              <div>
                <h2>Adjust stock</h2>
                <p>
                  Remove damaged or expired stock, or correct a count. Every
                  change is applied to one batch and recorded in stock history.
                </p>
              </div>

              <button
                type="button"
                className="inv-close"
                aria-label="Close"
                onClick={() => setShowAdjustModal(false)}
              >
                ×
              </button>
            </div>

            <div className="inv-modal-body">
              {adjustError && <div className="inv-error" role="alert">{adjustError}</div>}

              <div className="inv-form-grid">
                <div className="inv-field">
                  <label htmlFor="adj-branch">Branch <span>*</span></label>
                  <select
                    id="adj-branch"
                    className="inv-select"
                    value={adjustForm.branch}
                    onChange={(event) => updateAdjustForm("branch", event.target.value)}
                    required
                  >
                    <option value="">Select branch</option>
                    {branchOptions.filter((branch) => branch.is_active).map((branch) => (
                      <option key={branch.id} value={branch.id}>{branch.name}</option>
                    ))}
                  </select>
                </div>

                <div className="inv-field">
                  <label htmlFor="adj-product">Product <span>*</span></label>
                  <select
                    id="adj-product"
                    className="inv-select"
                    value={adjustForm.product}
                    onChange={(event) => updateAdjustForm("product", event.target.value)}
                    required
                  >
                    <option value="">Select a product</option>
                    {products.filter((product) => product.is_active).map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}{product.sku ? " · " + product.sku : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="inv-field full">
                  <label htmlFor="adj-batch">Batch <span>*</span></label>
                  <select
                    id="adj-batch"
                    className="inv-select"
                    value={adjustForm.batch}
                    onChange={(event) => updateAdjustForm("batch", event.target.value)}
                    disabled={!adjustForm.branch || !adjustForm.product}
                    required
                  >
                    <option value="">
                      {adjustBatches.length || !adjustForm.branch || !adjustForm.product
                        ? "Select a batch"
                        : "No batches with stock here"}
                    </option>
                    {adjustBatches.map((batch) => (
                      <option key={batch.id} value={batch.id}>
                        {(batch.batch_number || "No batch no.") +
                          " · " + quantity(batch.quantity_remaining) + " left" +
                          (batch.expiry_date ? " · expires " + formatDate(batch.expiry_date) : "")}
                      </option>
                    ))}
                  </select>
                  <small>Choose the batch that was actually affected.</small>
                </div>

                <div className="inv-field">
                  <label htmlFor="adj-type">Reason type <span>*</span></label>
                  <select
                    id="adj-type"
                    className="inv-select"
                    value={adjustForm.adjustmentType}
                    onChange={(event) => updateAdjustForm("adjustmentType", event.target.value)}
                  >
                    {ADJUSTMENT_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>

                <div className="inv-field">
                  <label htmlFor="adj-direction">Change <span>*</span></label>
                  <select
                    id="adj-direction"
                    className="inv-select"
                    value={adjustForm.direction}
                    onChange={(event) => updateAdjustForm("direction", event.target.value)}
                  >
                    <option value="remove">Remove stock</option>
                    <option value="add" disabled={adjustForm.adjustmentType === "damage"}>
                      Add stock
                    </option>
                  </select>
                </div>

                <div className="inv-field">
                  <label htmlFor="adj-quantity">Quantity <span>*</span></label>
                  <input
                    id="adj-quantity"
                    className="inv-input"
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={adjustForm.quantity}
                    onChange={(event) => updateAdjustForm("quantity", event.target.value)}
                    placeholder="0.000"
                    required
                  />
                </div>

                <div className="inv-field full">
                  <label htmlFor="adj-reason">Reason <span>*</span></label>
                  <textarea
                    id="adj-reason"
                    className="inv-textarea"
                    value={adjustForm.reason}
                    onChange={(event) => updateAdjustForm("reason", event.target.value)}
                    placeholder="e.g. Cartons crushed in delivery, or recount found 3 fewer"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="inv-modal-footer">
              <button type="button" className="inv-btn" onClick={() => setShowAdjustModal(false)}>
                Cancel
              </button>
              <button type="submit" className="inv-btn inv-btn-primary" disabled={savingAdjust}>
                {savingAdjust ? "Saving…" : "Save Adjustment"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* RECEIVE STOCK MODAL */}

      {showReceiptModal && (
        <div
          className="inv-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowReceiptModal(false);
            }
          }}
        >
          <form className="inv-modal" onSubmit={submitReceipt}>
            <div className="inv-modal-header">
              <div>
                <h2>Receive new stock</h2>
                <p>
                  Record the delivery and the prices applicable to this
                  specific stock batch.
                </p>
              </div>

              <button
                type="button"
                className="inv-close"
                onClick={() => setShowReceiptModal(false)}
              >
                ×
              </button>
            </div>

            <div className="inv-modal-body">
              {receiptError && (
                <div className="inv-error">{receiptError}</div>
              )}

              <div className="inv-form-grid">
                <div className="inv-field">
                  <label>
                    Product name <span>*</span>
                  </label>
                  <select
                    className="inv-select"
                    value={receiptForm.product}
                    onChange={(event) =>
                      updateReceiptForm("product", event.target.value)
                    }
                    required
                  >
                    <option value="">Select a product</option>
                    {products.filter((product) => product.is_active).map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}{product.sku ? " · " + product.sku : ""}
                      </option>
                    ))}
                  </select>
                  <small>Choose a product from this business catalogue.</small>
                </div>

                <div className="inv-field">
                  <label>
                    Receiving branch <span>*</span>
                  </label>
                  <select
                    className="inv-select"
                    value={receiptForm.branch}
                    onChange={(event) =>
                      updateReceiptForm("branch", event.target.value)
                    }
                    required
                  >
                    <option value="">Select receiving branch</option>
                    {branchOptions.filter((branch) => branch.is_active).map((branch) => (
                      <option key={branch.id} value={branch.id}>{branch.name}</option>
                    ))}
                  </select>
                  <small>Stock is recorded against the selected branch.</small>
                </div>

                <div className="inv-field">
                  <label>
                    Quantity received <span>*</span>
                  </label>
                  <input
                    className="inv-input"
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={receiptForm.quantity}
                    onChange={(event) =>
                      updateReceiptForm("quantity", event.target.value)
                    }
                    placeholder="0.000"
                    required
                  />
                </div>

                <div className="inv-field">
                  <label>Batch number</label>
                  <input
                    className="inv-input"
                    value={receiptForm.batchNumber}
                    onChange={(event) =>
                      updateReceiptForm("batchNumber", event.target.value)
                    }
                    placeholder="Optional supplier batch number"
                  />
                </div>
                <div className="inv-field">
                  <label>Expiry date</label>
                  <input
                    className="inv-input"
                    type="date"
                    value={receiptForm.expiryDate}
                    onChange={(event) =>
                      updateReceiptForm("expiryDate", event.target.value)
                    }
                  />
                </div>

                <div className="inv-field">
                  <label>
                    Buying price per unit (BP) <span>*</span>
                  </label>
                  <input
                    className="inv-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={receiptForm.buyingPrice}
                    onChange={(event) =>
                      updateReceiptForm("buyingPrice", event.target.value)
                    }
                    placeholder="0.00"
                    required
                  />
                </div>

                <div className="inv-field">
                  <label>
                    Selling price per unit (SP) <span>*</span>
                  </label>
                  <input
                    className="inv-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={receiptForm.sellingPrice}
                    onChange={(event) =>
                      updateReceiptForm("sellingPrice", event.target.value)
                    }
                    placeholder="0.00"
                    required
                  />
                </div>

                <div className="inv-price-note">
                  <strong>Important: historical price tracking</strong>
                  <br />
                  BP and SP are saved against this individual receipt.
                  Changing prices on future receipts will not change the
                  prices recorded here.
                </div>

                <div className="inv-field">
                  <label>Receipt date</label>
                  <input className="inv-input" value="Recorded automatically when saved" disabled />
                </div>

                <div className="inv-field">
                  <label>Invoice / reference number</label>
                  <input
                    className="inv-input"
                    value={receiptForm.reference}
                    onChange={(event) =>
                      updateReceiptForm("reference", event.target.value)
                    }
                    placeholder="e.g. INV-00125"
                  />
                </div>

                <div className="inv-field full">
                  <label>Notes</label>
                  <textarea
                    className="inv-textarea"
                    value={receiptForm.notes}
                    onChange={(event) =>
                      updateReceiptForm("notes", event.target.value)
                    }
                    placeholder="Additional information about this delivery..."
                  />
                </div>
              </div>
            </div>

            <div className="inv-modal-footer">
              <button
                type="button"
                className="inv-btn"
                onClick={() => setShowReceiptModal(false)}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="inv-btn inv-btn-primary"
                disabled={savingReceipt}
              >
                {savingReceipt ? "Saving receipt…" : "Save Stock Receipt"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* RECEIPT DETAILS MODAL */}

      {showReceiptDetails && (
        <div
          className="inv-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowReceiptDetails(null);
            }
          }}
        >
          <div className="inv-modal">
            <div className="inv-modal-header">
              <div>
                <h2>Stock receipt details</h2>
                <p>
                  Complete record of this individual stock delivery.
                </p>
              </div>

              <button
                className="inv-close"
                onClick={() => setShowReceiptDetails(null)}
              >
                ×
              </button>
            </div>

            <div className="inv-modal-body">
              <div className="inv-detail-grid">
                <div className="inv-detail">
                  <div className="inv-detail-label">Batch ID</div>
                  <div className="inv-detail-value">
                    {showReceiptDetails.id}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">Reference</div>
                  <div className="inv-detail-value">
                    {showReceiptDetails.reference || "—"}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">Product</div>
                  <div className="inv-detail-value">
                    {showReceiptDetails.product}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">Receiving branch</div>
                  <div className="inv-detail-value">
                    {showReceiptDetails.branch}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">Quantity received</div>
                  <div className="inv-detail-value">
                    {quantity(showReceiptDetails.quantity)}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">Date received</div>
                  <div className="inv-detail-value">
                    {formatDate(showReceiptDetails.receivedDate)}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">
                    Buying price per unit
                  </div>
                  <div className="inv-detail-value">
                    KSh {money(showReceiptDetails.buyingPrice)}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">
                    Selling price per unit
                  </div>
                  <div className="inv-detail-value">
                    KSh {money(showReceiptDetails.sellingPrice)}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">Total buying value</div>
                  <div className="inv-detail-value">
                    KSh{" "}
                    {money(
                      showReceiptDetails.quantity *
                        showReceiptDetails.buyingPrice
                    )}
                  </div>
                </div>

                <div className="inv-detail">
                  <div className="inv-detail-label">Receipt ID</div>
                  <div className="inv-detail-value">
                    {showReceiptDetails.receiptId || "—"}
                  </div>
                </div>
                <div className="inv-detail">
                  <div className="inv-detail-label">Batch number</div>
                  <div className="inv-detail-value">
                    {showReceiptDetails.batchNumber || "—"}
                  </div>
                </div>
                <div className="inv-detail">
                  <div className="inv-detail-label">Expiry date</div>
                  <div className="inv-detail-value">
                    {formatDate(showReceiptDetails.expiryDate)}
                  </div>
                </div>

                <div className="inv-detail" style={{ gridColumn: "1 / -1" }}>
                  <div className="inv-detail-label">Notes</div>
                  <div className="inv-detail-value">
                    {showReceiptDetails.notes || "No additional notes."}
                  </div>
                </div>
              </div>
            </div>

            <div className="inv-modal-footer">
              <button
                className="inv-btn"
                onClick={() => setShowReceiptDetails(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="inv-success">{successMessage}</div>
      )}
    </div>
  );
}
