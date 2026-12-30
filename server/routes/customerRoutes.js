
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { db } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireReceiptingAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const customersRef = db.collection("customers");
const counterRef = db.collection("systemCounters").doc("customerCode");

// ======================================================
// AUTHORIZATION
// ======================================================

router.use(verifyToken, requireReceiptingAdmin);

// ======================================================
// HELPERS
// ======================================================

const clean = (value) =>
  typeof value === "string" ? value.trim() : "";

const cleanShopCode = (value) =>
  clean(value).toUpperCase();

const getCustomerFields = (data) => {
  const shopName = clean(data.shopName);

  return {
    customerName: clean(data.customerName) || shopName,
    shopCode: cleanShopCode(data.shopCode),
    shopName,

    contactPerson: clean(data.contactPerson),
    contactNumber: clean(data.contactNumber),

    email: clean(data.email).toLowerCase(),

    vatRegistrationNo: clean(data.vatRegistrationNo),
    tinNumber: clean(data.tinNumber),

    address: clean(data.address),

    isActive: data.isActive !== false,
  };
};

const validateCustomer = (customer) => {
  if (!customer.shopCode) {
    return "Shop code is required.";
  }

  if (!/^[A-Z0-9_-]{2,30}$/.test(customer.shopCode)) {
    return "Shop code must contain 2-30 letters, numbers, hyphens or underscores.";
  }

  if (!customer.shopName) {
    return "Shop name is required.";
  }

  if (customer.shopName.length > 150) {
    return "Shop name cannot exceed 150 characters.";
  }

  if (customer.customerName.length > 150) {
    return "Customer name cannot exceed 150 characters.";
  }

  if (customer.contactPerson.length > 150) {
    return "Contact person name cannot exceed 150 characters.";
  }

  if (customer.contactNumber.length > 50) {
    return "Contact number cannot exceed 50 characters.";
  }

  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) {
    return "Please enter a valid email address.";
  }

  if (customer.email.length > 150) {
    return "Email cannot exceed 150 characters.";
  }

  if (customer.vatRegistrationNo.length > 100) {
    return "VAT registration number cannot exceed 100 characters.";
  }

  if (customer.tinNumber.length > 100) {
    return "TIN number cannot exceed 100 characters.";
  }

  if (customer.address.length > 1000) {
    return "Address cannot exceed 1000 characters.";
  }

  return null;
};

// ======================================================
// CUSTOMER CODE GENERATION
// ======================================================

// Generates customer codes such as CUS001, CUS002.
// Uses a Firestore transaction to prevent duplicate codes.

const getNextCustomerCode = async (transaction) => {
  const counterSnapshot = await transaction.get(counterRef);

  let lastNumber = counterSnapshot.exists
    ? Number(counterSnapshot.data().lastNumber || 0)
    : 0;

  // Preserve the existing sequence when upgrading
  // a database that does not yet have a counter.
  if (!counterSnapshot.exists) {
    const existingCustomers = await transaction.get(customersRef);

    for (const doc of existingCustomers.docs) {
      const code = clean(doc.data().customerCode);
      const match = code.match(/^CUS(\d+)$/i);

      if (match) {
        lastNumber = Math.max(
          lastNumber,
          Number(match[1])
        );
      }
    }
  }

  const nextNumber = lastNumber + 1;

  const customerCode = `CUS${String(nextNumber).padStart(3, "0")}`;

  transaction.set(counterRef, {
    lastNumber: nextNumber,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return customerCode;
};

// ======================================================
// CHECK DUPLICATE SHOP CODE
// ======================================================

const findDuplicateShopCode = async (
  transaction,
  shopCode,
  excludedCustomerId = null
) => {
  const snapshot = await transaction.get(
    customersRef.where("shopCode", "==", shopCode)
  );

  return snapshot.docs.find((doc) => {
    if (doc.id === excludedCustomerId) return false;

    return doc.data().isDeleted !== true;
  });
};

// ======================================================
// GET ALL CUSTOMERS
// ======================================================

router.get("/", async (req, res) => {
  try {
    const snapshot = await customersRef
      .orderBy("customerName")
      .get();

    const customers = snapshot.docs
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }))
      .filter((customer) => customer.isDeleted !== true);

    return res.json({
      success: true,
      count: customers.length,
      customers,
    });
  } catch (error) {
    console.error("Get customers error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve customers.",
    });
  }
});

// ======================================================
// GET ONE CUSTOMER
// ======================================================

