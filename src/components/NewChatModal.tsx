import { useEffect, useState } from "react";
import styles from "./NewChatModal.module.css";
import Avatar from "./Avatar";
import SpinnerLoader from "./SpinnerLoader";
import { APP_CONFIG, CHAT_LIMITS } from "../config/app";
import type { UserProfile } from "../types/user";
import { userService } from "../services/firebase/user.service";
import {
    requestService,
    type RelationshipStatus,
} from "../services/firebase/request.service";
import { getSelfChatId, validateUsername } from "../utils/chatIds";

interface NewChatModalProps {
    open: boolean;
    currentUser: UserProfile;
    onClose: () => void;
    onOpenChat: (chatId: string) => void;
    onRequestSent: (username: string) => void;
    onRequestAccepted: (chatId: string, username: string) => void;
}

interface LookupResult {
    user: UserProfile;
    isSelf: boolean;
    relationship: RelationshipStatus;
}

export default function NewChatModal({
    open,
    currentUser,
    onClose,
    onOpenChat,
    onRequestSent,
    onRequestAccepted,
}: NewChatModalProps) {
    const [queryText, setQueryText] = useState("");
    const [searching, setSearching] = useState(false);
    const [actionLoading, setActionLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<LookupResult | null>(null);

    useEffect(() => {
        if (!open) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [open, onClose]);

    if (!open) return null;

    const handleSearch = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        setError(null);
        setResult(null);

        const check = validateUsername(queryText);
        if (!check.valid) {
            setError(check.error ?? "Enter a valid @username.");
            return;
        }

        if (check.normalized === currentUser.username) {
            setResult({
                user: currentUser,
                isSelf: true,
                relationship: {
                    kind: "chat_exists",
                    chatId: getSelfChatId(currentUser.uid),
                },
            });
            return;
        }

        try {
            setSearching(true);
            const found = await userService.lookupUserByUsername(
                check.normalized
            );
            if (!found) {
                setError(`No user found with @${check.normalized}.`);
                return;
            }

            const relationship = await requestService.getRelationshipStatus(
                currentUser.uid,
                found.uid
            );
            setResult({ user: found, isSelf: false, relationship });
        } catch {
            setError("Could not search right now. Please try again.");
        } finally {
            setSearching(false);
        }
    };

    const handleSendRequest = async () => {
        if (!result || result.isSelf) return;
        setError(null);

        try {
            setActionLoading(true);
            await requestService.sendChatRequest(currentUser, result.user);
            onRequestSent(result.user.username);
            onClose();
        } catch (err: unknown) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to send chat request."
            );
        } finally {
            setActionLoading(false);
        }
    };

    const handleAcceptIncoming = async () => {
        if (!result || result.relationship.kind !== "incoming_pending") return;
        setError(null);

        try {
            setActionLoading(true);
            const chatId = await requestService.acceptChatRequest(
                result.relationship.request,
                currentUser
            );
            onRequestAccepted(chatId, result.user.username);
            onClose();
        } catch {
            setError("Failed to accept chat request. Please try again.");
        } finally {
            setActionLoading(false);
        }
    };

    return (
        <div
            className={styles.overlay}
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-chat-title"
        >
            <div className={styles.modal}>
                <div className={styles.header}>
                    <h2 id="new-chat-title" className={styles.title}>
                        Start a new chat
                    </h2>
                    <button
                        type="button"
                        className={styles.closeBtn}
                        onClick={onClose}
                        aria-label="Close dialog"
                    >
                        <i className="fa-solid fa-xmark" />
                    </button>
                </div>

                <p className={styles.description}>
                    Enter someone&apos;s exact <strong>@username</strong> to
                    send a chat request. They&apos;ll need to accept before
                    messaging begins.
                </p>

                <form onSubmit={handleSearch} className={styles.searchForm}>
                    <div className={styles.inputGroup}>
                        <span className={styles.atPrefix}>@</span>
                        <input
                            type="text"
                            className={styles.input}
                            placeholder="username"
                            value={queryText}
                            onChange={(e) =>
                                setQueryText(
                                    e.target.value
                                        .toLowerCase()
                                        .replace(/[^a-z0-9_]/g, "")
                                )
                            }
                            maxLength={CHAT_LIMITS.maxUsernameLength}
                            autoFocus
                            spellCheck={false}
                        />
                    </div>
                    <button
                        type="submit"
                        className={styles.searchBtn}
                        disabled={searching || !queryText.trim()}
                    >
                        {searching ? (
                            <SpinnerLoader size={16} />
                        ) : (
                            <i className="fa-solid fa-magnifying-glass" />
                        )}
                        Find
                    </button>
                </form>

                {error && (
                    <p className={styles.error} role="alert">
                        {error}
                    </p>
                )}

                {result && (
                    <div className={styles.resultCard}>
                        <div className={styles.userInfo}>
                            <Avatar
                                name={
                                    result.isSelf
                                        ? APP_CONFIG.selfChatTitle
                                        : result.user.displayName
                                }
                                seed={result.user.uid}
                                isSelf={result.isSelf}
                                size="md"
                            />
                            <div className={styles.userMeta}>
                                <div className={styles.displayName}>
                                    {result.isSelf
                                        ? APP_CONFIG.selfChatTitle
                                        : result.user.displayName}
                                </div>
                                <div className={styles.username}>
                                    @{result.user.username}
                                    {result.isSelf ? " (you)" : ""}
                                </div>
                            </div>
                        </div>

                        {result.relationship.kind === "chat_exists" && (
                            <button
                                type="button"
                                className={styles.secondaryBtn}
                                onClick={() => {
                                    if (
                                        result.relationship.kind ===
                                        "chat_exists"
                                    ) {
                                        onOpenChat(result.relationship.chatId);
                                        onClose();
                                    }
                                }}
                            >
                                Open chat
                            </button>
                        )}

                        {(result.relationship.kind === "none" ||
                            result.relationship.kind === "declined_by_me" ||
                            result.relationship.kind ===
                                "declined_by_them") && (
                            <button
                                type="button"
                                className={styles.actionBtn}
                                onClick={() => void handleSendRequest()}
                                disabled={actionLoading}
                            >
                                {actionLoading && <SpinnerLoader size={14} />}
                                {result.relationship.kind === "declined_by_them"
                                    ? "Resend request"
                                    : "Send request"}
                            </button>
                        )}

                        {result.relationship.kind === "outgoing_pending" && (
                            <span className={styles.statusPill}>Pending</span>
                        )}

                        {result.relationship.kind === "incoming_pending" && (
                            <button
                                type="button"
                                className={styles.actionBtn}
                                onClick={() => void handleAcceptIncoming()}
                                disabled={actionLoading}
                            >
                                {actionLoading && <SpinnerLoader size={14} />}
                                Accept
                            </button>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
