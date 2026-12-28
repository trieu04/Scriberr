import {
    createContext,
    useContext,
    useState,
    useCallback,
    useRef,
    type PropsWithChildren,
} from "react";
import {
    useAudioUpload,
    useMultiTrackUpload,
    useImportFromUrl,
    type ImportUrlInput,
} from "@/features/transcription/hooks/useAudioFiles";
import { MultiTrackUploadDialog } from "@/features/transcription/components/MultiTrackUploadDialog";
import { ImportDialog, type ImportTab } from "@/features/transcription/components/import/ImportDialog";
import { UploadTray } from "@/features/transcription/components/import/UploadTray";
import { isVideoFile } from "@/utils/fileProcessor";
import { loadImportPrefs } from "@/lib/importPrefs";

// Types
export interface FileWithType {
    file: File;
    isVideo: boolean;
}

export interface UploadEntry extends FileWithType {
    title?: string;
}

export type UploadStatus = "waiting" | "uploading" | "importing" | "queued" | "uploaded" | "error";

export interface UploadItem {
    id: string;
    name: string;
    source: "file" | "link" | "multitrack";
    status: UploadStatus;
    /** 0-100 while uploading a file */
    progress?: number;
    error?: string;
    jobId?: string;
}

export interface MultiTrackPrefill {
    audioFiles: File[];
    aupFile: File;
    title: string;
}

interface OpenImportOptions {
    files?: File[];
    tab?: ImportTab;
}

interface GlobalUploadContextValue {
    /** Open the single Import dialog, optionally with files already picked */
    openImport: (options?: OpenImportOptions) => void;
    /** Upload files. profileId set = transcribe right away with that profile. */
    startUploads: (entries: UploadEntry[], profileId?: string) => Promise<void>;
    /** Import from a link (YouTube, Google Drive, direct file URL) */
    startLinkImport: (input: ImportUrlInput) => Promise<boolean>;
    /** Upload with the person's remembered import choices (recordings, legacy callers) */
    handleFileSelect: (files: File | File[] | FileWithType | FileWithType[]) => Promise<void>;
    handleMultiTrackUpload: (files: File[], aupFile: File, title: string) => Promise<void>;
    openMultiTrackDialog: (prefill?: MultiTrackPrefill) => void;
    handleRecordingComplete: (blob: Blob, title: string) => Promise<void>;
    uploads: UploadItem[];
    dismissUploads: () => void;
    isUploading: boolean;
}

const GlobalUploadContext = createContext<GlobalUploadContextValue | null>(null);

let nextId = 0;
const newId = () => `up-${Date.now()}-${nextId++}`;

function normalizeFiles(files: File | File[] | FileWithType | FileWithType[]): FileWithType[] {
    const arr = Array.isArray(files) ? files : [files];
    return arr.map((item) =>
        "file" in item && "isVideo" in item ? item : { file: item as File, isVideo: isVideoFile(item as File) },
    );
}

