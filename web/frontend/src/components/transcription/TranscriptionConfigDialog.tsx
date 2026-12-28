import { useState, useEffect, memo } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, Check, XCircle, ArrowLeft, AlertTriangle, Plus, Trash2, ArrowRight } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/features/auth/hooks/useAuth";
import {
    FormField, Section, InfoBanner, SelectField, SwitchField, SliderField, AdvancedAccordion,
    inputClassName,
} from "@/components/transcription/FormHelpers";
import { parseRules, serializeRules, type ReplaceRule } from "@/lib/textEdit";
import {
    DEFAULT_PARAMS, LANGUAGES, PROFILE_PRESETS, paramsFromPreset, summarizeParams, checkParams,
    type WhisperXParams,
} from "@/lib/profiles";

export type { WhisperXParams };

// ============================================================================
// Types & Constants
// ============================================================================


interface TranscriptionConfigDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onStartTranscription: (params: WhisperXParams & { profileName?: string; profileDescription?: string; saveAsProfileName?: string }) => void;
    loading?: boolean;
    isProfileMode?: boolean;
    initialParams?: WhisperXParams;
    initialName?: string;
    initialDescription?: string;
    isMultiTrack?: boolean;
    title?: string;
    /** Profile mode: editing an existing profile (changes the title) */
    isEditing?: boolean;
    /** Profile mode: start by picking a preset */
    showPresets?: boolean;
    /** Transcribe mode: offer to save the settings as a new profile */
    allowSaveAsProfile?: boolean;
}


const WHISPER_MODELS = [
    "tiny", "tiny.en", "base", "base.en", "small", "small.en",
    "medium", "medium.en", "large", "large-v1", "large-v2", "large-v3"
];


const CANARY_LANGUAGES = [
    { value: "en", label: "English" },
    { value: "de", label: "German" },
    { value: "es", label: "Spanish" },
    { value: "fr", label: "French" },
];

const PARAM_DESCRIPTIONS = {
    model: "Size of the Whisper model. Larger = more accurate but slower.",
    language: "Source language. Auto-detect works for most cases.",
    task: "Transcribe in original language or translate to English.",
    device: "CPU (universal), GPU (faster, CUDA required), or AUTO.",
    compute_type: "Float16 (faster), Float32 (accurate), Int8 (fastest).",
    batch_size: "Segments processed at once. Higher = faster but more memory.",
    diarize: "Identify and separate different speakers.",
    diarize_model: "Pyannote (accurate, needs HF token) or NVIDIA Sortformer (up to 4 speakers).",
    temperature: "0 = deterministic, higher = more creative.",
    beam_size: "Search beams. Higher = better quality but slower.",
    vad_method: "Voice detection: Pyannote (accurate) or Silero (fast).",
    initial_prompt: "Context text to guide transcription style.",
    hf_token: "Required for Pyannote diarization models.",
    vad_onset: "Voice detection sensitivity. Lower values (0.3-0.4) catch quieter/distant speakers.",
    vad_offset: "Speech ending sensitivity. Lower values detect speech endings more precisely.",
};

// ============================================================================
// Main Component
// ============================================================================

