
import { adminAuth, db } from "../firebaseAdmin.js";

// ======================================================
// VERIFY FIREBASE AUTHENTICATION
// ======================================================

export const verifyToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required",
      });
    }

    const token = authHeader.substring(7).trim();

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication token is required",
      });
    }

    const decodedToken = await adminAuth.verifyIdToken(token);

    // Load user information from Firestore.
    const userRef = db.collection("users").doc(decodedToken.uid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(403).json({
        success: false,
        message: "User account is not registered in the system",
      });
    }

    const userData = userDoc.data();

    // Check account status.
    if (
      userData.isActive !== true ||
      userData.isDeleted === true
    ) {
      return res.status(403).json({
        success: false,
        message: "Your account is inactive. Contact the administrator.",
      });
    }

    // Attach authenticated user information.
    req.user = {
      ...decodedToken,

      role: userData.role,
      departmentId: userData.departmentId || null,

      // Customer information.
      customerId: userData.customerId || null,
      customerCode: userData.customerCode || null,
      customerName: userData.customerName || null,
    };

    return next();

  } catch (error) {
    console.error("Authentication error:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired authentication token",
    });
  }
};

// ======================================================
// ADMINISTRATOR PERMISSION
// ======================================================

export const requireAdmin = (req, res, next) => {
  if (
    !req.user ||
    !["admin", "superAdmin"].includes(req.user.role)
  ) {
    return res.status(403).json({
      success: false,
      message: "Administrator permission required",
    });
  }

  return next();
};

// ======================================================
// SUPER ADMIN PERMISSION
// ======================================================

export const requireSuperAdmin = (req, res, next) => {
  if (
    !req.user ||
    !["admin", "superAdmin"].includes(req.user.role)
  ) {
    return res.status(403).json({
      success: false,
      message: "Super Admin permission required",
    });
  }

  return next();
};

// ======================================================
// STATIONERY ADMIN PERMISSION
// ======================================================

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

  return next();
};

// ======================================================
// WAREHOUSE ADMIN PERMISSION
// ======================================================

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

  return next();
};

// ======================================================
// DEPARTMENT USER PERMISSION
// ======================================================

export const requireDepartment = (req, res, next) => {
  if (!req.user || req.user.role !== "department") {
    return res.status(403).json({
      success: false,
      message: "Department account permission required",
    });
  }

  return next();
};

// ======================================================
// RECEIPTING ADMIN PERMISSION
// ======================================================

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

  return next();
};

// ======================================================
// CUSTOMER PERMISSION
// ======================================================

export const requireCustomer = (req, res, next) => {
  if (
    !req.user ||
    req.user.role !== "customer" ||
    !req.user.customerId
  ) {
    return res.status(403).json({
      success: false,
      message: "Customer account permission required",
    });
  }

  return next();
};
