import { useEffect, useMemo, useState } from "react";
import api from "../../api/api";
import BarcodeScanner from "../../components/BarcodeScanner";

const EMPTY_FORM = {
  name: "",
  sku: "",
  barcode: "",
  category: "",
  description: "",
  image: "",
  buying_price: "",
  price: "",
  unit: "piece",
  allow_portion_sales: false,
  portions_per_unit: "",
  portion_price: "",
  is_active: true,
};

const money = (value) =>
  Number(value || 0).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export default function Products() {
  const businessId = localStorage.getItem("mydukaBusinessId");
  const [products, setProducts] = useState([]);
  const [availableCategories, setAvailableCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [pageError, setPageError] = useState("");
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);

  const [showModal, setShowModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState(null);
  const [savingCategory, setSavingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");

  const [error, setError] = useState("");
  const [imagePreview, setImagePreview] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const [portionFilter, setPortionFilter] = useState("all");
  const [profitFilter, setProfitFilter] = useState("all");

  useEffect(() => {
    let cancelled = false;
    const loadCatalogue = async () => {
      if (!businessId) {
        setPageError("Select a business before managing products.");
        setLoading(false);
        return;
      }
      setLoading(true);
      setPageError("");
      try {
        const [productsResponse, categoriesResponse] = await Promise.all([
          api.get("/businesses/" + businessId + "/products", {
            params: { include_inactive: true },
          }),
          api.get("/businesses/" + businessId + "/categories", {
            params: { include_inactive: true },
          }),
        ]);
        if (!cancelled) {
          setProducts(Array.isArray(productsResponse.data?.products) ? productsResponse.data.products : []);
          setAvailableCategories(Array.isArray(categoriesResponse.data?.categories) ? categoriesResponse.data.categories : []);
        }
      } catch (requestError) {
        if (!cancelled) {
          setPageError(requestError?.response?.data?.message || "Unable to load the product catalogue. Please try again.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadCatalogue();
    return () => { cancelled = true; };
  }, [businessId]);

  const categories = useMemo(() => {
    return [
      ...new Set(
        products
          .map((product) => product.category?.trim())
          .filter(Boolean)
      ),
    ].sort((a, b) => a.localeCompare(b));
  }, [products]);

  const filteredProducts = useMemo(() => {
    let result = [...products];

    const query = search.trim().toLowerCase();

    if (query) {
      result = result.filter((product) =>
        [
          product.name,
          product.sku,
          product.barcode,
          product.category,
          product.description,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query)
      );
    }

    if (categoryFilter !== "all") {
      result = result.filter(
        (product) => product.category === categoryFilter
      );
    }

    if (statusFilter === "active") {
      result = result.filter((product) => product.is_active);
    }

    if (statusFilter === "inactive") {
      result = result.filter((product) => !product.is_active);
    }

    if (portionFilter === "enabled") {
      result = result.filter((product) => product.allow_portion_sales);
    }

    if (portionFilter === "disabled") {
      result = result.filter((product) => !product.allow_portion_sales);
    }

    if (profitFilter === "profitable") {
      result = result.filter(
        (product) =>
          Number(product.price) > Number(product.buying_price)
      );
    }

    if (profitFilter === "loss") {
      result = result.filter(
        (product) =>
          Number(product.price) <= Number(product.buying_price)
      );
    }

    switch (sortBy) {
      case "name":
        result.sort((a, b) => a.name.localeCompare(b.name));
        break;

      case "price-high":
        result.sort((a, b) => b.price - a.price);
        break;

      case "price-low":
        result.sort((a, b) => a.price - b.price);
        break;

      case "profit-high":
        result.sort(
          (a, b) =>
            b.price -
            b.buying_price -
            (a.price - a.buying_price)
        );
        break;

      case "oldest":
        result.sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0));
        break;

      default:
        result.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    }

    return result;
  }, [
    products,
    search,
    categoryFilter,
    statusFilter,
    sortBy,
    portionFilter,
    profitFilter,
  ]);

  const activeCount = products.filter((p) => p.is_active).length;
  const inactiveCount = products.length - activeCount;
  const portionCount = products.filter(
    (p) => p.allow_portion_sales
  ).length;

  const averageProfit =
    products.length > 0
      ? products.reduce(
          (total, product) =>
            total +
            (Number(product.price) -
              Number(product.buying_price)),
          0
        ) / products.length
      : 0;

  const openCreateModal = () => {
    setForm({ ...EMPTY_FORM });
    setEditingId(null);
    setImagePreview("");
    setError("");
    setShowModal(true);
  };

  const openEditModal = (product) => {
    setForm({
      ...product,
      buying_price: String(product.buying_price),
      price: String(product.price),
      portions_per_unit: String(
        product.portions_per_unit || ""
      ),
      portion_price: String(product.portion_price || ""),
    });

    setEditingId(product.id);
    setImagePreview(product.image || product.image_url || "");
    setError("");
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setForm({ ...EMPTY_FORM });
    setEditingId(null);
    setImagePreview("");
    setError("");
  };

  const addCategory = async () => {
    const name = (newCategoryName || "").trim();
    if (!name) {
      setCategoryError("Type a category name.");
      return;
    }
    if (availableCategories.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
      setCategoryError("That category already exists. Pick it from the list.");
      return;
    }
    setSavingCategory(true);
    setCategoryError("");
    try {
      const { data } = await api.post("/businesses/" + businessId + "/categories", {
        name,
        description: "",
        is_active: true,
      });
      const created = data?.category;
      if (!created?.name) throw new Error("No category returned");
      setAvailableCategories((previous) => [created, ...previous]);
      updateField("category", created.name);
      setNewCategoryName(null);
    } catch (requestError) {
      setCategoryError(
        requestError?.response?.data?.message || "Unable to add the category. Please try again."
      );
    } finally {
      setSavingCategory(false);
    }
  };

  const updateField = (field, value) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  const validateForm = () => {
    if (!form.name.trim()) {
      return "Product name is required.";
    }

    if (!form.category.trim()) {
      return "Please enter a product category.";
    }

    if (
      form.buying_price === "" ||
      !Number.isFinite(Number(form.buying_price)) ||
      Number(form.buying_price) < 0
    ) {
      return "Enter a valid buying price.";
    }

    if (
      form.price === "" ||
      !Number.isFinite(Number(form.price)) ||
      Number(form.price) < 0
    ) {
      return "Enter a valid selling price.";
    }

    if (
      form.allow_portion_sales &&
      (!Number.isFinite(Number(form.portions_per_unit)) ||
        Number(form.portions_per_unit) <= 0)
    ) {
      return "Enter a valid number of portions per unit.";
    }

    if (
      form.allow_portion_sales &&
      (!Number.isFinite(Number(form.portion_price)) ||
        Number(form.portion_price) <= 0)
    ) {
      return "Enter a valid portion selling price.";
    }

    const duplicateSku = products.some(
      (product) =>
        product.sku?.trim().toLowerCase() ===
          form.sku.trim().toLowerCase() &&
        form.sku.trim() &&
        product.id !== editingId
    );

    if (duplicateSku) {
      return "This SKU is already assigned to another product.";
    }

    const duplicateBarcode = products.some(
      (product) =>
        product.barcode?.trim() === form.barcode.trim() &&
        form.barcode.trim() &&
        product.id !== editingId
    );

    if (duplicateBarcode) {
      return "This barcode is already assigned to another product.";
    }

    return "";
  };

  const saveProduct = async (event) => {
    event.preventDefault();
    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }
    if (!businessId) {
      setError("Select a business before saving products.");
      return;
    }

    setSaving(true);
    setError("");
    const payload = {
      name: form.name.trim(),
      sku: form.sku.trim() || null,
      barcode: form.barcode.trim() || null,
      category: form.category.trim(),
      description: form.description.trim(),
      image_url: form.image.trim() || null,
      buying_price: Number(form.buying_price),
      price: Number(form.price),
      unit: form.unit,
      allow_portion_sales: Boolean(form.allow_portion_sales),
      portions_per_unit: form.allow_portion_sales ? Number(form.portions_per_unit) : null,
      portion_price: form.allow_portion_sales ? Number(form.portion_price) : null,
      is_active: Boolean(form.is_active),
    };

    try {
      const response = editingId
        ? await api.put("/businesses/" + businessId + "/products/" + editingId, payload)
        : await api.post("/businesses/" + businessId + "/products", payload);
      const savedProduct = response.data.product;
      setProducts((previous) =>
        editingId
          ? previous.map((item) => item.id === editingId ? savedProduct : item)
          : [savedProduct, ...previous]
      );
      setNotice(response.data?.message || "Product saved successfully.");
      closeModal();
    } catch (requestError) {
      setError(requestError?.response?.data?.message || "Unable to save this product. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (product) => {
    if (!businessId) return;
    try {
      const { data } = await api.patch(
        "/businesses/" + businessId + "/products/" + product.id + "/status",
        { is_active: !product.is_active }
      );
      setProducts((previous) => previous.map((item) => item.id === product.id ? data.product : item));
      setNotice(data?.message || "Product status updated.");
      setPageError("");
    } catch (requestError) {
      setPageError(requestError?.response?.data?.message || "Unable to update product status.");
    }
  };

  const removeProduct = async (product) => {
    const confirmed = window.confirm('Deactivate "' + product.name + '" in this business catalogue?');
    if (!confirmed || !businessId) return;
    try {
      const { data } = await api.delete("/businesses/" + businessId + "/products/" + product.id);
      setProducts((previous) =>
        previous.map((item) => item.id === product.id ? { ...item, is_active: false } : item)
      );
      setNotice(data?.message || "Product deactivated successfully.");
      setPageError("");
    } catch (requestError) {
      setPageError(requestError?.response?.data?.message || "Unable to deactivate this product.");
    }
  };

  const clearFilters = () => {
    setSearch("");
    setCategoryFilter("all");
    setStatusFilter("all");
    setSortBy("newest");
    setPortionFilter("all");
    setProfitFilter("all");
  };

  const hasFilters =
    search ||
    categoryFilter !== "all" ||
    statusFilter !== "all" ||
    portionFilter !== "all" ||
    profitFilter !== "all";

  const inputStyle = {
    width: "100%",
    padding: "11px 13px",
    border: "1px solid var(--border-color)",
    borderRadius: "9px",
    background: "var(--input-bg, var(--card-bg))",
    color: "var(--text-primary)",
    fontSize: "13px",
    outline: "none",
    boxSizing: "border-box",
  };

  const labelStyle = {
    display: "block",
    fontSize: "12px",
    fontWeight: 650,
    marginBottom: "7px",
    color: "var(--text-secondary)",
  };

  const profit = Number(form.price || 0) -
    Number(form.buying_price || 0);

  const margin =
    Number(form.price || 0) > 0
      ? (profit / Number(form.price)) * 100
      : 0;

  return (
    <div className="md-products">
      <style>{`
        .md-products {
          color: var(--text-primary);
          width: 100%;
          min-width: 0;
        }

        .md-products * {
          box-sizing: border-box;
        }

        .md-products button,
        .md-products input,
        .md-products select,
        .md-products textarea {
          font: inherit;
        }

        .md-products button {
          cursor: pointer;
        }

        .md-products .md-card {
          background: var(--card-bg);
          border: 1px solid var(--border-color);
          border-radius: 13px;
        }

        .md-products .md-primary {
          background: var(--primary-color);
          color: var(--text-inverse);
          border: 1px solid var(--primary-color);
        }

        .md-products .md-secondary {
          background: var(--card-bg);
          color: var(--text-primary);
          border: 1px solid var(--border-color);
        }

        .md-products .md-button {
          padding: 10px 15px;
          border-radius: 9px;
          font-size: 13px;
          font-weight: 650;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          transition: .18s ease;
        }

        .md-products .md-button:hover {
          filter: brightness(.96);
          transform: translateY(-1px);
        }

        .md-products .md-stat {
          padding: 17px;
          min-width: 0;
        }

        .md-products .md-stat-label {
          color: var(--text-secondary);
          font-size: 12px;
          font-weight: 600;
        }

        .md-products .md-stat-value {
          font-size: 25px;
          font-weight: 750;
          margin-top: 9px;
          letter-spacing: -1px;
        }

        .md-products .md-stat-icon {
          width: 37px;
          height: 37px;
          display: grid;
          place-items: center;
          border-radius: 10px;
          font-size: 17px;
        }

        .md-products .md-field {
          margin-bottom: 17px;
          min-width: 0;
        }

        .md-products .md-field input:focus,
        .md-products .md-field select:focus,
        .md-products .md-field textarea:focus {
          border-color: var(--primary-color);
          box-shadow: 0 0 0 3px rgba(var(--primary-rgb), .09);
        }

        .md-products .md-table-wrap {
          width: 100%;
          overflow-x: auto;
        }

        .md-products table {
          width: 100%;
          border-collapse: collapse;
          min-width: 850px;
        }

        .md-products th {
          text-align: left;
          padding: 13px 16px;
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: .45px;
          color: var(--text-secondary);
          background: var(--table-header-bg, var(--surface-secondary));
          border-bottom: 1px solid var(--border-color);
          white-space: nowrap;
        }

        .md-products td {
          padding: 14px 16px;
          border-bottom: 1px solid var(--border-color);
          font-size: 13px;
          vertical-align: middle;
        }

        .md-products tbody tr:last-child td {
          border-bottom: none;
        }

        .md-products tbody tr:hover {
          background: var(--hover-bg, var(--surface-secondary));
        }

        .md-products .md-badge {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          border-radius: 30px;
          padding: 5px 9px;
          font-size: 11px;
          font-weight: 700;
          white-space: nowrap;
        }

        .md-products .md-action {
          border: 1px solid var(--border-color);
          background: var(--card-bg);
          color: var(--text-primary);
          padding: 7px 10px;
          border-radius: 7px;
          font-size: 12px;
          font-weight: 600;
        }

        .md-products .md-action:hover {
          background: var(--hover-bg, var(--surface-hover));
        }

        .md-products .md-overlay {
          position: fixed;
          inset: 0;
          z-index: 1000;
          background: var(--overlay);
          display: flex;
          justify-content: center;
          align-items: center;
          padding: 18px;
          overflow-y: auto;
        }

        .md-products .md-modal {
          width: 100%;
          max-width: 760px;
          max-height: 94vh;
          overflow-y: auto;
          background: var(--card-bg);
          border: 1px solid var(--border-color);
          border-radius: 16px;
          box-shadow: 0 25px 80px var(--shadow-color);
        }

        .md-products .md-modal-header {
          padding: 20px 23px;
          border-bottom: 1px solid var(--border-color);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          position: sticky;
          top: 0;
          background: var(--card-bg);
          z-index: 2;
        }

        .md-products .md-modal-body {
          padding: 22px 23px;
        }

        .md-products .md-modal-footer {
          padding: 16px 23px;
          border-top: 1px solid var(--border-color);
          display: flex;
          justify-content: flex-end;
          gap: 10px;
          position: sticky;
          bottom: 0;
          background: var(--card-bg);
        }

        .md-products .md-grid-2 {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 15px;
        }

        .md-products .md-grid-3 {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 15px;
        }

        .md-products .md-empty {
          padding: 55px 20px;
          text-align: center;
        }

        .md-products .md-empty-icon {
          width: 65px;
          height: 65px;
          border-radius: 18px;
          background: var(--hover-bg, var(--surface-hover));
          display: grid;
          place-items: center;
          margin: 0 auto 16px;
          font-size: 27px;
        }

        .md-products .md-upload {
          width: 100%;
          min-height: 125px;
          border: 1.5px dashed var(--border-color);
          border-radius: 11px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-direction: column;
          gap: 7px;
          cursor: pointer;
          color: var(--text-secondary);
          background: var(--hover-bg, var(--surface-secondary));
          overflow: hidden;
        }

        .md-products .md-upload img {
          max-width: 100%;
          max-height: 145px;
          object-fit: contain;
        }

        .md-products .md-alert {
          padding: 11px 13px;
          border-radius: 9px;
          background: var(--danger-bg);
          border: 1px solid var(--danger-bg);
          color: var(--danger);
          font-size: 12px;
          margin-bottom: 16px;
        }

        .md-products .md-preview-banner {
          display: flex;
          gap: 10px;
          align-items: flex-start;
          padding: 12px 14px;
          border: 1px solid var(--info-bg);
          border-radius: 10px;
          background: var(--info-bg);
          color: var(--info);
          font-size: 12px;
          line-height: 1.5;
        }

        @media (max-width: 850px) {
          .md-products .md-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }

          .md-products .md-toolbar {
            flex-wrap: wrap;
          }
        }

        @media (max-width: 600px) {
          .md-products .md-grid-2,
          .md-products .md-grid-3 {
            grid-template-columns: 1fr;
          }

          .md-products .md-modal-body {
            padding: 17px;
          }

          .md-products .md-modal-header,
          .md-products .md-modal-footer {
            padding: 15px 17px;
          }

          .md-products .md-overlay {
            padding: 8px;
            align-items: flex-start;
          }

          .md-products .md-modal {
            max-height: 98vh;
          }

          .md-products .md-page-heading {
            align-items: flex-start !important;
            flex-direction: column;
          }

          .md-products .md-page-heading button {
            width: 100%;
          }
        }
      `}</style>

      {/* PAGE HEADER */}
      <div
        className="md-page-heading"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 15,
          marginBottom: 20,
        }}
      >
        <div>
          <h1
            style={{
              fontSize: 23,
              fontWeight: 750,
              letterSpacing: "-.6px",
              margin: 0,
            }}
          >
            Products
          </h1>

          <p
            style={{
              fontSize: 13,
              color: "var(--text-secondary)",
              margin: "6px 0 0",
            }}
          >
            Manage your business product catalogue, pricing and product details.
          </p>
        </div>

        <button
          className="md-button md-primary"
          onClick={openCreateModal}
        >
          <span style={{ fontSize: 17 }}>＋</span>
          Add product
        </button>
      </div>

      {pageError && (
        <div className="md-alert" role="alert" style={{ marginBottom: 15 }}>{pageError}</div>
      )}
      {notice && !pageError && (
        <div className="md-preview-banner" role="status" style={{ marginBottom: 15 }}>{notice}</div>
      )}
      {loading && (
        <div className="md-card" style={{ padding: 22, marginBottom: 18 }}>Loading business catalogue…</div>
      )}

      {/* STATISTICS */}
      <div
        className="md-stats"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
          gap: 13,
          marginBottom: 21,
        }}
      >
        <div className="md-card md-stat">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span className="md-stat-label">Total products</span>
            <span
              className="md-stat-icon"
              style={{ background: "var(--info-bg)", color: "var(--info)" }}
            >
              ◈
            </span>
          </div>
          <div className="md-stat-value">{products.length}</div>
        </div>

        <div className="md-card md-stat">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span className="md-stat-label">Active products</span>
            <span
              className="md-stat-icon"
              style={{ background: "var(--success-bg)", color: "var(--success)" }}
            >
              ✓
            </span>
          </div>
          <div className="md-stat-value">{activeCount}</div>
        </div>

        <div className="md-card md-stat">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span className="md-stat-label">Portion selling</span>
            <span
              className="md-stat-icon"
              style={{ background: "var(--primary-light)", color: "var(--primary)" }}
            >
              ◫
            </span>
          </div>
          <div className="md-stat-value">{portionCount}</div>
        </div>

        <div className="md-card md-stat">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span className="md-stat-label">Average gross profit</span>
            <span
              className="md-stat-icon"
              style={{ background: "var(--warning-bg)", color: "var(--warning)" }}
            >
              ↗
            </span>
          </div>
          <div className="md-stat-value" style={{ fontSize: 21 }}>
            KSh {money(averageProfit)}
          </div>
        </div>
      </div>

      {/* SEARCH AND FILTERS */}
      <div
        className="md-card"
        style={{ padding: 15, marginBottom: 17 }}
      >
        <div
          className="md-toolbar"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <div style={{ flex: 1, minWidth: 180, position: "relative" }}>
            <span
              style={{
                position: "absolute",
                left: 12,
                top: 10,
                color: "var(--text-secondary)",
              }}
            >
              ⌕
            </span>

            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products, SKU, barcode..."
              style={{
                ...inputStyle,
                paddingLeft: 35,
              }}
            />
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            style={{ ...inputStyle, width: "auto", minWidth: 135 }}
          >
            <option value="all">All categories</option>
            {categories.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort products"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{ ...inputStyle, width: "auto", minWidth: 140 }}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="price-high">Price: high to low</option>
            <option value="price-low">Price: low to high</option>
            <option value="profit-high">Highest gross profit</option>
          </select>

          <button
            className="md-button md-secondary"
            onClick={() => setShowFilters((previous) => !previous)}
          >
            ⚙ Filters
          </button>
        </div>

        {showFilters && (
          <div
            className="md-grid-3"
            style={{
              marginTop: 15,
              paddingTop: 15,
              borderTop: "1px solid var(--border-color)",
            }}
          >
            <div>
              <label style={labelStyle}>Product status</label>
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                style={inputStyle}
              >
                <option value="all">All products</option>
                <option value="active">Active only</option>
                <option value="inactive">Inactive only</option>
              </select>
            </div>

            <div>
              <label style={labelStyle}>Portion selling</label>
              <select
                aria-label="Filter by portion selling"
                value={portionFilter}
                onChange={(e) => setPortionFilter(e.target.value)}
                style={inputStyle}
              >
                <option value="all">All products</option>
                <option value="enabled">Enabled</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>

            <div>
              <label style={labelStyle}>Profitability</label>
              <select
                aria-label="Filter by gross profit"
                value={profitFilter}
                onChange={(e) => setProfitFilter(e.target.value)}
                style={inputStyle}
              >
                <option value="all">All products</option>
                <option value="profitable">Positive gross profit</option>
                <option value="loss">No gross profit / loss</option>
              </select>
            </div>
          </div>
        )}

        {hasFilters && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: 12,
              fontSize: 12,
              color: "var(--text-secondary)",
            }}
          >
            <span>
              Showing {filteredProducts.length} of {products.length} products
            </span>

            <button
              onClick={clearFilters}
              style={{
                border: 0,
                background: "transparent",
                color: "var(--primary-color)",
                fontWeight: 650,
                fontSize: 12,
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </div>

      {/* PRODUCT TABLE */}
      <div className="md-card" style={{ overflow: "hidden" }}>
        <div
          style={{
            padding: "16px 18px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            borderBottom: "1px solid var(--border-color)",
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 750 }}>
              Product catalogue
            </h3>
            <p
              style={{
                margin: "5px 0 0",
                fontSize: 12,
                color: "var(--text-secondary)",
              }}
            >
              {filteredProducts.length} products displayed
            </p>
          </div>

          <span
            style={{
              fontSize: 11,
              color: "var(--text-secondary)",
            }}
          >
            {inactiveCount} inactive
          </span>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="md-empty">
            <div className="md-empty-icon">◈</div>

            <h3 style={{ margin: "0 0 7px", fontSize: 16 }}>
              {products.length === 0
                ? "Your catalogue is empty"
                : "No matching products"}
            </h3>

            <p
              style={{
                fontSize: 13,
                color: "var(--text-secondary)",
                maxWidth: 360,
                lineHeight: 1.6,
                margin: "0 auto 18px",
              }}
            >
              {products.length === 0
                ? "Start building your catalogue by adding your first product. Stock quantities and branch inventory will be managed separately."
                : "Try changing your search or filters to find the products you are looking for."}
            </p>

            {products.length === 0 ? (
              <button
                className="md-button md-primary"
                onClick={openCreateModal}
              >
                ＋ Add your first product
              </button>
            ) : (
              <button
                className="md-button md-secondary"
                onClick={clearFilters}
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="md-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th>Buying price</th>
                  <th>Selling price</th>
                  <th>Gross profit</th>
                  <th>Unit</th>
                  <th>Portions</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {filteredProducts.map((product) => {
                  const grossProfit =
                    Number(product.price) -
                    Number(product.buying_price);

                  return (
                    <tr key={product.id}>
                      <td>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 10,
                            minWidth: 180,
                          }}
                        >
                          <div
                            style={{
                              width: 43,
                              height: 43,
                              flexShrink: 0,
                              borderRadius: 9,
                              background: "var(--hover-bg, var(--surface-hover))",
                              overflow: "hidden",
                              display: "grid",
                              placeItems: "center",
                              color: "var(--text-secondary)",
                            }}
                          >
                            {product.image ? (
                              <img
                                src={product.image}
                                alt={product.name}
                                style={{
                                  width: "100%",
                                  height: "100%",
                                  objectFit: "cover",
                                }}
                              />
                            ) : (
                              <span style={{ fontSize: 20 }}>◈</span>
                            )}
                          </div>

                          <div>
                            <div style={{ fontWeight: 700 }}>
                              {product.name}
                            </div>

                            <div
                              style={{
                                fontSize: 11,
                                color: "var(--text-secondary)",
                                marginTop: 4,
                              }}
                            >
                              {product.sku || "No SKU"}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td>{product.category || "—"}</td>

                      <td>KSh {money(product.buying_price)}</td>

                      <td style={{ fontWeight: 650 }}>
                        KSh {money(product.price)}
                      </td>

                      <td>
                        <span
                          style={{
                            fontWeight: 700,
                            color:
                              grossProfit > 0
                                ? "var(--success)"
                                : grossProfit < 0
                                  ? "var(--danger)"
                                  : "var(--text-secondary)",
                          }}
                        >
                          KSh {money(grossProfit)}
                        </span>
                      </td>

                      <td>{product.unit}</td>

                      <td>
                        {product.allow_portion_sales ? (
                          <span
                            className="md-badge"
                            style={{
                              background: "var(--primary-light)",
                              color: "var(--primary)",
                            }}
                          >
                            {product.portions_per_unit} portions
                          </span>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>—</span>
                        )}
                      </td>

                      <td>
                        <span
                          className="md-badge"
                          style={{
                            background: product.is_active
                              ? "var(--success-bg)"
                              : "var(--surface-hover)",
                            color: product.is_active
                              ? "var(--success)"
                              : "var(--text-secondary)",
                          }}
                        >
                          <span>
                            {product.is_active ? "●" : "○"}
                          </span>
                          {product.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>

                      <td>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            className="md-action"
                            onClick={() => openEditModal(product)}
                          >
                            Edit
                          </button>

                          <button
                            className="md-action"
                            onClick={() => toggleStatus(product)}
                            title={
                              product.is_active
                                ? "Deactivate product"
                                : "Activate product"
                            }
                          >
                            {product.is_active ? "Disable" : "Enable"}
                          </button>

                          <button
                            className="md-action"
                            onClick={() => removeProduct(product)}
                            style={{ color: "var(--danger)" }}
                            title="Remove product"
                          >
                            ×
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ADD / EDIT MODAL */}
      {showModal && (
        <div
          className="md-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeModal();
            }
          }}
        >
          <div className="md-modal">
            <div className="md-modal-header">
              <div>
                <h2
                  style={{
                    margin: 0,
                    fontSize: 17,
                    fontWeight: 750,
                  }}
                >
                  {editingId ? "Edit product" : "Add new product"}
                </h2>

                <p
                  style={{
                    margin: "5px 0 0",
                    color: "var(--text-secondary)",
                    fontSize: 12,
                  }}
                >
                  Enter the product catalogue information.
                </p>
              </div>

              <button
                onClick={closeModal}
                style={{
                  border: 0,
                  background: "var(--hover-bg, var(--surface-hover))",
                  color: "var(--text-primary)",
                  borderRadius: 8,
                  width: 33,
                  height: 33,
                  fontSize: 20,
                }}
              >
                ×
              </button>
            </div>

            {showScanner && (
              <BarcodeScanner
                onClose={() => setShowScanner(false)}
                onDetected={(code) => {
                  updateField("barcode", code);
                  setShowScanner(false);
                }}
              />
            )}
            <form onSubmit={saveProduct}>
              <div className="md-modal-body">
                {error && (
                  <div className="md-alert">
                    {error}
                  </div>
                )}

                {/* BASIC INFORMATION */}
                <h3
                  style={{
                    fontSize: 13,
                    fontWeight: 750,
                    margin: "0 0 15px",
                  }}
                >
                  Basic information
                </h3>

                <div className="md-grid-2">
                  <div className="md-field">
                    <label style={labelStyle}>
                      Product name *
                    </label>

                    <input
                      value={form.name}
                      onChange={(e) =>
                        updateField("name", e.target.value)
                      }
                      placeholder="e.g. Cooking oil 1 litre"
                      style={inputStyle}
                      autoFocus
                    />
                  </div>

                  <div className="md-field">
                    <label style={labelStyle}>
                      Category *
                    </label>

                    <select
                      value={form.category}
                      onChange={(e) => updateField("category", e.target.value)}
                      style={inputStyle}
                    >
                      <option value="">
                        {availableCategories.length ? "Select a category" : "No categories yet"}
                      </option>
                      {availableCategories.map((category) => (
                        <option key={category.id} value={category.name}>
                          {category.name}{category.is_active ? "" : " (inactive)"}
                        </option>
                      ))}
                    </select>

                    {newCategoryName === null ? (
                      <button
                        type="button"
                        onClick={() => { setNewCategoryName(""); setCategoryError(""); }}
                        style={{
                          marginTop: 6, padding: 0, border: 0, background: "transparent",
                          color: "var(--primary)", fontSize: 13, fontWeight: 600, cursor: "pointer",
                        }}
                      >
                        + New category
                      </button>
                    ) : (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ display: "flex", gap: 8 }}>
                          <input
                            aria-label="New category name"
                            value={newCategoryName}
                            onChange={(e) => setNewCategoryName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") { e.preventDefault(); addCategory(); }
                            }}
                            placeholder="e.g. Groceries"
                            style={inputStyle}
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={addCategory}
                            disabled={savingCategory}
                            className="btn btn-primary"
                          >
                            {savingCategory ? "Adding…" : "Add"}
                          </button>
                          <button
                            type="button"
                            onClick={() => { setNewCategoryName(null); setCategoryError(""); }}
                            className="btn btn-outline-secondary"
                          >
                            Cancel
                          </button>
                        </div>
                        {categoryError && (
                          <div role="alert" style={{ marginTop: 6, color: "var(--danger)", fontSize: 13 }}>
                            {categoryError}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="md-field">
                    <label style={labelStyle}>
                      SKU
                    </label>

                    <input
                      value={form.sku}
                      onChange={(e) =>
                        updateField("sku", e.target.value)
                      }
                      placeholder="e.g. SKU-001"
                      style={inputStyle}
                    />
                  </div>

                  <div className="md-field">
                    <label style={labelStyle}>
                      Barcode
                    </label>

                    <div style={{ display: "flex", gap: 8 }}>
                      <input
                        value={form.barcode}
                        onChange={(e) =>
                          updateField("barcode", e.target.value)
                        }
                        onKeyDown={(e) => {
                          // A handheld scanner types the number and presses Enter;
                          // that must not save the whole product.
                          if (e.key === "Enter") e.preventDefault();
                        }}
                        placeholder="Type, scan with a scanner, or use the camera"
                        inputMode="numeric"
                        autoComplete="off"
                        style={inputStyle}
                      />
                      <button
                        type="button"
                        className="btn btn-outline-secondary"
                        onClick={() => setShowScanner(true)}
                        aria-label="Scan barcode with the camera"
                        title="Scan with the camera"
                      >
                        <i className="bi bi-upc-scan" /> Scan
                      </button>
                    </div>
                  </div>
                </div>

                <div className="md-field">
                  <label style={labelStyle}>
                    Product description
                  </label>

                  <textarea
                    value={form.description}
                    onChange={(e) =>
                      updateField("description", e.target.value)
                    }
                    placeholder="Describe this product..."
                    rows={3}
                    style={{
                      ...inputStyle,
                      resize: "vertical",
                    }}
                  />
                </div>

                {/* IMAGE */}
                <div className="md-field">
                  <label style={labelStyle}>
                    Product image
                  </label>

                  <input
                    type="url"
                    value={form.image}
                    onChange={(event) => {
                      updateField("image", event.target.value);
                      setImagePreview(event.target.value);
                    }}
                    placeholder="https://example.com/product-image.jpg"
                    style={inputStyle}
                  />
                  <p style={{ color: "var(--text-secondary)", fontSize: 11, margin: "6px 0 0" }}>
                    Use a public HTTP(S) image URL. Persistent image uploads will be connected through business storage.
                  </p>
                  {imagePreview && (
                    <div style={{ marginTop: 10 }}>
                      <img
                        src={imagePreview}
                        alt="Product preview"
                        style={{ maxWidth: 150, maxHeight: 120, objectFit: "contain", borderRadius: 8 }}
                        onError={() => setImagePreview("")}
                      />
                    </div>
                  )}

                  {imagePreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setImagePreview("");
                        updateField("image", "");
                      }}
                      style={{
                        marginTop: 7,
                        background: "transparent",
                        border: 0,
                        color: "var(--danger)",
                        fontSize: 12,
                        fontWeight: 650,
                      }}
                    >
                      Remove image
                    </button>
                  )}
                </div>

                {/* PRICING */}
                <div
                  style={{
                    borderTop: "1px solid var(--border-color)",
                    paddingTop: 19,
                    marginTop: 20,
                  }}
                >
                  <h3
                    style={{
                      fontSize: 13,
                      fontWeight: 750,
                      margin: "0 0 15px",
                    }}
                  >
                    Pricing information
                  </h3>

                  <div className="md-grid-3">
                    <div className="md-field">
                      <label style={labelStyle}>
                        Buying price (KSh) *
                      </label>

                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.buying_price}
                        onChange={(e) =>
                          updateField(
                            "buying_price",
                            e.target.value
                          )
                        }
                        placeholder="0.00"
                        style={inputStyle}
                      />
                    </div>

                    <div className="md-field">
                      <label style={labelStyle}>
                        Selling price (KSh) *
                      </label>

                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={form.price}
                        onChange={(e) =>
                          updateField("price", e.target.value)
                        }
                        placeholder="0.00"
                        style={inputStyle}
                      />
                    </div>

                    <div className="md-field">
                      <label style={labelStyle}>
                        Selling unit *
                      </label>

                      <select
                        value={form.unit}
                        onChange={(e) =>
                          updateField("unit", e.target.value)
                        }
                        style={inputStyle}
                      >
                        <option value="piece">Piece</option>
                        <option value="bottle">Bottle</option>
                        <option value="carton">Carton</option>
                        <option value="crate">Crate</option>
                        <option value="packet">Packet</option>
                        <option value="box">Box</option>
                        <option value="kg">Kilogram (kg)</option>
                        <option value="g">Gram (g)</option>
                        <option value="litre">Litre</option>
                        <option value="ml">Millilitre (ml)</option>
                        <option value="metre">Metre</option>
                        <option value="dozen">Dozen</option>
                        <option value="pair">Pair</option>
                        <option value="service">Service</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>

                  <div
                    style={{
                      padding: 13,
                      borderRadius: 10,
                      background: "var(--hover-bg, var(--surface-secondary))",
                      border: "1px solid var(--border-color)",
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--text-secondary)",
                        }}
                      >
                        Gross profit per unit
                      </div>

                      <strong
                        style={{
                          display: "block",
                          marginTop: 5,
                          fontSize: 17,
                          color:
                            profit > 0
                              ? "var(--success)"
                              : profit < 0
                                ? "var(--danger)"
                                : "var(--text-primary)",
                        }}
                      >
                        KSh {money(profit)}
                      </strong>
                    </div>

                    <div>
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--text-secondary)",
                        }}
                      >
                        Gross profit margin
                      </div>

                      <strong
                        style={{
                          display: "block",
                          marginTop: 5,
                          fontSize: 17,
                        }}
                      >
                        {margin.toFixed(2)}%
                      </strong>
                    </div>
                  </div>
                </div>

                {/* PORTION SELLING */}
                <div
                  style={{
                    borderTop: "1px solid var(--border-color)",
                    paddingTop: 19,
                    marginTop: 20,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      marginBottom: 13,
                    }}
                  >
                    <div>
                      <h3
                        style={{
                          fontSize: 13,
                          fontWeight: 750,
                          margin: 0,
                        }}
                      >
                        Portion selling
                      </h3>

                      <p
                        style={{
                          fontSize: 11,
                          color: "var(--text-secondary)",
                          margin: "5px 0 0",
                        }}
                      >
                        Allow this product to be sold in smaller portions.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        updateField(
                          "allow_portion_sales",
                          !form.allow_portion_sales
                        )
                      }
                      style={{
                        border: 0,
                        borderRadius: 20,
                        padding: "7px 12px",
                        background: form.allow_portion_sales
                          ? "var(--success-bg)"
                          : "var(--hover-bg, var(--surface-hover))",
                        color: form.allow_portion_sales
                          ? "var(--success)"
                          : "var(--text-secondary)",
                        fontSize: 11,
                        fontWeight: 750,
                      }}
                    >
                      {form.allow_portion_sales ? "Enabled" : "Disabled"}
                    </button>
                  </div>

                  {form.allow_portion_sales && (
                    <>
                      <div className="md-grid-2">
                        <div className="md-field">
                          <label style={labelStyle}>
                            Portions per full unit *
                          </label>

                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={form.portions_per_unit}
                            onChange={(e) =>
                              updateField(
                                "portions_per_unit",
                                e.target.value
                              )
                            }
                            placeholder="e.g. 4"
                            style={inputStyle}
                          />
                        </div>

                        <div className="md-field">
                          <label style={labelStyle}>
                            Selling price per portion (KSh) *
                          </label>

                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={form.portion_price}
                            onChange={(e) =>
                              updateField(
                                "portion_price",
                                e.target.value
                              )
                            }
                            placeholder="e.g. 90"
                            style={inputStyle}
                          />
                        </div>
                      </div>

                      {Number(form.portions_per_unit) > 0 &&
                        Number(form.portion_price) > 0 && (
                          <div
                            style={{
                              background: "var(--primary-light)",
                              color: "var(--primary)",
                              borderRadius: 9,
                              padding: 12,
                              fontSize: 12,
                              lineHeight: 1.6,
                            }}
                          >
                            <strong>Portion pricing preview</strong>
                            <br />
                            {form.portions_per_unit} portions × KSh{" "}
                            {money(form.portion_price)} ={" "}
                            <strong>
                              KSh{" "}
                              {money(
                                Number(form.portions_per_unit) *
                                  Number(form.portion_price)
                              )}
                            </strong>{" "}
                            total portion revenue per full unit.
                          </div>
                        )}
                    </>
                  )}
                </div>

                {/* STATUS */}
                <div
                  style={{
                    borderTop: "1px solid var(--border-color)",
                    paddingTop: 18,
                    marginTop: 20,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 13 }}>
                      Product status
                    </strong>

                    <p
                      style={{
                        fontSize: 11,
                        color: "var(--text-secondary)",
                        margin: "4px 0 0",
                      }}
                    >
                      Inactive products can be hidden from selling interfaces.
                    </p>
                  </div>

                  <select
                    value={form.is_active ? "active" : "inactive"}
                    onChange={(e) =>
                      updateField(
                        "is_active",
                        e.target.value === "active"
                      )
                    }
                    style={{
                      ...inputStyle,
                      width: 130,
                    }}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div className="md-modal-footer">
                <button
                  type="button"
                  className="md-button md-secondary"
                  onClick={closeModal}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="md-button md-primary"
                  disabled={saving}
                >
                  {saving ? "Saving..." : editingId ? "Save changes" : "Create product"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
