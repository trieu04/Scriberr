import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Replace, RotateCcw, Save, Sparkles, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
    AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/components/ui/toast";
import type { Transcript } from "@/features/transcription/hooks/useAudioDetail";
import {
    useRevertTranscript, useSaveTranscript, useTranscriptCleanup, type SegmentEdit,
} from "@/features/transcription/hooks/useTranscriptEdit";
import { formatClock, speakerColorClass, speakerName } from "@/lib/transcriptFormat";
import { countMatches, replaceAll, wordDiff, type FindOptions } from "@/lib/textEdit";
import { cn } from "@/lib/utils";

interface TranscriptEditorProps {
    audioId: string;
    transcript: Transcript;
    speakerMappings: Record<string, string>;
    currentTime: number;
    onSeek: (time: number) => void;
    onClose: () => void;
}

const MAX_UNDO = 50;
const NEW_SPEAKER = "__new__";

function sameEdit(a: SegmentEdit, b: SegmentEdit) {
    return a.text.trim() === b.text.trim() && (a.speaker || "") === (b.speaker || "");
}

/**
 * Edit mode for a finished transcript. Click a line to fix its words, change
 * who said it, find and replace across the whole file, or ask the configured
 * AI model for punctuation and spelling fixes to accept one by one. Nothing
 * is saved until Save; the machine transcript is kept so it can be restored.
 */
