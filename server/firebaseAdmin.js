
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";

const currentFile = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFile);

function loadServiceAccount() {
  let serviceAccount;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    serviceAccount = JSON.parse(
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    );
  } else {
    const serviceAccountPath = path.join(
      currentDirectory,
      "serviceAccountKey.json"
    );

    if (!fs.existsSync(serviceAccountPath)) {
      throw new Error("Firebase service account file not found.");
    }

    serviceAccount = JSON.parse(
      fs.readFileSync(serviceAccountPath, "utf8")
    );
  }

  if (
    !serviceAccount.project_id ||
    !serviceAccount.client_email ||
    !serviceAccount.private_key
  ) {
    throw new Error("Firebase service account credentials are incomplete.");
  }

  if (serviceAccount.project_id !== "stationery-management-sy-1e93a") {
    throw new Error("Incorrect Firebase project ID.");
  }

  return serviceAccount;
}

const serviceAccount = loadServiceAccount();

const firebaseApp =
  getApps().length > 0
    ? getApps()[0]
    : initializeApp({
        credential: cert(serviceAccount),
      });

export const db = getFirestore(firebaseApp);
export const adminAuth = getAuth(firebaseApp);

console.log("Firebase Admin connected successfully!");
