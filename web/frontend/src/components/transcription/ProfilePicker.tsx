import { Link } from "react-router-dom";
import { Settings2 } from "lucide-react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { summarizeParams, type TranscriptionProfile } from "@/lib/profiles";
import { cn } from "@/lib/utils";

export function ProfileChips({ profile, className }: { profile?: TranscriptionProfile | null; className?: string }) {
    const chips = summarizeParams(profile?.parameters);
    if (chips.length === 0) return null;
    return (
        <div className={cn("flex flex-wrap gap-1.5", className)}>
            {chips.map((chip) => (
                <span
                    key={chip}
                    className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-main)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                >
                    {chip}
                </span>
            ))}
        </div>
    );
}

interface ProfilePickerProps {
    profiles: TranscriptionProfile[];
    value?: string;
    onChange: (profileId: string) => void;
    disabled?: boolean;
    /** Show a "Manage" link to the profile settings */
    showManageLink?: boolean;
    id?: string;
}

/**
 * Select a transcription profile, with a one-line summary of what it does
 * so people don't have to open a profile to know which model it uses.
 */
export function ProfilePicker({ profiles, value, onChange, disabled, showManageLink = true, id }: ProfilePickerProps) {
    const selected = profiles.find((p) => p.id === value);

    if (profiles.length === 0) {
        return (
            <div className="text-sm text-[var(--text-secondary)] p-3 rounded-[var(--radius-btn)] border border-dashed border-[var(--border-subtle)]">
                No profiles yet.{" "}
                <Link to="/settings?tab=transcription&new=1" className="text-[var(--brand-solid)] font-medium hover:underline">
                    Create one
                </Link>{" "}
                to transcribe right after importing.
            </div>
        );
    }

    return (
        <div className="space-y-2">
            <div className="flex items-center gap-2">
                <Select value={value} onValueChange={onChange} disabled={disabled}>
                    <SelectTrigger id={id} className="flex-1 h-10 bg-[var(--bg-main)] border-[var(--border-subtle)] rounded-[var(--radius-btn)]">
                        <SelectValue placeholder="Choose a profile" />
                    </SelectTrigger>
                    <SelectContent>
                        {profiles.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                                <span className="font-medium">{p.name}</span>
                                {p.is_default && (
                                    <span className="ml-2 text-[10px] uppercase tracking-wide text-[var(--brand-solid)]">Default</span>
                                )}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                {showManageLink && (
                    <Link
                        to="/settings?tab=transcription"
                        className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-2"
                        title="Manage profiles"
                    >
                        <Settings2 className="h-3.5 w-3.5" />
                        Manage
                    </Link>
                )}
            </div>
            <ProfileChips profile={selected} />
            {selected?.description && (
                <p className="text-xs text-[var(--text-tertiary)]">{selected.description}</p>
            )}
        </div>
    );
}
