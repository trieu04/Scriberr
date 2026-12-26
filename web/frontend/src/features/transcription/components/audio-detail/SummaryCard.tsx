import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { Bot, ChevronDown, ChevronUp, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useExistingSummary } from "@/features/transcription/hooks/useTranscriptionSummary";
import { cn } from "@/lib/utils";

interface SummaryCardProps {
    audioId: string;
    onOpenSummary: () => void;
}

/**
 * Shows the saved AI summary right above the transcript, so the first thing
 * people see after a meeting is the gist, not a wall of text.
 */
export function SummaryCard({ audioId, onOpenSummary }: SummaryCardProps) {
    const { data: summary, isLoading } = useExistingSummary(audioId);
    const [expanded, setExpanded] = useState(false);

    if (isLoading) return null;

    if (!summary?.content?.trim()) {
        return (
            <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-dashed border-[var(--border-subtle)] px-4 py-3 mb-4">
                <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                    <Sparkles className="h-4 w-4 text-[var(--brand-solid)]" />
                    Get the key points, decisions and action items in a few lines.
                </div>
                <Button size="sm" variant="outline" className="rounded-full shrink-0" onClick={onOpenSummary}>
                    Summarize
                </Button>
            </div>
        );
    }

    return (
        <section className="rounded-[var(--radius-card)] border border-[var(--border-subtle)] bg-[var(--bg-main)] px-4 py-3 mb-4">
            <div className="flex items-center justify-between mb-2">
                <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                    <Bot className="h-4 w-4 text-[var(--brand-solid)]" /> Summary
                </h3>
                <button type="button" onClick={onOpenSummary} className="text-xs text-[var(--text-tertiary)] hover:text-[var(--brand-solid)]">
                    Regenerate
                </button>
            </div>
            <div className={cn("prose prose-sm dark:prose-invert max-w-none text-[var(--text-secondary)] relative", !expanded && "max-h-40 overflow-hidden")}>
                <ReactMarkdown>{summary.content}</ReactMarkdown>
                {!expanded && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[var(--bg-main)] to-transparent" />}
            </div>
            <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-solid)]"
            >
                {expanded ? <>Show less <ChevronUp className="h-3 w-3" /></> : <>Show all <ChevronDown className="h-3 w-3" /></>}
            </button>
        </section>
    );
}
