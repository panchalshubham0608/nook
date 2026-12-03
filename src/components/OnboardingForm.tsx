import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./OnboardingForm.module.css";
import Logo from "../assets/logo.png";
import Avatar from "./Avatar";
import SpinnerLoader from "./SpinnerLoader";
import { APP_CONFIG, CHAT_LIMITS } from "../config/app";
import type { UserProfile } from "../types/user";
import { authService } from "../services/firebase/auth.service";
import { userService } from "../services/firebase/user.service";
import {
    requestService,
    type RelationshipStatus,
} from "../services/firebase/request.service";
import {
    generateUsernameSuggestions,
    validateDisplayName,
    validateUsername,
} from "../utils/chatIds";
import { copyToClipboard } from "../utils/copyToClipboard";

interface OnboardingFormProps {
    uid: string;
    initialDisplayName?: string;
    existingProfile?: UserProfile | null;
    onBeforeCreate: () => void;
    onCreateFailed: () => void;
    onComplete: (profile: UserProfile) => void;
}

type AvailabilityState = "idle" | "checking" | "available" | "taken" | "invalid";

interface CheckedResult {
    username: string;
    status: "available" | "taken" | "error";
}

interface InviteLookup {
    user: UserProfile;
    relationship: RelationshipStatus;
}

export default function OnboardingForm({
    uid,
    initialDisplayName = "",
    existingProfile = null,
    onBeforeCreate,
    onCreateFailed,
    onComplete,
}: OnboardingFormProps) {
    // Step 1 state
    const [displayName, setDisplayName] = useState(() =>
        initialDisplayName.trim().slice(0, CHAT_LIMITS.maxDisplayNameLength)
    );
    const [username, setUsername] = useState("");
    const [checkedResult, setCheckedResult] = useState<CheckedResult | null>(
        null
    );
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Step 2 state (shown once profile is atomically created)
    const [createdProfile, setCreatedProfile] = useState<UserProfile | null>(
        existingProfile
    );
    const [copied, setCopied] = useState(false);
    const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [inviteQuery, setInviteQuery] = useState("");
    const [inviteSearching, setInviteSearching] = useState(false);
    const [inviteSending, setInviteSending] = useState(false);
    const [inviteError, setInviteError] = useState<string | null>(null);
    const [inviteResult, setInviteResult] = useState<InviteLookup | null>(null);
    const [sentHandles, setSentHandles] = useState<string[]>([]);

    const activeProfile = createdProfile ?? existingProfile;
    const step: 1 | 2 = activeProfile ? 2 : 1;

    const suggestions = useMemo(
        () => generateUsernameSuggestions(displayName || initialDisplayName),
        [displayName, initialDisplayName]
    );

    const trimmedUsername = username.trim();
    const validation = trimmedUsername ? validateUsername(username) : null;
    const isUsernameValid = validation?.valid ?? false;
    const normalizedHandle = validation?.normalized ?? "";

    useEffect(() => {
        if (step !== 1 || !isUsernameValid || !normalizedHandle) return;

        let cancelled = false;

        const timer = setTimeout(async () => {
            try {
                const available =
                    await userService.isUsernameAvailable(normalizedHandle);
                if (cancelled) return;
                setCheckedResult({
                    username: normalizedHandle,
                    status: available ? "available" : "taken",
                });
            } catch {
                if (cancelled) return;
                setCheckedResult({
                    username: normalizedHandle,
                    status: "error",
                });
            }
        }, 350);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [step, isUsernameValid, normalizedHandle]);

    useEffect(() => {
        return () => {
            if (copyTimerRef.current) {
                clearTimeout(copyTimerRef.current);
            }
        };
    }, []);

    let availability: AvailabilityState = "idle";
    let availabilityMessage = `${CHAT_LIMITS.minUsernameLength}–${CHAT_LIMITS.maxUsernameLength} characters: a–z, 0–9, _`;

    if (validation) {
        if (!validation.valid) {
            availability = "invalid";
            availabilityMessage = validation.error ?? "Invalid username.";
        } else if (checkedResult?.username === validation.normalized) {
            if (checkedResult.status === "available") {
                availability = "available";
                availabilityMessage = `@${validation.normalized} is available`;
            } else if (checkedResult.status === "taken") {
                availability = "taken";
                availabilityMessage = `@${validation.normalized} is already taken`;
            } else {
                availability = "idle";
                availabilityMessage =
                    "Could not verify availability right now.";
            }
        } else {
            availability = "checking";
            availabilityMessage = "Checking availability...";
        }
    }

    const handleStep1Submit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setError(null);

        const nameCheck = validateDisplayName(displayName);
        if (!nameCheck.valid) {
            setError(nameCheck.error ?? "Invalid display name.");
            return;
        }

        const usernameCheck = validateUsername(username);
        if (!usernameCheck.valid) {
            setError(usernameCheck.error ?? "Invalid username.");
            return;
        }

        try {
            setSubmitting(true);
            // Tell App.tsx to keep OnboardingForm mounted so the user sees Step 2.
            onBeforeCreate();
            const profile = await userService.createUserProfileAndSelfChat(
                uid,
                usernameCheck.normalized,
                nameCheck.trimmed
            );
            setCreatedProfile(profile);
        } catch (err: unknown) {
            onCreateFailed();
            const msg =
                err instanceof Error
                    ? err.message
                    : "Could not finish setup. Please try again.";
            setError(msg);
        } finally {
            setSubmitting(false);
        }
    };

    const handleCopyHandle = async () => {
        if (!activeProfile) return;
        try {
            await copyToClipboard(`@${activeProfile.username}`);
            setCopied(true);
            if (copyTimerRef.current) {
                clearTimeout(copyTimerRef.current);
            }
            copyTimerRef.current = setTimeout(() => {
                setCopied(false);
            }, 2200);
        } catch {
            // Ignore clipboard errors gracefully.
        }
    };

    const handleInviteSearch = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (!activeProfile) return;
        setInviteError(null);
        setInviteResult(null);

        const check = validateUsername(inviteQuery);
        if (!check.valid) {
            setInviteError(check.error ?? "Enter a valid @username.");
            return;
        }

        if (check.normalized === activeProfile.username) {
            setInviteError(
                "That's your own handle — Saved Messages is already pinned for you!"
            );
            return;
        }

        try {
            setInviteSearching(true);
            const found = await userService.lookupUserByUsername(
                check.normalized
            );
            if (!found) {
                setInviteError(`No user found with @${check.normalized}.`);
                return;
            }
            const relationship = await requestService.getRelationshipStatus(
                activeProfile.uid,
                found.uid
            );
            setInviteResult({ user: found, relationship });
        } catch {
            setInviteError("Could not search right now. Try again in a moment.");
        } finally {
            setInviteSearching(false);
        }
    };

    const handleSendInvite = async () => {
        if (!activeProfile || !inviteResult) return;
        setInviteError(null);

        try {
            setInviteSending(true);
            await requestService.sendChatRequest(
                activeProfile,
                inviteResult.user
            );
            const targetHandle = inviteResult.user.username;
            setSentHandles((prev) =>
                prev.includes(targetHandle) ? prev : [...prev, targetHandle]
            );
            setInviteResult(null);
            setInviteQuery("");
        } catch (err: unknown) {
            setInviteError(
                err instanceof Error
                    ? err.message
                    : "Failed to send chat request."
            );
        } finally {
            setInviteSending(false);
        }
    };

    const statusClass =
        availability === "available"
            ? styles.statusAvailable
            : availability === "taken" || availability === "invalid"
              ? styles.statusTaken
              : styles.statusNeutral;

    const usernameGroupClass =
        availability === "available"
            ? `${styles.usernameGroup} ${styles.usernameGroupValid}`
            : availability === "taken" || availability === "invalid"
              ? `${styles.usernameGroup} ${styles.usernameGroupError}`
              : styles.usernameGroup;

    const canSubmit =
        !submitting &&
        displayName.trim().length > 0 &&
        availability !== "taken" &&
        availability !== "invalid" &&
        availability !== "checking" &&
        username.trim().length >= CHAT_LIMITS.minUsernameLength;

    const previewName = displayName.trim() || "Your Name";
    const previewHandle = username.trim() || "your_handle";
    const firstName =
        activeProfile?.displayName.trim().split(/\s+/)[0] ?? "there";

    return (
        <div className={styles.page}>
            <header className={styles.topBar}>
                <div className={styles.brand}>
                    <img
                        src={Logo}
                        alt={`${APP_CONFIG.name} logo`}
                        className={styles.navLogo}
                    />
                    <span className={styles.brandText}>{APP_CONFIG.name}</span>
                </div>

                <nav
                    className={styles.stepper}
                    aria-label="Onboarding progress"
                >
                    <span
                        className={`${styles.stepItem} ${
                            step === 1
                                ? styles.stepItemActive
                                : styles.stepItemDone
                        }`}
                        aria-current={step === 1 ? "step" : undefined}
                    >
                        <span
                            className={`${styles.stepCircle} ${
                                step === 1
                                    ? styles.stepCircleActive
                                    : styles.stepCircleDone
                            }`}
                        >
                            {step === 2 ? (
                                <i
                                    className="fa-solid fa-check"
                                    aria-hidden="true"
                                />
                            ) : (
                                "1"
                            )}
                        </span>
                        <span className={styles.stepLabel}>Profile</span>
                    </span>

                    <span
                        className={`${styles.stepConnector} ${step === 2 ? styles.stepConnectorDone : ""}`}
                        aria-hidden="true"
                    />

                    <span
                        className={`${styles.stepItem} ${step === 2 ? styles.stepItemActive : ""}`}
                        aria-current={step === 2 ? "step" : undefined}
                    >
                        <span
                            className={`${styles.stepCircle} ${step === 2 ? styles.stepCircleActive : ""}`}
                        >
                            2
                        </span>
                        <span className={styles.stepLabel}>Ready</span>
                    </span>
                </nav>

                {step === 1 ? (
                    <button
                        type="button"
                        className={styles.signOutBtn}
                        onClick={() => void authService.logout()}
                        aria-label="Sign out"
                    >
                        <i
                            className="fa-solid fa-right-from-bracket"
                            aria-hidden="true"
                        />
                        <span className={styles.signOutLabel}>Sign out</span>
                    </button>
                ) : (
                    <span aria-hidden="true" />
                )}
            </header>

            <main className={styles.main}>
                {step === 1 ? (
                    <section
                        key="step-1"
                        className={styles.card}
                        aria-labelledby="onboarding-title"
                    >
                        <div className={styles.header}>
                            <h1 id="onboarding-title" className={styles.title}>
                                Create your profile
                            </h1>
                            <p className={styles.subtitle}>
                                Pick how friends see you in {APP_CONFIG.name}.
                                Your Google email stays hidden.
                            </p>
                        </div>

                        <div className={styles.previewWrap} aria-hidden="true">
                            <div className={styles.previewLabel}>
                                <span>How friends see you</span>
                                <span>Chat preview</span>
                            </div>
                            <div className={styles.previewRow}>
                                <Avatar
                                    name={previewName}
                                    seed={uid}
                                    size="md"
                                />
                                <div className={styles.previewMeta}>
                                    <div className={styles.previewTop}>
                                        <span className={styles.previewName}>
                                            {previewName}
                                        </span>
                                        <span className={styles.previewTime}>
                                            now
                                        </span>
                                    </div>
                                    <div className={styles.previewHandle}>
                                        @{previewHandle}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <form
                            onSubmit={handleStep1Submit}
                            className={styles.form}
                        >
                            <div className={styles.field}>
                                <div className={styles.labelRow}>
                                    <label
                                        htmlFor="displayName"
                                        className={styles.label}
                                    >
                                        Display name
                                    </label>
                                    {displayName.length >= 26 && (
                                        <span className={styles.counter}>
                                            {displayName.length}/
                                            {CHAT_LIMITS.maxDisplayNameLength}
                                        </span>
                                    )}
                                </div>
                                <input
                                    id="displayName"
                                    type="text"
                                    placeholder="e.g. Alex Rivera"
                                    className={styles.input}
                                    value={displayName}
                                    onChange={(e) =>
                                        setDisplayName(e.target.value)
                                    }
                                    maxLength={CHAT_LIMITS.maxDisplayNameLength}
                                    required
                                    autoComplete="name"
                                />
                            </div>

                            <div className={styles.field}>
                                <label
                                    htmlFor="username"
                                    className={styles.label}
                                >
                                    Username
                                </label>
                                <div className={usernameGroupClass}>
                                    <span className={styles.atPrefix}>@</span>
                                    <input
                                        id="username"
                                        type="text"
                                        placeholder="alex_rivera"
                                        className={styles.usernameInput}
                                        value={username}
                                        onChange={(e) =>
                                            setUsername(
                                                e.target.value
                                                    .toLowerCase()
                                                    .replace(/[^a-z0-9_]/g, "")
                                            )
                                        }
                                        maxLength={
                                            CHAT_LIMITS.maxUsernameLength
                                        }
                                        required
                                        autoComplete="username"
                                        spellCheck={false}
                                        autoFocus
                                    />
                                    <span
                                        className={`${styles.inlineIndicator} ${statusClass}`}
                                        aria-hidden="true"
                                    >
                                        {availability === "checking" && (
                                            <SpinnerLoader
                                                size={14}
                                                color="#0d9488"
                                            />
                                        )}
                                        {availability === "available" && (
                                            <i className="fa-solid fa-circle-check" />
                                        )}
                                        {(availability === "taken" ||
                                            availability === "invalid") && (
                                            <i className="fa-solid fa-circle-xmark" />
                                        )}
                                    </span>
                                </div>

                                <span
                                    className={`${styles.statusRow} ${statusClass}`}
                                >
                                    {availabilityMessage}
                                </span>

                                {suggestions.length > 0 && (
                                    <div className={styles.suggestionsWrap}>
                                        <span
                                            className={styles.suggestionsLabel}
                                        >
                                            Suggestions
                                        </span>
                                        <div className={styles.chips}>
                                            {suggestions.map((handle) => {
                                                const active =
                                                    normalizedHandle === handle;
                                                return (
                                                    <button
                                                        key={handle}
                                                        type="button"
                                                        className={`${styles.chip} ${active ? styles.chipActive : ""}`}
                                                        onClick={() =>
                                                            setUsername(handle)
                                                        }
                                                    >
                                                        @{handle}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <button
                                type="submit"
                                className={styles.primaryBtn}
                                disabled={!canSubmit}
                            >
                                {submitting ? (
                                    <SpinnerLoader size={18} />
                                ) : (
                                    <>
                                        <span>Continue</span>
                                        <i
                                            className="fa-solid fa-arrow-right"
                                            aria-hidden="true"
                                        />
                                    </>
                                )}
                            </button>
                        </form>

                        {error && (
                            <p className={styles.error} role="alert">
                                <i
                                    className="fa-solid fa-circle-exclamation"
                                    aria-hidden="true"
                                />
                                <span>{error}</span>
                            </p>
                        )}

                        <p className={styles.privacyFoot}>
                            <i
                                className="fa-solid fa-lock"
                                aria-hidden="true"
                            />
                            <span>
                                Handles are unique &amp; permanent. Your email
                                is never shared.
                            </span>
                        </p>
                    </section>
                ) : (
                    activeProfile && (
                        <section
                            key="step-2"
                            className={styles.card}
                            aria-labelledby="ready-title"
                        >
                            <div
                                className={`${styles.header} ${styles.headerCentered}`}
                            >
                                <span
                                    className={styles.successBadge}
                                    aria-hidden="true"
                                >
                                    <i className="fa-solid fa-check" />
                                </span>
                                <h1 id="ready-title" className={styles.title}>
                                    Welcome to {APP_CONFIG.name}, {firstName}!
                                </h1>
                                <p className={styles.subtitle}>
                                    Your account and pinned{" "}
                                    <strong>{APP_CONFIG.selfChatTitle}</strong>{" "}
                                    are all set.
                                </p>
                            </div>

                            <div className={styles.shareCard}>
                                <div className={styles.shareLeft}>
                                    <Avatar
                                        name={activeProfile.displayName}
                                        seed={activeProfile.uid}
                                        size="md"
                                    />
                                    <div className={styles.shareText}>
                                        <div className={styles.shareCaption}>
                                            Your handle
                                        </div>
                                        <div className={styles.shareHandle}>
                                            @{activeProfile.username}
                                        </div>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className={`${styles.copyBtn} ${copied ? styles.copyBtnDone : ""}`}
                                    onClick={() => void handleCopyHandle()}
                                >
                                    <i
                                        className={
                                            copied
                                                ? "fa-solid fa-check"
                                                : "fa-regular fa-copy"
                                        }
                                        aria-hidden="true"
                                    />
                                    <span>{copied ? "Copied!" : "Copy"}</span>
                                </button>
                            </div>

                            <div className={styles.inviteBox}>
                                <div className={styles.inviteHeader}>
                                    <span className={styles.inviteTitle}>
                                        Add your first friend
                                    </span>
                                    <span className={styles.optionalTag}>
                                        Optional
                                    </span>
                                </div>
                                <p className={styles.inviteDesc}>
                                    Know someone already on {APP_CONFIG.name}?
                                    Look up their exact @username to send a chat
                                    request.
                                </p>

                                <form
                                    onSubmit={handleInviteSearch}
                                    className={styles.inviteForm}
                                >
                                    <div className={styles.inviteInputGroup}>
                                        <span className={styles.atPrefix}>
                                            @
                                        </span>
                                        <input
                                            type="text"
                                            className={styles.inviteInput}
                                            placeholder="friend_handle"
                                            value={inviteQuery}
                                            onChange={(e) => {
                                                setInviteQuery(
                                                    e.target.value
                                                        .toLowerCase()
                                                        .replace(
                                                            /[^a-z0-9_]/g,
                                                            ""
                                                        )
                                                );
                                                setInviteError(null);
                                            }}
                                            maxLength={
                                                CHAT_LIMITS.maxUsernameLength
                                            }
                                            spellCheck={false}
                                            aria-label="Friend username"
                                        />
                                    </div>
                                    <button
                                        type="submit"
                                        className={styles.findBtn}
                                        disabled={
                                            inviteSearching ||
                                            !inviteQuery.trim()
                                        }
                                    >
                                        {inviteSearching ? (
                                            <SpinnerLoader
                                                size={14}
                                                color="#0d9488"
                                            />
                                        ) : (
                                            <i
                                                className="fa-solid fa-magnifying-glass"
                                                aria-hidden="true"
                                            />
                                        )}
                                        Find
                                    </button>
                                </form>

                                {inviteError && (
                                    <p
                                        className={styles.inviteError}
                                        role="alert"
                                    >
                                        {inviteError}
                                    </p>
                                )}

                                {inviteResult && (
                                    <div className={styles.foundCard}>
                                        <div className={styles.foundInfo}>
                                            <Avatar
                                                name={
                                                    inviteResult.user
                                                        .displayName
                                                }
                                                seed={inviteResult.user.uid}
                                                size="sm"
                                            />
                                            <div className={styles.foundMeta}>
                                                <div
                                                    className={styles.foundName}
                                                >
                                                    {
                                                        inviteResult.user
                                                            .displayName
                                                    }
                                                </div>
                                                <div
                                                    className={
                                                        styles.foundHandle
                                                    }
                                                >
                                                    @
                                                    {inviteResult.user.username}
                                                </div>
                                            </div>
                                        </div>

                                        {inviteResult.relationship.kind ===
                                            "none" ||
                                        inviteResult.relationship.kind ===
                                            "declined_by_me" ? (
                                            <button
                                                type="button"
                                                className={styles.sendReqBtn}
                                                onClick={() =>
                                                    void handleSendInvite()
                                                }
                                                disabled={inviteSending}
                                            >
                                                {inviteSending && (
                                                    <SpinnerLoader size={12} />
                                                )}
                                                Send request
                                            </button>
                                        ) : (
                                            <span className={styles.pillMuted}>
                                                {inviteResult.relationship
                                                    .kind === "chat_exists"
                                                    ? "Connected"
                                                    : inviteResult.relationship
                                                            .kind ===
                                                        "outgoing_pending"
                                                      ? "Pending"
                                                      : inviteResult
                                                              .relationship
                                                              .kind ===
                                                          "incoming_pending"
                                                        ? "Check Requests"
                                                        : "Unavailable"}
                                            </span>
                                        )}
                                    </div>
                                )}

                                {sentHandles.length > 0 && (
                                    <div className={styles.sentList}>
                                        {sentHandles.map((handle) => (
                                            <span
                                                key={handle}
                                                className={styles.sentPill}
                                            >
                                                <i
                                                    className="fa-solid fa-check"
                                                    aria-hidden="true"
                                                />
                                                Request sent to @{handle}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <button
                                type="button"
                                className={styles.primaryBtn}
                                onClick={() => onComplete(activeProfile)}
                            >
                                <span>Open {APP_CONFIG.name}</span>
                                <i
                                    className="fa-solid fa-arrow-right"
                                    aria-hidden="true"
                                />
                            </button>

                            <p className={styles.readyFoot}>
                                {sentHandles.length > 0
                                    ? "You can manage pending requests anytime from the sidebar."
                                    : "You can always share your handle or invite friends later."}
                            </p>
                        </section>
                    )
                )}
            </main>
        </div>
    );
}
