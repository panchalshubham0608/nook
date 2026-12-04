import type { Timestamp } from "firebase/firestore";
import type { ParticipantProfile } from "./user";

export type ChatType = "self" | "dm";

export interface Chat {
    id: string;
    type: ChatType;
    participants: string[];
    participantProfiles: Record<string, ParticipantProfile>;
    lastMessageText: string | null;
    lastMessageSenderId: string | null;
    lastMessageAt: Timestamp | null;
    lastReadAt: Record<string, Timestamp | undefined>;
    archivedBy?: Record<string, boolean | undefined>;
    createdAt?: Timestamp;
    updatedAt?: Timestamp;
}

export type ChatRequestStatus = "pending" | "accepted" | "declined";

export interface ChatRequest {
    id: string;
    participants: [string, string];
    fromUid: string;
    toUid: string;
    fromUsername: string;
    fromDisplayName: string;
    toUsername: string;
    toDisplayName: string;
    status: ChatRequestStatus;
    createdAt?: Timestamp;
    updatedAt?: Timestamp;
}
