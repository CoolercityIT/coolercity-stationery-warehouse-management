
import { Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function ProtectedRoute({
  children,
  allowedRoles = [],
}) {
  const { currentUser, userRole, loading } = useAuth();

  const getRoleDashboard = (role) => {
    switch (role) {
      case "admin":
      case "superAdmin":
      case "stationeryAdmin":
        return "/dashboard";

      case "warehouseAdmin":
        return "/warehouse/dashboard";

      case "department":
        return "/department-requests";

      case "receiptingAdmin":
        return "/customers";

      case "customer":
        return "/customer/dashboard";

      default:
        return "/";
    }
  };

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

  if (!userRole) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        Your account is not authorized. Please contact the administrator.
      </div>
    );
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(userRole)) {
    return (
      <Navigate
        to={getRoleDashboard(userRole)}
        replace
      />
    );
  }

  return children;
}
