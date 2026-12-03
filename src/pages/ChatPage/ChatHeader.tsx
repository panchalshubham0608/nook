import styles from "./ChatHeader.module.css";
import Avatar from "../../components/Avatar";
import { MESSAGE_RETENTION_DAYS } from "../../config/app";

interface ChatHeaderProps {
    title: string;
    subtitle: string;
    avatarSeed: string;
    isSelf: boolean;
    selectionMode: boolean;
    selectedCount: number;
    canDeleteSelected: boolean;
    onBack: () => void;
    onExitSelection: () => void;
    onCopy: () => void;
    onDelete: () => void;
}

export default function ChatHeader({
    title,
    subtitle,
    avatarSeed,
    isSelf,
    selectionMode,
    selectedCount,
    canDeleteSelected,
    onBack,
    onExitSelection,
    onCopy,
    onDelete,
}: ChatHeaderProps) {
    if (selectionMode) {
        return (
            <header className={`${styles.header} ${styles.selectionHeader}`}>
                <div className={styles.left}>
                    <button
                        type="button"
                        className={styles.iconBtn}
                        onClick={onExitSelection}
                        aria-label="Cancel selection"
                        title="Cancel selection"
                    >
                        <i className="fa-solid fa-xmark" />
                    </button>
                    <span className={styles.selectionCount}>
                        {selectedCount} selected
                    </span>
                </div>

                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.actionPill}
                        onClick={onCopy}
                        aria-label="Copy selected messages"
                    >
                        <i className="fa-regular fa-copy" aria-hidden="true" />
                        <span className={styles.hideSmall}>Copy</span>
                    </button>
                    <button
                        type="button"
                        className={`${styles.actionPill} ${styles.dangerPill}`}
                        onClick={onDelete}
                        disabled={!canDeleteSelected}
                        aria-label={
                            canDeleteSelected
                                ? "Delete selected messages"
                                : "You can only delete your own messages"
                        }
                        title={
                            canDeleteSelected
                                ? "Delete"
                                : "You can only delete your own messages"
                        }
                    >
                        <i
                            className="fa-regular fa-trash-can"
                            aria-hidden="true"
                        />
                        <span className={styles.hideSmall}>Delete</span>
                    </button>
                </div>
            </header>
        );
    }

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
            </div>
        </header>
    );
}