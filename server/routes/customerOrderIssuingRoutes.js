
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../firebaseAdmin.js";
import { verifyToken } from "../middleware/authMiddleware.js";

import {
  ordersRef,
  requireWarehouse,
  getUserId,
  getDateMilliseconds,
  expireOrders,
  readOrderStockItems,
  sendError,
} from "./customerOrderHelpers.js";

const router = express.Router();

router.use(verifyToken);

// ======================================================
// WAREHOUSE ORDER LIST
// ======================================================

router.get(
  "/warehouse",
  requireWarehouse,
  async (req, res) => {
    try {
      await expireOrders();

      const snapshot = await ordersRef
        .where("paymentVerified", "==", true)
        .get();

      const orders = snapshot.docs
        .map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }))
        .filter(
          (order) =>
            order.status !== "expired" &&
            order.status !== "cancelled" &&
            order.stockReturned !== true &&
            order.issued !== true
        );

      return res.json({
        success: true,
        count: orders.length,
        orders,
      });
    } catch (error) {
      console.error("Warehouse order list error:", error);

      return sendError(
        res,
        500,
        "Failed to retrieve warehouse orders"
      );
    }
  }
);

// ======================================================
// GET WAREHOUSE ISSUING HISTORY
// ======================================================

router.get(
  "/issuing",
  requireWarehouse,
  async (req, res) => {
    try {
      const snapshot = await ordersRef
        .where("issued", "==", true)
        .get();

      const issues = snapshot.docs
        .map((doc) => {
          const order = doc.data();

          return {
            id: doc.id,
            orderId: doc.id,
            issueNumber: order.orderNumber || doc.id,
            orderNumber: order.orderNumber || "",
            customerName: order.customerName || "",
            items: order.items || [],
            issueDate: order.issuedAt || null,
            createdAt: order.issuedAt || order.updatedAt || null,
            issuedBy: order.issuedBy || "",
            totalAmount: Number(order.totalAmount || 0),
          };
        })
        .sort(
          (a, b) =>
            getDateMilliseconds(b.issueDate) -
            getDateMilliseconds(a.issueDate)
        );

      return res.json({
        success: true,
        count: issues.length,
        issues,
      });
    } catch (error) {
      console.error("Warehouse issuing history error:", error);

      return sendError(
        res,
        500,
        "Failed to retrieve warehouse issuing history"
      );
    }
  }
);

// ======================================================
// WAREHOUSE APPROVE
// Stock is reserved here, after full payment verification.
// ======================================================

router.post(
  "/:id/approve",
  requireWarehouse,
  async (req, res) => {
    try {
      const orderRef = ordersRef.doc(req.params.id);

      await db.runTransaction(async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);

        if (!orderSnapshot.exists) {
          throw new Error("Order not found");
        }

        const order = orderSnapshot.data();

        if (
          order.paymentVerified !== true ||
          order.paymentStatus !== "verified"
        ) {
          throw new Error(
            "Order must be fully paid before approval"
          );
        }

        if (
          order.status === "expired" ||
          order.status === "cancelled"
        ) {
          throw new Error(
            "Expired or cancelled orders cannot be approved"
          );
        }

        if (order.issued === true) {
          throw new Error("Order has already been issued");
        }

        if (order.stockReturned === true) {
          throw new Error("Order stock has already been returned");
        }

        if (order.warehouseStatus === "approved") {
          throw new Error("Order has already been approved");
        }

        let itemUpdates = [];

        // Legacy orders may already have deducted stock.
        // Do not deduct stock again for legacy orders.
        const alreadyReserved = order.stockDeducted === true;

        if (!alreadyReserved) {
          itemUpdates = await readOrderStockItems(
            transaction,
            order
          );

          // Check all item quantities before writing.
          for (const entry of itemUpdates) {
            if (entry.currentStock < entry.quantity) {
              throw new Error(
                `Insufficient stock for ${
                  entry.item.name || entry.itemId
                }. Available: ${entry.currentStock}, Required: ${entry.quantity}`
              );
            }
          }

          // Reserve stock exactly once.
          for (const entry of itemUpdates) {
            transaction.update(entry.itemRef, {
              currentStock:
                entry.currentStock - entry.quantity,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }

        transaction.update(orderRef, {
          status: "warehouse_approved",
          warehouseStatus: "approved",
          warehouseApproved: true,

          stockDeducted: true,
          stockReturned: false,

          stockReservedAt: alreadyReserved
            ? order.stockReservedAt || FieldValue.serverTimestamp()
            : FieldValue.serverTimestamp(),

          stockReservedBy: alreadyReserved
            ? order.stockReservedBy || getUserId(req)
            : getUserId(req),

          warehouseApprovedAt: FieldValue.serverTimestamp(),
          warehouseApprovedBy: getUserId(req),

          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return res.json({
        success: true,
        message:
          "Order approved by Warehouse. Stock reserved successfully.",
      });
    } catch (error) {
      console.error("Warehouse approval error:", error);

      return sendError(
        res,
        400,
        error.message || "Approval failed"
      );
    }
  }
);

// ======================================================
// WAREHOUSE ISSUE
// currentStock is NOT deducted again.
// Only totalStockOut is updated.
// ======================================================

router.patch(
  "/:id/issue",
  requireWarehouse,
  async (req, res) => {
    try {
      const orderRef = ordersRef.doc(req.params.id);

      await db.runTransaction(async (transaction) => {
        const orderSnapshot = await transaction.get(orderRef);

        if (!orderSnapshot.exists) {
          throw new Error("Order not found");
        }

        const order = orderSnapshot.data();

        if (order.status !== "warehouse_approved") {
          throw new Error(
            "Order must be approved before issuing"
          );
        }

        if (order.paymentVerified !== true) {
          throw new Error(
            "Order must be fully paid before issuing"
          );
        }

        if (order.issued === true) {
          throw new Error("Order has already been issued");
        }

        if (
          order.stockDeducted !== true ||
          order.stockReturned === true
        ) {
          throw new Error("Order stock is not available");
        }

        const itemUpdates = await readOrderStockItems(
          transaction,
          order
        );

        // Stock was deducted during Warehouse approval.
        // Do not deduct currentStock again.
        for (const entry of itemUpdates) {
          transaction.update(entry.itemRef, {
            totalStockOut:
              Number(entry.item.totalStockOut || 0) +
              entry.quantity,

            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        transaction.update(orderRef, {
          status: "issued",
          warehouseStatus: "issued",
          issued: true,

          issuedAt: FieldValue.serverTimestamp(),
          issuedBy: getUserId(req),

          updatedAt: FieldValue.serverTimestamp(),
        });
      });

      return res.json({
        success: true,
        message: "Order issued successfully",
      });
    } catch (error) {
      console.error("Warehouse issue error:", error);

      return sendError(
        res,
        400,
        error.message || "Issue failed"
      );
    }
  }
);

export default router;
