import { useState } from "react";
import styles from "./AuthForm.module.css";
import Logo from "../assets/logo.png";
import SpinnerLoader from "./SpinnerLoader";
import { APP_CONFIG } from "../config/app";
import { authService } from "../services/firebase/auth.service";
import {
    isAuthPopupDismissed,
    parseFirebaseAuthError,
} from "../utils/firebaseErrorParser";

function GoogleMark({ className }: { className: string }) {
    return (
        <svg
            className={className}
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
        >
            <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.51 5.51 0 0 1-2.39 3.62v3.01h3.87c2.26-2.08 3.57-5.15 3.57-8.66Z"
            />
            <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.11A12 12 0 0 0 12 24Z"
            />
            <path
                fill="#FBBC05"
                d="M5.28 14.28A7.21 7.21 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.11Z"
            />
            <path
                fill="#EA4335"
                d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.11C6.23 6.88 8.88 4.77 12 4.77Z"
            />
        </svg>
    );
}

const AuthForm = () => {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const handleGoogleSignIn = async () => {
        if (loading) return;
        setError(null);

        try {
            setLoading(true);
            await authService.signInWithGoogle();
        } catch (err: unknown) {
            if (!isAuthPopupDismissed(err)) {
                setError(parseFirebaseAuthError(err));
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className={styles.page}>
            <header className={styles.nav}>
                <div className={styles.brand}>
                    <img
                        src={Logo}
                        alt={`${APP_CONFIG.name} logo`}
                        className={styles.navLogo}
                    />
                    <span>{APP_CONFIG.name}</span>
                </div>
            </header>

            <main className={styles.main}>
                <section className={styles.heroCopy}>
                    <h1 className={styles.headline}>
                        A quiet little nook for your{" "}
                        <span className={styles.headlineAccent}>
                            chats &amp; notes.
                        </span>
                    </h1>

                    <p className={styles.lead}>
                        Keep links, snippets, and reminders in your own synced
                        self-chat, and message close friends 1-on-1 — no phone
                        numbers, no noisy feeds, and no passwords to remember.
                    </p>

                    <div className={styles.ctaBlock}>
                        <button
                            type="button"
                            className={styles.googleBtn}
                            onClick={() => void handleGoogleSignIn()}
                            disabled={loading}
                        >
                            {loading ? (
                                <SpinnerLoader size={19} color="#0d9488" />
                            ) : (
                                <GoogleMark className={styles.googleIcon} />
                            )}
                            <span>
                                {loading
                                    ? "Signing in..."
                                    : "Continue with Google"}
                            </span>
                        </button>
                        <span className={styles.ctaCaption}>
                            One-click sign-in. Next, pick a unique @username.
                        </span>

                        {error && (
                            <p className={styles.error} role="alert">
                                <i
                                    className="fa-solid fa-circle-exclamation"
                                    aria-hidden="true"
                                />
                                <span>{error}</span>
                            </p>
                        )}
                    </div>

                    <div className={styles.features}>
                        <div className={styles.featureItem}>
                            <span
                                className={styles.featureIcon}
                                aria-hidden="true"
                            >
                                <i className="fa-solid fa-at" />
                            </span>
                            <span className={styles.featureTitle}>
                                Email stays private
                            </span>
                            <span className={styles.featureDesc}>
                                Friends only ever see your @username and display
                                name.
                            </span>
                        </div>

                        <div className={styles.featureItem}>
                            <span
                                className={styles.featureIcon}
                                aria-hidden="true"
                            >
                                <i className="fa-solid fa-user-check" />
                            </span>
                            <span className={styles.featureTitle}>
                                Invite approval
                            </span>
                            <span className={styles.featureDesc}>
                                Accept or decline chat requests before messaging
                                starts.
                            </span>
                        </div>

                        <div className={styles.featureItem}>
                            <span
                                className={styles.featureIcon}
                                aria-hidden="true"
                            >
                                <i className="fa-solid fa-bookmark" />
                            </span>
                            <span className={styles.featureTitle}>
                                Built-in self-chat
                            </span>
                            <span className={styles.featureDesc}>
                                Saved Messages stays pinned at the top across
                                all devices.
                            </span>
                        </div>
                    </div>
                </section>

                <aside
                    className={styles.previewStage}
                    aria-label="Preview of Nook interface"
                >
                    <div className={styles.previewGlow} aria-hidden="true" />
                    <div className={styles.mockWindow}>
                        <div className={styles.mockSidebar}>
                            <div className={styles.mockSidebarTitle}>
                                <img
                                    src={Logo}
                                    alt=""
                                    className={styles.mockMiniLogo}
                                />
                                <span>{APP_CONFIG.name}</span>
                            </div>

                            <div className={styles.mockChatRow}>
                                <span
                                    className={`${styles.mockAvatar} ${styles.mockAvatarSelf}`}
                                >
                                    <i className="fa-solid fa-bookmark" />
                                </span>
                                <div className={styles.mockRowText}>
                                    <div className={styles.mockRowName}>
                                        Saved Messages
                                    </div>
                                    <div className={styles.mockRowPreview}>
                                        Flight ref · NK482
                                    </div>
                                </div>
                            </div>

                            <div className={styles.mockDivider}>Direct</div>

                            <div
                                className={`${styles.mockChatRow} ${styles.mockChatRowActive}`}
                            >
                                <span
                                    className={`${styles.mockAvatar} ${styles.mockAvatarMaya}`}
                                >
                                    ML
                                </span>
                                <div className={styles.mockRowText}>
                                    <div className={styles.mockRowName}>
                                        Maya Lin
                                    </div>
                                    <div className={styles.mockRowPreview}>
                                        See you at 6!
                                    </div>
                                </div>
                            </div>

                            <div className={styles.mockChatRow}>
                                <span
                                    className={`${styles.mockAvatar} ${styles.mockAvatarSam}`}
                                >
                                    SP
                                </span>
                                <div className={styles.mockRowText}>
                                    <div className={styles.mockRowName}>
                                        Sam Patel
                                    </div>
                                    <div className={styles.mockRowPreview}>
                                        Sent you that link
                                    </div>
                                </div>
                                <span className={styles.mockDot} />
                            </div>
                        </div>

                        <div className={styles.mockChat}>
                            <div className={styles.mockHeader}>
                                <div className={styles.mockHeaderLeft}>
                                    <span
                                        className={`${styles.mockAvatar} ${styles.mockAvatarMaya}`}
                                    >
                                        ML
                                    </span>
                                    <div>
                                        <div className={styles.mockHeaderName}>
                                            Maya Lin
                                        </div>
                                        <div className={styles.mockHeaderSub}>
                                            @maya
                                        </div>
                                    </div>
                                </div>
                                <span className={styles.mockLockPill}>
                                    <i className="fa-solid fa-shield-halved" />
                                    Private
                                </span>
                            </div>

                            <div className={styles.mockMessages}>
                                <span className={styles.mockDate}>Today</span>

                                <div
                                    className={`${styles.mockBubble} ${styles.mockRecv}`}
                                >
                                    Still on for coffee this evening?
                                    <span className={styles.mockTime}>
                                        4:12 PM
                                    </span>
                                </div>

                                <div
                                    className={`${styles.mockBubble} ${styles.mockSent}`}
                                >
                                    Yes! Just dropped the café pin in my Saved
                                    Messages.
                                    <span className={styles.mockTime}>
                                        4:13 PM
                                    </span>
                                </div>

                                <div
                                    className={`${styles.mockBubble} ${styles.mockSent} ${styles.mockSentGrouped}`}
                                >
                                    See you at 6!
                                    <span className={styles.mockTime}>
                                        4:13 PM
                                    </span>
                                </div>
                            </div>

                            <div className={styles.mockComposer}>
                                <div className={styles.mockInputBar}>
                                    <span>Message Maya Lin...</span>
                                    <span className={styles.mockSendDot}>
                                        <i className="fa-solid fa-paper-plane" />
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className={styles.floatingBadge} aria-hidden="true">
                        <i className="fa-solid fa-circle-check" />
                        <span>Synced across web &amp; mobile</span>
                    </div>
                </aside>
            </main>

            <footer className={styles.footer}>
                {APP_CONFIG.name} · Calm messaging &amp; personal notes powered
                by Firebase.
            </footer>
        </div>
    );
};

export default AuthForm;
