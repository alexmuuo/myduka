import {
  Suspense,
  lazy,
} from "react";

import {
  Routes,
  Route,
  Navigate,
  useLocation,
  useParams,
  Link,
} from "react-router-dom";

// Shared navigation
import Navbar from "./components/Navbar";
import AdminNavbar from "./components/AdminNavbar";
import CashierNavbar from "./components/CashierNavbar";
import PlatformHeader from "./components/PlatformHeader";
import PlatformFooter from "./components/PlatformFooter";

// Existing route protection
import AdminProtectedRoute from "./components/AdminProtectedRoute";
import RequirePermission from "./components/RequirePermission";
import CashierProtectedRoute from "./components/CashierProtectedRoute";
import SuperAdminProtectedRoute from "./components/SuperAdminProtectedRoute";

// Automatically discover all JSX pages.
const pageModules = import.meta.glob("./pages/**/*.jsx");

// =====================================================
// PAGE LOADING
// =====================================================

function PageLoading() {
  return (
    <div className="page-loading">
      <div className="page-loading-spinner" />
      <p>Loading MyDuka...</p>
    </div>
  );
}

// =====================================================
// PAGE PLACEHOLDER
// =====================================================

function PagePlaceholder({ title }) {
  return (
    <div className="page-placeholder">
      <div className="page-placeholder-icon">✦</div>

      <h2>{title}</h2>

      <p>
        This page is registered and ready for development.
      </p>

      <span>MYDUKA</span>
    </div>
  );
}

// =====================================================
// LAZY PAGES
// =====================================================

// Each page is wrapped in React.lazy once, when this module loads, so a
// page's component identity never changes between renders. Nothing is
// downloaded until the page is first rendered.
const lazyPages = Object.fromEntries(
  Object.entries(pageModules).map(([path, load]) => [path, lazy(load)])
);

// Old shop links (/store/<slug>) keep working and land on /s/<slug>.
function StoreRedirect({ withProduct = false }) {
  const { slug, productId } = useParams();
  const base = `/s/${encodeURIComponent(slug)}`;

  return (
    <Navigate
      to={withProduct ? `${base}/products/${encodeURIComponent(productId)}` : base}
      replace
    />
  );
}

function AutoPage({ file, title }) {
  const possibleFiles = Array.isArray(file) ? file : [file];
  const matchedPath = possibleFiles.find((path) => lazyPages[path]);
  const PageComponent = matchedPath ? lazyPages[matchedPath] : null;

  if (!PageComponent) {
    console.error(
      `MyDuka page not found: ${title}`,
      file
    );

    return <PagePlaceholder title={title} />;
  }

  return (
    <Suspense fallback={<PageLoading />}>
      <PageComponent />
    </Suspense>
  );
}

// =====================================================
// LEGACY LINKS
// =====================================================

// Customers now sign in per shop at /s/<shop>/account. Old single-shop links
// (/login, /account, /products ...) go to the shop the visitor last used, or
// to the MyDuka home page when there is none.
function lastShopPath(suffix = "") {
  let slug;

  try {
    slug = localStorage.getItem("mydukaActiveStore") || "";
  } catch {
    slug = "";
  }

  return slug ? `/s/${encodeURIComponent(slug)}${suffix}` : "/";
}

function LegacyShopRedirect({ suffix = "" }) {
  return <Navigate to={lastShopPath(suffix)} replace />;
}

// =====================================================
// NOT FOUND
// =====================================================

function NotFound() {
  return (
    <div className="page-placeholder">
      <h1>404</h1>

      <h2>Page not found</h2>

      <p>
        The page you requested does not exist.
      </p>

      <Link to="/">
        Return home
      </Link>
    </div>
  );
}

// =====================================================
// MAIN APP
// =====================================================

