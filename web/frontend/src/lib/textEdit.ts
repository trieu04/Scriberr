/**
 * Pure helpers for editing transcript text: find and replace with
 * Unicode-aware word boundaries, replacement rules stored on a profile,
 * and a small word diff to show AI suggestions.
 */

export interface ReplaceRule {
    from: string;
    to: string;
}

export interface FindOptions {
    matchCase: boolean;
    wholeWord: boolean;
}

function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findRegExp(find: string, opts: FindOptions): RegExp | null {
    const needle = find.trim() ? find : "";
    if (!needle) return null;
    let src = escapeRegExp(needle);
    if (opts.wholeWord) src = `(?<![\\p{L}\\p{N}\\p{M}_])${src}(?![\\p{L}\\p{N}\\p{M}_])`;
    return new RegExp(src, opts.matchCase ? "gu" : "giu");
}

export function countMatches(texts: string[], find: string, opts: FindOptions): number {
    const re = findRegExp(find, opts);
    if (!re) return 0;
    let n = 0;
    for (const t of texts) n += (t.match(re) || []).length;
    return n;
}

export function replaceAll(text: string, find: string, replacement: string, opts: FindOptions): string {
    const re = findRegExp(find, opts);
    if (!re) return text;
    return text.replace(re, () => replacement);
}

/** Rules are stored on a profile as a JSON array in `text_replacements`. */
export function parseRules(raw?: string | null): ReplaceRule[] {
    if (!raw) return [];
    try {
        const v = JSON.parse(raw);
        if (!Array.isArray(v)) return [];
        return v
            .filter((r) => r && typeof r.from === "string" && typeof r.to === "string")
            .map((r) => ({ from: r.from, to: r.to }));
    } catch {
        return [];
    }
}

export function serializeRules(rules: ReplaceRule[]): string | undefined {
    const clean = rules
        .map((r) => ({ from: r.from.trim(), to: r.to.trim() }))
        .filter((r) => r.from && r.to && r.from !== r.to);
    return clean.length ? JSON.stringify(clean) : undefined;
}

export type DiffPart = { kind: "same" | "add" | "del"; text: string };

/** Word-level diff (LCS) between two short strings. */
export function wordDiff(before: string, after: string): DiffPart[] {
    const a = before.split(/(\s+)/).filter(Boolean);
    const b = after.split(/(\s+)/).filter(Boolean);
    const n = a.length;
    const m = b.length;
    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
    }
    const parts: DiffPart[] = [];
    const push = (kind: DiffPart["kind"], text: string) => {
        const last = parts[parts.length - 1];
        if (last && last.kind === kind) last.text += text;
        else parts.push({ kind, text });
    };
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        if (a[i] === b[j]) {
            push("same", a[i]);
            i++;
            j++;
        } else if (dp[i + 1][j] >= dp[i][j + 1]) {
            push("del", a[i++]);
        } else {
            push("add", b[j++]);
        }
    }
    while (i < n) push("del", a[i++]);
    while (j < m) push("add", b[j++]);
    return parts;
}