router.get("/:id", async (req, res) => {
  try {
    const doc = await customersRef
      .doc(req.params.id)
      .get();

    if (!doc.exists || doc.data().isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "Customer not found.",
      });
    }

    return res.json({
      success: true,
      customer: {
        id: doc.id,
        ...doc.data(),
      },
    });
  } catch (error) {
    console.error("Get customer error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve customer.",
    });
  }
});

// ======================================================
// CREATE CUSTOMER
// ======================================================

router.post("/", async (req, res) => {
  try {
    const customerFields = getCustomerFields(req.body);

    const validationError = validateCustomer(customerFields);

    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const docRef = customersRef.doc();

    const customer = await db.runTransaction(async (transaction) => {
      const duplicate = await findDuplicateShopCode(
        transaction,
        customerFields.shopCode
      );

      if (duplicate) {
        throw new Error(
          `Shop code ${customerFields.shopCode} already exists.`
        );
      }

      const customerCode = await getNextCustomerCode(transaction);

      const newCustomer = {
        ...customerFields,

        customerCode,

        isDeleted: false,

        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      transaction.set(docRef, newCustomer);

      return {
        id: docRef.id,
        ...newCustomer,
      };
    });

    return res.status(201).json({
      success: true,
      message: "Customer created successfully.",
      customer,
    });
  } catch (error) {
    console.error("Create customer error:", error);

    const isDuplicate = error.message?.includes("already exists");

    return res.status(isDuplicate ? 409 : 500).json({
      success: false,
      message: isDuplicate
        ? error.message
        : "Failed to create customer.",
    });
  }
});

// ======================================================
// UPDATE CUSTOMER
// Customer code and login association are preserved.
// ======================================================

router.put("/:id", async (req, res) => {
  try {
    const docRef = customersRef.doc(req.params.id);

    const updatedFields = getCustomerFields(req.body);

    const validationError = validateCustomer(updatedFields);

    if (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError,
      });
    }

    const updatedCustomer = await db.runTransaction(
      async (transaction) => {
        const existingDoc = await transaction.get(docRef);

        if (
          !existingDoc.exists ||
          existingDoc.data().isDeleted === true
        ) {
          throw new Error("CUSTOMER_NOT_FOUND");
        }

        const duplicate = await findDuplicateShopCode(
          transaction,
          updatedFields.shopCode,
          req.params.id
        );

        if (duplicate) {
          throw new Error(
            `Shop code ${updatedFields.shopCode} already exists.`
          );
        }

        const updateData = {
          ...updatedFields,
          updatedAt: FieldValue.serverTimestamp(),
        };

        transaction.update(docRef, updateData);

        return {
          id: req.params.id,
          ...existingDoc.data(),
          ...updateData,
        };
      }
    );

    return res.json({
      success: true,
      message: "Customer updated successfully.",
      customer: updatedCustomer,
    });
  } catch (error) {
    console.error("Update customer error:", error);

    if (error.message === "CUSTOMER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Customer not found.",
      });
    }

    const isDuplicate = error.message?.includes("already exists");

    return res.status(isDuplicate ? 409 : 500).json({
      success: false,
      message: isDuplicate
        ? error.message
        : "Failed to update customer.",
    });
  }
});

// ======================================================
// ACTIVATE / DEACTIVATE CUSTOMER
// ======================================================

router.patch("/:id/status", async (req, res) => {
  try {
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "A valid active status is required.",
      });
    }

    const docRef = customersRef.doc(req.params.id);
    const doc = await docRef.get();

    if (!doc.exists || doc.data().isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "Customer not found.",
      });
    }

    await docRef.update({
      isActive,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return res.json({
      success: true,
      message: isActive
        ? "Customer activated successfully."
        : "Customer deactivated successfully.",
    });
  } catch (error) {
    console.error("Update customer status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update customer status.",
    });
  }
});

// ======================================================
// SOFT DELETE CUSTOMER
// Historical orders and invoices are preserved.
// ======================================================

router.delete("/:id", async (req, res) => {
  try {
    const docRef = customersRef.doc(req.params.id);

    const doc = await docRef.get();

    if (!doc.exists || doc.data().isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "Customer not found.",
      });
    }

    await docRef.update({
      isDeleted: true,
      isActive: false,
      deletedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return res.json({
      success: true,
      message: "Customer deleted successfully.",
    });
  } catch (error) {
    console.error("Delete customer error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete customer.",
    });
  }
});

export default router;
