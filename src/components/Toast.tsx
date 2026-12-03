import styles from "./Toast.module.css";

export type ToastType = "info" | "success" | "error";

interface Props {
    message: string;
    type?: ToastType;
    visible: boolean;
}

const getStyles = (type: ToastType) => {
    if (type === "success") return styles.success;
    if (type === "error") return styles.error;
    return styles.info;
};

const getIconClass = (type: ToastType) => {
    if (type === "success") return "fa-solid fa-circle-check";
    if (type === "error") return "fa-solid fa-circle-exclamation";
    return "fa-solid fa-circle-info";
};

export default function Toast({ message, type = "info", visible }: Props) {
    if (!visible) return null;

    return (
        <div className={styles.toastContainer} role="status" aria-live="polite">
            <div className={`${styles.toast} ${getStyles(type)}`}>
                <i className={getIconClass(type)} aria-hidden="true" />
                <span>{message}</span>
            </div>
        </div>
    );
}