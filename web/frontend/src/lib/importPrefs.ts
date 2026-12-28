// Remembers how the person last imported: whether to transcribe right away
// and with which profile. Kept in localStorage so it survives reloads.

export interface ImportPrefs {
    transcribeNow: boolean;
    profileId?: string;
}

const KEY = "scriberr.import.prefs";

export function loadImportPrefs(): ImportPrefs {
    try {
        const raw = localStorage.getItem(KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            return {
                transcribeNow: parsed.transcribeNow !== false,
                profileId: typeof parsed.profileId === "string" ? parsed.profileId : undefined,
            };
        }
    } catch {
        // ignore bad JSON or blocked storage
    }
    return { transcribeNow: true };
}

export function saveImportPrefs(prefs: ImportPrefs) {
    try {
        localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
        // storage may be unavailable (private mode)
    }
}
