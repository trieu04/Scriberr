import { useAuthStore } from "@/features/auth/store/authStore";

export interface UploadResult {
    id: string;
    title?: string;
    status?: string;
    [key: string]: unknown;
}

/**
 * POST a FormData body and report upload progress (0-100).
 * fetch() can't report upload progress, so this uses XMLHttpRequest.
 */
export function postFormWithProgress(
    url: string,
    body: FormData,
    onProgress?: (percent: number) => void,
    signal?: AbortSignal,
): Promise<UploadResult> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);
        const token = useAuthStore.getState().token;
        if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

        xhr.upload.onprogress = (e) => {
            if (e.lengthComputable && onProgress) {
                onProgress(Math.round((e.loaded / e.total) * 100));
            }
        };
        xhr.onload = () => {
            let data: unknown = null;
            try {
                data = JSON.parse(xhr.responseText);
            } catch {
                // non-JSON response
            }
            if (xhr.status >= 200 && xhr.status < 300) {
                resolve(data as UploadResult);
            } else {
                const message =
                    (data && typeof data === "object" && "error" in data && typeof data.error === "string")
                        ? data.error
                        : `Upload failed (${xhr.status})`;
                reject(new Error(message));
            }
        };
        xhr.onerror = () => reject(new Error("Network error during upload"));
        xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
        signal?.addEventListener("abort", () => xhr.abort());
        xhr.send(body);
    });
}
