import styles from "./Avatar.module.css";
import { getInitials } from "../utils/formatTime";

interface AvatarProps {
    name: string;
    seed?: string;
    isSelf?: boolean;
    size?: "sm" | "md" | "lg";
}

const TONE_CLASSES = [
    styles.tone0,
    styles.tone1,
    styles.tone2,
    styles.tone3,
    styles.tone4,
    styles.tone5,
];

function pickToneClass(seed: string): string {
    let hash = 0;
    for (let i = 0; i < seed.length; i += 1) {
        hash = (hash * 31 + seed.charCodeAt(i)) | 0;
    }
    return TONE_CLASSES[Math.abs(hash) % TONE_CLASSES.length];
}

export default function Avatar({
    name,
    seed = name,
    isSelf = false,
    size = "md",
}: AvatarProps) {
    if (isSelf) {
        return (
            <span
                className={`${styles.avatar} ${styles.self} ${styles[size]}`}
                aria-hidden="true"
            >
                <i className="fa-solid fa-bookmark" />
            </span>
        );
    }

    return (
        <span
            className={`${styles.avatar} ${pickToneClass(seed)} ${styles[size]}`}
            aria-hidden="true"
        >
            {getInitials(name)}
        </span>
    );
}
