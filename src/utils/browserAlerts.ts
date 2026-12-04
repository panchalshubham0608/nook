export interface AlertPreferences {
    desktopNotifications: boolean;
    soundEnabled: boolean;
}

const ALERT_PREFS_STORAGE_KEY = "nook_alert_prefs";

const DEFAULT_PREFS: AlertPreferences = {
    desktopNotifications: false,
    soundEnabled: true,
};

interface WindowWithWebkitAudio extends Window {
    webkitAudioContext?: typeof AudioContext;
}

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const AudioCtx =
        window.AudioContext ??
        (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!sharedAudioContext) {
        try {
            sharedAudioContext = new AudioCtx();
        } catch {
            return null;
        }
    }

    if (sharedAudioContext.state === "suspended") {
        void sharedAudioContext.resume().catch(() => {
            // Autoplay policy may keep AudioContext suspended until a user gesture.
        });
    }

    return sharedAudioContext;
}

/**
 * Plays a gentle synthesized Web Audio chime (no external audio files or CDN calls).
 */
export function playNotificationSound(kind: "message" | "event" = "message"): void {
    const ctx = getAudioContext();
    if (!ctx) return;

    try {
        const now = ctx.currentTime;
        const notes =
            kind === "event"
                ? [
                      { freq: 587.33, start: 0, duration: 0.14, gain: 0.065 }, // D5
                      { freq: 739.99, start: 0.075, duration: 0.16, gain: 0.07 }, // F#5
                      { freq: 880.0, start: 0.15, duration: 0.22, gain: 0.06 }, // A5
                  ]
                : [
                      { freq: 659.25, start: 0, duration: 0.14, gain: 0.075 }, // E5
                      { freq: 880.0, start: 0.085, duration: 0.2, gain: 0.07 }, // A5
                  ];

        for (const note of notes) {
            const osc = ctx.createOscillator();
            const gainNode = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(note.freq, now + note.start);

            gainNode.gain.setValueAtTime(0.0001, now + note.start);
            gainNode.gain.exponentialRampToValueAtTime(
                note.gain,
                now + note.start + 0.018
            );
            gainNode.gain.exponentialRampToValueAtTime(
                0.0001,
                now + note.start + note.duration
            );

            osc.connect(gainNode);
            gainNode.connect(ctx.destination);

            osc.start(now + note.start);
            osc.stop(now + note.start + note.duration + 0.02);
        }
    } catch {
        // Ignore audio synthesis failures gracefully.
    }
}

export type BrowserNotificationPermission =
    | NotificationPermission
    | "unsupported";

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
    if (typeof window === "undefined" || !("Notification" in window)) {
        return "unsupported";
    }
    return window.Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
    if (typeof window === "undefined" || !("Notification" in window)) {
        return "unsupported";
    }
    if (window.Notification.permission === "granted") {
        return "granted";
    }
    try {
        return await window.Notification.requestPermission();
    } catch {
        return window.Notification.permission;
    }
}

interface ShowBrowserNotificationOptions {
    title: string;
    body: string;
    tag?: string;
    silent?: boolean;
    onClick?: () => void;
}

export function showBrowserNotification({
    title,
    body,
    tag,
    silent = false,
    onClick,
}: ShowBrowserNotificationOptions): void {
    if (getBrowserNotificationPermission() !== "granted") return;

    try {
        const iconUrl = `${import.meta.env.BASE_URL}logo-192.png`;
        const notification = new window.Notification(title, {
            body,
            icon: iconUrl,
            badge: iconUrl,
            tag,
            silent,
        });

        notification.onclick = () => {
            window.focus();
            onClick?.();
            notification.close();
        };
    } catch {
        // Ignore browser notification creation errors gracefully.
    }
}

// Non-sensitive UI preference only (boolean toggles; no auth tokens or PII).
export function readAlertPreferences(): AlertPreferences {
    try {
        const raw = window.localStorage.getItem(ALERT_PREFS_STORAGE_KEY);
        if (!raw) return DEFAULT_PREFS;
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null) {
            return DEFAULT_PREFS;
        }
        const record = parsed as Record<string, unknown>;
        return {
            desktopNotifications:
                typeof record.desktopNotifications === "boolean"
                    ? record.desktopNotifications
                    : DEFAULT_PREFS.desktopNotifications,
            soundEnabled:
                typeof record.soundEnabled === "boolean"
                    ? record.soundEnabled
                    : DEFAULT_PREFS.soundEnabled,
        };
    } catch {
        return DEFAULT_PREFS;
    }
}

export function writeAlertPreferences(prefs: AlertPreferences): void {
    try {
        window.localStorage.setItem(
            ALERT_PREFS_STORAGE_KEY,
            JSON.stringify(prefs)
        );
    } catch {
        // Ignore storage errors (e.g. private browsing quota).
    }
}
