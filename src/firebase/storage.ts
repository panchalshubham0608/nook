import { getStorage } from "firebase/storage";
import app from "./config";

// Uses `VITE_FIREBASE_STORAGE_BUCKET` from Firebase config
// (e.g. `self-chat-514ef.firebasestorage.app`).
export const storage = getStorage(app);
