import {
    collection,
    doc,
    getDoc,
    getDocs,
    limit,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    setDoc,
    startAfter,
    Timestamp,
    updateDoc,
    where,
    writeBatch,
    type QueryDocumentSnapshot,
    type Unsubscribe,
} from "firebase/firestore";

import { CHAT_LIMITS, MESSAGE_RETENTION_DAYS } from "../../config/app";
import { db } from "../../firebase/firestore";
import type { Chat } from "../../types/chat";
import type {
    Message,
    MessageAttachment,
    MessageReply,
} from "../../types/message";
import type { UserProfile } from "../../types/user";
import { getSelfChatId } from "../../utils/chatIds";
import { formatAttachmentSummary } from "../../utils/fileAttachments";
import { storageService } from "./storage.service";

const MS_PER_DAY = 86_400_000;

function computeExpiresAt(): Timestamp | null {
    if (MESSAGE_RETENTION_DAYS === null || MESSAGE_RETENTION_DAYS <= 0) {
        return null;
    }
    return Timestamp.fromMillis(Date.now() + MESSAGE_RETENTION_DAYS * MS_PER_DAY);
}

function isMessageExpired(msg: Message, nowMs: number): boolean {
    if (!msg.expiresAt || typeof msg.expiresAt.toMillis !== "function") {
        return false;
    }
    return msg.expiresAt.toMillis() <= nowMs;
}

function buildPreviewText(text: string): string {
    const singleLine = text.replace(/\s+/g, " ").trim();
    if (singleLine.length <= CHAT_LIMITS.previewMaxLength) {
        return singleLine;
    }
    return `${singleLine.slice(0, CHAT_LIMITS.previewMaxLength - 1)}…`;
}

function sortChats(chats: Chat[]): Chat[] {
    return [...chats].sort((a, b) => {
        if (a.type === "self" && b.type !== "self") return -1;
        if (b.type === "self" && a.type !== "self") return 1;

        const ta =
            a.lastMessageAt?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? 0;
        const tb =
            b.lastMessageAt?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
    });
}

export function isChatUnread(chat: Chat, currentUid: string): boolean {
    if (!chat.lastMessageAt || !chat.lastMessageSenderId) return false;
    if (chat.lastMessageSenderId === currentUid) return false;

    const lastRead = chat.lastReadAt?.[currentUid];
    if (!lastRead || typeof lastRead.toMillis !== "function") return true;

    return chat.lastMessageAt.toMillis() > lastRead.toMillis();
}

export function isChatArchived(chat: Chat, currentUid: string): boolean {
    if (chat.type !== "dm") return false;
    return chat.archivedBy?.[currentUid] === true;
}

