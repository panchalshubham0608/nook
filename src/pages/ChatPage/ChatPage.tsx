import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./ChatPage.module.css";
import ChatSidebar, { type SidebarTab } from "./ChatSidebar";
import ConversationView from "./ConversationView";
import ConfirmDialog from "../../components/ConfirmDialog";
import NewChatModal from "../../components/NewChatModal";
import Toast from "../../components/Toast";
import { APP_CONFIG } from "../../config/app";
import { useToast } from "../../hooks/useToast";
import type { Chat, ChatRequest } from "../../types/chat";
import type { AppNotification, NotificationType } from "../../types/notification";
import type { UserProfile } from "../../types/user";
import { authService } from "../../services/firebase/auth.service";
import {
    chatService,
    isChatArchived,
    isChatUnread,
} from "../../services/firebase/chat.service";
import { notificationService } from "../../services/firebase/notification.service";
import { requestService } from "../../services/firebase/request.service";
import {
    getBrowserNotificationPermission,
    playNotificationSound,
    readAlertPreferences,
    requestBrowserNotificationPermission,
    showBrowserNotification,
    writeAlertPreferences,
    type AlertPreferences,
    type BrowserNotificationPermission,
} from "../../utils/browserAlerts";
import { getSelfChatId } from "../../utils/chatIds";
import { copyToClipboard } from "../../utils/copyToClipboard";

interface ChatPageProps {
    currentUser: UserProfile;
}

const DEFAULT_DOCUMENT_TITLE = `${APP_CONFIG.name} — Private Chats & Notes to Self`;

function formatNotificationBody(type: NotificationType, handle: string): string {
    switch (type) {
        case "request_received":
            return `@${handle} sent you a chat request.`;
        case "request_accepted":
            return `@${handle} accepted your chat request.`;
        case "request_declined":
            return `@${handle} declined your chat request.`;
        case "request_cancelled":
            return `@${handle} cancelled their chat request.`;
    }
}

