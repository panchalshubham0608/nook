import { useEffect } from "react";
import styles from "./ConfirmDialog.module.css";

interface Props {
    open: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: "danger" | "primary";
    onConfirm: () => void;
    onCancel: () => void;
}

export default function ConfirmDialog({
    open,
    title,
    message,
    confirmText = "Delete",
    cancelText = "Cancel",
    variant = "danger",
    onConfirm,
    onCancel,
}: Props) {
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") onCancel();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [open, onCancel]);

    if (!open) return null;

    const isPrimary = variant === "primary";

    return (
        <div
            className={styles.overlay}
            onClick={(e) => {
                if (e.target === e.currentTarget) onCancel();
            }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-message"
        >
            <div className={styles.dialog}>
                <span
                    className={`${styles.iconBadge} ${isPrimary ? styles.iconPrimary : styles.iconDanger}`}
                    aria-hidden="true"
                >
                    <i
                        className={
                            isPrimary
                                ? "fa-solid fa-right-from-bracket"
                                : "fa-regular fa-trash-can"
                        }
                    />
                </span>
                <h3 id="confirm-dialog-title" className={styles.title}>
                    {title}
                </h3>
                <p id="confirm-dialog-message" className={styles.message}>
                    {message}
                </p>

                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.cancelBtn}
                        onClick={onCancel}
                    >
                        {cancelText}
                    </button>

                    <button
                        type="button"
                        className={`${styles.confirmBtn} ${isPrimary ? styles.confirmPrimary : styles.confirmDanger}`}
                        onClick={onConfirm}
                    >
                        {confirmText}
                    </button>
                </div>
            </div>
        </div>
    );
}