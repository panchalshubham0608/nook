import { CHAT_LIMITS } from "../config/app";
import type { MessageAttachment } from "../types/message";

export type AttachmentCategory =
    | "image"
    | "pdf"
    | "doc"
    | "sheet"
    | "slide"
    | "audio"
    | "video"
    | "archive"
    | "text"
    | "file";

export type InlinePreviewKind = "image" | "audio" | "video" | "pdf" | "text" | "none";

export interface AttachmentVisual {
    category: AttachmentCategory;
    iconClass: string;
    badge: string;
}

export interface ValidatedAttachmentFile {
    file: File;
    sanitizedName: string;
    mimeType: string;
    size: number;
}

/**
 * Strict allow-list of file extensions -> canonical lowercase MIME type.
 * Active web/executable formats (HTML, SVG, JS, binaries, scripts) are
 * intentionally excluded to prevent stored XSS and unsafe downloads.
 */
const ALLOWED_EXTENSION_TO_MIME: Record<string, string> = {
    // Safe raster images (no SVG)
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    heic: "image/heic",
    heif: "image/heif",
    // Documents
    pdf: "application/pdf",
    txt: "text/plain",
    csv: "text/csv",
    md: "text/markdown",
    json: "application/json",
    rtf: "application/rtf",
    doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    odt: "application/vnd.oasis.opendocument.text",
    ods: "application/vnd.oasis.opendocument.spreadsheet",
    odp: "application/vnd.oasis.opendocument.presentation",
    // Audio
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
    wav: "audio/wav",
    aac: "audio/aac",
    flac: "audio/flac",
    // Video
    mp4: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
    // Archives
    zip: "application/zip",
    "7z": "application/x-7z-compressed",
};

const ALLOWED_MIMES = new Set<string>([
    ...Object.values(ALLOWED_EXTENSION_TO_MIME),
    "audio/webm",
]);

const BLOCKED_MIMES = new Set<string>([
    "text/html",
    "application/xhtml+xml",
    "image/svg+xml",
    "text/javascript",
    "application/javascript",
    "application/x-javascript",
    "application/x-msdownload",
    "application/x-sh",
    "application/x-httpd-php",
]);

const INLINE_IMAGE_MIMES = new Set<string>([
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/avif",
]);

const INLINE_AUDIO_MIMES = new Set<string>([
    "audio/mpeg",
    "audio/mp4",
    "audio/ogg",
    "audio/wav",
    "audio/webm",
    "audio/aac",
    "audio/flac",
]);

const INLINE_VIDEO_MIMES = new Set<string>(["video/mp4", "video/webm"]);

export const ACCEPTED_ATTACHMENT_ATTR = Object.keys(ALLOWED_EXTENSION_TO_MIME)
    .map((ext) => `.${ext}`)
    .join(",");

function stripControlChars(input: string): string {
    let out = "";
    for (let i = 0; i < input.length; i += 1) {
        const code = input.charCodeAt(i);
        if (code >= 32 && code !== 127) {
            out += input[i];
        }
    }
    return out;
}

export function getFileExtension(name: string): string {
    const base = name.split(/[\\/]/).pop() ?? "";
    const lastDot = base.lastIndexOf(".");
    if (lastDot <= 0 || lastDot === base.length - 1) return "";
    return base.slice(lastDot + 1).toLowerCase();
}

export function sanitizeAttachmentFilename(rawName: string): string {
    const lastSegment = rawName.split(/[\\/]/).pop() ?? "";
    let cleaned = stripControlChars(lastSegment)
        .replace(/\.{2,}/g, ".")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^\.+/, "");

    if (!cleaned) {
        return "attachment";
    }

    const maxLen = CHAT_LIMITS.maxAttachmentNameLength;
    if (cleaned.length <= maxLen) {
        return cleaned;
    }

    const ext = getFileExtension(cleaned);
    if (ext && ext.length <= 12) {
        const stemBudget = Math.max(1, maxLen - ext.length - 1);
        const stem = cleaned.slice(0, cleaned.length - ext.length - 1);
        cleaned = `${stem.slice(0, stemBudget).trimEnd()}.${ext}`;
    } else {
        cleaned = cleaned.slice(0, maxLen).trimEnd();
    }

    return cleaned || "attachment";
}

