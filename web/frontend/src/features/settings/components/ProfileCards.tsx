import { useState } from "react";
import { Copy, Pencil, Star, Trash2, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ProfileChips } from "@/components/transcription/ProfilePicker";
import type { TranscriptionProfile } from "@/lib/profiles";
import { cn } from "@/lib/utils";

interface ProfileCardsProps {
	profiles: TranscriptionProfile[];
	defaultProfileId?: string;
	loading?: boolean;
	onCreate: () => void;
	onEdit: (profile: TranscriptionProfile) => void;
	onDuplicate: (profile: TranscriptionProfile) => void;
	onMakeDefault: (profile: TranscriptionProfile) => void;
	onDelete: (profile: TranscriptionProfile) => Promise<void>;
}

/** Profiles as cards, so the model, language and speaker setting show at a glance. */
export function ProfileCards({
	profiles,
	defaultProfileId,
	loading,
	onCreate,
	onEdit,
	onDuplicate,
	onMakeDefault,
	onDelete,
}: ProfileCardsProps) {
	const [pendingDelete, setPendingDelete] = useState<TranscriptionProfile | null>(null);

	if (loading) {
		return (
			<div className="grid gap-3 sm:grid-cols-2">
				{[0, 1].map((i) => (
					<div key={i} className="h-36 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] animate-pulse" />
				))}
			</div>
		);
	}

	return (
		<>
			<div className="grid gap-3 sm:grid-cols-2">
				{profiles.map((profile) => {
					const isDefault = profile.id === defaultProfileId;
					return (
						<div
							key={profile.id}
							className={cn(
								"flex flex-col gap-3 p-4 rounded-xl border bg-[var(--bg-card)]",
								isDefault ? "border-[var(--brand-solid)]/50" : "border-[var(--border-subtle)]",
							)}
						>
							<div className="flex items-start gap-2">
								<div className="flex-1 min-w-0">
									<div className="flex items-center gap-2">
										<h4 className="font-semibold text-[var(--text-primary)] truncate">{profile.name}</h4>
										{isDefault && (
											<span className="shrink-0 text-[10px] uppercase tracking-wide font-semibold px-1.5 py-0.5 rounded bg-[var(--brand-light)] text-[var(--brand-solid)]">
												Default
											</span>
										)}
										{profile.parameters?.is_multi_track_enabled && (
											<Users className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" aria-label="Multi-track" />
										)}
									</div>
									{profile.description && (
										<p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2">{profile.description}</p>
									)}
								</div>
							</div>
							<ProfileChips profile={profile} />
							<div className="flex flex-wrap gap-1 mt-auto pt-1 border-t border-[var(--border-subtle)]">
								<CardAction icon={Pencil} label="Edit" onClick={() => onEdit(profile)} />
								<CardAction icon={Copy} label="Duplicate" onClick={() => onDuplicate(profile)} />
								{!isDefault && <CardAction icon={Star} label="Make default" onClick={() => onMakeDefault(profile)} />}
								<CardAction icon={Trash2} label="Delete" danger onClick={() => setPendingDelete(profile)} />
							</div>
						</div>
					);
				})}

				<button
					type="button"
					onClick={onCreate}
					className="flex flex-col items-center justify-center gap-2 p-4 min-h-36 rounded-xl border-2 border-dashed border-[var(--border-subtle)] hover:border-[var(--brand-solid)]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
				>
					<Plus className="h-5 w-5" />
					<span className="text-sm font-medium">New profile</span>
					<span className="text-xs text-[var(--text-tertiary)]">Start from a preset</span>
				</button>
			</div>

			<AlertDialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
				<AlertDialogContent className="glass-card bg-[var(--bg-main)]/90 border-[var(--border-subtle)]">
					<AlertDialogHeader>
						<AlertDialogTitle className="text-[var(--text-primary)]">Delete "{pendingDelete?.name}"?</AlertDialogTitle>
						<AlertDialogDescription className="text-[var(--text-secondary)]">
							Files already transcribed with it keep their transcripts. This can't be undone.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel>Cancel</AlertDialogCancel>
						<AlertDialogAction
							className="bg-red-600 hover:bg-red-700"
							onClick={async () => {
								if (pendingDelete) await onDelete(pendingDelete);
								setPendingDelete(null);
							}}
						>
							Delete
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	);
}

function CardAction({ icon: Icon, label, onClick, danger }: {
	icon: typeof Pencil;
	label: string;
	onClick: () => void;
	danger?: boolean;
}) {
	return (
		<Button
			variant="ghost"
			size="sm"
			onClick={onClick}
			className={cn(
				"h-8 px-2 gap-1.5 text-xs cursor-pointer",
				danger ? "text-[var(--error)] hover:bg-[var(--error)]/10" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
			)}
		>
			<Icon className="h-3.5 w-3.5" />
			{label}
		</Button>
	);
}
