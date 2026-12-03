import { CHAT_LIMITS } from "../config/app";

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

export function getSelfChatId(uid: string): string {
    return `self_${uid}`;
}

export function getSortedParticipants(uidA: string, uidB: string): [string, string] {
    return uidA < uidB ? [uidA, uidB] : [uidB, uidA];
}

export function getPairId(uidA: string, uidB: string): string {
    const [first, second] = getSortedParticipants(uidA, uidB);
    return `${first}_${second}`;
}

export function getDmChatId(uidA: string, uidB: string): string {
    return `dm_${getPairId(uidA, uidB)}`;
}

export function normalizeUsername(input: string): string {
    return input.trim().replace(/^@+/, "").toLowerCase();
}

export function validateUsername(raw: string): { valid: boolean; normalized: string; error?: string } {
    const normalized = normalizeUsername(raw);

    if (normalized.length < CHAT_LIMITS.minUsernameLength) {
        return {
            valid: false,
            normalized,
            error: `Username must be at least ${CHAT_LIMITS.minUsernameLength} characters.`,
        };
    }

    if (normalized.length > CHAT_LIMITS.maxUsernameLength) {
        return {
            valid: false,
            normalized,
            error: `Username must be at most ${CHAT_LIMITS.maxUsernameLength} characters.`,
        };
    }

    if (!USERNAME_PATTERN.test(normalized)) {
        return {
            valid: false,
            normalized,
            error: "Use only lowercase letters, numbers, and underscores.",
        };
    }

    return { valid: true, normalized };
}

export function validateDisplayName(raw: string): { valid: boolean; trimmed: string; error?: string } {
    const trimmed = raw.trim();

    if (!trimmed) {
        return {
            valid: false,
            trimmed,
            error: "Display name is required.",
        };
    }

    if (trimmed.length > CHAT_LIMITS.maxDisplayNameLength) {
        return {
            valid: false,
            trimmed,
            error: `Display name must be at most ${CHAT_LIMITS.maxDisplayNameLength} characters.`,
        };
    }

    return { valid: true, trimmed };
}

function sanitizeToken(value: string): string {
    return value
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .replace(/_+/g, "_");
}

function clampHandle(raw: string): string {
    return sanitizeToken(raw)
        .slice(0, CHAT_LIMITS.maxUsernameLength)
        .replace(/_+$/g, "");
}

/**
 * Generates up to 4 valid, unique @username suggestions derived purely from
 * the user's display name (never reads email).
 */
export function generateUsernameSuggestions(displayName: string): string[] {
    const words = displayName
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);

    if (words.length === 0) return [];

    const first = words[0];
    const last = words.length > 1 ? words[words.length - 1] : "";

    const rawCandidates = last
        ? [
              `${first}_${last}`,
              `${first}${last}`,
              `${first}_${last[0]}`,
              `${first[0]}${last}`,
              first,
          ]
        : [first, `${first}_nook`, `hey_${first}`, `its_${first}`];

    const seen = new Set<string>();
    const results: string[] = [];

    for (const raw of rawCandidates) {
        const candidate = clampHandle(raw);
        if (!candidate || seen.has(candidate)) continue;
        if (!validateUsername(candidate).valid) continue;
        seen.add(candidate);
        results.push(candidate);
        if (results.length >= 4) break;
    }

    return results;
}

