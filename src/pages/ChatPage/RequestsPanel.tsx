import { useState } from "react";
import styles from "./RequestsPanel.module.css";
import Avatar from "../../components/Avatar";
import SpinnerLoader from "../../components/SpinnerLoader";
import type { ChatRequest } from "../../types/chat";
import { formatSidebarTime } from "../../utils/formatTime";

interface RequestsPanelProps {
    incoming: ChatRequest[];
    outgoing: ChatRequest[];
    onAccept: (request: ChatRequest) => Promise<void>;
    onDecline: (request: ChatRequest) => Promise<void>;
    onCancel: (request: ChatRequest) => Promise<void>;
    onOpenNewChat: () => void;
}

export default function RequestsPanel({
    incoming,
    outgoing,
    onAccept,
    onDecline,
    onCancel,
    onOpenNewChat,
}: RequestsPanelProps) {
    const [busyId, setBusyId] = useState<string | null>(null);

    const runAction = async (id: string, fn: () => Promise<void>) => {
        try {
            setBusyId(id);
            await fn();
        } finally {
            setBusyId(null);
        }
    };

    if (incoming.length === 0 && outgoing.length === 0) {
        return (
            <div className={styles.panel}>
                <div className={styles.empty}>
                    <span className={styles.emptyIcon} aria-hidden="true">
                        <i className="fa-regular fa-envelope-open" />
                    </span>
                    <p className={styles.emptyTitle}>No pending requests</p>
                    <p className={styles.emptyText}>
                        Incoming and sent chat requests will appear here.
                    </p>
                    <button
                        type="button"
                        className={styles.findBtn}
                        onClick={onOpenNewChat}
                    >
                        <i className="fa-solid fa-user-plus" />
                        Find by @username
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className={styles.panel}>
            {incoming.length > 0 && (
                <section className={styles.section} aria-label="Incoming requests">
                    <h3 className={styles.sectionTitle}>
                        Incoming ({incoming.length})
                    </h3>
                    {incoming.map((req) => {
                        const isBusy = busyId === req.id;
                        return (
                            <div key={req.id} className={styles.card}>
                                <div className={styles.row}>
                                    <Avatar
                                        name={req.fromDisplayName}
                                        seed={req.fromUid}
                                        size="sm"
                                    />
                                    <div className={styles.meta}>
                                        <div className={styles.topLine}>
                                            <span className={styles.name}>
                                                {req.fromDisplayName}
                                            </span>
                                            <span className={styles.time}>
                                                {formatSidebarTime(req.createdAt)}
                                            </span>
                                        </div>
                                        <div className={styles.handle}>
                                            @{req.fromUsername}
                                        </div>
                                    </div>
                                </div>
                                <div className={styles.actions}>
                                    <button
                                        type="button"
                                        className={styles.acceptBtn}
                                        disabled={isBusy}
                                        onClick={() =>
                                            void runAction(req.id, () =>
                                                onAccept(req)
                                            )
                                        }
                                    >
                                        {isBusy && <SpinnerLoader size={13} />}
                                        Accept
                                    </button>
                                    <button
                                        type="button"
                                        className={styles.declineBtn}
                                        disabled={isBusy}
                                        onClick={() =>
                                            void runAction(req.id, () =>
                                                onDecline(req)
                                            )
                                        }
                                    >
                                        Decline
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </section>
            )}

            {outgoing.length > 0 && (
                <section className={styles.section} aria-label="Sent requests">
                    <h3 className={styles.sectionTitle}>
                        Sent ({outgoing.length})
                    </h3>
                    {outgoing.map((req) => {
                        const isBusy = busyId === req.id;
                        return (
                            <div key={req.id} className={styles.card}>
                                <div className={styles.row}>
                                    <Avatar
                                        name={req.toDisplayName}
                                        seed={req.toUid}
                                        size="sm"
                                    />
                                    <div className={styles.meta}>
                                        <div className={styles.topLine}>
                                            <span className={styles.name}>
                                                {req.toDisplayName}
                                            </span>
                                            <span className={styles.time}>
                                                {formatSidebarTime(req.createdAt)}
                                            </span>
                                        </div>
                                        <div className={styles.handle}>
                                            @{req.toUsername} · Waiting for approval
                                        </div>
                                    </div>
                                </div>
                                <div className={styles.actions}>
                                    <button
                                        type="button"
                                        className={styles.cancelBtn}
                                        disabled={isBusy}
                                        onClick={() =>
                                            void runAction(req.id, () =>
                                                onCancel(req)
                                            )
                                        }
                                    >
                                        Cancel request
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </section>
            )}
        </div>
    );
}
