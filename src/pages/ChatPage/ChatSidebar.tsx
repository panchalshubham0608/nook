import { useMemo, useState } from "react";
import styles from "./ChatSidebar.module.css";
import Logo from "../../assets/logo.png";
import Avatar from "../../components/Avatar";
import RequestsPanel from "./RequestsPanel";
import NotificationsPanel from "./NotificationsPanel";
import { APP_CONFIG } from "../../config/app";
import type { Chat, ChatRequest } from "../../types/chat";
import type { AppNotification } from "../../types/notification";
import type { UserProfile } from "../../types/user";
import { isChatUnread } from "../../services/firebase/chat.service";
import type {
    AlertPreferences,
    BrowserNotificationPermission,
} from "../../utils/browserAlerts";
import { formatSidebarTime } from "../../utils/formatTime";

export type SidebarTab = "chats" | "requests" | "notifications";

interface ChatSidebarProps {
    currentUser: UserProfile;
    chats: Chat[];
    activeChatId: string | null;
    activeTab: SidebarTab;
    incomingRequests: ChatRequest[];
    outgoingRequests: ChatRequest[];
    notifications: AppNotification[];
    alertPrefs: AlertPreferences;
    notificationPermission: BrowserNotificationPermission;
    onToggleDesktopNotifications: () => Promise<void>;
    onToggleSound: () => void;
    onTabChange: (tab: SidebarTab) => void;
    onSelectChat: (chatId: string) => void;
    onOpenNewChat: () => void;
    onCopyHandle: () => void;
    onAcceptRequest: (request: ChatRequest) => Promise<void>;
    onDeclineRequest: (request: ChatRequest) => Promise<void>;
    onCancelRequest: (request: ChatRequest) => Promise<void>;
    onDismissNotification: (notificationId: string) => Promise<void>;
    onClearAllNotifications: () => Promise<void>;
    onRequestLogout: () => void;
}

function getPeerProfile(chat: Chat, currentUid: string) {
    const peerUid = chat.participants.find((id) => id !== currentUid);
    if (!peerUid) return null;
    const profile = chat.participantProfiles?.[peerUid];
    return {
        uid: peerUid,
        displayName: profile?.displayName ?? "Unknown user",
        username: profile?.username ?? "user",
    };
}

