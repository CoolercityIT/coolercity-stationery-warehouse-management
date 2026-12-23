
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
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

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// ======================================================
// GENERAL MIDDLEWARE
// ======================================================

app.use(
  cors({
    origin: process.env.CLIENT_URL || "http://localhost:5174",
    credentials: true,
  })
);

app.use(express.json());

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
// CUSTOMER ORDERS
// ======================================================

// Authentication and permissions are handled
// inside customerOrderRoutes.js.

app.use("/api/customer/orders", customerOrderRoutes);

// ======================================================
// ROOT ENDPOINT
// ======================================================

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Stationery Management API is running!",
  });
});

// ======================================================
// HEALTH CHECK
// ======================================================

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    status: "OK",
  });
});

// ======================================================
// FIREBASE CONNECTION TEST
// ======================================================

app.get("/api/firebase-test", async (req, res) => {
  try {
    await db.collection("items").limit(1).get();

    res.json({
      success: true,
      message: "Firebase Firestore connected successfully!",
    });
  } catch (error) {
    console.error("Firestore test failed:", error);

    res.status(500).json({
      success: false,
      message: "Firebase connection failed",
    });
  }
});

// ======================================================
// AUTHENTICATION TEST
// ======================================================

app.get("/api/protected", verifyToken, (req, res) => {
  res.json({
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

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
});

// ======================================================
// START SERVER
// ======================================================

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
