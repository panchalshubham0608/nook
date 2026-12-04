import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { QueryDocumentSnapshot } from "firebase/firestore";
import styles from "./ConversationView.module.css";
import ChatHeader from "./ChatHeader";
import AttachmentPreviewModal from "../../components/AttachmentPreviewModal";
import Avatar from "../../components/Avatar";
import ConfirmDialog from "../../components/ConfirmDialog";
import EmojiPicker from "../../components/EmojiPicker";
import SpinnerLoader from "../../components/SpinnerLoader";
import type { ToastType } from "../../components/Toast";
import { APP_CONFIG, CHAT_LIMITS } from "../../config/app";
import type { Chat } from "../../types/chat";
import type { Message, MessageAttachment } from "../../types/message";
import type { UserProfile } from "../../types/user";
import {
    chatService,
    isChatArchived,
    isChatUnread,
} from "../../services/firebase/chat.service";
import {
    storageService,
    StorageServiceError,
} from "../../services/firebase/storage.service";
import { copyToClipboard } from "../../utils/copyToClipboard";
import {
    ACCEPTED_ATTACHMENT_ATTR,
    formatAttachmentSummary,
    formatFileSize,
    getAttachmentVisual,
    getSafePreviewKind,
    sanitizeAttachmentFilename,
    validateAttachmentFile,
    type ValidatedAttachmentFile,
} from "../../utils/fileAttachments";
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
    onToggleArchive: (chat: Chat, archived: boolean) => Promise<void>;
    onShowToast: (message: string, type?: ToastType) => void;
}

const GROUP_WINDOW_MS = 5 * 60 * 1000;
const MAX_COMPOSER_HEIGHT = 132;
const SWIPE_LOCK_PX = 10;
const SWIPE_TRIGGER_PX = 48;
const SWIPE_MAX_PX = 68;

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

interface MessageRowItemProps {
    msg: Message;
    isMine: boolean;
    isSelected: boolean;
    isHighlighted: boolean;
    isOpeningAttachment: boolean;
    isDownloadingAttachment: boolean;
    thumbnailUrl: string | null;
    selectionMode: boolean;
    groupedWithPrev: boolean;
    showDateDivider: boolean;
    showPeerAvatar: boolean;
    peerInitials: string;
    radiusClass: string;
    replySenderLabel: string;
    onEnterSelection: (id: string) => void;
    onToggleSelect: (id: string) => void;
    onReply: (msg: Message) => void;
    onJumpToMessage: (messageId: string) => void;
    onOpenAttachment: (msg: Message) => void;
    onDownloadAttachment: (msg: Message) => void;
}

