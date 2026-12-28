// Shared transcription-profile helpers: the parameter type, defaults,
// starting presets and a short human-readable summary of a profile.

export interface WhisperXParams {
    model_family: string;
    model: string;
    model_cache_only: boolean;
    model_dir?: string;
    device: string;
    device_index: number;
    batch_size: number;
    compute_type: string;
    threads: number;
    output_format: string;
    verbose: boolean;
    task: string;
    language?: string;
    align_model?: string;
    interpolate_method: string;
    no_align: boolean;
    return_char_alignments: boolean;
    vad_method: string;
    vad_onset: number;
    vad_offset: number;
    chunk_size: number;
    diarize: boolean;
    min_speakers?: number;
    max_speakers?: number;
    diarize_model: string;
    speaker_embeddings: boolean;
    temperature: number;
    best_of: number;
    beam_size: number;
    patience: number;
    length_penalty: number;
    suppress_tokens?: string;
    suppress_numerals: boolean;
    /** Names and terms; sent to the model as its initial prompt and used by AI cleanup */
    initial_prompt?: string;
    /** JSON array of {from, to} rules applied to every finished transcript */
    text_replacements?: string;
    condition_on_previous_text: boolean;
    fp16: boolean;
    temperature_increment_on_fallback: number;
    compression_ratio_threshold: number;
    logprob_threshold: number;
    no_speech_threshold: number;
    max_line_width?: number;
    max_line_count?: number;
    highlight_words: boolean;
    segment_resolution: string;
    hf_token?: string;
    print_progress: boolean;
    attention_context_left: number;
    attention_context_right: number;
    is_multi_track_enabled: boolean;
    api_key?: string;
    max_new_tokens?: number;
}

export const DEFAULT_PARAMS: WhisperXParams = {
    model_family: "whisper",
    model: "small",
    model_cache_only: false,
    device: "cpu",
    device_index: 0,
    batch_size: 8,
    compute_type: "float32",
    threads: 0,
    output_format: "all",
    verbose: true,
    task: "transcribe",
    interpolate_method: "nearest",
    no_align: false,
    return_char_alignments: false,
    vad_method: "pyannote",
    vad_onset: 0.5,
    vad_offset: 0.363,
    chunk_size: 30,
    diarize: false,
    diarize_model: "pyannote",
    speaker_embeddings: false,
    temperature: 0,
    best_of: 5,
    beam_size: 5,
    patience: 1.0,
    length_penalty: 1.0,
    suppress_numerals: false,
    condition_on_previous_text: false,
    fp16: true,
    temperature_increment_on_fallback: 0.2,
    compression_ratio_threshold: 2.4,
    logprob_threshold: -1.0,
    no_speech_threshold: 0.6,
    highlight_words: false,
    segment_resolution: "sentence",
    print_progress: false,
    attention_context_left: 256,
    attention_context_right: 256,
    is_multi_track_enabled: false,
    api_key: "",
};

export const LANGUAGES = [
    { value: "auto", label: "Auto-detect" },
    { value: "af", label: "Afrikaans" },
    { value: "ar", label: "Arabic" },
    { value: "hy", label: "Armenian" },
    { value: "az", label: "Azerbaijani" },
    { value: "be", label: "Belarusian" },
    { value: "bs", label: "Bosnian" },
    { value: "bg", label: "Bulgarian" },
    { value: "ca", label: "Catalan" },
    { value: "zh", label: "Chinese" },
    { value: "hr", label: "Croatian" },
    { value: "cs", label: "Czech" },
    { value: "da", label: "Danish" },
    { value: "nl", label: "Dutch" },
    { value: "en", label: "English" },
    { value: "et", label: "Estonian" },
    { value: "fi", label: "Finnish" },
    { value: "fr", label: "French" },
    { value: "gl", label: "Galician" },
    { value: "de", label: "German" },
    { value: "el", label: "Greek" },
    { value: "he", label: "Hebrew" },
    { value: "hi", label: "Hindi" },
    { value: "hu", label: "Hungarian" },
    { value: "is", label: "Icelandic" },
    { value: "id", label: "Indonesian" },
    { value: "it", label: "Italian" },
    { value: "ja", label: "Japanese" },
    { value: "kn", label: "Kannada" },
    { value: "kk", label: "Kazakh" },
    { value: "ko", label: "Korean" },
    { value: "lv", label: "Latvian" },
    { value: "lt", label: "Lithuanian" },
    { value: "mk", label: "Macedonian" },
    { value: "ms", label: "Malay" },
    { value: "mr", label: "Marathi" },
    { value: "mi", label: "Maori" },
    { value: "ne", label: "Nepali" },
    { value: "no", label: "Norwegian" },
    { value: "fa", label: "Persian" },
    { value: "pl", label: "Polish" },
    { value: "pt", label: "Portuguese" },
    { value: "ro", label: "Romanian" },
    { value: "ru", label: "Russian" },
    { value: "sr", label: "Serbian" },
    { value: "sk", label: "Slovak" },
    { value: "sl", label: "Slovenian" },
    { value: "es", label: "Spanish" },
    { value: "sw", label: "Swahili" },
    { value: "sv", label: "Swedish" },
    { value: "tl", label: "Tagalog" },
    { value: "ta", label: "Tamil" },
    { value: "th", label: "Thai" },
    { value: "tr", label: "Turkish" },
    { value: "uk", label: "Ukrainian" },
    { value: "ur", label: "Urdu" },
    { value: "vi", label: "Vietnamese" },
    { value: "cy", label: "Welsh" },
];