export default function ChatSidebar({
    currentUser,
    chats,
    activeChatId,
    activeTab,
    incomingRequests,
    outgoingRequests,
    notifications,
    alertPrefs,
    notificationPermission,
    onToggleDesktopNotifications,
    onToggleSound,
    onTabChange,
    onSelectChat,
    onOpenNewChat,
    onCopyHandle,
    onAcceptRequest,
    onDeclineRequest,
    onCancelRequest,
    onDismissNotification,
    onClearAllNotifications,
    onRequestLogout,
}: ChatSidebarProps) {
    const [filterText, setFilterText] = useState("");
    const normalizedFilter = filterText.trim().toLowerCase().replace(/^@+/, "");

    const selfChat = chats.find((c) => c.type === "self");
    const dmChats = useMemo(
        () => chats.filter((c) => c.type === "dm"),
        [chats]
    );

    const showSelfChat = useMemo(() => {
        if (!selfChat) return false;
        if (!normalizedFilter) return true;
        return (
            APP_CONFIG.selfChatTitle.toLowerCase().includes(normalizedFilter) ||
            "self notes you".includes(normalizedFilter) ||
            (selfChat.lastMessageText?.toLowerCase().includes(normalizedFilter) ??
                false)
        );
    }, [selfChat, normalizedFilter]);

    const filteredDms = useMemo(() => {
        if (!normalizedFilter) return dmChats;
        return dmChats.filter((chat) => {
            const peer = getPeerProfile(chat, currentUser.uid);
            const nameMatch =
                peer?.displayName.toLowerCase().includes(normalizedFilter) ??
                false;
            const handleMatch =
                peer?.username.toLowerCase().includes(normalizedFilter) ??
                false;
            const previewMatch =
                chat.lastMessageText?.toLowerCase().includes(normalizedFilter) ??
                false;
            return nameMatch || handleMatch || previewMatch;
        });
    }, [dmChats, normalizedFilter, currentUser.uid]);

    const totalPending = incomingRequests.length;
    const unreadNotifications = useMemo(
        () => notifications.filter((n) => !n.read).length,
        [notifications]
    );
    const isNotificationsOpen = activeTab === "notifications";

    const renderChatRow = (chat: Chat) => {
        const isSelf = chat.type === "self";
        const peer = isSelf ? null : getPeerProfile(chat, currentUser.uid);
        const title = isSelf
            ? APP_CONFIG.selfChatTitle
            : peer?.displayName ?? "Direct Message";
        const unread = isChatUnread(chat, currentUser.uid);
        const isActive = chat.id === activeChatId;

        let preview = isSelf ? "Jot down anything for yourself..." : "Say hello!";
        if (chat.lastMessageText) {
            const prefix =
                !isSelf && chat.lastMessageSenderId === currentUser.uid
                    ? "You: "
                    : "";
            preview = `${prefix}${chat.lastMessageText}`;
        }

        return (
            <button
                key={chat.id}
                type="button"
                className={`${styles.chatItem} ${isSelf ? styles.chatItemPinned : ""} ${isActive ? styles.chatItemActive : ""}`}
                onClick={() => onSelectChat(chat.id)}
                aria-current={isActive ? "page" : undefined}
            >
                <Avatar
                    name={title}
                    seed={isSelf ? currentUser.uid : peer?.uid ?? chat.id}
                    isSelf={isSelf}
                    size="md"
                />
                <div className={styles.chatBody}>
                    <div className={styles.chatTop}>
                        <div className={styles.chatTitleGroup}>
                            <span
                                className={`${styles.chatTitle} ${unread ? styles.chatTitleUnread : ""}`}
                            >
                                {title}
                            </span>
                            {isSelf && (
                                <>
                                    <span className={styles.youTag}>You</span>
                                    <i
                                        className={`fa-solid fa-thumbtack ${styles.pinIcon}`}
                                        aria-hidden="true"
                                    />
                                </>
                            )}
                        </div>
                        <span
                            className={`${styles.chatTime} ${unread ? styles.chatTimeUnread : ""}`}
                        >
                            {formatSidebarTime(chat.lastMessageAt)}
                        </span>
                    </div>
                    <div className={styles.chatBottom}>
                        <span
                            className={`${styles.chatPreview} ${unread ? styles.chatPreviewUnread : ""}`}
                        >
                            {preview}
                        </span>
                        {unread && (
                            <span
                                className={styles.unreadDot}
                                aria-label="Unread messages"
                            />
                        )}
                    </div>
                </div>
            </button>
        );
    };

    return (
        <aside className={styles.sidebar} aria-label="Conversations">
            <div className={styles.topBar}>
                <div className={styles.brand}>
                    <img
                        src={Logo}
                        alt={`${APP_CONFIG.name} logo`}
                        className={styles.logo}
                    />
                    <span>{APP_CONFIG.name}</span>
                </div>
                <div className={styles.topActions}>
                    <button
                        type="button"
                        className={`${styles.bellBtn} ${isNotificationsOpen ? styles.bellBtnActive : ""}`}
                        onClick={() =>
                            onTabChange(
                                isNotificationsOpen ? "chats" : "notifications"
                            )
                        }
                        title="Notifications"
                        aria-label={
                            unreadNotifications > 0
                                ? `Notifications (${unreadNotifications} unread)`
                                : "Notifications"
                        }
                        aria-pressed={isNotificationsOpen}
                    >
                        <i
                            className={
                                isNotificationsOpen
                                    ? "fa-solid fa-bell"
                                    : "fa-regular fa-bell"
                            }
                            aria-hidden="true"
                        />
                        {unreadNotifications > 0 && (
                            <span className={styles.bellBadge}>
                                {unreadNotifications > 9
                                    ? "9+"
                                    : unreadNotifications}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        className={styles.newChatBtn}
                        onClick={onOpenNewChat}
                        title="Start a new chat"
                        aria-label="Start a new chat"
                    >
                        <i className="fa-solid fa-plus" aria-hidden="true" />
                        <span>New chat</span>
                    </button>
                </div>
            </div>

            {isNotificationsOpen ? (
                <NotificationsPanel
                    notifications={notifications}
                    alertPrefs={alertPrefs}
                    notificationPermission={notificationPermission}
                    onToggleDesktopNotifications={onToggleDesktopNotifications}
                    onToggleSound={onToggleSound}
                    onBack={() => onTabChange("chats")}
                    onViewRequests={() => onTabChange("requests")}
                    onOpenChat={onSelectChat}
                    onDismiss={onDismissNotification}
                    onClearAll={onClearAllNotifications}
                />
            ) : (
                <>
                    {activeTab === "chats" && (
                        <div className={styles.searchWrap}>
                            <div className={styles.searchBox}>
                                <i
                                    className={`fa-solid fa-magnifying-glass ${styles.searchIcon}`}
                                    aria-hidden="true"
                                />
                                <input
                                    type="text"
                                    className={styles.searchInput}
                                    placeholder="Filter chats or @handles..."
                                    value={filterText}
                                    onChange={(e) =>
                                        setFilterText(e.target.value)
                                    }
                                    aria-label="Filter conversations"
                                />
                                {filterText && (
                                    <button
                                        type="button"
                                        className={styles.clearBtn}
                                        onClick={() => setFilterText("")}
                                        aria-label="Clear filter"
                                    >
                                        <i className="fa-solid fa-xmark" />
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    <div className={styles.tabsWrap}>
                        <div
                            className={styles.tabs}
                            role="tablist"
                            aria-label="Sidebar views"
                        >
                            <button
                                type="button"
                                role="tab"
                                aria-selected={activeTab === "chats"}
                                className={`${styles.tab} ${activeTab === "chats" ? styles.tabActive : ""}`}
                                onClick={() => onTabChange("chats")}
                            >
                                Chats
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={activeTab === "requests"}
                                className={`${styles.tab} ${activeTab === "requests" ? styles.tabActive : ""}`}
                                onClick={() => onTabChange("requests")}
                            >
                                <span>Requests</span>
                                {totalPending > 0 && (
                                    <span
                                        className={styles.badge}
                                        aria-label={`${totalPending} incoming requests`}
                                    >
                                        {totalPending}
                                    </span>
                                )}
                            </button>
                        </div>
                    </div>

                    {activeTab === "chats" ? (
                        <div className={styles.chatList}>
                            {showSelfChat &&
                                selfChat &&
                                renderChatRow(selfChat)}

                            {filteredDms.length > 0 ? (
                                <>
                                    <div className={styles.sectionLabel}>
                                        <span>Direct Messages</span>
                                        <span>{filteredDms.length}</span>
                                    </div>
                                    {filteredDms.map(renderChatRow)}
                                </>
                            ) : normalizedFilter ? (
                                !showSelfChat && (
                                    <p className={styles.noMatches}>
                                        No chats match &ldquo;
                                        {filterText.trim()}&rdquo;.
                                    </p>
                                )
                            ) : (
                                <div className={styles.dmHint}>
                                    <p className={styles.dmHintText}>
                                        Share{" "}
                                        <strong>@{currentUser.username}</strong>{" "}
                                        with a friend or look them up to start a
                                        cozy 1-on-1 chat.
                                    </p>
                                    <button
                                        type="button"
                                        className={styles.dmHintBtn}
                                        onClick={onOpenNewChat}
                                    >
                                        <i className="fa-solid fa-user-plus" />
                                        Find by @username
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <RequestsPanel
                            incoming={incomingRequests}
                            outgoing={outgoingRequests}
                            onAccept={onAcceptRequest}
                            onDecline={onDeclineRequest}
                            onCancel={onCancelRequest}
                            onOpenNewChat={onOpenNewChat}
                        />
                    )}
                </>
            )}

            <div className={styles.profileFooter}>
                <div className={styles.profileInfo}>
                    <div className={styles.avatarWrap}>
                        <Avatar
                            name={currentUser.displayName}
                            seed={currentUser.uid}
                            size="sm"
                        />
                        <span className={styles.statusDot} aria-hidden="true" />
                    </div>
                    <div className={styles.profileText}>
                        <div className={styles.profileName}>
                            {currentUser.displayName}
                        </div>
                        <button
                            type="button"
                            className={styles.copyHandleBtn}
                            onClick={onCopyHandle}
                            title="Copy your @username"
                        >
                            <span>@{currentUser.username}</span>
                            <i
                                className={`fa-regular fa-copy ${styles.copyHandleIcon}`}
                                aria-hidden="true"
                            />
                        </button>
                    </div>
                </div>
                <button
                    type="button"
                    className={styles.logoutBtn}
                    onClick={onRequestLogout}
                    title="Log out"
                    aria-label="Log out"
                >
                    <i
                        className="fa-solid fa-right-from-bracket"
                        aria-hidden="true"
                    />
                    <span>Log out</span>
                </button>
            </div>
        </aside>
    );
}