export function isValidStoragePath(storagePath: string): boolean {
    if (storagePath.length === 0 || storagePath.length > 320) return false;
    const parts = storagePath.split("/");
    if (parts.length !== 4) return false;
    const [root, chatId, senderId, fileName] = parts;
    return (
        root === "chats" &&
        /^[a-zA-Z0-9_-]{3,128}$/.test(chatId) &&
        /^[a-zA-Z0-9_-]{3,128}$/.test(senderId) &&
        /^[a-f0-9-]{36}\.[a-z0-9]{1,8}$/.test(fileName)
    );
}

/**
 * Builds an RFC 5987 / ASCII-safe Content-Disposition header value without allowing
 * header injection via quotes, semicolons, backslashes, or control characters.
 */
export function buildSafeContentDisposition(
    disposition: "inline" | "attachment",
    sanitizedName: string
): string {
    const asciiFallback =
        sanitizedName
            .replace(/[^\x20-\x7e]/g, "_")
            .replace(/["\\;]/g, "_")
            .trim() || "attachment";
    const encodedUtf8 = encodeURIComponent(sanitizedName);
    return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`;
}

export function getSafeDownloadMimeType(mimeType: string): string {
    const normalized = mimeType.split(";")[0].trim().toLowerCase();
    if (ALLOWED_MIMES.has(normalized) && !BLOCKED_MIMES.has(normalized)) {
        return normalized;
    }
    return "application/octet-stream";
}

const INLINE_TEXT_MIMES = new Set<string>([
    "text/plain",
    "text/markdown",
    "text/csv",
    "application/json",
]);

export function getSafePreviewKind(mimeType: string): InlinePreviewKind {
    const normalized = mimeType.split(";")[0].trim().toLowerCase();
    if (INLINE_IMAGE_MIMES.has(normalized)) return "image";
    if (INLINE_AUDIO_MIMES.has(normalized)) return "audio";
    if (INLINE_VIDEO_MIMES.has(normalized)) return "video";
    if (normalized === "application/pdf") return "pdf";
    if (INLINE_TEXT_MIMES.has(normalized)) return "text";
    return "none";
}

export function formatFileSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatAttachmentSummary(
    attachment: Pick<MessageAttachment, "name">,
    caption?: string
): string {
    const trimmedCaption = caption?.replace(/\s+/g, " ").trim() ?? "";
    const safeName = sanitizeAttachmentFilename(attachment.name);
    return trimmedCaption ? `📎 ${safeName} · ${trimmedCaption}` : `📎 ${safeName}`;
}

export function getAttachmentVisual(
    mimeType: string,
    name: string
): AttachmentVisual {
    const normalized = mimeType.split(";")[0].trim().toLowerCase();
    const ext = getFileExtension(name);
    const shortExt = ext ? ext.slice(0, 5).toUpperCase() : "FILE";

    if (normalized.startsWith("image/")) {
        return {
            category: "image",
            iconClass: "fa-regular fa-file-image",
            badge: shortExt === "JPEG" ? "JPG" : shortExt,
        };
    }

    if (normalized === "application/pdf" || ext === "pdf") {
        return {
            category: "pdf",
            iconClass: "fa-regular fa-file-pdf",
            badge: "PDF",
        };
    }

    if (
        normalized === "application/msword" ||
        normalized.includes("wordprocessingml") ||
        normalized.includes("opendocument.text") ||
        normalized === "application/rtf"
    ) {
        return {
            category: "doc",
            iconClass: "fa-regular fa-file-word",
            badge: shortExt,
        };
    }

    if (
        normalized === "application/vnd.ms-excel" ||
        normalized.includes("spreadsheetml") ||
        normalized.includes("opendocument.spreadsheet") ||
        normalized === "text/csv"
    ) {
        return {
            category: "sheet",
            iconClass: "fa-regular fa-file-excel",
            badge: shortExt,
        };
    }

    if (
        normalized === "application/vnd.ms-powerpoint" ||
        normalized.includes("presentationml") ||
        normalized.includes("opendocument.presentation")
    ) {
        return {
            category: "slide",
            iconClass: "fa-regular fa-file-powerpoint",
            badge: shortExt,
        };
    }

    if (normalized.startsWith("audio/")) {
        return {
            category: "audio",
            iconClass: "fa-regular fa-file-audio",
            badge: shortExt,
        };
    }

    if (normalized.startsWith("video/")) {
        return {
            category: "video",
            iconClass: "fa-regular fa-file-video",
            badge: shortExt,
        };
    }

    if (
        normalized === "application/zip" ||
        normalized === "application/x-7z-compressed"
    ) {
        return {
            category: "archive",
            iconClass: "fa-regular fa-file-zipper",
            badge: shortExt,
        };
    }

    if (
        normalized === "text/plain" ||
        normalized === "text/markdown" ||
        normalized === "application/json"
    ) {
        return {
            category: "text",
            iconClass: "fa-regular fa-file-lines",
            badge: shortExt,
        };
    }

    return {
        category: "file",
        iconClass: "fa-regular fa-file",
        badge: shortExt,
    };
}

function startsWithBytes(bytes: Uint8Array, prefix: number[]): boolean {
    if (bytes.length < prefix.length) return false;
    for (let i = 0; i < prefix.length; i += 1) {
        if (bytes[i] !== prefix[i]) return false;
    }
    return true;
}

function matchesAsciiAt(
    bytes: Uint8Array,
    offset: number,
    expected: string
): boolean {
    if (bytes.length < offset + expected.length) return false;
    for (let i = 0; i < expected.length; i += 1) {
        if (bytes[offset + i] !== expected.charCodeAt(i)) return false;
    }
    return true;
}

function isZipContainer(bytes: Uint8Array): boolean {
    return (
        startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
        startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
        startsWithBytes(bytes, [0x50, 0x4b, 0x07, 0x08])
    );
}

function verifyMagicBytes(mimeType: string, bytes: Uint8Array): boolean {
    if (bytes.length === 0) return false;

    switch (mimeType) {
        case "image/png":
            return startsWithBytes(bytes, [
                0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
            ]);
        case "image/jpeg":
            return startsWithBytes(bytes, [0xff, 0xd8, 0xff]);
        case "image/gif":
            return (
                matchesAsciiAt(bytes, 0, "GIF87a") ||
                matchesAsciiAt(bytes, 0, "GIF89a")
            );
        case "image/webp":
            return (
                matchesAsciiAt(bytes, 0, "RIFF") &&
                matchesAsciiAt(bytes, 8, "WEBP")
            );
        case "image/avif":
        case "image/heic":
        case "image/heif":
        case "video/mp4":
        case "video/quicktime":
        case "audio/mp4":
            return matchesAsciiAt(bytes, 4, "ftyp");
        case "application/pdf":
            return matchesAsciiAt(bytes, 0, "%PDF-");
        case "application/zip":
        case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
        case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
        case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
        case "application/vnd.oasis.opendocument.text":
        case "application/vnd.oasis.opendocument.spreadsheet":
        case "application/vnd.oasis.opendocument.presentation":
            return isZipContainer(bytes);
        case "application/x-7z-compressed":
            return startsWithBytes(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
        case "application/msword":
        case "application/vnd.ms-excel":
        case "application/vnd.ms-powerpoint":
            return (
                startsWithBytes(bytes, [
                    0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
                ]) || matchesAsciiAt(bytes, 0, "{\\rtf")
            );
        case "application/rtf":
            return matchesAsciiAt(bytes, 0, "{\\rtf");
        case "audio/ogg":
            return matchesAsciiAt(bytes, 0, "OggS");
        case "audio/flac":
            return matchesAsciiAt(bytes, 0, "fLaC");
        case "audio/wav":
            return (
                matchesAsciiAt(bytes, 0, "RIFF") &&
                matchesAsciiAt(bytes, 8, "WAVE")
            );
        case "video/webm":
        case "audio/webm":
            return startsWithBytes(bytes, [0x1a, 0x45, 0xdf, 0xa3]);
        case "audio/mpeg":
            return (
                matchesAsciiAt(bytes, 0, "ID3") ||
                (bytes.length >= 2 &&
                    bytes[0] === 0xff &&
                    (bytes[1] & 0xe0) === 0xe0)
            );
        case "audio/aac":
            return (
                (bytes.length >= 2 &&
                    bytes[0] === 0xff &&
                    (bytes[1] & 0xf0) === 0xf0) ||
                matchesAsciiAt(bytes, 0, "ADIF") ||
                matchesAsciiAt(bytes, 0, "ID3")
            );
        case "text/plain":
        case "text/csv":
        case "text/markdown":
        case "application/json":
            return !bytes.includes(0);
        default:
            return true;
    }
}

/**
 * Validates size, filename, allow-listed extension/MIME, and file header magic bytes.
 *
 * TODO(security): Nook runs strictly client-side without a custom backend server, so
 * server-side antivirus scanning and Content Disarm & Reconstruction (CDR) for
 * PDFs/Office docs/ZIP archives cannot run before upload. Files are stored under
 * random UUID object keys in Firebase Storage (`chats/{chatId}/{senderId}/{uuid}.{ext}`),
 * access-controlled by `storage.rules` cross-service Firestore checks, and served with
 * explicit allow-listed Content-Type and safe Content-Disposition headers.
 */
export async function validateAttachmentFile(
    file: File
): Promise<
    | { ok: true; value: ValidatedAttachmentFile }
    | { ok: false; error: string }
> {
    if (file.size <= 0) {
        return { ok: false, error: "Cannot attach an empty file." };
    }

    if (file.size > CHAT_LIMITS.maxAttachmentBytes) {
        const limitMb = Math.round(
            CHAT_LIMITS.maxAttachmentBytes / (1024 * 1024)
        );
        return {
            ok: false,
            error: `Files must be ${limitMb} MB or smaller.`,
        };
    }

    const sanitizedName = sanitizeAttachmentFilename(file.name);
    const ext = getFileExtension(sanitizedName);
    const canonicalMime = ext ? ALLOWED_EXTENSION_TO_MIME[ext] : undefined;
    const reportedMime = file.type.split(";")[0].trim().toLowerCase();

    if (reportedMime && BLOCKED_MIMES.has(reportedMime)) {
        return {
            ok: false,
            error: "Executable, HTML, SVG, and script files aren't allowed for safety.",
        };
    }

    if (!canonicalMime) {
        return {
            ok: false,
            error: "Unsupported file type. Try images, PDFs, Office docs, text, audio, video, or ZIP files.",
        };
    }

    // Preserve audio/webm when the browser explicitly reports audio-only WebM.
    const effectiveMime =
        ext === "webm" && reportedMime === "audio/webm"
            ? "audio/webm"
            : canonicalMime;

    try {
        const headerBuffer = await file.slice(0, 64).arrayBuffer();
        const headerBytes = new Uint8Array(headerBuffer);
        if (!verifyMagicBytes(effectiveMime, headerBytes)) {
            return {
                ok: false,
                error: "This file's contents don't match its extension and couldn't be attached.",
            };
        }
    } catch {
        return {
            ok: false,
            error: "Could not read the selected file. Please try again.",
        };
    }

    return {
        ok: true,
        value: {
            file,
            sanitizedName,
            mimeType: effectiveMime,
            size: Math.trunc(file.size),
        },
    };
}
