import { useState } from "react";
import styles from "./NotificationsPanel.module.css";
import Avatar from "../../components/Avatar";
import SpinnerLoader from "../../components/SpinnerLoader";
import type { AppNotification, NotificationType } from "../../types/notification";
import type {
    AlertPreferences,
    BrowserNotificationPermission,
} from "../../utils/browserAlerts";
import { formatSidebarTime } from "../../utils/formatTime";

interface NotificationsPanelProps {
    notifications: AppNotification[];
    alertPrefs: AlertPreferences;
    notificationPermission: BrowserNotificationPermission;
    onToggleDesktopNotifications: () => Promise<void>;
    onToggleSound: () => void;
    onBack: () => void;
    onViewRequests: () => void;
    onOpenChat: (chatId: string) => void;
    onDismiss: (notificationId: string) => Promise<void>;
    onClearAll: () => Promise<void>;
}

function getTypeMeta(type: NotificationType): {
    icon: string;
    badgeClass: string;
    verb: string;
} {
    switch (type) {
        case "request_received":
            return {
                icon: "fa-solid fa-user-plus",
                badgeClass: styles.badgeReceived,
                verb: "sent you a chat request.",
            };
        case "request_accepted":
            return {
                icon: "fa-solid fa-user-check",
                badgeClass: styles.badgeAccepted,
                verb: "accepted your chat request.",
            };
        case "request_declined":
            return {
                icon: "fa-solid fa-user-xmark",
                badgeClass: styles.badgeDeclined,
                verb: "declined your chat request.",
            };
        case "request_cancelled":
            return {
                icon: "fa-solid fa-rotate-left",
                badgeClass: styles.badgeCancelled,
                verb: "cancelled their chat request.",
            };
    }
}

