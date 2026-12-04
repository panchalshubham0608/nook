import {
    collection,
    deleteDoc,
    doc,
    limit,
    onSnapshot,
    orderBy,
    query,
    writeBatch,
    type Unsubscribe,
} from "firebase/firestore";

import { db } from "../../firebase/firestore";
import type { AppNotification } from "../../types/notification";

const MAX_NOTIFICATIONS = 50;

export const notificationService = {
    subscribeToNotifications(
        uid: string,
        callback: (notifications: AppNotification[]) => void,
        onError?: () => void
    ): Unsubscribe {
        const ref = collection(db, "users", uid, "notifications");
        const q = query(
            ref,
            orderBy("createdAt", "desc"),
            limit(MAX_NOTIFICATIONS)
        );

        return onSnapshot(
            q,
            (snapshot) => {
                const items: AppNotification[] = snapshot.docs.map((snap) => ({
                    id: snap.id,
                    ...(snap.data() as Omit<AppNotification, "id">),
                }));
                callback(items);
            },
            () => {
                onError?.();
            }
        );
    },

    async markAsRead(uid: string, notificationIds: string[]): Promise<void> {
        if (notificationIds.length === 0) return;

        const batch = writeBatch(db);
        for (const id of notificationIds) {
            batch.update(doc(db, "users", uid, "notifications", id), {
                read: true,
            });
        }
        await batch.commit();
    },

    async dismissNotification(
        uid: string,
        notificationId: string
    ): Promise<void> {
        await deleteDoc(doc(db, "users", uid, "notifications", notificationId));
    },

    async dismissAllNotifications(
        uid: string,
        notificationIds: string[]
    ): Promise<void> {
        if (notificationIds.length === 0) return;

        const batch = writeBatch(db);
        for (const id of notificationIds) {
            batch.delete(doc(db, "users", uid, "notifications", id));
        }
        await batch.commit();
    },
};
