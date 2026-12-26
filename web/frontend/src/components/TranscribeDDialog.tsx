import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Loader2, SlidersHorizontal } from "lucide-react";
import type { WhisperXParams } from "@/lib/profiles";
import { ProfilePicker } from "@/components/transcription/ProfilePicker";
import { useTranscriptionProfiles, useDefaultProfile } from "@/features/transcription/hooks/useAudioFiles";

interface TranscribeDDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStartTranscription: (params: WhisperXParams, profileId?: string) => void;
  /** Open the full settings form, starting from the chosen profile */
  onCustomize?: (params?: WhisperXParams) => void;
  loading?: boolean;
  title?: string;
  /** Only show profiles that match the file (multi-track or not) */
  multiTrack?: boolean;
}

/**
 * The one place to start a transcription: pick a saved profile (with a
 * summary of what it does), or open "Customize" to change settings for
 * this run and optionally save them as a new profile.
 */
export function TranscribeDDialog({
  open,
  onOpenChange,
  onStartTranscription,
  onCustomize,
  loading = false,
  title,
  multiTrack,
}: TranscribeDDialogProps) {
  const { data: allProfiles = [], isLoading: profilesLoading } = useTranscriptionProfiles();
  const { data: defaultProfile } = useDefaultProfile();
  const [selectedProfileId, setSelectedProfileId] = useState<string>("");

  const profiles = multiTrack === undefined
    ? allProfiles
    : allProfiles.filter((p) => !!p.parameters?.is_multi_track_enabled === multiTrack);

  // Pre-select the default profile each time the dialog opens
  useEffect(() => {
    if (!open || profiles.length === 0) return;
    if (selectedProfileId && profiles.some((p) => p.id === selectedProfileId)) return;
    const fallback =
      (defaultProfile && profiles.find((p) => p.id === defaultProfile.id)) ||
      profiles.find((p) => p.is_default) ||
      profiles[0];
    setSelectedProfileId(fallback.id);
  }, [open, profiles, defaultProfile, selectedProfileId]);

  const selectedProfile = profiles.find((p) => p.id === selectedProfileId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md glass-card rounded-[var(--radius-card)] p-0 gap-0 overflow-hidden border border-[var(--border-subtle)] shadow-[var(--shadow-float)]">
        <DialogHeader className="p-6 pb-2">
          <DialogTitle className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
            {title || "Transcribe"}
          </DialogTitle>
          <DialogDescription className="text-[var(--text-secondary)] text-sm mt-1.5">
            Pick a profile, or customize the settings for this file.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 px-6 py-3">
          <Label htmlFor="transcribe-profile" className="text-[var(--text-secondary)] font-medium">
            Profile
          </Label>
          {profilesLoading ? (
            <div className="flex items-center space-x-2 p-3 bg-[var(--bg-main)]/50 rounded-[var(--radius-btn)] border border-[var(--border-subtle)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--text-tertiary)]" />
              <span className="text-sm text-[var(--text-secondary)]">Loading profiles...</span>
            </div>
          ) : (
            <ProfilePicker
              id="transcribe-profile"
              profiles={profiles}
              value={selectedProfileId}
              onChange={setSelectedProfileId}
            />
          )}
        </div>

        <DialogFooter className="p-6 pt-3 gap-2 sm:justify-between">
          {onCustomize ? (
            <Button
              variant="ghost"
              onClick={() => onCustomize(selectedProfile?.parameters)}
              className="rounded-[var(--radius-btn)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer gap-1.5"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Customize
            </Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button
              variant="ghost"
              onClick={() => onOpenChange(false)}
              className="rounded-[var(--radius-btn)] text-[var(--text-secondary)] hover:bg-[var(--secondary)]"
            >
              Cancel
            </Button>
            <Button
              onClick={() => selectedProfile && onStartTranscription(selectedProfile.parameters, selectedProfile.id)}
              disabled={loading || !selectedProfile}
              className="min-w-[120px] !bg-[var(--brand-gradient)] hover:!opacity-90 !text-black dark:!text-white border-none shadow-lg shadow-orange-500/20"
            >
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Starting...
                </>
              ) : (
                "Transcribe"
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
