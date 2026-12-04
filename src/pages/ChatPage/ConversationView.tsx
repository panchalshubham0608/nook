import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { QueryDocumentSnapshot } from "firebase/firestore";
import styles from "./ConversationView.module.css";
import ChatHeader from "./ChatHeader";
import Avatar from "../../components/Avatar";
import ConfirmDialog from "../../components/ConfirmDialog";
import EmojiPicker from "../../components/EmojiPicker";
import SpinnerLoader from "../../components/SpinnerLoader";
import type { ToastType } from "../../components/Toast";
import { APP_CONFIG, CHAT_LIMITS } from "../../config/app";
import type { Chat } from "../../types/chat";
import type { Message } from "../../types/message";
import type { UserProfile } from "../../types/user";
import { chatService, isChatUnread } from "../../services/firebase/chat.service";
import { copyToClipboard } from "../../utils/copyToClipboard";
import {
    formatCopyTimestamp,
    formatDateSeparator,
    formatMessageTime,
    getDateKey,
    getInitials,
} from "../../utils/formatTime";

interface ConversationViewProps {
    chat: Chat;
    currentUser: UserProfile;
    onBack: () => void;
    onShowToast: (message: string, type?: ToastType) => void;
}

const GROUP_WINDOW_MS = 5 * 60 * 1000;
const MAX_COMPOSER_HEIGHT = 132;

const SELF_STARTERS = [
    "📌 Today's top 3 tasks:",
    "🔗 Link to read later:",
    "⏰ Quick reminder:",
];

interface DmIntroCopy {
    title: (firstName: string) => string;
    subtitle: string;
}

const DM_INTROS: DmIntroCopy[] = [
    {
        title: (name) => `A fresh nook for you & ${name}`,
        subtitle:
            "Just the two of you — no feeds, no clutter. Drop the first note whenever you're ready.",
    },
    {
        title: (name) => `Pull up a chair with ${name}`,
        subtitle:
            "Every great conversation starts with a single line. Break the ice below.",
    },
    {
        title: (name) => `Your quiet corner with ${name}`,
        subtitle:
            "Private, calm, and synced across devices. Say whatever's on your mind.",
    },
];

function pickDmIntro(chatId: string): DmIntroCopy {
    let hash = 0;
    for (let i = 0; i < chatId.length; i += 1) {
        hash = (hash * 31 + chatId.charCodeAt(i)) | 0;
    }
    return DM_INTROS[Math.abs(hash) % DM_INTROS.length];
}

function getDmIcebreakers(firstName: string): string[] {
    return [
        `👋 Hey ${firstName}!`,
        "☕ Catch up soon?",
        "✨ How's your week going?",
    ];
}

function shouldGroupTogether(a: Message | null, b: Message | null): boolean {
    if (!a || !b) return false;
    if (a.senderId !== b.senderId) return false;
    if (getDateKey(a.createdAt) !== getDateKey(b.createdAt)) return false;

    const ta = a.createdAt?.toMillis?.();
    const tb = b.createdAt?.toMillis?.();
    if (ta == null || tb == null) return true;
    return Math.abs(tb - ta) <= GROUP_WINDOW_MS;
}

function getGroupRadiusClass(
    isMine: boolean,
    groupedWithPrev: boolean,
    groupedWithNext: boolean
): string {
    if (isMine) {
        if (groupedWithPrev && groupedWithNext) return styles.sentMiddle;
        if (groupedWithPrev) return styles.sentLast;
        if (groupedWithNext) return styles.sentFirst;
        return styles.sentSingle;
    }
    if (groupedWithPrev && groupedWithNext) return styles.recvMiddle;
    if (groupedWithPrev) return styles.recvLast;
    if (groupedWithNext) return styles.recvFirst;
    return styles.recvSingle;
}

