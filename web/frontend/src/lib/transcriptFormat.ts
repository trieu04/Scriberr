// Turns a raw transcript (segments + optional speakers) into something that
// reads like a conversation, and into export formats people paste elsewhere.

/** How the transcript page lays out text */
export type TranscriptMode = "conversation" | "expanded" | "compact";

export interface Segment {
    start: number;
    end: number;
    text: string;
    speaker?: string;
}

export interface TranscriptLike {
    text: string;
    segments?: Segment[];
}

export interface Turn {
    /** Original speaker label (e.g. SPEAKER_00), undefined when unknown */
    speaker?: string;
    start: number;
    end: number;
    /** Index into transcript.segments for each piece of the turn */
    segmentIndexes: number[];
}

const PARAGRAPH_GAP_SECONDS = 2;
const PARAGRAPH_MAX_CHARS = 600;

/**
 * Group segments into turns: a new turn starts when the speaker changes.
 * Without speakers, a new paragraph starts after a pause or when the
 * paragraph gets long, so the text is never one big block.
 */
export function buildTurns(segments: Segment[] = []): Turn[] {
    const turns: Turn[] = [];
    let chars = 0;
    segments.forEach((seg, i) => {
        const last = turns[turns.length - 1];
        const hasSpeakers = seg.speaker !== undefined || last?.speaker !== undefined;
        const sameSpeaker = last && last.speaker === seg.speaker;
        const pause = last ? seg.start - last.end : 0;
        const continues = last && (hasSpeakers
            ? sameSpeaker
            : pause < PARAGRAPH_GAP_SECONDS && chars < PARAGRAPH_MAX_CHARS);
        if (continues) {
            last.end = seg.end;
            last.segmentIndexes.push(i);
            chars += seg.text.length;
        } else {
            turns.push({ speaker: seg.speaker, start: seg.start, end: seg.end, segmentIndexes: [i] });
            chars = seg.text.length;
        }
    });
    return turns;
}

export function formatClock(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
    return `${h > 0 ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

function vttTime(seconds: number): string {
    const ms = Math.round(seconds * 1000);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const rest = ms % 1000;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(rest).padStart(3, "0")}`;
}

export function speakerName(speaker: string | undefined, mappings: Record<string, string>): string | undefined {
    if (!speaker) return undefined;
    return mappings[speaker] || speaker;
}

function turnText(turn: Turn, segments: Segment[]): string {
    return turn.segmentIndexes.map((i) => segments[i].text.trim()).join(" ").replace(/\s+/g, " ").trim();
}

/** Plain text grouped by speaker, for copying into chat or a doc. */
export function toConversationText(t: TranscriptLike, mappings: Record<string, string>, withTimes = true): string {
    if (!t.segments?.length) return t.text.trim();
    return buildTurns(t.segments)
        .map((turn) => {
            const who = speakerName(turn.speaker, mappings);
            const head = [withTimes ? `[${formatClock(turn.start)}]` : "", who ? `${who}:` : ""].filter(Boolean).join(" ");
            return `${head ? head + " " : ""}${turnText(turn, t.segments!)}`;
        })
        .join("\n\n");
}

/** Markdown with a title, optional summary and speaker turns. */
export function toMarkdown(
    t: TranscriptLike,
    title: string,
    mappings: Record<string, string>,
    summary?: string,
): string {
    const parts = [`# ${title}`];
    if (summary?.trim()) parts.push("## Summary", summary.trim());
    parts.push("## Transcript");
    if (!t.segments?.length) {
        parts.push(t.text.trim());
    } else {
        for (const turn of buildTurns(t.segments)) {
            const who = speakerName(turn.speaker, mappings);
            parts.push(`**${who ? `${who} ` : ""}[${formatClock(turn.start)}]**  \n${turnText(turn, t.segments)}`);
        }
    }
    return parts.join("\n\n") + "\n";
}

/** WebVTT captions, with speaker voice tags when speakers are known. */
export function toVTT(t: TranscriptLike, mappings: Record<string, string>): string {
    const lines = ["WEBVTT", ""];
    if (!t.segments?.length) {
        lines.push("00:00:00.000 --> 99:59:59.999", t.text.trim(), "");
    } else {
        t.segments.forEach((seg) => {
            const who = speakerName(seg.speaker, mappings);
            lines.push(`${vttTime(seg.start)} --> ${vttTime(seg.end)}`);
            lines.push(who ? `<v ${who.replace(/[<>]/g, "")}>${seg.text.trim()}` : seg.text.trim());
            lines.push("");
        });
    }
    return lines.join("\n");
}

/** Stable colour index for a speaker label */
export function speakerColorIndex(speaker: string | undefined, palette: number): number {
    if (!speaker) return 0;
    let h = 0;
    for (let i = 0; i < speaker.length; i++) h = (h * 31 + speaker.charCodeAt(i)) >>> 0;
    return h % palette;
}

const SPEAKER_COLORS = [
    "bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200",
    "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
    "bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200",
    "bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200",
    "bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200",
];

/** Tailwind classes for a speaker's avatar chip */
export function speakerColorClass(speaker: string | undefined): string {
    return SPEAKER_COLORS[speakerColorIndex(speaker, SPEAKER_COLORS.length)];
}
