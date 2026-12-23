import { useState } from "react";
import { useNavigate, useLocation, Outlet } from "react-router-dom";
import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import { useAuth } from "../context/AuthContext";
import { useTranslation } from "react-i18next";
import i18n from "../i18n";

import {
  LayoutDashboard,
  Package,
  Truck,
  ShoppingCart,
  ClipboardList,
  ArrowDownToLine,
  ArrowUpFromLine,
  AlertTriangle,
  FileBarChart,
  FilePlus,
  History,
  LogOut,
  Warehouse,
  Users,
  Lock,
  ChevronDown,
  ChevronRight,
  CreditCard,
  ClipboardCheck,
  Clock,
} from "lucide-react";

// STATIONERY MANAGEMENT
const stationeryNavigation = [
  { key: "dashboard", icon: LayoutDashboard, path: "/dashboard" },
  { key: "itemManagement", icon: Package, path: "/items" },
  { key: "supplierManagement", icon: Truck, path: "/suppliers" },
  { key: "purchaseOrders", icon: ShoppingCart, path: "/purchase-orders" },
  { key: "goodsReceiving", icon: ArrowDownToLine, path: "/goods-receiving" },
  { key: "stockRegister", icon: ClipboardList, path: "/stock-register" },
  { key: "stockIssuing", icon: ArrowUpFromLine, path: "/stock-issuing" },
  {
    key: "reorderManagement",
    icon: AlertTriangle,
    path: "/reorder-management",
  },
  { key: "reportsAnalytics", icon: FileBarChart, path: "/reports" },
];

// WAREHOUSE MANAGEMENT
const warehouseNavigation = [
  {
    key: "warehouseDashboard",
    icon: LayoutDashboard,
    path: "/warehouse/dashboard",
  },
  { key: "warehouseItems", icon: Package, path: "/warehouse/items" },
  { key: "warehouseSuppliers", icon: Truck, path: "/warehouse/suppliers" },
  {
    key: "stockReceiving",
    icon: ArrowDownToLine,
    path: "/warehouse/receiving",
  },
  {
    key: "customerOrderIssuing",
    icon: ClipboardCheck,
    path: "/warehouse/customer-order-issuing",
  },
  {
    key: "unpaidCustomerOrders",
    icon: Clock,
    path: "/unpaid-customer-orders",
  },
  { key: "warehouseStock", icon: ClipboardList, path: "/warehouse/stock" },
  { key: "warehouseReports", icon: FileBarChart, path: "/warehouse/reports" },
];

// DEPARTMENT ADMIN REQUESTS
const departmentAdminNavigation = [
  { key: "departmentRequests", icon: ClipboardList, path: "/admin-requests" },
];

// DEPARTMENT USER REQUESTS
const departmentUserNavigation = [
  { key: "submitRequest", icon: FilePlus, path: "/department-requests" },
  { key: "myRequests", icon: History, path: "/my-requests" },
];

// SYSTEM ADMINISTRATION
const userManagementNavigation = [
  { key: "userManagement", icon: Users, path: "/user-management" },
];

// ACCOUNT
const accountNavigation = [
  { key: "changePassword", icon: Lock, path: "/change-password" },
];

// RECEIPTING MANAGEMENT
const receiptingNavigation = [
  { key: "customerManagement", icon: Users, path: "/customers" },
  { key: "invoiceManagement", icon: FilePlus, path: "/invoices" },
  { key: "paymentReview", icon: ClipboardCheck, path: "/payment-review" },
];

// CUSTOMER PORTAL
const customerNavigation = [
  {
    key: "customerDashboard",
    icon: LayoutDashboard,
    path: "/customer/dashboard",
  },
  { key: "browseMaterials", icon: Package, path: "/customer/materials" },
  { key: "placeOrder", icon: ShoppingCart, path: "/customer/orders/new" },
  { key: "myOrders", icon: ClipboardList, path: "/customer/orders" },
  { key: "paymentDetails", icon: CreditCard, path: "/customer/payments" },
];

