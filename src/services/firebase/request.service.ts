import {
    collection,
    deleteDoc,
    doc,
    getDoc,
    onSnapshot,
    query,
    serverTimestamp,
    where,
    writeBatch,
    type Unsubscribe,
} from "firebase/firestore";

import { db } from "../../firebase/firestore";
import type { ChatRequest } from "../../types/chat";
import type { NotificationType } from "../../types/notification";
import type { UserProfile } from "../../types/user";
import {
    getDmChatId,
    getPairId,
    getSortedParticipants,
} from "../../utils/chatIds";

function sortRequestsNewestFirst(requests: ChatRequest[]): ChatRequest[] {
    return [...requests].sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;
        const tb = b.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;
        return tb - ta;
    });
}

function buildNotificationPayload(
    type: NotificationType,
    pairId: string,
    actor: UserProfile,
    chatId: string | null = null
) {
    return {
        type,
        pairId,
        actorUid: actor.uid,
        actorUsername: actor.username,
        actorDisplayName: actor.displayName,
        chatId,
        read: false,
        createdAt: serverTimestamp(),
    };
}

export type RelationshipStatus =
    | { kind: "none" }
    | { kind: "chat_exists"; chatId: string }
    | { kind: "outgoing_pending"; request: ChatRequest }
    | { kind: "incoming_pending"; request: ChatRequest }
    | { kind: "declined_by_me"; request: ChatRequest }
    | { kind: "declined_by_them"; request: ChatRequest };

