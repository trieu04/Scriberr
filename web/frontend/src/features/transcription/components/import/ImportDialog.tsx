import { useEffect, useMemo, useRef, useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
    FileAudio, FileVideo, Link2, Mic, MonitorSpeaker, Upload, X, Users, Zap,
    Youtube, HardDrive, Globe, AlertCircle,
} from "lucide-react";
import { AudioRecorder } from "@/components/AudioRecorder";
import { SystemAudioRecorder } from "@/components/SystemAudioRecorder";
import { QuickTranscriptionDialog } from "../QuickTranscriptionDialog";
import { ProfilePicker } from "@/components/transcription/ProfilePicker";
import { useTranscriptionProfiles, useDefaultProfile } from "../../hooks/useAudioFiles";
import { isAudioFile, isVideoFile, extractTitle } from "@/utils/fileProcessor";
import { loadImportPrefs, saveImportPrefs } from "@/lib/importPrefs";
import { classifyLink } from "./linkSource";
import { cn } from "@/lib/utils";

export type ImportTab = "files" | "link" | "record";

interface PickedFile {
    key: string;
    file: File;
    isVideo: boolean;
    title: string;
}

export interface ImportDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialFiles?: File[];
    initialTab?: ImportTab;
    onUploadFiles: (entries: { file: File; isVideo: boolean; title?: string }[], profileId?: string) => void;
    onImportLink: (input: { url: string; title?: string; profileId?: string }) => Promise<boolean>;
    onOpenMultiTrack: () => void;
    onRecordingComplete: (blob: Blob, title: string) => Promise<void>;
}

