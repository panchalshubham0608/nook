import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./EmojiPicker.module.css";
import SpinnerLoader from "./SpinnerLoader";

interface CompactEmojiRaw {
    unicode: string;
    label?: string;
    group?: number;
    order?: number;
    tags?: string[];
    emoticon?: string | string[];
}

interface EmojiEntry {
    unicode: string;
    label: string;
    group: number;
    order: number;
    searchText: string;
}

interface CategoryTab {
    id: number | "recent";
    label: string;
    icon: string;
}

const RECENT_STORAGE_KEY = "nook_recent_emojis";
const MAX_RECENT = 24;
const MAX_SEARCH_RESULTS = 160;
const COMPONENT_GROUP_ID = 2;

const CATEGORY_TABS: CategoryTab[] = [
    { id: "recent", label: "Recently used", icon: "fa-regular fa-clock" },
    { id: 0, label: "Smileys & Emotion", icon: "fa-regular fa-face-smile" },
    { id: 1, label: "People & Body", icon: "fa-regular fa-hand" },
    { id: 3, label: "Animals & Nature", icon: "fa-solid fa-paw" },
    { id: 4, label: "Food & Drink", icon: "fa-solid fa-mug-hot" },
    { id: 5, label: "Travel & Places", icon: "fa-solid fa-plane" },
    { id: 6, label: "Activities", icon: "fa-regular fa-futbol" },
    { id: 7, label: "Objects", icon: "fa-regular fa-lightbulb" },
    { id: 8, label: "Symbols", icon: "fa-solid fa-icons" },
    { id: 9, label: "Flags", icon: "fa-regular fa-flag" },
];

interface LoadedEmojiData {
    all: EmojiEntry[];
    byGroup: Map<number, EmojiEntry[]>;
    byUnicode: Map<string, EmojiEntry>;
}

let cachedEmojiData: LoadedEmojiData | null = null;
let loadPromise: Promise<LoadedEmojiData> | null = null;

function buildEmojiIndex(rawList: CompactEmojiRaw[]): LoadedEmojiData {
    const all: EmojiEntry[] = [];
    const byGroup = new Map<number, EmojiEntry[]>();
    const byUnicode = new Map<string, EmojiEntry>();

    for (const raw of rawList) {
        if (
            typeof raw.group !== "number" ||
            raw.group === COMPONENT_GROUP_ID ||
            !raw.unicode
        ) {
            continue;
        }

        const emoticons = Array.isArray(raw.emoticon)
            ? raw.emoticon.join(" ")
            : raw.emoticon ?? "";
        const tags = Array.isArray(raw.tags) ? raw.tags.join(" ") : "";

        const label = raw.label ?? "";
        const entry: EmojiEntry = {
            unicode: raw.unicode,
            label,
            group: raw.group,
            order: raw.order ?? Number.MAX_SAFE_INTEGER,
            searchText: `${label} ${tags} ${emoticons}`.toLowerCase(),
        };

        all.push(entry);
        byUnicode.set(entry.unicode, entry);

        const bucket = byGroup.get(entry.group);
        if (bucket) {
            bucket.push(entry);
        } else {
            byGroup.set(entry.group, [entry]);
        }
    }

    all.sort((a, b) => a.order - b.order);
    for (const bucket of byGroup.values()) {
        bucket.sort((a, b) => a.order - b.order);
    }

    return { all, byGroup, byUnicode };
}

function loadEmojiData(): Promise<LoadedEmojiData> {
    if (cachedEmojiData) return Promise.resolve(cachedEmojiData);
    if (!loadPromise) {
        loadPromise = import("emojibase-data/en/compact.json").then((mod) => {
            const raw = (mod.default ?? mod) as CompactEmojiRaw[];
            cachedEmojiData = buildEmojiIndex(raw);
            return cachedEmojiData;
        });
    }
    return loadPromise;
}