export const requestService = {
    subscribeToIncomingRequests(
        uid: string,
        callback: (requests: ChatRequest[]) => void,
        onError?: () => void
    ): Unsubscribe {
        const q = query(
            collection(db, "chatRequests"),
            where("toUid", "==", uid),
            where("status", "==", "pending")
        );

        return onSnapshot(
            q,
            (snapshot) => {
                const items: ChatRequest[] = snapshot.docs.map((snap) => ({
                    id: snap.id,
                    ...(snap.data() as Omit<ChatRequest, "id">),
                }));
                callback(sortRequestsNewestFirst(items));
            },
            () => {
                onError?.();
            }
        );
    },

    subscribeToOutgoingRequests(
        uid: string,
        callback: (requests: ChatRequest[]) => void,
        onError?: () => void
    ): Unsubscribe {
        const q = query(
            collection(db, "chatRequests"),
            where("fromUid", "==", uid),
            where("status", "==", "pending")
        );

        return onSnapshot(
            q,
            (snapshot) => {
                const items: ChatRequest[] = snapshot.docs.map((snap) => ({
                    id: snap.id,
                    ...(snap.data() as Omit<ChatRequest, "id">),
                }));
                callback(sortRequestsNewestFirst(items));
            },
            () => {
                onError?.();
            }
        );
    },

    async getRelationshipStatus(
        currentUid: string,
        targetUid: string
    ): Promise<RelationshipStatus> {
        const pairId = getPairId(currentUid, targetUid);
        const dmChatId = getDmChatId(currentUid, targetUid);

        const [chatSnap, reqSnap] = await Promise.all([
            getDoc(doc(db, "chats", dmChatId)),
            getDoc(doc(db, "chatRequests", pairId)),
        ]);

        if (chatSnap.exists()) {
            return { kind: "chat_exists", chatId: dmChatId };
        }

        if (!reqSnap.exists()) {
            return { kind: "none" };
        }

        const request: ChatRequest = {
            id: reqSnap.id,
            ...(reqSnap.data() as Omit<ChatRequest, "id">),
        };

        if (request.status === "pending") {
            return request.fromUid === currentUid
                ? { kind: "outgoing_pending", request }
                : { kind: "incoming_pending", request };
        }

        if (request.status === "declined") {
            return request.toUid === currentUid
                ? { kind: "declined_by_me", request }
                : { kind: "declined_by_them", request };
        }

        return { kind: "chat_exists", chatId: dmChatId };
    },

    /**
     * Atomically creates chatRequests/{pairId} and enqueues a `request_received`
     * notification in the recipient's inbox.
     */
    async sendChatRequest(
        currentUser: UserProfile,
        targetUser: UserProfile
    ): Promise<void> {
        if (currentUser.uid === targetUser.uid) {
            throw new Error("Use Saved Messages to chat with yourself.");
        }

        const pairId = getPairId(currentUser.uid, targetUser.uid);
        const reqRef = doc(db, "chatRequests", pairId);
        const existing = await getDoc(reqRef);

        if (existing.exists()) {
            const data = existing.data() as Omit<ChatRequest, "id">;
            if (data.status === "pending") {
                throw new Error(
                    data.fromUid === currentUser.uid
                        ? "Chat request already sent."
                        : "This user already sent you a request. Accept it from Requests."
                );
            }
            if (data.status === "accepted") {
                throw new Error("You are already connected with this user.");
            }
            if (data.status === "declined") {
                // Clear the previously declined doc so a fresh pending request and notification can be sent.
                await deleteDoc(reqRef);
            }
        }

        const participants = getSortedParticipants(
            currentUser.uid,
            targetUser.uid
        );
        const notifRef = doc(
            collection(db, "users", targetUser.uid, "notifications")
        );

        const batch = writeBatch(db);
        batch.set(reqRef, {
            participants,
            fromUid: currentUser.uid,
            toUid: targetUser.uid,
            fromUsername: currentUser.username,
            fromDisplayName: currentUser.displayName,
            toUsername: targetUser.username,
            toDisplayName: targetUser.displayName,
            status: "pending",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        });
        batch.set(
            notifRef,
            buildNotificationPayload("request_received", pairId, currentUser)
        );
        await batch.commit();
    },

    /**
     * Atomically marks the chat request as accepted, creates chats/dm_{pairId},
     * and notifies the original sender (`request_accepted`).
     */
    async acceptChatRequest(
        request: ChatRequest,
        currentUser: UserProfile
    ): Promise<string> {
        if (request.toUid !== currentUser.uid) {
            throw new Error("Only the recipient can accept this request.");
        }

        const pairId = getPairId(request.fromUid, request.toUid);
        const dmChatId = getDmChatId(request.fromUid, request.toUid);
        const participants = getSortedParticipants(request.fromUid, request.toUid);

        const reqRef = doc(db, "chatRequests", pairId);
        const chatRef = doc(db, "chats", dmChatId);
        const notifRef = doc(
            collection(db, "users", request.fromUid, "notifications")
        );

        const batch = writeBatch(db);
        batch.update(reqRef, {
            status: "accepted",
            updatedAt: serverTimestamp(),
        });
        batch.set(chatRef, {
            type: "dm",
            participants,
            participantProfiles: {
                [request.fromUid]: {
                    username: request.fromUsername,
                    displayName: request.fromDisplayName,
                },
                [request.toUid]: {
                    username: request.toUsername,
                    displayName: request.toDisplayName,
                },
            },
            lastMessageText: null,
            lastMessageSenderId: null,
            lastMessageAt: null,
            lastReadAt: {
                [currentUser.uid]: serverTimestamp(),
            },
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        });
        batch.set(
            notifRef,
            buildNotificationPayload(
                "request_accepted",
                pairId,
                currentUser,
                dmChatId
            )
        );

        await batch.commit();
        return dmChatId;
    },

    /**
     * Atomically marks the request as declined and notifies the sender (`request_declined`).
     */
    async declineChatRequest(
        request: ChatRequest,
        currentUser: UserProfile
    ): Promise<void> {
        if (request.toUid !== currentUser.uid) {
            throw new Error("Only the recipient can decline this request.");
        }

        const pairId = getPairId(request.fromUid, request.toUid);
        const reqRef = doc(db, "chatRequests", pairId);
        const notifRef = doc(
            collection(db, "users", request.fromUid, "notifications")
        );

        const batch = writeBatch(db);
        batch.update(reqRef, {
            status: "declined",
            updatedAt: serverTimestamp(),
        });
        batch.set(
            notifRef,
            buildNotificationPayload("request_declined", pairId, currentUser)
        );
        await batch.commit();
    },

    /**
     * Atomically cancels a pending outgoing request and notifies the recipient (`request_cancelled`).
     */
    async cancelChatRequest(
        request: ChatRequest,
        currentUser: UserProfile
    ): Promise<void> {
        if (request.fromUid !== currentUser.uid) {
            throw new Error("Only the sender can cancel this request.");
        }

        const pairId = getPairId(request.fromUid, request.toUid);
        const reqRef = doc(db, "chatRequests", pairId);
        const notifRef = doc(
            collection(db, "users", request.toUid, "notifications")
        );

        const batch = writeBatch(db);
        batch.delete(reqRef);
        batch.set(
            notifRef,
            buildNotificationPayload("request_cancelled", pairId, currentUser)
        );
        await batch.commit();
    },
};
