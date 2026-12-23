
import { adminAuth, db } from "../firebaseAdmin.js";

// Verify Firebase authentication and load user permissions.
export const verifyToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required",
      });
    }

    const token = authHeader.split(" ")[1];
    const decodedToken = await adminAuth.verifyIdToken(token);

    const userRef = db.collection("users").doc(decodedToken.uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(403).json({
        success: false,
        message: "User account is not registered in the system",
      });
    }

    const userData = userDoc.data();

    if (
      userData.isActive !== true ||
      userData.isDeleted === true
    ) {
      return res.status(403).json({
        success: false,
        message: "Your account is inactive. Contact the administrator.",
      });
    }

    // Attach authenticated user details and permissions.
    req.user = {
      ...decodedToken,
      role: userData.role,
      departmentId: userData.departmentId || null,

      // Customer account identification.
      customerId: userData.customerId || null,
      customerCode: userData.customerCode || null,
      customerName: userData.customerName || null,
    };

    next();
  } catch (error) {
    console.error("Authentication error:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token",
    });
  }
};

// Administrator permission.
export const requireAdmin = (req, res, next) => {
  if (!req.user || !["admin", "superAdmin"].includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: "Administrator permission required",
    });
  }

  next();
};

// Super Admin permission.
export const requireSuperAdmin = (req, res, next) => {
  if (!req.user || !["admin", "superAdmin"].includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: "Super Admin permission required",
    });
  }

  next();
};

// Stationery Admin permission.
export const requireStationeryAdmin = (req, res, next) => {
  if (
    !req.user ||
    !["admin", "superAdmin", "stationeryAdmin"].includes(req.user.role)
  ) {
    return res.status(403).json({
      success: false,
      message: "Stationery Admin permission required",
    });
  }

  next();
};

// Warehouse Admin permission.
export const requireWarehouseAdmin = (req, res, next) => {
  if (
    !req.user ||
    !["admin", "superAdmin", "warehouseAdmin"].includes(req.user.role)
  ) {
    return res.status(403).json({
      success: false,
      message: "Warehouse Admin permission required",
    });
  }

  next();
};

// Department user permission.
export const requireDepartment = (req, res, next) => {
  if (!req.user || req.user.role !== "department") {
    return res.status(403).json({
      success: false,
      message: "Department account permission required",
    });
  }

  next();
};

// Receipting Management permission.
export const requireReceiptingAdmin = (req, res, next) => {
  if (
    !req.user ||
    !["admin", "superAdmin", "receiptingAdmin"].includes(req.user.role)
  ) {
    return res.status(403).json({
      success: false,
      message: "Receipting Admin permission required",
    });
  }

  next();
};

// Customer permission.
export const requireCustomer = (req, res, next) => {
  if (!req.user || req.user.role !== "customer" || !req.user.customerId) {
    return res.status(403).json({
      success: false,
      message: "Customer account permission required",
    });
  }

  next();
};
