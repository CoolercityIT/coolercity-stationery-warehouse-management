import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";

import Login from "./pages/Login";
import DashboardLayout from "./components/DashboardLayout";
import ProtectedRoute from "./components/ProtectedRoute";

// Stationery pages
import Dashboard from "./pages/Dashboard";
import Items from "./pages/Items";
import Suppliers from "./pages/Suppliers";
import PurchaseOrders from "./pages/PurchaseOrders";
import GoodsReceiving from "./pages/GoodsReceiving";
import StockRegister from "./pages/StockRegister";
import StockIssuing from "./pages/StockIssuing";
import ReorderManagement from "./pages/ReorderManagement";
import Reports from "./pages/Reports";
import Departments from "./pages/Departments";
import DepartmentRequests from "./pages/DepartmentRequests";
import MyRequests from "./pages/MyRequests";
import AdminRequests from "./pages/AdminRequests";

// Warehouse pages
import WarehouseItems from "./pages/WarehouseItems";
import WarehouseSuppliers from "./pages/WarehouseSuppliers";
import WarehouseReceiving from "./pages/WarehouseReceiving";
import WarehouseStock from "./pages/WarehouseStock";
import WarehouseReports from "./pages/WarehouseReports";
import WarehouseDashboard from "./pages/WarehouseDashboard";
import UnpaidCustomerOrders from "./pages/UnpaidCustomerOrders";

// Customer Order Issuing
import CustomerOrderIssuing from "./pages/CustomerOrderIssuing";

// System administration
import UserManagement from "./pages/UserManagement";
import ChangePassword from "./pages/ChangePassword";

// Receipting pages
import Customers from "./pages/Customers";
import InvoiceManagement from "./pages/InvoiceManagement";
import InvoiceHistory from "./pages/InvoiceHistory";
import PaymentReview from "./pages/PaymentReview";

// Customer Portal pages
import CustomerDashboard from "./pages/CustomerDashboard";
import CustomerMaterials from "./pages/CustomerMaterials";
import CustomerNewOrder from "./pages/CustomerNewOrder";
import CustomerMyOrders from "./pages/CustomerMyOrders";
import CustomerPayments from "./pages/CustomerPayments";

// Redirect users according to their roles
function HomeRedirect() {
  const { currentUser, userRole, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        Checking authentication...
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate to="/" replace />;
  }

  switch (userRole) {
    case "admin":
    case "superAdmin":
    case "stationeryAdmin":
      return <Navigate to="/dashboard" replace />;

    case "warehouseAdmin":
      return <Navigate to="/warehouse/dashboard" replace />;

    case "department":
      return <Navigate to="/department-requests" replace />;

    case "receiptingAdmin":
      return <Navigate to="/customers" replace />;

    case "customer":
      return <Navigate to="/customer/dashboard" replace />;

    default:
      return (
        <div className="flex min-h-screen items-center justify-center p-6 text-center">
          Your account is not authorized. Please contact the administrator.
        </div>
      );
  }
}

function App() {
  const stationeryRoles = ["admin", "superAdmin", "stationeryAdmin"];

  const warehouseRoles = ["admin", "superAdmin", "warehouseAdmin"];

  const superAdminRoles = ["admin", "superAdmin"];

  // Admin, Super Admin and Customer can access Customer Portal
  const customerRoles = ["admin", "superAdmin", "customer"];

  const departmentRoles = [
    "department",
    "warehouseAdmin",
    "stationeryAdmin",
    "superAdmin",
    "admin",
  ];

  const receiptingRoles = ["admin", "superAdmin", "receiptingAdmin"];

  const allAuthenticatedRoles = [
    "admin",
    "superAdmin",
    "stationeryAdmin",
    "warehouseAdmin",
    "department",
    "receiptingAdmin",
    "customer",
  ];

  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* LOGIN */}
          <Route path="/" element={<Login />} />

          {/* STATIONERY MANAGEMENT */}
          <Route
            element={
              <ProtectedRoute allowedRoles={stationeryRoles}>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<Dashboard />} />

            <Route path="/items" element={<Items />} />

            <Route path="/suppliers" element={<Suppliers />} />

            <Route path="/purchase-orders" element={<PurchaseOrders />} />

            <Route path="/stock-issuing" element={<StockIssuing />} />

            <Route path="/goods-receiving" element={<GoodsReceiving />} />

            <Route path="/reorder-management" element={<ReorderManagement />} />

            <Route path="/stock-register" element={<StockRegister />} />

            <Route path="/reports" element={<Reports />} />

            <Route path="/departments" element={<Departments />} />

            <Route path="/admin-requests" element={<AdminRequests />} />
          </Route>

          {/* WAREHOUSE MANAGEMENT */}
          <Route
            element={
              <ProtectedRoute allowedRoles={warehouseRoles}>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route
              path="/warehouse/dashboard"
              element={<WarehouseDashboard />}
            />

            <Route path="/warehouse/items" element={<WarehouseItems />} />

            <Route
              path="/warehouse/suppliers"
              element={<WarehouseSuppliers />}
            />

            <Route
              path="/warehouse/receiving"
              element={<WarehouseReceiving />}
            />

            {/* CUSTOMER ORDER ISSUING */}
            <Route
              path="/warehouse/customer-order-issuing"
              element={<CustomerOrderIssuing />}
            />

            <Route
              path="/unpaid-customer-orders"
              element={<UnpaidCustomerOrders />}
            />

            <Route path="/warehouse/stock" element={<WarehouseStock />} />

            <Route path="/warehouse/reports" element={<WarehouseReports />} />
          </Route>

          {/* USER MANAGEMENT */}
          <Route
            element={
              <ProtectedRoute allowedRoles={superAdminRoles}>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/user-management" element={<UserManagement />} />
          </Route>

          {/* DEPARTMENT REQUESTS */}
          <Route
            element={
              <ProtectedRoute allowedRoles={departmentRoles}>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route
              path="/department-requests"
              element={<DepartmentRequests />}
            />

            <Route path="/my-requests" element={<MyRequests />} />
          </Route>

          {/* CHANGE PASSWORD */}
          <Route
            element={
              <ProtectedRoute allowedRoles={allAuthenticatedRoles}>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/change-password" element={<ChangePassword />} />
          </Route>

          {/* RECEIPTING MANAGEMENT */}
          <Route
            element={
              <ProtectedRoute allowedRoles={receiptingRoles}>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/customers" element={<Customers />} />

            <Route path="/invoices" element={<InvoiceManagement />} />

            <Route path="/invoice-history" element={<InvoiceHistory />} />

            {/* PAYMENT REVIEW */}
            <Route path="/payment-review" element={<PaymentReview />} />
          </Route>

          {/* CUSTOMER PORTAL */}
          <Route
            element={
              <ProtectedRoute allowedRoles={customerRoles}>
                <DashboardLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/customer/dashboard" element={<CustomerDashboard />} />

            <Route path="/customer/materials" element={<CustomerMaterials />} />

            <Route path="/customer/orders/new" element={<CustomerNewOrder />} />

            <Route path="/customer/orders" element={<CustomerMyOrders />} />

            <Route path="/customer/payments" element={<CustomerPayments />} />
          </Route>

          {/* DEFAULT REDIRECT */}
          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
