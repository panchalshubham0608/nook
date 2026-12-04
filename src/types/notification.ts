import type { Timestamp } from "firebase/firestore";

export type NotificationType =
    | "request_received"
    | "request_accepted"
    | "request_declined"
    | "request_cancelled";

export interface AppNotification {
    id: string;
    type: NotificationType;
    pairId: string;
    actorUid: string;
    actorUsername: string;
    actorDisplayName: string;
    chatId: string | null;
    read: boolean;
    createdAt?: Timestamp | null;
}
