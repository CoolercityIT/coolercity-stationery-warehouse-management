
import express from "express";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireWarehouseAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(verifyToken, requireWarehouseAdmin);

const allowedFields = [
  "supplierName",
  "contactPerson",
  "phone",
  "email",
  "address",
];

const validateSupplier = (data, isUpdate = false) => {
  const errors = [];

  if (!isUpdate || data.supplierName !== undefined) {
    if (
      typeof data.supplierName !== "string" ||
      !data.supplierName.trim()
    ) {
      errors.push("Supplier name is required.");
    }
  }

  for (const field of [
    "contactPerson",
    "phone",
    "address",
  ]) {
    if (
      data[field] !== undefined &&
      typeof data[field] !== "string"
    ) {
      errors.push(`${field} must be text.`);
    }
  }

  if (data.email !== undefined) {
    if (typeof data.email !== "string") {
      errors.push("Email must be text.");
    } else if (
      data.email.trim() !== "" &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        data.email.trim()
      )
    ) {
      errors.push("Please enter a valid email address.");
    }
  }

  return errors;
};

const normalizeSupplierData = (data) => {
  const normalized = {};

  for (const field of allowedFields) {
    if (data[field] !== undefined) {
      normalized[field] = data[field].trim();
    }
  }

  return normalized;
};

const isValidRequestBody = (body) => {
  return (
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body)
  );
};

// Check whether another active supplier already uses this name.
const supplierNameExists = async (supplierName, excludeId = null) => {
  const snapshot = await db
    .collection("warehouseSuppliers")
    .get();

  const normalizedName = supplierName.trim().toLowerCase();

  return snapshot.docs.some((doc) => {
    if (excludeId && doc.id === excludeId) {
      return false;
    }

    const supplier = doc.data();

    return (
      supplier.isDeleted !== true &&
      typeof supplier.supplierName === "string" &&
      supplier.supplierName.trim().toLowerCase() ===
        normalizedName
    );
  });
};

// ==========================================
// GET: Get all warehouse suppliers
// ==========================================

router.get("/", async (req, res) => {
  try {
    const snapshot = await db
      .collection("warehouseSuppliers")
      .orderBy("supplierName")
      .get();

    const suppliers = snapshot.docs
      .filter((doc) => doc.data().isDeleted !== true)
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));

    return res.status(200).json({
      success: true,
      count: suppliers.length,
      suppliers,
    });
  } catch (error) {
    console.error("Error fetching warehouse suppliers:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve warehouse suppliers.",
    });
  }
});

// ==========================================
// POST: Add a warehouse supplier
// ==========================================

router.post("/", async (req, res) => {
  try {
    if (!isValidRequestBody(req.body)) {
      return res.status(400).json({
        success: false,
        message: "Invalid supplier data.",
      });
    }

    const supplierData = {};

    for (const field of allowedFields) {
      supplierData[field] = req.body[field] ?? "";
    }

    const errors = validateSupplier(supplierData);

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: errors.join(" "),
      });
    }

    const normalizedData =
      normalizeSupplierData(supplierData);

    const duplicate = await supplierNameExists(
      normalizedData.supplierName
    );

    if (duplicate) {
      return res.status(409).json({
        success: false,
        message: "A supplier with this name already exists.",
      });
    }

    const now = new Date();

    const newSupplier = {
      ...normalizedData,
      isActive: true,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    const docRef = await db
      .collection("warehouseSuppliers")
      .add(newSupplier);

    return res.status(201).json({
      success: true,
      message: "Warehouse supplier added successfully.",
      supplier: {
        id: docRef.id,
        ...newSupplier,
      },
    });
  } catch (error) {
    console.error("Error adding warehouse supplier:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to add warehouse supplier.",
    });
  }
});

// ==========================================
// PUT: Update warehouse supplier
// ==========================================

router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidRequestBody(req.body)) {
      return res.status(400).json({
        success: false,
        message: "Invalid supplier data.",
      });
    }

    const updates = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid supplier details provided.",
      });
    }

    const errors = validateSupplier(updates, true);

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: errors.join(" "),
      });
    }

    const normalizedUpdates =
      normalizeSupplierData(updates);

    const supplierRef = db
      .collection("warehouseSuppliers")
      .doc(id);

    const supplierDoc = await supplierRef.get();

    if (
      !supplierDoc.exists ||
      supplierDoc.data().isDeleted === true
    ) {
      return res.status(404).json({
        success: false,
        message: "Supplier not found.",
      });
    }

    if (normalizedUpdates.supplierName !== undefined) {
      const duplicate = await supplierNameExists(
        normalizedUpdates.supplierName,
        id
      );

      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: "Another supplier with this name already exists.",
        });
      }
    }

    normalizedUpdates.updatedAt = new Date();

    await supplierRef.update(normalizedUpdates);

    const updatedDoc = await supplierRef.get();

    return res.status(200).json({
      success: true,
      message: "Supplier updated successfully.",
      supplier: {
        id: updatedDoc.id,
        ...updatedDoc.data(),
      },
    });
  } catch (error) {
    console.error("Error updating warehouse supplier:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update warehouse supplier.",
    });
  }
});

// ==========================================
// PATCH: Activate or deactivate supplier
// ==========================================

router.patch("/:id/status", async (req, res) => {
  try {
    const { isActive } = req.body || {};

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "A valid supplier status is required.",
      });
    }

    const supplierRef = db
      .collection("warehouseSuppliers")
      .doc(req.params.id);

    const supplierDoc = await supplierRef.get();

    if (
      !supplierDoc.exists ||
      supplierDoc.data().isDeleted === true
    ) {
      return res.status(404).json({
        success: false,
        message: "Supplier not found.",
      });
    }

    await supplierRef.update({
      isActive,
      updatedAt: new Date(),
    });

    return res.status(200).json({
      success: true,
      message: isActive
        ? "Supplier activated successfully."
        : "Supplier deactivated successfully.",
    });
  } catch (error) {
    console.error("Error changing warehouse supplier status:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update supplier status.",
    });
  }
});

// ==========================================
// DELETE: Soft-delete warehouse supplier
// ==========================================

router.delete("/:id", async (req, res) => {
  try {
    const supplierRef = db
      .collection("warehouseSuppliers")
      .doc(req.params.id);

    const supplierDoc = await supplierRef.get();

    if (
      !supplierDoc.exists ||
      supplierDoc.data().isDeleted === true
    ) {
      return res.status(404).json({
        success: false,
        message: "Supplier not found.",
      });
    }

    const now = new Date();

    await supplierRef.update({
      isDeleted: true,
      isActive: false,
      deletedAt: now,
      updatedAt: now,
    });

    return res.status(200).json({
      success: true,
      message: "Supplier deleted successfully.",
    });
  } catch (error) {
    console.error("Error deleting warehouse supplier:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete warehouse supplier.",
    });
  }
});

export default router;