export function TranscriptEditor({ audioId, transcript, speakerMappings, currentTime, onSeek, onClose }: TranscriptEditorProps) {
    const { toast } = useToast();
    const segments = useMemo(() => transcript.segments || [], [transcript.segments]);
    const base = useMemo<SegmentEdit[]>(() => segments.map((s) => ({ text: s.text.trim(), speaker: s.speaker })), [segments]);

    const [draft, setDraft] = useState<SegmentEdit[]>(base);
    const [history, setHistory] = useState<SegmentEdit[][]>([]);
    const [active, setActive] = useState<number | null>(null);
    const [activeText, setActiveText] = useState("");
    const [suggestions, setSuggestions] = useState<Map<number, string>>(new Map());

    const [findOpen, setFindOpen] = useState(false);
    const [find, setFind] = useState("");
    const [replacement, setReplacement] = useState("");
    const [findOpts, setFindOpts] = useState<FindOptions>({ matchCase: false, wholeWord: true });

    const [confirmDiscard, setConfirmDiscard] = useState(false);
    const [confirmRevert, setConfirmRevert] = useState(false);

    const save = useSaveTranscript(audioId);
    const revert = useRevertTranscript(audioId);
    const cleanup = useTranscriptCleanup(audioId);

    const findRef = useRef<HTMLInputElement>(null);

    const changed = useMemo(() => draft.map((d, i) => !sameEdit(d, base[i])), [draft, base]);
    const changedCount = changed.filter(Boolean).length;

    const speakers = useMemo(() => {
        const set = new Set<string>();
        for (const d of [...base, ...draft]) if (d.speaker) set.add(d.speaker);
        return Array.from(set).sort();
    }, [base, draft]);

    const commit = useCallback((next: SegmentEdit[]) => {
        setHistory((h) => [...h.slice(-(MAX_UNDO - 1)), draft]);
        setDraft(next);
    }, [draft]);

    const undo = useCallback(() => {
        if (history.length === 0) return;
        setDraft(history[history.length - 1]);
        setHistory(history.slice(0, -1));
        setActive(null);
    }, [history]);

    const openRow = (i: number) => {
        setActive(i);
        setActiveText(draft[i].text);
    };

    const closeRow = (keep: boolean) => {
        if (active === null) return;
        const text = activeText.replace(/\s+/g, " ").trim();
        if (keep && text !== draft[active].text) {
            const next = draft.slice();
            next[active] = { ...next[active], text };
            commit(next);
        }
        setActive(null);
    };

    const setSpeaker = (i: number, value: string) => {
        let speaker = value;
        if (value === NEW_SPEAKER) {
            const used = new Set(speakers);
            let n = speakers.length;
            while (used.has(`SPEAKER_${String(n).padStart(2, "0")}`)) n++;
            speaker = `SPEAKER_${String(n).padStart(2, "0")}`;
        }
        if ((draft[i].speaker || "") === speaker) return;
        const next = draft.slice();
        next[i] = { ...next[i], speaker: speaker || undefined };
        commit(next);
    };

    // Find and replace
    const texts = useMemo(() => draft.map((d) => d.text), [draft]);
    const matchCount = useMemo(() => (findOpen ? countMatches(texts, find, findOpts) : 0), [findOpen, texts, find, findOpts]);
    const handleReplaceAll = () => {
        if (matchCount === 0) return;
        commit(draft.map((d) => ({ ...d, text: replaceAll(d.text, find, replacement, findOpts) })));
        toast({ title: `Replaced ${matchCount} ${matchCount === 1 ? "match" : "matches"}`, description: "Undo brings them back." });
    };

    // AI cleanup
    const runCleanup = async () => {
        try {
            const res = await cleanup.mutateAsync();
            const map = new Map<number, string>();
            let skipped = 0;
            for (const c of res.changes) {
                if (!draft[c.index]) continue;
                // Suggestions are made against the saved text; skip lines changed since
                if (draft[c.index].text.trim() !== c.before.trim()) { skipped++; continue; }
                map.set(c.index, c.after);
            }
            setSuggestions(map);
            const notes: string[] = [];
            if (skipped) notes.push(`${skipped} lines you changed were left alone.`);
            if (res.failed_batches) notes.push(`Part of the transcript got no answer from ${res.model}.`);
            toast({
                title: map.size ? `${map.size} suggestions to review` : "No changes suggested",
                description: notes.join(" ") || undefined,
            });
        } catch (e) {
            toast({ title: "AI cleanup didn't run", description: e instanceof Error ? e.message : undefined });
        }
    };

    const acceptSuggestion = (indexes: number[]) => {
        if (!indexes.length) return;
        const next = draft.slice();
        for (const i of indexes) {
            const s = suggestions.get(i);
            if (s !== undefined) next[i] = { ...next[i], text: s };
        }
        commit(next);
        setSuggestions((m) => {
            const n = new Map(m);
            indexes.forEach((i) => n.delete(i));
            return n;
        });
    };

    const rejectSuggestion = (i: number) => setSuggestions((m) => {
        const n = new Map(m);
        n.delete(i);
        return n;
    });

    const handleSave = async () => {
        try {
            await save.mutateAsync(draft);
            toast({ title: changedCount ? `Saved ${changedCount} changed ${changedCount === 1 ? "line" : "lines"}` : "No changes to save" });
            onClose();
        } catch (e) {
            toast({ title: "Couldn't save", description: e instanceof Error ? e.message : undefined });
        }
    };

    const handleCancel = () => {
        if (changedCount > 0) setConfirmDiscard(true);
        else onClose();
    };

    const handleRevert = async () => {
        try {
            await revert.mutateAsync();
            toast({ title: "Original transcript restored" });
            onClose();
        } catch (e) {
            toast({ title: "Couldn't restore", description: e instanceof Error ? e.message : undefined });
        }
    };

    // Keyboard: Ctrl/Cmd+S saves, Ctrl/Cmd+Z undoes outside a text box, Ctrl/Cmd+H opens replace
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const mod = e.metaKey || e.ctrlKey;
            if (!mod) return;
            const t = e.target as HTMLElement | null;
            const inField = !!t && ["INPUT", "TEXTAREA"].includes(t.tagName);
            if (e.key.toLowerCase() === "s") {
                e.preventDefault();
                if (!save.isPending) void handleSave();
            } else if (e.key.toLowerCase() === "z" && !e.shiftKey && !inField) {
                e.preventDefault();
                undo();
            } else if (e.key.toLowerCase() === "h") {
                e.preventDefault();
                setFindOpen(true);
                setTimeout(() => findRef.current?.focus(), 0);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    if (segments.length === 0) {
        return (
            <div className="rounded-[var(--radius-card)] border border-[var(--border-subtle)] p-4 text-sm text-[var(--text-secondary)]">
                This transcript has no timed lines, so it can't be edited line by line.
                <div className="mt-3"><Button size="sm" variant="outline" onClick={onClose}>Back</Button></div>
            </div>
        );
    }

    const activeSegment = segments.findIndex((s) => currentTime >= s.start && currentTime < s.end);

    return (
        <div className="space-y-3">
            {/* Edit bar */}
            <div className="sticky top-0 z-20 -mx-4 md:-mx-6 px-4 md:px-6 py-3 bg-[var(--bg-card)]/95 backdrop-blur border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-[var(--text-primary)] mr-1">
                    Editing
                    <span className="ml-2 text-xs font-normal text-[var(--text-tertiary)]">
                        {changedCount === 0 ? "no changes yet" : `${changedCount} changed ${changedCount === 1 ? "line" : "lines"}`}
                    </span>
                </span>
                <Button variant="outline" size="sm" className="rounded-full h-8 gap-1.5" onClick={undo} disabled={history.length === 0} title="Undo (Ctrl+Z)">
                    <Undo2 className="h-4 w-4" /> <span className="hidden sm:inline">Undo</span>
                </Button>
                <Button
                    variant={findOpen ? "secondary" : "outline"} size="sm" className="rounded-full h-8 gap-1.5"
                    onClick={() => { setFindOpen((v) => !v); setTimeout(() => findRef.current?.focus(), 0); }}
                    title="Find and replace (Ctrl+H)"
                >
                    <Replace className="h-4 w-4" /> <span className="hidden sm:inline">Find & replace</span>
                </Button>
                <Button variant="outline" size="sm" className="rounded-full h-8 gap-1.5" onClick={runCleanup} disabled={cleanup.isPending} title="Ask the AI model for punctuation, spelling and filler-word fixes">
                    {cleanup.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    <span className="hidden sm:inline">{cleanup.isPending ? "Checking…" : "AI cleanup"}</span>
                </Button>
                {transcript.edited && (
                    <Button variant="ghost" size="sm" className="rounded-full h-8 gap-1.5 text-[var(--text-secondary)]" onClick={() => setConfirmRevert(true)}>
                        <RotateCcw className="h-4 w-4" /> <span className="hidden sm:inline">Restore original</span>
                    </Button>
                )}
                <div className="flex-1" />
                <Button variant="ghost" size="sm" className="rounded-full h-8" onClick={handleCancel}>Cancel</Button>
                <Button size="sm" className="rounded-full h-8 gap-1.5" onClick={handleSave} disabled={save.isPending}>
                    {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
                </Button>
            </div>

            {findOpen && (
                <div className="rounded-[var(--radius-card)] border border-[var(--border-subtle)] bg-[var(--bg-main)] p-3 flex flex-wrap items-center gap-2">
                    <input
                        ref={findRef} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find"
                        aria-label="Find"
                        className="h-8 flex-1 min-w-[140px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 text-sm outline-none focus:border-[var(--brand-solid)]"
                    />
                    <input
                        value={replacement} onChange={(e) => setReplacement(e.target.value)} placeholder="Replace with"
                        aria-label="Replace with"
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleReplaceAll(); } }}
                        className="h-8 flex-1 min-w-[140px] rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 text-sm outline-none focus:border-[var(--brand-solid)]"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                        <Checkbox checked={findOpts.wholeWord} onCheckedChange={(v) => setFindOpts((o) => ({ ...o, wholeWord: v === true }))} /> Whole word
                    </label>
                    <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                        <Checkbox checked={findOpts.matchCase} onCheckedChange={(v) => setFindOpts((o) => ({ ...o, matchCase: v === true }))} /> Match case
                    </label>
                    <span className="text-xs tabular-nums text-[var(--text-tertiary)] w-20 text-right">
                        {find.trim() ? `${matchCount} ${matchCount === 1 ? "match" : "matches"}` : ""}
                    </span>
                    <Button size="sm" variant="outline" className="rounded-full h-8" onClick={handleReplaceAll} disabled={matchCount === 0}>Replace all</Button>
                    <p className="basis-full text-xs text-[var(--text-tertiary)]">
                        To fix a word in every future file, add it under the profile's "Fix words automatically".
                    </p>
                </div>
            )}

            {suggestions.size > 0 && (
                <div className="rounded-[var(--radius-card)] border border-[var(--brand-solid)]/40 bg-[var(--brand-light)] p-3 flex flex-wrap items-center gap-2 text-sm">
                    <Sparkles className="h-4 w-4 text-[var(--brand-solid)]" />
                    <span className="text-[var(--text-primary)]">{suggestions.size} suggested fixes are marked below.</span>
                    <div className="flex-1" />
                    <Button size="sm" variant="outline" className="rounded-full h-8" onClick={() => setSuggestions(new Map())}>Dismiss all</Button>
                    <Button size="sm" className="rounded-full h-8" onClick={() => acceptSuggestion(Array.from(suggestions.keys()))}>Accept all</Button>
                </div>
            )}

            <p className="text-xs text-[var(--text-tertiary)]">
                Click a line to fix it. Enter saves the line and moves to the next one, Esc leaves it as it was.
            </p>

            <ol className="divide-y divide-[var(--border-subtle)]">
                {segments.map((seg, i) => {
                    const d = draft[i];
                    const suggestion = suggestions.get(i);
                    const isActive = active === i;
                    return (
                        <li
                            key={i}
                            className={cn(
                                "group grid grid-cols-[auto_1fr] sm:grid-cols-[4.5rem_9rem_1fr] gap-x-3 gap-y-1 py-2.5 pl-2 border-l-2",
                                changed[i] ? "border-[var(--brand-solid)]" : "border-transparent",
                                activeSegment === i && "bg-[var(--bg-main)]"
                            )}
                        >
                            <button
                                type="button" onClick={() => onSeek(seg.start)}
                                className="text-xs tabular-nums text-[var(--text-tertiary)] hover:text-[var(--brand-solid)] text-left pt-1"
                                title="Play from here"
                            >
                                {formatClock(seg.start)}
                            </button>
                            <select
                                value={d.speaker || ""}
                                onChange={(e) => setSpeaker(i, e.target.value)}
                                aria-label={`Speaker for line ${i + 1}`}
                                className={cn("h-7 max-w-[9rem] rounded-full px-2 text-xs font-medium border-0 outline-none cursor-pointer", speakerColorClass(d.speaker))}
                            >
                                <option value="">No speaker</option>
                                {speakers.map((sp) => (
                                    <option key={sp} value={sp}>{speakerName(sp, speakerMappings)}</option>
                                ))}
                                <option value={NEW_SPEAKER}>+ New speaker</option>
                            </select>
                            <div className="col-span-2 sm:col-span-1 min-w-0">
                                {isActive ? (
                                    <textarea
                                        autoFocus
                                        value={activeText}
                                        onChange={(e) => setActiveText(e.target.value)}
                                        onBlur={() => closeRow(true)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" && !e.shiftKey) {
                                                e.preventDefault();
                                                closeRow(true);
                                                if (i + 1 < segments.length) setTimeout(() => openRow(i + 1), 0);
                                            } else if (e.key === "Escape") {
                                                e.preventDefault();
                                                closeRow(false);
                                            }
                                        }}
                                        rows={Math.max(2, Math.ceil(activeText.length / 90))}
                                        className="w-full rounded-[10px] border border-[var(--brand-solid)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[15px] leading-relaxed text-[var(--text-primary)] outline-none resize-y"
                                    />
                                ) : (
                                    <button
                                        type="button" onClick={() => openRow(i)}
                                        className="w-full text-left rounded-[10px] px-2.5 py-1 text-[15px] leading-relaxed text-[var(--text-primary)] hover:bg-[var(--bg-main)] cursor-text"
                                    >
                                        {d.text || <span className="italic text-[var(--text-tertiary)]">empty line</span>}
                                    </button>
                                )}
                                {suggestion !== undefined && !isActive && (
                                    <div className="mt-1.5 rounded-[10px] border border-dashed border-[var(--brand-solid)]/50 px-2.5 py-1.5 text-sm">
                                        <p className="leading-relaxed">
                                            {wordDiff(d.text, suggestion).map((p, k) => (
                                                <span
                                                    key={k}
                                                    className={cn(
                                                        p.kind === "del" && "line-through text-[var(--error)] opacity-70",
                                                        p.kind === "add" && "bg-[var(--success-light,rgba(34,197,94,0.15))] text-[var(--success-solid)] rounded-sm"
                                                    )}
                                                >{p.text}</span>
                                            ))}
                                        </p>
                                        <div className="mt-1 flex gap-1.5">
                                            <button type="button" onClick={() => acceptSuggestion([i])} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-[var(--success-solid)] hover:bg-[var(--bg-main)]">
                                                <Check className="h-3.5 w-3.5" /> Accept
                                            </button>
                                            <button type="button" onClick={() => rejectSuggestion(i)} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-main)]">
                                                <X className="h-3.5 w-3.5" /> Keep mine
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </li>
                    );
                })}
            </ol>

            <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Discard {changedCount} unsaved {changedCount === 1 ? "change" : "changes"}?</AlertDialogTitle>
                        <AlertDialogDescription>The transcript stays as it was last saved.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Keep editing</AlertDialogCancel>
                        <AlertDialogAction onClick={onClose}>Discard</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={confirmRevert} onOpenChange={setConfirmRevert}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Restore the original transcript?</AlertDialogTitle>
                        <AlertDialogDescription>
                            Every saved edit and accepted AI fix is replaced by the transcript as it first came out of the model.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleRevert}>Restore original</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