export interface TranscriptionProfile {
    id: string;
    name: string;
    description?: string;
    is_default: boolean;
    parameters: WhisperXParams;
    created_at?: string;
    updated_at?: string;
}

export interface ProfilePreset {
    id: string;
    name: string;
    description: string;
    /** Changes applied on top of DEFAULT_PARAMS */
    params: Partial<WhisperXParams>;
}

export const PROFILE_PRESETS: ProfilePreset[] = [
    {
        id: "quick",
        name: "Quick draft",
        description: "Small, fast model. Good for notes and checking a recording.",
        params: { model_family: "whisper", model: "base", compute_type: "int8" },
    },
    {
        id: "meeting",
        name: "Meeting with several people",
        description: "Separates speakers so the transcript reads as a conversation.",
        params: { model_family: "whisper", model: "small", diarize: true, diarize_model: "pyannote" },
    },
    {
        id: "accurate",
        name: "High accuracy",
        description: "Largest Whisper model. Slower, best for important recordings.",
        params: { model_family: "whisper", model: "large-v3", beam_size: 5 },
    },
    {
        id: "vietnamese-meeting",
        name: "Vietnamese meeting",
        description: "Large model, language set to Vietnamese, speakers separated.",
        params: { model_family: "whisper", model: "large-v3", language: "vi", diarize: true, diarize_model: "pyannote" },
    },
    {
        id: "openai",
        name: "OpenAI API",
        description: "Runs in the cloud with your OpenAI key. Nothing to download.",
        params: { model_family: "openai", model: "whisper-1" },
    },
    {
        id: "blank",
        name: "Start from scratch",
        description: "Default settings. Pick everything yourself.",
        params: {},
    },
];

export function paramsFromPreset(preset: ProfilePreset): WhisperXParams {
    return { ...DEFAULT_PARAMS, ...preset.params };
}

const FAMILY_LABELS: Record<string, string> = {
    whisper: "Whisper",
    nvidia_parakeet: "Parakeet",
    nvidia_canary: "Canary",
    mistral_voxtral: "Voxtral",
    openai: "OpenAI",
};

export function languageLabel(code?: string): string {
    if (!code || code === "auto") return "Auto language";
    return LANGUAGES.find((l) => l.value === code)?.label ?? code.toUpperCase();
}

/** Short chips that describe a profile, e.g. ["Whisper large-v3", "Vietnamese", "Speakers"]. */
function countRules(raw?: string): number {
    if (!raw) return 0;
    try {
        const v = JSON.parse(raw);
        return Array.isArray(v) ? v.length : 0;
    } catch {
        return 0;
    }
}

export function summarizeParams(params?: Partial<WhisperXParams>): string[] {
    if (!params) return [];
    const chips: string[] = [];
    const family = FAMILY_LABELS[params.model_family ?? ""] ?? params.model_family ?? "";
    const showModel = params.model && (params.model_family === "whisper" || params.model_family === "openai");
    chips.push(showModel ? `${family} ${params.model}` : family);
    chips.push(languageLabel(params.language));
    if (params.task === "translate") chips.push("Translate to English");
    if (params.is_multi_track_enabled) chips.push("Multi-track");
    else if (params.diarize) chips.push("Speakers");
    if (params.device === "cuda") chips.push("GPU");
    if (params.initial_prompt?.trim()) chips.push("Vocabulary");
    const fixes = countRules(params.text_replacements);
    if (fixes) chips.push(`${fixes} word ${fixes === 1 ? "fix" : "fixes"}`);
    return chips.filter(Boolean);
}

export interface ParamCheck {
    /** Block saving or starting */
    errors: string[];
    /** Worth a look, but the server may cover it (e.g. HF_TOKEN set on the server) */
    warnings: string[];
}

/** Checks shown inline before a profile is saved or a job is started. */
export function checkParams(params: WhisperXParams): ParamCheck {
    const errors: string[] = [];
    const warnings: string[] = [];
    if (params.diarize && params.diarize_model === "pyannote" && !params.hf_token?.trim()) {
        warnings.push("Speaker separation with Pyannote needs a Hugging Face token, unless the server already sets HF_TOKEN.");
    }
    if (params.model_family === "openai" && !params.api_key?.trim()) {
        warnings.push("OpenAI needs an API key, unless the server already sets OPENAI_API_KEY.");
    }
    if (params.model_family === "whisper" && params.model?.startsWith("large") && params.device === "cpu") {
        warnings.push("Large models on CPU are slow: about real time or longer. Pick GPU if the server has one.");
    }
    if (
        params.diarize &&
        params.min_speakers !== undefined &&
        params.max_speakers !== undefined &&
        params.min_speakers > params.max_speakers
    ) {
        errors.push("Minimum speakers can't be more than maximum speakers.");
    }
    return { errors, warnings };
}