function MessageRowItem({
    msg,
    isMine,
    isSelected,
    isHighlighted,
    isOpeningAttachment,
    isDownloadingAttachment,
    thumbnailUrl,
    selectionMode,
    groupedWithPrev,
    showDateDivider,
    showPeerAvatar,
    peerInitials,
    radiusClass,
    replySenderLabel,
    onEnterSelection,
    onToggleSelect,
    onReply,
    onJumpToMessage,
    onOpenAttachment,
    onDownloadAttachment,
}: MessageRowItemProps) {
    const [swipeState, setSwipeState] = useState<{
        offset: number;
        ready: boolean;
    } | null>(null);

    const longPressTriggeredRef = useRef(false);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
        null
    );
    const swipeRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        locked: "none" | "horizontal" | "vertical";
        ready: boolean;
    } | null>(null);
    const swipeSuppressedClickRef = useRef(false);
    const swipeClickResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
        null
    );

    useEffect(() => {
        return () => {
            if (longPressTimerRef.current) {
                clearTimeout(longPressTimerRef.current);
            }
            if (swipeClickResetTimerRef.current) {
                clearTimeout(swipeClickResetTimerRef.current);
            }
        };
    }, []);

    const cancelLongPress = () => {
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (selectionMode) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (e.target instanceof Element) {
            const closestButton = e.target.closest("button");
            if (
                closestButton &&
                closestButton.getAttribute("data-allow-gesture") !== "true"
            ) {
                return;
            }
        }

        cancelLongPress();
        longPressTriggeredRef.current = false;
        longPressTimerRef.current = setTimeout(() => {
            longPressTriggeredRef.current = true;
            swipeRef.current = null;
            setSwipeState(null);
            onEnterSelection(msg.id);
        }, 450);

        swipeRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            locked: "none",
            ready: false,
        };
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const swipe = swipeRef.current;
        if (!swipe || swipe.pointerId !== e.pointerId) return;

        const dx = e.clientX - swipe.startX;
        const dy = e.clientY - swipe.startY;

        if (Math.hypot(dx, dy) > 8) {
            cancelLongPress();
        }

        if (swipe.locked === "vertical") return;

        if (swipe.locked === "none") {
            if (
                Math.abs(dx) < SWIPE_LOCK_PX &&
                Math.abs(dy) < SWIPE_LOCK_PX
            ) {
                return;
            }

            const isVertical = Math.abs(dy) > Math.abs(dx);
            const isInward = isMine ? dx < 0 : dx > 0;

            if (isVertical || !isInward) {
                swipe.locked = "vertical";
                return;
            }

            swipe.locked = "horizontal";
            window.getSelection()?.removeAllRanges();
            try {
                e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
                // Ignore if pointer capture is unavailable.
            }
        }

        const rawDistance = isMine ? Math.max(0, -dx) : Math.max(0, dx);
        const clampedDistance =
            rawDistance <= SWIPE_TRIGGER_PX
                ? rawDistance
                : SWIPE_TRIGGER_PX +
                  Math.min(
                      SWIPE_MAX_PX - SWIPE_TRIGGER_PX,
                      (rawDistance - SWIPE_TRIGGER_PX) * 0.35
                  );
        const offset = isMine ? -clampedDistance : clampedDistance;
        const ready = rawDistance >= SWIPE_TRIGGER_PX;

        if (
            ready &&
            !swipe.ready &&
            typeof navigator !== "undefined" &&
            typeof navigator.vibrate === "function"
        ) {
            navigator.vibrate(12);
        }

        swipe.ready = ready;
        setSwipeState({ offset, ready });
    };

    const finishPointer = (
        e: React.PointerEvent<HTMLDivElement>,
        cancelled: boolean
    ) => {
        cancelLongPress();
        const swipe = swipeRef.current;
        if (!swipe || swipe.pointerId !== e.pointerId) return;

        const wasHorizontal = swipe.locked === "horizontal";
        const shouldReply = !cancelled && wasHorizontal && swipe.ready;

        if (wasHorizontal) {
            try {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                }
            } catch {
                // Ignore if pointer capture is already released.
            }

            swipeSuppressedClickRef.current = true;
            if (swipeClickResetTimerRef.current) {
                clearTimeout(swipeClickResetTimerRef.current);
            }
            swipeClickResetTimerRef.current = setTimeout(() => {
                swipeSuppressedClickRef.current = false;
                swipeClickResetTimerRef.current = null;
            }, 50);
        }

        swipeRef.current = null;
        setSwipeState(null);

        if (shouldReply) {
            onReply(msg);
        }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        finishPointer(e, false);
    };

    const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
        finishPointer(e, true);
    };

    const handlePointerLeave = () => {
        if (swipeRef.current?.locked !== "horizontal") {
            cancelLongPress();
            swipeRef.current = null;
        }
    };

    const handleRowClick = () => {
        if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            return;
        }
        if (swipeSuppressedClickRef.current) {
            swipeSuppressedClickRef.current = false;
            return;
        }
        if (selectionMode) {
            onToggleSelect(msg.id);
        }
    };

    const replyTo = msg.replyTo ?? null;
    const attachment = msg.type === "file" ? (msg.attachment ?? null) : null;
    const attachmentName = attachment
        ? sanitizeAttachmentFilename(attachment.name)
        : "";
    const attachmentVisual = attachment
        ? getAttachmentVisual(attachment.mimeType, attachmentName)
        : null;
    const isSwiping = swipeState !== null;
    const swipeOffset = swipeState?.offset ?? 0;
    const swipeReady = swipeState?.ready ?? false;
    const swipeProgress = isSwiping
        ? Math.min(1, Math.abs(swipeOffset) / SWIPE_TRIGGER_PX)
        : 0;

    const handleJumpClick = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        if (selectionMode) {
            onToggleSelect(msg.id);
            return;
        }
        if (replyTo) {
            onJumpToMessage(replyTo.messageId);
        }
    };

    const isAttachmentBusy = isOpeningAttachment || isDownloadingAttachment;

    const handleAttachmentClick = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        if (longPressTriggeredRef.current) {
            longPressTriggeredRef.current = false;
            return;
        }
        if (swipeSuppressedClickRef.current) {
            swipeSuppressedClickRef.current = false;
            return;
        }
        if (selectionMode) {
            onToggleSelect(msg.id);
            return;
        }
        if (attachment && !isAttachmentBusy) {
            onOpenAttachment(msg);
        }
    };

    const handleAttachmentDownloadClick = (
        e: React.MouseEvent<HTMLButtonElement>
    ) => {
        e.stopPropagation();
        if (selectionMode) {
            onToggleSelect(msg.id);
            return;
        }
        if (attachment && !isAttachmentBusy) {
            onDownloadAttachment(msg);
        }
    };

    const rowControls = selectionMode ? (
        <button
            type="button"
            className={`${styles.selectToggle} ${isSelected ? styles.selectToggleActive : ""}`}
            onClick={(e) => {
                e.stopPropagation();
                onToggleSelect(msg.id);
            }}
            aria-label={isSelected ? "Deselect message" : "Select message"}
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
        <Fragment>
            {showDateDivider && (
                <div className={styles.dateDivider}>
                    {formatDateSeparator(msg.createdAt)}
                </div>
            )}
            <div
                data-message-id={msg.id}
                className={`${styles.messageRow} ${
                    groupedWithPrev ? styles.rowGapTight : styles.rowGapNormal
                } ${isMine ? styles.rowSent : styles.rowReceived} ${isSelected ? styles.selected : ""} ${isHighlighted ? styles.rowHighlighted : ""}`}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onPointerLeave={handlePointerLeave}
                onClick={handleRowClick}
            >
                {isSwiping && Math.abs(swipeOffset) > 2 && (
                    <span
                        className={`${styles.swipeReplyIcon} ${
                            isMine
                                ? styles.swipeReplyIconRight
                                : styles.swipeReplyIconLeft
                        } ${swipeReady ? styles.swipeReplyIconReady : ""}`}
                        style={{
                            opacity: swipeProgress,
                            transform: `translateY(-50%) scale(${swipeReady ? 1.08 : 0.62 + swipeProgress * 0.38})`,
                        }}
                        aria-hidden="true"
                    >
                        <i className="fa-solid fa-reply" />
                    </span>
                )}

                <div
                    className={`${styles.swipeContent} ${
                        isMine
                            ? styles.swipeContentSent
                            : styles.swipeContentReceived
                    } ${isSwiping ? styles.swipeDragging : ""}`}
                    style={
                        isSwiping
                            ? { transform: `translateX(${swipeOffset}px)` }
                            : undefined
                    }
                >
                    {!isMine && (
                        <div className={styles.peerAvatarSlot} aria-hidden="true">
                            {showPeerAvatar && (
                                <span className={styles.peerAvatarMini}>
                                    {peerInitials}
                                </span>
                            )}
                        </div>
                    )}

                    {isMine && rowControls}

                    <div
                        className={`${styles.bubble} ${isMine ? styles.bubbleSent : styles.bubbleReceived} ${radiusClass}`}
                    >
                        {replyTo && (
                            <button
                                type="button"
                                className={`${styles.quoteBlock} ${isMine ? styles.quoteSent : styles.quoteReceived}`}
                                onClick={handleJumpClick}
                                aria-label={`Jump to replied message from ${replySenderLabel}`}
                            >
                                <span className={styles.quoteSender}>
                                    {replySenderLabel}
                                </span>
                                <span className={styles.quoteText}>
                                    {replyTo.text}
                                </span>
                            </button>
                        )}
                        {attachment && attachmentVisual && thumbnailUrl ? (
                            <button
                                type="button"
                                data-allow-gesture="true"
                                className={`${styles.attachmentThumbCard} ${
                                    isMine
                                        ? styles.attachmentCardSent
                                        : styles.attachmentCardReceived
                                } ${msg.text ? styles.attachmentCardWithCaption : ""}`}
                                onClick={handleAttachmentClick}
                                title={`${attachmentName} — tap to view`}
                                aria-label={`View ${attachmentName} (${formatFileSize(attachment.size)})`}
                            >
                                <span className={styles.attachmentThumbMediaWrap}>
                                    {getSafePreviewKind(attachment.mimeType) ===
                                    "video" ? (
                                        <>
                                            <video
                                                src={`${thumbnailUrl}#t=0.1`}
                                                muted
                                                playsInline
                                                preload="metadata"
                                                tabIndex={-1}
                                                className={
                                                    styles.attachmentThumbImg
                                                }
                                            />
                                            <span
                                                className={
                                                    styles.attachmentPlayOverlay
                                                }
                                                aria-hidden="true"
                                            >
                                                <i className="fa-solid fa-play" />
                                            </span>
                                        </>
                                    ) : (
                                        <img
                                            src={thumbnailUrl}
                                            alt={attachmentName}
                                            className={
                                                styles.attachmentThumbImg
                                            }
                                        />
                                    )}
                                </span>
                                <span className={styles.attachmentThumbMeta}>
                                    <span className={styles.attachmentThumbName}>
                                        {attachmentName}
                                    </span>
                                    <span className={styles.attachmentThumbSize}>
                                        {formatFileSize(attachment.size)}
                                    </span>
                                </span>
                            </button>
                        ) : attachment && attachmentVisual ? (
                            <div
                                className={`${styles.attachmentCard} ${
                                    isMine
                                        ? styles.attachmentCardSent
                                        : styles.attachmentCardReceived
                                } ${msg.text ? styles.attachmentCardWithCaption : ""}`}
                            >
                                <button
                                    type="button"
                                    data-allow-gesture="true"
                                    className={styles.attachmentCardMain}
                                    onClick={handleAttachmentClick}
                                    disabled={isAttachmentBusy}
                                    title={attachmentName}
                                    aria-label={`Open ${attachmentName} (${attachmentVisual.badge}, ${formatFileSize(attachment.size)})`}
                                >
                                    <span
                                        className={`${styles.attachmentIcon} ${
                                            isMine
                                                ? styles.attachmentIconSent
                                                : styles[
                                                      `attCat_${attachmentVisual.category}`
                                                  ]
                                        }`}
                                        aria-hidden="true"
                                    >
                                        <i
                                            className={
                                                attachmentVisual.iconClass
                                            }
                                        />
                                    </span>
                                    <span className={styles.attachmentBody}>
                                        <span className={styles.attachmentName}>
                                            {attachmentName}
                                        </span>
                                        <span className={styles.attachmentSub}>
                                            <span
                                                className={
                                                    styles.attachmentBadge
                                                }
                                            >
                                                {attachmentVisual.badge}
                                            </span>
                                            <span>
                                                {formatFileSize(
                                                    attachment.size
                                                )}
                                                {isDownloadingAttachment
                                                    ? " · Downloading..."
                                                    : isOpeningAttachment
                                                      ? " · Opening..."
                                                      : ""}
                                            </span>
                                        </span>
                                    </span>
                                </button>
                                {attachment.provider === "firebase_storage" && (
                                    <button
                                        type="button"
                                        className={styles.attachmentAction}
                                        onClick={handleAttachmentDownloadClick}
                                        disabled={isAttachmentBusy}
                                        title={`Download ${attachmentName}`}
                                        aria-label={`Download ${attachmentName} (${formatFileSize(attachment.size)})`}
                                    >
                                        {isAttachmentBusy ? (
                                            <SpinnerLoader
                                                size={12}
                                                color={
                                                    isMine
                                                        ? "#ffffff"
                                                        : "#0d9488"
                                                }
                                            />
                                        ) : (
                                            <i
                                                className="fa-solid fa-download"
                                                aria-hidden="true"
                                            />
                                        )}
                                    </button>
                                )}
                            </div>
                        ) : null}
                        {msg.text && (
                            <span className={styles.messageText}>
                                {msg.text}
                            </span>
                        )}
                        <span className={styles.timestamp}>
                            {formatMessageTime(msg.createdAt)}
                        </span>
                    </div>

                    {!isMine && rowControls}
                </div>
            </div>
        </Fragment>
    );
}

