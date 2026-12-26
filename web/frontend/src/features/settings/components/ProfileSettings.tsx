import { useState, useCallback, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ProfileCards } from "./ProfileCards";
import { TranscriptionConfigDialog, type WhisperXParams } from "@/components/TranscriptionConfigDialog";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useTranscriptionProfiles, useDefaultProfile } from "@/features/transcription/hooks/useAudioFiles";
import type { TranscriptionProfile } from "@/lib/profiles";
import { Settings } from "lucide-react";

interface UserSettings {
	auto_transcription_enabled: boolean;
	default_profile_id?: string;
}

type ProfileDialogState =
	| { mode: "create" }
	| { mode: "edit"; profile: TranscriptionProfile }
	| { mode: "duplicate"; profile: TranscriptionProfile };

type ProfilePayload = WhisperXParams & { profileName?: string; profileDescription?: string };

export function ProfileSettings() {
	const { getAuthHeaders } = useAuth();
	const queryClient = useQueryClient();
	const [searchParams, setSearchParams] = useSearchParams();
	const { data: profiles = [], isLoading: isLoadingProfiles } = useTranscriptionProfiles();
	const { data: defaultProfile } = useDefaultProfile();
	const [dialog, setDialog] = useState<ProfileDialogState | null>(null);

	// User settings state
	const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
	const [settingsLoading, setSettingsLoading] = useState(true);
	const [error, setError] = useState("");
	const [success, setSuccess] = useState("");

	const refreshProfiles = useCallback(
		() => queryClient.invalidateQueries({ queryKey: ["transcriptionProfiles"] }),
		[queryClient],
	);

	// "/settings?new=1" (from the profile picker) opens the creator directly
	useEffect(() => {
		if (searchParams.get("new") === "1") {
			setDialog({ mode: "create" });
			const next = new URLSearchParams(searchParams);
			next.delete("new");
			setSearchParams(next, { replace: true });
		}
	}, [searchParams, setSearchParams]);

	// Load user settings on component mount
	useEffect(() => {
		const loadUserSettings = async () => {
			try {
				const response = await fetch("/api/v1/user/settings", {
					headers: getAuthHeaders(),
				});

				if (response.ok) {
					const settings = await response.json();
					setUserSettings(settings);
				} else {
					console.error("Failed to load user settings");
				}
			} catch (error) {
				console.error("Error loading user settings:", error);
			} finally {
				setSettingsLoading(false);
			}
		};

		loadUserSettings();
	}, [getAuthHeaders]);

	// Handle auto-transcription toggle
	const handleAutoTranscriptionToggle = async (enabled: boolean) => {
		setError("");
		setSuccess("");

		try {
			const response = await fetch("/api/v1/user/settings", {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					...getAuthHeaders(),
				},
				body: JSON.stringify({
					auto_transcription_enabled: enabled,
				}),
			});

			if (response.ok) {
				const updatedSettings = await response.json();
				setUserSettings(updatedSettings);
				setSuccess(`Auto-transcription ${enabled ? "enabled" : "disabled"} successfully!`);
			} else {
				const errorData = await response.json();
				setError(errorData.error || "Failed to update setting");
			}
		} catch (error) {
			console.error("Error updating auto-transcription setting:", error);
			setError("Network error. Please try again.");
		}
	};


	const handleMakeDefault = useCallback(async (profile: TranscriptionProfile) => {
		setError("");
		const res = await fetch("/api/v1/user/default-profile", {
			method: "POST",
			headers: { "Content-Type": "application/json", ...getAuthHeaders() },
			body: JSON.stringify({ profile_id: profile.id }),
		});
		if (res.ok) {
			setSuccess(`"${profile.name}" is now the default profile.`);
			refreshProfiles();
		} else {
			setError("Couldn't set the default profile.");
		}
	}, [getAuthHeaders, refreshProfiles]);

	const handleDelete = useCallback(async (profile: TranscriptionProfile) => {
		setError("");
		const res = await fetch(`/api/v1/profiles/${profile.id}`, {
			method: "DELETE",
			headers: getAuthHeaders(),
		});
		if (res.ok) {
			setSuccess(`Deleted "${profile.name}".`);
			refreshProfiles();
		} else {
			setError(`Couldn't delete "${profile.name}".`);
		}
	}, [getAuthHeaders, refreshProfiles]);

	const handleProfileSaved = useCallback(async (payload: ProfilePayload) => {
		if (!dialog) return;
		const name = (payload.profileName || "").trim();
		const description = (payload.profileDescription || "").trim();
		if (!name) return;

		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		const { profileName: _pn, profileDescription: _pd, ...parameters } = payload;
		const body = { name, description: description || undefined, parameters };

		const editing = dialog.mode === "edit" ? dialog.profile : null;
		const res = editing
			? await fetch(`/api/v1/profiles/${editing.id}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json", ...getAuthHeaders() },
				body: JSON.stringify({ ...body, id: editing.id, is_default: editing.is_default }),
			})
			: await fetch(`/api/v1/profiles`, {
				method: "POST",
				headers: { "Content-Type": "application/json", ...getAuthHeaders() },
				body: JSON.stringify(body),
			});

		if (!res.ok) {
			const data = await res.json().catch(() => ({}));
			setError(data.error || `Couldn't save the profile (${res.status}).`);
			return;
		}
		setError("");
		setSuccess(editing ? `Saved "${name}".` : `Created "${name}".`);
		setDialog(null);
		refreshProfiles();
	}, [dialog, getAuthHeaders, refreshProfiles]);

	return (
		<div className="space-y-6">
			{/* Error/Success Messages */}
			{error && (
				<div className="bg-[var(--error)]/10 border border-[var(--error)]/20 rounded-lg p-3">
					<p className="text-[var(--error)] text-sm">{error}</p>
				</div>
			)}

			{success && (
				<div className="bg-[var(--success-translucent)] border border-[var(--success-solid)]/20 rounded-lg p-3">
					<p className="text-[var(--success-solid)] text-sm">{success}</p>
				</div>
			)}

			{/* Auto-Transcription Settings */}
			<div className="bg-[var(--bg-main)]/50 border border-[var(--border-subtle)] rounded-[var(--radius-card)] p-4 sm:p-6 shadow-sm">
				<div className="mb-4">
					<div className="flex items-center space-x-2 mb-2">
						<Settings className="h-5 w-5 text-[var(--brand-solid)]" />
						<h3 className="text-lg font-medium text-[var(--text-primary)]">Auto-Transcription</h3>
					</div>
					<p className="text-sm text-[var(--text-secondary)]">
						Configure automatic transcription behavior for uploaded files.
					</p>
				</div>

				{settingsLoading ? (
					<div className="flex items-center space-x-2 py-4">
						<div className="animate-spin rounded-full h-4 w-4 border-b-2 border-carbon-600 dark:border-carbon-400"></div>
						<span className="text-sm text-carbon-600 dark:text-carbon-400">Loading settings...</span>
					</div>
				) : (
					<div className="flex items-center justify-between py-2">
						<div>
							<Label htmlFor="auto-transcription" className="text-[var(--text-primary)] font-medium">
								Automatic Transcription on Upload
							</Label>
							<p className="text-sm text-[var(--text-secondary)] mt-1">
								Queues files uploaded through the API or CLI with your default profile. In the app, choose this in the Import dialog each time.
							</p>
						</div>
						<Switch
							id="auto-transcription"
							checked={userSettings?.auto_transcription_enabled || false}
							onCheckedChange={handleAutoTranscriptionToggle}
							disabled={settingsLoading}
						/>
					</div>
				)}
			</div>

			{/* Transcription Profiles */}
			<div className="bg-[var(--bg-main)]/50 border border-[var(--border-subtle)] rounded-[var(--radius-card)] p-4 sm:p-6 shadow-sm">
				<div className="mb-4">
					<h3 className="text-lg font-medium text-[var(--text-primary)]">Transcription profiles</h3>
					<p className="text-sm text-[var(--text-secondary)] mt-1">
						A profile is a saved set of model, language and speaker settings. The default one is picked first when you import or transcribe.
					</p>
				</div>

				<ProfileCards
					profiles={profiles}
					defaultProfileId={defaultProfile?.id ?? profiles.find((p) => p.is_default)?.id}
					loading={isLoadingProfiles}
					onCreate={() => setDialog({ mode: "create" })}
					onEdit={(profile) => setDialog({ mode: "edit", profile })}
					onDuplicate={(profile) => setDialog({ mode: "duplicate", profile })}
					onMakeDefault={handleMakeDefault}
					onDelete={handleDelete}
				/>
			</div>

			<TranscriptionConfigDialog
				open={!!dialog}
				onOpenChange={(open) => { if (!open) setDialog(null); }}
				onStartTranscription={handleProfileSaved}
				isProfileMode={true}
				isEditing={dialog?.mode === "edit"}
				showPresets={dialog?.mode === "create"}
				isMultiTrack={dialog && dialog.mode !== "create" ? !!dialog.profile.parameters?.is_multi_track_enabled : false}
				initialParams={dialog && dialog.mode !== "create" ? dialog.profile.parameters : undefined}
				initialName={dialog?.mode === "edit" ? dialog.profile.name : dialog?.mode === "duplicate" ? `${dialog.profile.name} (copy)` : ""}
				initialDescription={dialog && dialog.mode !== "create" ? dialog.profile.description : ""}
			/>
		</div>
	);
}
