import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useCart } from "../../context/CartContext";
import {
  fetchShop,
  fetchShopProducts,
  readCustomerSession,
  storeLoadError,
  toStore,
  toStoreProduct,
} from "../../api/storefrontApi";

const formatPrice = (amount, currency = "KES") => {
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(amount || 0));
};

const readableSlug = (slug = "") =>
  slug
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const styles = `
.md-storefront {
  min-height: 100vh;
  background: var(--store-background, var(--surface-secondary));
  color: var(--store-text, var(--text-primary));
  font-family: inherit;
}

.md-storefront * {
  box-sizing: border-box;
}

.md-storefront button,
.md-storefront input {
  font: inherit;
}

.md-storefront .store-topbar {
  background: var(--store-secondary, var(--text-primary));
  color: var(--store-on-secondary, var(--text-inverse));
  padding: 9px 5%;
  text-align: center;
  font-size: 12px;
}

.md-storefront .store-header {
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  z-index: 20;
}

.md-storefront .store-header-inner {
  max-width: 1280px;
  margin: auto;
  min-height: 76px;
  padding: 12px 25px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 25px;
}

.md-storefront .store-brand {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
  text-decoration: none;
  color: var(--text-primary);
}

.md-storefront .store-brand-icon {
  width: 43px;
  height: 43px;
  border-radius: 12px;
  background: var(--store-primary, var(--primary));
  color: var(--store-on-primary, var(--text-inverse));
  display: grid;
  place-items: center;
  font-size: 21px;
  flex-shrink: 0;
}

.md-storefront .store-brand-name {
  font-size: 19px;
  font-weight: 800;
  letter-spacing: -.5px;
  overflow-wrap: anywhere;
}

.md-storefront .store-brand-caption {
  display: block;
  color: var(--text-muted);
  font-size: 10px;
  letter-spacing: 1.2px;
  font-weight: 700;
  margin-top: 2px;
}

.md-storefront .store-nav {
  display: flex;
  align-items: center;
  gap: 27px;
}

.md-storefront .store-nav a {
  color: var(--text-secondary);
  text-decoration: none;
  font-size: 13px;
  font-weight: 650;
}

.md-storefront .store-nav a:hover {
  color: var(--store-primary, var(--primary));
}

.md-storefront .store-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

.md-storefront .store-cart-button {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  background: var(--store-primary, var(--primary));
  color: var(--store-on-primary, var(--text-inverse));
  border: 0;
  border-radius: 10px;
  padding: 11px 15px;
  font-size: 12px;
  font-weight: 750;
  text-decoration: none;
}

.md-storefront .store-account-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--shadow-color);
  border-radius: 10px;
  padding: 10px 14px;
  color: var(--store-secondary, var(--text-primary));
  font-size: 12px;
  font-weight: 750;
  text-decoration: none;
}

.md-storefront .store-account-link:hover {
  border-color: var(--store-primary, var(--primary));
  color: var(--store-primary, var(--primary));
}

.md-storefront .cart-count {
  background: var(--surface);
  color: var(--store-primary, var(--primary));
  border-radius: 20px;
  min-width: 21px;
  height: 21px;
  padding: 0 5px;
  display: grid;
  place-items: center;
  font-size: 10px;
}

.md-storefront .store-main {
  max-width: 1280px;
  margin: auto;
  padding: 30px 25px 65px;
}

.md-storefront .store-hero {
  min-height: 300px;
  border-radius: 20px;
  padding: 50px;
  background:
    radial-gradient(circle at 85% 20%, rgba(255,255,255,.16), transparent 30%),
    linear-gradient(125deg, var(--store-secondary, var(--text-primary)), var(--store-primary, var(--primary)));
  color: var(--store-on-secondary, var(--text-inverse));
  display: flex;
  align-items: center;
  overflow: hidden;
  position: relative;
}

.md-storefront .store-hero-content {
  max-width: 650px;
  position: relative;
  z-index: 1;
}

.md-storefront .hero-label {
  display: inline-block;
  border: 1px solid rgba(255,255,255,.3);
  background: rgba(255,255,255,.1);
  border-radius: 30px;
  padding: 7px 12px;
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 1.3px;
  margin-bottom: 18px;
}

.md-storefront .store-hero h1 {
  font-size: clamp(32px, 5vw, 49px);
  font-weight: 850;
  letter-spacing: -1.5px;
  line-height: 1.12;
  margin: 0 0 14px;
  overflow-wrap: anywhere;
}

.md-storefront .store-hero p {
  color: rgba(255,255,255,.82);
  max-width: 530px;
  font-size: 14px;
  line-height: 1.8;
  margin: 0;
}

.md-storefront .hero-button {
  display: inline-flex;
  margin-top: 25px;
  background: var(--surface);
  color: var(--store-secondary, var(--text-primary));
  border-radius: 9px;
  padding: 12px 18px;
  text-decoration: none;
  font-size: 12px;
  font-weight: 750;
}

.md-storefront .store-benefits {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 15px;
  margin: 23px 0 45px;
}

.md-storefront .benefit {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 17px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
}

.md-storefront .benefit-icon {
  width: 39px;
  height: 39px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: var(--primary-light);
  color: var(--store-primary, var(--primary));
  font-size: 18px;
  flex-shrink: 0;
}

.md-storefront .benefit strong {
  display: block;
  font-size: 12px;
  margin-bottom: 4px;
}

.md-storefront .benefit span {
  color: var(--text-muted);
  font-size: 11px;
}

.md-storefront .section-heading {
  display: flex;
  justify-content: space-between;
  align-items: end;
  gap: 15px;
  margin-bottom: 19px;
}

.md-storefront .section-heading h2 {
  font-size: 23px;
  font-weight: 800;
  letter-spacing: -.6px;
  margin: 0 0 5px;
}

.md-storefront .section-heading p {
  color: var(--text-muted);
  font-size: 12px;
  margin: 0;
}

.md-storefront .store-search {
  width: min(100%, 320px);
  position: relative;
}

.md-storefront .store-search input {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px 14px 12px 39px;
  background: var(--surface);
  color: var(--text-primary);
  font-size: 12px;
  outline: none;
}

.md-storefront .store-search input:focus {
  border-color: var(--store-primary, var(--primary));
}

.md-storefront .search-icon {
  position: absolute;
  left: 14px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-muted);
}

.md-storefront .category-list {
  display: flex;
  gap: 9px;
  overflow-x: auto;
  padding: 3px 0 18px;
  margin-bottom: 5px;
}

.md-storefront .category-chip {
  flex-shrink: 0;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-secondary);
  padding: 9px 15px;
  border-radius: 30px;
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
}

.md-storefront .category-chip.active {
  background: var(--store-primary, var(--primary));
  color: var(--store-on-primary, var(--text-inverse));
  border-color: var(--store-primary, var(--primary));
}

.md-storefront .product-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 19px;
}

.md-storefront .store-product-title-link {
  color: inherit;
  text-decoration: none;
}
.md-storefront .store-product-title-link:hover {
  color: var(--store-primary, var(--primary));
}
.md-storefront a.add-button {
  display: flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
}

.md-storefront .product-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 13px;
  overflow: hidden;
  transition: transform .2s, box-shadow .2s;
}

.md-storefront .product-card:hover {
  transform: translateY(-3px);
  box-shadow: 0 12px 28px var(--shadow-color);
}

.md-storefront .product-image {
  height: 190px;
  background: var(--surface-hover);
  display: grid;
  place-items: center;
  overflow: hidden;
}

.md-storefront .product-image img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.md-storefront .product-image-placeholder {
  color: var(--border-strong);
  font-size: 38px;
}

.md-storefront .product-details {
  padding: 15px;
}

.md-storefront .product-category {
  color: var(--store-primary, var(--primary));
  font-size: 10px;
  font-weight: 750;
  text-transform: uppercase;
  letter-spacing: .7px;
}

.md-storefront .product-details h3 {
  font-size: 14px;
  font-weight: 750;
  margin: 7px 0;
  overflow-wrap: anywhere;
}

.md-storefront .product-description {
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.6;
  min-height: 35px;
  margin: 0 0 12px;
}

.md-storefront .product-price {
  font-size: 16px;
  font-weight: 850;
  color: var(--text-primary);
}

.md-storefront .portion-price {
  display: block;
  color: var(--text-muted);
  font-size: 10px;
  margin-top: 4px;
}

.md-storefront .add-button {
  width: 100%;
  margin-top: 13px;
  border: 0;
  border-radius: 8px;
  padding: 10px;
  color: var(--store-on-primary, var(--text-inverse));
  background: var(--store-primary, var(--primary));
  font-size: 11px;
  font-weight: 750;
  cursor: pointer;
}

.md-storefront .add-button:hover {
  filter: brightness(.94);
}

.md-storefront .empty-products {
  background: var(--surface);
  border: 1px dashed var(--info-bg);
  border-radius: 14px;
  padding: 50px 20px;
  text-align: center;
}

.md-storefront .empty-products-icon {
  width: 58px;
  height: 58px;
  margin: 0 auto 15px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  background: var(--primary-light);
  color: var(--store-primary, var(--primary));
  font-size: 25px;
}

.md-storefront .empty-products h3 {
  font-size: 16px;
  font-weight: 750;
  margin: 0 0 7px;
}

.md-storefront .empty-products p {
  color: var(--text-muted);
  font-size: 12px;
  margin: 0;
}

.md-storefront .store-footer {
  background: var(--store-secondary, var(--text-primary));
  color: var(--store-on-secondary, var(--text-inverse));
  padding: 35px 25px;
}

.md-storefront .store-footer-inner {
  max-width: 1280px;
  margin: auto;
  display: flex;
  justify-content: space-between;
  gap: 20px;
  align-items: center;
}

.md-storefront .store-footer strong {
  font-size: 15px;
}

.md-storefront .store-footer p {
  color: rgba(255,255,255,.65);
  font-size: 11px;
  margin: 6px 0 0;
}

.md-storefront .store-contact { max-width: 1180px; margin: 0 auto; padding: 0 20px 22px; }
.md-storefront .store-contact-links { display: flex; flex-wrap: wrap; gap: 10px 18px; margin-top: 8px; }
.md-storefront .store-footer a {
  color: var(--store-on-secondary, var(--text-inverse));
  text-decoration: none;
  font-size: 12px;
}

@media (max-width: 950px) {
  .md-storefront .product-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .md-storefront .store-nav {
    gap: 15px;
  }
}

@media (max-width: 700px) {
  .md-storefront .store-header-inner {
    padding: 12px 16px;
    min-height: 66px;
  }

  .md-storefront .store-nav {
    display: none;
  }

  .md-storefront .store-main {
    padding: 20px 15px 45px;
  }

  .md-storefront .store-hero {
    min-height: 270px;
    padding: 30px 23px;
    border-radius: 15px;
  }

  .md-storefront .store-benefits {
    grid-template-columns: 1fr;
    gap: 9px;
    margin-bottom: 35px;
  }

  .md-storefront .product-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 11px;
  }

  .md-storefront .product-image {
    height: 145px;
  }

  .md-storefront .product-details {
    padding: 11px;
  }

  .md-storefront .section-heading {
    align-items: stretch;
    flex-direction: column;
  }

  .md-storefront .store-search {
    width: 100%;
  }

  .md-storefront .store-footer-inner {
    align-items: flex-start;
    flex-direction: column;
  }
}

@media (max-width: 380px) {
  .md-storefront .store-brand-name {
    font-size: 15px;
  }

  .md-storefront .store-cart-button {
    padding: 10px;
  }

  .md-storefront .product-image {
    height: 125px;
  }
}
`;