export default function ChatPage({ currentUser }: ChatPageProps) {
    const [chats, setChats] = useState<Chat[]>([]);
    const [activeChatId, setActiveChatId] = useState<string | null>(() =>
        getSelfChatId(currentUser.uid)
    );
    const [mobileShowChat, setMobileShowChat] = useState(false);
    const [sidebarTab, setSidebarTab] = useState<SidebarTab>("chats");

    const [incomingRequests, setIncomingRequests] = useState<ChatRequest[]>([]);
    const [outgoingRequests, setOutgoingRequests] = useState<ChatRequest[]>([]);
    const [notifications, setNotifications] = useState<AppNotification[]>([]);

    const [alertPrefs, setAlertPrefs] = useState<AlertPreferences>(() =>
        readAlertPreferences()
    );
    const [notificationPermission, setNotificationPermission] =
        useState<BrowserNotificationPermission>(() =>
            getBrowserNotificationPermission()
        );

    const [showNewChatModal, setShowNewChatModal] = useState(false);
    const [showLogoutDialog, setShowLogoutDialog] = useState(false);

    const { toastMessage, visible, type, showToast } = useToast();

    // Refs keep Firestore subscription callbacks fresh without re-subscribing on UI changes.
    const alertPrefsRef = useRef(alertPrefs);
    const activeChatIdRef = useRef(activeChatId);
    const sidebarTabRef = useRef(sidebarTab);
    const mobileShowChatRef = useRef(mobileShowChat);
    const chatsHydratedRef = useRef(false);
    const lastSeenMessageMsRef = useRef<Map<string, number>>(new Map());
    const notifsHydratedRef = useRef(false);
    const seenNotifIdsRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        alertPrefsRef.current = alertPrefs;
    }, [alertPrefs]);

    useEffect(() => {
        activeChatIdRef.current = activeChatId;
    }, [activeChatId]);

    useEffect(() => {
        sidebarTabRef.current = sidebarTab;
    }, [sidebarTab]);

    useEffect(() => {
        mobileShowChatRef.current = mobileShowChat;
    }, [mobileShowChat]);

    useEffect(() => {
        void chatService
            .ensureSelfChat({
                uid: currentUser.uid,
                username: currentUser.username,
                displayName: currentUser.displayName,
            })
            .catch(() => {
                showToast("Could not initialize Saved Messages.", "error");
            });
    }, [
        currentUser.uid,
        currentUser.username,
        currentUser.displayName,
        showToast,
    ]);

    useEffect(() => {
        const unsubChats = chatService.subscribeToChats(
            currentUser.uid,
            (nextChats) => {
                setChats(nextChats);

                const prevMap = lastSeenMessageMsRef.current;
                if (!chatsHydratedRef.current) {
                    const seeded = new Map<string, number>();
                    for (const c of nextChats) {
                        seeded.set(c.id, c.lastMessageAt?.toMillis?.() ?? 0);
                    }
                    lastSeenMessageMsRef.current = seeded;
                    chatsHydratedRef.current = true;
                    return;
                }

                const prefs = alertPrefsRef.current;
                const isMobileViewport = window.innerWidth < 768;
                let playedSound = false;

                for (const c of nextChats) {
                    const nextMs = c.lastMessageAt?.toMillis?.() ?? 0;
                    const prevMs = prevMap.get(c.id) ?? 0;
                    prevMap.set(c.id, nextMs);

                    if (
                        c.type !== "dm" ||
                        isChatArchived(c, currentUser.uid) ||
                        nextMs <= prevMs ||
                        !c.lastMessageSenderId ||
                        c.lastMessageSenderId === currentUser.uid
                    ) {
                        continue;
                    }

                    const isViewingThisChat =
                        !document.hidden &&
                        activeChatIdRef.current === c.id &&
                        (!isMobileViewport || mobileShowChatRef.current);

                    if (isViewingThisChat) continue;

                    if (prefs.soundEnabled && !playedSound) {
                        playNotificationSound("message");
                        playedSound = true;
                    }

                    if (prefs.desktopNotifications) {
                        const senderProfile =
                            c.participantProfiles?.[c.lastMessageSenderId];
                        const senderName =
                            senderProfile?.displayName ?? "New message";
                        const targetChatId = c.id;
                        showBrowserNotification({
                            title: senderName,
                            body: c.lastMessageText ?? "Sent you a message",
                            tag: `chat-${c.id}`,
                            silent: prefs.soundEnabled,
                            onClick: () => {
                                setActiveChatId(targetChatId);
                                setSidebarTab("chats");
                                setMobileShowChat(true);
                            },
                        });
                    }
                }
            },
            () => {
                showToast("Could not load conversations.", "error");
            }
        );

        const unsubIncoming = requestService.subscribeToIncomingRequests(
            currentUser.uid,
            setIncomingRequests,
            () => {
                showToast("Could not load incoming requests.", "error");
            }
        );

        const unsubOutgoing = requestService.subscribeToOutgoingRequests(
            currentUser.uid,
            setOutgoingRequests,
            () => {
                showToast("Could not load sent requests.", "error");
            }
        );

        const unsubNotifications = notificationService.subscribeToNotifications(
            currentUser.uid,
            (nextNotifications) => {
                setNotifications(nextNotifications);

                const seen = seenNotifIdsRef.current;
                if (!notifsHydratedRef.current) {
                    nextNotifications.forEach((n) => seen.add(n.id));
                    notifsHydratedRef.current = true;
                    return;
                }

                const fresh = nextNotifications.filter(
                    (n) => !n.read && !seen.has(n.id)
                );
                nextNotifications.forEach((n) => seen.add(n.id));

                if (fresh.length === 0) return;

                const prefs = alertPrefsRef.current;
                const viewingPanel =
                    !document.hidden &&
                    sidebarTabRef.current === "notifications";

                if (prefs.soundEnabled && !viewingPanel) {
                    playNotificationSound("event");
                }

                if (prefs.desktopNotifications && !viewingPanel) {
                    const latest = fresh[0];
                    showBrowserNotification({
                        title: latest.actorDisplayName,
                        body: formatNotificationBody(
                            latest.type,
                            latest.actorUsername
                        ),
                        tag: `notif-${latest.id}`,
                        silent: prefs.soundEnabled,
                        onClick: () => {
                            if (
                                latest.type === "request_accepted" &&
                                latest.chatId
                            ) {
                                setActiveChatId(latest.chatId);
                                setSidebarTab("chats");
                                setMobileShowChat(true);
                            } else if (latest.type === "request_received") {
                                setSidebarTab("requests");
                                setMobileShowChat(false);
                            } else {
                                setSidebarTab("notifications");
                                setMobileShowChat(false);
                            }
                        },
                    });
                }
            },
            () => {
                showToast("Could not load notifications.", "error");
            }
        );

        return () => {
            unsubChats();
            unsubIncoming();
            unsubOutgoing();
            unsubNotifications();
        };
    }, [currentUser.uid, showToast]);

    // Update browser tab title with live unread count (active chats + activity notifications).
    const totalUnreadCount = useMemo(() => {
        const unreadChats = chats.filter(
            (c) =>
                !isChatArchived(c, currentUser.uid) &&
                isChatUnread(c, currentUser.uid)
        ).length;
        const unreadNotifs = notifications.filter((n) => !n.read).length;
        return unreadChats + unreadNotifs;
    }, [chats, notifications, currentUser.uid]);

    useEffect(() => {
        document.title =
            totalUnreadCount > 0
                ? `(${totalUnreadCount}) ${APP_CONFIG.name}`
                : DEFAULT_DOCUMENT_TITLE;

        return () => {
            document.title = DEFAULT_DOCUMENT_TITLE;
        };
    }, [totalUnreadCount]);

    // Mark unread notifications as read when the user opens the Notifications panel.
    useEffect(() => {
        if (sidebarTab !== "notifications") return;
        const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
        if (unreadIds.length === 0) return;

        void notificationService
            .markAsRead(currentUser.uid, unreadIds)
            .catch(() => {
                // Non-blocking read marker update.
            });
    }, [sidebarTab, notifications, currentUser.uid]);

    const activeChat = useMemo(
        () => chats.find((c) => c.id === activeChatId) ?? null,
        [chats, activeChatId]
    );

    const handleToggleDesktopNotifications = async () => {
        const currentPerm = getBrowserNotificationPermission();
        setNotificationPermission(currentPerm);

        if (currentPerm === "unsupported") {
            showToast(
                "This browser doesn't support desktop notifications.",
                "error"
            );
            return;
        }

        if (alertPrefs.desktopNotifications && currentPerm === "granted") {
            const nextPrefs: AlertPreferences = {
                ...alertPrefs,
                desktopNotifications: false,
            };
            setAlertPrefs(nextPrefs);
            writeAlertPreferences(nextPrefs);
            showToast("Browser notifications paused", "info");
            return;
        }

        const result = await requestBrowserNotificationPermission();
        setNotificationPermission(result);

        if (result === "granted") {
            const nextPrefs: AlertPreferences = {
                ...alertPrefs,
                desktopNotifications: true,
            };
            setAlertPrefs(nextPrefs);
            writeAlertPreferences(nextPrefs);
            if (nextPrefs.soundEnabled) {
                playNotificationSound("event");
            }
            showBrowserNotification({
                title: `${APP_CONFIG.name} notifications enabled`,
                body: "You'll get alerts for new messages and requests while this tab is open.",
                tag: "nook-alerts-enabled",
                silent: nextPrefs.soundEnabled,
            });
            showToast("Browser notifications enabled", "success");
        } else if (result === "denied") {
            const nextPrefs: AlertPreferences = {
                ...alertPrefs,
                desktopNotifications: false,
            };
            setAlertPrefs(nextPrefs);
            writeAlertPreferences(nextPrefs);
            showToast(
                "Notifications blocked — allow them in your browser settings.",
                "error"
            );
        }
    };

    const handleToggleSound = () => {
        const nextEnabled = !alertPrefs.soundEnabled;
        const nextPrefs: AlertPreferences = {
            ...alertPrefs,
            soundEnabled: nextEnabled,
        };
        setAlertPrefs(nextPrefs);
        writeAlertPreferences(nextPrefs);
        if (nextEnabled) {
            playNotificationSound("message");
            showToast("Notification sound on", "success");
        } else {
            showToast("Notification sound muted", "info");
        }
    };

    const handleSelectChat = (chatId: string) => {
        const target = chats.find((c) => c.id === chatId);
        const keepArchivedView =
            sidebarTab === "archived" &&
            target !== undefined &&
            isChatArchived(target, currentUser.uid);

        setActiveChatId(chatId);
        if (!keepArchivedView) {
            setSidebarTab("chats");
        }
        setMobileShowChat(true);
    };

    const handleToggleArchive = async (chat: Chat, archived: boolean) => {
        if (chat.type !== "dm") return;

        const peerUid = chat.participants.find((id) => id !== currentUser.uid);
        const peerName =
            (peerUid ? chat.participantProfiles?.[peerUid]?.displayName : null) ??
            "chat";

        try {
            await chatService.setChatArchived(
                chat.id,
                currentUser.uid,
                archived
            );

            if (archived) {
                if (activeChatId === chat.id) {
                    setActiveChatId(getSelfChatId(currentUser.uid));
                    setMobileShowChat(false);
                }
                showToast(`Archived chat with ${peerName}`, "info");
            } else {
                showToast(`Moved ${peerName} back to Chats`, "success");
            }
        } catch {
            showToast(
                archived
                    ? "Failed to archive chat."
                    : "Failed to unarchive chat.",
                "error"
            );
        }
    };

    const handleCopyHandle = async () => {
        try {
            await copyToClipboard(`@${currentUser.username}`);
            showToast(`Copied @${currentUser.username}`, "success");
        } catch {
            showToast("Failed to copy username.", "error");
        }
    };

    const handleAcceptRequest = async (request: ChatRequest) => {
        try {
            const dmChatId = await requestService.acceptChatRequest(
                request,
                currentUser
            );
            showToast(`Connected with @${request.fromUsername}`, "success");
            handleSelectChat(dmChatId);
        } catch {
            showToast("Failed to accept request.", "error");
        }
    };

    const handleDeclineRequest = async (request: ChatRequest) => {
        try {
            await requestService.declineChatRequest(request, currentUser);
            showToast(`Declined request from @${request.fromUsername}`, "info");
        } catch {
            showToast("Failed to decline request.", "error");
        }
    };

    const handleCancelRequest = async (request: ChatRequest) => {
        try {
            await requestService.cancelChatRequest(request, currentUser);
            showToast(`Cancelled request to @${request.toUsername}`, "info");
        } catch {
            showToast("Failed to cancel request.", "error");
        }
    };

    const handleDismissNotification = async (notificationId: string) => {
        try {
            await notificationService.dismissNotification(
                currentUser.uid,
                notificationId
            );
        } catch {
            showToast("Failed to dismiss notification.", "error");
        }
    };

    const handleClearAllNotifications = async () => {
        const ids = notifications.map((n) => n.id);
        if (ids.length === 0) return;
        try {
            await notificationService.dismissAllNotifications(
                currentUser.uid,
                ids
            );
            showToast("Notifications cleared", "info");
        } catch {
            showToast("Failed to clear notifications.", "error");
        }
    };

    const handleConfirmLogout = async () => {
        setShowLogoutDialog(false);
        try {
            await authService.logout();
        } catch {
            showToast("Failed to log out.", "error");
        }
    };

    return (
        <div className={styles.viewport}>
            <div className={styles.shell}>
                <Toast message={toastMessage} type={type} visible={visible} />

                {showNewChatModal && (
                    <NewChatModal
                        open={showNewChatModal}
                        currentUser={currentUser}
                        onClose={() => setShowNewChatModal(false)}
                        onOpenChat={handleSelectChat}
                        onRequestSent={(username) => {
                            showToast(
                                `Chat request sent to @${username}`,
                                "success"
                            );
                            setSidebarTab("requests");
                            setMobileShowChat(false);
                        }}
                        onRequestAccepted={(chatId, username) => {
                            showToast(`Connected with @${username}`, "success");
                            handleSelectChat(chatId);
                        }}
                    />
                )}

                <ConfirmDialog
                    open={showLogoutDialog}
                    title="Log out?"
                    message="You'll need to sign in again to access your chats."
                    confirmText="Log out"
                    cancelText="Cancel"
                    variant="primary"
                    onConfirm={() => void handleConfirmLogout()}
                    onCancel={() => setShowLogoutDialog(false)}
                />

                <div
                    className={`${styles.sidebarPane} ${mobileShowChat ? styles.hiddenMobile : ""}`}
                >
                    <ChatSidebar
                        currentUser={currentUser}
                        chats={chats}
                        activeChatId={activeChatId}
                        activeTab={sidebarTab}
                        incomingRequests={incomingRequests}
                        outgoingRequests={outgoingRequests}
                        notifications={notifications}
                        alertPrefs={alertPrefs}
                        notificationPermission={notificationPermission}
                        onToggleDesktopNotifications={
                            handleToggleDesktopNotifications
                        }
                        onToggleSound={handleToggleSound}
                        onTabChange={setSidebarTab}
                        onSelectChat={handleSelectChat}
                        onOpenNewChat={() => setShowNewChatModal(true)}
                        onCopyHandle={() => void handleCopyHandle()}
                        onAcceptRequest={handleAcceptRequest}
                        onDeclineRequest={handleDeclineRequest}
                        onCancelRequest={handleCancelRequest}
                        onDismissNotification={handleDismissNotification}
                        onClearAllNotifications={handleClearAllNotifications}
                        onRequestLogout={() => setShowLogoutDialog(true)}
                    />
                </div>

                <main
                    className={`${styles.chatPane} ${!mobileShowChat ? styles.hiddenMobile : ""}`}
                >
                    {activeChat ? (
                        <ConversationView
                            key={activeChat.id}
                            chat={activeChat}
                            currentUser={currentUser}
                            onBack={() => setMobileShowChat(false)}
                            onToggleArchive={handleToggleArchive}
                            onShowToast={showToast}
                        />
                    ) : (
                        <div className={styles.placeholder}>
                            <div className={styles.placeholderCard}>
                                <span
                                    className={styles.placeholderIcon}
                                    aria-hidden="true"
                                >
                                    <i className="fa-regular fa-comments" />
                                </span>
                                <p className={styles.placeholderTitle}>
                                    Select a conversation
                                </p>
                                <p className={styles.placeholderText}>
                                    Open Saved Messages for personal notes or
                                    pick a direct message from the sidebar.
                                </p>
                            </div>
                        </div>
                    )}
                </main>
            </div>
        </div>
    );
}
