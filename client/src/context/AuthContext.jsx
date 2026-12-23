
import { createContext, useContext, useEffect, useState } from "react";

import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";

import { auth, db } from "../firebase";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [departmentId, setDepartmentId] = useState(null);
  const [permissions, setPermissions] = useState({});
  const [userData, setUserData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setLoading(true);

      // Reset previous user information
      setCurrentUser(null);
      setUserRole(null);
      setDepartmentId(null);
      setPermissions({});
      setUserData(null);

      if (!user) {
        setLoading(false);
        return;
      }

      try {
        const userRef = doc(db, "users", user.uid);
        const userSnapshot = await getDoc(userRef);

        if (!userSnapshot.exists()) {
          console.error("User profile not found in Firestore.");
          await signOut(auth);
          return;
        }

        const data = userSnapshot.data();

        // Check account status
        if (data.isActive !== true || data.isDeleted === true) {
          console.error("This user account is inactive or deleted.");
          await signOut(auth);
          return;
        }

        const allowedRoles = [
          "admin",
          "superAdmin",
          "stationeryAdmin",
          "warehouseAdmin",
          "department",
          "receiptingAdmin",
          "customer",
        ];

        const role = data.role || null;

        if (!allowedRoles.includes(role)) {
          console.error("Invalid user role.");
          await signOut(auth);
          return;
        }

        // Customer accounts must be linked to a customer record
        if (role === "customer" && !data.customerId) {
          console.error("Customer account is not linked to a customer record.");
          await signOut(auth);
          return;
        }

        // Set authenticated user information
        setCurrentUser(user);
        setUserRole(role);
        setDepartmentId(data.departmentId || null);
        setPermissions(data.permissions || {});

        setUserData({
          uid: user.uid,
          name: data.name || "",
          email: data.email || user.email || "",
          role,

          // Department information
          departmentId: data.departmentId || null,

          // Customer information
          customerId: data.customerId || null,
          customerCode: data.customerCode || null,
          customerName: data.customerName || null,

          permissions: data.permissions || {},
          isActive: data.isActive === true,
          isDeleted: data.isDeleted === true,
        });

      } catch (error) {
        console.error("Error loading user profile:", error);
        await signOut(auth);
      } finally {
        setLoading(false);
      }
    });

    return unsubscribe;
  }, []);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        userRole,
        departmentId,
        permissions,
        userData,
        loading,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
