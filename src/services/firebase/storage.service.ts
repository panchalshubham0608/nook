import {
    deleteObject,
    getBlob,
    getDownloadURL,
    ref,
    uploadBytesResumable,
} from "firebase/storage";

import { storage } from "../../firebase/storage";
import type { MessageAttachment } from "../../types/message";
import {
    buildSafeContentDisposition,
    getFileExtension,
    getSafeDownloadMimeType,
    getSafePreviewKind,
    isValidStoragePath,
    sanitizeAttachmentFilename,
    type ValidatedAttachmentFile,
} from "../../utils/fileAttachments";

const MAX_INLINE_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_INLINE_VIDEO_BYTES = 15 * 1024 * 1024;
const MAX_INLINE_TEXT_BYTES = 512 * 1024;
const MAX_CACHED_URLS = 100;

export class StorageServiceError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "StorageServiceError";
    }
}

// Ephemeral in-memory URL cache (cleared & blob URLs revoked on logout).
// Long-lived download URLs are never persisted to Firestore or localStorage;
// Firestore only stores the canonical `storagePath`.
const urlCache = new Map<string, { url: string; isBlob: boolean }>();
const inflightUrlRequests = new Map<string, Promise<string>>();

function putCachedUrl(storagePath: string, url: string, isBlob: boolean): string {
    const existing = urlCache.get(storagePath);
    if (existing) {
        if (existing.url === url) return url;
        if (existing.isBlob) URL.revokeObjectURL(existing.url);
        urlCache.delete(storagePath);
    }

    if (urlCache.size >= MAX_CACHED_URLS) {
        const oldestKey = urlCache.keys().next().value;
        if (oldestKey) {
            const oldest = urlCache.get(oldestKey);
            if (oldest?.isBlob) URL.revokeObjectURL(oldest.url);
            urlCache.delete(oldestKey);
        }
    }

    urlCache.set(storagePath, { url, isBlob });
    return url;
}

function generateUuidV4(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID().toLowerCase();
    }
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
        ""
    );
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function mapStorageError(error: unknown, fallback: string): StorageServiceError {
    const code =
        typeof error === "object" && error !== null && "code" in error
            ? String((error as { code?: unknown }).code ?? "")
            : "";

    switch (code) {
        case "storage/unauthorized":
        case "storage/unauthenticated":
            return new StorageServiceError(
                "Permission denied by Firebase Storage. Publish storage.rules and verify you are signed in."
            );
        case "storage/quota-exceeded":
            return new StorageServiceError(
                "Firebase Storage quota has been exceeded. Delete older files or upgrade your plan."
            );
        case "storage/bucket-not-found":
        case "storage/project-not-found":
            return new StorageServiceError(
                "Firebase Storage bucket wasn't found. Check VITE_FIREBASE_STORAGE_BUCKET."
            );
        case "storage/object-not-found":
            return new StorageServiceError(
                "This file is no longer available in storage."
            );
        case "storage/canceled":
            return new StorageServiceError("File upload was cancelled.");
        case "storage/retry-limit-exceeded":
            return new StorageServiceError(
                "Upload timed out. Check your internet connection and try again."
            );
        default:
            return new StorageServiceError(fallback);
    }
}

export interface UploadStorageAttachmentOptions {
    chatId: string;
    senderId: string;
    validated: ValidatedAttachmentFile;
    onProgress?: (percent: number) => void;
}

