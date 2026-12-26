// Mirrors internal/importer.Classify so the dialog can say what a link is
// before it is sent. The server makes the final call.

export type LinkKind = "youtube" | "google_drive" | "direct" | "drive_folder" | "invalid";

export interface LinkInfo {
    kind: LinkKind;
    host?: string;
}

const DRIVE_HOSTS = ["drive.google.com", "docs.google.com", "drive.usercontent.google.com"];

export function classifyLink(raw: string): LinkInfo | null {
    const value = raw.trim();
    if (!value) return null;
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return { kind: "invalid" };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return { kind: "invalid" };
    const host = url.hostname.toLowerCase();

    if (host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com")) {
        return { kind: "youtube", host };
    }
    if (DRIVE_HOSTS.includes(host)) {
        if (url.pathname.includes("/folders/")) return { kind: "drive_folder", host };
        const hasId = /\/d\/[A-Za-z0-9_-]{10,}/.test(url.pathname) || /^[A-Za-z0-9_-]{10,}$/.test(url.searchParams.get("id") ?? "");
        return hasId ? { kind: "google_drive", host } : { kind: "invalid", host };
    }
    return { kind: "direct", host };
}
