import type { Timestamp } from "firebase/firestore";

export type MessageType = "text";

export interface MessageReply {
    messageId: string;
    senderId: string;
    text: string;
}

export interface Message {
    id: string;
    type: MessageType;
    text: string;
    senderId: string;
    replyTo?: MessageReply | null;
    createdAt?: Timestamp | null;
    expiresAt: Timestamp | null;
}
