import { memo, useEffect, useMemo, useRef } from "react";
import type { Segment } from "@/lib/transcriptFormat";
import { buildTurns, formatClock, speakerColorClass, speakerName } from "@/lib/transcriptFormat";
import { cn } from "@/lib/utils";

function initials(name: string): string {
    const parts = name.replace(/[_-]+/g, " ").trim().split(/\s+/);
    if (parts.length === 1) {
        const m = parts[0].match(/(\d+)$/);
        return m ? `S${Number(m[1]) + 1}` : parts[0].slice(0, 2).toUpperCase();
    }
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

interface ConversationViewProps {
    segments: Segment[];
    fallbackText: string;
    speakerMappings: Record<string, string>;
    currentTime: number;
    isPlaying: boolean;
    autoScrollEnabled: boolean;
    onSeek: (time: number) => void;
    /** Text to highlight; matches are numbered in reading order */
    query: string;
    /** Index of the match to focus and scroll to */
    activeMatch: number;
    onMatchCount: (count: number) => void;
}

function escapeRegExp(s: string) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const ConversationView = memo(function ConversationView({
    segments,
    fallbackText,
    speakerMappings,
    currentTime,
    isPlaying,
    autoScrollEnabled,
    onSeek,
    query,
    activeMatch,
    onMatchCount,
}: ConversationViewProps) {
    const turns = useMemo(() => buildTurns(segments), [segments]);
    const hasSpeakers = turns.some((t) => t.speaker);
    const containerRef = useRef<HTMLDivElement>(null);

    const activeTurn = useMemo(() => {
        if (!isPlaying && currentTime === 0) return -1;
        for (let i = turns.length - 1; i >= 0; i--) {
            if (turns[i].start <= currentTime) return currentTime <= turns[i].end + 1 ? i : -1;
        }
        return -1;
    }, [turns, currentTime, isPlaying]);

    // Build the text for each turn once, then split it around search matches.
    const pattern = useMemo(() => (query.trim() ? new RegExp(escapeRegExp(query.trim()), "gi") : null), [query]);
    const rendered = useMemo(() => {
        let counter = 0;
        const out = turns.map((turn) => {
            const text = turn.segmentIndexes.map((i) => segments[i].text.trim()).join(" ").replace(/\s+/g, " ");
            if (!pattern) return { text, parts: null as null | Array<string | { match: string; index: number }> };
            const parts: Array<string | { match: string; index: number }> = [];
            let last = 0;
            for (const m of text.matchAll(pattern)) {
                const at = m.index ?? 0;
                if (at > last) parts.push(text.slice(last, at));
                parts.push({ match: m[0], index: counter++ });
                last = at + m[0].length;
            }
            if (last < text.length) parts.push(text.slice(last));
            return { text, parts };
        });
        return { out, count: counter };
    }, [turns, segments, pattern]);

    useEffect(() => {
        onMatchCount(rendered.count);
    }, [rendered.count, onMatchCount]);

    // Scroll the focused search match into view
    useEffect(() => {
        if (!pattern || rendered.count === 0) return;
        const el = containerRef.current?.querySelector(`[data-match="${activeMatch}"]`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, [activeMatch, pattern, rendered.count]);

    // Follow playback
    useEffect(() => {
        if (!autoScrollEnabled || !isPlaying || activeTurn < 0 || pattern) return;
        const el = containerRef.current?.querySelector(`[data-turn="${activeTurn}"]`) as HTMLElement | null;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const vh = window.innerHeight;
        if (r.top < vh * 0.2 || r.bottom > vh * 0.85) el.scrollIntoView({ behavior: "smooth", block: "center" });
    }, [activeTurn, autoScrollEnabled, isPlaying, pattern]);

    if (turns.length === 0) {
        return <p className="text-base leading-relaxed whitespace-pre-wrap font-reading text-[var(--text-primary)]">{fallbackText}</p>;
    }

    return (
        <div ref={containerRef} className="space-y-1">
            {turns.map((turn, i) => {
                const name = speakerName(turn.speaker, speakerMappings);
                const prev = turns[i - 1];
                const showHeader = !hasSpeakers || !prev || prev.speaker !== turn.speaker;
                const { text, parts } = rendered.out[i];
                return (
                    <div
                        key={i}
                        data-turn={i}
                        className={cn(
                            "group grid grid-cols-[2.25rem_1fr] gap-3 rounded-xl px-2 py-2.5 transition-colors",
                            i === activeTurn ? "bg-[var(--brand-light)]" : "hover:bg-[var(--bg-main)]"
                        )}
                    >
                        <div className="pt-0.5">
                            {hasSpeakers && name && showHeader && (
                                <div
                                    className={cn("h-9 w-9 rounded-full flex items-center justify-center text-xs font-bold select-none", speakerColorClass(turn.speaker))}
                                    title={name}
                                >
                                    {initials(name)}
                                </div>
                            )}
                        </div>
                        <div className="min-w-0">
                            <div className="flex items-baseline gap-2 mb-0.5 select-none">
                                {hasSpeakers && name && (
                                    <span className="text-sm font-semibold text-[var(--text-primary)] truncate">{name}</span>
                                )}
                                <button
                                    type="button"
                                    onClick={() => onSeek(turn.start)}
                                    className="font-mono text-xs text-[var(--text-tertiary)] hover:text-[var(--brand-solid)] hover:underline"
                                    title="Play from here"
                                >
                                    {formatClock(turn.start)}
                                </button>
                            </div>
                            <p className="text-base leading-relaxed font-reading text-[var(--text-primary)] whitespace-pre-wrap break-words">
                                {parts
                                    ? parts.map((p, k) =>
                                        typeof p === "string" ? (
                                            <span key={k}>{p}</span>
                                        ) : (
                                            <mark
                                                key={k}
                                                data-match={p.index}
                                                className={cn(
                                                    "rounded px-0.5",
                                                    p.index === activeMatch
                                                        ? "bg-amber-300 text-black ring-2 ring-amber-400"
                                                        : "bg-amber-100 text-inherit dark:bg-amber-500/30"
                                                )}
                                            >
                                                {p.match}
                                            </mark>
                                        )
                                    )
                                    : text}
                            </p>
                        </div>
                    </div>
                );
            })}
        </div>
    );
});
