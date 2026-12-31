
import express from "express";
import { FieldValue } from "firebase-admin/firestore";
import { db, adminAuth } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireSuperAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const allowedRoles = [
  "admin",
  "superAdmin",
  "stationeryAdmin",
  "warehouseAdmin",
  "receiptingAdmin",
  "department",
  "customer",
];

// Apply authentication and Super Admin authorization to every route.
router.use(verifyToken, requireSuperAdmin);

// GET: List users (exclude soft-deleted users)
router.get("/", async (req, res) => {
  try {
    const snapshot = await db.collection("users").get();

    const users = snapshot.docs
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }))
      .filter((user) => user.isDeleted !== true);

    return res.status(200).json({
      success: true,
      users,
    });
  } catch (error) {
    console.error("Get users error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve users.",
    });
  }
});

// POST: Create Firebase Auth account and Firestore profile
router.post("/", async (req, res) => {
  let createdUid = null;
  let profileCreated = false;

  try {
    const {
      name,
      email,
      password,
      role,
      departname,
      customerId,
    } = req.body;

    if (!name?.trim() || !email?.trim() || !password || !role) {
      return res.status(400).json({
        success: false,
        message: "Name, email, password and role are required.",
      });
    }

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user role.",
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 6 characters.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    let customerData = null;

    // Validate customer selection.
    if (role === "customer") {
      if (!customerId?.trim()) {
        return res.status(400).json({
          success: false,
          message: "Please select a customer.",
        });
      }

      const customerRef = db.collection("customers").doc(customerId);
      const customerDoc = await customerRef.get();

      if (!customerDoc.exists) {
        return res.status(404).json({
          success: false,
          message: "Selected customer was not found.",
        });
      }

      customerData = customerDoc.data();

      if (
        customerData.isDeleted === true ||
        customerData.isActive === false
      ) {
        return res.status(400).json({
          success: false,
          message: "Selected customer is inactive.",
        });
      }

      // Prevent multiple login accounts for the same customer.
      const existingCustomerUsers = await db
        .collection("users")
        .where("customerId", "==", customerId)
        .get();

      const existingCustomerLogin = existingCustomerUsers.docs.find(
        (doc) => doc.data().isDeleted !== true
      );

      if (existingCustomerLogin) {
        return res.status(409).json({
          success: false,
          message: "This customer already has a login account.",
        });
      }
    }

    // Create Firebase Authentication account.
    const userRecord = await adminAuth.createUser({
      email: normalizedEmail,
      password,
      displayName: name.trim(),
      disabled: false,
    });

    createdUid = userRecord.uid;

    // Create Firestore user profile.
    const userProfile = {
      uid: createdUid,
      name: name.trim(),
      email: normalizedEmail,
      role,
      departname:
        role === "department" ? departname?.trim() || "" : "",
      isActive: true,
      isDeleted: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    // Link customer login to existing customer record.
    if (role === "customer") {
      userProfile.customerId = customerId;
      userProfile.customerCode = customerData.customerCode || "";
      userProfile.customerName = customerData.customerName || "";
    }

    await db.collection("users").doc(createdUid).set(userProfile);
    profileCreated = true;

    // Save login UID in customer document for future reference.
    if (role === "customer") {
      await db.collection("customers").doc(customerId).update({
        loginUid: createdUid,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return res.status(201).json({
      success: true,
      message:
        role === "customer"
          ? "Customer login account created successfully."
          : "User created successfully.",
      uid: createdUid,
    });
  } catch (error) {
    console.error("Create user error:", error);

    // Roll back partially created records if account creation fails.
    if (createdUid) {
      try {
        if (profileCreated) {
          await db.collection("users").doc(createdUid).delete();
        }

        await adminAuth.deleteUser(createdUid);
      } catch (rollbackError) {
        console.error("User rollback error:", rollbackError);
      }
    }

    const isDuplicateEmail =
      error.code === "auth/email-already-exists";

    return res.status(isDuplicateEmail ? 409 : 500).json({
      success: false,
      message: isDuplicateEmail
        ? "This email address is already registered."
        : "Failed to create user. Please try again.",
    });
  }
});

// PUT: Update user details, role and department
router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const {
      name,
      role,
      departname,
      customerId,
    } = req.body;

    if (!name?.trim() || !role) {
      return res.status(400).json({
        success: false,
        message: "Name and role are required.",
      });
    }

    if (!allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user role.",
      });
    }

    const userRef = db.collection("users").doc(id);
    const userDoc = await userRef.get();

    if (!userDoc.exists || userDoc.data().isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    const currentUser = userDoc.data();

    // Prevent Super Admin from removing their own Super Admin role.
    if (id === req.user.uid && role !== "superAdmin") {
      return res.status(400).json({
        success: false,
        message: "You cannot change your own Super Admin role.",
      });
    }

    // Validate customer selection if role is customer.
    let customerData = null;

    if (role === "customer") {
      if (!customerId?.trim()) {
        return res.status(400).json({
          success: false,
          message: "Please select a customer.",
        });
      }

      const customerRef = db.collection("customers").doc(customerId);
      const customerDoc = await customerRef.get();

      if (!customerDoc.exists) {
        return res.status(404).json({
          success: false,
          message: "Selected customer was not found.",
        });
      }

      customerData = customerDoc.data();

      if (
        customerData.isDeleted === true ||
        customerData.isActive === false
      ) {
        return res.status(400).json({
          success: false,
          message: "Selected customer is inactive.",
        });
      }

      // Prevent another active user from using the same customer record.
      const existingCustomerUsers = await db
        .collection("users")
        .where("customerId", "==", customerId)
        .get();

      const duplicate = existingCustomerUsers.docs.find(
        (doc) =>
          doc.id !== id &&
          doc.data().isDeleted !== true
      );

      if (duplicate) {
        return res.status(409).json({
          success: false,
          message: "This customer already has another login account.",
        });
      }
    }

    // Update Firebase Authentication display name.
    await adminAuth.updateUser(id, {
      displayName: name.trim(),
    });

    const updateData = {
      name: name.trim(),
      role,
      departname:
        role === "department" ? departname?.trim() || "" : "",
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (role === "customer") {
      updateData.customerId = customerId;
      updateData.customerCode = customerData.customerCode || "";
      updateData.customerName = customerData.customerName || "";
    } else if (currentUser.customerId) {
      // Remove customer association if role is changed.
      updateData.customerId = FieldValue.delete();
      updateData.customerCode = FieldValue.delete();
      updateData.customerName = FieldValue.delete();

      const oldCustomerRef = db
        .collection("customers")
        .doc(currentUser.customerId);

      const oldCustomerDoc = await oldCustomerRef.get();

      if (
        oldCustomerDoc.exists &&
        oldCustomerDoc.data().loginUid === id
      ) {
        await oldCustomerRef.update({
          loginUid: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    await userRef.update(updateData);

    // Remove previous customer login reference when changing customers.
    if (
      role === "customer" &&
      currentUser.customerId &&
      currentUser.customerId !== customerId
    ) {
      const oldCustomerRef = db
        .collection("customers")
        .doc(currentUser.customerId);

      const oldCustomerDoc = await oldCustomerRef.get();

      if (
        oldCustomerDoc.exists &&
        oldCustomerDoc.data().loginUid === id
      ) {
        await oldCustomerRef.update({
          loginUid: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    // Save new customer login reference.
    if (role === "customer") {
      await db.collection("customers").doc(customerId).update({
        loginUid: id,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return res.status(200).json({
      success: true,
      message: "User details updated successfully.",
    });
  } catch (error) {
    console.error("Update user error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update user details. Please try again.",
    });
  }
});

// PATCH: Activate or deactivate user
router.patch("/:id/status", async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "A valid account status is required.",
      });
    }

    // Prevent deactivating the currently logged-in account.
    if (id === req.user.uid && !isActive) {
      return res.status(400).json({
        success: false,
        message: "You cannot deactivate your own account.",
      });
    }

    const userRef = db.collection("users").doc(id);
    const userDoc = await userRef.get();

    if (!userDoc.exists || userDoc.data().isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    await adminAuth.updateUser(id, {
      disabled: !isActive,
    });

    await userRef.update({
      isActive,
      updatedAt: FieldValue.serverTimestamp(),
    });

    return res.status(200).json({
      success: true,
      message: `User ${isActive ? "activated" : "deactivated"} successfully.`,
    });
  } catch (error) {
    console.error("Update user status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update user status. Please try again.",
    });
  }
});

// DELETE: Soft-delete user
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;

    // Prevent deleting the currently logged-in account.
    if (id === req.user.uid) {
      return res.status(400).json({
        success: false,
        message: "You cannot delete your own account.",
      });
    }

    const userRef = db.collection("users").doc(id);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "No Firestore user profile found for this UID.",
      });
    }

    const userData = userDoc.data();

    if (userData.isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "This user has already been deleted.",
      });
    }

    // Disable Firebase Authentication account.
    await adminAuth.updateUser(id, {
      disabled: true,
    });

    // Soft-delete Firestore profile.
    await userRef.update({
      isActive: false,
      isDeleted: true,
      deletedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    // Remove customer login reference, but preserve customer record.
    if (userData.customerId) {
      const customerRef = db
        .collection("customers")
        .doc(userData.customerId);

      const customerDoc = await customerRef.get();

      if (
        customerDoc.exists &&
        customerDoc.data().loginUid === id
      ) {
        await customerRef.update({
          loginUid: FieldValue.delete(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: "User deleted successfully.",
    });
  } catch (error) {
    console.error("Delete user error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete user. Please try again.",
    });
  }
});

export default router;