export default function NotificationsPanel({
    notifications,
    alertPrefs,
    notificationPermission,
    onToggleDesktopNotifications,
    onToggleSound,
    onBack,
    onViewRequests,
    onOpenChat,
    onDismiss,
    onClearAll,
}: NotificationsPanelProps) {
    const [dismissingId, setDismissingId] = useState<string | null>(null);
    const [clearingAll, setClearingAll] = useState(false);
    const [requestingPerm, setRequestingPerm] = useState(false);

    const handleDismiss = async (id: string) => {
        try {
            setDismissingId(id);
            await onDismiss(id);
        } finally {
            setDismissingId(null);
        }
    };

    const handleClearAll = async () => {
        try {
            setClearingAll(true);
            await onClearAll();
        } finally {
            setClearingAll(false);
        }
    };

    const handleDesktopToggle = async () => {
        try {
            setRequestingPerm(true);
            await onToggleDesktopNotifications();
        } finally {
            setRequestingPerm(false);
        }
    };

    const isUnsupported = notificationPermission === "unsupported";
    const isDenied = notificationPermission === "denied";
    const isDesktopActive =
        alertPrefs.desktopNotifications && notificationPermission === "granted";

    const desktopStatusText = isUnsupported
        ? "Not supported in this browser"
        : isDenied
          ? "Blocked in browser settings"
          : isDesktopActive
            ? "On while this tab is open"
            : "Pop up for new messages & requests";

    return (
        <div className={styles.panel} aria-label="Notifications">
            <div className={styles.panelHeader}>
                <div className={styles.headerLeft}>
                    <button
                        type="button"
                        className={styles.backBtn}
                        onClick={onBack}
                        aria-label="Back to chats"
                        title="Back to chats"
                    >
                        <i className="fa-solid fa-arrow-left" />
                    </button>
                    <span className={styles.heading}>Notifications</span>
                    {notifications.length > 0 && (
                        <span className={styles.countPill}>
                            {notifications.length}
                        </span>
                    )}
                </div>

                {notifications.length > 0 && (
                    <button
                        type="button"
                        className={styles.clearAllBtn}
                        onClick={() => void handleClearAll()}
                        disabled={clearingAll}
                    >
                        {clearingAll && (
                            <SpinnerLoader size={11} color="#dc2626" />
                        )}
                        Clear all
                    </button>
                )}
            </div>

            <div className={styles.prefsCard} aria-label="Alert preferences">
                <div className={styles.prefRow}>
                    <div className={styles.prefLeft}>
                        <span className={styles.prefIcon} aria-hidden="true">
                            <i className="fa-regular fa-bell" />
                        </span>
                        <div className={styles.prefMeta}>
                            <div className={styles.prefTitle}>
                                Browser notifications
                            </div>
                            <div
                                className={`${styles.prefDesc} ${isDenied ? styles.prefDescWarn : ""}`}
                                title={desktopStatusText}
                            >
                                {desktopStatusText}
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={isDesktopActive}
                        aria-label="Toggle browser notifications"
                        className={`${styles.switch} ${isDesktopActive ? styles.switchOn : ""}`}
                        onClick={() => void handleDesktopToggle()}
                        disabled={isUnsupported || isDenied || requestingPerm}
                    >
                        <span className={styles.switchThumb} />
                    </button>
                </div>

                <div className={styles.prefRow}>
                    <div className={styles.prefLeft}>
                        <span className={styles.prefIcon} aria-hidden="true">
                            <i
                                className={
                                    alertPrefs.soundEnabled
                                        ? "fa-solid fa-volume-high"
                                        : "fa-solid fa-volume-xmark"
                                }
                            />
                        </span>
                        <div className={styles.prefMeta}>
                            <div className={styles.prefTitle}>Sound chime</div>
                            <div className={styles.prefDesc}>
                                {alertPrefs.soundEnabled
                                    ? "Gentle chime on new activity"
                                    : "Muted"}
                            </div>
                        </div>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        aria-checked={alertPrefs.soundEnabled}
                        aria-label="Toggle notification sound"
                        className={`${styles.switch} ${alertPrefs.soundEnabled ? styles.switchOn : ""}`}
                        onClick={onToggleSound}
                    >
                        <span className={styles.switchThumb} />
                    </button>
                </div>
            </div>

            {notifications.length === 0 ? (
                <div className={styles.empty}>
                    <span className={styles.emptyIcon} aria-hidden="true">
                        <i className="fa-regular fa-bell" />
                    </span>
                    <p className={styles.emptyTitle}>You&apos;re all caught up</p>
                    <p className={styles.emptyText}>
                        Updates for incoming, accepted, declined, or cancelled
                        chat requests will appear here.
                    </p>
                </div>
            ) : (
                <div className={styles.list}>
                    {notifications.map((notif) => {
                        const meta = getTypeMeta(notif.type);
                        const isBusy =
                            clearingAll || dismissingId === notif.id;
                        const timeLabel = formatSidebarTime(notif.createdAt);

                        return (
                            <article
                                key={notif.id}
                                className={`${styles.card} ${!notif.read ? styles.cardUnread : ""}`}
                            >
                                <div className={styles.avatarWrap}>
                                    <Avatar
                                        name={notif.actorDisplayName}
                                        seed={notif.actorUid}
                                        size="sm"
                                    />
                                    <span
                                        className={`${styles.typeBadge} ${meta.badgeClass}`}
                                        aria-hidden="true"
                                    >
                                        <i className={meta.icon} />
                                    </span>
                                </div>

                                <div className={styles.content}>
                                    <p className={styles.message}>
                                        <span className={styles.actorName}>
                                            {notif.actorDisplayName}
                                        </span>{" "}
                                        <span className={styles.handle}>
                                            @{notif.actorUsername}
                                        </span>{" "}
                                        {meta.verb}
                                    </p>

                                    <div className={styles.metaRow}>
                                        {!notif.read && (
                                            <span
                                                className={styles.unreadDot}
                                                aria-label="Unread"
                                            />
                                        )}
                                        <span>{timeLabel || "Just now"}</span>
                                    </div>

                                    {notif.type === "request_received" && (
                                        <div className={styles.actionRow}>
                                            <button
                                                type="button"
                                                className={styles.actionBtn}
                                                onClick={onViewRequests}
                                            >
                                                View request
                                            </button>
                                        </div>
                                    )}

                                    {notif.type === "request_accepted" &&
                                        notif.chatId && (
                                            <div className={styles.actionRow}>
                                                <button
                                                    type="button"
                                                    className={styles.actionBtn}
                                                    onClick={() => {
                                                        if (notif.chatId) {
                                                            onOpenChat(
                                                                notif.chatId
                                                            );
                                                        }
                                                    }}
                                                >
                                                    Open chat
                                                </button>
                                            </div>
                                        )}
                                </div>

                                <button
                                    type="button"
                                    className={styles.dismissBtn}
                                    onClick={() => void handleDismiss(notif.id)}
                                    disabled={isBusy}
                                    title="Dismiss notification"
                                    aria-label="Dismiss notification"
                                >
                                    {dismissingId === notif.id ? (
                                        <SpinnerLoader
                                            size={12}
                                            color="#526760"
                                        />
                                    ) : (
                                        <i className="fa-solid fa-xmark" />
                                    )}
                                </button>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
