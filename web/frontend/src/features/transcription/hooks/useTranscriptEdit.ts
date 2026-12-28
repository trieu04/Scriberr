import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/features/auth/hooks/useAuth";

export interface SegmentEdit {
    text: string;
    speaker?: string;
}

export interface CleanupChange {
    index: number;
    before: string;
    after: string;
}

export interface CleanupResult {
    model: string;
    changes: CleanupChange[];
    failed_batches: number;
}

async function errorText(res: Response, fallback: string): Promise<string> {
    try {
        const data = await res.json();
        return data?.error || fallback;
    } catch {
        return fallback;
    }
}

export function useSaveTranscript(audioId: string) {
    const { getAuthHeaders } = useAuth();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async (segments: SegmentEdit[]) => {
            const res = await fetch(`/api/v1/transcription/${audioId}/transcript`, {
                method: "PUT",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify({ segments }),
            });
            if (!res.ok) throw new Error(await errorText(res, "Could not save the transcript"));
            return res.json() as Promise<{ saved: boolean; edited: boolean }>;
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["transcript", audioId] }),
    });
}

export function useRevertTranscript(audioId: string) {
    const { getAuthHeaders } = useAuth();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: async () => {
            const res = await fetch(`/api/v1/transcription/${audioId}/transcript/revert`, {
                method: "POST",
                headers: getAuthHeaders(),
            });
            if (!res.ok) throw new Error(await errorText(res, "Could not restore the original"));
            return res.json() as Promise<{ reverted: boolean }>;
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["transcript", audioId] }),
    });
}

export function useTranscriptCleanup(audioId: string) {
    const { getAuthHeaders } = useAuth();
    return useMutation({
        mutationFn: async () => {
            const res = await fetch(`/api/v1/transcription/${audioId}/transcript/cleanup`, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...getAuthHeaders() },
                body: JSON.stringify({}),
            });
            if (!res.ok) throw new Error(await errorText(res, "AI cleanup failed"));
            return res.json() as Promise<CleanupResult>;
        },
    });
}