export const TranscriptionConfigDialog = memo(function TranscriptionConfigDialog({
    open,
    onOpenChange,
    onStartTranscription,
    loading = false,
    isProfileMode = false,
    initialParams,
    initialName = "",
    initialDescription = "",
    isMultiTrack = false,
    title,
    isEditing,
    showPresets = false,
    allowSaveAsProfile = false,
}: TranscriptionConfigDialogProps) {
    const [params, setParams] = useState<WhisperXParams>(DEFAULT_PARAMS);
    const [profileName, setProfileName] = useState("");
    const [profileDescription, setProfileDescription] = useState("");
    const [step, setStep] = useState<"preset" | "form">("form");
    const [saveAsProfile, setSaveAsProfile] = useState(false);
    const [saveAsName, setSaveAsName] = useState("");

    // OpenAI validation state
    const [isValidating, setIsValidating] = useState(false);
    const [validationStatus, setValidationStatus] = useState<'idle' | 'valid' | 'invalid'>('idle');
    const [validationMessage, setValidationMessage] = useState("");
    const { getAuthHeaders } = useAuth();
    const [availableModels, setAvailableModels] = useState<string[]>(["whisper-1"]);

    // Reset when dialog opens
    useEffect(() => {
        if (open) {
            const baseParams = initialParams || DEFAULT_PARAMS;
            setParams({
                ...baseParams,
                is_multi_track_enabled: isMultiTrack,
                diarize: isMultiTrack ? false : baseParams.diarize
            });
            setProfileName(initialName);
            setProfileDescription(initialDescription);
            setStep(showPresets && isProfileMode ? "preset" : "form");
            setSaveAsProfile(false);
            setSaveAsName("");
        }
    }, [open, initialParams, initialName, initialDescription, isMultiTrack, showPresets, isProfileMode]);

    const choosePreset = (presetId: string) => {
        const preset = PROFILE_PRESETS.find((p) => p.id === presetId);
        if (!preset) return;
        const next = paramsFromPreset(preset);
        setParams({ ...next, is_multi_track_enabled: isMultiTrack, diarize: isMultiTrack ? false : next.diarize });
        if (preset.id !== "blank" && !profileName.trim()) {
            setProfileName(preset.name);
            setProfileDescription(preset.description);
        }
        setStep("form");
    };

    const checks = checkParams(params);
    const chips = summarizeParams(params);

    const updateParam = <K extends keyof WhisperXParams>(key: K, value: WhisperXParams[K]) => {
        setParams(prev => {
            const newParams = { ...prev, [key]: value };
            if (key === 'model_family' && value === 'whisper') {
                newParams.diarize_model = 'pyannote';
            }
            return newParams;
        });
    };

    const validateAPIKey = async () => {
        setIsValidating(true);
        setValidationStatus('idle');
        try {
            const response = await fetch('/api/v1/config/openai/validate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                body: JSON.stringify({ api_key: params.api_key }),
            });
            const data = await response.json();
            if (response.ok && data.valid) {
                setValidationStatus('valid');
                setAvailableModels(data.models || ["whisper-1"]);
                setValidationMessage("API key validated");
            } else {
                setValidationStatus('invalid');
                setValidationMessage(data.error || "Invalid API key");
            }
        } catch {
            setValidationStatus('invalid');
            setValidationMessage("Validation failed");
        } finally {
            setIsValidating(false);
        }
    };

    const handleSubmit = () => {
        if (checks.errors.length > 0) return;
        if (isProfileMode) {
            onStartTranscription({ ...params, profileName, profileDescription });
        } else if (allowSaveAsProfile && saveAsProfile && saveAsName.trim()) {
            onStartTranscription({ ...params, saveAsProfileName: saveAsName.trim() });
        } else {
            onStartTranscription(params);
        }
    };

    const dialogTitle = title || (isProfileMode
        ? ((isEditing ?? !!initialName) ? `Edit "${initialName}"` : "New profile")
        : "Transcription Settings"
    );

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="max-w-full sm:max-w-2xl w-[calc(100vw-1rem)] max-h-[90vh] overflow-hidden flex flex-col p-0 gap-0 bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl"
                style={{ boxShadow: 'var(--shadow-float)' }}
            >
                {/* Header */}
                <DialogHeader className="px-6 pt-6 pb-4 border-b border-[var(--border-subtle)]">
                    <DialogTitle className="text-xl font-semibold text-[var(--text-primary)]">
                        {dialogTitle}
                    </DialogTitle>
                    <DialogDescription className="text-[var(--text-secondary)] text-sm mt-1">
                        {step === "preset"
                            ? "Start from a preset. You can change every setting on the next step."
                            : isProfileMode
                                ? "Configure and save your transcription settings."
                                : "Choose a model and configure transcription parameters."
                        }
                    </DialogDescription>
                    {step === "form" && chips.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-2" aria-label="Summary of these settings">
                            {chips.map((chip) => (
                                <span key={chip} className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--brand-light)] text-[var(--brand-solid)]">
                                    {chip}
                                </span>
                            ))}
                        </div>
                    )}
                </DialogHeader>

                {step === "preset" ? (
                    <div className="flex-1 overflow-y-auto px-6 py-6 grid gap-3 sm:grid-cols-2">
                        {PROFILE_PRESETS.map((preset) => (
                            <button
                                key={preset.id}
                                type="button"
                                onClick={() => choosePreset(preset.id)}
                                className="text-left p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-main)] hover:border-[var(--brand-solid)]/60 transition-colors cursor-pointer space-y-2"
                            >
                                <div className="font-medium text-sm text-[var(--text-primary)]">{preset.name}</div>
                                <div className="text-xs text-[var(--text-secondary)]">{preset.description}</div>
                                <div className="flex flex-wrap gap-1">
                                    {summarizeParams(paramsFromPreset(preset)).map((chip) => (
                                        <span key={chip} className="px-1.5 py-0.5 rounded-full text-[10px] bg-[var(--bg-card)] border border-[var(--border-subtle)] text-[var(--text-tertiary)]">{chip}</span>
                                    ))}
                                </div>
                            </button>
                        ))}
                    </div>
                ) : (<>

                {/* Scrollable Content */}
                <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">

                    {/* Profile Name/Description (if profile mode) */}
                    {isProfileMode && (
                        <div className="p-4 bg-[var(--bg-main)] rounded-xl border border-[var(--border-subtle)] space-y-4">
                            <FormField label="Profile Name" htmlFor="profileName">
                                <Input
                                    id="profileName"
                                    value={profileName}
                                    onChange={(e) => setProfileName(e.target.value)}
                                    placeholder="My transcription profile"
                                    className={inputClassName}
                                    required
                                />
                            </FormField>
                            <FormField label="Description" htmlFor="profileDesc" optional>
                                <Textarea
                                    id="profileDesc"
                                    value={profileDescription}
                                    onChange={(e) => setProfileDescription(e.target.value)}
                                    placeholder="Describe this profile..."
                                    className={`${inputClassName} resize-none min-h-[80px]`}
                                    rows={2}
                                />
                            </FormField>
                        </div>
                    )}

                    {/* Model Family Selection */}
                    <SelectField
                        label="Model Family"
                        description="Choose the AI model for transcription. Each has different capabilities and requirements."
                        value={params.model_family}
                        onValueChange={(v) => updateParam('model_family', v)}
                        options={[
                            { value: "whisper", label: "Whisper" },
                            { value: "nvidia_parakeet", label: "NVIDIA Parakeet" },
                            { value: "nvidia_canary", label: "NVIDIA Canary" },
                            { value: "mistral_voxtral", label: "Mistral Voxtral" },
                            { value: "openai", label: "OpenAI" },
                        ]}
                    />

                    {/* Multi-track notice */}
                    {isMultiTrack && (
                        <InfoBanner variant="info" title="Multi-track Audio Detected">
                            Each audio track will be transcribed separately. Speaker diarization is disabled.
                        </InfoBanner>
                    )}

                    {/* Model-Specific Configuration */}
                    {params.model_family === "whisper" && (
                        <WhisperConfig params={params} updateParam={updateParam} isMultiTrack={isMultiTrack} />
                    )}
                    {params.model_family === "nvidia_parakeet" && (
                        <ParakeetConfig params={params} updateParam={updateParam} isMultiTrack={isMultiTrack} />
                    )}
                    {params.model_family === "nvidia_canary" && (
                        <CanaryConfig params={params} updateParam={updateParam} isMultiTrack={isMultiTrack} />
                    )}
                    {params.model_family === "openai" && (
                        <OpenAIConfig
                            params={params} updateParam={updateParam}
                            isValidating={isValidating} validationStatus={validationStatus}
                            validationMessage={validationMessage} availableModels={availableModels}
                            onValidate={validateAPIKey}
                        />
                    )}
                    {params.model_family === "mistral_voxtral" && (
                        <VoxtralConfig params={params} updateParam={updateParam} />
                    )}

                    <TranscriptFixesSection params={params} updateParam={updateParam} />
                </div>

                {/* Checks and "save as profile" */}
                {(checks.errors.length > 0 || checks.warnings.length > 0 || (allowSaveAsProfile && !isProfileMode)) && (
                    <div className="px-6 py-3 border-t border-[var(--border-subtle)] space-y-2">
                        {checks.errors.map((msg) => (
                            <p key={msg} className="flex gap-2 text-xs text-[var(--error)]"><XCircle className="h-4 w-4 shrink-0" />{msg}</p>
                        ))}
                        {checks.warnings.map((msg) => (
                            <p key={msg} className="flex gap-2 text-xs text-[var(--warning)]"><AlertTriangle className="h-4 w-4 shrink-0" />{msg}</p>
                        ))}
                        {allowSaveAsProfile && !isProfileMode && (
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                <label className="flex items-center gap-2 text-sm text-[var(--text-primary)] cursor-pointer shrink-0">
                                    <Checkbox checked={saveAsProfile} onCheckedChange={(v) => setSaveAsProfile(v === true)} />
                                    Save as a new profile
                                </label>
                                {saveAsProfile && (
                                    <Input
                                        value={saveAsName}
                                        onChange={(e) => setSaveAsName(e.target.value)}
                                        placeholder="Profile name"
                                        aria-label="New profile name"
                                        className={`${inputClassName} h-9`}
                                    />
                                )}
                            </div>
                        )}
                    </div>
                )}
                </>)}

                {/* Footer */}
                <DialogFooter className="px-6 py-4 border-t border-[var(--border-subtle)] gap-3 sm:gap-2">
                    {step === "form" && showPresets && isProfileMode && (
                        <Button
                            variant="ghost"
                            onClick={() => setStep("preset")}
                            className="rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-main)] cursor-pointer sm:mr-auto gap-1.5"
                        >
                            <ArrowLeft className="h-4 w-4" /> Presets
                        </Button>
                    )}
                    <Button
                        variant="ghost"
                        onClick={() => onOpenChange(false)}
                        className="rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-main)] cursor-pointer"
                    >
                        Cancel
                    </Button>
                    {step === "form" && <Button
                        onClick={handleSubmit}
                        disabled={loading || checks.errors.length > 0 || (isProfileMode && !profileName.trim()) || (saveAsProfile && !saveAsName.trim())}
                        className="rounded-xl text-white cursor-pointer bg-gradient-to-r from-[#FFAB40] to-[#FF3D00] hover:opacity-90 active:scale-[0.98] transition-all shadow-lg shadow-orange-500/20"
                    >
                        {loading ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Starting...
                            </>
                        ) : (
                            isProfileMode ? "Save profile" : (saveAsProfile ? "Save and transcribe" : "Transcribe")
                        )}
                    </Button>}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
});