export const chatService = {
    async ensureSelfChat(profile: UserProfile): Promise<string> {
        const selfChatId = getSelfChatId(profile.uid);
        const chatRef = doc(db, "chats", selfChatId);
        const snap = await getDoc(chatRef);

        if (!snap.exists()) {
            await setDoc(chatRef, {
                type: "self",
                participants: [profile.uid],
                participantProfiles: {
                    [profile.uid]: {
                        username: profile.username,
                        displayName: profile.displayName,
                    },
                },
                lastMessageText: null,
                lastMessageSenderId: null,
                lastMessageAt: null,
                lastReadAt: {
                    [profile.uid]: serverTimestamp(),
                },
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
        }

        return selfChatId;
    },

    subscribeToChats(
        uid: string,
        callback: (chats: Chat[]) => void,
        onError?: () => void
    ): Unsubscribe {
        const q = query(
            collection(db, "chats"),
            where("participants", "array-contains", uid)
        );

        return onSnapshot(
            q,
            (snapshot) => {
                const chats: Chat[] = snapshot.docs.map((snap) => ({
                    id: snap.id,
                    ...(snap.data() as Omit<Chat, "id">),
                }));
                callback(sortChats(chats));
            },
            () => {
                onError?.();
            }
        );
    },

    subscribeToMessages(
        chatId: string,
        callback: (
            messages: Message[],
            oldestDoc: QueryDocumentSnapshot | null,
            hasMore: boolean
        ) => void,
        onError?: () => void
    ): Unsubscribe {
        const messagesRef = collection(db, "chats", chatId, "messages");
        const q = query(
            messagesRef,
            orderBy("createdAt", "desc"),
            limit(CHAT_LIMITS.pageSize)
        );

        return onSnapshot(
            q,
            (snapshot) => {
                const nowMs = Date.now();
                const docs = snapshot.docs;
                const oldestDoc = docs[docs.length - 1] ?? null;
                const hasMore = docs.length === CHAT_LIMITS.pageSize;

                const messages: Message[] = docs
                    .map((snap) => ({
                        id: snap.id,
                        ...(snap.data() as Omit<Message, "id">),
                    }))
                    .filter((msg) => !isMessageExpired(msg, nowMs))
                    .reverse();

                callback(messages, oldestDoc, hasMore);
            },
            () => {
                onError?.();
            }
        );
    },

    async loadOlderMessages(
        chatId: string,
        cursor: QueryDocumentSnapshot
    ): Promise<{
        messages: Message[];
        oldestDoc: QueryDocumentSnapshot | null;
        hasMore: boolean;
    }> {
        const messagesRef = collection(db, "chats", chatId, "messages");
        const q = query(
            messagesRef,
            orderBy("createdAt", "desc"),
            startAfter(cursor),
            limit(CHAT_LIMITS.pageSize)
        );

        const snapshot = await getDocs(q);
        const nowMs = Date.now();
        const docs = snapshot.docs;
        const oldestDoc = docs[docs.length - 1] ?? null;
        const hasMore = docs.length === CHAT_LIMITS.pageSize;

        const messages: Message[] = docs
            .map((snap) => ({
                id: snap.id,
                ...(snap.data() as Omit<Message, "id">),
            }))
            .filter((msg) => !isMessageExpired(msg, nowMs))
            .reverse();

        return { messages, oldestDoc, hasMore };
    },

    async sendTextMessage(
        chatId: string,
        rawText: string,
        senderId: string,
        replyTo?: MessageReply | null
    ): Promise<void> {
        const text = rawText.trim();
        if (!text) return;

        if (text.length > CHAT_LIMITS.maxMessageLength) {
            throw new Error(
                `Message cannot exceed ${CHAT_LIMITS.maxMessageLength} characters.`
            );
        }

        const chatRef = doc(db, "chats", chatId);
        const messageRef = doc(collection(db, "chats", chatId, "messages"));

        const sanitizedReplyText = replyTo
            ? replyTo.text.replace(/\s+/g, " ").trim()
            : "";
        const replyPayload: MessageReply | undefined =
            replyTo && sanitizedReplyText
                ? {
                      messageId: replyTo.messageId,
                      senderId: replyTo.senderId,
                      text:
                          sanitizedReplyText.length <=
                          CHAT_LIMITS.replyPreviewMaxLength
                              ? sanitizedReplyText
                              : `${sanitizedReplyText.slice(0, CHAT_LIMITS.replyPreviewMaxLength - 1)}…`,
                  }
                : undefined;

        const batch = writeBatch(db);
        batch.set(messageRef, {
            type: "text",
            text,
            senderId,
            ...(replyPayload ? { replyTo: replyPayload } : {}),
            createdAt: serverTimestamp(),
            expiresAt: computeExpiresAt(),
        });
        batch.update(chatRef, {
            lastMessageText: buildPreviewText(text),
            lastMessageSenderId: senderId,
            lastMessageAt: serverTimestamp(),
            [`lastReadAt.${senderId}`]: serverTimestamp(),
            updatedAt: serverTimestamp(),
        });

        await batch.commit();
    },

    async sendFileMessage(
        chatId: string,
        senderId: string,
        attachment: MessageAttachment,
        rawCaption = "",
        replyTo?: MessageReply | null
    ): Promise<void> {
        const caption = rawCaption.trim();
        if (caption.length > CHAT_LIMITS.maxMessageLength) {
            throw new Error(
                `Message cannot exceed ${CHAT_LIMITS.maxMessageLength} characters.`
            );
        }

        const chatRef = doc(db, "chats", chatId);
        const messageRef = doc(collection(db, "chats", chatId, "messages"));

        const sanitizedReplyText = replyTo
            ? replyTo.text.replace(/\s+/g, " ").trim()
            : "";
        const replyPayload: MessageReply | undefined =
            replyTo && sanitizedReplyText
                ? {
                      messageId: replyTo.messageId,
                      senderId: replyTo.senderId,
                      text:
                          sanitizedReplyText.length <=
                          CHAT_LIMITS.replyPreviewMaxLength
                              ? sanitizedReplyText
                              : `${sanitizedReplyText.slice(0, CHAT_LIMITS.replyPreviewMaxLength - 1)}…`,
                  }
                : undefined;

        const preview = buildPreviewText(
            formatAttachmentSummary(attachment, caption)
        );

        const batch = writeBatch(db);
        batch.set(messageRef, {
            type: "file",
            text: caption,
            senderId,
            attachment: {
                provider: attachment.provider,
                storagePath: attachment.storagePath,
                name: attachment.name,
                mimeType: attachment.mimeType,
                size: Math.trunc(attachment.size),
            },
            ...(replyPayload ? { replyTo: replyPayload } : {}),
            createdAt: serverTimestamp(),
            expiresAt: computeExpiresAt(),
        });
        batch.update(chatRef, {
            lastMessageText: preview,
            lastMessageSenderId: senderId,
            lastMessageAt: serverTimestamp(),
            [`lastReadAt.${senderId}`]: serverTimestamp(),
            updatedAt: serverTimestamp(),
        });

        await batch.commit();
    },

    async markChatAsRead(chatId: string, uid: string): Promise<void> {
        await updateDoc(doc(db, "chats", chatId), {
            [`lastReadAt.${uid}`]: serverTimestamp(),
        });
    },

    async setChatArchived(
        chatId: string,
        uid: string,
        archived: boolean
    ): Promise<void> {
        await updateDoc(doc(db, "chats", chatId), {
            [`archivedBy.${uid}`]: archived,
        });
    },

    async deleteMessages(
        chatId: string,
        ids: string[],
        storagePaths: string[] = []
    ): Promise<void> {
        if (ids.length === 0) return;

        const messagesRef = collection(db, "chats", chatId, "messages");
        const batch = writeBatch(db);
        ids.forEach((id) => {
            batch.delete(doc(messagesRef, id));
        });
        await batch.commit();

        if (storagePaths.length > 0) {
            void Promise.allSettled(
                storagePaths.map((p) => storageService.deleteAttachmentQuietly(p))
            );
        }

        // Refresh sidebar preview from the latest remaining message.
        const latestQuery = query(
            messagesRef,
            orderBy("createdAt", "desc"),
            limit(1)
        );
        const latestSnap = await getDocs(latestQuery);
        const chatRef = doc(db, "chats", chatId);

        if (latestSnap.empty) {
            await updateDoc(chatRef, {
                lastMessageText: null,
                lastMessageSenderId: null,
                lastMessageAt: null,
                updatedAt: serverTimestamp(),
            });
            return;
        }

        const latest = latestSnap.docs[0].data() as Omit<Message, "id">;
        const latestPreview =
            latest.type === "file" && latest.attachment
                ? formatAttachmentSummary(latest.attachment, latest.text)
                : latest.text;

        await updateDoc(chatRef, {
            lastMessageText: buildPreviewText(latestPreview),
            lastMessageSenderId: latest.senderId,
            lastMessageAt: latest.createdAt ?? serverTimestamp(),
            updatedAt: serverTimestamp(),
        });
    },

    /**
     * Spark-tier opportunistic cleanup for expired messages.
     * No-op while MESSAGE_RETENTION_DAYS is null.
     * Range query on Timestamp ignores documents where expiresAt is null.
     */
    async purgeExpiredMessages(chatId: string): Promise<number> {
        if (MESSAGE_RETENTION_DAYS === null || MESSAGE_RETENTION_DAYS <= 0) {
            return 0;
        }

        const messagesRef = collection(db, "chats", chatId, "messages");
        const expiredQuery = query(
            messagesRef,
            where("expiresAt", "<=", Timestamp.now()),
            limit(CHAT_LIMITS.expiredPurgeBatchSize)
        );
        const snap = await getDocs(expiredQuery);
        if (snap.empty) return 0;

        const expiredStoragePaths: string[] = [];
        const batch = writeBatch(db);
        snap.docs.forEach((docSnap) => {
            const data = docSnap.data() as Partial<Message>;
            if (data.type === "file" && data.attachment?.storagePath) {
                expiredStoragePaths.push(data.attachment.storagePath);
            }
            batch.delete(docSnap.ref);
        });
        await batch.commit();

        if (expiredStoragePaths.length > 0) {
            void Promise.allSettled(
                expiredStoragePaths.map((p) =>
                    storageService.deleteAttachmentQuietly(p)
                )
            );
        }

        return snap.size;
    },
};
