import { useEffect, useRef } from "react";
import { AlignLeft, ChevronDown, ChevronUp, Copy, Download, FileImage, FileJson, FileText, List, MessagesSquare, Pencil, Search, Subtitles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { TranscriptMode } from "@/lib/transcriptFormat";

export type ExportFormat = "txt" | "md" | "srt" | "vtt" | "json";

interface TranscriptToolbarProps {
    mode: TranscriptMode;
    onModeChange: (mode: TranscriptMode) => void;
    /** Timeline and karaoke views need word timestamps */
    hasWordTimestamps: boolean;
    query: string;
    onQueryChange: (q: string) => void;
    matchCount: number;
    activeMatch: number;
    onActiveMatchChange: (i: number) => void;
    onCopy: () => void;
    onExport: (format: ExportFormat) => void;
    /** Opens edit mode; hidden when the transcript has no timed lines */
    onEdit?: () => void;
}

const MODES: { id: TranscriptMode; label: string; icon: typeof List; needsWords?: boolean }[] = [
    { id: "conversation", label: "Conversation", icon: MessagesSquare },
    { id: "expanded", label: "Timeline", icon: List, needsWords: true },
    { id: "compact", label: "Plain", icon: AlignLeft },
];

/**
 * Sits above the transcript: switch layout, find text, copy and export.
 * "/" focuses the search box, Enter / Shift+Enter jump between matches.
 */
export function TranscriptToolbar({
    mode,
    onModeChange,
    hasWordTimestamps,
    query,
    onQueryChange,
    matchCount,
    activeMatch,
    onActiveMatchChange,
    onCopy,
    onExport,
    onEdit,
}: TranscriptToolbarProps) {
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
            const t = e.target as HTMLElement | null;
            if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
            e.preventDefault();
            inputRef.current?.focus();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const step = (dir: 1 | -1) => {
        if (matchCount === 0) return;
        onActiveMatchChange((activeMatch + dir + matchCount) % matchCount);
    };

    return (
        <div className="flex flex-wrap items-center gap-2 pb-4 mb-4 border-b border-[var(--border-subtle)]">
            {/* Layout switch */}
            <div role="tablist" aria-label="Transcript layout" className="inline-flex rounded-full bg-[var(--bg-main)] p-1 border border-[var(--border-subtle)]">
                {MODES.map(({ id, label, icon: Icon, needsWords }) => {
                    const disabled = needsWords && !hasWordTimestamps;
                    return (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={mode === id}
                            disabled={disabled}
                            title={disabled ? "Needs word-level timestamps" : undefined}
                            onClick={() => onModeChange(id)}
                            className={cn(
                                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                                mode === id
                                    ? "bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm"
                                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                                disabled && "opacity-40 cursor-not-allowed hover:text-[var(--text-secondary)]"
                            )}
                        >
                            <Icon className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">{label}</span>
                        </button>
                    );
                })}
            </div>

            {/* Search */}
            <div className="flex-1 min-w-[180px] flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] pl-3 pr-1 h-9 focus-within:border-[var(--brand-solid)]">
                <Search className="h-4 w-4 text-[var(--text-tertiary)] shrink-0" />
                <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => {
                        onQueryChange(e.target.value);
                        onActiveMatchChange(0);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            e.preventDefault();
                            step(e.shiftKey ? -1 : 1);
                        } else if (e.key === "Escape") {
                            onQueryChange("");
                            inputRef.current?.blur();
                        }
                    }}
                    placeholder="Find in transcript  ( / )"
                    aria-label="Find in transcript"
                    className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-[var(--text-tertiary)]"
                />
                {query && (
                    <>
                        <span className="text-xs tabular-nums text-[var(--text-tertiary)] px-1 whitespace-nowrap">
                            {matchCount === 0 ? "No matches" : `${activeMatch + 1} of ${matchCount}`}
                        </span>
                        <button type="button" onClick={() => step(-1)} disabled={matchCount === 0} className="h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-[var(--bg-main)] disabled:opacity-40" aria-label="Previous match">
                            <ChevronUp className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => step(1)} disabled={matchCount === 0} className="h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-[var(--bg-main)] disabled:opacity-40" aria-label="Next match">
                            <ChevronDown className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => onQueryChange("")} className="h-7 w-7 inline-flex items-center justify-center rounded-full hover:bg-[var(--bg-main)]" aria-label="Clear search">
                            <X className="h-4 w-4" />
                        </button>
                    </>
                )}
            </div>

            {onEdit && (
                <Button variant="outline" size="sm" onClick={onEdit} className="rounded-full gap-1.5 h-9" title="Fix words, speakers and punctuation">
                    <Pencil className="h-4 w-4" />
                    <span className="hidden sm:inline">Edit</span>
                </Button>
            )}

            <Button variant="outline" size="sm" onClick={onCopy} className="rounded-full gap-1.5 h-9">
                <Copy className="h-4 w-4" />
                <span className="hidden sm:inline">Copy</span>
            </Button>

            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="rounded-full gap-1.5 h-9">
                        <Download className="h-4 w-4" />
                        <span className="hidden sm:inline">Export</span>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60 glass-card rounded-[var(--radius-card)] shadow-[var(--shadow-float)] border-[var(--border-subtle)] p-1.5">
                    <DropdownMenuLabel className="text-xs text-[var(--text-tertiary)]">For reading and sharing</DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => onExport("md")} className="rounded-[8px] cursor-pointer">
                        <FileText className="mr-2 h-4 w-4 opacity-70" /> Markdown (with summary)
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onExport("txt")} className="rounded-[8px] cursor-pointer">
                        <AlignLeft className="mr-2 h-4 w-4 opacity-70" /> Text…
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="bg-[var(--border-subtle)] my-1" />
                    <DropdownMenuLabel className="text-xs text-[var(--text-tertiary)]">Subtitles</DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => onExport("srt")} className="rounded-[8px] cursor-pointer">
                        <FileImage className="mr-2 h-4 w-4 opacity-70" /> SRT
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onExport("vtt")} className="rounded-[8px] cursor-pointer">
                        <Subtitles className="mr-2 h-4 w-4 opacity-70" /> WebVTT
                    </DropdownMenuItem>
                    <DropdownMenuSeparator className="bg-[var(--border-subtle)] my-1" />
                    <DropdownMenuItem onClick={() => onExport("json")} className="rounded-[8px] cursor-pointer">
                        <FileJson className="mr-2 h-4 w-4 opacity-70" /> JSON…
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
