import type { Timestamp } from "firebase/firestore";

function toDate(ts?: Timestamp | null): Date | null {
    if (!ts || typeof ts.toDate !== "function") return null;
    return ts.toDate();
}

function isSameCalendarDay(a: Date, b: Date): boolean {
    return (
        a.getFullYear() === b.getFullYear() &&
        a.getMonth() === b.getMonth() &&
        a.getDate() === b.getDate()
    );
}

export function getDateKey(ts?: Timestamp | null): string {
    const date = toDate(ts);
    if (!date) return "pending";
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function formatMessageTime(ts?: Timestamp | null): string {
    const date = toDate(ts);
    if (!date) return "";
    return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
    });
}

export function formatDateSeparator(ts?: Timestamp | null): string {
    const date = toDate(ts);
    if (!date) return "Sending...";

    const now = new Date();
    if (isSameCalendarDay(date, now)) return "Today";

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (isSameCalendarDay(date, yesterday)) return "Yesterday";

    const includeYear = date.getFullYear() !== now.getFullYear();
    return date.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        ...(includeYear ? { year: "numeric" } : {}),
    });
}

export function formatSidebarTime(ts?: Timestamp | null): string {
    const date = toDate(ts);
    if (!date) return "";

    const now = new Date();
    if (isSameCalendarDay(date, now)) {
        return formatMessageTime(ts);
    }

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (isSameCalendarDay(date, yesterday)) {
        return "Yesterday";
    }

    const includeYear = date.getFullYear() !== now.getFullYear();
    return date.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        ...(includeYear ? { year: "2-digit" } : {}),
    });
}

export function formatCopyTimestamp(ts?: Timestamp | null): string {
    const date = toDate(ts);
    if (!date) return "";
    return date.toLocaleString([], {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

export function getInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
