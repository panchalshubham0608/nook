import type { Timestamp } from "firebase/firestore";

export type MessageType = "text" | "file";

export interface MessageReply {
    messageId: string;
    senderId: string;
    text: string;
}

export interface MessageAttachment {
    provider: "firebase_storage";
    storagePath: string;
    name: string;
    mimeType: string;
    size: number;
}

export interface Message {
    id: string;
    type: MessageType;
    text: string;
    senderId: string;
    attachment?: MessageAttachment | null;
    replyTo?: MessageReply | null;
    createdAt?: Timestamp | null;
    expiresAt: Timestamp | null;
}