function formatSize(bytes: number) {
    if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
    if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function toPicked(files: File[]): { picked: PickedFile[]; skipped: string[] } {
    const picked: PickedFile[] = [];
    const skipped: string[] = [];
    for (const file of files) {
        const video = isVideoFile(file);
        if (video || isAudioFile(file)) {
            picked.push({
                key: `${file.name}-${file.size}-${file.lastModified}`,
                file,
                isVideo: video,
                title: extractTitle(file.name),
            });
        } else {
            skipped.push(file.name);
        }
    }
    return { picked, skipped };
}

const LINK_HINTS = {
    youtube: { icon: Youtube, label: "YouTube video", hint: "The audio track is downloaded." },
    google_drive: { icon: HardDrive, label: "Google Drive file", hint: "Share the file as \"Anyone with the link\" first. Videos are converted to audio on the server." },
    direct: { icon: Globe, label: "Direct link", hint: "Works with a link that downloads an audio or video file." },
    drive_folder: { icon: AlertCircle, label: "Google Drive folder", hint: "Folders aren't supported yet. Open the folder and copy the link of one file." },
    invalid: { icon: AlertCircle, label: "Not a link Scriberr can import", hint: "Paste a full link that starts with https://" },
} as const;

/**
 * One entry point for every way of adding a recording: files (audio and
 * video together), a link, or a new recording. The profile choice sits at
 * the bottom so a file can be queued for transcription in the same step.
 */
export function ImportDialog({
    open,
    onOpenChange,
    initialFiles,
    initialTab = "files",
    onUploadFiles,
    onImportLink,
    onOpenMultiTrack,
    onRecordingComplete,
}: ImportDialogProps) {
    const [tab, setTab] = useState<ImportTab>(initialTab);
    const [picked, setPicked] = useState<PickedFile[]>([]);
    const [skipped, setSkipped] = useState<string[]>([]);
    const [url, setUrl] = useState("");
    const [linkTitle, setLinkTitle] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [isDragOver, setIsDragOver] = useState(false);

    const [transcribeNow, setTranscribeNow] = useState(true);
    const [profileId, setProfileId] = useState<string | undefined>();

    const [recorderOpen, setRecorderOpen] = useState(false);
    const [systemRecorderOpen, setSystemRecorderOpen] = useState(false);
    const [quickOpen, setQuickOpen] = useState(false);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const { data: profiles = [] } = useTranscriptionProfiles();
    const { data: defaultProfile } = useDefaultProfile();

    // Reset each time the dialog opens
    useEffect(() => {
        if (!open) return;
        const prefs = loadImportPrefs();
        setTab(initialTab);
        const { picked: p, skipped: s } = toPicked(initialFiles ?? []);
        setPicked(p);
        setSkipped(s);
        setUrl("");
        setLinkTitle("");
        setSubmitting(false);
        setTranscribeNow(prefs.transcribeNow);
        setProfileId(prefs.profileId);
    }, [open, initialFiles, initialTab]);

    // Fall back to the default profile when nothing valid is remembered
    useEffect(() => {
        if (profiles.length === 0) return;
        if (profileId && profiles.some((p) => p.id === profileId)) return;
        const fallback =
            (defaultProfile && profiles.find((p) => p.id === defaultProfile.id)) ||
            profiles.find((p) => p.is_default) ||
            profiles[0];
        setProfileId(fallback.id);
    }, [profiles, defaultProfile, profileId]);

    const link = useMemo(() => classifyLink(url), [url]);
    const linkOk = link?.kind === "youtube" || link?.kind === "google_drive" || link?.kind === "direct";
    const effectiveProfile = transcribeNow && profiles.length > 0 ? profileId : undefined;

    const addFiles = (files: File[]) => {
        const { picked: p, skipped: s } = toPicked(files);
        setPicked((prev) => {
            const keys = new Set(prev.map((x) => x.key));
            return [...prev, ...p.filter((x) => !keys.has(x.key))];
        });
        setSkipped(s);
    };

    const rememberPrefs = () => saveImportPrefs({ transcribeNow, profileId });

    const submitFiles = () => {
        if (picked.length === 0) return;
        rememberPrefs();
        onUploadFiles(
            picked.map((p) => ({ file: p.file, isVideo: p.isVideo, title: p.title })),
            effectiveProfile,
        );
        onOpenChange(false);
    };

    const submitLink = async () => {
        if (!linkOk) return;
        rememberPrefs();
        setSubmitting(true);
        // The download runs on the server and can take a while, so close
        // the dialog and let the upload tray show progress.
        onOpenChange(false);
        const ok = await onImportLink({ url, title: linkTitle || undefined, profileId: effectiveProfile });
        if (!ok) setSubmitting(false);
    };

    const primaryLabel = (() => {
        const verb = effectiveProfile ? "Import and transcribe" : "Import";
        if (tab === "link") return verb;
        if (picked.length > 1) return `${verb} ${picked.length} files`;
        return verb;
    })();

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent
                    className="max-w-full sm:max-w-xl w-[calc(100vw-1rem)] max-h-[90vh] overflow-hidden flex flex-col p-0 gap-0 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl"
                    style={{ boxShadow: "var(--shadow-float)" }}
                >
                    <DialogHeader className="px-6 pt-6 pb-4">
                        <DialogTitle className="text-xl font-semibold text-[var(--text-primary)]">Import</DialogTitle>
                        <DialogDescription className="text-[var(--text-secondary)] text-sm">
                            Add a recording from your computer, from a link, or record a new one.
                        </DialogDescription>
                    </DialogHeader>

                    <Tabs value={tab} onValueChange={(v) => setTab(v as ImportTab)} className="flex-1 min-h-0 flex flex-col">
                        <div className="px-6">
                            <TabsList className="w-full bg-[var(--bg-main)] h-10">
                                <TabsTrigger value="files"><Upload className="h-4 w-4" />Files</TabsTrigger>
                                <TabsTrigger value="link"><Link2 className="h-4 w-4" />Link</TabsTrigger>
                                <TabsTrigger value="record"><Mic className="h-4 w-4" />Record</TabsTrigger>
                            </TabsList>
                        </div>

                        <div className="flex-1 overflow-y-auto px-6 py-5">
                            {/* Files */}
                            <TabsContent value="files" className="space-y-4 mt-0">
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setIsDragOver(true); }}
                                    onDragLeave={() => setIsDragOver(false)}
                                    onDrop={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        setIsDragOver(false);
                                        addFiles(Array.from(e.dataTransfer.files));
                                    }}
                                    className={cn(
                                        "w-full rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer",
                                        isDragOver
                                            ? "border-[var(--brand-solid)] bg-[var(--brand-light)]"
                                            : "border-[var(--border-subtle)] hover:border-[var(--brand-solid)]/60 bg-[var(--bg-main)]",
                                    )}
                                >
                                    <Upload className="h-6 w-6 mx-auto mb-2 text-[var(--brand-solid)]" />
                                    <div className="font-medium text-sm text-[var(--text-primary)]">Drop audio or video here, or click to choose</div>
                                    <div className="text-xs text-[var(--text-tertiary)] mt-1">MP3, WAV, M4A, FLAC, OGG, MP4, MOV, MKV, WEBM. Video is converted to audio.</div>
                                </button>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="audio/*,video/*,.mkv,.m4a,.flac"
                                    multiple
                                    className="hidden"
                                    onChange={(e) => {
                                        addFiles(Array.from(e.target.files ?? []));
                                        e.target.value = "";
                                    }}
                                />

                                {skipped.length > 0 && (
                                    <p className="text-xs text-[var(--warning)]">
                                        Skipped {skipped.length === 1 ? "a file that isn't" : `${skipped.length} files that aren't`} audio or video: {skipped.join(", ")}
                                    </p>
                                )}

                                {picked.length > 0 && (
                                    <ul className="space-y-2">
                                        {picked.map((p) => (
                                            <li key={p.key} className="flex items-center gap-3 p-2.5 rounded-[var(--radius-btn)] border border-[var(--border-subtle)] bg-[var(--bg-main)]">
                                                {p.isVideo
                                                    ? <FileVideo className="h-4 w-4 shrink-0 text-purple-500" aria-label="Video" />
                                                    : <FileAudio className="h-4 w-4 shrink-0 text-[var(--brand-solid)]" aria-label="Audio" />}
                                                <Input
                                                    value={p.title}
                                                    aria-label={`Title for ${p.file.name}`}
                                                    onChange={(e) =>
                                                        setPicked((prev) => prev.map((x) => (x.key === p.key ? { ...x, title: e.target.value } : x)))
                                                    }
                                                    className="h-8 flex-1 min-w-0 bg-transparent border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--border-subtle)] px-2"
                                                />
                                                <span className="text-xs text-[var(--text-tertiary)] shrink-0">{formatSize(p.file.size)}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setPicked((prev) => prev.filter((x) => x.key !== p.key))}
                                                    className="p-1 rounded hover:bg-[var(--secondary)] text-[var(--text-tertiary)] cursor-pointer"
                                                    aria-label={`Remove ${p.file.name}`}
                                                >
                                                    <X className="h-4 w-4" />
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                )}

                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
                                    <button type="button" onClick={onOpenMultiTrack} className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer">
                                        <Users className="h-3.5 w-3.5" /> Multi-track project (.aup)
                                    </button>
                                    <button type="button" onClick={() => setQuickOpen(true)} className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer">
                                        <Zap className="h-3.5 w-3.5" /> Quick transcribe without saving
                                    </button>
                                </div>
                            </TabsContent>

                            {/* Link */}
                            <TabsContent value="link" className="space-y-4 mt-0">
                                <div className="space-y-2">
                                    <label htmlFor="import-url" className="text-sm font-medium text-[var(--text-primary)]">Link</label>
                                    <Input
                                        id="import-url"
                                        value={url}
                                        onChange={(e) => setUrl(e.target.value)}
                                        placeholder="https://drive.google.com/file/d/… or a YouTube link"
                                        className="h-10 bg-[var(--bg-main)] border-[var(--border-subtle)]"
                                        autoFocus
                                        onKeyDown={(e) => { if (e.key === "Enter" && linkOk) submitLink(); }}
                                    />
                                    {link && (() => {
                                        const info = LINK_HINTS[link.kind];
                                        const Icon = info.icon;
                                        return (
                                            <div className={cn(
                                                "flex gap-2 text-xs p-2.5 rounded-[var(--radius-btn)]",
                                                linkOk ? "bg-[var(--bg-main)] text-[var(--text-secondary)]" : "bg-[var(--error)]/10 text-[var(--error)]",
                                            )}>
                                                <Icon className="h-4 w-4 shrink-0" />
                                                <div><span className="font-medium">{info.label}.</span> {info.hint}</div>
                                            </div>
                                        );
                                    })()}
                                </div>
                                <div className="space-y-2">
                                    <label htmlFor="import-url-title" className="text-sm font-medium text-[var(--text-primary)]">
                                        Title <span className="text-[var(--text-tertiary)] font-normal">(optional)</span>
                                    </label>
                                    <Input
                                        id="import-url-title"
                                        value={linkTitle}
                                        onChange={(e) => setLinkTitle(e.target.value)}
                                        placeholder="Uses the file or video name when empty"
                                        className="h-10 bg-[var(--bg-main)] border-[var(--border-subtle)]"
                                    />
                                </div>
                            </TabsContent>

                            {/* Record */}
                            <TabsContent value="record" className="grid gap-3 mt-0">
                                <RecordOption
                                    icon={Mic}
                                    title="Microphone"
                                    description="Record a voice memo or an in-person meeting."
                                    onClick={() => { rememberPrefs(); onOpenChange(false); setRecorderOpen(true); }}
                                />
                                <RecordOption
                                    icon={MonitorSpeaker}
                                    title="Screen audio and microphone"
                                    description="Capture an online meeting playing on this computer."
                                    onClick={() => { rememberPrefs(); onOpenChange(false); setSystemRecorderOpen(true); }}
                                />
                                <p className="text-xs text-[var(--text-tertiary)]">
                                    Recordings use the transcription choice below when you save them.
                                </p>
                            </TabsContent>
                        </div>
                    </Tabs>

                    {/* Transcription choice */}
                    <div className="px-6 py-4 border-t border-[var(--border-subtle)] space-y-3 bg-[var(--bg-main)]/40">
                        <div className="flex items-center justify-between gap-3">
                            <label htmlFor="import-transcribe-now" className="text-sm font-medium text-[var(--text-primary)] cursor-pointer">
                                Transcribe right away
                            </label>
                            <Switch
                                id="import-transcribe-now"
                                checked={transcribeNow}
                                onCheckedChange={(v) => { setTranscribeNow(v); saveImportPrefs({ transcribeNow: v, profileId }); }}
                            />
                        </div>
                        {transcribeNow && (
                            <ProfilePicker
                                profiles={profiles}
                                value={profileId}
                                onChange={(id) => { setProfileId(id); saveImportPrefs({ transcribeNow, profileId: id }); }}
                            />
                        )}
                    </div>

                    {tab !== "record" && (
                        <DialogFooter className="px-6 py-4 border-t border-[var(--border-subtle)] gap-2">
                            <Button variant="ghost" onClick={() => onOpenChange(false)} className="rounded-xl cursor-pointer">
                                Cancel
                            </Button>
                            <Button
                                onClick={tab === "files" ? submitFiles : submitLink}
                                disabled={submitting || (tab === "files" ? picked.length === 0 : !linkOk)}
                                className="rounded-xl text-white cursor-pointer bg-gradient-to-r from-[#FFAB40] to-[#FF3D00] hover:opacity-90"
                            >
                                {primaryLabel}
                            </Button>
                        </DialogFooter>
                    )}
                </DialogContent>
            </Dialog>

            <AudioRecorder
                isOpen={recorderOpen}
                onClose={() => setRecorderOpen(false)}
                onRecordingComplete={onRecordingComplete}
            />
            <SystemAudioRecorder
                isOpen={systemRecorderOpen}
                onClose={() => setSystemRecorderOpen(false)}
                onRecordingComplete={onRecordingComplete}
            />
            <QuickTranscriptionDialog isOpen={quickOpen} onClose={() => setQuickOpen(false)} />
        </>
    );
}

function RecordOption({ icon: Icon, title, description, onClick }: {
    icon: typeof Mic;
    title: string;
    description: string;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="flex items-center gap-4 p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-main)] hover:border-[var(--brand-solid)]/60 text-left transition-colors cursor-pointer"
        >
            <div className="p-2.5 rounded-[var(--radius-btn)] bg-[var(--brand-light)] text-[var(--brand-solid)]">
                <Icon className="h-5 w-5" />
            </div>
            <div>
                <div className="font-medium text-sm text-[var(--text-primary)]">{title}</div>
                <div className="text-xs text-[var(--text-secondary)]">{description}</div>
            </div>
        </button>
    );
}
