interface FirebaseLikeError {
    code?: unknown;
}

export function isAuthPopupDismissed(error: unknown): boolean {
    const code =
        typeof error === "object" && error !== null && "code" in error
            ? String((error as FirebaseLikeError).code ?? "")
            : "";
    return (
        code === "auth/popup-closed-by-user" ||
        code === "auth/cancelled-popup-request"
    );
}

export function parseFirebaseAuthError(error: unknown): string {
    const code =
        typeof error === "object" && error !== null && "code" in error
            ? String((error as FirebaseLikeError).code ?? "")
            : "";

    switch (code) {
        case "auth/popup-blocked":
            return "Sign-in popup was blocked by your browser. Please allow popups for this site and try again.";

        case "auth/unauthorized-domain":
            return "This domain isn't authorized for Google Sign-In yet. Add it in Firebase Console → Authentication → Settings.";

        case "auth/operation-not-allowed":
            return "Google Sign-In isn't enabled yet. Turn it on in Firebase Console → Authentication → Sign-in method.";

        case "auth/account-exists-with-different-credential":
            return "An account already exists with this email using a different sign-in method.";

        case "auth/too-many-requests":
            return "Too many sign-in attempts. Please wait a moment and try again.";

        case "auth/network-request-failed":
            return "Network error. Check your internet connection and try again.";

        default:
            return "Could not complete Google Sign-In. Please try again.";
    }
}
