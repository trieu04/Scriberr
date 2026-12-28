import { AlertCircle, Clock, FileText, Loader2, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AudioFile } from "@/features/transcription/hooks/useAudioDetail";

interface TranscriptStatusPanelProps {
    audioFile: AudioFile & { error_message?: string };
    onTranscribe: () => void;
    onViewLogs: () => void;
}

/**
 * Takes the place of the transcript until there is one, and says what to do
 * next instead of showing an empty page.
 */
export function TranscriptStatusPanel({ audioFile, onTranscribe, onViewLogs }: TranscriptStatusPanelProps) {
    const { status } = audioFile;
    if (status === "completed") return null;

    const content = {
        uploaded: {
            icon: <FileText className="h-6 w-6 text-[var(--text-tertiary)]" />,
            title: "Not transcribed yet",
            body: "Pick a profile and Scriberr will turn this recording into text with speakers and timestamps.",
            action: (
                <Button onClick={onTranscribe} className="rounded-full gap-2">
                    <Play className="h-4 w-4" /> Transcribe
                </Button>
            ),
        },
        pending: {
            icon: <Clock className="h-6 w-6 text-[var(--text-tertiary)]" />,
            title: "Waiting in the queue",
            body: "It starts as soon as the files ahead of it are done. This page updates by itself.",
            action: null,
        },
        processing: {
            icon: <Loader2 className="h-6 w-6 animate-spin text-amber-500" />,
            title: "Transcribing…",
            body: "Long meetings can take a while. You can leave this page; the transcript appears here when it's ready.",
            action: (
                <Button variant="outline" onClick={onViewLogs} className="rounded-full">
                    View progress log
                </Button>
            ),
        },
        failed: {
            icon: <AlertCircle className="h-6 w-6 text-red-500" />,
            title: "Transcription failed",
            body: audioFile.error_message || "Something went wrong while transcribing. The log usually says why.",
            action: (
                <div className="flex gap-2">
                    <Button onClick={onTranscribe} className="rounded-full gap-2">
                        <RotateCcw className="h-4 w-4" /> Try again
                    </Button>
                    <Button variant="outline" onClick={onViewLogs} className="rounded-full">
                        View log
                    </Button>
                </div>
            ),
        },
    }[status];

    return (
        <div className="glass-card rounded-[var(--radius-card)] border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-8 flex flex-col items-center text-center gap-3">
            <div className="h-12 w-12 rounded-full bg-[var(--bg-main)] flex items-center justify-center">{content.icon}</div>
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">{content.title}</h2>
            <p className="text-sm text-[var(--text-secondary)] max-w-md break-words">{content.body}</p>
            {content.action && <div className="pt-2">{content.action}</div>}
        </div>
    );
}
