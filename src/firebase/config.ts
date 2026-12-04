import { initializeApp } from "firebase/app";
import {
    getAuth,
    setPersistence,
    browserLocalPersistence,
} from "firebase/auth";

// Firebase web configuration loaded from Vite environment variables (never hardcoded).
const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string,
    appId: import.meta.env.VITE_FIREBASE_APP_ID as string,
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// TODO(security): Static SPA on GitHub Pages + Firebase Spark tier has no server-side BFF
// for HttpOnly/Secure/SameSite session cookies or custom idle-session expiration. Firebase
// Auth SDK manages client-side tokens in IndexedDB/browser storage. If migrating to a backend
// or Firebase Hosting + Cloud Functions (Blaze), consider Firebase Admin session cookies and
// enabling Firebase App Check for API abuse / rate-limit protection.
setPersistence(auth, browserLocalPersistence).catch(() => {
    console.error("Failed to configure auth persistence.");
});

export default app;