function App() {
  const location = useLocation();
  const pathname = location.pathname;

  const isAdminLogin = pathname === "/admin-login";
  const isCashierLogin = pathname === "/cashier-login";
  const isSuperAdminLogin = pathname === "/superadmin-login";
  const isBusinessRegister = pathname === "/business-register";
  const isAcceptInvitation = pathname === "/accept-invitation";

  const isAdminPage =
    pathname === "/admin" ||
    pathname.startsWith("/admin/");

  const isCashierWorkspace =
    pathname.startsWith("/cashier/");

  const isSuperAdminPage =
    pathname === "/superadmin" ||
    pathname.startsWith("/superadmin/");

  // Sign-in and registration screens draw their own full-page layout.
  const isStandaloneAuthPage =
    isAdminLogin ||
    isCashierLogin ||
    isSuperAdminLogin ||
    isBusinessRegister ||
    isAcceptInvitation;

  // Shop pages (a customer's view of one business) get the shop navbar.
  const isShopPage =
    pathname.startsWith("/s/") ||
    pathname.startsWith("/store/") ||
    ["/cart", "/checkout", "/order-confirmation", "/wishlist"].includes(pathname);

  const showAdminNavbar =
    isAdminPage && !isAdminLogin;

  const showCashierNavbar =
    isCashierWorkspace;

  const showCustomerNavbar = isShopPage;

  // Everything else that is not a workspace or a sign-in screen belongs to the
  // MyDuka platform itself: home, about, terms, privacy and "not found".
  const showPlatformChrome =
    !isShopPage &&
    !isStandaloneAuthPage &&
    !isAdminPage &&
    !isCashierWorkspace &&
    !isSuperAdminPage;

  return (
    <>
      {/* =================================================
          GLOBAL NAVIGATION
      ================================================= */}

      {showAdminNavbar ? (
        <AdminNavbar />
      ) : showCashierNavbar ? (
        <CashierNavbar />
      ) : showCustomerNavbar ? (
        <Navbar />
      ) : showPlatformChrome ? (
        <PlatformHeader />
      ) : null}

      <Routes>

        {/* =================================================
            PUBLIC HOMEPAGE
        ================================================= */}

        <Route
          path="/"
          element={
            <AutoPage
              file="./pages/Home.jsx"
              title="Homepage"
            />
          }
        />

        {/* =================================================
            CUSTOMER STOREFRONT
        ================================================= */}

        <Route path="/store/:slug" element={<StoreRedirect />} />

        <Route
          path="/store/:slug/products/:productId"
          element={<StoreRedirect withProduct />}
        />

        <Route
          path="/s/:slug"
          element={
            <AutoPage
              file="./pages/storefront/StorefrontHome.jsx"
              title="Storefront"
            />
          }
        />

        <Route
          path="/s/:slug/account"
          element={
            <AutoPage
              file="./pages/storefront/StorefrontAccount.jsx"
              title="Storefront account"
            />
          }
        />

        <Route
          path="/s/:slug/products/:productId"
          element={
            <AutoPage
              file="./pages/storefront/StorefrontProductDetails.jsx"
              title="Storefront product details"
            />
          }
        />
        <Route path="/products" element={<LegacyShopRedirect suffix="" />} />
        <Route path="/products/:id" element={<LegacyShopRedirect suffix="" />} />

        <Route
          path="/cart"
          element={
            <AutoPage
              file="./pages/Cart.jsx"
              title="Shopping cart"
            />
          }
        />

        <Route
          path="/checkout"
          element={
            <AutoPage
              file="./pages/Checkout.jsx"
              title="Checkout"
            />
          }
        />

        <Route
          path="/order-confirmation"
          element={
            <AutoPage
              file="./pages/OrderConfirmation.jsx"
              title="Order confirmation"
            />
          }
        />
        <Route path="/track-order" element={<LegacyShopRedirect suffix="/account" />} />

        <Route
          path="/wishlist"
          element={
            <AutoPage
              file="./pages/Wishlist.jsx"
              title="Wishlist"
            />
          }
        />
        <Route path="/ask-support" element={<LegacyShopRedirect suffix="" />} />





        {/* =================================================
            CUSTOMER AUTHENTICATION
        ================================================= */}

        <Route
          path="/about"
          element={
            <AutoPage
              file="./pages/About.jsx"
              title="About MyDuka"
            />
          }
        />

        <Route
          path="/terms"
          element={
            <AutoPage
              file="./pages/Terms.jsx"
              title="Terms of use"
            />
          }
        />

        <Route
          path="/privacy"
          element={
            <AutoPage
              file="./pages/Privacy.jsx"
              title="Privacy policy"
            />
          }
        />
        <Route path="/login" element={<LegacyShopRedirect suffix="" />} />
        <Route path="/register" element={<LegacyShopRedirect suffix="" />} />
        <Route path="/forgot-password" element={<LegacyShopRedirect suffix="" />} />
        <Route path="/reset-password" element={<LegacyShopRedirect suffix="" />} />

        {/* =================================================
            CUSTOMER ACCOUNT
        ================================================= */}
        <Route path="/account" element={<LegacyShopRedirect suffix="/account" />} />
        <Route path="/account/orders" element={<LegacyShopRedirect suffix="/account" />} />
        <Route path="/account/orders/:id" element={<LegacyShopRedirect suffix="/account" />} />
        <Route path="/account/profile" element={<LegacyShopRedirect suffix="/account" />} />

        {/* =================================================
            BUSINESS REGISTRATION AND LOGIN
        ================================================= */}

        <Route
          path="/business-register"
          element={
            <AutoPage
              file="./pages/BusinessRegister.jsx"
              title="Register your business"
            />
          }
        />

        <Route
          path="/admin-login"
          element={
            <AutoPage
              file="./pages/AdminLogin.jsx"
              title="Business admin login"
            />
          }
        />

        {/* =================================================
            SUPER ADMIN LOGIN
        ================================================= */}

        <Route
          path="/superadmin-login"
          element={
            <AutoPage
              file="./pages/SuperAdminLogin.jsx"
              title="Super Admin login"
            />
          }
        />

        {/* =================================================
            SUPER ADMIN WORKSPACE
        ================================================= */}

        <Route element={<SuperAdminProtectedRoute />}>

          <Route
            path="/superadmin"
            element={
              <Navigate
                to="/superadmin/dashboard"
                replace
              />
            }
          />

          {/* Dashboard */}

          <Route
            path="/superadmin/dashboard"
            element={
              <AutoPage
                file="./pages/superadmin/Dashboard.jsx"
                title="Platform overview"
              />
            }
          />

          {/* Businesses */}

          <Route
            path="/superadmin/businesses"
            element={
              <AutoPage
                file="./pages/superadmin/Businesses.jsx"
                title="Businesses"
              />
            }
          />

          {/* Business details */}

          <Route
            path="/superadmin/businesses/:id"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/BusinessDetails.jsx",
                ]}
                title="Business details"
              />
            }
          />

          {/* Subscriptions */}

          <Route
            path="/superadmin/subscriptions"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/Subscriptions.jsx",
                ]}
                title="Subscriptions"
              />
            }
          />

          {/* Subscription plans */}

          <Route
            path="/superadmin/plans"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/Plans.jsx",
                ]}
                title="Subscription plans"
              />
            }
          />

          {/* Platform users */}

          <Route
            path="/superadmin/users"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/Users.jsx",
                ]}
                title="Platform users"
              />
            }
          />

          {/* Analytics */}

          <Route
            path="/superadmin/analytics"
            element={
              <AutoPage
                file="./pages/superadmin/Analytics.jsx"
                title="Platform analytics"
              />
            }
          />

          {/* Support */}

          <Route
            path="/superadmin/support"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/Support.jsx",
                ]}
                title="Support management"
              />
            }
          />

          {/* Notifications */}

          <Route
            path="/superadmin/notifications"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/Notifications.jsx",
                ]}
                title="Notifications"
              />
            }
          />

          {/* Audit logs */}

          <Route
            path="/superadmin/audit-logs"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/AuditLogs.jsx",
                ]}
                title="Audit logs"
              />
            }
          />

          {/* Platform settings */}

          <Route
            path="/superadmin/settings"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/Settings.jsx",
                ]}
                title="Platform settings"
              />
            }
          />

          {/* Super Admin profile */}

          <Route
            path="/superadmin/profile"
            element={
              <AutoPage
                file={[
                  "./pages/superadmin/Profile.jsx",
                ]}
                title="Super Admin profile"
              />
            }
          />

        </Route>

        {/* =================================================
            BUSINESS ADMIN WORKSPACE
        ================================================= */}

        <Route element={<AdminProtectedRoute />}>

          <Route
            path="/admin/orders/:id"
            element={<Navigate to="/admin/orders" replace />}
          />

          <Route
            path="/admin"
            element={
              <AutoPage
                file="./pages/AdminDashboard.jsx"
                title="Business dashboard"
              />
            }
          />

          <Route
            path="/admin/products"
            element={
              <RequirePermission permission="products.view">
                <AutoPage
                  file="./pages/seller/Products.jsx"
                  title="Products"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/categories"
            element={
              <RequirePermission permission="products.create">
                <AutoPage
                  file="./pages/seller/Categories.jsx"
                  title="Categories"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/inventory"
            element={
              <RequirePermission permission="inventory.view">
                <AutoPage
                  file="./pages/seller/Inventory.jsx"
                  title="Inventory"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/stock-history"
            element={
              <RequirePermission permission="inventory.view">
                <AutoPage
                  file="./pages/seller/StockHistory.jsx"
                  title="Stock history"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/stock-transfers"
            element={
              <RequirePermission permission="inventory.transfer">
                <AutoPage
                  file="./pages/seller/StockTransfers.jsx"
                  title="Stock transfers"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/orders"
            element={
              <RequirePermission permission="orders.view">
                <AutoPage
                  file="./pages/seller/Orders.jsx"
                  title="Orders"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/customers"
            element={
              <RequirePermission permission="customers.view">
                <AutoPage
                  file="./pages/seller/Customers.jsx"
                  title="Customers"
                />
              </RequirePermission>
            }
          />
          <Route
            path="/admin/messages"
            element={<Navigate to="/admin" replace />}
          />

          <Route
            path="/admin/deliveries"
            element={
              <RequirePermission permission="orders.view">
                <AutoPage
                  file="./pages/seller/Deliveries.jsx"
                  title="Deliveries"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/sales"
            element={
              <RequirePermission permission="sales.view">
                <AutoPage
                  file="./pages/seller/Sales.jsx"
                  title="Sales"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/pos-sales"
            element={
              <RequirePermission permission="sales.view">
                <AutoPage
                  file="./pages/seller/POSSales.jsx"
                  title="POS sales"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/reports"
            element={
              <RequirePermission permission="reports.view">
                <AutoPage
                  file="./pages/seller/Reports.jsx"
                  title="Reports"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/cashiers"
            element={
              <RequirePermission permission="staff.view">
                <AutoPage
                  file="./pages/seller/Cashiers.jsx"
                  title="Cashiers"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/branches"
            element={
              <AutoPage
                file="./pages/seller/Branches.jsx"
                title="Branches"
              />
            }
          />

          <Route
            path="/admin/payments"
            element={
              <RequirePermission permission="payments.view">
                <AutoPage
                  file="./pages/seller/Payments.jsx"
                  title="Payments"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/support"
            element={
              <RequirePermission permission="settings.view">
                <AutoPage
                  file="./pages/seller/Support.jsx"
                  title="Help & Support"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/subscription"
            element={
              <AutoPage
                file="./pages/seller/Subscription.jsx"
                title="Subscription"
              />
            }
          />

          <Route
            path="/admin/settings"
            element={
              <RequirePermission permission="settings.view">
                <AutoPage
                  file="./pages/seller/Settings.jsx"
                  title="Business settings"
                />
              </RequirePermission>
            }
          />

          <Route
            path="/admin/profile"
            element={
              <AutoPage
                file="./pages/seller/Profile.jsx"
                title="Business profile"
              />
            }
          />

        </Route>

        {/* =================================================
            CASHIER LOGIN
        ================================================= */}

        <Route
          path="/accept-invitation"
          element={
            <AutoPage
              file="./pages/AcceptInvitation.jsx"
              title="Accept invitation"
            />
          }
        />

        <Route
          path="/cashier-login"
          element={
            <AutoPage
              file="./pages/cashier/CashierLogin.jsx"
              title="Cashier login"
            />
          }
        />

        {/* =================================================
            CASHIER WORKSPACE
        ================================================= */}

        <Route element={<CashierProtectedRoute />}>

          <Route
            path="/cashier"
            element={
              <Navigate
                to="/cashier/pos"
                replace
              />
            }
          />

          <Route
            path="/cashier/pos"
            element={
              <AutoPage
                file="./pages/cashier/CashierPOS.jsx"
                title="Point of Sale"
              />
            }
          />

          <Route
            path="/cashier/sales-history"
            element={
              <AutoPage
                file="./pages/cashier/SalesHistory.jsx"
                title="Sales history"
              />
            }
          />

          <Route
            path="/cashier/stock"
            element={
              <AutoPage
                file="./pages/cashier/CashierStock.jsx"
                title="Stock"
              />
            }
          />





        </Route>

        {/* =================================================
            DEVELOPMENT
        ================================================= */}
        {import.meta.env.DEV && (


          <Route
            path="/backend-test"
            element={
              <AutoPage
                file="./pages/BackendTest.jsx"
                title="Backend test"
              />
            }
          />
        )}

        {/* =================================================
            FALLBACK
        ================================================= */}

        <Route
          path="*"
          element={<NotFound />}
        />

      </Routes>

      {showPlatformChrome ? <PlatformFooter /> : null}
    </>
  );
}

export default App;
