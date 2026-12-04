import {
    GoogleAuthProvider,
    onAuthStateChanged,
    signInWithPopup,
    signOut,
    type User,
} from "firebase/auth";

import { auth } from "../../firebase/config";
import { storageService } from "./storage.service";

// Uses Google OAuth 2.0 / OpenID Connect via Firebase Auth so Nook never handles
// or stores user passwords.
// TODO(security): For additional account protection, consider enabling MFA via
// Firebase Identity Platform and enforcing Firebase App Check.

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
    prompt: "select_account",
});

export const authService = {
    async signInWithGoogle(): Promise<User> {
        const credential = await signInWithPopup(auth, googleProvider);
        return credential.user;
    },

    async logout(): Promise<void> {
        storageService.clearSession();
        await signOut(auth);
        // Reload clears residual in-memory React state and browser caches for the session.
        window.location.reload();
    },

    subscribeToAuthChanges(callback: (user: User | null) => void) {
        return onAuthStateChanged(auth, callback);
    },
};