// wa.me wants digits only with the country code; Kenyan numbers may start 0 or +254.
export function whatsappNumber(phone) {
  const digits = String(phone || "").replace(/[^0-9]/g, "");
  return digits.startsWith("0") ? "254" + digits.slice(1) : digits;
}

export default function StorefrontHome() {
  const { slug } = useParams();
  const { cartCount } = useCart();

  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");

  const [shop, setShop] = useState(null);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  // Shop branding and products come from the public storefront API. Nothing
  // is invented: an unpublished or unknown shop shows an error instead.
  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError("");

      try {
        const [shopData, productData] = await Promise.all([
          fetchShop(slug),
          fetchShopProducts(slug, { limit: 100 }),
        ]);

        if (cancelled) return;
        setShop(shopData);
        setProducts((productData.products || []).map(toStoreProduct));
      } catch (error) {
        if (cancelled) return;
        setShop(null);
        setProducts([]);
        setLoadError(storeLoadError(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [slug]);

  const store = useMemo(
    () => ({
      ...toStore(shop, readableSlug(slug) || "Online Store"),
    }),
    [shop, slug]
  );

  const activeProducts = useMemo(
    () => products.filter((product) => product.is_active !== false),
    [products]
  );

  const categories = useMemo(
    () => [
      "All",
      ...new Set(
        activeProducts
          .map((product) => product.category)
          .filter(Boolean)
      ),
    ],
    [activeProducts]
  );

  const filteredProducts = useMemo(() => {
    const query = search.trim().toLowerCase();

    return activeProducts.filter((product) => {
      const matchesCategory =
        activeCategory === "All" ||
        product.category === activeCategory;

      const matchesSearch =
        !query ||
        [product.name, product.category, product.description]
          .filter(Boolean)
          .some((value) => value.toLowerCase().includes(query));

      return matchesCategory && matchesSearch;
    });
  }, [activeProducts, activeCategory, search]);

  const storeStyle = {
    "--store-primary": store.primaryColor,
    "--store-secondary": store.secondaryColor,
    "--store-background": store.backgroundColor,
    // Text on the shop's own colours is white; on the theme's fallback colours it follows the theme.
    "--store-on-primary": store.primaryColor ? "white" : "var(--text-inverse)",
    "--store-on-secondary": store.secondaryColor ? "white" : "var(--text-inverse)",
  };

  return (
    <div className="md-storefront" style={storeStyle}>
      <style>{styles}</style>

      <div className="store-topbar">
        Welcome to {store.name}
      </div>

      <header className="store-header">
        <div className="store-header-inner">
          <Link
            to={`/s/${encodeURIComponent(slug)}`}
            className="store-brand"
          >
            <span className="store-brand-icon">
              <i className="bi bi-shop" />
            </span>

            <span>
              <span className="store-brand-name">
                {store.name}
              </span>
              <span className="store-brand-caption">
                YOUR ONLINE STORE
              </span>
            </span>
          </Link>

          <nav className="store-nav">
            <a href="#home">Home</a>
            <a href="#products">Shop</a>
            <a href="#categories">Categories</a>
          </nav>

          <div className="store-actions">
            {store.accountsEnabled !== false ? (
              <Link
                to={`/s/${encodeURIComponent(slug)}/account`}
                className="store-account-link"
              >
                <i className="bi bi-person-circle" />
                <span>
                  {readCustomerSession(slug)?.customer?.name?.split(" ")[0] ||
                    "Sign in"}
                </span>
              </Link>
            ) : null}

            <Link to="/cart" className="store-cart-button">
              <i className="bi bi-bag" />
              <span>Cart</span>
              <span className="cart-count">{cartCount}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="store-main">
        <section className="store-hero" id="home">
          <div className="store-hero-content">
            <span className="hero-label">
              WELCOME TO OUR STORE
            </span>

            <h1>
              Discover something you'll love.
            </h1>

            <p>
              {store.description ||
                `Explore the products available at ${store.name}. We're glad to have you here.`}
            </p>

            <a href="#products" className="hero-button">
              Explore our products
              <i className="bi bi-arrow-right ms-2" />
            </a>
          </div>
        </section>

        <section className="store-benefits">
          <div className="benefit">
            <div className="benefit-icon">
              <i className="bi bi-bag-check" />
            </div>
            <div>
              <strong>Easy ordering</strong>
              <span>Shop from the comfort of your home.</span>
            </div>
          </div>

          <div className="benefit">
            <div className="benefit-icon">
              <i className="bi bi-shield-check" />
            </div>
            <div>
              <strong>Secure shopping</strong>
              <span>A simple and convenient shopping experience.</span>
            </div>
          </div>

          <div className="benefit">
            <div className="benefit-icon">
              <i className="bi bi-headset" />
            </div>
            <div>
              <strong>Customer support</strong>
              <span>Contact the store when you need assistance.</span>
            </div>
          </div>
        </section>

        <section id="products">
          <div className="section-heading">
            <div>
              <h2>Explore our products</h2>
              <p>Find something you would love to order.</p>
            </div>

            <div className="store-search">
              <i className="bi bi-search search-icon" />
              <input
                type="search"
                placeholder="Search products..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search products"
              />
            </div>
          </div>

          <div className="category-list" id="categories">
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                className={
                  activeCategory === category
                    ? "category-chip active"
                    : "category-chip"
                }
                onClick={() => setActiveCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="empty-products" role="status">
              <h3>Loading products…</h3>
            </div>
          ) : loadError ? (
            <div className="empty-products" role="alert">
              <div className="empty-products-icon">
                <i className="bi bi-shop-window" />
              </div>
              <h3>Shop unavailable</h3>
              <p>{loadError}</p>
            </div>
          ) : filteredProducts.length > 0 ? (
            <div className="product-grid">
              {filteredProducts.map((product) => (
                <article className="product-card" key={product.id}>
                  <div className="product-image">
                    {product.image ? (
                      <img
                        src={product.image}
                        alt={product.name}
                        loading="lazy"
                      />
                    ) : (
                      <i className="bi bi-image product-image-placeholder" />
                    )}
                  </div>

                  <div className="product-details">
                    <span className="product-category">
                      {product.category || "Product"}
                    </span>

                    <h3>
                      <Link
                        className="store-product-title-link"
                        to={`/s/${encodeURIComponent(slug)}/products/${encodeURIComponent(product.id)}`}
                        state={{ product, store }}
                      >
                        {product.name}
                      </Link>
                    </h3>

                    <p className="product-description">
                      {product.description || "Available from this store."}
                    </p>

                    <div className="product-price">
                      {product.in_stock
                        ? formatPrice(product.price, store.currency)
                        : "Out of stock"}
                    </div>

                    {product.allow_portion_sales &&
                      Number(product.portion_price) > 0 && (
                        <span className="portion-price">
                          Portion: {formatPrice(
                            product.portion_price,
                            store.currency
                          )}
                          {product.portions_per_unit
                            ? ` · ${product.portions_per_unit} per ${product.unit || "unit"}`
                            : ""}
                        </span>
                      )}

                    <Link
                      className="add-button"
                      to={`/s/${encodeURIComponent(slug)}/products/${encodeURIComponent(product.id)}`}
                      state={{ product, store }}
                    >
                      View product
                      <i className="bi bi-arrow-right ms-2" />
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-products">
              <div className="empty-products-icon">
                <i className="bi bi-shop-window" />
              </div>

              <h3>
                {search
                  ? "No matching products"
                  : "Products are coming soon"}
              </h3>

              <p>
                {search
                  ? "Try another search term."
                  : "This store has not published any products yet. Please check back soon."}
              </p>
            </div>
          )}
        </section>
      </main>

      <footer className="store-footer">
        <div className="store-footer-inner">
          <div>
            <strong>{store.name}</strong>
            <p>Powered by MyDuka</p>
          </div>

          <Link to="/cart">
            <i className="bi bi-bag me-2" />
            View shopping cart ({cartCount})
          </Link>
        </div>

        {(store.contact_phone || store.contact_email) && (
          <div className="store-contact" aria-label="Contact the shop">
            <strong>Questions about an order? Contact us</strong>
            <div className="store-contact-links">
              {store.contact_phone && (
                <a href={"tel:" + String(store.contact_phone).replace(/[^0-9+]/g, "")}>
                  <i className="bi bi-telephone me-2" />
                  Call {store.contact_phone}
                </a>
              )}
              {store.contact_phone && (
                <a
                  href={"https://wa.me/" + whatsappNumber(store.contact_phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <i className="bi bi-whatsapp me-2" />
                  WhatsApp
                </a>
              )}
              {store.contact_email && (
                <a href={"mailto:" + store.contact_email}>
                  <i className="bi bi-envelope me-2" />
                  Email
                </a>
              )}
            </div>
          </div>
        )}
      </footer>
    </div>
  );
}
