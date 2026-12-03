import {
    doc,
    getDoc,
    onSnapshot,
    runTransaction,
    serverTimestamp,
    type Unsubscribe,
} from "firebase/firestore";

import { db } from "../../firebase/firestore";
import type { UserProfile } from "../../types/user";
import {
    getSelfChatId,
    validateDisplayName,
    validateUsername,
} from "../../utils/chatIds";

export const userService = {
    async getUserProfile(uid: string): Promise<UserProfile | null> {
        const snap = await getDoc(doc(db, "users", uid));
        if (!snap.exists()) return null;
        return snap.data() as UserProfile;
    },

    subscribeToUserProfile(
        uid: string,
        callback: (profile: UserProfile | null) => void,
        onError?: () => void
    ): Unsubscribe {
        return onSnapshot(
            doc(db, "users", uid),
            (snap) => {
                callback(snap.exists() ? (snap.data() as UserProfile) : null);
            },
            () => {
                onError?.();
            }
        );
    },

    async isUsernameAvailable(rawUsername: string): Promise<boolean> {
        const { valid, normalized } = validateUsername(rawUsername);
        if (!valid) return false;

        const snap = await getDoc(doc(db, "usernames", normalized));
        return !snap.exists();
    },

    /**
     * Exact single-document lookup via usernames/{handle}.
     * Avoids listing/enumerating the users collection.
     */
    async lookupUserByUsername(rawUsername: string): Promise<UserProfile | null> {
        const { valid, normalized } = validateUsername(rawUsername);
        if (!valid) return null;

        const handleSnap = await getDoc(doc(db, "usernames", normalized));
        if (!handleSnap.exists()) return null;

        const uid = handleSnap.data()?.uid;
        if (typeof uid !== "string" || !uid) return null;

        return this.getUserProfile(uid);
    },

    /**
     * Atomically reserves usernames/{username}, creates users/{uid},
     * and provisions the user's pinned self-chat chats/self_{uid}.
     */
    async createUserProfileAndSelfChat(
        uid: string,
        rawUsername: string,
        rawDisplayName: string
    ): Promise<UserProfile> {
        const usernameResult = validateUsername(rawUsername);
        if (!usernameResult.valid) {
            throw new Error(usernameResult.error ?? "Invalid username.");
        }

        const displayNameResult = validateDisplayName(rawDisplayName);
        if (!displayNameResult.valid) {
            throw new Error(displayNameResult.error ?? "Invalid display name.");
        }

        const username = usernameResult.normalized;
        const displayName = displayNameResult.trimmed;

        const userRef = doc(db, "users", uid);
        const usernameRef = doc(db, "usernames", username);
        const selfChatRef = doc(db, "chats", getSelfChatId(uid));

        await runTransaction(db, async (tx) => {
            const [existingUser, existingUsername, existingSelfChat] =
                await Promise.all([
                    tx.get(userRef),
                    tx.get(usernameRef),
                    tx.get(selfChatRef),
                ]);

            if (existingUser.exists()) {
                throw new Error("Profile already exists for this account.");
            }

            if (existingUsername.exists()) {
                throw new Error("That @username is already taken. Try another one.");
            }

            tx.set(usernameRef, {
                uid,
                createdAt: serverTimestamp(),
            });

            tx.set(userRef, {
                uid,
                username,
                displayName,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });

            if (!existingSelfChat.exists()) {
                tx.set(selfChatRef, {
                    type: "self",
                    participants: [uid],
                    participantProfiles: {
                        [uid]: {
                            username,
                            displayName,
                        },
                    },
                    lastMessageText: null,
                    lastMessageSenderId: null,
                    lastMessageAt: null,
                    lastReadAt: {
                        [uid]: serverTimestamp(),
                    },
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp(),
                });
            }
        });

        return {
            uid,
            username,
            displayName,
        };
    },
};
