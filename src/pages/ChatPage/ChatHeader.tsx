import { useEffect, useRef, useState } from "react";
import styles from "./ChatHeader.module.css";
import Avatar from "../../components/Avatar";
import { MESSAGE_RETENTION_DAYS } from "../../config/app";

interface ChatHeaderProps {
    title: string;
    subtitle: string;
    avatarSeed: string;
    isSelf: boolean;
    isArchived?: boolean;
    onBack: () => void;
    onToggleArchive?: () => void;
}

export default function ChatHeader({
    title,
    subtitle,
    avatarSeed,
    isSelf,
    isArchived = false,
    onBack,
    onToggleArchive,
}: ChatHeaderProps) {
    const [menuOpen, setMenuOpen] = useState(false);
    const menuAnchorRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!menuOpen) return;

        const handlePointerDown = (e: MouseEvent) => {
            if (
                menuAnchorRef.current &&
                !menuAnchorRef.current.contains(e.target as Node)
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

    return (
        <header className={styles.header}>
            <div className={styles.left}>
                <button
                    type="button"
                    className={`${styles.iconBtn} ${styles.backBtn} ${styles.mobileOnly}`}
                    onClick={onBack}
                    aria-label="Back to chats"
                >
                    <i className="fa-solid fa-arrow-left" />
                </button>
                <Avatar
                    name={title}
                    seed={avatarSeed}
                    isSelf={isSelf}
                    size="sm"
                />
                <div className={styles.meta}>
                    <div className={styles.title}>{title}</div>
                    <div className={styles.subtitle}>{subtitle}</div>
                </div>
            </div>

            <div className={styles.rightBadges}>
                {isSelf && (
                    <span
                        className={`${styles.infoPill} ${styles.hideSmall}`}
                        title="Only visible to your account"
                    >
                        <i className="fa-solid fa-lock" aria-hidden="true" />
                        Only you
                    </span>
                )}
                {!isSelf && isArchived && (
                    <span
                        className={`${styles.archivedPill} ${styles.hideSmall}`}
                        title="This conversation is archived and muted"
                    >
                        <i
                            className="fa-solid fa-box-archive"
                            aria-hidden="true"
                        />
                        Archived
                    </span>
                )}
                {MESSAGE_RETENTION_DAYS !== null &&
                    MESSAGE_RETENTION_DAYS > 0 && (
                        <span
                            className={styles.retentionBadge}
                            title={`New messages expire after ${MESSAGE_RETENTION_DAYS} days`}
                        >
                            <i
                                className="fa-regular fa-clock"
                                aria-hidden="true"
                            />
                            {MESSAGE_RETENTION_DAYS}d
                        </span>
                    )}
                {!isSelf && onToggleArchive && (
                    <div className={styles.menuAnchor} ref={menuAnchorRef}>
                        <button
                            type="button"
                            className={`${styles.iconBtn} ${menuOpen ? styles.iconBtnActive : ""}`}
                            onClick={() => setMenuOpen((prev) => !prev)}
                            aria-label="Conversation options"
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            title="More options"
                        >
                            <i
                                className="fa-solid fa-ellipsis-vertical"
                                aria-hidden="true"
                            />
                        </button>
                        {menuOpen && (
                            <div
                                className={styles.menuPopover}
                                role="menu"
                                aria-label="Conversation actions"
                            >
                                <button
                                    type="button"
                                    role="menuitem"
                                    className={styles.menuItem}
                                    onClick={() => {
                                        setMenuOpen(false);
                                        onToggleArchive();
                                    }}
                                >
                                    <i
                                        className={
                                            isArchived
                                                ? "fa-solid fa-box-open"
                                                : "fa-solid fa-box-archive"
                                        }
                                        aria-hidden="true"
                                    />
                                    <span>
                                        {isArchived
                                            ? "Unarchive chat"
                                            : "Archive chat"}
                                    </span>
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </header>
    );
}