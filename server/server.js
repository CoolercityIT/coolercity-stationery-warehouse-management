
import "dotenv/config";

import express from "express";
import cors from "cors";

import { db } from "./firebaseAdmin.js";

import {
  verifyToken,
  requireAdmin,
  requireReceiptingAdmin,
} from "./middleware/authMiddleware.js";

// Stationery management routes
import itemRoutes from "./routes/itemRoutes.js";
import supplierRoutes from "./routes/supplierRoutes.js";
import purchaseOrderRoutes from "./routes/purchaseOrderRoutes.js";
import goodsReceivingRoutes from "./routes/goodsReceivingRoutes.js";
import stockRegisterRoutes from "./routes/stockRegisterRoutes.js";
import stockIssuingRoutes from "./routes/stockIssuingRoutes.js";
import reorderRoutes from "./routes/reorderRoutes.js";
import departmentRoutes from "./routes/departmentRoutes.js";
import departmentRequestRoutes from "./routes/departmentRequestRoutes.js";

// Warehouse routes
import warehouseItemRoutes from "./routes/warehouseItemRoutes.js";
import warehouseSupplierRoutes from "./routes/warehouseSupplierRoutes.js";
import warehouseReceivingRoutes from "./routes/warehouseReceivingRoutes.js";
import warehouseOutletRoutes from "./routes/warehouseOutletRoutes.js";
import warehouseReportRoutes from "./routes/warehouseReportRoutes.js";

// User and finance routes
import userManagementRoutes from "./routes/userManagementRoutes.js";
import customerRoutes from "./routes/customerRoutes.js";
import invoiceRoutes from "./routes/invoiceRoutes.js";

// Customer routes
import customerOrderRoutes from "./routes/customerOrderRoutes.js";
import customerPaymentRoutes from "./routes/customerPaymentRoutes.js";
import customerOrderIssuingRoutes from "./routes/customerOrderIssuingRoutes.js";

const app = express();

const PORT = process.env.PORT || 5000;

// ======================================================
// CORS CONFIGURATION
// ======================================================

// Development and production allowed origins
const defaultAllowedOrigins = [
  "http://localhost:5174",
  "http://127.0.0.1:5174",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

// Additional origins from environment variables
const environmentAllowedOrigins = (
  process.env.CLIENT_URL || ""
)
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

// Combine and remove duplicates
const allowedOrigins = [
  ...new Set([
    ...defaultAllowedOrigins,
    ...environmentAllowedOrigins,
  ]),
];

const allowElectronOrigin =
  process.env.ALLOW_ELECTRON_ORIGIN === "true";

console.log("Allowed CORS origins:", allowedOrigins);
console.log("Allow Electron null origin:", allowElectronOrigin);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests without Origin header
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = origin.replace(/\/$/, "");

      // Allow configured browser origins
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }

      // Allow Electron file:// origin only when explicitly enabled
      if (origin === "null" && allowElectronOrigin) {
        return callback(null, true);
      }

      console.warn("Blocked CORS request from:", origin);

      return callback(new Error("Not allowed by CORS"));
    },

    credentials: true,

    methods: [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ],

    allowedHeaders: [
      "Content-Type",
      "Authorization",
    ],

    optionsSuccessStatus: 204,
  })
);

// ======================================================
// GENERAL MIDDLEWARE
// ======================================================

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

// ======================================================
// STATIONERY MANAGEMENT
// Each route file handles its own authentication
// and role-based authorization.
// ======================================================

app.use("/api/items", itemRoutes);

app.use("/api/suppliers", supplierRoutes);

app.use("/api/purchase-orders", purchaseOrderRoutes);

app.use("/api/goods-receiving", goodsReceivingRoutes);

app.use("/api/stock-register", stockRegisterRoutes);

app.use("/api/stock-issuing", stockIssuingRoutes);

app.use("/api/reorder", reorderRoutes);

// ======================================================
// DEPARTMENT MANAGEMENT
// ======================================================

app.use("/api/department-requests", departmentRequestRoutes);

app.use("/api/departments", departmentRoutes);

// ======================================================
// USER MANAGEMENT
// ======================================================

app.use("/api/users", userManagementRoutes);

// ======================================================
// WAREHOUSE MANAGEMENT
// ======================================================

app.use("/api/warehouse/items", warehouseItemRoutes);

app.use("/api/warehouse/suppliers", warehouseSupplierRoutes);

app.use("/api/warehouse/receiving", warehouseReceivingRoutes);

app.use("/api/warehouse/outlets", warehouseOutletRoutes);

app.use("/warehouse/reports", warehouseReportRoutes);

// ======================================================
// FINANCE / RECEIPTING MANAGEMENT
// ======================================================

app.use(
  "/api/customers",
  verifyToken,
  requireReceiptingAdmin,
  customerRoutes
);

app.use(
  "/api/invoices",
  verifyToken,
  requireReceiptingAdmin,
  invoiceRoutes
);

// ======================================================
// CUSTOMER MANAGEMENT
// ======================================================

// Customer-specific route files retain their own
// authentication and authorization middleware.

app.use("/api/customer/orders", customerPaymentRoutes);

app.use("/api/customer/orders", customerOrderIssuingRoutes);

app.use("/api/customer/orders", customerOrderRoutes);

// ======================================================
// ROOT ENDPOINT
// ======================================================

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Stationery Management API is running!",
    environment: process.env.NODE_ENV || "development",
  });
});

// ======================================================
// HEALTH CHECK
// ======================================================

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    status: "OK",
    message: "API is healthy",
  });
});

// ======================================================
// FIREBASE CONNECTION TEST
// Super Admin / Admin only
// ======================================================

app.get(
  "/api/firebase-test",
  verifyToken,
  requireAdmin,
  async (req, res) => {
    try {
      await db.collection("items").limit(1).get();

      return res.status(200).json({
        success: true,
        message: "Firebase Firestore connected successfully!",
      });
    } catch (error) {
      console.error("Firestore test failed:", error);

      return res.status(500).json({
        success: false,
        message: "Firebase connection failed",
      });
    }
  }
);

// ======================================================
// AUTHENTICATION TEST
// ======================================================

app.get("/api/protected", verifyToken, (req, res) => {
  res.status(200).json({
    success: true,
    message: "You are successfully authenticated!",
    uid: req.user.uid,
    role: req.user.role,
  });
});

// ======================================================
// API 404 HANDLER
// ======================================================

app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    message: `API route not found: ${req.method} ${req.originalUrl}`,
  });
});

// ======================================================
// GLOBAL ERROR HANDLER
// ======================================================

app.use((error, req, res, next) => {
  console.error("Unhandled API error:", error);

  if (res.headersSent) {
    return next(error);
  }

  if (error.message === "Not allowed by CORS") {
    return res.status(403).json({
      success: false,
      message: "Request blocked by CORS policy",
    });
  }

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
});

// ======================================================
// START SERVER
// ======================================================

app.listen(PORT, "0.0.0.0", () => {
  console.log("------------------------------------");
  console.log("Stationery Management API Started");
  console.log("------------------------------------");
  console.log(`Port: ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || "development"}`);
  console.log("Firebase Admin initialization completed");
  console.log("Server listening successfully");
  console.log("------------------------------------");
});
