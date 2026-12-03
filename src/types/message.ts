import type { Timestamp } from "firebase/firestore";

export type MessageType = "text";

export interface Message {
    id: string;
    type: MessageType;
    text: string;
    senderId: string;
    createdAt?: Timestamp | null;
    expiresAt: Timestamp | null;
}
