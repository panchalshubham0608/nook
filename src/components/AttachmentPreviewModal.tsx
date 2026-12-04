import { useEffect, useState } from "react";
import styles from "./AttachmentPreviewModal.module.css";
import SpinnerLoader from "./SpinnerLoader";
import type { MessageAttachment } from "../types/message";
import { storageService } from "../services/firebase/storage.service";
import {
    formatFileSize,
    getAttachmentVisual,
    getSafePreviewKind,
    sanitizeAttachmentFilename,
} from "../utils/fileAttachments";

const MAX_INLINE_TEXT_BYTES = 512 * 1024;

interface AttachmentPreviewModalProps {
    attachment: MessageAttachment;
    fileUrl: string;
    onClose: () => void;
    onDownloadError?: (message: string) => void;
}

export default function AttachmentPreviewModal({
    attachment,
    fileUrl,
    onClose,
    onDownloadError,
}: AttachmentPreviewModalProps) {
    const safeName = sanitizeAttachmentFilename(attachment.name);
    const visual = getAttachmentVisual(attachment.mimeType, safeName);
    const previewKind = getSafePreviewKind(attachment.mimeType);
    const sizeLabel = formatFileSize(attachment.size);
    const canReadTextInline =
        previewKind === "text" && attachment.size <= MAX_INLINE_TEXT_BYTES;

    const [textState, setTextState] = useState<{
        path: string;
        content: string | null;
    } | null>(null);
    const [downloading, setDownloading] = useState(false);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [onClose]);

    useEffect(() => {
        if (!canReadTextInline) return;
        let cancelled = false;
        const targetPath = attachment.storagePath;

        void storageService.fetchTextPreview(attachment).then((content) => {
            if (!cancelled) {
                setTextState({ path: targetPath, content });
            }
        });

        return () => {
            cancelled = true;
        };
    }, [canReadTextInline, attachment]);

    const inlineTextContent =
        canReadTextInline && textState?.path === attachment.storagePath
            ? textState.content
            : null;
    const isTextLoading =
        canReadTextInline && textState?.path !== attachment.storagePath;

    const handleDownload = async () => {
        if (downloading) return;
        try {
            setDownloading(true);
            await storageService.downloadAttachmentToDevice(attachment);
        } catch {
            onDownloadError?.("Could not download this file. Please try again.");
        } finally {
            setDownloading(false);
        }
    };

    return (
        <div
            className={styles.overlay}
            role="dialog"
            aria-modal="true"
            aria-labelledby="attachment-preview-title"
            onClick={(e) => {
                if (e.target === e.currentTarget) {
                    onClose();
                }
            }}
        >
            <div
                className={`${styles.modal} ${previewKind === "pdf" || inlineTextContent !== null ? styles.modalWide : ""}`}
            >
                <div className={styles.header}>
                    <div className={styles.titleGroup}>
                        <span
                            className={`${styles.iconBadge} ${styles[`cat_${visual.category}`]}`}
                            aria-hidden="true"
                        >
                            <i className={visual.iconClass} />
                        </span>
                        <div className={styles.meta}>
                            <h3
                                id="attachment-preview-title"
                                className={styles.title}
                                title={safeName}
                            >
                                {safeName}
                            </h3>
                            <p className={styles.subtitle}>
                                {visual.badge} · {sizeLabel}
                            </p>
                        </div>
                    </div>

                    <button
                        type="button"
                        className={styles.closeBtn}
                        onClick={onClose}
                        aria-label="Close preview"
                        title="Close (Esc)"
                    >
                        <i className="fa-solid fa-xmark" aria-hidden="true" />
                    </button>
                </div>

                <div
                    className={`${styles.body} ${previewKind === "pdf" ? styles.bodyFlush : ""}`}
                >
                    {previewKind === "image" ? (
                        <img
                            src={fileUrl}
                            alt={safeName}
                            className={styles.imagePreview}
                        />
                    ) : previewKind === "video" ? (
                        <video
                            src={fileUrl}
                            controls
                            playsInline
                            className={styles.videoPreview}
                        />
                    ) : previewKind === "audio" ? (
                        <div className={styles.filePlaceholder}>
                            <span
                                className={`${styles.largeIcon} ${styles.cat_audio}`}
                                aria-hidden="true"
                            >
                                <i className={visual.iconClass} />
                            </span>
                            <audio
                                src={fileUrl}
                                controls
                                className={styles.audioPreview}
                            />
                        </div>
                    ) : previewKind === "pdf" ? (
                        <iframe
                            src={fileUrl}
                            title={safeName}
                            className={styles.pdfPreview}
                        />
                    ) : inlineTextContent !== null ? (
                        <pre className={styles.textPreview}>
                            {inlineTextContent}
                        </pre>
                    ) : isTextLoading ? (
                        <div className={styles.filePlaceholder}>
                            <SpinnerLoader size={22} color="#0d9488" />
                            <p className={styles.placeholderText}>
                                Loading preview...
                            </p>
                        </div>
                    ) : (
                        <div className={styles.filePlaceholder}>
                            <span
                                className={`${styles.largeIcon} ${styles[`cat_${visual.category}`]}`}
                                aria-hidden="true"
                            >
                                <i className={visual.iconClass} />
                            </span>
                            <span className={styles.typePill}>
                                {visual.badge} · {sizeLabel}
                            </span>
                            <p className={styles.placeholderText}>
                                Download this file to view it locally or open it
                                in a new tab.
                            </p>
                        </div>
                    )}
                </div>

                <div className={styles.footer}>
                    <a
                        href={fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={styles.secondaryBtn}
                    >
                        <i
                            className="fa-solid fa-arrow-up-right-from-square"
                            aria-hidden="true"
                        />
                        Open in tab
                    </a>
                    <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => void handleDownload()}
                        disabled={downloading}
                    >
                        {downloading ? (
                            <SpinnerLoader size={14} color="#ffffff" />
                        ) : (
                            <i
                                className="fa-solid fa-download"
                                aria-hidden="true"
                            />
                        )}
                        {downloading ? "Downloading..." : "Download"}
                    </button>
                </div>
            </div>
        </div>
    );
}
