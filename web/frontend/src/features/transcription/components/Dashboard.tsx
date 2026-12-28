import { useState, useRef, useEffect } from "react";
import { Header } from "@/components/Header";
import { MainLayout } from "@/components/layout/MainLayout";
import { AudioFilesTable } from "./AudioFilesTable";
import { DragDropOverlay } from "@/components/DragDropOverlay";
import {
	groupFiles,
	prepareMultiTrackFiles,
	hasValidFiles,
	getFileDescription,
	validateMultiTrackFiles
} from "@/utils/fileProcessor";
import { useGlobalUpload } from "@/contexts/GlobalUploadContext";

export function Dashboard() {
	// Get upload functionality from global context
	const { openImport, openMultiTrackDialog } = useGlobalUpload();

	// Drag and drop state (dashboard-specific UI)
	const [isDragging, setIsDragging] = useState(false);
	const [dragCount, setDragCount] = useState(0);
	const [draggedFileGroup, setDraggedFileGroup] = useState<ReturnType<typeof groupFiles> | null>(null);
	const dragCounter = useRef(0);

	const handleTranscribe = () => {
		// Table auto-refreshes when transcription starts via query invalidation
	};

	// "N" opens the Import dialog, unless the person is typing somewhere
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key !== "n" && e.key !== "N") return;
			if (e.metaKey || e.ctrlKey || e.altKey) return;
			const target = e.target as HTMLElement | null;
			if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
			if (document.querySelector('[role="dialog"]')) return;
			e.preventDefault();
			openImport();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [openImport]);

	// Global drag and drop handlers
	useEffect(() => {
		const handleWindowDragEnter = (e: DragEvent) => {
			e.preventDefault();
			e.stopPropagation();
			// The Import dialog has its own drop zone
			if (document.querySelector('[role="dialog"]')) return;
			dragCounter.current++;

			if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
				setIsDragging(true);
				setDragCount(dragCounter.current);

				// Preview files being dragged
				const files = Array.from(e.dataTransfer.items)
					.filter(item => item.kind === 'file')
					.map(item => item.getAsFile())
					.filter((file): file is File => file !== null);

				if (files.length > 0) {
					const fileGroup = groupFiles(files);
					setDraggedFileGroup(fileGroup);
				}
			}
		};

		const handleWindowDragLeave = (e: DragEvent) => {
			e.preventDefault();
			e.stopPropagation();
			dragCounter.current--;

			if (dragCounter.current === 0) {
				setIsDragging(false);
				setDragCount(0);
				setDraggedFileGroup(null);
			}
		};

		const handleWindowDragOver = (e: DragEvent) => {
			e.preventDefault();
			e.stopPropagation();
		};

		const handleWindowDrop = (e: DragEvent) => {
			e.preventDefault();
			e.stopPropagation();
			if (document.querySelector('[role="dialog"]')) {
				dragCounter.current = 0;
				setIsDragging(false);
				return;
			}

			// Reset drag state
			dragCounter.current = 0;
			setIsDragging(false);
			setDragCount(0);
			setDraggedFileGroup(null);

			if (e.dataTransfer?.files) {
				const files = Array.from(e.dataTransfer.files);
				if (files.length === 0) return;

				const fileGroup = groupFiles(files);

				// Validate files
				if (!hasValidFiles(fileGroup)) {
					console.error('Invalid files dropped');
					return;
				}

				// Multi-track projects have their own dialog; everything else
				// goes to the Import dialog so titles and the profile can be
				// checked before anything is uploaded.
				if (fileGroup.type === 'multitrack') {
					const multiTrackFiles = prepareMultiTrackFiles(fileGroup);
					if (multiTrackFiles) {
						openMultiTrackDialog(multiTrackFiles);
					}
				} else {
					openImport({ files });
				}
			}
		};

		window.addEventListener('dragenter', handleWindowDragEnter);
		window.addEventListener('dragleave', handleWindowDragLeave);
		window.addEventListener('dragover', handleWindowDragOver);
		window.addEventListener('drop', handleWindowDrop);

		return () => {
			window.removeEventListener('dragenter', handleWindowDragEnter);
			window.removeEventListener('dragleave', handleWindowDragLeave);
			window.removeEventListener('dragover', handleWindowDragOver);
			window.removeEventListener('drop', handleWindowDrop);
		};
	}, [openImport, openMultiTrackDialog]);

	return (
		<MainLayout
			className="min-h-screen bg-[var(--bg-main)]"
			header={<Header />}
		>
			<AudioFilesTable
				onTranscribe={handleTranscribe}
			/>


			{/* Drag and Drop Overlay */}
			<DragDropOverlay
				isDragging={isDragging}
				dragCount={dragCount}
				fileType={draggedFileGroup?.type}
				fileDescription={draggedFileGroup ? getFileDescription(draggedFileGroup) : undefined}
				errorMessage={draggedFileGroup && !hasValidFiles(draggedFileGroup)
					? (draggedFileGroup.type === 'multitrack'
						? validateMultiTrackFiles([...draggedFileGroup.files, draggedFileGroup.aupFile!]).error
						: "No supported files found")
					: undefined}
			/>
		</MainLayout>
	);
}
