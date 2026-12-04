import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./ChatSidebar.module.css";
import Logo from "../../assets/logo.png";
import Avatar from "../../components/Avatar";
import RequestsPanel from "./RequestsPanel";
import NotificationsPanel from "./NotificationsPanel";
import { APP_CONFIG } from "../../config/app";
import type { Chat, ChatRequest } from "../../types/chat";
import type { AppNotification } from "../../types/notification";
import type { UserProfile } from "../../types/user";
import {
    isChatArchived,
    isChatUnread,
} from "../../services/firebase/chat.service";
import type {
    AlertPreferences,
    BrowserNotificationPermission,
} from "../../utils/browserAlerts";
import { formatSidebarTime } from "../../utils/formatTime";

export type SidebarTab = "chats" | "requests" | "notifications" | "archived";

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

function matchesChatFilter(
    chat: Chat,
    currentUid: string,
    normalizedFilter: string
): boolean {
    const peer = getPeerProfile(chat, currentUid);
    const nameMatch =
        peer?.displayName.toLowerCase().includes(normalizedFilter) ?? false;
    const handleMatch =
        peer?.username.toLowerCase().includes(normalizedFilter) ?? false;
    const previewMatch =
        chat.lastMessageText?.toLowerCase().includes(normalizedFilter) ?? false;
    return nameMatch || handleMatch || previewMatch;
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
    const [menuOpen, setMenuOpen] = useState(false);

    const footerMenuRef = useRef<HTMLDivElement>(null);

    const normalizedFilter = filterText.trim().toLowerCase().replace(/^@+/, "");

    useEffect(() => {
        if (!menuOpen) return;

        const handlePointerDown = (e: MouseEvent) => {
            if (
                footerMenuRef.current &&
                !footerMenuRef.current.contains(e.target as Node)
            ) {
                setMenuOpen(false);
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setMenuOpen(false);
            }
        };

        document.addEventListener("mousedown", handlePointerDown);
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handlePointerDown);
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [menuOpen]);

    const selfChat = chats.find((c) => c.type === "self");
    const dmChats = useMemo(
        () => chats.filter((c) => c.type === "dm"),
        [chats]
    );

    const activeDms = useMemo(
        () => dmChats.filter((c) => !isChatArchived(c, currentUser.uid)),
        [dmChats, currentUser.uid]
    );

    const archivedDms = useMemo(
        () => dmChats.filter((c) => isChatArchived(c, currentUser.uid)),
        [dmChats, currentUser.uid]
    );

    const archivedUnreadCount = useMemo(
        () =>
            archivedDms.filter((c) => isChatUnread(c, currentUser.uid)).length,
        [archivedDms, currentUser.uid]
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

    const filteredActiveDms = useMemo(() => {
        if (!normalizedFilter) return activeDms;
        return activeDms.filter((chat) =>
            matchesChatFilter(chat, currentUser.uid, normalizedFilter)
        );
    }, [activeDms, normalizedFilter, currentUser.uid]);

    const filteredArchivedDms = useMemo(() => {
        if (!normalizedFilter) return [];
        return archivedDms.filter((chat) =>
            matchesChatFilter(chat, currentUser.uid, normalizedFilter)
        );
    }, [archivedDms, normalizedFilter, currentUser.uid]);

    const totalPending = incomingRequests.length;
    const unreadNotifications = useMemo(
        () => notifications.filter((n) => !n.read).length,
        [notifications]
    );
    const isNotificationsOpen = activeTab === "notifications";
    const isArchivedOpen = activeTab === "archived";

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
            ) : isArchivedOpen ? (
                <div className={styles.archivedPanel}>
                    <div className={styles.panelHeader}>
                        <div className={styles.panelHeaderLeft}>
                            <button
                                type="button"
                                className={styles.panelBackBtn}
                                onClick={() => onTabChange("chats")}
                                aria-label="Back to chats"
                                title="Back to chats"
                            >
                                <i
                                    className="fa-solid fa-arrow-left"
                                    aria-hidden="true"
                                />
                            </button>
                            <h2 className={styles.panelHeading}>Archived</h2>
                            {archivedDms.length > 0 && (
                                <span className={styles.panelCountPill}>
                                    {archivedDms.length}
                                </span>
                            )}
                        </div>
                    </div>

                    {archivedDms.length > 0 ? (
                        <div className={styles.archivedList}>
                            <p className={styles.archivedNote}>
                                Archived chats stay muted and tucked away from
                                your main list. Open a chat and use{" "}
                                <strong>⋮</strong> to unarchive it.
                            </p>
                            {archivedDms.map(renderChatRow)}
                        </div>
                    ) : (
                        <div className={styles.archivedEmpty}>
                            <span
                                className={styles.archivedEmptyIcon}
                                aria-hidden="true"
                            >
                                <i className="fa-solid fa-box-archive" />
                            </span>
                            <p className={styles.archivedEmptyTitle}>
                                No archived chats
                            </p>
                            <p className={styles.archivedEmptyText}>
                                Open any direct message and tap{" "}
                                <strong>⋮</strong> in the top-right corner to
                                archive it and silence its alerts.
                            </p>
                        </div>
                    )}
                </div>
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

                            {!normalizedFilter && archivedDms.length > 0 && (
                                <button
                                    type="button"
                                    className={styles.archivedEntry}
                                    onClick={() => onTabChange("archived")}
                                    aria-label={
                                        archivedUnreadCount > 0
                                            ? `Open archived chats (${archivedDms.length} chats, ${archivedUnreadCount} unread)`
                                            : `Open archived chats (${archivedDms.length})`
                                    }
                                >
                                    <span className={styles.archivedEntryLeft}>
                                        <span
                                            className={styles.archivedEntryIcon}
                                            aria-hidden="true"
                                        >
                                            <i className="fa-solid fa-box-archive" />
                                        </span>
                                        <span
                                            className={
                                                styles.archivedEntryLabel
                                            }
                                        >
                                            Archived
                                        </span>
                                    </span>
                                    <span
                                        className={styles.archivedEntryRight}
                                    >
                                        <span
                                            className={`${styles.archivedEntryCount} ${archivedUnreadCount > 0 ? styles.archivedEntryCountUnread : ""}`}
                                        >
                                            {archivedDms.length}
                                        </span>
                                        <i
                                            className={`fa-solid fa-chevron-right ${styles.archivedEntryChevron}`}
                                            aria-hidden="true"
                                        />
                                    </span>
                                </button>
                            )}

                            {filteredActiveDms.length > 0 && (
                                <>
                                    <div className={styles.sectionLabel}>
                                        <span>Direct Messages</span>
                                        <span>{filteredActiveDms.length}</span>
                                    </div>
                                    {filteredActiveDms.map(renderChatRow)}
                                </>
                            )}

                            {filteredArchivedDms.length > 0 && (
                                <>
                                    <div className={styles.sectionLabel}>
                                        <span>Archived</span>
                                        <span>
                                            {filteredArchivedDms.length}
                                        </span>
                                    </div>
                                    {filteredArchivedDms.map(renderChatRow)}
                                </>
                            )}

                            {filteredActiveDms.length === 0 &&
                                filteredArchivedDms.length === 0 &&
                                (normalizedFilter ? (
                                    !showSelfChat && (
                                        <p className={styles.noMatches}>
                                            No chats match &ldquo;
                                            {filterText.trim()}&rdquo;.
                                        </p>
                                    )
                                ) : archivedDms.length > 0 ? (
                                    <div className={styles.dmHint}>
                                        <p className={styles.dmHintText}>
                                            Inbox zero — all your direct
                                            messages are tucked away in{" "}
                                            <strong>Archived</strong>.
                                        </p>
                                        <button
                                            type="button"
                                            className={styles.dmHintBtn}
                                            onClick={() =>
                                                onTabChange("archived")
                                            }
                                        >
                                            <i
                                                className="fa-solid fa-box-archive"
                                                aria-hidden="true"
                                            />
                                            View archived ({archivedDms.length})
                                        </button>
                                    </div>
                                ) : (
                                    <div className={styles.dmHint}>
                                        <p className={styles.dmHintText}>
                                            Share{" "}
                                            <strong>
                                                @{currentUser.username}
                                            </strong>{" "}
                                            with a friend or look them up to
                                            start a cozy 1-on-1 chat.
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
                                ))}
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

                <div className={styles.footerMenuAnchor} ref={footerMenuRef}>
                    {menuOpen && (
                        <div
                            className={styles.footerMenuPopover}
                            role="menu"
                            aria-label="Account and app menu"
                        >
                            {selfChat && (
                                <button
                                    type="button"
                                    role="menuitem"
                                    className={styles.footerMenuItem}
                                    onClick={() => {
                                        setMenuOpen(false);
                                        onSelectChat(selfChat.id);
                                    }}
                                >
                                    <i
                                        className="fa-regular fa-bookmark"
                                        aria-hidden="true"
                                    />
                                    <span className={styles.footerMenuLabel}>
                                        {APP_CONFIG.selfChatTitle}
                                    </span>
                                </button>
                            )}

                            <button
                                type="button"
                                role="menuitem"
                                className={styles.footerMenuItem}
                                onClick={() => {
                                    setMenuOpen(false);
                                    onTabChange("archived");
                                }}
                            >
                                <i
                                    className="fa-solid fa-box-archive"
                                    aria-hidden="true"
                                />
                                <span className={styles.footerMenuLabel}>
                                    Archived chats
                                </span>
                                {archivedDms.length > 0 && (
                                    <span
                                        className={`${styles.footerMenuPill} ${archivedUnreadCount > 0 ? styles.footerMenuPillAccent : ""}`}
                                    >
                                        {archivedDms.length}
                                    </span>
                                )}
                            </button>

                            <button
                                type="button"
                                role="menuitem"
                                className={styles.footerMenuItem}
                                onClick={() => {
                                    setMenuOpen(false);
                                    onTabChange("notifications");
                                }}
                            >
                                <i
                                    className="fa-regular fa-bell"
                                    aria-hidden="true"
                                />
                                <span className={styles.footerMenuLabel}>
                                    Notifications &amp; sound
                                </span>
                                {unreadNotifications > 0 && (
                                    <span
                                        className={`${styles.footerMenuPill} ${styles.footerMenuPillAccent}`}
                                    >
                                        {unreadNotifications > 9
                                            ? "9+"
                                            : unreadNotifications}
                                    </span>
                                )}
                            </button>

                            <button
                                type="button"
                                role="menuitem"
                                className={styles.footerMenuItem}
                                onClick={() => {
                                    setMenuOpen(false);
                                    onCopyHandle();
                                }}
                            >
                                <i
                                    className="fa-regular fa-copy"
                                    aria-hidden="true"
                                />
                                <span className={styles.footerMenuLabel}>
                                    Copy @{currentUser.username}
                                </span>
                            </button>

                            <div
                                className={styles.footerMenuDivider}
                                role="separator"
                            />

                            <button
                                type="button"
                                role="menuitem"
                                className={`${styles.footerMenuItem} ${styles.footerMenuItemDanger}`}
                                onClick={() => {
                                    setMenuOpen(false);
                                    onRequestLogout();
                                }}
                            >
                                <i
                                    className="fa-solid fa-right-from-bracket"
                                    aria-hidden="true"
                                />
                                <span className={styles.footerMenuLabel}>
                                    Log out
                                </span>
                            </button>
                        </div>
                    )}

                    <button
                        type="button"
                        className={`${styles.menuBtn} ${menuOpen || isArchivedOpen ? styles.menuBtnActive : ""}`}
                        onClick={() => setMenuOpen((prev) => !prev)}
                        title="Menu"
                        aria-label="Open menu"
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                    >
                        <i
                            className={
                                menuOpen
                                    ? "fa-solid fa-xmark"
                                    : "fa-solid fa-bars"
                            }
                            aria-hidden="true"
                        />
                    </button>
                </div>
            </div>
        </aside>
    );
}
