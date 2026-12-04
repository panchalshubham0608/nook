import styles from "./ChatHeader.module.css";
import Avatar from "../../components/Avatar";
import { MESSAGE_RETENTION_DAYS } from "../../config/app";

interface ChatHeaderProps {
    title: string;
    subtitle: string;
    avatarSeed: string;
    isSelf: boolean;
    onBack: () => void;
}

export default function ChatHeader({
    title,
    subtitle,
    avatarSeed,
    isSelf,
    onBack,
}: ChatHeaderProps) {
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