export function GlobalUploadProvider({ children }: PropsWithChildren) {
    const { mutateAsync: uploadFile } = useAudioUpload();
    const { mutateAsync: uploadMultiTrack } = useMultiTrackUpload();
    const { mutateAsync: importUrl } = useImportFromUrl();

    const [uploads, setUploads] = useState<UploadItem[]>([]);
    const activeCount = useRef(0);
    const [isUploading, setIsUploading] = useState(false);

    // Import dialog
    const [importOpen, setImportOpen] = useState(false);
    const [importFiles, setImportFiles] = useState<File[]>([]);
    const [importTab, setImportTab] = useState<ImportTab>("files");

    // Multi-track dialog
    const [isMultiTrackDialogOpen, setIsMultiTrackDialogOpen] = useState(false);
    const [multiTrackPrefill, setMultiTrackPrefill] = useState<MultiTrackPrefill | null>(null);

    const patch = useCallback((id: string, changes: Partial<UploadItem>) => {
        setUploads((prev) => prev.map((u) => (u.id === id ? { ...u, ...changes } : u)));
    }, []);

    const begin = useCallback(() => {
        activeCount.current++;
        setIsUploading(true);
    }, []);
    const end = useCallback(() => {
        activeCount.current = Math.max(0, activeCount.current - 1);
        if (activeCount.current === 0) setIsUploading(false);
    }, []);

    const startUploads = useCallback(
        async (entries: UploadEntry[], profileId?: string) => {
            if (entries.length === 0) return;
            const items: UploadItem[] = entries.map((e) => ({
                id: newId(),
                name: e.title?.trim() || e.file.name,
                source: "file",
                status: "waiting",
            }));
            setUploads((prev) => [...items, ...prev]);
            begin();
            try {
                // One at a time keeps the server's disk and ffmpeg load predictable
                for (let i = 0; i < entries.length; i++) {
                    const entry = entries[i];
                    const item = items[i];
                    patch(item.id, { status: "uploading", progress: 0 });
                    try {
                        const job = await uploadFile({
                            file: entry.file,
                            isVideo: entry.isVideo,
                            title: entry.title,
                            profileId,
                            onProgress: (progress) => patch(item.id, { progress }),
                        });
                        patch(item.id, {
                            status: job?.status === "pending" ? "queued" : "uploaded",
                            progress: 100,
                            jobId: job?.id,
                        });
                    } catch (error) {
                        patch(item.id, {
                            status: "error",
                            error: error instanceof Error ? error.message : "Upload failed",
                        });
                    }
                }
            } finally {
                end();
            }
        },
        [uploadFile, patch, begin, end],
    );

    const startLinkImport = useCallback(
        async (input: ImportUrlInput) => {
            const item: UploadItem = {
                id: newId(),
                name: input.title?.trim() || input.url,
                source: "link",
                status: "importing",
            };
            setUploads((prev) => [item, ...prev]);
            begin();
            try {
                const job = await importUrl(input);
                patch(item.id, {
                    status: job.status === "pending" ? "queued" : "uploaded",
                    name: job.title || item.name,
                    jobId: job.id,
                });
                return true;
            } catch (error) {
                patch(item.id, {
                    status: "error",
                    error: error instanceof Error ? error.message : "Import failed",
                });
                return false;
            } finally {
                end();
            }
        },
        [importUrl, patch, begin, end],
    );

    const handleFileSelect = useCallback(
        async (files: File | File[] | FileWithType | FileWithType[]) => {
            const prefs = loadImportPrefs();
            await startUploads(normalizeFiles(files), prefs.transcribeNow ? prefs.profileId : undefined);
        },
        [startUploads],
    );

    const handleMultiTrackUpload = useCallback(
        async (files: File[], aupFile: File, title: string) => {
            const item: UploadItem = {
                id: newId(),
                name: `${title} (${files.length} tracks)`,
                source: "multitrack",
                status: "uploading",
            };
            setUploads((prev) => [item, ...prev]);
            begin();
            try {
                const job = await uploadMultiTrack({ files, aupFile, title });
                patch(item.id, { status: "uploaded", progress: 100, jobId: job?.id });
            } catch (error) {
                patch(item.id, {
                    status: "error",
                    error: error instanceof Error ? error.message : "Upload failed",
                });
            } finally {
                end();
            }
        },
        [uploadMultiTrack, patch, begin, end],
    );

    const openImport = useCallback((options?: OpenImportOptions) => {
        setImportFiles(options?.files ?? []);
        setImportTab(options?.tab ?? "files");
        setImportOpen(true);
    }, []);

    const openMultiTrackDialog = useCallback((prefill?: MultiTrackPrefill) => {
        setMultiTrackPrefill(prefill ?? null);
        setImportOpen(false);
        setIsMultiTrackDialogOpen(true);
    }, []);

    const handleRecordingComplete = useCallback(
        async (blob: Blob, title: string) => {
            const file = new File([blob], `${title}.webm`, { type: blob.type });
            await handleFileSelect({ file, isVideo: false });
        },
        [handleFileSelect],
    );

    const dismissUploads = useCallback(() => {
        // Keep anything still in flight
        setUploads((prev) => prev.filter((u) => u.status === "uploading" || u.status === "importing" || u.status === "waiting"));
    }, []);

    const value: GlobalUploadContextValue = {
        openImport,
        startUploads,
        startLinkImport,
        handleFileSelect,
        handleMultiTrackUpload,
        openMultiTrackDialog,
        handleRecordingComplete,
        uploads,
        dismissUploads,
        isUploading,
    };

    return (
        <GlobalUploadContext.Provider value={value}>
            {children}

            <ImportDialog
                open={importOpen}
                onOpenChange={setImportOpen}
                initialFiles={importFiles}
                initialTab={importTab}
                onUploadFiles={(entries, profileId) => { void startUploads(entries, profileId); }}
                onImportLink={startLinkImport}
                onOpenMultiTrack={() => openMultiTrackDialog()}
                onRecordingComplete={handleRecordingComplete}
            />

            <UploadTray uploads={uploads} onDismiss={dismissUploads} />

            <MultiTrackUploadDialog
                open={isMultiTrackDialogOpen}
                onOpenChange={() => setIsMultiTrackDialogOpen(false)}
                prePopulatedFiles={multiTrackPrefill?.audioFiles}
                prePopulatedAupFile={multiTrackPrefill?.aupFile}
                prePopulatedTitle={multiTrackPrefill?.title}
                onMultiTrackUpload={async (files, aupFile, title) => {
                    setIsMultiTrackDialogOpen(false);
                    await handleMultiTrackUpload(files, aupFile, title);
                }}
            />
        </GlobalUploadContext.Provider>
    );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useGlobalUpload() {
    const ctx = useContext(GlobalUploadContext);
    if (!ctx) {
        throw new Error("useGlobalUpload must be used within GlobalUploadProvider");
    }
    return ctx;
}
