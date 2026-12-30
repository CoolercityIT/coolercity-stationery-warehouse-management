
import express from "express";
import { db, adminAuth } from "../firebaseAdmin.js";
import {
  verifyToken,
  requireStationeryAdmin,
} from "../middleware/authMiddleware.js";

const router = express.Router();

const departmentsRef = db.collection("departments");
const usersRef = db.collection("users");

router.use(verifyToken, requireStationeryAdmin);

// --------------------------------------------------
// HELPERS
// --------------------------------------------------

const clean = (value) =>
  typeof value === "string" ? value.trim() : "";

const normalizeEmail = (value) => clean(value).toLowerCase();

const isValidEmail = (email) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const findDuplicateDepartmentName = async (
  departmentName,
  excludedId = null
) => {
  const snapshot = await departmentsRef.get();

  return snapshot.docs.some((doc) => {
    if (doc.id === excludedId) return false;

    const data = doc.data();

    return (
      data.isDeleted !== true &&
      clean(data.departmentName).toLowerCase() ===
        departmentName.toLowerCase()
    );
  });
};

// --------------------------------------------------
// GET: LIST ALL DEPARTMENTS
// --------------------------------------------------

router.get("/", async (req, res) => {
  try {
    const snapshot = await departmentsRef
      .orderBy("departmentName")
      .get();

    const departments = snapshot.docs
      .filter((doc) => doc.data().isDeleted !== true)
      .map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));

    return res.status(200).json({
      success: true,
      departments,
    });
  } catch (error) {
    console.error("Get departments error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve departments",
    });
  }
});

// --------------------------------------------------
// POST: CREATE DEPARTMENT AND SHARED LOGIN ACCOUNT
// --------------------------------------------------

router.post("/", async (req, res) => {
  let createdUserUid = null;

  try {
    const departmentName = clean(req.body.departmentName);
    const email = normalizeEmail(req.body.email);
    const password = req.body.password;

    if (!departmentName || !email || !password) {
      return res.status(400).json({
        success: false,
        message:
          "Department name, email and password are required",
      });
    }

    if (departmentName.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Department name cannot exceed 100 characters",
      });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    if (
      typeof password !== "string" ||
      password.length < 8
    ) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters",
      });
    }

    const duplicateName = await findDuplicateDepartmentName(
      departmentName
    );

    if (duplicateName) {
      return res.status(409).json({
        success: false,
        message: "This department already exists",
      });
    }

    // Create Firebase Authentication account.
    const authUser = await adminAuth.createUser({
      email,
      password,
      displayName: departmentName,
      disabled: false,
    });

    createdUserUid = authUser.uid;

    const departmentRef = departmentsRef.doc();
    const userRef = usersRef.doc(authUser.uid);
    const now = new Date();

    // Create both Firestore documents together.
    const batch = db.batch();

    batch.set(departmentRef, {
      departmentName,
      email,
      authUid: authUser.uid,
      isActive: true,
      isDeleted: false,
      createdAt: now,
      createdBy: req.user.uid,
      updatedAt: now,
    });

    batch.set(userRef, {
      uid: authUser.uid,
      name: departmentName,
      email,
      role: "department",
      departmentId: departmentRef.id,
      isActive: true,
      isDeleted: false,
      createdAt: now,
      createdBy: req.user.uid,
      updatedAt: now,
    });

    await batch.commit();

    return res.status(201).json({
      success: true,
      message:
        "Department and login account created successfully",
      department: {
        id: departmentRef.id,
        departmentName,
        email,
        authUid: authUser.uid,
        isActive: true,
      },
    });
  } catch (error) {
    console.error("Create department error:", error);

    // Roll back the Firebase Authentication account
    // if Firestore creation failed.
    if (createdUserUid) {
      try {
        await adminAuth.deleteUser(createdUserUid);
      } catch (cleanupError) {
        console.error(
          "Firebase account cleanup failed:",
          cleanupError.message
        );
      }
    }

    if (error.code === "auth/email-already-exists") {
      return res.status(409).json({
        success: false,
        message: "This email address is already registered",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create department",
    });
  }
});

// --------------------------------------------------
// PATCH: ACTIVATE OR DEACTIVATE DEPARTMENT
// --------------------------------------------------

router.patch("/:id/status", async (req, res) => {
  let authUid = null;
  let previousDisabledStatus = null;
  let authStatusChanged = false;

  try {
    const { isActive } = req.body;

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "A valid account status is required",
      });
    }

    const departmentRef = departmentsRef.doc(req.params.id);
    const departmentDoc = await departmentRef.get();

    if (!departmentDoc.exists) {
      return res.status(404).json({
        success: false,
        message: "Department not found",
      });
    }

    const department = departmentDoc.data();

    if (department.isDeleted === true) {
      return res.status(404).json({
        success: false,
        message: "Department not found",
      });
    }

    // Prefer the stored Firebase UID.
    let authUser;

    try {
      if (department.authUid) {
        authUser = await adminAuth.getUser(department.authUid);
      } else {
        authUser = await adminAuth.getUserByEmail(
          normalizeEmail(department.email)
        );
      }
    } catch (lookupError) {
      if (lookupError.code !== "auth/user-not-found") {
        throw lookupError;
      }

      // Support older department records that may have
      // an outdated or missing authUid.
      if (!department.email) {
        throw lookupError;
      }

      authUser = await adminAuth.getUserByEmail(
        normalizeEmail(department.email)
      );
    }

    authUid = authUser.uid;
    previousDisabledStatus = authUser.disabled;

    // Update Firebase Authentication.
    await adminAuth.updateUser(authUid, {
      disabled: !isActive,
    });

    authStatusChanged = true;

    const now = new Date();
    const batch = db.batch();

    batch.update(departmentRef, {
      authUid,
      isActive,
      updatedAt: now,
      updatedBy: req.user.uid,
    });

    batch.set(
      usersRef.doc(authUid),
      {
        uid: authUid,
        name: department.departmentName,
        email: normalizeEmail(department.email || authUser.email),
        role: "department",
        departmentId: departmentRef.id,
        isActive,
        isDeleted: false,
        updatedAt: now,
        updatedBy: req.user.uid,
      },
      { merge: true }
    );

    await batch.commit();

    return res.status(200).json({
      success: true,
      message: isActive
        ? "Department account activated successfully"
        : "Department account deactivated successfully",
    });
  } catch (error) {
    console.error("Update department status error:", error);

    // Attempt to restore the previous Firebase status
    // if the Firestore update failed.
    if (authStatusChanged && authUid) {
      try {
        await adminAuth.updateUser(authUid, {
          disabled: previousDisabledStatus,
        });
      } catch (rollbackError) {
        console.error(
          "Firebase status rollback failed:",
          rollbackError.message
        );
      }
    }

    if (error.code === "auth/user-not-found") {
      return res.status(404).json({
        success: false,
        message:
          "No Firebase Authentication account was found for this department.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update department status",
    });
  }
});

export default router;
