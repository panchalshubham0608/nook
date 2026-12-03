import type { Timestamp } from "firebase/firestore";

export interface ParticipantProfile {
    username: string;
    displayName: string;
}

export interface UserProfile extends ParticipantProfile {
    uid: string;
    createdAt?: Timestamp;
    updatedAt?: Timestamp;
}
