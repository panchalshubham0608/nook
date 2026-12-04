/**
 * Central app metadata and messaging configuration.
 * Rename the app here (plus index.html, vite.config.ts, and package.json).
 */
export const APP_CONFIG = {
    name: "Nook",
    shortName: "Nook",
    tagline: "Your quiet space for 1-on-1 chats & notes to self.",
    selfChatTitle: "Saved Messages",
    selfChatSubtitle: "Private notes across devices",
} as const;

/**
 * Message retention period in days.
 * - Set to `null` while retention is disabled (messages store `expiresAt: null`).
 * - Set to `30` (or any positive number) when ready to expire new messages:
 *   - On Firebase Spark (free) tier: expired messages are hidden in the UI and
 *     opportunistically purged in batches when a participant opens the chat.
 *   - On Firebase Blaze tier: enable a native Firestore TTL policy on collection
 *     group `messages`, field `expiresAt` for automatic server-side deletion.
 */
export const MESSAGE_RETENTION_DAYS: number | null = null;

export const CHAT_LIMITS = {
    pageSize: 30,
    maxMessageLength: 4000,
    previewMaxLength: 120,
    replyPreviewMaxLength: 160,
    maxAttachmentBytes: 25 * 1024 * 1024,
    maxAttachmentNameLength: 180,
    minUsernameLength: 3,
    maxUsernameLength: 20,
    maxDisplayNameLength: 40,
    expiredPurgeBatchSize: 50,
} as const;
