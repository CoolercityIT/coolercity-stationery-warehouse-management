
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

// User and customer routes
import userManagementRoutes from "./routes/userManagementRoutes.js";
import customerRoutes from "./routes/customerRoutes.js";
import invoiceRoutes from "./routes/invoiceRoutes.js";
import customerOrderRoutes from "./routes/customerOrderRoutes.js";

const app = express();

const PORT = process.env.PORT || 5000;

// ======================================================
// CORS CONFIGURATION
// ======================================================

// Add allowed browser origins to CLIENT_URL separated by commas.
// Example:
// CLIENT_URL=http://localhost:5174,https://your-domain.com
//
// Electron packaged application may send Origin: null.
// Enable it explicitly using ALLOW_ELECTRON_ORIGIN=true.

const allowedOrigins = (
  process.env.CLIENT_URL || "http://localhost:5174"
)
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

const allowElectronOrigin =
  process.env.ALLOW_ELECTRON_ORIGIN === "true";

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests without an Origin header.
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = origin.replace(/\/$/, "");

      if (
        allowedOrigins.includes(normalizedOrigin) ||
        (origin === "null" && allowElectronOrigin)
      ) {
        return callback(null, true);
      }

      console.warn("Blocked CORS request from:", origin);

      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);

// ======================================================
// GENERAL MIDDLEWARE
// ======================================================

app.use(express.json({ limit: "10mb" }));

app.use(express.urlencoded({ extended: true }));

// ======================================================
// STATIONERY MANAGEMENT
// ======================================================

app.use("/api/items", verifyToken, requireAdmin, itemRoutes);

app.use("/api/suppliers", verifyToken, requireAdmin, supplierRoutes);

app.use(
  "/api/purchase-orders",
  verifyToken,
  requireAdmin,
  purchaseOrderRoutes
);

app.use(
  "/api/goods-receiving",
  verifyToken,
  requireAdmin,
  goodsReceivingRoutes
);

app.use(
  "/api/stock-register",
  verifyToken,
  requireAdmin,
  stockRegisterRoutes
);

app.use(
  "/api/stock-issuing",
  verifyToken,
  requireAdmin,
  stockIssuingRoutes
);

app.use("/api/reorder", verifyToken, requireAdmin, reorderRoutes);

// ======================================================
// DEPARTMENT MANAGEMENT
// ======================================================

// Authentication and permissions must be enforced
// inside these individual route files.

app.use("/api/department-requests", departmentRequestRoutes);

app.use("/api/departments", departmentRoutes);

// ======================================================
// USER MANAGEMENT
// ======================================================

// Authentication and permissions must be enforced
// inside the user management route file.

app.use("/api/users", userManagementRoutes);

// ======================================================
// WAREHOUSE MANAGEMENT
// ======================================================

// Authentication and permissions must be enforced
// inside these individual route files.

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
// CUSTOMER ORDERS
// ======================================================

// Authentication and permissions are handled
// inside customerOrderRoutes.js.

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
// ======================================================

// Restrict this diagnostic endpoint to authenticated admins.
// Remove this endpoint after deployment if it is no longer needed.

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