export default function DashboardLayout() {
  const navigate = useNavigate();
  const location = useLocation();

  const { userRole, userData, currentUser } = useAuth();
  const { t } = useTranslation();

  const [openSection, setOpenSection] = useState(null);

  // LANGUAGE CHANGE
  const changeLanguage = (language) => {
    i18n.changeLanguage(language);
    localStorage.setItem("preferredLanguage", language);
  };

  // USER EMAIL
  const email =
    currentUser?.email || auth.currentUser?.email || "Shared account";

  const isCustomer = userRole === "customer";
  const isSuperAdmin = ["admin", "superAdmin"].includes(userRole);

  const navigationSections = [];

  // CUSTOMER
  if (isCustomer) {
    navigationSections.push({
      key: "customerPortal",
      items: customerNavigation,
    });
  }

  // ADMIN / SUPER ADMIN
  else if (isSuperAdmin) {
    navigationSections.push(
      { key: "stationeryManagement", items: stationeryNavigation },
      { key: "warehouseManagement", items: warehouseNavigation },
      {
        key: "departmentStationeryRequests",
        items: departmentAdminNavigation,
      },
      { key: "stationeryRequests", items: departmentUserNavigation },
      { key: "systemAdministration", items: userManagementNavigation },
      { key: "receiptingManagement", items: receiptingNavigation },
      { key: "customerPortal", items: customerNavigation }
    );
  }

  // STATIONERY ADMIN
  else if (userRole === "stationeryAdmin") {
    navigationSections.push(
      { key: "stationeryManagement", items: stationeryNavigation },
      {
        key: "departmentStationeryRequests",
        items: departmentAdminNavigation,
      },
      { key: "stationeryRequests", items: departmentUserNavigation }
    );
  }

  // WAREHOUSE ADMIN
  else if (userRole === "warehouseAdmin") {
    navigationSections.push(
      { key: "warehouseManagement", items: warehouseNavigation },
      { key: "stationeryRequests", items: departmentUserNavigation }
    );
  }

  // DEPARTMENT USER
  else if (userRole === "department") {
    navigationSections.push({
      key: "stationeryRequests",
      items: departmentUserNavigation,
    });
  }

  // RECEIPTING ADMIN
  else if (userRole === "receiptingAdmin") {
    navigationSections.push(
      { key: "receiptingManagement", items: receiptingNavigation },
      { key: "stationeryRequests", items: departmentUserNavigation }
    );
  }

  // ACCOUNT SECTION
  navigationSections.push({
    key: "account",
    items: accountNavigation,
  });

  const allNavigationItems = navigationSections.flatMap(
    (section) => section.items
  );

  // GET NAVIGATION LABEL
  const getItemLabel = (item) => {
    if (!item?.key) {
      return t("navigation.unknownPage");
    }

    return t(`navigation.items.${item.key}`, {
      defaultValue: item.key,
    });
  };

  // CHECK ACTIVE ROUTE
  // Exact matching prevents Place New Order and My Orders
  // from being highlighted at the same time.
  const isItemActive = (item) => {
    if (item.key === "placeOrder" || item.key === "myOrders") {
      return location.pathname === item.path;
    }

    return (
      location.pathname === item.path ||
      location.pathname.startsWith(item.path + "/")
    );
  };

  // CURRENT PAGE
  const currentPage = allNavigationItems.find(isItemActive);

  const currentPageTitle = currentPage
    ? getItemLabel(currentPage)
    : t("app.name");

  // USER ROLE TITLE
  const portalTitle = isCustomer
    ? t("navigation.customerPortal")
    : userRole === "admin"
      ? t("navigation.roles.administrator")
      : userRole === "superAdmin"
        ? t("navigation.roles.superAdmin")
        : userRole === "stationeryAdmin"
          ? t("navigation.roles.stationeryAdmin")
          : userRole === "warehouseAdmin"
            ? t("navigation.roles.warehouseAdmin")
            : userRole === "department"
              ? t("navigation.roles.department")
              : userRole === "receiptingAdmin"
                ? t("navigation.roles.receiptingAdmin")
                : t("navigation.roles.management");

  // LOGOUT
  const handleLogout = async () => {
    try {
      await signOut(auth);
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Logout failed:", error);
      alert(t("navigation.logoutError"));
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 lg:flex">
      {/* SIDEBAR */}
      <aside className="hidden w-64 shrink-0 flex-col bg-slate-900 text-white lg:flex">
        <div className="flex h-20 items-center gap-3 border-b border-slate-700 px-6">
          <div className="rounded-xl bg-blue-600 p-2">
            <Warehouse size={25} />
          </div>

          <div>
            <h1 className="text-sm font-bold">{t("app.name")}</h1>
            <p className="text-xs text-slate-400">{portalTitle}</p>
          </div>
        </div>

        {/* NAVIGATION */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          {navigationSections.map((section) => {
            const isActiveSection = section.items.some(isItemActive);

            const isOpen =
              openSection === section.key ||
              (openSection === null && isActiveSection);

            return (
              <div key={section.key} className="mb-4">
                <button
                  type="button"
                  onClick={() =>
                    setOpenSection(isOpen ? null : section.key)
                  }
                  className="flex w-full items-center justify-between rounded-lg px-3 py-3 text-left text-xs font-bold uppercase tracking-wider text-blue-400 transition hover:bg-slate-800"
                >
                  <span>
                    {t(`navigation.sections.${section.key}`, {
                      defaultValue: section.key,
                    })}
                  </span>

                  {isOpen ? (
                    <ChevronDown size={17} />
                  ) : (
                    <ChevronRight size={17} />
                  )}
                </button>

                {isOpen && (
                  <nav className="mt-1 space-y-1">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = isItemActive(item);

                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => navigate(item.path)}
                          title={getItemLabel(item)}
                          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 pl-5 text-left text-sm transition ${
                            isActive
                              ? "bg-blue-600 font-semibold text-white"
                              : "text-slate-300 hover:bg-slate-800 hover:text-white"
                          }`}
                        >
                          <Icon size={18} />
                          <span>{getItemLabel(item)}</span>
                        </button>
                      );
                    })}
                  </nav>
                )}
              </div>
            );
          })}
        </div>

        {/* SIDEBAR FOOTER */}
        <div className="border-t border-slate-700 p-5">
          <p className="text-xs text-slate-400">{t("app.name")}</p>
          <p className="mt-1 text-xs text-slate-500">
            {t("navigation.version")}
          </p>
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main className="min-w-0 flex-1">
        <header className="flex min-h-20 flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-3 md:px-8">
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold text-slate-800">
              {currentPageTitle}
            </h1>

            <p className="mt-1 text-xs text-slate-500">
              {isCustomer
                ? t("navigation.customerPortal")
                : t("navigation.currentPage")}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {/* LANGUAGE SELECTOR */}
            <select
              value={i18n.language.startsWith("zh") ? "zh" : "en"}
              onChange={(e) => changeLanguage(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-sm text-slate-700 outline-none focus:border-blue-500"
              aria-label={t("login.language")}
            >
              <option value="en">English</option>
              <option value="zh">简体中文</option>
            </select>

            {/* USER AVATAR */}
            <div className="hidden h-9 w-9 items-center justify-center rounded-full bg-blue-100 font-bold text-blue-700 sm:flex">
              {(userData?.name || email).charAt(0).toUpperCase()}
            </div>

            {/* LOGOUT */}
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-red-600"
            >
              <LogOut size={17} />
              <span className="hidden sm:inline">
                {t("navigation.logout")}
              </span>
            </button>
          </div>
        </header>

        <Outlet />
      </main>
    </div>
  );
}
