import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import styles from "./App.module.css";
import AuthForm from "./components/AuthForm";
import OnboardingForm from "./components/OnboardingForm";
import FullPageLoader from "./components/FullPageLoader";
import ChatPage from "./pages/ChatPage/ChatPage";
import type { UserProfile } from "./types/user";
import { authService } from "./services/firebase/auth.service";
import { userService } from "./services/firebase/user.service";

function App() {
    const [user, setUser] = useState<User | null>(null);
    const [authLoading, setAuthLoading] = useState<boolean>(true);
    const [profile, setProfile] = useState<UserProfile | null>(null);
    const [loadedUid, setLoadedUid] = useState<string | null>(null);
    const [onboardingHoldUid, setOnboardingHoldUid] = useState<string | null>(
        null
    );
    const [profileError, setProfileError] = useState<string | null>(null);
    const [retryKey, setRetryKey] = useState<number>(0);

    useEffect(() => {
        const unsubscribe = authService.subscribeToAuthChanges((currentUser) => {
            setUser(currentUser);
            setAuthLoading(false);
            setProfile(null);
            setLoadedUid(null);
            setOnboardingHoldUid(null);
            setProfileError(null);
        });

        return () => unsubscribe();
    }, []);

    useEffect(() => {
        if (!user) return;

        const targetUid = user.uid;
        const unsubscribe = userService.subscribeToUserProfile(
            targetUid,
            (nextProfile) => {
                setProfile(nextProfile);
                setLoadedUid(targetUid);
                setProfileError(null);
            },
            () => {
                setLoadedUid(targetUid);
                setProfileError(
                    "Unable to load your profile. Make sure your internet connection is active and the latest Firestore security rules are published."
                );
            }
        );

        return () => unsubscribe();
    }, [user, retryKey]);

    const profileLoading =
        user !== null && loadedUid !== user.uid && profileError === null;

    if (authLoading || profileLoading) {
        return <FullPageLoader visible />;
    }

    if (!user) {
        return <AuthForm />;
    }

    if (profileError) {
        return (
            <div className={styles.errorWrapper}>
                <div className={styles.errorCard}>
                    <h1 className={styles.errorTitle}>Connection error</h1>
                    <p className={styles.errorText}>{profileError}</p>
                    <div className={styles.errorActions}>
                        <button
                            type="button"
                            className={styles.primaryBtn}
                            onClick={() => {
                                setProfileError(null);
                                setLoadedUid(null);
                                setRetryKey((k) => k + 1);
                            }}
                        >
                            Retry
                        </button>
                        <button
                            type="button"
                            className={styles.secondaryBtn}
                            onClick={() => void authService.logout()}
                        >
                            Log out
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    const showOnboarding = !profile || onboardingHoldUid === user.uid;

    if (showOnboarding) {
        return (
            <OnboardingForm
                uid={user.uid}
                initialDisplayName={user.displayName ?? ""}
                existingProfile={profile}
                onBeforeCreate={() => setOnboardingHoldUid(user.uid)}
                onCreateFailed={() => setOnboardingHoldUid(null)}
                onComplete={(completedProfile) => {
                    setProfile(completedProfile);
                    setOnboardingHoldUid(null);
                }}
            />
        );
    }

    return <ChatPage key={profile.uid} currentUser={profile} />;
}

export default App;
