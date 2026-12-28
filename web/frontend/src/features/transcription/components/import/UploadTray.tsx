import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, AlertCircle, ChevronDown, ChevronUp, Loader2, X, Clock } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import type { UploadItem } from "@/contexts/GlobalUploadContext";
import { cn } from "@/lib/utils";

function statusText(item: UploadItem): string {
    switch (item.status) {
        case "waiting": return "Waiting";
        case "uploading": return item.progress !== undefined && item.progress < 100 ? `Uploading ${item.progress}%` : "Processing";
        case "importing": return "Downloading on the server";
        case "queued": return "Queued for transcription";
        case "uploaded": return "Added, not transcribed";
        case "error": return item.error || "Failed";
    }
}

/**
 * Small panel in the corner that shows every import on any page, with real
 * upload progress, and a link to each file once it's in the library.
 */
export function UploadTray({ uploads, onDismiss }: { uploads: UploadItem[]; onDismiss: () => void }) {
    const [collapsed, setCollapsed] = useState(false);
    if (uploads.length === 0) return null;

    const active = uploads.filter((u) => u.status === "uploading" || u.status === "importing" || u.status === "waiting").length;
    const failed = uploads.filter((u) => u.status === "error").length;
    const heading = active > 0
        ? `Importing ${active} of ${uploads.length}`
        : failed > 0
            ? `${failed} import${failed > 1 ? "s" : ""} failed`
            : `${uploads.length} import${uploads.length > 1 ? "s" : ""} done`;

    return (
        <div
            className="fixed bottom-4 right-4 z-[60] w-[min(22rem,calc(100vw-2rem))] glass-card rounded-[var(--radius-card)] border border-[var(--border-subtle)] shadow-[var(--shadow-float)] overflow-hidden"
            role="status"
            aria-live="polite"
        >
            <div className="flex items-center gap-2 px-4 py-3">
                {active > 0
                    ? <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-solid)]" />
                    : failed > 0
                        ? <AlertCircle className="h-4 w-4 text-[var(--error)]" />
                        : <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />}
                <span className="flex-1 text-sm font-semibold text-[var(--text-primary)]">{heading}</span>
                <button
                    type="button"
                    onClick={() => setCollapsed((c) => !c)}
                    className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--text-tertiary)] cursor-pointer"
                    aria-label={collapsed ? "Show imports" : "Hide imports"}
                >
                    {collapsed ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {active === 0 && (
                    <button
                        type="button"
                        onClick={onDismiss}
                        className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--text-tertiary)] cursor-pointer"
                        aria-label="Close"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>

            {!collapsed && (
                <ul className="max-h-64 overflow-y-auto px-2 pb-2 space-y-1">
                    {uploads.map((item) => (
                        <li key={item.id} className="px-2 py-2 rounded-[var(--radius-btn)] hover:bg-[var(--bg-main)]">
                            <div className="flex items-center gap-2">
                                <StatusIcon item={item} />
                                <div className="flex-1 min-w-0">
                                    {item.jobId ? (
                                        <Link to={`/audio/${item.jobId}`} className="block truncate text-sm font-medium text-[var(--text-primary)] hover:underline">
                                            {item.name}
                                        </Link>
                                    ) : (
                                        <div className="truncate text-sm font-medium text-[var(--text-primary)]">{item.name}</div>
                                    )}
                                    <div className={cn("text-xs truncate", item.status === "error" ? "text-[var(--error)]" : "text-[var(--text-tertiary)]")} title={statusText(item)}>
                                        {statusText(item)}
                                    </div>
                                </div>
                            </div>
                            {item.status === "uploading" && item.progress !== undefined && (
                                <Progress value={item.progress} className="h-1 mt-2 bg-[var(--secondary)]" indicatorClassName="bg-[var(--brand-solid)]" />
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

function StatusIcon({ item }: { item: UploadItem }) {
    if (item.status === "error") return <AlertCircle className="h-4 w-4 shrink-0 text-[var(--error)]" />;
    if (item.status === "queued" || item.status === "uploaded") return <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--success)]" />;
    if (item.status === "waiting") return <Clock className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />;
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--brand-solid)]" />;
}