// ============================================================================
// Shared Diarization Section
// ============================================================================

function DiarizationSection({ id, params, updateParam, description }: {
    id: string;
    params: WhisperXParams;
    updateParam: <K extends keyof WhisperXParams>(key: K, value: WhisperXParams[K]) => void;
    description?: string;
}) {
    return (
        <Section title="Speaker Diarization" description={description}>
            <div className="space-y-4">
                <SwitchField id={id} label="Enable speaker identification" checked={params.diarize} onCheckedChange={(v) => updateParam('diarize', v)} />

                {params.diarize && (
                    <div className="p-4 bg-[var(--bg-main)] rounded-xl border border-[var(--border-subtle)] space-y-4">
                        <SelectField
                            label="Diarization Model"
                            value={params.diarize_model}
                            onValueChange={(v) => updateParam('diarize_model', v)}
                            options={[
                                { value: "pyannote", label: "Pyannote" },
                                { value: "nvidia_sortformer", label: "NVIDIA Sortformer" },
                            ]}
                        />

                        <div className="grid grid-cols-2 gap-4">
                            <FormField label="Min Speakers" optional>
                                <Input
                                    type="number" min={1} max={20} placeholder="Auto"
                                    value={params.min_speakers || ""}
                                    onChange={(e) => updateParam('min_speakers', e.target.value ? parseInt(e.target.value) : undefined)}
                                    className={inputClassName}
                                />
                            </FormField>
                            <FormField label="Max Speakers" optional>
                                <Input
                                    type="number" min={1} max={20} placeholder="Auto"
                                    value={params.max_speakers || ""}
                                    onChange={(e) => updateParam('max_speakers', e.target.value ? parseInt(e.target.value) : undefined)}
                                    className={inputClassName}
                                />
                            </FormField>
                        </div>

                        {params.diarize_model === "pyannote" && (
                            <>
                                <FormField label="Hugging Face Token" description={PARAM_DESCRIPTIONS.hf_token}>
                                    <Input
                                        type="password" placeholder="hf_..."
                                        value={params.hf_token || ""}
                                        onChange={(e) => updateParam('hf_token', e.target.value || undefined)}
                                        className={inputClassName}
                                    />
                                </FormField>

                                <div className="pt-3 border-t border-[var(--border-subtle)]">
                                    <p className="text-xs text-[var(--text-tertiary)] mb-3">Voice Detection Tuning (for noisy/distant audio)</p>
                                    <div className="grid grid-cols-2 gap-4">
                                        <FormField label="VAD Onset" description={PARAM_DESCRIPTIONS.vad_onset}>
                                            <Input
                                                type="number" min={0.1} max={0.9} step={0.05}
                                                value={params.vad_onset}
                                                onChange={(e) => updateParam('vad_onset', parseFloat(e.target.value) || 0.5)}
                                                className={inputClassName}
                                            />
                                        </FormField>
                                        <FormField label="VAD Offset" description={PARAM_DESCRIPTIONS.vad_offset}>
                                            <Input
                                                type="number" min={0.1} max={0.9} step={0.05}
                                                value={params.vad_offset}
                                                onChange={(e) => updateParam('vad_offset', parseFloat(e.target.value) || 0.363)}
                                                className={inputClassName}
                                            />
                                        </FormField>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>
        </Section>
    );
}

// ============================================================================
// Model-Specific Configuration Components
// ============================================================================

interface ConfigProps {
    params: WhisperXParams;
    updateParam: <K extends keyof WhisperXParams>(key: K, value: WhisperXParams[K]) => void;
    isMultiTrack?: boolean;
}

/**
 * Shared by every model: names the model should spell right, and words to fix
 * automatically in every transcript made with this configuration.
 */
function TranscriptFixesSection({ params, updateParam }: ConfigProps) {
    const [rules, setRules] = useState<ReplaceRule[]>(() => parseRules(params.text_replacements));
    // Pick up rules loaded after this section first rendered (e.g. editing a saved profile)
    const [seen, setSeen] = useState(params.text_replacements);
    if (params.text_replacements !== seen) {
        setSeen(params.text_replacements);
        if (serializeRules(rules) !== params.text_replacements) setRules(parseRules(params.text_replacements));
    }
    const usesPrompt = params.model_family === "whisper" || params.model_family === "openai";

    const update = (next: ReplaceRule[]) => {
        setRules(next);
        updateParam('text_replacements', serializeRules(next));
    };

    return (
        <Section
            title="Names and corrections"
            description="Help the transcript get names, products and jargon right."
        >
            <FormField
                label="Vocabulary"
                optional
                description={usesPrompt
                    ? "Names and terms, separated by commas. The model is nudged to spell them this way, and AI cleanup uses them too."
                    : "Names and terms, separated by commas. This model can't take a word list, but AI cleanup uses it."}
            >
                <Textarea
                    placeholder="e.g. Scriberr, Đà Nẵng, OKR, Kubernetes"
                    value={params.initial_prompt || ""}
                    onChange={(e) => updateParam('initial_prompt', e.target.value || undefined)}
                    className={`${inputClassName} resize-none min-h-[64px]`}
                    rows={2}
                />
            </FormField>

            <FormField
                label="Fix words automatically"
                optional
                description="Every transcript made with this configuration gets these replacements as soon as it finishes. Whole words only, any capitalization."
            >
                <div className="space-y-2">
                    {rules.map((r, i) => (
                        <div key={i} className="flex items-center gap-2">
                            <Input
                                value={r.from} placeholder="Heard as" aria-label={`Rule ${i + 1}: heard as`}
                                onChange={(e) => update(rules.map((x, k) => (k === i ? { ...x, from: e.target.value } : x)))}
                                className={`${inputClassName} flex-1`}
                            />
                            <ArrowRight className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]" />
                            <Input
                                value={r.to} placeholder="Write as" aria-label={`Rule ${i + 1}: write as`}
                                onChange={(e) => update(rules.map((x, k) => (k === i ? { ...x, to: e.target.value } : x)))}
                                className={`${inputClassName} flex-1`}
                            />
                            <Button
                                type="button" variant="ghost" size="icon" aria-label={`Remove rule ${i + 1}`}
                                onClick={() => update(rules.filter((_, k) => k !== i))}
                                className="shrink-0 h-9 w-9 text-[var(--text-tertiary)] hover:text-[var(--error)]"
                            >
                                <Trash2 className="h-4 w-4" />
                            </Button>
                        </div>
                    ))}
                    <Button
                        type="button" variant="outline" size="sm"
                        onClick={() => setRules([...rules, { from: "", to: "" }])}
                        className="rounded-full gap-1.5 border-[var(--border-subtle)]"
                    >
                        <Plus className="h-4 w-4" /> Add a word
                    </Button>
                </div>
            </FormField>
        </Section>
    );
}

function WhisperConfig({ params, updateParam, isMultiTrack }: ConfigProps) {
    return (
        <div className="space-y-6">
            <Section title="Model Settings">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <SelectField label="Model Size" description={PARAM_DESCRIPTIONS.model} value={params.model} onValueChange={(v) => updateParam('model', v)} options={WHISPER_MODELS} />
                    <SelectField label="Language" description={PARAM_DESCRIPTIONS.language} value={params.language || "auto"} onValueChange={(v) => updateParam('language', v === "auto" ? undefined : v)} options={LANGUAGES} />
                    <SelectField label="Task" description={PARAM_DESCRIPTIONS.task} value={params.task} onValueChange={(v) => updateParam('task', v)} options={[{ value: "transcribe", label: "Transcribe" }, { value: "translate", label: "Translate to English" }]} />
                    <SelectField label="Device" description={PARAM_DESCRIPTIONS.device} value={params.device} onValueChange={(v) => updateParam('device', v)} options={[{ value: "cpu", label: "CPU" }, { value: "cuda", label: "GPU (CUDA)" }]} />
                </div>
            </Section>

            {!isMultiTrack && (
                <DiarizationSection id="diarize" params={params} updateParam={updateParam} description="Identify and separate different speakers in the audio" />
            )}

            <AdvancedAccordion>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <SelectField label="Compute Type" description={PARAM_DESCRIPTIONS.compute_type} value={params.compute_type} onValueChange={(v) => updateParam('compute_type', v)} options={[{ value: "float32", label: "Float32 (Accurate)" }, { value: "float16", label: "Float16 (Fast)" }, { value: "int8", label: "Int8 (Fastest)" }]} />
                    <FormField label="Batch Size" description={PARAM_DESCRIPTIONS.batch_size}>
                        <Input type="number" min={1} max={64} value={params.batch_size} onChange={(e) => updateParam('batch_size', parseInt(e.target.value) || 8)} className={inputClassName} />
                    </FormField>
                    <FormField label="Beam Size" description={PARAM_DESCRIPTIONS.beam_size}>
                        <Input type="number" min={1} max={10} value={params.beam_size} onChange={(e) => updateParam('beam_size', parseInt(e.target.value) || 5)} className={inputClassName} />
                    </FormField>
                    <FormField label="Temperature" description={PARAM_DESCRIPTIONS.temperature}>
                        <Input type="number" min={0} max={1} step={0.1} value={params.temperature} onChange={(e) => updateParam('temperature', parseFloat(e.target.value) || 0)} className={inputClassName} />
                    </FormField>
                </div>

                <SwitchField id="suppress_numerals" label="Suppress numerals (write numbers as words)" checked={params.suppress_numerals} onCheckedChange={(v) => updateParam('suppress_numerals', v)} />

                <div className="pt-2 border-t border-[var(--border-subtle)] space-y-4">
                    <SwitchField id="no_align" label="Skip word alignment (faster, less precise timestamps)" checked={params.no_align} onCheckedChange={(v) => updateParam('no_align', v)} />

                    {!params.no_align && (
                        <FormField label="Custom Alignment Model" description="WhisperX-compatible alignment model (e.g., KBLab/wav2vec2-large-voxrex-swedish). Leave empty for default." optional>
                            <Input
                                placeholder="model/path or HuggingFace ID"
                                value={params.align_model || ""}
                                onChange={(e) => updateParam('align_model', e.target.value || undefined)}
                                className={inputClassName}
                            />
                        </FormField>
                    )}
                </div>
            </AdvancedAccordion>
        </div>
    );
}

function ParakeetConfig({ params, updateParam, isMultiTrack }: ConfigProps) {
    return (
        <div className="space-y-6">
            <Section title="Audio Context" description="Configure how much context the model uses for long audio files">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                    <SliderField label="Left Context" value={params.attention_context_left} onValueChange={(v) => updateParam('attention_context_left', v)} min={64} max={512} step={64} />
                    <SliderField label="Right Context" value={params.attention_context_right} onValueChange={(v) => updateParam('attention_context_right', v)} min={64} max={512} step={64} />
                </div>
            </Section>

            {!isMultiTrack && (
                <DiarizationSection id="parakeet_diarize" params={params} updateParam={updateParam} />
            )}
        </div>
    );
}

function CanaryConfig({ params, updateParam, isMultiTrack }: ConfigProps) {
    return (
        <div className="space-y-6">
            <Section title="Language Settings">
                <SelectField label="Source Language" value={params.language || "en"} onValueChange={(v) => updateParam('language', v)} options={CANARY_LANGUAGES} />
            </Section>

            {!isMultiTrack && (
                <DiarizationSection id="canary_diarize" params={params} updateParam={updateParam} />
            )}
        </div>
    );
}

interface OpenAIConfigProps extends ConfigProps {
    isValidating: boolean;
    validationStatus: 'idle' | 'valid' | 'invalid';
    validationMessage: string;
    availableModels: string[];
    onValidate: () => void;
}

function OpenAIConfig({
    params, updateParam,
    isValidating, validationStatus, validationMessage, availableModels, onValidate
}: OpenAIConfigProps) {
    return (
        <div className="space-y-6">
            <Section title="API Configuration">
                <div className="space-y-4">
                    <FormField label="OpenAI API Key" description="Your API key. Leave empty to use server default if configured.">
                        <div className="flex gap-2">
                            <Input
                                type="password" placeholder="sk-..."
                                value={params.api_key || ""}
                                onChange={(e) => updateParam('api_key', e.target.value)}
                                className={`${inputClassName} flex-1`}
                            />
                            <Button
                                variant="outline" onClick={onValidate} disabled={isValidating}
                                className="shrink-0 rounded-xl border-[var(--border-subtle)] cursor-pointer"
                            >
                                {isValidating ? <Loader2 className="h-4 w-4 animate-spin" /> : "Validate"}
                            </Button>
                        </div>
                        {validationStatus !== 'idle' && (
                            <div className={`flex items-center gap-2 text-sm mt-2 ${validationStatus === 'valid' ? 'text-[var(--success-solid)]' : 'text-[var(--error)]'}`}>
                                {validationStatus === 'valid' ? <Check className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                                <span>{validationMessage}</span>
                            </div>
                        )}
                    </FormField>

                    <SelectField label="Model" value={params.model || "whisper-1"} onValueChange={(v) => updateParam('model', v)} options={availableModels} />
                    <SelectField label="Language" value={params.language || "auto"} onValueChange={(v) => updateParam('language', v === "auto" ? undefined : v)} options={LANGUAGES} />
                </div>
            </Section>

            {params.model && params.model !== "whisper-1" && (
                <InfoBanner variant="warning" title="Limited Features">
                    Word-level timestamps are only supported by whisper-1. Synchronized playback won't be available.
                </InfoBanner>
            )}
        </div>
    );
}

function VoxtralConfig({ params, updateParam }: ConfigProps) {
    return (
        <div className="space-y-6">
            <InfoBanner variant="warning" title="Limited Features">
                Voxtral does not support word-level timestamps. Synchronized playback, audio seeking, and timestamp-based features won't be available.
            </InfoBanner>

            <Section title="Language Settings">
                <SelectField label="Language" description="Source language for transcription" value={params.language || "en"} onValueChange={(v) => updateParam('language', v)} options={LANGUAGES} />
            </Section>

            <AdvancedAccordion>
                <FormField label="Max Tokens" description="Maximum number of tokens to generate. Voxtral has a 32k context window and handles up to 30-40 minutes of audio.">
                    <Input
                        type="number" min={1024} max={16384}
                        value={params.max_new_tokens || 8192}
                        onChange={(e) => updateParam('max_new_tokens', parseInt(e.target.value) || 8192)}
                        className={inputClassName}
                    />
                </FormField>
            </AdvancedAccordion>
        </div>
    );
}