// Non-sensitive UI preference only (recent emoji glyphs; no auth tokens or PII).
function readRecentEmojis(): string[] {
    try {
        const stored = window.localStorage.getItem(RECENT_STORAGE_KEY);
        if (!stored) return [];
        const parsed: unknown = JSON.parse(stored);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter(
                (item): item is string =>
                    typeof item === "string" &&
                    item.length > 0 &&
                    item.length <= 32
            )
            .slice(0, MAX_RECENT);
    } catch {
        return [];
    }
}

function writeRecentEmojis(list: string[]): void {
    try {
        window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list));
    } catch {
        // Ignore storage errors (e.g. private browsing quota).
    }
}

interface EmojiPickerProps {
    onSelect: (emoji: string) => void;
}

export default function EmojiPicker({ onSelect }: EmojiPickerProps) {
    const [emojiData, setEmojiData] = useState<LoadedEmojiData | null>(
        () => cachedEmojiData
    );
    const [loadFailed, setLoadFailed] = useState(false);
    const [activeTab, setActiveTab] = useState<number | "recent">(0);
    const [search, setSearch] = useState("");
    const [recent, setRecent] = useState<string[]>(() => readRecentEmojis());
    const [hovered, setHovered] = useState<EmojiEntry | null>(null);
    const bodyRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (emojiData) return;
        let cancelled = false;

        loadEmojiData()
            .then((loaded) => {
                if (!cancelled) setEmojiData(loaded);
            })
            .catch(() => {
                if (!cancelled) setLoadFailed(true);
            });

        return () => {
            cancelled = true;
        };
    }, [emojiData]);

    const queryTokens = useMemo(
        () => search.trim().toLowerCase().split(/\s+/).filter(Boolean),
        [search]
    );
    const isSearching = queryTokens.length > 0;

    const searchResults = useMemo(() => {
        if (!emojiData || !isSearching) return [];
        const matches: EmojiEntry[] = [];
        for (const item of emojiData.all) {
            if (queryTokens.every((token) => item.searchText.includes(token))) {
                matches.push(item);
                if (matches.length >= MAX_SEARCH_RESULTS) break;
            }
        }
        return matches;
    }, [emojiData, isSearching, queryTokens]);

    const recentEntries = useMemo(() => {
        if (!emojiData) return [];
        return recent
            .map((glyph) => emojiData.byUnicode.get(glyph))
            .filter((entry): entry is EmojiEntry => Boolean(entry));
    }, [emojiData, recent]);

    const currentTabMeta = useMemo(
        () =>
            CATEGORY_TABS.find((tab) => tab.id === activeTab) ??
            CATEGORY_TABS[1],
        [activeTab]
    );

    const activeGroupItems = useMemo(() => {
        if (!emojiData || activeTab === "recent") return [];
        return emojiData.byGroup.get(activeTab) ?? [];
    }, [emojiData, activeTab]);

    const handlePick = (entry: EmojiEntry) => {
        onSelect(entry.unicode);
        setRecent((prev) => {
            const next = [
                entry.unicode,
                ...prev.filter((item) => item !== entry.unicode),
            ].slice(0, MAX_RECENT);
            writeRecentEmojis(next);
            return next;
        });
    };

    const handleClearRecent = () => {
        setRecent([]);
        writeRecentEmojis([]);
    };

    const handleSelectTab = (tabId: number | "recent") => {
        setActiveTab(tabId);
        if (bodyRef.current) {
            bodyRef.current.scrollTop = 0;
        }
    };

    const renderGrid = (items: EmojiEntry[]) => (
        <div className={styles.grid}>
            {items.map((item) => (
                <button
                    key={item.unicode}
                    type="button"
                    className={styles.emojiBtn}
                    onClick={() => handlePick(item)}
                    onMouseEnter={() => setHovered(item)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(item)}
                    onBlur={() => setHovered(null)}
                    title={item.label}
                    aria-label={item.label}
                >
                    {item.unicode}
                </button>
            ))}
        </div>
    );

    return (
        <div className={styles.card} role="dialog" aria-label="Emoji picker">
            <div className={styles.searchRow}>
                <div className={styles.searchBox}>
                    <i
                        className={`fa-solid fa-magnifying-glass ${styles.searchIcon}`}
                        aria-hidden="true"
                    />
                    <input
                        type="text"
                        className={styles.searchInput}
                        placeholder="Search all emojis..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        aria-label="Search emojis"
                        autoFocus
                    />
                    {search && (
                        <button
                            type="button"
                            className={styles.clearBtn}
                            onClick={() => setSearch("")}
                            aria-label="Clear emoji search"
                        >
                            <i className="fa-solid fa-xmark" />
                        </button>
                    )}
                </div>
            </div>

            {!isSearching && (
                <div
                    className={styles.tabs}
                    role="tablist"
                    aria-label="Emoji categories"
                >
                    {CATEGORY_TABS.map((tab) => {
                        const isActive = tab.id === activeTab;
                        return (
                            <button
                                key={String(tab.id)}
                                type="button"
                                role="tab"
                                aria-selected={isActive}
                                aria-label={tab.label}
                                title={tab.label}
                                className={`${styles.tabBtn} ${isActive ? styles.tabBtnActive : ""}`}
                                onClick={() => handleSelectTab(tab.id)}
                            >
                                <i className={tab.icon} aria-hidden="true" />
                            </button>
                        );
                    })}
                </div>
            )}

            <div className={styles.body} ref={bodyRef}>
                {loadFailed ? (
                    <div className={styles.centerState}>
                        <i
                            className="fa-solid fa-circle-exclamation"
                            aria-hidden="true"
                        />
                        <span>Could not load emojis.</span>
                    </div>
                ) : !emojiData ? (
                    <div className={styles.centerState}>
                        <SpinnerLoader size={22} color="#0d9488" />
                        <span>Loading emojis...</span>
                    </div>
                ) : isSearching ? (
                    searchResults.length > 0 ? (
                        <div className={styles.section}>
                            <div className={styles.categoryLabel}>
                                <span>
                                    Results ({searchResults.length}
                                    {searchResults.length === MAX_SEARCH_RESULTS
                                        ? "+"
                                        : ""}
                                    )
                                </span>
                            </div>
                            {renderGrid(searchResults)}
                        </div>
                    ) : (
                        <div className={styles.centerState}>
                            No emoji matches &ldquo;{search.trim()}&rdquo;
                        </div>
                    )
                ) : activeTab === "recent" ? (
                    recentEntries.length > 0 ? (
                        <div className={styles.section}>
                            <div className={styles.categoryLabel}>
                                <span>Recently used</span>
                                <button
                                    type="button"
                                    className={styles.clearRecentBtn}
                                    onClick={handleClearRecent}
                                >
                                    Clear
                                </button>
                            </div>
                            {renderGrid(recentEntries)}
                        </div>
                    ) : (
                        <div className={styles.centerState}>
                            <i
                                className="fa-regular fa-clock"
                                aria-hidden="true"
                            />
                            <span>Emojis you use will show up here.</span>
                        </div>
                    )
                ) : (
                    <>
                        {activeTab === 0 && recentEntries.length > 0 && (
                            <div className={styles.section}>
                                <div className={styles.categoryLabel}>
                                    <span>Recently used</span>
                                </div>
                                {renderGrid(recentEntries.slice(0, 8))}
                            </div>
                        )}
                        <div className={styles.section}>
                            <div className={styles.categoryLabel}>
                                <span>{currentTabMeta.label}</span>
                            </div>
                            {renderGrid(activeGroupItems)}
                        </div>
                    </>
                )}
            </div>

            <div className={styles.footer} aria-live="polite">
                {hovered ? (
                    <>
                        <span className={styles.previewGlyph}>
                            {hovered.unicode}
                        </span>
                        <span className={styles.previewLabel}>
                            {hovered.label}
                        </span>
                    </>
                ) : (
                    <span className={styles.footerHint}>
                        {emojiData ? "Pick an emoji" : "Loading..."}
                    </span>
                )}
            </div>
        </div>
    );
}