export const storageService = {
    clearSession(): void {
        urlCache.forEach((entry) => {
            if (entry.isBlob) {
                URL.revokeObjectURL(entry.url);
            }
        });
        urlCache.clear();
        inflightUrlRequests.clear();
    },

    getCachedAttachmentUrl(storagePath: string): string | null {
        return urlCache.get(storagePath)?.url ?? null;
    },

    shouldAutoLoadInlinePreview(attachment: MessageAttachment): boolean {
        const kind = getSafePreviewKind(attachment.mimeType);
        if (kind === "image") return attachment.size <= MAX_INLINE_IMAGE_BYTES;
        if (kind === "video") return attachment.size <= MAX_INLINE_VIDEO_BYTES;
        return false;
    },

    /**
     * Uploads a validated file to `chats/{chatId}/{senderId}/{uuid}.{ext}` with a
     * random UUID object key, explicit allow-listed Content-Type, and safe
     * Content-Disposition header. Reports live upload progress.
     */
    async uploadAttachment({
        chatId,
        senderId,
        validated,
        onProgress,
    }: UploadStorageAttachmentOptions): Promise<MessageAttachment> {
        const ext = getFileExtension(validated.sanitizedName) || "bin";
        const safeExt = ext.replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
        const objectName = `${generateUuidV4()}.${safeExt}`;
        const storagePath = `chats/${chatId}/${senderId}/${objectName}`;

        if (!isValidStoragePath(storagePath)) {
            throw new StorageServiceError("Could not generate a valid storage path.");
        }

        const safeMime = getSafeDownloadMimeType(validated.mimeType);
        const previewKind = getSafePreviewKind(safeMime);
        const disposition =
            previewKind === "image" ||
            previewKind === "audio" ||
            previewKind === "video" ||
            previewKind === "pdf"
                ? "inline"
                : "attachment";

        const fileRef = ref(storage, storagePath);
        const task = uploadBytesResumable(fileRef, validated.file, {
            contentType: safeMime,
            cacheControl: "private, max-age=3600",
            contentDisposition: buildSafeContentDisposition(
                disposition,
                validated.sanitizedName
            ),
        });

        await new Promise<void>((resolve, reject) => {
            task.on(
                "state_changed",
                (snapshot) => {
                    if (!onProgress || snapshot.totalBytes <= 0) return;
                    const pct = Math.min(
                        99,
                        Math.max(
                            1,
                            Math.round(
                                (snapshot.bytesTransferred /
                                    snapshot.totalBytes) *
                                    100
                            )
                        )
                    );
                    onProgress(pct);
                },
                (err) => {
                    reject(
                        mapStorageError(
                            err,
                            "Failed to upload file to Firebase Storage."
                        )
                    );
                },
                () => {
                    onProgress?.(100);
                    resolve();
                }
            );
        });

        // Cache a local blob URL immediately so the sender sees inline previews
        // right away without an extra network round trip.
        if (validated.size <= MAX_INLINE_VIDEO_BYTES) {
            const localBlob = validated.file.slice(
                0,
                validated.file.size,
                safeMime
            );
            putCachedUrl(storagePath, URL.createObjectURL(localBlob), true);
        }

        return {
            provider: "firebase_storage",
            storagePath,
            name: validated.sanitizedName,
            mimeType: safeMime,
            size: validated.size,
        };
    },

    /**
     * Resolves an authenticated Firebase Storage URL via `getDownloadURL` (checked
     * against `storage.rules` using the caller's Firebase Auth JWT). Works without
     * custom GCS bucket CORS configuration for <img>, <video>, <audio>, and PDF <iframe>.
     */
    async getAttachmentUrl(storagePath: string): Promise<string> {
        if (!isValidStoragePath(storagePath)) {
            throw new StorageServiceError("Invalid attachment reference.");
        }

        const cached = urlCache.get(storagePath);
        if (cached) {
            return cached.url;
        }

        const inflight = inflightUrlRequests.get(storagePath);
        if (inflight) {
            return inflight;
        }

        const request = getDownloadURL(ref(storage, storagePath))
            .then((url) => putCachedUrl(storagePath, url, false))
            .catch((err: unknown) => {
                throw mapStorageError(
                    err,
                    "Could not load attachment from Firebase Storage."
                );
            })
            .finally(() => {
                inflightUrlRequests.delete(storagePath);
            });

        inflightUrlRequests.set(storagePath, request);
        return request;
    },

    /**
     * Reads small plain-text/Markdown/CSV/JSON files (<= 512 KB) for safe escaped
     * inline preview. Returns null gracefully if GCS CORS blocks XHR blob reads.
     */
    async fetchTextPreview(
        attachment: MessageAttachment
    ): Promise<string | null> {
        if (
            !isValidStoragePath(attachment.storagePath) ||
            getSafePreviewKind(attachment.mimeType) !== "text" ||
            attachment.size > MAX_INLINE_TEXT_BYTES
        ) {
            return null;
        }

        try {
            const cached = urlCache.get(attachment.storagePath);
            if (cached?.isBlob) {
                const res = await fetch(cached.url);
                return await res.text();
            }
            const blob = await getBlob(ref(storage, attachment.storagePath));
            return await blob.text();
        } catch {
            return null;
        }
    },

    /**
     * Downloads an attachment to the user's device. Uses a cached blob URL or
     * `getBlob()` to preserve the exact sanitized filename; if GCS bucket CORS isn't
     * configured yet, falls back to opening the authenticated download URL safely.
     */
    async downloadAttachmentToDevice(
        attachment: MessageAttachment
    ): Promise<void> {
        if (!isValidStoragePath(attachment.storagePath)) {
            throw new StorageServiceError("Invalid attachment reference.");
        }

        const safeName = sanitizeAttachmentFilename(attachment.name);
        const triggerAnchorDownload = (href: string) => {
            const link = document.createElement("a");
            link.href = href;
            link.download = safeName;
            link.rel = "noopener noreferrer";
            document.body.appendChild(link);
            link.click();
            link.remove();
        };

        const cached = urlCache.get(attachment.storagePath);
        if (cached?.isBlob) {
            triggerAnchorDownload(cached.url);
            return;
        }

        try {
            const rawBlob = await getBlob(ref(storage, attachment.storagePath));
            const safeMime = getSafeDownloadMimeType(attachment.mimeType);
            const safeBlob = new Blob([rawBlob], { type: safeMime });
            const tempUrl = URL.createObjectURL(safeBlob);
            triggerAnchorDownload(tempUrl);
            setTimeout(() => URL.revokeObjectURL(tempUrl), 10_000);
        } catch {
            // Fallback when default GCS bucket CORS rejects browser getBlob() XHR reads.
            const fallbackUrl = await this.getAttachmentUrl(
                attachment.storagePath
            );
            window.open(fallbackUrl, "_blank", "noopener,noreferrer");
        }
    },

    /**
     * Best-effort deletion of a Firebase Storage object (used on message deletion,
     * expired retention purge, and upload rollback if Firestore commit fails).
     */
    async deleteAttachmentQuietly(storagePath: string): Promise<void> {
        if (!isValidStoragePath(storagePath)) return;

        const cached = urlCache.get(storagePath);
        if (cached) {
            if (cached.isBlob) URL.revokeObjectURL(cached.url);
            urlCache.delete(storagePath);
        }

        try {
            await deleteObject(ref(storage, storagePath));
        } catch {
            // Ignore missing objects or permission failures during background cleanup.
        }
    },
};