export default function ConversationView({
    chat,
    currentUser,
    onBack,
    onShowToast,
}: ConversationViewProps) {
    const [liveMessages, setLiveMessages] = useState<Message[]>([]);
    const [olderMessages, setOlderMessages] = useState<Message[]>([]);
    const [loadingInitial, setLoadingInitial] = useState(true);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [hasMore, setHasMore] = useState(false);
    const [showScrollBottom, setShowScrollBottom] = useState(false);

    const [draft, setDraft] = useState("");
    const [sending, setSending] = useState(false);
    const [showEmojiPicker, setShowEmojiPicker] = useState(false);
    const [selectedMessages, setSelectedMessages] = useState<Set<string>>(
        new Set()
    );
    const [selectionMode, setSelectionMode] = useState(false);
    const [pendingDeleteIds, setPendingDeleteIds] = useState<string[]>([]);

    const messagesContainerRef = useRef<HTMLDivElement>(null);
    const bottomRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const composerAnchorRef = useRef<HTMLDivElement>(null);
    const oldestDocRef = useRef<QueryDocumentSnapshot | null>(null);
    const hasPaginatedRef = useRef(false);
    const hasInitialScrollRef = useRef(false);
    const shouldStickToBottomRef = useRef(true);
    const longPressTriggeredRef = useRef(false);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
        null
    );

    const isSelf = chat.type === "self";
    const peerUid = isSelf
        ? currentUser.uid
        : chat.participants.find((id) => id !== currentUser.uid) ?? "";
    const peerProfile = chat.participantProfiles?.[peerUid];

    const headerTitle = isSelf
        ? APP_CONFIG.selfChatTitle
        : peerProfile?.displayName ?? "Direct Message";
    const headerSubtitle = isSelf
        ? APP_CONFIG.selfChatSubtitle
        : `@${peerProfile?.username ?? "user"}`;
    const peerInitials = getInitials(headerTitle);

    // Merge older paginated pages with the live latest window without losing history.
    const messages = useMemo(() => {
        const liveIds = new Set(liveMessages.map((m) => m.id));
        const uniqueOlder = olderMessages.filter((m) => !liveIds.has(m.id));
        return [...uniqueOlder, ...liveMessages];
    }, [olderMessages, liveMessages]);

    const messageMap = useMemo(() => {
        const map = new Map<string, Message>();
        messages.forEach((m) => map.set(m.id, m));
        return map;
    }, [messages]);

    const canDeleteSelected = useMemo(() => {
        if (selectedMessages.size === 0) return false;
        for (const id of selectedMessages) {
            const msg = messageMap.get(id);
            if (!msg || msg.senderId !== currentUser.uid) {
                return false;
            }
        }
        return true;
    }, [selectedMessages, messageMap, currentUser.uid]);

    // Subscribe to live messages for the active chat (component is keyed by chat.id).
    useEffect(() => {
        const unsubscribe = chatService.subscribeToMessages(
            chat.id,
            (data, oldestDoc, more) => {
                setLiveMessages(data);
                if (!hasPaginatedRef.current) {
                    oldestDocRef.current = oldestDoc;
                    setHasMore(more);
                }
                setLoadingInitial(false);
            },
            () => {
                setLoadingInitial(false);
                onShowToast("Could not load messages.", "error");
            }
        );

        // Opportunistic Spark-tier cleanup when retention is enabled (no-op when null).
        void chatService.purgeExpiredMessages(chat.id).catch(() => {
            // Silently ignore background cleanup failures.
        });

        return () => {
            unsubscribe();
        };
    }, [chat.id, onShowToast]);

    // Clear any pending long-press timer on unmount.
    useEffect(() => {
        return () => {
            if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current);
            }
        };
    }, []);

    // Press Escape to exit multi-select mode cleanly.
    useEffect(() => {
        if (!selectionMode || pendingDeleteIds.length > 0) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setSelectionMode(false);
                setSelectedMessages(new Set());
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [selectionMode, pendingDeleteIds.length]);

    // Mark active chat as read whenever it has unread messages.
    useEffect(() => {
        if (!isChatUnread(chat, currentUser.uid)) return;
        void chatService.markChatAsRead(chat.id, currentUser.uid).catch(() => {
            // Non-blocking read marker update.
        });
    }, [chat, currentUser.uid]);

    // Keep scrolled to bottom on initial load or when already near the bottom.
    useEffect(() => {
        if (loadingInitial) return;
        if (!hasInitialScrollRef.current) {
            bottomRef.current?.scrollIntoView({ behavior: "auto" });
            hasInitialScrollRef.current = true;
            return;
        }
        if (shouldStickToBottomRef.current) {
            bottomRef.current?.scrollIntoView({ behavior: "auto" });
        }
    }, [liveMessages, loadingInitial]);

    // Auto-resize composer textarea and show scrollbar only when overflowing max height.
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        const contentHeight = el.scrollHeight;
        el.style.height = `${Math.min(contentHeight, MAX_COMPOSER_HEIGHT)}px`;
        el.style.overflowY =
            contentHeight > MAX_COMPOSER_HEIGHT ? "auto" : "hidden";
    }, [draft]);

    // Close emoji picker on outside click or Escape.
    useEffect(() => {
        if (!showEmojiPicker) return;

        const handlePointerDown = (e: MouseEvent) => {
            if (
                composerAnchorRef.current &&
                !composerAnchorRef.current.contains(e.target as Node)
            ) {
                setShowEmojiPicker(false);
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setShowEmojiPicker(false);
                textareaRef.current?.focus();
            }
        };

        document.addEventListener("mousedown", handlePointerDown);
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handlePointerDown);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [showEmojiPicker]);

    const handleLoadOlder = async () => {
        const container = messagesContainerRef.current;
        const cursor = oldestDocRef.current;
        if (!cursor || loadingOlder || !hasMore) return;

        const prevScrollHeight = container?.scrollHeight ?? 0;
        const prevScrollTop = container?.scrollTop ?? 0;

        try {
            setLoadingOlder(true);
            const result = await chatService.loadOlderMessages(chat.id, cursor);
            hasPaginatedRef.current = true;
            oldestDocRef.current = result.oldestDoc;
            setHasMore(result.hasMore);

            if (result.messages.length > 0) {
                setOlderMessages((prev) => {
                    const existingIds = new Set(prev.map((m) => m.id));
                    const fresh = result.messages.filter(
                        (m) => !existingIds.has(m.id)
                    );
                    return [...fresh, ...prev];
                });

                requestAnimationFrame(() => {
                    if (!container) return;
                    const newScrollHeight = container.scrollHeight;
                    container.scrollTop =
                        newScrollHeight - prevScrollHeight + prevScrollTop;
                });
            }
        } catch {
            onShowToast("Failed to load older messages.", "error");
        } finally {
            setLoadingOlder(false);
        }
    };

    const handleScroll = () => {
        const container = messagesContainerRef.current;
        if (!container) return;

        const distanceFromBottom =
            container.scrollHeight -
            container.scrollTop -
            container.clientHeight;
        shouldStickToBottomRef.current = distanceFromBottom < 120;
        setShowScrollBottom(distanceFromBottom > 240);

        if (container.scrollTop <= 40 && hasMore && !loadingOlder) {
            void handleLoadOlder();
        }
    };

    const handleScrollToBottom = () => {
        shouldStickToBottomRef.current = true;
        setShowScrollBottom(false);
        bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    const handleSend = async () => {
        const trimmed = draft.trim();
        if (!trimmed || sending) return;

        if (trimmed.length > CHAT_LIMITS.maxMessageLength) {
            onShowToast(
                `Message cannot exceed ${CHAT_LIMITS.maxMessageLength} characters.`,
                "error"
            );
            return;
        }

        try {
            setSending(true);
            shouldStickToBottomRef.current = true;
            await chatService.sendTextMessage(
                chat.id,
                trimmed,
                currentUser.uid
            );
            setDraft("");
            setShowEmojiPicker(false);
            requestAnimationFrame(() => {
                bottomRef.current?.scrollIntoView({ behavior: "auto" });
            });
        } catch {
            onShowToast("Failed to send message.", "error");
        } finally {
            setSending(false);
        }
    };

    const handleInsertEmoji = (emoji: string) => {
        const el = textareaRef.current;
        const start = el?.selectionStart ?? draft.length;
        const end = el?.selectionEnd ?? draft.length;
        const nextDraft = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;

        if (nextDraft.length > CHAT_LIMITS.maxMessageLength) return;

        setDraft(nextDraft);
        const nextCursor = start + emoji.length;
        requestAnimationFrame(() => {
            if (!el) return;
            el.focus();
            el.setSelectionRange(nextCursor, nextCursor);
        });
    };

    const handleComposerKeyDown = (
        e: React.KeyboardEvent<HTMLTextAreaElement>
    ) => {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void handleSend();
        }
    };

    const toggleSelect = (id: string) => {
        setSelectedMessages((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            setSelectionMode(next.size > 0);
            return next;
        });
    };

    const exitSelection = () => {
        setSelectionMode(false);
        setSelectedMessages(new Set());
    };

    const handleCopy = async () => {
        const filtered = messages
            .filter((m) => selectedMessages.has(m.id))
            .sort((a, b) => {
                const ta = a.createdAt?.toMillis?.() ?? 0;
                const tb = b.createdAt?.toMillis?.() ?? 0;
                return ta - tb;
            });

        if (filtered.length === 0) return;

        const textToCopy =
            filtered.length === 1
                ? filtered[0].text
                : filtered
                      .map((m) => {
                          const ts = formatCopyTimestamp(m.createdAt);
                          if (isSelf) {
                              return `[${ts}] ${m.text}`;
                          }
                          const senderName =
                              m.senderId === currentUser.uid
                                  ? currentUser.displayName
                                  : peerProfile?.displayName ?? "User";
                          return `[${ts}] ${senderName}: ${m.text}`;
                      })
                      .join("\n");

        try {
            await copyToClipboard(textToCopy);
            const count = filtered.length;
            onShowToast(
                `${count} ${count === 1 ? "message" : "messages"} copied`,
                "success"
            );
            exitSelection();
        } catch {
            onShowToast("Failed to copy message(s).", "error");
        }
    };

    const confirmDelete = async () => {
        const idsToDelete = pendingDeleteIds;
        if (idsToDelete.length === 0) return;

        try {
            await chatService.deleteMessages(chat.id, idsToDelete);
            const deletedSet = new Set(idsToDelete);
            setOlderMessages((prev) =>
                prev.filter((m) => !deletedSet.has(m.id))
            );
            const count = idsToDelete.length;
            onShowToast(
                `${count} ${count === 1 ? "message" : "messages"} deleted`,
                "info"
            );
            if (selectionMode) {
                exitSelection();
            }
            setPendingDeleteIds([]);
        } catch {
            onShowToast("Failed to delete message(s).", "error");
        }
    };

    const handlePickStarter = (starter: string) => {
        setDraft(`${starter} `);
        textareaRef.current?.focus();
    };

    const showCharCount = draft.length >= CHAT_LIMITS.maxMessageLength - 500;
    const isNearLimit = draft.length >= CHAT_LIMITS.maxMessageLength - 100;

    const peerFirstName = headerTitle.trim().split(/\s+/)[0] || headerTitle;
    const dmIntro = pickDmIntro(chat.id);
    const connectedDate = chat.createdAt?.toDate?.();
    const connectedLabel = connectedDate
        ? connectedDate.toLocaleDateString([], {
              month: "short",
              day: "numeric",
          })
        : "";
    const introChips = isSelf
        ? SELF_STARTERS
        : getDmIcebreakers(peerFirstName);

    const deleteCount = pendingDeleteIds.length;

    return (
        <section className={styles.container} aria-label={headerTitle}>
            <ChatHeader
                title={headerTitle}
                subtitle={headerSubtitle}
                avatarSeed={isSelf ? currentUser.uid : peerUid}
                isSelf={isSelf}
                onBack={onBack}
            />

            <ConfirmDialog
                open={deleteCount > 0}
                title={deleteCount === 1 ? "Delete message?" : "Delete messages?"}
                message={
                    deleteCount === 1
                        ? "Delete this message? This cannot be undone."
                        : `Delete ${deleteCount} selected messages? This cannot be undone.`
                }
                confirmText="Delete"
                cancelText="Cancel"
                onConfirm={() => void confirmDelete()}
                onCancel={() => setPendingDeleteIds([])}
            />

            <div
                className={styles.messages}
                ref={messagesContainerRef}
                onScroll={handleScroll}
            >
                {hasMore && (
                    <div className={styles.loadMoreRow}>
                        <button
                            type="button"
                            className={styles.loadMoreBtn}
                            onClick={() => void handleLoadOlder()}
                            disabled={loadingOlder}
                        >
                            {loadingOlder ? (
                                <>
                                    <SpinnerLoader size={12} color="#0d9488" />
                                    Loading older...
                                </>
                            ) : (
                                <>
                                    <i
                                        className="fa-solid fa-clock-rotate-left"
                                        aria-hidden="true"
                                    />
                                    Load older messages
                                </>
                            )}
                        </button>
                    </div>
                )}

                {loadingInitial ? (
                    <div className={styles.emptyStateWrap}>
                        <SpinnerLoader size={28} color="#0d9488" />
                    </div>
                ) : messages.length === 0 ? (
                    <div className={styles.emptyStateWrap}>
                        <div className={styles.emptyState}>
                            {isSelf ? (
                                <Avatar
                                    name={headerTitle}
                                    seed={currentUser.uid}
                                    isSelf
                                    size="lg"
                                />
                            ) : (
                                <div
                                    className={styles.avatarDuo}
                                    aria-hidden="true"
                                >
                                    <span className={styles.duoItem}>
                                        <Avatar
                                            name={currentUser.displayName}
                                            seed={currentUser.uid}
                                            size="md"
                                        />
                                    </span>
                                    <span
                                        className={`${styles.duoItem} ${styles.duoItemSecond}`}
                                    >
                                        <Avatar
                                            name={headerTitle}
                                            seed={peerUid}
                                            size="md"
                                        />
                                    </span>
                                </div>
                            )}

                            <span className={styles.emptyBadge}>
                                <i
                                    className={
                                        isSelf
                                            ? "fa-solid fa-lock"
                                            : "fa-solid fa-user-check"
                                    }
                                    aria-hidden="true"
                                />
                                <span>
                                    {isSelf
                                        ? "Only you · Synced across devices"
                                        : `@${peerProfile?.username ?? "user"}${connectedLabel ? ` · Connected ${connectedLabel}` : ""}`}
                                </span>
                            </span>

                            <p className={styles.emptyTitle}>
                                {isSelf
                                    ? "Your quiet space"
                                    : dmIntro.title(peerFirstName)}
                            </p>

                            <p className={styles.emptyText}>
                                {isSelf
                                    ? "Drop links, reminders, or half-formed thoughts here — always pinned right where you left them."
                                    : dmIntro.subtitle}
                            </p>

                            <span className={styles.starterHint}>
                                {isSelf ? "Quick starters" : "Break the ice"}
                            </span>
                            <div className={styles.starterChips}>
                                {introChips.map((starter) => (
                                    <button
                                        key={starter}
                                        type="button"
                                        className={styles.starterChip}
                                        onClick={() =>
                                            handlePickStarter(starter)
                                        }
                                    >
                                        {starter}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                ) : (
                    messages.map((msg, index) => {
                        const prev = index > 0 ? messages[index - 1] : null;
                        const next =
                            index < messages.length - 1
                                ? messages[index + 1]
                                : null;

                        const showDateDivider =
                            !prev ||
                            getDateKey(prev.createdAt) !==
                                getDateKey(msg.createdAt);

                        const groupedWithPrev = shouldGroupTogether(prev, msg);
                        const groupedWithNext = shouldGroupTogether(msg, next);

                        const isMine = isSelf || msg.senderId === currentUser.uid;
                        const isSelected = selectedMessages.has(msg.id);
                        const radiusClass = getGroupRadiusClass(
                            isMine,
                            groupedWithPrev,
                            groupedWithNext
                        );
                        const showPeerAvatar = !isMine && !groupedWithNext;

                        const startLongPress = () => {
                            if (selectionMode) return;
                            if (longPressTimerRef.current) {
                                clearTimeout(longPressTimerRef.current);
                            }
                            longPressTriggeredRef.current = false;
                            longPressTimerRef.current = setTimeout(() => {
                                longPressTriggeredRef.current = true;
                                setSelectionMode(true);
                                setSelectedMessages(new Set([msg.id]));
                            }, 450);
                        };

                        const cancelLongPress = () => {
                            if (longPressTimerRef.current) {
                                clearTimeout(longPressTimerRef.current);
                                longPressTimerRef.current = null;
                            }
                        };

                        const onRowClick = () => {
                            if (longPressTriggeredRef.current) {
                                longPressTriggeredRef.current = false;
                                return;
                            }
                            if (selectionMode) {
                                toggleSelect(msg.id);
                            }
                        };

                        const rowControls = selectionMode ? (
                            <button
                                type="button"
                                className={`${styles.selectToggle} ${isSelected ? styles.selectToggleActive : ""}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSelect(msg.id);
                                }}
                                aria-label={
                                    isSelected
                                        ? "Deselect message"
                                        : "Select message"
                                }
                            >
                                <i
                                    className={
                                        isSelected
                                            ? "fa-solid fa-circle-check"
                                            : "fa-regular fa-circle"
                                    }
                                    aria-hidden="true"
                                />
                            </button>
                        ) : null;

                        return (
                            <Fragment key={msg.id}>
                                {showDateDivider && (
                                    <div className={styles.dateDivider}>
                                        {formatDateSeparator(msg.createdAt)}
                                    </div>
                                )}
                                <div
                                    className={`${styles.messageRow} ${
                                        groupedWithPrev
                                            ? styles.rowGapTight
                                            : styles.rowGapNormal
                                    } ${isMine ? styles.rowSent : styles.rowReceived} ${isSelected ? styles.selected : ""}`}
                                    onMouseDown={startLongPress}
                                    onMouseUp={cancelLongPress}
                                    onMouseLeave={cancelLongPress}
                                    onTouchStart={startLongPress}
                                    onTouchMove={cancelLongPress}
                                    onTouchEnd={cancelLongPress}
                                    onClick={onRowClick}
                                >
                                    {!isMine && (
                                        <div
                                            className={styles.peerAvatarSlot}
                                            aria-hidden="true"
                                        >
                                            {showPeerAvatar && (
                                                <span
                                                    className={
                                                        styles.peerAvatarMini
                                                    }
                                                >
                                                    {peerInitials}
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {isMine && rowControls}

                                    <div
                                        className={`${styles.bubble} ${isMine ? styles.bubbleSent : styles.bubbleReceived} ${radiusClass}`}
                                    >
                                        <span className={styles.messageText}>
                                            {msg.text}
                                        </span>
                                        <span className={styles.timestamp}>
                                            {formatMessageTime(msg.createdAt)}
                                        </span>
                                    </div>

                                    {!isMine && rowControls}
                                </div>
                            </Fragment>
                        );
                    })
                )}
                <div ref={bottomRef} />
            </div>

            {showScrollBottom && (
                <button
                    type="button"
                    className={`${styles.scrollBottomBtn} ${selectionMode ? styles.scrollBottomRaised : ""}`}
                    onClick={handleScrollToBottom}
                    aria-label="Scroll to latest messages"
                    title="Jump to latest"
                >
                    <i className="fa-solid fa-chevron-down" />
                </button>
            )}

            {selectionMode && (
                <div className={styles.actionDockWrap}>
                    {!canDeleteSelected && (
                        <span className={styles.dockHint}>
                            Only your own messages can be deleted
                        </span>
                    )}
                    <div
                        className={styles.actionDock}
                        role="toolbar"
                        aria-label="Selected message actions"
                    >
                        <div className={styles.dockCount}>
                            <span className={styles.dockBadge}>
                                {selectedMessages.size}
                            </span>
                            <span className={styles.dockLabel}>selected</span>
                        </div>

                        <span
                            className={styles.dockDivider}
                            aria-hidden="true"
                        />

                        <button
                            type="button"
                            className={`${styles.dockBtn} ${styles.dockBtnCopy}`}
                            onClick={() => void handleCopy()}
                            aria-label="Copy selected messages"
                        >
                            <i
                                className="fa-regular fa-copy"
                                aria-hidden="true"
                            />
                            <span>Copy</span>
                        </button>

                        <button
                            type="button"
                            className={`${styles.dockBtn} ${styles.dockBtnDanger}`}
                            onClick={() =>
                                setPendingDeleteIds([...selectedMessages])
                            }
                            disabled={!canDeleteSelected}
                            aria-label={
                                canDeleteSelected
                                    ? "Delete selected messages"
                                    : "You can only delete your own messages"
                            }
                            title={
                                canDeleteSelected
                                    ? "Delete selected"
                                    : "You can only delete your own messages"
                            }
                        >
                            <i
                                className="fa-regular fa-trash-can"
                                aria-hidden="true"
                            />
                            <span>Delete</span>
                        </button>

                        <span
                            className={styles.dockDivider}
                            aria-hidden="true"
                        />

                        <button
                            type="button"
                            className={styles.dockClose}
                            onClick={exitSelection}
                            aria-label="Cancel selection"
                            title="Cancel (Esc)"
                        >
                            <i
                                className="fa-solid fa-xmark"
                                aria-hidden="true"
                            />
                        </button>
                    </div>
                </div>
            )}

            <div className={styles.inputWrapper}>
                {showCharCount && (
                    <div className={styles.composerMetaRow}>
                        <span
                            className={`${styles.charHint} ${isNearLimit ? styles.charHintWarn : ""}`}
                        >
                            {draft.length} / {CHAT_LIMITS.maxMessageLength}
                        </span>
                    </div>
                )}
                <div className={styles.composerAnchor} ref={composerAnchorRef}>
                    {showEmojiPicker && (
                        <EmojiPicker onSelect={handleInsertEmoji} />
                    )}
                    <div className={styles.inputContainer}>
                        <button
                            type="button"
                            className={`${styles.emojiBtn} ${showEmojiPicker ? styles.emojiBtnActive : ""}`}
                            onClick={() => setShowEmojiPicker((prev) => !prev)}
                            aria-label={
                                showEmojiPicker
                                    ? "Close emoji picker"
                                    : "Open emoji picker"
                            }
                            aria-expanded={showEmojiPicker}
                            aria-haspopup="dialog"
                            title="Emoji"
                        >
                            <i
                                className={
                                    showEmojiPicker
                                        ? "fa-solid fa-face-smile"
                                        : "fa-regular fa-face-smile"
                                }
                                aria-hidden="true"
                            />
                        </button>
                        <textarea
                            ref={textareaRef}
                            className={styles.chatInput}
                            placeholder={
                                isSelf
                                    ? "Write a note to yourself..."
                                    : `Message ${headerTitle}...`
                            }
                            value={draft}
                            rows={1}
                            maxLength={CHAT_LIMITS.maxMessageLength}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={handleComposerKeyDown}
                        />
                        <button
                            type="button"
                            className={styles.sendBtn}
                            onClick={() => void handleSend()}
                            disabled={!draft.trim() || sending}
                            aria-label="Send message"
                        >
                            {sending ? (
                                <SpinnerLoader size={16} />
                            ) : (
                                <i className="fa-solid fa-paper-plane" />
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
}