export default function ConversationView({
    chat,
    currentUser,
    onBack,
    onToggleArchive,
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
    const [replyingTo, setReplyingTo] = useState<Message | null>(null);
    const [highlightedMessageId, setHighlightedMessageId] = useState<
        string | null
    >(null);
    const [stagedFile, setStagedFile] = useState<{
        validated: ValidatedAttachmentFile;
        localPreviewUrl: string | null;
    } | null>(null);
    const [uploadPercent, setUploadPercent] = useState<number | null>(null);
    const [openingMessageId, setOpeningMessageId] = useState<string | null>(
        null
    );
    const [downloadingMessageId, setDownloadingMessageId] = useState<
        string | null
    >(null);
    const [previewModal, setPreviewModal] = useState<{
        attachment: MessageAttachment;
        fileUrl: string;
    } | null>(null);
    const [thumbnailUrls, setThumbnailUrls] = useState<Record<string, string>>(
        {}
    );

    const messagesContainerRef = useRef<HTMLDivElement>(null);
    const bottomRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const composerAnchorRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const stagedPreviewUrlRef = useRef<string | null>(null);
    const oldestDocRef = useRef<QueryDocumentSnapshot | null>(null);
    const hasPaginatedRef = useRef(false);
    const hasInitialScrollRef = useRef(false);
    const shouldStickToBottomRef = useRef(true);
    const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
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

    const singleSelectedMessage = useMemo(() => {
        if (selectedMessages.size !== 1) return null;
        const [onlyId] = selectedMessages;
        return messageMap.get(onlyId) ?? null;
    }, [selectedMessages, messageMap]);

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

    // Clear any pending highlight timer and staged preview blob URL on unmount.
    useEffect(() => {
        return () => {
            if (highlightTimerRef.current) {
                clearTimeout(highlightTimerRef.current);
            }
            if (stagedPreviewUrlRef.current) {
                URL.revokeObjectURL(stagedPreviewUrlRef.current);
                stagedPreviewUrlRef.current = null;
            }
        };
    }, []);

    // Automatically resolve authenticated Firebase Storage URLs for inline image/video
    // previews (both sent and received) with zero extra permission prompts.
    useEffect(() => {
        let cancelled = false;
        const candidates = messages.filter(
            (m): m is Message & { attachment: MessageAttachment } =>
                m.type === "file" &&
                m.attachment != null &&
                m.attachment.provider === "firebase_storage" &&
                typeof m.attachment.storagePath === "string" &&
                storageService.shouldAutoLoadInlinePreview(m.attachment) &&
                storageService.getCachedAttachmentUrl(
                    m.attachment.storagePath
                ) === null
        );

        for (const msg of candidates) {
            const path = msg.attachment.storagePath;
            void storageService
                .getAttachmentUrl(path)
                .then((url) => {
                    if (!cancelled) {
                        setThumbnailUrls((prev) =>
                            prev[path] === url ? prev : { ...prev, [path]: url }
                        );
                    }
                })
                .catch(() => {
                    // Keep clean metadata preview card if a file cannot be fetched.
                });
        }

        return () => {
            cancelled = true;
        };
    }, [messages]);

    // Press Escape to exit multi-select mode, cancel an active reply, or drop a staged file.
    useEffect(() => {
        if (showEmojiPicker || pendingDeleteIds.length > 0 || previewModal) {
            return;
        }
        if (!selectionMode && !replyingTo && !stagedFile) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            if (selectionMode) {
                setSelectionMode(false);
                setSelectedMessages(new Set());
            } else if (replyingTo) {
                setReplyingTo(null);
            } else if (stagedFile && !sending) {
                if (stagedPreviewUrlRef.current) {
                    URL.revokeObjectURL(stagedPreviewUrlRef.current);
                    stagedPreviewUrlRef.current = null;
                }
                setStagedFile(null);
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [
        selectionMode,
        replyingTo,
        stagedFile,
        sending,
        showEmojiPicker,
        pendingDeleteIds.length,
        previewModal,
    ]);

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

    const clearStagedFile = () => {
        if (stagedPreviewUrlRef.current) {
            URL.revokeObjectURL(stagedPreviewUrlRef.current);
            stagedPreviewUrlRef.current = null;
        }
        setStagedFile(null);
        setUploadPercent(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
    };

    const closePreviewModal = () => {
        setPreviewModal(null);
    };

    const handleFilePicked = async (
        e: React.ChangeEvent<HTMLInputElement>
    ) => {
        const picked = e.target.files?.[0];
        // Reset input immediately so picking the same file again triggers onChange.
        e.target.value = "";
        if (!picked) return;

        const result = await validateAttachmentFile(picked);
        if (!result.ok) {
            onShowToast(result.error, "error");
            return;
        }

        if (stagedPreviewUrlRef.current) {
            URL.revokeObjectURL(stagedPreviewUrlRef.current);
            stagedPreviewUrlRef.current = null;
        }

        const previewKind = getSafePreviewKind(result.value.mimeType);
        const localPreviewUrl =
            previewKind === "image"
                ? URL.createObjectURL(result.value.file)
                : null;
        stagedPreviewUrlRef.current = localPreviewUrl;

        setStagedFile({ validated: result.value, localPreviewUrl });
        setShowEmojiPicker(false);
        requestAnimationFrame(() => {
            textareaRef.current?.focus();
        });
    };

    const handleOpenAttachment = (msg: Message) => {
        if (msg.type !== "file" || !msg.attachment) return;
        const attachment = msg.attachment;
        if (
            attachment.provider !== "firebase_storage" ||
            !attachment.storagePath
        ) {
            onShowToast("This attachment format is no longer supported.", "info");
            return;
        }

        const cachedUrl = storageService.getCachedAttachmentUrl(
            attachment.storagePath
        );
        if (cachedUrl) {
            setPreviewModal({ attachment, fileUrl: cachedUrl });
            return;
        }

        if (openingMessageId) return;
        setOpeningMessageId(msg.id);

        void (async () => {
            try {
                const fileUrl = await storageService.getAttachmentUrl(
                    attachment.storagePath
                );
                const kind = getSafePreviewKind(attachment.mimeType);
                if (kind === "image" || kind === "video") {
                    setThumbnailUrls((prev) =>
                        prev[attachment.storagePath] === fileUrl
                            ? prev
                            : { ...prev, [attachment.storagePath]: fileUrl }
                    );
                }
                setPreviewModal({ attachment, fileUrl });
            } catch (error) {
                const message =
                    error instanceof StorageServiceError
                        ? error.message
                        : "Could not open attachment.";
                onShowToast(message, "error");
            } finally {
                setOpeningMessageId(null);
            }
        })();
    };

    const handleDownloadAttachment = (msg: Message) => {
        if (msg.type !== "file" || !msg.attachment) return;
        const attachment = msg.attachment;
        if (
            attachment.provider !== "firebase_storage" ||
            !attachment.storagePath
        ) {
            onShowToast("This attachment format is no longer supported.", "info");
            return;
        }

        if (downloadingMessageId) return;
        setDownloadingMessageId(msg.id);

        void (async () => {
            try {
                await storageService.downloadAttachmentToDevice(attachment);
                const kind = getSafePreviewKind(attachment.mimeType);
                if (kind === "image" || kind === "video") {
                    const cachedUrl = storageService.getCachedAttachmentUrl(
                        attachment.storagePath
                    );
                    if (cachedUrl) {
                        setThumbnailUrls((prev) =>
                            prev[attachment.storagePath] === cachedUrl
                                ? prev
                                : { ...prev, [attachment.storagePath]: cachedUrl }
                        );
                    }
                }
            } catch (error) {
                const message =
                    error instanceof StorageServiceError
                        ? error.message
                        : "Could not download attachment.";
                onShowToast(message, "error");
            } finally {
                setDownloadingMessageId(null);
            }
        })();
    };

    const handleSend = async () => {
        const trimmed = draft.trim();
        if ((!trimmed && !stagedFile) || sending) return;

        if (trimmed.length > CHAT_LIMITS.maxMessageLength) {
            onShowToast(
                `Message cannot exceed ${CHAT_LIMITS.maxMessageLength} characters.`,
                "error"
            );
            return;
        }

        const replyPayload = replyingTo
            ? {
                  messageId: replyingTo.id,
                  senderId: replyingTo.senderId,
                  text:
                      replyingTo.type === "file" && replyingTo.attachment
                          ? formatAttachmentSummary(
                                replyingTo.attachment,
                                replyingTo.text
                            )
                          : replyingTo.text,
              }
            : null;

        if (stagedFile) {
            let uploadedPath: string | null = null;
            try {
                setSending(true);
                setUploadPercent(0);
                setShowEmojiPicker(false);
                shouldStickToBottomRef.current = true;

                const uploadedAttachment =
                    await storageService.uploadAttachment({
                        chatId: chat.id,
                        senderId: currentUser.uid,
                        validated: stagedFile.validated,
                        onProgress: (percent) => {
                            setUploadPercent(percent);
                        },
                    });
                uploadedPath = uploadedAttachment.storagePath;

                await chatService.sendFileMessage(
                    chat.id,
                    currentUser.uid,
                    uploadedAttachment,
                    trimmed,
                    replyPayload
                );

                clearStagedFile();
                setDraft("");
                setReplyingTo(null);
                requestAnimationFrame(() => {
                    bottomRef.current?.scrollIntoView({ behavior: "auto" });
                });
            } catch (error) {
                if (uploadedPath) {
                    // Roll back the uploaded file if writing the Firestore message failed.
                    void storageService.deleteAttachmentQuietly(uploadedPath);
                }
                const message =
                    error instanceof StorageServiceError
                        ? error.message
                        : "Failed to upload or send attachment.";
                onShowToast(message, "error");
            } finally {
                setUploadPercent(null);
                setSending(false);
            }
            return;
        }

        try {
            setSending(true);
            shouldStickToBottomRef.current = true;
            await chatService.sendTextMessage(
                chat.id,
                trimmed,
                currentUser.uid,
                replyPayload
            );
            setDraft("");
            setReplyingTo(null);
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

    const handleEnterSelection = (id: string) => {
        setSelectionMode(true);
        setSelectedMessages(new Set([id]));
    };

    const handleStartReply = (msg: Message) => {
        setReplyingTo(msg);
        requestAnimationFrame(() => {
            textareaRef.current?.focus();
        });
    };

    const handleJumpToMessage = (messageId: string) => {
        const container = messagesContainerRef.current;
        const rows =
            container?.querySelectorAll<HTMLDivElement>("[data-message-id]");
        const targetNode = rows
            ? Array.from(rows).find(
                  (el) => el.dataset.messageId === messageId
              ) ?? null
            : null;

        if (!targetNode) {
            onShowToast(
                hasMore
                    ? "Original message isn't loaded yet — load older messages above."
                    : "Original message is no longer available.",
                "info"
            );
            return;
        }

        targetNode.scrollIntoView({ behavior: "smooth", block: "center" });

        if (highlightTimerRef.current) {
            clearTimeout(highlightTimerRef.current);
        }
        if (highlightedMessageId === messageId) {
            setHighlightedMessageId(null);
            requestAnimationFrame(() => {
                setHighlightedMessageId(messageId);
            });
        } else {
            setHighlightedMessageId(messageId);
        }
        highlightTimerRef.current = setTimeout(() => {
            setHighlightedMessageId(null);
            highlightTimerRef.current = null;
        }, 1500);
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

        const formatCopyLine = (m: Message) =>
            m.type === "file" && m.attachment
                ? formatAttachmentSummary(m.attachment, m.text)
                : m.text;

        const textToCopy =
            filtered.length === 1
                ? formatCopyLine(filtered[0])
                : filtered
                      .map((m) => {
                          const ts = formatCopyTimestamp(m.createdAt);
                          const body = formatCopyLine(m);
                          if (isSelf) {
                              return `[${ts}] ${body}`;
                          }
                          const senderName =
                              m.senderId === currentUser.uid
                                  ? currentUser.displayName
                                  : peerProfile?.displayName ?? "User";
                          return `[${ts}] ${senderName}: ${body}`;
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

        const storagePaths = idsToDelete
            .map((id) => messageMap.get(id))
            .filter(
                (m): m is Message & { attachment: MessageAttachment } =>
                    m != null &&
                    m.type === "file" &&
                    m.attachment?.provider === "firebase_storage" &&
                    typeof m.attachment.storagePath === "string"
            )
            .map((m) => m.attachment.storagePath);

        try {
            await chatService.deleteMessages(
                chat.id,
                idsToDelete,
                storagePaths
            );
            const deletedSet = new Set(idsToDelete);
            setOlderMessages((prev) =>
                prev.filter((m) => !deletedSet.has(m.id))
            );
            setReplyingTo((prev) =>
                prev && deletedSet.has(prev.id) ? null : prev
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
    const deletingHasAttachment = pendingDeleteIds.some(
        (id) => messageMap.get(id)?.type === "file"
    );
    const deleteDialogMessage =
        deleteCount === 1
            ? deletingHasAttachment
                ? "Delete this message and its attached file? This cannot be undone."
                : "Delete this message? This cannot be undone."
            : deletingHasAttachment
              ? `Delete ${deleteCount} selected messages and their attached files? This cannot be undone.`
              : `Delete ${deleteCount} selected messages? This cannot be undone.`;

    const bannerCount = (replyingTo ? 1 : 0) + (stagedFile ? 1 : 0);
    const stagedVisual = stagedFile
        ? getAttachmentVisual(
              stagedFile.validated.mimeType,
              stagedFile.validated.sanitizedName
          )
        : null;
    const uploadLabel =
        uploadPercent !== null
            ? uploadPercent > 0
                ? `Uploading… ${uploadPercent}%`
                : "Starting upload..."
            : null;

    const scrollBottomOffsetClass =
        selectionMode && bannerCount >= 2
            ? styles.scrollBottomRaisedDoubleBanner
            : selectionMode && bannerCount === 1
              ? styles.scrollBottomRaisedWithReply
              : selectionMode
                ? styles.scrollBottomRaised
                : bannerCount >= 2
                  ? styles.scrollBottomDoubleBanner
                  : bannerCount === 1
                    ? styles.scrollBottomWithReply
                    : "";

    const actionDockOffsetClass =
        bannerCount >= 2
            ? styles.actionDockDoubleBanner
            : bannerCount === 1
              ? styles.actionDockWithReply
              : "";

    return (
        <section className={styles.container} aria-label={headerTitle}>
            <ChatHeader
                title={headerTitle}
                subtitle={headerSubtitle}
                avatarSeed={isSelf ? currentUser.uid : peerUid}
                isSelf={isSelf}
                isArchived={isChatArchived(chat, currentUser.uid)}
                onBack={onBack}
                onToggleArchive={
                    isSelf
                        ? undefined
                        : () =>
                              void onToggleArchive(
                                  chat,
                                  !isChatArchived(chat, currentUser.uid)
                              )
                }
            />

            <ConfirmDialog
                open={deleteCount > 0}
                title={deleteCount === 1 ? "Delete message?" : "Delete messages?"}
                message={deleteDialogMessage}
                confirmText="Delete"
                cancelText="Cancel"
                onConfirm={() => void confirmDelete()}
                onCancel={() => setPendingDeleteIds([])}
            />

            {previewModal && (
                <AttachmentPreviewModal
                    attachment={previewModal.attachment}
                    fileUrl={previewModal.fileUrl}
                    onClose={closePreviewModal}
                    onDownloadError={(msg) => onShowToast(msg, "error")}
                />
            )}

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
                        const radiusClass = getGroupRadiusClass(
                            isMine,
                            groupedWithPrev,
                            groupedWithNext
                        );
                        const showPeerAvatar = !isMine && !groupedWithNext;
                        const replySenderLabel = msg.replyTo
                            ? msg.replyTo.senderId === currentUser.uid
                                ? "You"
                                : peerProfile?.displayName ?? "Direct Message"
                            : "";

                        const previewKind =
                            msg.type === "file" && msg.attachment != null
                                ? getSafePreviewKind(msg.attachment.mimeType)
                                : "none";
                        const hasInlineThumbKind =
                            previewKind === "image" || previewKind === "video";
                        const thumbnailUrl =
                            hasInlineThumbKind &&
                            msg.attachment?.provider === "firebase_storage" &&
                            typeof msg.attachment.storagePath === "string"
                                ? thumbnailUrls[msg.attachment.storagePath] ??
                                  storageService.getCachedAttachmentUrl(
                                      msg.attachment.storagePath
                                  )
                                : null;

                        return (
                            <MessageRowItem
                                key={msg.id}
                                msg={msg}
                                isMine={isMine}
                                isSelected={selectedMessages.has(msg.id)}
                                isHighlighted={highlightedMessageId === msg.id}
                                isOpeningAttachment={
                                    openingMessageId === msg.id
                                }
                                isDownloadingAttachment={
                                    downloadingMessageId === msg.id
                                }
                                thumbnailUrl={thumbnailUrl}
                                selectionMode={selectionMode}
                                groupedWithPrev={groupedWithPrev}
                                showDateDivider={showDateDivider}
                                showPeerAvatar={showPeerAvatar}
                                peerInitials={peerInitials}
                                radiusClass={radiusClass}
                                replySenderLabel={replySenderLabel}
                                onEnterSelection={handleEnterSelection}
                                onToggleSelect={toggleSelect}
                                onReply={handleStartReply}
                                onJumpToMessage={handleJumpToMessage}
                                onOpenAttachment={handleOpenAttachment}
                                onDownloadAttachment={handleDownloadAttachment}
                            />
                        );
                    })
                )}
                <div ref={bottomRef} />
            </div>

            {showScrollBottom && (
                <button
                    type="button"
                    className={`${styles.scrollBottomBtn} ${scrollBottomOffsetClass}`}
                    onClick={handleScrollToBottom}
                    aria-label="Scroll to latest messages"
                    title="Jump to latest"
                >
                    <i className="fa-solid fa-chevron-down" />
                </button>
            )}

            {selectionMode && (
                <div
                    className={`${styles.actionDockWrap} ${actionDockOffsetClass}`}
                >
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

                        {singleSelectedMessage && (
                            <button
                                type="button"
                                className={`${styles.dockBtn} ${styles.dockBtnReply}`}
                                onClick={() => {
                                    setReplyingTo(singleSelectedMessage);
                                    exitSelection();
                                    requestAnimationFrame(() => {
                                        textareaRef.current?.focus();
                                    });
                                }}
                                aria-label="Reply to selected message"
                            >
                                <i
                                    className="fa-solid fa-reply"
                                    aria-hidden="true"
                                />
                                <span>Reply</span>
                            </button>
                        )}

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
                    {replyingTo && (
                        <div
                            className={styles.replyBanner}
                            role="status"
                            aria-live="polite"
                        >
                            <div className={styles.replyBannerBody}>
                                <span className={styles.replyBannerLabel}>
                                    <i
                                        className="fa-solid fa-reply"
                                        aria-hidden="true"
                                    />
                                    Replying to{" "}
                                    {replyingTo.senderId === currentUser.uid
                                        ? "yourself"
                                        : peerProfile?.displayName ??
                                          headerTitle}
                                </span>
                                <span className={styles.replyBannerText}>
                                    {replyingTo.type === "file" &&
                                    replyingTo.attachment
                                        ? formatAttachmentSummary(
                                              replyingTo.attachment,
                                              replyingTo.text
                                          )
                                        : replyingTo.text
                                              .replace(/\s+/g, " ")
                                              .trim()}
                                </span>
                            </div>
                            <button
                                type="button"
                                className={styles.replyBannerClose}
                                onClick={() => setReplyingTo(null)}
                                aria-label="Cancel reply"
                                title="Cancel reply (Esc)"
                            >
                                <i
                                    className="fa-solid fa-xmark"
                                    aria-hidden="true"
                                />
                            </button>
                        </div>
                    )}
                    {stagedFile && stagedVisual && (
                        <div
                            className={styles.stagedBanner}
                            role="status"
                            aria-live="polite"
                        >
                            <div className={styles.stagedRow}>
                                {stagedFile.localPreviewUrl ? (
                                    <img
                                        src={stagedFile.localPreviewUrl}
                                        alt={stagedFile.validated.sanitizedName}
                                        className={styles.stagedThumb}
                                    />
                                ) : (
                                    <span
                                        className={`${styles.stagedIcon} ${styles[`attCat_${stagedVisual.category}`]}`}
                                        aria-hidden="true"
                                    >
                                        <i className={stagedVisual.iconClass} />
                                    </span>
                                )}
                                <div className={styles.stagedMeta}>
                                    <span
                                        className={styles.stagedName}
                                        title={
                                            stagedFile.validated.sanitizedName
                                        }
                                    >
                                        {stagedFile.validated.sanitizedName}
                                    </span>
                                    <span className={styles.stagedSub}>
                                        {uploadLabel ??
                                            `${stagedVisual.badge} · ${formatFileSize(stagedFile.validated.size)} · Ready to send`}
                                    </span>
                                </div>
                                {!sending && (
                                    <button
                                        type="button"
                                        className={styles.replyBannerClose}
                                        onClick={clearStagedFile}
                                        aria-label="Remove attachment"
                                        title="Remove attachment (Esc)"
                                    >
                                        <i
                                            className="fa-solid fa-xmark"
                                            aria-hidden="true"
                                        />
                                    </button>
                                )}
                            </div>
                            {uploadPercent !== null && (
                                <div
                                    className={styles.uploadTrack}
                                    role="progressbar"
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={
                                        uploadPercent > 0
                                            ? uploadPercent
                                            : undefined
                                    }
                                >
                                    <div
                                        className={`${styles.uploadFill} ${
                                            uploadPercent === 0
                                                ? styles.uploadFillIndeterminate
                                                : ""
                                        }`}
                                        style={
                                            uploadPercent > 0
                                                ? {
                                                      width: `${uploadPercent}%`,
                                                  }
                                                : undefined
                                        }
                                    />
                                </div>
                            )}
                        </div>
                    )}
                    <input
                        ref={fileInputRef}
                        type="file"
                        className={styles.hiddenFileInput}
                        accept={ACCEPTED_ATTACHMENT_ATTR}
                        onChange={(e) => void handleFilePicked(e)}
                        tabIndex={-1}
                        aria-hidden="true"
                    />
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
                        <button
                            type="button"
                            className={`${styles.attachBtn} ${stagedFile ? styles.attachBtnActive : ""}`}
                            onClick={() => fileInputRef.current?.click()}
                            disabled={sending}
                            aria-label="Attach a file"
                            title="Attach file (up to 25 MB)"
                        >
                            <i
                                className="fa-solid fa-paperclip"
                                aria-hidden="true"
                            />
                        </button>
                        <textarea
                            ref={textareaRef}
                            className={styles.chatInput}
                            placeholder={
                                stagedFile
                                    ? "Add a caption (optional)..."
                                    : replyingTo
                                      ? isSelf
                                          ? "Write a reply..."
                                          : `Reply to ${replyingTo.senderId === currentUser.uid ? "yourself" : peerFirstName}...`
                                      : isSelf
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
                            disabled={(!draft.trim() && !stagedFile) || sending}
                            aria-label={
                                stagedFile ? "Upload and send file" : "Send message"
                            }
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
