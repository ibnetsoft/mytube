'use client'
import { StdSceneAeEditor, useStdSceneAe } from '@/components/StdSceneAeEditor'
import { scriptSceneSpeech, scriptSceneVisual } from '@/lib/stdScriptSceneFields'
import { SubtitleWorkerTransition, SubtitleWorkerTransitionList } from '@/components/SubtitleWorkerTransition'
import { StdFinalSceneEffects, StdFinalScenePlayer } from '@/components/StdFinalSceneEffects'
import StdAeRenderProgress from '@/components/StdAeRenderProgress'
import type { FinalSceneDelivery, FinalScenePlayback } from '@/lib/stdFinalSceneDelivery'
import StdWuxiaMotionControls from '@/components/StdWuxiaMotionControls'
import { WUXIA_MOTIONS, wuxiaMotionValue, wuxiaMotionSpeed, splitWuxiaMotion } from '@/lib/stdWuxiaMotion'
import { WUXIA_TRANSITIONS } from '@/lib/stdWuxiaTransition'
import StdWuxiaScenePreview from '@/components/StdWuxiaScenePreview'
import StdSceneEffectPicker from '@/components/StdSceneEffectPicker'
import { recordedSceneDurations } from '@/lib/stdRecordedSceneClock'
import type { StdSceneEffectMutation, StdSceneEffectDirection } from '@/lib/stdSceneEffectChoice'
import StdWuxiaClipEditor from '@/components/StdWuxiaClipEditor'
import StdSceneClipDialog from '@/components/StdSceneClipDialog'
import { canEditWuxiaClip, wuxiaClipStates } from '@/lib/stdWuxiaClips'
import { correctedWuxiaPackage, isWuxiaMovingtoon, usesStandardSubtitles } from '@/lib/stdWuxiaPresentation'
import { mapVoicePerformance, voicePerformanceKey, elevenLabsVoiceSettings } from '@/lib/stdVoicePerformance'
import { scanDialogueQuoteState } from '@/lib/stdDialogueQuoteState'
import { subtitleSpeakerProgress, missingSpeakerSubtitleIndexes } from '@/lib/stdSubtitleSpeakerProgress'
import { subtitleMouthPreview } from '@/lib/stdMouthPreview'
import { fetchCachedProject } from '@/lib/stdBrowserProjectCache'
import { savedStdOutputStepStatus } from '@/lib/stdOutputStepStatus'
import { listedProjectStepStatus, projectListThumbnailCandidates, advanceProjectListThumbnail } from '@/lib/stdProjectListDisplay'
import { projectListScope, readProjectListSnapshot, writeProjectListSnapshot, clearProjectListSnapshot, saveProjectListTitleTranslations, fetchSharedProjectList } from '@/lib/stdBrowserProjectListCache'
import StdSpeakerCoordinates from '@/components/StdSpeakerCoordinates'
import { subtitleTtsReadiness } from '@/lib/stdTtsReadiness'
import StdTtsReadinessNotice from '@/components/StdTtsReadinessNotice'
import StdNonverbalPlan from '@/components/StdNonverbalPlan'
import StdHorizontalWebtoonMode from '@/components/StdHorizontalWebtoonMode'
import { isNonverbalProject } from '@/lib/stdNonverbal'
import StdScriptWorkerPanel from '@/components/StdScriptWorkerPanel'
import { canUseScriptWorker } from '@/lib/stdScriptWorkerEntitlement'
import TopicSubmissionPanel from '@/components/TopicSubmissionPanel'
import { isComicProject, isWebtoonVideoProject, comicSettingsForProject, comicSettingsWithUploadedVideo } from '@/lib/stdComic'
import { sceneVideoGeneration, videoPromptWithRatio, videoRatioLabels } from '@/lib/stdVideoGeneration'
import { subtitleGain, prepareSpeechPlayback, connectSpeechGain } from '@/lib/stdSpeechGain'
import subtitleFontCatalog from '@/public/fonts/catalog.json'
import { subtitleFontLabel } from '@/lib/stdSubtitleFontLabels'
import { generateNarrationInBatches } from '@/lib/stdNarrationBatch'
import { loadSavedTtsAudio } from '@/lib/stdTtsPlayback'
import { formatTtsErrorMessage } from '@/lib/stdTtsErrorMessage'
import { localizeStdActionError } from '@/lib/stdActionFeedback'
import { localizeSubtitleStatus } from '@/lib/stdSubtitleStatus'
import { isTemplateBackgroundTransparent } from '@/lib/stdTemplateBackground'
import StdBackgroundTts from '@/components/StdBackgroundTts'
import StdTtsNotice, { TtsNotice, ttsNoticeCopy } from '@/components/StdTtsNotice'
import { acknowledgeTtsNotice } from '@/lib/stdTtsNoticeAcknowledgement'
import StdSubmissionNotice, { SubmissionNotice, submissionNoticeCopy } from '@/components/StdSubmissionNotice'
import StdCollapsibleSidebar from '@/components/StdCollapsibleSidebar'
import { stdUiText } from '@/lib/stdUiText'
import { topicUiText } from '@/lib/topicUiText'
import { localizedProjectTitle, localizedTopicTitle, topicSourceTitle } from '@/lib/stdTopicTitle'
import { sceneAePreviewClip, sceneClipTailStyle, playScenePreviewNarration, isWorkerSceneVideo, sceneVideoAssets, loadScenePreviewVideo, syncScenePreviewPlayback } from '@/lib/stdSceneVideo'
import { downloadStdFile } from '@/lib/stdFileDownload'
import { audioAssetRole, backgroundVolume, backgroundWindow, backgroundPlaybackWindow, backgroundEnvelope } from '@/lib/stdAudioMix'
import { isCurrentMediaScope, assetBelongsToProject } from '@/lib/stdMediaScope'
import { mapDialogueAnnotations, splitSubtitleDialogueBlocks } from '@/lib/stdDialogueAnnotations'
import SubtitleSfxEditor from '@/components/SubtitleSfxEditor'
import SubtitleSfxPicker from '@/components/SubtitleSfxPicker'
import SubtitleSfxPreview from '@/components/SubtitleSfxPreview'
import { narrationDurationMatchesTimeline, alignedNarrationSubtitles, bindNarrationPlayback, narrationLoadError, resolveStoredSegmentAudio, isSavedAudioRequiredError, savedAudioRequiredMessage, prepareScenePreviewClip } from '@/lib/stdPreviewAudio'
import BackgroundAudioWaveform from '@/components/BackgroundAudioWaveform'
import VoiceStudioPicker from '@/components/VoiceStudioPicker'
import UnifiedVoiceDialog from '@/components/UnifiedVoiceDialog'
import { voiceDialogCopy, voiceDialogSpeakerName } from '@/lib/voiceDialogLocale'
import { sfxSubtitleIndex } from '@/lib/stdSfxCues'
import SubtitleSpeakerEditor from '@/components/SubtitleSpeakerEditor'
import SubtitleVolumePicker from '@/components/SubtitleVolumePicker'
import StdTemplateOverlay from '@/components/StdTemplateOverlay'
import { templateOverlaySettings } from '@/lib/stdTemplateOverlay'
import { charactersFromPayload } from '@/lib/stdCharacterProtection'
import { subtitleSpeaker, assignSpeakerVoice, confirmSubtitleSpeaker, normalizeSpeakerGender } from '@/lib/stdSpeakerAssignment'
import StdCharacterReferences from '@/components/StdCharacterReferences'
import StdBgmPrompt from '@/components/StdBgmPrompt'
import { persistentThumbnailUrl } from '@/lib/stdThumbnailUrl'
import { thumbnailEditorBackground, renderThumbnailFile, THUMBNAIL_CONTRACT } from '@/lib/stdThumbnailRender'
import StdThumbnailPreview from '@/components/StdThumbnailPreview'
import { VOICE_STUDIO_VOICES, isVoiceStudioVoice } from '@/lib/voiceStudioCatalog'
import {
    directStorageUrl,
    sceneGcsImageAssets,
    prioritizedSceneNumbers,
    selectFallbackAssetsForScenes,
    STD_INITIAL_MEDIA_SCENES,
} from '@/lib/stdMediaLoading'
import {
    isSubtitleTranslationLanguage,
    SUBTITLE_TRANSLATION_LANGUAGES,
    SubtitleTranslationLanguage,
    subtitleTranslationKey,
    translationMapFromBlocks,
    remapSubtitleTranslationMap,
    subtitleTranslationIndexes,
    isSubtitleTranslationFailure,
} from '@/lib/stdSubtitleTranslation'

const SUBTITLE_REVIEW_LANGUAGES = Object.keys(SUBTITLE_TRANSLATION_LANGUAGES) as SubtitleTranslationLanguage[]

const SUBTITLE_REVIEW_COPY: Record<SubtitleTranslationLanguage, {
    code: string
    name: string
    translating: string
    retry: string
    candidate: string
    markDialogue: string
    markNarration: string
    automatic: string
    dialogueVoice: string
    narrationVoice: string
    pending: string
}> = {
    ko: {
        code: 'KO', name: '한국어', translating: '번역 중…', retry: '번역 실패 · 다시 시도',
        candidate: '대사일 수 있음', markDialogue: '대사로 표시', markNarration: '나레이션', automatic: '자동 판별',
        dialogueVoice: '인물 음성', narrationVoice: '나레이션 음성', pending: '번역 대기 중',
    },
    en: {
        code: 'EN', name: '영어', translating: 'Translating…', retry: 'Translation failed · retry',
        candidate: 'Possible dialogue', markDialogue: 'Mark as dialogue', markNarration: 'Narration', automatic: 'Auto detect',
        dialogueVoice: 'Character voice', narrationVoice: 'Narration voice', pending: 'Waiting for translation',
    },
    vi: {
        code: 'VI', name: '베트남어', translating: 'Đang dịch…', retry: 'Dịch thất bại · thử lại',
        candidate: 'Có thể là lời thoại', markDialogue: 'Đánh dấu là lời thoại', markNarration: 'Lời dẫn', automatic: 'Tự động nhận diện',
        dialogueVoice: 'Giọng nhân vật', narrationVoice: 'Giọng thuyết minh', pending: 'Đang chờ bản dịch',
    },
    th: {
        code: 'TH', name: '태국어', translating: 'กำลังแปล…', retry: 'แปลไม่สำเร็จ · ลองอีกครั้ง',
        candidate: 'คาดว่าเป็นบทพูด', markDialogue: 'กำหนดเป็นบทพูด', markNarration: 'คำบรรยาย', automatic: 'ตรวจอัตโนมัติ',
        dialogueVoice: 'เสียงตัวละคร', narrationVoice: 'เสียงบรรยาย', pending: 'รอการแปล',
    },
}

const STD_OFFICIAL_CATEGORIES = [
    { id: 2, name: '옛날이야기', key: 'cat_folktales', language: 'ko' },
    { id: 4, name: '탈북사연', key: 'cat_defector', language: 'ko' },
    { id: 5, name: '한국사연', key: 'cat_korean_stories', language: 'ko' },
    { id: 6, name: '해외감동', key: 'cat_overseas_touching', language: 'ko' },
    { id: 7, name: '무협', key: 'cat_wuxia', language: 'ko' },
    { id: 9, name: '황혼19금', key: 'cat_twilight19', language: 'ko' },
    { id: 12, name: 'English Folktales', key: 'cat_english_folktales', language: 'en' },
    { id: 13, name: '日本昔話', key: 'cat_japanese_folktales', language: 'ja' },
]

const SCENE_TRANSITION_EFFECTS = [
    { id: 'diagonal_wipe', label: '대각선 닦아내기' },
    { id: 'morph', label: '모프' },
    { id: 'darken', label: '어두워지기' },
    { id: 'brighten', label: '밝아지기' },
    { id: 'color_blend', label: '색상 섞기' },
    { id: 'grayscale_fade', label: '흑백 페이드' },
    { id: 'wipe_down', label: '아래로 닦아내기' },
    { id: 'focus', label: '초점 맞추기' },
    { id: 'ripple', label: '물결' },
    { id: 'clockwise', label: '시계 방향' },
    { id: 'blinds', label: '블라인드' },
    { id: 'circle_spread', label: '원형 퍼지기' },
    { id: 'horizontal_lines', label: '가로 실선' },
    { id: 'push', label: '밀어내기' },
    { id: 'zoom', label: '확대' },
    { id: 'wipe_left', label: '왼쪽으로 닦아내기' },
    { id: 'wipe_right', label: '오른쪽으로 닦아내기' },
    { id: 'wipe_up', label: '위로 닦아내기' },
    { id: 'none', label: '없음' },
    { id: 'dissolve', label: '디졸브' },
    { id: 'blur', label: '흐려지기' },
    { id: 'directional_warp', label: '디렉셔널 워프' },
    { id: 'static', label: '지지직' },
    { id: 'mosaic', label: '모자이크' },
] as const

const sceneTransitionLabel = (effectId: string) => (
    WUXIA_TRANSITIONS.find(effect => effect.id === effectId)?.label || SCENE_TRANSITION_EFFECTS.find(effect => effect.id === effectId)?.label || effectId
)



import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
    AlertCircle,
    ArrowRight,
    Check,
    CheckCircle2,
    ChevronDown,
    Clock,
    Combine,
    Copy,
    Download,
    ExternalLink,
    Eye,
    FileAudio,
    FileText,
    Grid,
    Image as ImageIcon,
    LayoutTemplate,
    LogOut,
    Mic,
    MoreVertical,
    Music,
    Pause,
    Pencil,
    Play,
    RefreshCw,
    Save,
    Scissors,
    Send,
    Settings as SettingsIcon,
    Sparkles,
    Trash2,
    Type,
    Upload,
    Video,
    Volume2,
    VolumeX,
    Wand2
} from 'lucide-react'
import { supabase } from '@/lib/supabaseClient'
import { findExactSubtitleScene } from '@/lib/stdSubtitleSceneIntegrity'
import { sceneDirectionBadges } from '@/lib/stdSceneDirection'
import { preserveSubtitleScenes } from '@/lib/stdSubtitleSceneIntegrity'
import { assignSubtitleNarration, subtitleDialogueDisplayParts } from '@/lib/stdSubtitleNarration'
import { createSaveBeforeNavigationGuard } from '@/lib/stdSaveBeforeNavigation'
import { restoreSavedSubtitleSnapshot, splitSourceRecoveryPlaceholders } from '@/lib/stdSubtitleSnapshot'
import { applyRecordedSubtitleTiming } from '@/lib/stdRecordedSubtitleTiming'
import { createSubtitleSaveQueue } from '@/lib/stdSubtitlePersistence'
import { canEditStdAsset } from '@/lib/stdAssetEditPolicy'
import { isStdImageFirstProject, isStdRequiredVideoScene as baseIsStdRequiredVideoScene, isStdRequiredClipScene as baseIsStdRequiredClipScene, isStdVideoPromptScene as baseIsStdVideoPromptScene, isStdMiddleVideoScene as baseIsStdMiddleVideoScene, stdRequiredVideoSceneCount } from '@/lib/stdPolicy'
import {
    generateSynchronizedSubtitles as generateAnnotatedSubtitles,
    authoredSceneNarrations,
    calculateLongformSceneTimings,
    buildSceneDurationSchedule,
    cleanKoreanScriptLine,
    DEFAULT_15_MINUTE_SCENE_COUNT,
    estimateRequiredSceneCount,
    partitionScriptByExistingSceneBoundaries,
    partitionScriptToScenes,
    stripGeneratedPlanningText,
    StdSubtitleItem,
} from '@/lib/stdSubtitles'
import { SupportedLocale, getTranslation } from '@/lib/i18n'
import { parseScriptToVoiceSegments } from '@/lib/stdMultiVoice'
import { detectDialogueCandidates } from '@/lib/stdDialogueCandidates'
import { SCENE_MOTIONS, sceneMotion, sceneMotionSpeed, sceneMotionStyle } from '@/lib/stdSceneMotion'
import { abortable, measureSubtitleDurations, readAudioDuration } from '@/lib/stdTimingSync'
import { calculateLongformPayoutByScenes } from '@/lib/stdPayoutPolicy'

function LazySceneMedia({
    imageUrl,
    videoUrl,
    shouldPlay = false,
    loop = false,
    priority = false,
}: {
    imageUrl?: string | null
    videoUrl?: string | null
    shouldPlay?: boolean
    loop?: boolean
    priority?: boolean
}) {
    const containerRef = useRef<HTMLDivElement | null>(null)
    const [shouldLoad, setShouldLoad] = useState(priority || shouldPlay)
    const [videoFailed, setVideoFailed] = useState(false)
    useEffect(() => setVideoFailed(false), [videoUrl])

    useEffect(() => {
        if (priority || shouldPlay) {
            setShouldLoad(true)
            return
        }
        const element = containerRef.current
        if (!element || typeof IntersectionObserver === 'undefined') {
            setShouldLoad(true)
            return
        }
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return
            setShouldLoad(true)
            observer.disconnect()
        }, { rootMargin: '900px 0px' })
        observer.observe(element)
        return () => observer.disconnect()
    }, [priority, shouldPlay])

    return (
        <div ref={containerRef} className="w-full h-full bg-[#0b0e14]">
            {shouldLoad && videoUrl && !videoUrl.includes('/api/std/projects/') && !videoFailed ? (
                <video
                    src={videoUrl}
                    poster={imageUrl || undefined}
                    onError={() => setVideoFailed(true)}
                    className="w-full h-full object-cover"
                    autoPlay={shouldPlay}
                    loop={loop}
                    muted
                    playsInline
                    preload={shouldPlay ? 'auto' : 'metadata'}
                />
            ) : shouldLoad && imageUrl ? (
                <img
                    src={imageUrl}
                    alt=""
                    loading={priority ? 'eager' : 'lazy'}
                    decoding="async"
                    fetchPriority={priority ? 'high' : 'low'}
                    className="w-full h-full object-cover"
                />
            ) : null}
        </div>
    )
}

type Topic = {
    id: number
    topic: string
    generated_title?: string | null
    category_name: string
    language: string
    duration_minutes?: number | null
    recommended_duration_minutes?: number | null
    assigned_duration_minutes: number | null
    estimated_payout: number | null
    estimated_payout_usdt?: number | null
    adjusted_payout?: number | null
    adjusted_payout_usdt?: number | null
    scene_count: number
    video_not_required?: boolean
    pregenerated_structure?: any
    pregenerated_script?: string
    script?: string
    created_at?: string
}

type StdProject = {
    source_payload?: Record<string, any> | null
    image_style?: string | null
    updated_at?: string | null
    id: string
    title: string
    status: string
    language: string
    employee_email?: string | null
    topic_queue_id?: number | null
    assigned_duration_minutes: number | null
    estimated_payout: number | null
    drive_folder_id?: string | null
    progress_payload?: any
    created_at?: string
    submitted_at?: string | null
    shared_submission?: { project_id: string; submitted_at: string } | null
    scene_count?: number
}

type SelectedProjectPayload = {
    project: StdProject & { project_payload?: any; review_notes?: string | null; reviewed_at?: string | null }
    scenes: any[]
    assets: any[]
    render_history?: any[]
    final_scene_delivery?: FinalSceneDelivery | null
}

type MusicSubmission = {
    id: string
    file_name: string
    tool_name: string
    status: string
    reward_usdt?: number | null
    review_note?: string | null
    submitted_at?: string
}

type MusicMission = {
    id: string
    title: string
    target_market: string
    genre: string
    mood: string
    prompt: string
    negative_rules?: string[]
    duration_target_seconds: number
    reward_usdt?: number | null
    max_submissions: number
    accepted_submissions_count: number
    status: string
    created_at?: string
    my_submissions?: MusicSubmission[]
}

type MusicSubmissionDraft = {
    file?: File | null
    tool_name?: string
    prompt_used?: string
    lyrics?: string
    license_confirmed?: boolean
    originality_confirmed?: boolean
    commercial_use_confirmed?: boolean
}

const STD_DEFAULT_VOICE = {
    id: 'google_kr',
    name: 'Google 한국어 (무료 TTS)',
    gender: 'neutral',
    category: 'google',
    language: 'ko',
    description: '무료 Google 한국어 TTS입니다. 긴 대본은 자동 분할 초고속 생성됩니다.',
    preview_url: '/api/std/tts-proxy?text=%EC%95%88%EB%85%95%ED%95%98%EC%84%B8%EC%9A%94.+Google+%ED%95%9C%EA%B5%AD%EC%96%B4+%EB%AC%B4%EB%A3%8C+TTS+%EC%9E%85%EB%8B%88%EB%8B%A4.',
}

const STD_DEFAULT_VOICE_ID = STD_DEFAULT_VOICE.id

const ELEVENLABS_VOICES = [
    {
        id: 'CwhRBWXzGAHq8TQ4Fs17',
        name: 'Roger - Laid-Back, Casual, Resonant',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'Easy going and perfect for casual conversations.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/CwhRBWXzGAHq8TQ4Fs17/58ee3ff5-f6f2-4628-93b8-e38eb31806b0.mp3',
    },
    {
        id: 'EXAVITQu4vr4xnSDxMaL',
        name: 'Sarah - Mature, Reassuring, Confident',
        gender: 'female',
        category: 'premade',
        language: 'ko',
        description: 'Young adult woman with a confident and warm, mature quality and a reassuring, professional tone.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/EXAVITQu4vr4xnSDxMaL/01a3e33c-6e99-4ee7-8543-ff2216a32186.mp3',
    },
    {
        id: 'FGY2WhTYpPnrIDTdsKH5',
        name: 'Laura - Enthusiast, Quirky Attitude',
        gender: 'female',
        category: 'premade',
        language: 'ko',
        description: 'This young adult female voice delivers sunny enthusiasm with a quirky attitude.',
        preview_url: 'https://api.us.elevenlabs.io/v1/voices/FGY2WhTYpPnrIDTdsKH5/previews/audio?payload=eyJ2b2ljZV9zb3VyY2UiOiJwcmVtYWRlIiwiZmlsZW5hbWUiOiI2NzM0MTc1OS1hZDA4LTQxYTUtYmU2ZS1kZTEyZmU0NDg2MTgubXAzIiwidGltZXN0YW1wIjoxNzg3MTA4NDAwMDAwMDAwfQ%3D%3D',
    },
    {
        id: 'IKne3meq5aSn9XLyUdCD',
        name: 'Charlie - Deep, Confident, Energetic',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'A young Australian male with a confident and energetic voice.',
        preview_url: 'https://api.us.elevenlabs.io/v1/voices/IKne3meq5aSn9XLyUdCD/previews/audio?payload=eyJ2b2ljZV9zb3VyY2UiOiJwcmVtYWRlIiwiZmlsZW5hbWUiOiIxMDJkZTZmMi0yMmVkLTQzZTAtYTFmMS0xMTFmYTc1YzU0ODEubXAzIiwidGltZXN0YW1wIjoxNzg3MTA4NDAwMDAwMDAwfQ%3D%3D',
    },
    {
        id: 'JBFqnCBsd6RMkjVDRZzb',
        name: 'George - Warm, Captivating Storyteller',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'Warm resonance that instantly captivates listeners.',
        preview_url: 'https://api.us.elevenlabs.io/v1/voices/JBFqnCBsd6RMkjVDRZzb/previews/audio?payload=eyJ2b2ljZV9zb3VyY2UiOiJwcmVtYWRlIiwiZmlsZW5hbWUiOiJlNjIwNmQxYS0wNzIxLTQ3ODctYWFmYi0wNmE2ZTcwNWNhYzUubXAzIiwidGltZXN0YW1wIjoxNzg3MTA4NDAwMDAwMDAwfQ%3D%3D',
    },
    {
        id: 'N2lVS1w4EtoT3dr4eOWO',
        name: 'Callum - Husky Trickster',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'Deceptively gravelly, yet unsettling edge.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/N2lVS1w4EtoT3dr4eOWO/ac833bd8-ffda-4938-9ebc-b0f99ca25481.mp3',
    },
    {
        id: 'SAz9YHcvj6GT2YYXdXww',
        name: 'River - Relaxed, Neutral, Informative',
        gender: 'neutral',
        category: 'premade',
        language: 'ko',
        description: 'A relaxed, neutral voice ready for narrations or conversational projects.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/SAz9YHcvj6GT2YYXdXww/e6c95f0b-2227-491a-b3d7-2249240decb7.mp3',
    },
    {
        id: 'SOYHLrjzK2X1ezoPC6cr',
        name: 'Harry - Fierce Warrior',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'An animated warrior ready to charge forward.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/SOYHLrjzK2X1ezoPC6cr/86d178f6-f4b6-4e0e-85be-3de19f490794.mp3',
    },
    {
        id: 'TX3LPaxmHKxFdv7VOQHJ',
        name: 'Liam - Energetic, Social Media Creator',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'A young adult with energy and warmth - suitable for reels and shorts.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/TX3LPaxmHKxFdv7VOQHJ/63148076-6363-42db-aea8-31424308b92c.mp3',
    },
    {
        id: 'Xb7hH8MSUJpSbSDYk0k2',
        name: 'Alice - Clear, Engaging Educator',
        gender: 'female',
        category: 'premade',
        language: 'ko',
        description: 'Clear and engaging, friendly woman with a British accent suitable for e-learning.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/Xb7hH8MSUJpSbSDYk0k2/d10f7534-11f6-41fe-a012-2de1e482d336.mp3',
    },
    {
        id: 'XrExE9yKIg1WjnnlVkGX',
        name: 'Matilda - Knowledgable, Professional',
        gender: 'female',
        category: 'premade',
        language: 'ko',
        description: 'A professional woman with a pleasing alto pitch. Suitable for many use cases.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/XrExE9yKIg1WjnnlVkGX/b930e18d-6b4d-466e-bab2-0ae97c6d8535.mp3',
    },
    {
        id: 'bIHbv24MWmeRgasZH58o',
        name: 'Will - Relaxed Optimist',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'Conversational and laid back.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/bIHbv24MWmeRgasZH58o/8caf8f3d-ad29-4980-af41-53f20c72d7a4.mp3',
    },
    {
        id: 'cgSgspJ2msm6clMCkdW9',
        name: 'Jessica - Playful, Bright, Warm',
        gender: 'female',
        category: 'premade',
        language: 'ko',
        description: 'Young and popular, this playful American female voice is perfect for trendy content.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/cgSgspJ2msm6clMCkdW9/56a97bf8-b69b-448f-846c-c3a11683d45a.mp3',
    },
    {
        id: 'cjVigY5qzO86Huf0OWal',
        name: 'Eric - Smooth, Trustworthy',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'A smooth tenor pitch from a man in his 40s - perfect for agentic use cases.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/cjVigY5qzO86Huf0OWal/d098fda0-6456-4030-b3d8-63aa048c9070.mp3',
    },
    {
        id: 'hpp4J3VqNfWAUOO0d1Us',
        name: 'Bella - Professional, Bright, Warm',
        gender: 'female',
        category: 'premade',
        language: 'ko',
        description: 'This voice is warm, bright, and professional, characterized by a Standard American accent and a polished, narrative quality. It features a medium-high pitch with crisp diction and a deliberate, rhythmic pace that makes it highly intelligible and engaging for long-form listening.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/hpp4J3VqNfWAUOO0d1Us/dab0f5ba-3aa4-48a8-9fad-f138fea1126d.mp3',
    },
    {
        id: 'iP95p4xoKVk53GoZ742B',
        name: 'Chris - Charming, Down-to-Earth',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'Natural and real, this down-to-earth voice is great across many use-cases.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/iP95p4xoKVk53GoZ742B/3f4bde72-cc48-40dd-829f-57fbf906f4d7.mp3',
    },
    {
        id: 'nPczCjzI2devNBz1zQrb',
        name: 'Brian - Deep, Resonant and Comforting',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'Middle-aged man with a resonant and comforting tone. Great for narrations and advertisements.',
        preview_url: 'https://api.us.elevenlabs.io/v1/voices/nPczCjzI2devNBz1zQrb/previews/audio?payload=eyJ2b2ljZV9zb3VyY2UiOiJwcmVtYWRlIiwiZmlsZW5hbWUiOiIyZGQzZTcyYy00ZmQzLTQyZjEtOTNlYS1hYmM1ZDRlNWFhMWQubXAzIiwidGltZXN0YW1wIjoxNzg3MTA4NDAwMDAwMDAwfQ%3D%3D',
    },
    {
        id: 'onwK4e9ZLuTAKqWW03F9',
        name: 'Daniel - Steady Broadcaster',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'A strong voice perfect for delivering a professional broadcast or news story.',
        preview_url: 'https://api.us.elevenlabs.io/v1/voices/onwK4e9ZLuTAKqWW03F9/previews/audio?payload=eyJ2b2ljZV9zb3VyY2UiOiJwcmVtYWRlIiwiZmlsZW5hbWUiOiI3ZWVlMDIzNi0xYTcyLTRiODYtYjMwMy01ZGNhZGMwMDdiYTkubXAzIiwidGltZXN0YW1wIjoxNzg3MTA4NDAwMDAwMDAwfQ%3D%3D',
    },
    {
        id: 'pFZP5JQG7iQjIQuC4Bku',
        name: 'Lily - Velvety Actress',
        gender: 'female',
        category: 'premade',
        language: 'ko',
        description: 'Velvety British female voice delivers news and narrations with warmth and clarity.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/pFZP5JQG7iQjIQuC4Bku/89b68b35-b3dd-4348-a84a-a3c13a3c2b30.mp3',
    },
    {
        id: 'pNInz6obpgDQGcFmaJgB',
        name: 'Adam - Dominant, Firm',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'A bright tenor pitch that immediately cuts through. The delivery is brash and openly confident, speaking with unwavering certainty and a slightly aggressive self-assurance.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/pNInz6obpgDQGcFmaJgB/d6905d7a-dd26-4187-bfff-1bd3a5ea7cac.mp3',
    },
    {
        id: 'pqHfZKP75CvOlQylNhV4',
        name: 'Bill - Wise, Mature, Balanced',
        gender: 'male',
        category: 'premade',
        language: 'ko',
        description: 'Friendly and comforting voice ready to narrate your stories.',
        preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/pqHfZKP75CvOlQylNhV4/d782b3ff-84ba-4029-848c-acf01285524d.mp3',
    },
]

const SUBTITLE_FONTS = [...Object.keys(subtitleFontCatalog), 'Malgun Gothic']

const DEFAULT_SUBTITLE_PRESETS = [
    {
        name: 'Gmarket_Default',
        settings: {
            fontFamily: 'GmarketSansBold',
            fontSize: '5.4',
            textColor: '#ffffff',
            strokeColor: '#000000',
            strokeWidth: '0',
            lineSpacing: '0.1',
            subtitleMaxChars: '20',
            posY: 5,
            bgStrip: false,
            bgColor: '#000000',
            bgOpacity: '0.5',
            bgVOffset: '0',
        }
    },
    {
        name: '화이트_네온',
        settings: {
            fontFamily: 'Jalnan',
            fontSize: '5.8',
            textColor: '#ffffff',
            strokeColor: '#00e5ff',
            strokeWidth: '3.0',
            lineSpacing: '0.1',
            subtitleMaxChars: '22',
            posY: 6,
            bgStrip: true,
            bgColor: '#000000',
            bgOpacity: '0.6',
            bgVOffset: '0',
        }
    },
    {
        name: '골드_시네마',
        settings: {
            fontFamily: 'TmonMonsori',
            fontSize: '5.6',
            textColor: '#ffe066',
            strokeColor: '#1a1a1a',
            strokeWidth: '2.5',
            lineSpacing: '0.1',
            subtitleMaxChars: '24',
            posY: 5,
            bgStrip: false,
            bgColor: '#000000',
            bgOpacity: '0.5',
            bgVOffset: '0',
        }
    }
]

const STD_BUILD_LABEL = process.env.NEXT_PUBLIC_BUILD_COMMIT || 'local'
const SHOW_TOPIC_TREND_PANEL = false

export default function StdPortalPage() {
    function generateSynchronizedSubtitles(script: string, scenes: any[], maxChars: number) {
        return generateAnnotatedSubtitles(script, scenes, maxChars,
            selectedProject?.project?.project_payload?.structure?.dialogue_annotations)
    }
    const legacyStorageErrorPattern = /drive_credentials|drive_token|invalid_grant|drive_/i
    const legacyDriveHost = ['drive', 'google', 'com'].join('.')

    useEffect(() => {
        // Load voices from API
                // Fetch legal texts (Terms of service & Privacy policy from admin global_settings)
        fetch('/api/std/legal')
            .then(res => res.json())
            .then(data => {
                if (data?.terms && data?.privacy) {
                    setLegalTexts({ terms: data.terms, privacy: data.privacy })
                }
            })
            .catch(() => {})
        fetch('/api/std/voices', { cache: 'no-store' })
            .then(res => res.json())
            .then(data => {
                if (data?.voices && data.voices.length > 0) {
                    setAllVoices(data.voices)
                    setSelectedVoice(prev => data.voices.some((voice: any) => voice.id === prev) ? prev : data.voices[0].id)
                }
            })
            .catch(err => console.error('Failed to load voices:', err))
    }, [])

    // 1. 인증 및 사용자 세션 상태
    const [authMode, setAuthMode] = useState<'login' | 'signup'>('login')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [passwordConfirm, setPasswordConfirm] = useState('')
    const [fullName, setFullName] = useState('')
    const [nationality, setNationality] = useState('KR')
    const [contact, setContact] = useState('')
    const [referrer, setReferrer] = useState('')

    // 유저앱 login.html 완벽 대응 상태
    const [showPw, setShowPw] = useState(false)
    const [showRegPw, setShowRegPw] = useState(false)
    const [showRegPwConfirm, setShowRegPwConfirm] = useState(false)
    const [rememberEmail, setRememberEmail] = useState(true)
    const [rememberPassword, setRememberPassword] = useState(false)
    const [forgotModalOpen, setForgotModalOpen] = useState(false)
    const [forgotEmail, setForgotEmail] = useState('')
    const [forgotMsg, setForgotMsg] = useState('')
    const [signupCategories, setSignupCategories] = useState<string[]>(STD_OFFICIAL_CATEGORIES.map(c => c.name))
    const [emailVerified, setEmailVerified] = useState(false)
    const [verifyCodeSent, setVerifyCodeSent] = useState(false)
    const [verifyCodeInput, setVerifyCodeInput] = useState('')
    const [verifyTimer, setVerifyTimer] = useState(600)
    const [verifyLoading, setVerifyLoading] = useState(false)
    const [verifyMsg, setVerifyMsg] = useState('')
    const [preferredVideoLength, setPreferredVideoLength] = useState('15-30분')
    const [agreedTerms, setAgreedTerms] = useState(false)
    const [agreedPrivacy, setAgreedPrivacy] = useState(false)
    const [legalModalType, setLegalModalType] = useState<'terms' | 'privacy' | null>(null)
    const [legalTexts, setLegalTexts] = useState<{ terms: Record<string, string>; privacy: Record<string, string> }>({
        terms: {},
        privacy: {},
    })
    const [isImpersonating, setIsImpersonating] = useState(false)
    const [impersonateEmail, setImpersonateEmail] = useState('')
    const [impersonateUserId, setImpersonateUserId] = useState('')
    const [viewMode, setViewMode] = useState<'workspace' | 'login_form'>('workspace')

    const [token, setToken] = useState('')
    const [user, setUser] = useState<any>(null)
    const [authChecking, setAuthChecking] = useState(true)
    const [loading, setLoading] = useState(false)
    const [projectLoading, setProjectLoading] = useState(false)
    const [submittingProjectId, setSubmittingProjectId] = useState('')
    const submittingProjectRef = useRef('')
    const [renderSubmissionNotice, setRenderSubmissionNotice] = useState<SubmissionNotice | null>(null)
    const [checkedProjectIds, setCheckedProjectIds] = useState<string[]>([])
    const [deletingProjects, setDeletingProjects] = useState(false)
    const [projectsTab, setProjectsTab] = useState<'incomplete' | 'complete'>('incomplete')
    const [message, setMessageRaw] = useState('')
    const [imageDownloadStatus, setImageDownloadStatus] = useState('')
    const setMessage = (msg: string | ((prev: string) => string)) => {
        if (typeof msg === 'string') {
            if (legacyStorageErrorPattern.test(msg)) {
                return
            }
        }
        setMessageRaw(msg)
    }
    const [subtitleTranslationScope, setSubtitleTranslationScope] = useState<'thai_only' | 'all'>('thai_only')

    const notifyRenderAccepted = (projectId: string, title: string, detail: string) => {
        setRenderSubmissionNotice({ projectId, title, detail, phase: 'success' })

        if (typeof window !== 'undefined' && 'Notification' in window) {
            const showNotification = () => {
                try {
                    new Notification(submissionNoticeCopy(currentLocale).success, { body: detail })
                } catch {
                    // Browser notification is optional; the in-app toast is the primary feedback.
                }
            }
            if (Notification.permission === 'granted') {
                showNotification()
            } else if (Notification.permission === 'default') {
                Notification.requestPermission().then(permission => {
                    if (permission === 'granted') showNotification()
                }).catch(() => undefined)
            }
        }
    }

    // 1.1 언어 (i18n) 상태 (한국어, 영어, 베트남어, 태국어)
    const [currentLocale, setCurrentLocale] = useState<SupportedLocale>('ko')

    useEffect(() => {
        let interval: any = null
        if (verifyCodeSent && !emailVerified && verifyTimer > 0) {
            interval = setInterval(() => {
                setVerifyTimer(prev => (prev > 0 ? prev - 1 : 0))
            }, 1000)
        }
        return () => {
            if (interval) clearInterval(interval)
        }
    }, [verifyCodeSent, emailVerified, verifyTimer])

    const ui = (text: string, values?: Record<string, string | number>) => stdUiText(currentLocale, text, values)
    const topicUi = (text: string, values?: Record<string, string | number>) => topicUiText(currentLocale, text, values)
    const voiceCopy = voiceDialogCopy(currentLocale)
    const t = (key: string, fallback?: string) => getTranslation(currentLocale, key, fallback ? ui(fallback) : fallback)
    const subtitleReviewLocale = isSubtitleTranslationLanguage(currentLocale)
        && (subtitleTranslationScope === 'all' || currentLocale === 'th' || currentLocale === 'ko') ? currentLocale : null
    const subtitleReviewCopy = subtitleReviewLocale ? SUBTITLE_REVIEW_COPY[subtitleReviewLocale] : null
    const tf = (key: string, values: Record<string, string | number>, fallback?: string) => (
        Object.entries(values).reduce(
            (text, [name, value]) => text.replaceAll(`{${name}}`, String(value)),
            t(key, fallback)
        )
    )
    const getTopicPayoutUsdt = (topic: any): number => {
        return calculateLongformPayoutByScenes(topic?.scene_count ?? topic?.total_scenes ?? 0)
    }
    const formatTopicPayout = (topic: any): string => {
        const amount = getTopicPayoutUsdt(topic)
        return `$${amount.toFixed(amount % 1 === 0 ? 0 : 1)} USDT`
    }
    const formatTopicPayoutDetail = (topic: any): string => {
        const amount = getTopicPayoutUsdt(topic)
        return `$${amount.toFixed(2)} USDT`
    }
    const formatProjectListDate = (value: unknown): string => {
        const date = new Date(String(value || ''))
        if (Number.isNaN(date.getTime())) return ''
        const twoDigits = (part: number) => String(part).padStart(2, '0')
        return `${String(date.getFullYear()).slice(-2)}.${twoDigits(date.getMonth() + 1)}.${twoDigits(date.getDate())} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`
    }

    // 2. 작업 데이터 상태
    const [topics, setTopics] = useState<Topic[]>([])
    const [topicProjectOpen, setTopicProjectOpen] = useState(false)
    const [projects, setProjects] = useState<StdProject[]>([])
    const projectListScopeRef = useRef('')
    const projectListGenerationRef = useRef(0)
    const hydrateProjectList = (email: unknown, impersonated: unknown = '') => {
        const scope = projectListScope(email, impersonated)
        if (!scope || projectListScopeRef.current === scope) return
        projectListScopeRef.current = scope
        projectListGenerationRef.current++
        setProjectTitleTranslations({})
        setProjects(readProjectListSnapshot(localStorage, scope) || [])
    }
    const acceptProjectList = (list: StdProject[], scope = projectListScopeRef.current, generation = projectListGenerationRef.current) => {
        if (!scope || projectListScopeRef.current !== scope || projectListGenerationRef.current !== generation) return
        setProjects(list)
        writeProjectListSnapshot(localStorage, scope, list)
    }
    const [projectTitleTranslations, setProjectTitleTranslations] = useState<Record<string, string>>({})
    const projectTitleRequests = useRef(new Map<string, Promise<any>>())
    const [projectTitleRetry, setProjectTitleRetry] = useState(0)
    const [topicTitleTranslations, setTopicTitleTranslations] = useState<Record<string, string>>({})
    const [topicTitleRetry, setTopicTitleRetry] = useState(0)
    const [projectsLoadError, setProjectsLoadError] = useState('')
    const [projectsRefreshing, setProjectsRefreshing] = useState(false)
    const [projectsRefreshKey, setProjectsRefreshKey] = useState(0)
    const forceProjectListRefreshRef = useRef(false)
    const [selectedProject, setSelectedProject] = useState<SelectedProjectPayload | null>(null)
    const finalSceneDelivery = selectedProject?.final_scene_delivery
    const [sceneClipTarget,setSceneClipTarget]=useState<{projectId:string;number:number;silentDuration?:number}|null>(null)
    const sceneClipSources=useMemo(()=>{
        const byScene=new Map<number,any[]>()
        const project = selectedProject?.project
        const payload = project?.project_payload || {}
        const structure = payload.structure || {}
        const pkg = structure.wuxia_ae_package || payload.wuxia_ae_package
        const reviewed = pkg ? correctedWuxiaPackage(pkg, structure.wuxia_mouth_policy) : null
        const sourceProject = reviewed ? { ...project, project_payload: { ...payload, structure: { ...structure, wuxia_ae_package: reviewed } } } : project
        for(const source of wuxiaClipStates(sourceProject)) {
            const list=byScene.get(source.scene_number)||[]
            list.push(source);byScene.set(source.scene_number,list)
        }
        return byScene
    },[selectedProject?.project?.project_payload?.structure,selectedProject?.project?.project_payload?.wuxia_ae_package])
    const finalSceneEffects = useMemo(() => new Map(finalSceneDelivery?.scenes.map(scene => [scene.number, scene])), [finalSceneDelivery])
    const [finalScenePreview, setFinalScenePreview] = useState<(FinalScenePlayback & { assetId: string }) | null>(null)
    const playFinalScene = (range: FinalScenePlayback) => {
        if (!finalSceneDelivery) return
        stopVrewPlayback()
        setFinalScenePreview({ ...range, assetId: finalSceneDelivery.master.asset_id })
    }
    const comicProject = isComicProject(selectedProject?.project)
    const imageFirstProject = isStdImageFirstProject(selectedProject?.project)
    const isStdRequiredVideoScene = (number: any) => baseIsStdRequiredVideoScene(number, selectedProject?.project)
    const isStdRequiredClipScene = (number: any) => baseIsStdRequiredClipScene(number, selectedProject?.project)
    const isStdVideoPromptScene = (number: any) => baseIsStdVideoPromptScene(number, selectedProject?.project)
    const isStdMiddleVideoScene = (number: any) => baseIsStdMiddleVideoScene(number, selectedProject?.project)
    const requiredVideoSceneCount = stdRequiredVideoSceneCount(selectedProject?.project)
    const mediaScopeRef = useRef({ session: '', projectId: '', generation: 0 })
    // Profile hydration is not an authentication change and must not invalidate openProject.
    const mediaSession = JSON.stringify([token, isImpersonating ? impersonateEmail : ''])
    if (mediaScopeRef.current.session !== mediaSession) {
        mediaScopeRef.current = { session: mediaSession, projectId: '', generation: mediaScopeRef.current.generation + 1 }
    }
    mediaScopeRef.current.projectId = String(selectedProject?.project?.id || '')

    const projectStateCacheKey = (projectId: string | null | undefined) => {
        const id = String(projectId || '').trim()
        return id ? `std_project_state_${id}` : ''
    }

    const rememberActiveProjectId = (projectId: string | null | undefined) => {
        const id = String(projectId || '').trim()
        if (!id || typeof window === 'undefined') return
        try {
            localStorage.setItem('std_active_project_id', id)
            const url = new URL(window.location.href)
            url.searchParams.set('projectId', id)
            window.history.replaceState(null, '', `${url.pathname}?${url.searchParams.toString()}`)
        } catch {}
    }

    const readUrlProjectId = () => {
        if (typeof window === 'undefined') return ''
        try {
            const params = new URLSearchParams(window.location.search)
            return String(params.get('projectId') || params.get('project') || '').trim()
        } catch {
            return ''
        }
    }

    const projectAssetCacheKey = (projectId: string | null | undefined, asset: any) => {
        const id = String(projectId || '').trim()
        const assetId = String(asset?.id || asset?.drive_file_id || `${asset?.scene_number || ''}:${asset?.asset_type || ''}`).trim()
        return id && assetId ? `${id}:${assetId}` : ''
    }

    const projectAssetFileUrl = (projectId: string | null | undefined, asset: any): string | null => {
        const id = String(projectId || '').trim()
        if (!id || !asset) return null
        const assetId = String(asset?.id || '').trim()
        const driveFileId = String(asset?.drive_file_id || '').trim()
        const impersonateSuffix = isImpersonating && impersonateEmail
            ? `&impersonate=${encodeURIComponent(impersonateEmail)}`
            : ''
        if (assetId) {
            return `/api/std/projects/${encodeURIComponent(id)}/assets/file?assetId=${encodeURIComponent(assetId)}${impersonateSuffix}`
        }
        if (driveFileId) {
            return `/api/std/projects/${encodeURIComponent(id)}/assets/file?driveFileId=${encodeURIComponent(driveFileId)}${impersonateSuffix}`
        }
        return null
    }

    const buildPersistentProjectState = (projectPayload: SelectedProjectPayload): SelectedProjectPayload => {
        const projectId = String(projectPayload?.project?.id || '').trim()
        if (!projectId) return projectPayload

        const storedSubtitles = projectPayload.project?.project_payload?.subtitles
        const repairedSubtitles = Array.isArray(storedSubtitles)
            ? restoreSavedSubtitleSnapshot(storedSubtitles, () => [])
            : storedSubtitles
        const latestBySceneType = new Map<string, any>()
        ;(projectPayload.assets || [])
            .filter((asset: any) => ['uploaded', 'assigned'].includes(String(asset?.status || '')))
            .forEach((asset: any) => {
                const sceneNumber = Number(asset?.scene_number)
                const assetType = String(asset?.asset_type || '').toLowerCase()
                if (!Number.isFinite(sceneNumber) || !['image', 'video'].includes(assetType)) return
                const key = `${sceneNumber}:${assetType}`
                if (!latestBySceneType.has(key)) latestBySceneType.set(key, asset)
            })

        const thumbnailAsset = (projectPayload.assets || []).find((asset: any) =>
            String(asset?.asset_type || '').toLowerCase() === 'thumbnail'
            && ['uploaded', 'assigned'].includes(String(asset?.status || ''))
        )
        const persistentThumbnailUrl = sanitizeAssetUrl(directStorageUrl(thumbnailAsset))
            || projectAssetFileUrl(projectId, thumbnailAsset)
            || sanitizeAssetUrl(projectPayload.project?.progress_payload?.thumbnail_url)

        return {
            ...projectPayload,
            scenes: (projectPayload.scenes || []).map((scene: any) => {
                const sceneNumber = Number(scene?.scene_number)
                const imageAsset = latestBySceneType.get(`${sceneNumber}:image`)
                const videoAsset = latestBySceneType.get(`${sceneNumber}:video`)
                return {
                    ...scene,
                    image_url: sanitizeAssetUrl(directStorageUrl(imageAsset)) || projectAssetFileUrl(projectId, imageAsset) || sanitizeAssetUrl(scene?.image_url || scene?.image),
                    video_url: sanitizeAssetUrl(directStorageUrl(videoAsset)) || projectAssetFileUrl(projectId, videoAsset) || sanitizeAssetUrl(scene?.video_url || scene?.video),
                }
            }),
            project: {
                ...projectPayload.project,
                project_payload: {
                    ...(projectPayload.project?.project_payload || {}),
                    ...(Array.isArray(repairedSubtitles) ? { subtitles: repairedSubtitles } : {}),
                },
                progress_payload: {
                    ...(projectPayload.project?.progress_payload || {}),
                    ...(persistentThumbnailUrl ? { thumbnail_url: persistentThumbnailUrl } : {}),
                },
            },
        }
    }

    const rememberProjectState = (projectPayload: SelectedProjectPayload | null | undefined) => {
        if (!projectPayload?.project?.id || typeof window === 'undefined') return
        try {
            const persistentPayload = buildPersistentProjectState(projectPayload)
            localStorage.setItem('std_active_project_state', JSON.stringify(persistentPayload))
            localStorage.setItem('std_active_project_id', persistentPayload.project.id)
            localStorage.setItem(projectStateCacheKey(persistentPayload.project.id), JSON.stringify(persistentPayload))
        } catch (e) {}
    }

    const readRememberedProjectState = (projectId: string): SelectedProjectPayload | null => {
        if (!projectId || typeof window === 'undefined') return null
        try {
            const raw = localStorage.getItem(projectStateCacheKey(projectId))
                || (localStorage.getItem('std_active_project_id') === projectId ? localStorage.getItem('std_active_project_state') : null)
            return raw ? buildPersistentProjectState(JSON.parse(raw)) : null
        } catch {
            return null
        }
    }

    const projectMatchesRequester = (projectPayload: SelectedProjectPayload | null | undefined, requesterEmail?: string | null) => {
        const expectedEmail = String(requesterEmail || '').trim().toLowerCase()
        if (!expectedEmail || !projectPayload?.project?.id) return false
        const ownerEmail = String(
            projectPayload.project.employee_email
            || projectPayload.project.project_payload?.employee_email
            || ''
        ).trim().toLowerCase()
        return ownerEmail === expectedEmail
    }

    const revokeProjectMediaObjectUrls = (projectId?: string | null) => {
        const targetId = String(projectId || '').trim()
        Object.entries(projectMediaObjectUrlsRef.current).forEach(([key, value]) => {
            if (!value || !value.startsWith('blob:')) return
            if (targetId && !key.startsWith(`${targetId}:`)) return
            try {
                URL.revokeObjectURL(value)
            } catch {}
            delete projectMediaObjectUrlsRef.current[key]
        })
    }

    // 2.1 주제 큐 & 모달 팝업 상태 (유저앱 topic.html 완벽 대응)
    const [selectedTopicForModal, setSelectedTopicForModal] = useState<any>(null)
    const [topicModalOpen, setTopicModalOpen] = useState(false)
    const [trendLang, setTrendLang] = useState<'ko' | 'ja' | 'en'>('ko')
    const [trendPeriod, setTrendPeriod] = useState('now')
    const [trendAge, setTrendAge] = useState('50s')
    const [topicSearchQuery, setTopicSearchQuery] = useState('')
    const [topicLengthFilter, setTopicLengthFilter] = useState('')

    // 3. 네비게이션: 유저앱 사이드바 및 스텝퍼와 100% 동일
    type StdNavKey = 'script_worker' | 'topic_submissions' | 'topics' | 'script_plan' | 'script_gen' | 'image_gen' | 'subtitle_vrew' | 'tts' | 'thumbnail' | 'music_missions' | 'projects' | 'template' | 'render' | 'settings'
    const STD_NAV_KEYS: StdNavKey[] = ['script_worker', 'topic_submissions', 'topics', 'script_plan', 'script_gen', 'image_gen', 'subtitle_vrew', 'tts', 'thumbnail', 'music_missions', 'projects', 'template', 'render', 'settings']
    const normalizeStdNav = (value: string | null | undefined): StdNavKey | null => {
        if (value === 'subtitle_gen') return 'subtitle_vrew'
        if (value === 'tts') return 'subtitle_vrew'
        return STD_NAV_KEYS.includes(value as StdNavKey) ? value as StdNavKey : null
    }
    const [subtitleNavigationBusy, setSubtitleNavigationBusy] = useState(false)
    const navigationBusyPanelRef = useRef<HTMLDivElement | null>(null)
    useEffect(() => {
        if (!subtitleNavigationBusy) return
        const previous = document.activeElement as HTMLElement | null
        navigationBusyPanelRef.current?.focus()
        return () => { if (previous?.isConnected) previous.focus() }
    }, [subtitleNavigationBusy])
    const navigationConfigRef = useRef({ needsSave: (): boolean => false, save: async (): Promise<boolean> => true, onError: (_error: unknown) => {} })
    const guardedNavigation = useMemo(() => createSaveBeforeNavigationGuard({
        needsSave: () => navigationConfigRef.current.needsSave(),
        save: () => navigationConfigRef.current.save(),
        onError: error => navigationConfigRef.current.onError(error),
        onBusy: setSubtitleNavigationBusy,
    }), [])
    const [currentNav, setCurrentNavRaw] = useState<StdNavKey>(() => {
        if (typeof window === 'undefined') return 'topics'
        const params = new URLSearchParams(window.location.search)
        return normalizeStdNav(params.get('tab') || params.get('page'))
            || normalizeStdNav(localStorage.getItem('std_current_nav'))
            || 'topics'
    })
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
    const [mobileSubtitlePanelOpen, setMobileSubtitlePanelOpen] = useState(false)

    useEffect(() => {
        try {
            localStorage.setItem('std_current_nav', currentNav)
            const url = new URL(window.location.href)
            url.searchParams.set('tab', currentNav)
            window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
        } catch (error) {}
    }, [currentNav])

    useEffect(() => {
        return () => {
            stopVrewPlayback()
            revokeProjectMediaObjectUrls()
        }
    }, [])

    // 4. 에셋 및 작업 제어 상태
    const [uploadingKey, setUploadingKey] = useState('')
    const [sceneImageReviews, setSceneImageReviews] = useState<Record<number, any>>({})
    const [sceneReviewTick, setSceneReviewTick] = useState(0)
    const [sceneReviewUploading, setSceneReviewUploading] = useState<number | null>(null)
    const [generatingTts, setGeneratingTts] = useState(false)
    const [backgroundTtsActive, setBackgroundTtsActive] = useState(false)
    const [ttsJobRefreshKey, setTtsJobRefreshKey] = useState(0)
    const subtitleFinalizeInFlightRef = useRef(false)
    const [ttsNotice, setTtsNotice] = useState<TtsNotice | null>(null)
    const [musicMissions, setMusicMissions] = useState<MusicMission[]>([])
    const [musicMissionLoading, setMusicMissionLoading] = useState(false)
    const [musicSubmissionDrafts, setMusicSubmissionDrafts] = useState<Record<string, MusicSubmissionDraft>>({})
    const [allVoices, setAllVoices] = useState([STD_DEFAULT_VOICE, ...ELEVENLABS_VOICES])
    const [selectedVoice, setSelectedVoice] = useState(STD_DEFAULT_VOICE_ID)
    const [vrewNarrationVoice, setVrewNarrationVoice] = useState('')
    const [voiceStudioDirection, setVoiceStudioDirection] = useState('')
    const ttsSpeed = String(Math.max(0.7, Math.min(1.2, Number(
        selectedProject?.project?.project_payload?.tts_speed
        || selectedProject?.project?.progress_payload?.tts_speed
        || selectedProject?.project?.source_payload?.progress_payload?.tts_speed
        || 1
    ) || 1)))
    const [savingTtsSpeed, setSavingTtsSpeed] = useState(false)
    const [elevenLabsModelChoices, setElevenLabsModelChoices] = useState<Record<string, string>>({})
    const elevenLabsModel = elevenLabsModelChoices[selectedProject?.project?.id || '']
        || 'eleven_v4'
    const preserveExistingAudio = !elevenLabsModelChoices[selectedProject?.project?.id || '']
    const cacheModelForVoice = (id: string) => isVoiceStudioVoice(id) || id.startsWith('google_') ? 'eleven_multilingual_v2' : elevenLabsModel
    const chooseElevenLabsModel = (model: string) => {
        const projectId = selectedProject?.project?.id
        if (!projectId || generatingTts) return
        setElevenLabsModelChoices(previous => ({ ...previous, [projectId]: model }))
    }
    const [elStability, setElStability] = useState('0.7')
    const [elStyle, setElStyle] = useState('0.45')
    const [multiVoice, setMultiVoice] = useState(false)
    const [characterVoiceState, setCharacterVoiceState] = useState<{ projectId?: string; voices: Record<string, string> }>({ voices: {} })
    const characterVoiceProjectRef = useRef(selectedProject?.project?.id)
    characterVoiceProjectRef.current = selectedProject?.project?.id
    const characterVoices = characterVoiceState.projectId === selectedProject?.project?.id ? characterVoiceState.voices : {}
    const setCharacterVoices = (update: Record<string, string> | ((previous: Record<string, string>) => Record<string, string>)) => {
        const projectId = selectedProject?.project?.id
        setCharacterVoiceState(previous => {
            if (characterVoiceProjectRef.current !== projectId) return previous
            const voices = previous.projectId === projectId ? previous.voices : {}
            return { projectId, voices: typeof update === 'function' ? update(voices) : update }
        })
    }
    const [newCharInput, setNewCharInput] = useState('')
    const [customAddedCharacters, setCustomAddedCharacters] = useState<string[]>([])
    const [customScriptText, setCustomScriptText] = useState('')
    const [scriptSyncDirty, setScriptSyncDirty] = useState(false)
    const [audioResultUrl, setAudioResultUrl] = useState('')
    const [audioDurationSeconds, setAudioDurationSeconds] = useState(0)
    const [selectedSceneIndexes, setSelectedSceneIndexes] = useState<number[]>([])
    const [isBodyImageSectionOpen, setIsBodyImageSectionOpen] = useState(true)
    const projectMediaObjectUrlsRef = useRef<Record<string, string>>({})
    const projectMediaLoadsRef = useRef(new Set<string>())

    useEffect(() => {
        setAudioDurationSeconds(0)
    }, [audioResultUrl])

    useEffect(() => {
        setIsBodyImageSectionOpen(true)
    }, [selectedProject?.project?.id])

    // 5. 자막(Subtitle) 편집 전용 상태 (유저앱 subtitle_gen.html 완벽 지원)
    const [selectedSubIndex, setSelectedSubIndex] = useState(0)
    const [selectedSubtitleBlockIndexes, setSelectedSubtitleBlockIndexes] = useState<number[]>([])
    const [selectedSubtitleSceneNumbers, setSelectedSubtitleSceneNumbers] = useState<number[]>([])
    useEffect(()=>{setSceneClipTarget(null)},[selectedProject?.project.id,currentNav])
    const [silentScenePreview, setSilentScenePreview] = useState<{ sceneNumber: number; start: number; duration: number; elapsed: number } | null>(null)
    const [silentScenePlaying, setSilentScenePlaying] = useState(false)
    useEffect(() => { setSilentScenePreview(null); setSilentScenePlaying(false) }, [selectedProject?.project?.id])
    useEffect(() => {
        if (!silentScenePlaying || !silentScenePreview) return
        const started = performance.now() - silentScenePreview.elapsed * 1000
        const timer = window.setInterval(() => {
            const elapsed = Math.min(silentScenePreview.duration, (performance.now() - started) / 1000)
            setSilentScenePreview(previous => previous ? { ...previous, elapsed } : previous)
            if (elapsed >= silentScenePreview.duration) setSilentScenePlaying(false)
        }, 40)
        return () => window.clearInterval(timer)
    }, [silentScenePlaying, silentScenePreview?.sceneNumber])
    const [hoveredSubtitleSceneNumber, setHoveredSubtitleSceneNumber] = useState<number | null>(null)
    const subtitleBlockSelectionAnchorRef = useRef<number | null>(null)
    const subtitleTextSelectionRef = useRef<{ subtitleIndex: number; cursor: number } | null>(null)
    const subtitleTextEditorRef = useRef<HTMLTextAreaElement | null>(null)
    const [isSubtitleTextEditing, setIsSubtitleTextEditing] = useState(false)
    const [isTransitionPickerOpen, setIsTransitionPickerOpen] = useState(false)
    const [editingSceneDirection, setEditingSceneDirection] = useState<{ number: number; direction: StdSceneEffectDirection } | null>(null)
    const [isMotionPickerOpen, setIsMotionPickerOpen] = useState(false)
    const [subFontFamily, setSubFontFamily] = useState('GmarketSansBold')
    const [subFontSize, setSubFontSize] = useState('5.4')
    const [subLineSpacing, setSubLineSpacing] = useState('0.1')
    const [subMaxChars, setSubMaxChars] = useState('20')
    const [subTextColor, setSubTextColor] = useState('#ffffff')
    const [subStrokeColor, setSubStrokeColor] = useState('#000000')
    const [subStrokeWidth, setSubStrokeWidth] = useState('0')
    const [subPosY, setSubPosY] = useState(5)
    const [subBgStrip, setSubBgStrip] = useState(true)
    const [subBgColor, setSubBgColor] = useState('#000000')
    const [subBgOpacity, setSubBgOpacity] = useState('0.5')
    const [subBgVOffset, setSubBgVOffset] = useState('0')
    const [subEditTab, setSubEditTab] = useState<'subtitle' | 'bgm'>('subtitle')
    const [isPlayingPreview, setIsPlayingPreview] = useState(false)
    const [isNarrationPlaying, setIsNarrationPlaying] = useState(false)
    const [previewAudioError, setPreviewAudioErrorRaw] = useState('')
    const setPreviewAudioError = (msg: string | ((prev: string) => string)) => {
        if (typeof msg === 'string') {
            if (legacyStorageErrorPattern.test(msg)) {
                setPreviewAudioErrorRaw('')
                return
            }
        }
        setPreviewAudioErrorRaw(msg)
    }
    const [highlightSaveTts, setHighlightSaveTts] = useState(false)
    const [playbackTime, setPlaybackTime] = useState<number>(0.0)
    const [previewTransition, setPreviewTransition] = useState<{
        key: number
        effect: string
        imageUrl: string
        videoUrl: string
        exiting: boolean
    } | null>(null)
    const vrewAudioCacheRef = useRef<Record<string, string>>({})
    const vrewAudioPromiseRef = useRef<Map<string, Promise<string>>>(new Map())
    const vrewFinalNarrationAudioRef = useRef<{ assetId: string; url: string } | null>(null)
    const vrewAudioRef = useRef<HTMLAudioElement | null>(null)
    const vrewVisualClockRef = useRef<(() => number | null) | null>(null)
    const previousBgmVolumeRef = useRef(0.08)
    const [bgmLoop, setBgmLoop] = useState(true)
    const [bgmStartScene, setBgmStartScene] = useState(0)
    const [bgmStartSubtitle, setBgmStartSubtitle] = useState(1)
    const [bgmEndScene, setBgmEndScene] = useState(0)
    const [bgmFadeIn, setBgmFadeIn] = useState(2)
    const [bgmFadeOut, setBgmFadeOut] = useState(2)
    const bgmRangeRef = useRef({ start: 0, end: Infinity, valid: true, fadeIn: 2, fadeOut: 2 })
    const [bgmVolume, setBgmVolume] = useState(0.08)
    const [savingBgmVolume, setSavingBgmVolume] = useState(false)
    const [selectedSfxAssetId, setSelectedSfxAssetId] = useState('')
    const [sfxPickerOpenRequest, setSfxPickerOpenRequest] = useState(0)
    const [previewBgmUrl, setPreviewBgmUrl] = useState('')
    const previewBgmAudioRef = useRef<HTMLAudioElement | null>(null)
    const vrewPreviewVideoRef = useRef<HTMLVideoElement | null>(null)
    const previewVideoIdentityRef = useRef('')
    const previewTransitionVisualRef = useRef<{ sceneNumber: number; imageUrl: string; videoUrl: string } | null>(null)
    const previewPrefetchRef = useRef<Map<string, HTMLImageElement | HTMLVideoElement>>(new Map())
    const vrewPlaybackCancelRef = useRef(0)
    const vrewProgressTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
    const [vrewSegmentStatus, setVrewSegmentStatus] = useState<Partial<Record<string, 'loading' | 'generating' | 'ready' | 'stale' | 'error'>>>({})
    const [vrewActiveTokenIndex, setVrewActiveTokenIndex] = useState(-1)
    const [isSubtitleSyncing, setIsSubtitleSyncing] = useState(false)
    const [subtitleSyncProgress, setSubtitleSyncProgress] = useState('')
    const subtitleSyncControllerRef = useRef<AbortController | null>(null)
    const [openVoicePickerKey, setOpenVoicePickerKey] = useState('')
    const [voicePickerDraft, setVoicePickerDraft] = useState('')
    const [voicePickerSearch, setVoicePickerSearch] = useState('')
    const [voicePickerPreviewUrl, setVoicePickerPreviewUrl] = useState('')
    const [localSubtitles, setLocalSubtitles] = useState<any[]>([])
    const speechSubtitlesRef = useRef<any[]>([])
    speechSubtitlesRef.current = localSubtitles
    const speechContextRef = useRef<AudioContext | null>(null)
    const speechGainCleanupRef = useRef<(() => void) | null>(null)
    useEffect(() => () => {
        speechGainCleanupRef.current?.()
        void speechContextRef.current?.close()
    }, [])
    const [subtitleTranslations, setSubtitleTranslations] = useState<Partial<Record<SubtitleTranslationLanguage, Record<string, string>>>>({})
    const [translatingSubtitleLanguage, setTranslatingSubtitleLanguage] = useState<SubtitleTranslationLanguage | null>(null)
    const [subtitleTranslationError, setSubtitleTranslationError] = useState('')
    const [translationFailureNoticeDismissed, setTranslationFailureNoticeDismissed] = useState(false)
    const subtitleTranslationRequestRef = useRef('')
    const subtitleTranslationControllerRef = useRef<AbortController | null>(null)
    const subtitleSyncContextRef = useRef({ subtitles: localSubtitles, projectId: selectedProject?.project?.id })
    subtitleSyncContextRef.current = { subtitles: localSubtitles, projectId: selectedProject?.project?.id }
    useEffect(() => () => subtitleSyncControllerRef.current?.abort(new Error('페이지를 떠나 보정이 취소되었습니다.')), [selectedProject?.project?.id, currentNav])
    const savedStudioNarrator = localSubtitles.find(sub => isVoiceStudioVoice(String(sub?.voice_id || '')))
    useEffect(() => {
        setVrewNarrationVoice(savedStudioNarrator?.voice_id || 'gemini:Charon')
        setVoiceStudioDirection(savedStudioNarrator?.voice_direction || '')
    }, [selectedProject?.project?.id, savedStudioNarrator?.voice_id, savedStudioNarrator?.voice_direction])
    const setCurrentNav = (next: StdNavKey) => { void guardedNavigation(() => setCurrentNavRaw(next)) }
    useEffect(() => {
        const followLink = (event: MouseEvent) => {
            if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
            const anchor = (event.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null
            if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return
            const url = new URL(anchor.href, window.location.href)
            if (!['http:', 'https:'].includes(url.protocol) || url.href === window.location.href || (url.origin === window.location.origin && url.pathname === window.location.pathname && url.search === window.location.search)) return
            if (!navigationConfigRef.current.needsSave()) return
            event.preventDefault(); event.stopPropagation()
            void guardedNavigation(() => { window.location.assign(url.href) })
        }
        document.addEventListener('click', followLink, true)
        return () => document.removeEventListener('click', followLink, true)
    }, [guardedNavigation])
    const [isSubtitleSaved, setIsSubtitleSaved] = useState<boolean>(false)
    const [subtitleSaveState, setSubtitleSaveStateRaw] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
    const subtitleSaveStateRef = useRef(subtitleSaveState)
    const setSubtitleSaveState = (next: typeof subtitleSaveState) => { subtitleSaveStateRef.current = next; setSubtitleSaveStateRaw(next) }
    const subtitleSaveRevisionRef = useRef(0)
    const subtitleTextSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const subtitleActiveProjectRef = useRef(selectedProject?.project?.id)
    subtitleActiveProjectRef.current = selectedProject?.project?.id
    const saveSubtitleProject = useMemo(() => createSubtitleSaveQueue(), [])
    useEffect(() => {
        subtitleSaveRevisionRef.current += 1
        setSubtitleSaveState('idle')
    }, [selectedProject?.project?.id])
    useEffect(() => {
        if (!generatingTts && !submittingProjectId && !['dirty', 'saving', 'error'].includes(subtitleSaveState)) return
        const protectUnsavedEdits = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
        window.addEventListener('beforeunload', protectUnsavedEdits)
        return () => window.removeEventListener('beforeunload', protectUnsavedEdits)
    }, [subtitleSaveState, generatingTts, submittingProjectId])
    const [subPresetList, setSubPresetList] = useState<any[]>(DEFAULT_SUBTITLE_PRESETS)
    const [selectedSubPreset, setSelectedSubPreset] = useState('Gmarket_Default')
    const [newSubPresetName, setNewSubPresetName] = useState('')
    const subtitleStyleSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    useEffect(() => {
        return () => {
            if (subtitleStyleSaveTimerRef.current) clearTimeout(subtitleStyleSaveTimerRef.current)
        }
    }, [])

    useEffect(() => {
        setSelectedSubtitleBlockIndexes([])
        subtitleBlockSelectionAnchorRef.current = null
        subtitleTextSelectionRef.current = null
        setSelectedSubtitleSceneNumbers([])
        setHoveredSubtitleSceneNumber(null)
        setIsTransitionPickerOpen(false)
        setEditingSceneDirection(null)
        setIsMotionPickerOpen(false)
    }, [selectedProject?.project?.id])

    useEffect(() => {
        setIsSubtitleTextEditing(false)
    }, [selectedSubIndex])

    useEffect(() => {
        if (!isSubtitleTextEditing) return
        const timeout = window.setTimeout(() => {
            subtitleTextEditorRef.current?.focus()
            subtitleTextEditorRef.current?.select()
        }, 0)
        return () => window.clearTimeout(timeout)
    }, [isSubtitleTextEditing, selectedSubIndex])

    // 6. 설정(Settings) 페이지 전용 상태 (유저앱 settings.html 100% 동일 구현)

    // 7. 렌더(Render) 탭 전용 상태 (유저앱 render.html 100% 동일 구현)
    const [renderResolution, setRenderResolution] = useState<'1080p' | '720p'>('1080p')
    const [renderUseSubtitles, setRenderUseSubtitles] = useState(true)
    const [renderTarget, setRenderTarget] = useState<'gcs_api' | 'local'>('gcs_api')
    const [isRendering, setIsRendering] = useState(false)
    const [renderProgress, setRenderProgress] = useState(0)
    const [renderLogList, setRenderLogList] = useState<string[]>([
        '대기 중 - 렌더링 시작 버튼을 누르면 작업이 진행됩니다.'
    ])
    const renderVersions = currentNav === 'render' && selectedProject
        ? (selectedProject.render_history || []).map(render => {
            const metadata = render.metadata || {}
            const legacyUrl = [metadata.gcs_public_url, metadata.result_public_url, render.result_file_id]
                .find(url => /^https?:\/\//i.test(String(url || '')))
            const url = render.status === 'completed' ? (render.playback_asset_id
                ? projectAssetFileUrl(selectedProject.project.id, { id: render.playback_asset_id })
                : legacyUrl) : null
            return { ...render, url }
        }) : []
    const latestPlayableRender = [...renderVersions].sort((left, right) => right.render_version - left.render_version)
        .find(render => render.url)
    const renderedVideoUrl = latestPlayableRender?.url || ''

    const [settingsSubTab, setSettingsSubTab] = useState<'basic' | 'orgchart' | 'history' | 'withdrawal' | 'support' | 'announcements'>('basic')
    const [settingName, setSettingName] = useState('김호')
    const [settingNationality, setSettingNationality] = useState('대한민국')
    const [settingPhone, setSettingPhone] = useState('010-0000-0000')
    const [referralCode, setReferralCode] = useState('BDDFAA1E')
    const [selectedCategories, setSelectedCategories] = useState<string[]>(STD_OFFICIAL_CATEGORIES.map(c => c.name))
    const [currentPw, setCurrentPw] = useState('')
    const [newPw, setNewPw] = useState('')
    const [confirmPw, setConfirmPw] = useState('')
    const [profileSavedMsg, setProfileSavedMsg] = useState('')
    const [pwSavedMsg, setPwSavedMsg] = useState('')
    const [walletAddress, setWalletAddress] = useState('')
    const [withdrawAddress, setWithdrawAddress] = useState('')
    const [withdrawAmount, setWithdrawAmount] = useState('')
    const [walletInfo, setWalletInfo] = useState<any>(null)
    const [walletLoading, setWalletLoading] = useState(false)
    const [walletMessage, setWalletMessage] = useState('')
    const [withdrawAsset, setWithdrawAsset] = useState<'USDT' | 'AIR'>('USDT')
    const [swapFromAsset, setSwapFromAsset] = useState<'AIR' | 'USDT'>('AIR')
    const [swapAmount, setSwapAmount] = useState('')
    const [treeViewMode, setTreeViewMode] = useState<'list' | 'card'>('list')
    const [inquiryText, setInquiryText] = useState('')
    const [inquiryCategory, setInquiryCategory] = useState('시스템 문의')

    // 7. 템플릿(Template) 전용 디자인 스튜디오 상태 (유저앱 template.html 100% 동일 구현)
    const [templateBgUrl, setTemplateBgUrl] = useState('')
    const [templateBgColor, setTemplateBgColor] = useState('#000000')
    const [templateBgTransparent, setTemplateBgTransparent] = useState(true)
    const templateCanvasBgColor = templateBgTransparent ? 'transparent' : templateBgColor
    const [templatePresetName, setTemplatePresetName] = useState('')
    const [selectedTemplatePreset, setSelectedTemplatePreset] = useState('')
    const [templatePresets, setTemplatePresets] = useState<any[]>([])
    const [selectedImageTemplatePreset, setSelectedImageTemplatePreset] = useState('')
    const [textLayers, setTextLayers] = useState<Array<{
        id: string
        text: string
        fontSize: number
        color: string
        strokeColor: string
        strokeWidth: number
        fontFamily: string
        x: number
        y: number
    }>>([
        {
            id: 'layer-1',
            text: '장례식 날 발견된 낡은 편지',
            fontSize: 34,
            color: '#ffeb3b',
            strokeColor: '#000000',
            strokeWidth: 4,
            fontFamily: 'GmarketSansBold',
            x: 50,
            y: 35,
        },
        {
            id: 'layer-2',
            text: '통장에 찍힌 실제 수령액 공개',
            fontSize: 26,
            color: '#ffffff',
            strokeColor: '#000000',
            strokeWidth: 3,
            fontFamily: 'GmarketSansBold',
            x: 50,
            y: 65,
        }
    ])
    const [shapeLayers, setShapeLayers] = useState<Array<{
        id: string
        type: 'banner' | 'box'
        color: string
        opacity: number
        y: number
        height: number
    }>>([])

    const loadTemplatePresetsFromStorage = () => {
        try {
            const saved = localStorage.getItem('std_thumbnail_template_presets')
            if (!saved) {
                setTemplatePresets([])
                setSelectedImageTemplatePreset('')
                return
            }
            const customPresets = JSON.parse(saved)
            if (Array.isArray(customPresets)) {
                setTemplatePresets(customPresets)
                setSelectedImageTemplatePreset(prev => customPresets.some((preset: any) => preset.id === prev) ? prev : '')
            }
        } catch (e) {}
    }

    useEffect(() => {
        loadTemplatePresetsFromStorage()
    }, [])

    const applyTemplatePreset = (presetId: string) => {
        setSelectedTemplatePreset(presetId)
        const preset = templatePresets.find(p => p.id === presetId)
        if (!preset?.settings) return
        setTemplateBgUrl(preset.settings.bgUrl || '')
        setTemplateBgColor(preset.settings.bgColor === 'transparent' ? '#000000' : preset.settings.bgColor || '#000000')
        setTemplateBgTransparent(isTemplateBackgroundTransparent(preset.settings))
        setTextLayers((preset.settings.textLayers || []).map((layer: any, index: number) => ({
            ...layer,
            id: layer.id || `layer-${Date.now()}-${index}`,
        })))
        setShapeLayers((preset.settings.shapeLayers || []).map((shape: any, index: number) => ({
            ...shape,
            id: shape.id || `shape-${Date.now()}-${index}`,
        })))
        setMessage(ui("'{name}' 템플릿이 적용되었습니다.", {name: preset.name}))
    }

    const saveTemplatePreset = () => {
        const name = templatePresetName.trim()
        if (!name) {
            alert('프리셋 이름을 입력해주세요.')
            return
        }
        const preset = {
            id: `custom-${Date.now()}`,
            name,
            settings: {
                bgUrl: templateBgUrl,
                bgColor: templateBgColor,
                bgTransparent: templateBgTransparent,
                textLayers,
                shapeLayers,
            },
        }
        const customPresets = [...templatePresets.filter(p => String(p.id).startsWith('custom-')), preset]
        setTemplatePresets(customPresets)
        setSelectedTemplatePreset(preset.id)
        localStorage.setItem('std_thumbnail_template_presets', JSON.stringify(customPresets))
        setTemplatePresetName('')
        setMessage(ui("'{name}' 템플릿 프리셋이 저장되었습니다.", {name}))
    }

    const handleTemplateBgFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        if (!file) return
        if (!file.type.startsWith('image/')) {
            alert('템플릿 배경으로 사용할 이미지 파일만 업로드할 수 있습니다.')
            event.target.value = ''
            return
        }
        setTemplateBgUrl(URL.createObjectURL(file))
        setMessage(ui('템플릿 배경 이미지 ({name})가 적용되었습니다.', {name: file.name}))
        event.target.value = ''
    }

    // 8. 썸네일(Thumbnail) 제작 스튜디오 전용 상태 (유저앱 thumbnail.html 100% 동일 구현)
    const [thumbTitle, setThumbTitle] = useState('')
    const [thumbLayout, setThumbLayout] = useState('face')
    const [thumbStyle, setThumbStyle] = useState('realistic')
    const [thumbStep, setThumbStep] = useState<number>(1)
    const [thumbBgUrl, setThumbBgUrl] = useState('')
    const [thumbnailSaving, setThumbnailSaving] = useState(false)
    const thumbnailSaveLock = useRef(false)
    const [thumbBgUploadFile, setThumbBgUploadFile] = useState<File | null>(null)
    const titleSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const thumbnailDesignAppliedProjectRef = useRef('')
    const codexThumbnailAppliedProjectRef = useRef('')
    const [thumbTextLayers, setThumbTextLayers] = useState<Array<{
        id: string
        text: string
        fontSize: number
        color: string
        strokeColor: string
        strokeWidth: number
        fontFamily: string
        x: number
        y: number
    }>>([])

    useEffect(() => {
        setThumbBgUrl(''); setThumbBgUploadFile(null); setThumbTextLayers([])
        setThumbTitle(''); setThumbStep(1)
        thumbnailDesignAppliedProjectRef.current = ''
        codexThumbnailAppliedProjectRef.current = ''
    }, [selectedProject?.project?.id, mediaSession])

    const normalizeThumbTextLayers = (layers: any[]) => {
        return (Array.isArray(layers) ? layers : [])
            .map((layer: any, index: number) => ({
                id: String(layer?.id || `tlayer-${index + 1}`),
                text: String(layer?.text || ''),
                fontSize: Number(layer?.fontSize || 28),
                color: String(layer?.color || '#ffffff'),
                strokeColor: String(layer?.strokeColor || '#000000'),
                strokeWidth: Number(layer?.strokeWidth ?? 3),
                fontFamily: String(layer?.fontFamily || 'GmarketSansBold'),
                x: Number(layer?.x ?? 50),
                y: Number(layer?.y ?? 50),
            }))
            .filter(layer => layer.text.trim())
    }

    const codexThumbnailData = useMemo(() => {
        const projectPayload = selectedProject?.project?.project_payload || {}
        const progressPayload = selectedProject?.project?.progress_payload || {}
        const hookTexts = [
            ...(Array.isArray(projectPayload.thumbnail_hook_texts) ? projectPayload.thumbnail_hook_texts : []),
            ...(Array.isArray(progressPayload.thumbnail_hook_texts) ? progressPayload.thumbnail_hook_texts : []),
        ]
            .map((text: unknown) => String(text || '').trim())
            .filter((text: string, index: number, all: string[]) => Boolean(text) && all.indexOf(text) === index)
            .slice(0, 3)
        return {
            hookTexts,
            reasoning: String(projectPayload.thumbnail_hook_reasoning || progressPayload.thumbnail_hook_reasoning || '').trim(),
            imagePrompt: String(projectPayload.thumbnail_image_prompt || progressPayload.thumbnail_image_prompt || '').trim(),
            backgroundUrl: String(projectPayload.thumbnail_bg_url || progressPayload.thumbnail_bg_url || '').trim(),
        }
    }, [selectedProject?.project?.project_payload, selectedProject?.project?.progress_payload])

    const thumbnailIdeas = useMemo(() => {
        const badges = ['충격 폭로형', '현실 대비형', '호기심 자극형']
        return codexThumbnailData.hookTexts.map((headline, index) => ({
            id: `codex-idea-${index + 1}`,
            badge: badges[index] || '추천',
            headline,
            subhead: codexThumbnailData.reasoning || '대본을 바탕으로 만든 썸네일 문구',
            prompt: codexThumbnailData.imagePrompt || '이미지 설명을 준비 중입니다.',
        }))
    }, [codexThumbnailData])

    useEffect(() => {
        const projectId = String(selectedProject?.project?.id || '')
        if (!projectId || thumbnailDesignAppliedProjectRef.current === projectId) return
        thumbnailDesignAppliedProjectRef.current = projectId
        const projectPayload = selectedProject?.project?.project_payload || {}
        const progressPayload = selectedProject?.project?.progress_payload || {}
        const design = projectPayload.thumbnail_design || progressPayload.thumbnail_design || null
        if (!design) return

        if (typeof design.title === 'string' && design.title.trim()) setThumbTitle(design.title)
        if (typeof design.layout === 'string' && design.layout.trim()) setThumbLayout(design.layout)
        if (typeof design.style === 'string' && design.style.trim()) setThumbStyle(design.style)
        const designStep = Number(design.step)
        if (Number.isFinite(designStep) && designStep > 0) setThumbStep(Math.floor(designStep))
        const nextLayers = normalizeThumbTextLayers(design.text_layers || design.textLayers || [])
        setThumbTextLayers(nextLayers)
        const designBgUrl = thumbnailEditorBackground(projectPayload, progressPayload)
        if (designBgUrl) {
            setThumbBgUrl(designBgUrl)
            setThumbBgUploadFile(null)
        }
    }, [
        selectedProject?.project?.id,
        selectedProject?.project?.progress_payload,
        selectedProject?.project?.project_payload,
    ])

    useEffect(() => {
        const projectId = String(selectedProject?.project?.id || '')
        if (!projectId || codexThumbnailAppliedProjectRef.current === projectId) return
        codexThumbnailAppliedProjectRef.current = projectId

        const projectPayload = selectedProject?.project?.project_payload || {}
        const progressPayload = selectedProject?.project?.progress_payload || {}
        const hasSavedDesign = Boolean(projectPayload.thumbnail_design || progressPayload.thumbnail_design)
        const projectTitle = String(projectPayload.generated_title || selectedProject?.project?.title || '').trim()
        if (!hasSavedDesign && projectTitle) setThumbTitle(projectTitle)
        if (!hasSavedDesign && codexThumbnailData.hookTexts.length) {
            setThumbTextLayers(codexThumbnailData.hookTexts.slice(0, 1).map((text, index) => ({
                id: `codex-layer-${projectId}-${index + 1}`,
                text,
                fontSize: index === 0 ? 34 : 26,
                color: index === 0 ? '#ffeb3b' : '#ffffff',
                strokeColor: '#000000',
                strokeWidth: index === 0 ? 4 : 3,
                fontFamily: 'GmarketSansBold',
                x: 50,
                y: index === 0 ? 35 : 65,
            })))
            setThumbStep(2)
        }
        const generatedBackgroundUrl = sanitizeAssetUrl(codexThumbnailData.backgroundUrl)
        if (!hasSavedDesign && generatedBackgroundUrl) {
            setThumbBgUrl(generatedBackgroundUrl)
            setThumbBgUploadFile(null)
        }
    }, [selectedProject?.project?.id, selectedProject?.project?.title, selectedProject?.project?.project_payload, selectedProject?.project?.progress_payload, codexThumbnailData])

    const handleSyncScriptToScenesAndSubtitles = async (showSuccessAlert: boolean = true, overrideScript?: string) => {
        if (!selectedProject) return false
        const scriptToUse = cleanScriptContextText(overrideScript || customScriptText || selectedProject.project?.project_payload?.script || '')
        const originalWorkerScript = findOriginalWorkerScript(selectedProject)
        if (!scriptToUse.trim()) {
            if (showSuccessAlert) alert('동기화할 대본 내용이 없습니다.')
            return false
        }
        const totalCount = estimateRequiredSceneCount(scriptToUse, selectedProject.scenes.length)
        const partitioned = partitionScriptByExistingSceneBoundaries(scriptToUse, selectedProject.scenes || [], totalCount)
        const buildExtendedSceneImagePrompt = (sceneText: string, sceneNumber: number) => {
            const topicTitle = selectedProject.project?.title || selectedProject.project?.project_payload?.title || ''
            const style = selectedProject.project?.image_style || selectedProject.project?.project_payload?.image_style || 'realistic cinematic Korean story'
            return [
                `Scene ${sceneNumber} visual for "${topicTitle}".`,
                `Narration beat: ${sceneText || 'quiet emotional story moment'}`,
                `Style: ${style}.`,
                'Photorealistic Korean longform story scene, consistent characters, cinematic lighting, no text, no captions, no subtitles, no logos.',
            ].join(' ')
        }

        const syncedAt = new Date().toISOString()
        const updatedScenes = Array.from({ length: totalCount }, (_, i) => selectedProject.scenes[i] || ({
            id: `generated-${i + 1}`,
            scene_number: i + 1,
            visual_type: i < 12 ? 'video' : 'image',
            image_url: '',
            video_url: null,
            asset_status: 'missing',
        })).map((s: any, idx: number) => {
            const sceneNumber = s.scene_number || idx + 1
            const sceneText = partitioned[idx] || ''
            const fallbackText = sceneText || s.scene_text || s.script_excerpt || s.text || ''
            return {
                ...s,
                scene_number: sceneNumber,
                scene_order: s.scene_order || sceneNumber,
                text: fallbackText,
                scene_text: fallbackText,
                script_text: fallbackText,
                script_excerpt: fallbackText,
                narration: fallbackText,
                narration_text: fallbackText,
                prompt_ko: fallbackText,
                image_prompt: sceneText
                    ? buildExtendedSceneImagePrompt(sceneText, sceneNumber)
                    : (s.image_prompt || buildExtendedSceneImagePrompt(fallbackText, sceneNumber)),
                metadata: {
                    ...(s.metadata || {}),
                    script_excerpt: fallbackText,
                    narration_text: fallbackText,
                    synced_from_full_script_at: syncedAt,
                },
            }
        })

        const updatedSubs = generateSynchronizedSubtitles(scriptToUse, updatedScenes, Number(subMaxChars) || 20)
        const persistedScenes = updatedScenes.map((scene: any, index: number) => ({
            scene_number: Number(scene?.scene_number || scene?.scene_order || index + 1),
            scene_title: String(scene?.scene_title || `Scene ${index + 1}`),
            scene_text: String(scene?.scene_text || scene?.script_excerpt || scene?.text || ''),
            image_prompt: String(scene?.image_prompt || ''),
            video_prompt: (comicProject || baseIsStdVideoPromptScene(scene?.scene_number || scene?.scene_order || index + 1, selectedProject.project))
                ? String(scene?.video_prompt || '')
                : '',
            metadata: {
                ...(scene?.metadata || {}),
                script_excerpt: String(scene?.scene_text || scene?.script_excerpt || scene?.text || ''),
                visual_type: baseIsStdVideoPromptScene(scene?.scene_number || scene?.scene_order || index + 1, selectedProject.project)
                    ? (scene?.visual_type || 'video')
                    : 'image',
                video_prompt_required: baseIsStdVideoPromptScene(scene?.scene_number || scene?.scene_order || index + 1, selectedProject.project),
                synced_from_full_script_at: syncedAt,
            },
        }))
        const updatedStructure = {
            ...(selectedProject.project?.project_payload?.structure || {}),
            scenes: updatedScenes,
        }

        const updatedProject = {
            ...selectedProject,
            scenes: updatedScenes,
            project: {
                ...selectedProject.project,
                project_payload: {
                    ...selectedProject.project?.project_payload,
                    original_worker_script: originalWorkerScript,
                    script: scriptToUse,
                    structure: updatedStructure,
                    scenes: updatedScenes,
                    subtitles: updatedSubs,
                    subtitles_saved: true,
                }
            }
        }

        setSelectedProject(updatedProject)
        setCustomScriptText(scriptToUse)
        setLocalSubtitles(updatedSubs)
        rememberProjectState(updatedProject)
        if (selectedProject.project?.id) {
            try {
                const res = await fetch('/api/std/projects/' + selectedProject.project.id, {
                    method: 'PATCH',
                    headers: authedJsonHeaders,
                    body: JSON.stringify({
                        allow_scene_update: true,
                        progress_payload: {
                            subtitles_saved: true,
                            subtitles_completed: false,
                            subtitle_tts_completed: false,
                            subtitle_tts_completed_at: null,
                        },
                        project_payload: {
                            original_worker_script: originalWorkerScript,
                            script: scriptToUse,
                            structure: {
                                ...(selectedProject.project.project_payload?.structure || {}),
                            },
                            scenes: persistedScenes,
                            subtitles: updatedSubs,
                            subtitles_saved: true,
                            render_settings: {
                                ...(selectedProject.project.project_payload?.render_settings || {}),
                                subtitle_max_chars: Number(subMaxChars) || 20,
                            },
                        },
                    }),
                })
                const payload = await safeParseJson(res, 'Script sync save failed')
                if (!res.ok || payload.success === false) {
                    throw new Error(payload.error || 'Script sync save failed')
                }
                if (payload.project) {
                    const persistedProject = {
                        ...updatedProject,
                        project: payload.project,
                        scenes: Array.isArray(payload.scenes)
                            ? mergeServerScenesPreservingMedia(payload.scenes, updatedProject.scenes, updatedProject.assets || [], payload.project?.id)
                            : updatedScenes,
                    }
                    setSelectedProject(persistedProject)
                    rememberProjectState(persistedProject)
                }
            } catch (error: any) {
                console.warn('[script sync save]', error?.message)
                const detail = localizeStdActionError(error, currentLocale, 'subtitle_save')
                setMessage(detail)
                if (showSuccessAlert) alert(detail)
                return false
            }
        }
        setScriptSyncDirty(false)
        if (showSuccessAlert) {
            alert('✅ 씬 페이싱(1~18: 5초, 19~24: 7초, 25~30: 10초, 31~45: 12초, 46~60: 15초, 61씬 이후: 18초) 기준으로 대본과 자막을 동기화했습니다.')
        }
        return true
    }

    const restoreOriginalWorkerScript = async () => {
        if (!selectedProject) return
        const originalScript = findOriginalWorkerScript(selectedProject)
        if (!originalScript) {
            alert('복구할 워커 원본 대본이 없습니다.')
            return
        }
        setMessage('워커 원본 대본으로 되돌리는 중...')
        const restored = await handleSyncScriptToScenesAndSubtitles(false, originalScript)
        if (!restored) return
        setMessage('워커 원본 대본으로 복구했습니다.')
        alert('워커 원본 대본을 복구하고 씬/자막까지 다시 동기화했습니다.')
    }

    const ensureScriptSyncedBeforeAction = async () => {
        if (!selectedProject) return false
        const currentScript = cleanScriptContextText(customScriptText || '')
        const savedScript = cleanScriptContextText(selectedProject.project?.project_payload?.script || '')
        if (!currentScript.trim()) return true
        if (!scriptSyncDirty && currentScript === savedScript) return true
        setMessage(submissionNoticeCopy(currentLocale).saving)
        return await handleSyncScriptToScenesAndSubtitles(false)
    }

    const totalDuration = useMemo(() => {
        if (!localSubtitles || localSubtitles.length === 0) return 60.0
        const last = localSubtitles[localSubtitles.length - 1]
        const end = Number(last.end_num ?? last.end_time)
        return Number.isFinite(end) && end > 0 ? end : 60.0
    }, [localSubtitles])

    const formatTime = (sec: number): string => {
        if (isNaN(sec) || !isFinite(sec)) return "00:00"
        const m = Math.floor(sec / 60)
        const s = Math.floor(sec % 60)
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
    }

    // 실시간 재생 루프
    useEffect(() => {
        if (currentNav === 'subtitle_vrew') return
        let interval: any = null
        if (isPlayingPreview) {
            interval = setInterval(() => {
                setPlaybackTime(prev => {
                    const nextTime = Math.round((prev + 0.1) * 10) / 10
                    if (nextTime >= totalDuration) {
                        setIsPlayingPreview(false)
                        return totalDuration
                    }
                    return nextTime
                })
            }, 100)
        } else if (interval) {
            clearInterval(interval)
        }
        return () => {
            if (interval) clearInterval(interval)
        }
    }, [currentNav, isPlayingPreview, totalDuration])

    // Vrew playback owns its selected row (the recorded timeline may differ from editor timing).
    useEffect(() => {
        if (currentNav === 'subtitle_vrew') return
        if (!localSubtitles || localSubtitles.length === 0) return
        const activeIdx = localSubtitles.findIndex(s => {
            const start = s.start_num ?? Number(s.start_time) ?? 0
            const end = s.end_num ?? Number(s.end_time) ?? (start + 3.0)
            return playbackTime >= start && playbackTime < end
        })
        if (activeIdx >= 0 && activeIdx !== selectedSubIndex) {
            setSelectedSubIndex(activeIdx)
        }
    }, [currentNav, playbackTime, localSubtitles])

    const authedJsonHeaders = useMemo<Record<string, string>>(() => {
        const headers: Record<string, string> = {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        }
        if (isImpersonating && impersonateEmail) {
            headers['x-impersonate-email'] = impersonateEmail
        }
        return headers
    }, [token, isImpersonating, impersonateEmail])

    const sceneAeEnabled = isWuxiaMovingtoon(selectedProject?.project)
    const sceneAe = useStdSceneAe(sceneAeEnabled && token ? selectedProject?.project?.id || '' : '', authedJsonHeaders, currentNav === 'subtitle_vrew')
    const sceneAeDraftCount = Object.keys(sceneAe.drafts).length
    const sceneAeBaseline = (scene: any, number: number) => {
        const structure = selectedProject?.project?.project_payload?.structure
        const payload = selectedProject?.project?.project_payload
        const planned = structure?.scenes?.find((item: any) => Number(item.scene_number) === number)
        const cut = scene?.metadata?.cut_id ?? planned?.cut_id
        const manual = (payload?.manual_ae_directions ?? structure?.manual_ae_directions)?.directions
        const authored = scene?.metadata?.ae_instruction ?? planned?.ae_instruction
            ?? (cut && Array.isArray(manual) ? manual.find((entry: any) => entry.cut_id === cut) : null)
        return finalSceneEffects.get(number)?.ae_directions?.join('\n')
            || (typeof authored === 'string' ? authored : [authored?.title, ...(Array.isArray(authored?.effects) ? authored.effects : []).map((item: any) => [item.target, item.description || item.instruction].filter(Boolean).join(' · '))].filter(Boolean).join('\n'))
    }

    useEffect(() => {
        if (!topicProjectOpen || !token) return
        let active = true
        const scope = projectListScopeRef.current
        const generation = projectListGenerationRef.current
        const forceRefresh = forceProjectListRefreshRef.current
        forceProjectListRefreshRef.current = false
        setProjectsRefreshing(true)
        setProjectsLoadError('')
        void fetchSharedProjectList('/api/std/projects', authedJsonHeaders, forceRefresh)
            .then(async response => {
                const result = await response.json()
                if (!response.ok || result.success !== true || !Array.isArray(result.projects)) throw new Error('Invalid project list')
                if (active) acceptProjectList(result.projects, scope, generation)
            }).catch(() => {
                if (active) setProjectsLoadError('프로젝트 목록을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.')
            }).finally(() => {
                if (active) setProjectsRefreshing(false)
            })
        return () => { active = false }
    }, [topicProjectOpen, token, authedJsonHeaders, projectsRefreshKey])

    useEffect(() => {
        if (!token) return
        const selected = selectedProject?.project
        const candidates: any[] = [...(topicProjectOpen ? projects : []), ...(selected ? [selected] : [])]
        const unique = [...new Map(candidates.filter(project => project?.id && project?.title).map(project => [String(project.id), project])).values()]
        const missing = unique.filter((project: any) => !localizedProjectTitle(project, currentLocale)
            && projectTitleTranslations[JSON.stringify([currentLocale, project.id, project.title])] === undefined).slice(0, 100)
        if (!missing.length) return
        let active = true
        let retryTimer: number | undefined
        const scope = projectListScopeRef.current
        const requestKey = JSON.stringify([scope, currentLocale, missing.map(project => [project.id, project.title])])
        let request = projectTitleRequests.current.get(requestKey)
        if (!request) {
            request = fetch('/api/std/projects/title-translations', {
                method: 'POST', headers: authedJsonHeaders,
                body: JSON.stringify({ locale: currentLocale, ids: missing.map(project => project.id) }),
            }).then(response => {
                if (!response.ok) throw new Error(`Title translation request failed (${response.status})`)
                return response.json()
            })
            projectTitleRequests.current.set(requestKey, request)
            void request.finally(() => {
                if (projectTitleRequests.current.get(requestKey) === request) projectTitleRequests.current.delete(requestKey)
            }).catch(() => {})
        }
        void request.then(result => {
            if (projectListScopeRef.current !== scope) return
            if (!Array.isArray(result?.translations) || !result.translations.length) throw new Error('Incomplete title translations')
            saveProjectListTitleTranslations(localStorage, scope, currentLocale, result.translations)
            setProjectTitleTranslations(previous => {
                const next = { ...previous }
                for (const item of result.translations) next[JSON.stringify([currentLocale, item.id, item.source])] = item.title
                return result.translations.some((item: any) => previous[JSON.stringify([currentLocale, item.id, item.source])] !== item.title) ? next : previous
            })
        }).catch(error => {
            console.warn('[STD project title translation]', error?.message || 'Request failed')
            if (active) retryTimer = window.setTimeout(() => setProjectTitleRetry(value => value + 1), 10000)
        })
        return () => { active = false; if (retryTimer) window.clearTimeout(retryTimer) }
    }, [topicProjectOpen, token, projects, selectedProject?.project?.id, selectedProject?.project?.title, currentLocale, authedJsonHeaders, projectTitleTranslations, projectTitleRetry])

    const openProjectList = () => { setProjectsRefreshing(true); setTopicProjectOpen(true) }
    const refreshProjectList = () => {
        forceProjectListRefreshRef.current = true
        projectListGenerationRef.current++
        setProjectsRefreshKey(value => value + 1)
    }

    useEffect(() => {
        if (!topicProjectOpen || !token || projectsRefreshing) return
        let lastRefresh = 0
        const refreshVisibleList = () => {
            if (document.visibilityState !== 'visible' || Date.now() - lastRefresh < 1000) return
            lastRefresh = Date.now()
            refreshProjectList()
        }
        const timer = window.setInterval(refreshVisibleList, 15000)
        window.addEventListener('focus', refreshVisibleList)
        document.addEventListener('visibilitychange', refreshVisibleList)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener('focus', refreshVisibleList)
            document.removeEventListener('visibilitychange', refreshVisibleList)
        }
    }, [topicProjectOpen, token, projectsRefreshing])

    const authedUploadHeaders = useMemo<Record<string, string>>(() => {
        const headers: Record<string, string> = {
            Authorization: `Bearer ${token}`,
        }
        if (isImpersonating && impersonateEmail) {
            headers['x-impersonate-email'] = impersonateEmail
        }
        return headers
    }, [token, isImpersonating, impersonateEmail])

    useEffect(() => {
        if (!token) return
        let cancelled = false
        fetch('/api/std/subtitle-translation-settings', { headers: authedJsonHeaders })
            .then(res => res.json())
            .then(payload => {
                if (cancelled || !payload?.success) return
                setSubtitleTranslationScope(payload.scope === 'all' ? 'all' : 'thai_only')
            })
            .catch(() => {
                if (!cancelled) setSubtitleTranslationScope('thai_only')
            })
        return () => {
            cancelled = true
        }
    }, [token, authedJsonHeaders])

    const alignedSubtitleTranslations = useMemo(() => Object.fromEntries(
        SUBTITLE_REVIEW_LANGUAGES.map(language => [language,
            remapSubtitleTranslationMap(subtitleTranslations[language] || {}, localSubtitles),
        ]),
    ), [subtitleTranslations, localSubtitles])

    const hasSubtitleTranslationFailure = subtitleReviewLocale && Object.values(alignedSubtitleTranslations[subtitleReviewLocale] || {}).some(isSubtitleTranslationFailure)
    useEffect(() => { setTranslationFailureNoticeDismissed(false) }, [selectedProject?.project?.id])

    const persistedSubtitleTranslations = selectedProject?.project?.project_payload?.subtitle_translations

    useEffect(() => {
        subtitleTranslationControllerRef.current?.abort()
        subtitleTranslationRequestRef.current = ''
        setTranslatingSubtitleLanguage(null)
        setSubtitleTranslationError('')
        setSubtitleTranslations(Object.fromEntries(
            SUBTITLE_REVIEW_LANGUAGES.map(language => [
                language,
                translationMapFromBlocks(persistedSubtitleTranslations?.[language]?.blocks),
            ]),
        ))
        return () => subtitleTranslationControllerRef.current?.abort()
    }, [selectedProject?.project?.id, persistedSubtitleTranslations])

    const translateSubtitleBlocks = useCallback(async (
        targetLanguage: SubtitleTranslationLanguage,
        force = false,
        sourceSubtitles?: any[],
        options?: { targetIndex?: number },
    ) => {
        const projectId = String(selectedProject?.project?.id || '')
        const subtitlesForTranslation = Array.isArray(sourceSubtitles) ? sourceSubtitles : localSubtitles
        const blocks = subtitlesForTranslation.map((subtitle: any, index: number) => ({
            index,
            source_text: String(subtitle?.text || '').trim(),
        })).filter(block => block.source_text)
        const translateIndexes = subtitleTranslationIndexes(subtitlesForTranslation, options?.targetIndex)
        if (!projectId || blocks.length === 0 || translateIndexes.length === 0) return

        const signature = `${projectId}|${targetLanguage}|${blocks.map(block => `${block.index}:${block.source_text}`).join('\u0001')}`
        if (!force && subtitleTranslationRequestRef.current === signature) return
        subtitleTranslationControllerRef.current?.abort()
        const controller = new AbortController()
        subtitleTranslationControllerRef.current = controller
        subtitleTranslationRequestRef.current = signature
        setTranslatingSubtitleLanguage(targetLanguage)
        setTranslationFailureNoticeDismissed(false)
        setSubtitleTranslationError('')
        try {
            const languageName = SUBTITLE_REVIEW_COPY[targetLanguage].name
            let payload: any
            let jobId: string | undefined
            const startedAt = Date.now()
            do {
                if (controller.signal.aborted) return
                const response = await fetch(`/api/std/projects/${encodeURIComponent(projectId)}/subtitle-translations`, {
                    method: 'POST', headers: authedJsonHeaders, signal: controller.signal,
                    body: JSON.stringify({ target_language: targetLanguage, translate_indexes: translateIndexes, force_indexes: options?.targetIndex === undefined ? [] : [options.targetIndex], blocks, job_id: jobId }),
                })
                payload = await safeParseJson(response, `${languageName} 자막 번역에 실패했습니다.`)
                if (!response.ok || !payload?.success) throw new Error(payload?.error || `${languageName} 자막 번역에 실패했습니다.`)
                if (payload.pending) {
                    jobId = payload.job_id
                    setMessage('자막 번역을 준비하거나 진행하고 있습니다.')
                    if (Date.now() - startedAt > 30 * 60 * 1000) throw new Error('번역이 지연되고 있습니다. 번역 요청은 저장되어 있습니다.')
                    await new Promise<void>(resolve => {
                        const done = () => { window.clearTimeout(timer); controller.signal.removeEventListener('abort', done); resolve() }
                        const timer = window.setTimeout(done, 3000)
                        controller.signal.addEventListener('abort', done, { once: true })
                    })
                }
            } while (payload.pending)
            const translatedMap = translationMapFromBlocks(payload.blocks)
            if (blocks.some(block => translateIndexes.includes(block.index) && !translatedMap[subtitleTranslationKey(block.index, block.source_text)])) {
                throw new Error('일부 자막 블록의 번역이 누락되었습니다.')
            }
            if (controller.signal.aborted) return
            setSubtitleTranslations(prev => ({ ...prev, [targetLanguage]: translatedMap }))
            setSelectedProject((prev: any) => {
                if (!prev || String(prev.project?.id || '') !== projectId) return prev
                return {
                    ...prev,
                    project: {
                        ...prev.project,
                        project_payload: {
                            ...(prev.project.project_payload || {}),
                            subtitle_translations: {
                                ...(prev.project.project_payload?.subtitle_translations || {}),
                                [targetLanguage]: {
                                    version: 1,
                                    updated_at: new Date().toISOString(),
                                    blocks: payload.blocks,
                                },
                            },
                        },
                    },
                }
            })
            setMessage(payload.translated_count > 0
                ? `자막 ${payload.translated_count}개를 블록 그대로 ${languageName}로 번역했습니다.`
                : `저장된 ${languageName} 자막 번역을 불러왔습니다.`)
        } catch (error: any) {
            if (controller.signal.aborted) return
            subtitleTranslationRequestRef.current = ''
            const errorMessage = error?.message || '자막 번역에 실패했습니다.'
            setSubtitleTranslationError(errorMessage)
            setMessage(`❌ ${errorMessage}`)
        } finally {
            if (subtitleTranslationControllerRef.current === controller) {
                setTranslatingSubtitleLanguage(null)
            }
        }
    }, [selectedProject?.project?.id, localSubtitles, authedJsonHeaders, persistedSubtitleTranslations])

    useEffect(() => {
        if (!subtitleReviewLocale || currentNav !== 'subtitle_vrew' || localSubtitles.length === 0) return
        const activeTranslations = alignedSubtitleTranslations[subtitleReviewLocale] || {}
        const hasMissingTranslation = localSubtitles.some((subtitle: any, index: number) => {
            const sourceText = String(subtitle?.text || '').trim()
            return !subtitle.translation_manual && sourceText && !activeTranslations[subtitleTranslationKey(index, sourceText)]
        })
        if (!hasMissingTranslation) return
        const timer = window.setTimeout(() => void translateSubtitleBlocks(subtitleReviewLocale, false), 700)
        return () => window.clearTimeout(timer)
    }, [subtitleReviewLocale, currentNav, localSubtitles, alignedSubtitleTranslations, translateSubtitleBlocks])

    const safeParseJson = async (res: Response, fallbackErrMsg: string) => {
        try {
            const text = await res.text()
            if (!text) return {}
            try {
                return JSON.parse(text)
            } catch {
                const raw = text.slice(0, 1000)
                const payloadTooLarge = res.status === 413 || raw.includes('FUNCTION_PAYLOAD_TOO_LARGE')
                return {
                    error: payloadTooLarge
                        ? '파일 용량이 커서 직접 업로드 방식으로 다시 시도합니다.'
                        : fallbackErrMsg || `Request failed with HTTP ${res.status}`,
                    raw,
                }
            }
        } catch (error: any) {
            return {
                error: error?.message || fallbackErrMsg || `Request failed with HTTP ${res.status}`,
            }
        }
    }

    const loadMusicMissions = async () => {
        if (!token) return
        setMusicMissionLoading(true)
        try {
            const res = await fetch('/api/std/music-missions?limit=50', { headers: authedJsonHeaders })
            const data = await safeParseJson(res, 'Music missions load failed')
            if (!res.ok || data.success === false) throw new Error(data.error || 'Music missions load failed')
            setMusicMissions(Array.isArray(data.tasks) ? data.tasks : [])
        } catch (error: any) {
            setMessage(error?.message || 'Music missions load failed')
        } finally {
            setMusicMissionLoading(false)
        }
    }

    useEffect(() => {
        if (currentNav === 'music_missions' && token) {
            loadMusicMissions()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentNav, token])

    const updateMusicDraft = (missionId: string, patch: Partial<MusicSubmissionDraft>) => {
        setMusicSubmissionDrafts(prev => ({
            ...prev,
            [missionId]: {
                ...(prev[missionId] || {}),
                ...patch,
            },
        }))
    }

    const submitMusicMission = async (mission: MusicMission) => {
        const draft = musicSubmissionDrafts[mission.id] || {}
        const file = draft.file
        if (!file) {
            setMessage('업로드할 음악 파일을 선택하세요.')
            return
        }
        if (!draft.tool_name?.trim()) {
            setMessage('생성 도구명을 입력하세요.')
            return
        }
        if (!draft.prompt_used?.trim()) {
            setMessage('실제 사용한 프롬프트를 입력하세요.')
            return
        }
        if (!draft.license_confirmed || !draft.originality_confirmed || !draft.commercial_use_confirmed) {
            setMessage('라이선스/원본성/상업 사용 확인을 모두 체크하세요.')
            return
        }

        setUploadingKey(`music-${mission.id}`)
        try {
            const initRes = await fetch('/api/std/music-missions/upload-init', {
                method: 'POST',
                headers: authedJsonHeaders,
                body: JSON.stringify({
                    task_id: mission.id,
                    mime_type: file.type || 'audio/mpeg',
                    file_name: file.name,
                    file_size: file.size,
                }),
            })
            const initPayload = await safeParseJson(initRes, 'Music upload init failed')
            if (!initRes.ok || !initPayload.upload_url) throw new Error(initPayload.error || 'Music upload init failed')

            const uploadRes = await fetch(initPayload.upload_url, {
                method: 'PUT',
                headers: { 'Content-Type': file.type || 'application/octet-stream' },
                body: file,
            })
            const uploadPayload = await safeParseJson(uploadRes, 'Drive music upload failed')
            if (!uploadRes.ok || !uploadPayload.id) throw new Error(uploadPayload.error || 'Drive music upload failed')

            const submitRes = await fetch('/api/std/music-missions/submit', {
                method: 'POST',
                headers: authedJsonHeaders,
                body: JSON.stringify({
                    task_id: mission.id,
                    drive_file_id: uploadPayload.id,
                    target_folder_id: initPayload.target_folder_id,
                    file_name: file.name,
                    mime_type: file.type || 'audio/mpeg',
                    file_size: file.size,
                    tool_name: draft.tool_name,
                    prompt_used: draft.prompt_used,
                    lyrics: draft.lyrics || '',
                    license_confirmed: draft.license_confirmed,
                    originality_confirmed: draft.originality_confirmed,
                    commercial_use_confirmed: draft.commercial_use_confirmed,
                }),
            })
            const submitPayload = await safeParseJson(submitRes, 'Music submission failed')
            if (!submitRes.ok || submitPayload.success === false) throw new Error(submitPayload.error || 'Music submission failed')

            setMusicSubmissionDrafts(prev => ({
                ...prev,
                [mission.id]: {
                    tool_name: draft.tool_name,
                    prompt_used: mission.prompt,
                    license_confirmed: false,
                    originality_confirmed: false,
                    commercial_use_confirmed: false,
                },
            }))
            setMessage('음악 제출이 접수되었습니다. 검수 결과를 기다려 주세요.')
            await loadMusicMissions()
        } catch (error: any) {
            setMessage(error?.message || 'Music submission failed')
        } finally {
            setUploadingKey('')
        }
    }

    const getProjectSyncedTitle = (projectPayload: SelectedProjectPayload | null | undefined) => {
        return String(
            projectPayload?.project?.title ||
            projectPayload?.project?.project_payload?.title ||
            projectPayload?.project?.project_payload?.video_title ||
            ''
        )
    }

    const projectTitleContent = (project: any, fallback: string) => {
        const title = getProjectSyncedTitle(project) || fallback
        const data = project?.project || project
        const fetchedTitle = projectTitleTranslations[JSON.stringify([currentLocale, data?.id, title])]
        const localizedTitle = localizedProjectTitle(data, currentLocale) || (fetchedTitle !== title ? fetchedTitle : '')
        const topicNumber = data?.topic_queue_id ?? data?.project_payload?.topic_queue_id ?? data?.source_payload?.topic_queue_id ?? data?.project_payload?.topic_id
        return <>
            {topicNumber != null && <span className="block text-[7px] font-medium leading-tight text-blue-100/70">#{topicNumber}</span>}
            <span className="block truncate">{title}</span>
            {localizedTitle && <span className="mt-0.5 block truncate text-[10px] font-medium leading-4 text-blue-100/70">{localizedTitle}</span>}
        </>
    }

    const persistProjectTitle = (projectId: string, title: string) => {
        if (!projectId || projectId.startsWith('proj-') || !token) return
        if (titleSaveTimerRef.current) clearTimeout(titleSaveTimerRef.current)
        titleSaveTimerRef.current = setTimeout(async () => {
            try {
                await fetch('/api/std/projects/' + projectId, {
                    method: 'PATCH',
                    headers: authedJsonHeaders,
                    body: JSON.stringify({
                        title,
                        project_payload: {
                            title,
                            video_title: title,
                        },
                    }),
                })
            } catch (error) {
                console.warn('[STD] project title sync failed:', error)
            }
        }, 600)
    }

    const syncProjectTitle = (rawTitle: string, options: { persist?: boolean } = {}) => {
        const nextTitle = rawTitle
        const currentProjectId = selectedProject?.project?.id || ''
        setThumbTitle(nextTitle)

        setSelectedProject(prev => {
            if (!prev) return prev
            const updated: SelectedProjectPayload = {
                ...prev,
                project: {
                    ...prev.project,
                    title: nextTitle,
                    project_payload: {
                        ...(prev.project.project_payload || {}),
                        title: nextTitle,
                        video_title: nextTitle,
                    },
                },
            }
            rememberProjectState(updated)
            return updated
        })
        // The project list reloads saved titles when opened; drafts stay in the editor.

        if (options.persist !== false) {
            if (nextTitle.trim()) persistProjectTitle(currentProjectId, nextTitle.trim())
            else if (titleSaveTimerRef.current) clearTimeout(titleSaveTimerRef.current)
        }
    }

    useEffect(() => {
        return () => {
            if (titleSaveTimerRef.current) clearTimeout(titleSaveTimerRef.current)
        }
    }, [])

    useEffect(() => {
        if (typeof document === 'undefined') return
        if (token) {
            document.cookie = `std_session_token=${encodeURIComponent(token)}; Path=/; Max-Age=${60 * 60 * 24 * 30}; SameSite=Lax`
        } else {
            document.cookie = 'std_session_token=; Path=/; Max-Age=0; SameSite=Lax'
        }
    }, [token])

    // 스크립트 컨텍스트에서 AI 생성 메타 지시문(First-minute micro beat 1/12... 등)을 제거하고 순수 대본만 정제하는 함수
    const cleanScriptContextText = (text: string | null | undefined): string => {
        if (!text) return ''
        let cleaned = stripGeneratedPlanningText(text)
        // First-minute micro beat 1/12 (0-5s). Keep this as a separate fast visual cut that advances the hook: 패턴 제거
        cleaned = cleaned.replace(/^First-minute micro beat\s*\d+\/\d+\s*\([^)]*\)\.?\s*(Keep this as a separate fast visual cut that advances the hook:?)?\s*/i, '')
        cleaned = cleaned.replace(/^First-minute micro beat\s*[:\-\d\(\)\w\s\.]*?:\s*/i, '')
        cleaned = cleaned.replace(/^Opening beat\s*\d*\s*:\s*/i, '')
        cleaned = cleaned.replace(/^Create immediate\s+[^.?!。！？]*[.?!。！？]\s*/i, '')
        cleaned = cleaned.replace(/^Leave one story secret unresolved into the next beat\.?\s*/i, '')
        cleaned = cleaned.replace(/^Scene\s*\d+\s*(?:\([^)]*\))?\s*:\s*/i, '')
        cleaned = cleaned.replace(/^Hook Scene\s*\d+\s*:\s*/i, '')
        cleaned = cleaned.replace(/^Panel\s*\d+\s*:\s*/i, '')
        return cleaned.trim() || String(text).trim()
    }

    const sanitizeAssetUrl = (url: string | null | undefined): string | null => {
        if (!url) return null
        const str = String(url).trim()
        if (str.startsWith('blob:')) return null
        if (str.includes('images.unsplash.com') || str.includes('commondatastorage.googleapis.com')) {
            return null
        }
        return str
    }

    const runtimeAssetUrl = (url: string | null | undefined): string | null => {
        if (!url) return null
        const str = String(url).trim()
        return str.startsWith('blob:') ? str : sanitizeAssetUrl(str)
    }

    const isPlayablePreviewVideoUrl = (url: string | null | undefined): boolean => {
        const value = String(url || '').trim()
        if (!value) return false
        try {
            const parsed = new URL(value, window.location.origin)
            if (/^\/api\/std\/projects\/[^/]+\/assets\/file$/.test(parsed.pathname)) return false
            return !(parsed.hostname.toLowerCase() === legacyDriveHost && /^\/file\/d\//.test(parsed.pathname))
        } catch {
            return false
        }
    }

    const driveFileViewLink = (fileId: string | null | undefined): string | null => {
        const id = String(fileId || '').trim()
        if (!id) return null
        return id.startsWith('http://') || id.startsWith('https://') ? id : null
    }

    const assetDisplayUrl = (projectId: string | null | undefined, asset: any): string | null => {
        return sanitizeAssetUrl(directStorageUrl(asset))
            || projectAssetFileUrl(projectId, asset)
            || sanitizeAssetUrl(
                asset?.metadata?.thumbnail_link ||
                asset?.metadata?.web_view_link ||
                asset?.drive_file_link ||
                driveFileViewLink(asset?.drive_file_id)
            )
    }

    const mergeAssetsIntoScenes = (scenes: any[], assets: any[] = [], projectId?: string | null) => {
        const latestBySceneType = new Map<string, any>()
        ;(assets || [])
            .filter((asset: any) => ['uploaded', 'assigned'].includes(asset?.status))
            .forEach((asset: any) => {
                const sceneNumber = Number(asset?.scene_number)
                if (!Number.isFinite(sceneNumber)) return
                const assetType = String(asset?.asset_type || '').toLowerCase()
                if (!['image', 'video'].includes(assetType)) return
                const key = `${sceneNumber}:${assetType}`
                if (!latestBySceneType.has(key)) latestBySceneType.set(key, asset)
            })

        return (scenes || []).map((scene: any) => {
            const sceneNumber = Number(scene?.scene_number)
            const imageAsset = latestBySceneType.get(`${sceneNumber}:image`)
            const videoAsset = latestBySceneType.get(`${sceneNumber}:video`)
            const imageUrl = assetDisplayUrl(projectId, imageAsset) || sanitizeAssetUrl(scene?.image_url || scene?.image)
            const videoUrl = assetDisplayUrl(projectId, videoAsset) || sanitizeAssetUrl(scene?.video_url || scene?.video)
            return {
                ...scene,
                image_url: imageUrl,
                mouth_preview_url: sanitizeAssetUrl((assets || []).find((a: any) => Number(a.scene_number) === sceneNumber && a.metadata?.kind === 'mouth_preview')?.metadata?.url) || scene?.mouth_preview_url,
                mouth_preview: (assets || []).find((a: any) => Number(a.scene_number) === sceneNumber && a.metadata?.kind === 'mouth_preview')?.metadata || scene?.mouth_preview,
                video_url: videoUrl,
                video_prompt: scene?.video_prompt || scene?.metadata?.video_prompt || scene?.prompt_en || '',
                image_prompt: scene?.image_prompt || scene?.metadata?.image_prompt || scene?.prompt || '',
                asset_status: videoUrl || imageUrl ? 'ready' : (scene?.asset_status || 'missing'),
            }
        })
    }

    const mergeServerScenesPreservingMedia = (
        serverScenes: any[],
        currentScenes: any[] = [],
        assets: any[] = [],
        projectId?: string | null
    ) => {
        const currentBySceneNumber = new Map(
            (currentScenes || []).map((scene: any, index: number) => [
                Number(scene?.scene_number || scene?.scene_order || index + 1),
                scene,
            ])
        )
        const mediaPreservedScenes = (serverScenes || []).map((scene: any, index: number) => {
            const sceneNumber = Number(scene?.scene_number || scene?.scene_order || index + 1)
            const currentScene = currentBySceneNumber.get(sceneNumber) || {}
            return {
                ...currentScene,
                ...scene,
                image_url: sanitizeAssetUrl(scene?.image_url || scene?.image)
                    || sanitizeAssetUrl(currentScene?.image_url || currentScene?.image),
                video_url: sanitizeAssetUrl(scene?.video_url || scene?.video)
                    || sanitizeAssetUrl(currentScene?.video_url || currentScene?.video),
            }
        })
        return mergeAssetsIntoScenes(mediaPreservedScenes, assets, projectId)
    }

    const getSceneVideoPromptText = (scene: any, sceneNumber?: number) => {
        const num = Number(sceneNumber || scene?.scene_number || scene?.scene_order || 0)
        if (!comicProject && !isStdVideoPromptScene(num)) return ''
        const explicit = String(
            scene?.video_prompt
            || scene?.metadata?.video_prompt
            || scene?.prompt_en
            || scene?.metadata?.prompt_en
            || ''
        ).trim()
        const sceneIndex = Math.max(0, (selectedProject?.scenes || []).findIndex((item: any, index: number) => Number(item.scene_number || item.scene_order || index + 1) === num))
        const spec = sceneVideoGeneration(selectedProject?.project, sceneIndex)
        if (explicit) return videoPromptWithRatio(explicit, spec)
        const visualPrompt = String(scene?.image_prompt || scene?.metadata?.image_prompt || scene?.prompt || '').trim()
        const scriptContext = cleanScriptContextText(scene?.scene_text || scene?.script_excerpt || scene?.scene_summary || '')
        return videoPromptWithRatio([
            `Create a 5-second cinematic video shot for scene ${num}.`,
            visualPrompt || `Visualize this narration beat: ${scriptContext}`,
            comicProject ? 'Animate the provided scene image with subtle character and environmental movement. Preserve its original illustration style, composition and character identity. Silent, no text, no subtitles, no speech balloons.' : 'Use slow controlled camera motion, realistic depth, consistent characters and setting, no text, no subtitles, no logos.',
        ].filter(Boolean).join(' '), spec)
    }

    const getSceneVideoTransitionPlan = (scene: any, sceneNumber?: number) => {
        const number = Number(sceneNumber || scene?.scene_number || scene?.scene_order || 0)
        const scenes = selectedProject?.scenes || []
        const index = scenes.findIndex((item: any, itemIndex: number) => Number(item?.scene_number || item?.scene_order || itemIndex + 1) === number)
        const nextScene = index >= 0 ? scenes[index + 1] : null
        // Story continuity does not establish compatible image keyframes. Saved
        // plans may connect different people, so generate each scene separately.
        const mode: string = 'cut'
        const nextSceneNumber = nextScene
            ? Number(nextScene?.scene_number || nextScene?.scene_order || index + 2)
            : null
        return { mode, nextScene, nextSceneNumber }
    }

    const safeDownloadFileName = (name: string) => {
        return String(name || 'download')
            .replace(/[\\/:*?"<>|]+/g, '-')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120) || 'download'
    }

    const getSceneImageDownloadUrl = (scene: any) => {
        const sceneNumber = Number(scene?.scene_number || scene?.scene_order || 0)
        if (!selectedProject?.project?.id || sceneNumber < 1) return ''
        return `/api/std/projects/${encodeURIComponent(selectedProject.project.id)}/scene-image?sceneNumber=${encodeURIComponent(String(sceneNumber))}`
    }

    const getSceneImagesZipDownloadUrl = (scenes: any[]) => {
        if (!selectedProject?.project?.id) return ''
        const sceneNumbers = scenes
            .map((scene: any, index: number) => Number(scene?.scene_number || scene?.scene_order || index + 1))
            .filter((sceneNumber: number) => Number.isFinite(sceneNumber) && sceneNumber > 0)
        const query = selectedSceneIndexes.length > 0 && sceneNumbers.length
            ? `?scenes=${encodeURIComponent(sceneNumbers.join(','))}`
            : ''
        return `/api/std/projects/${encodeURIComponent(selectedProject.project.id)}/scene-images${query}`
    }

    const downloadSceneMedia = async (scene: any, assetType: 'image' | 'video' = 'image') => {
        const sceneNumber = Number(scene?.scene_number || scene?.scene_order || 0)
        const sceneImageDownloadUrl = assetType === 'image' ? getSceneImageDownloadUrl(scene) : ''
        const url = String(assetType === 'video' ? scene?.video_url || '' : (sceneImageDownloadUrl || scene?.image_url || '')).trim()
        if (!url) {
            alert(assetType === 'video' ? ui('다운로드할 영상이 없습니다.') : ui('다운로드할 이미지가 없습니다.'))
            return false
        }
        const projectTitle = selectedProject?.project?.title || 'std-project'
        const extension = assetType === 'video' ? 'mp4' : 'png'
        const projectKey = String(selectedProject?.project?.id || 'project').slice(0, 8) || safeDownloadFileName(projectTitle)
        const fileName = safeDownloadFileName(`std-${projectKey}-scene-${String(sceneNumber || 0).padStart(3, '0')}.${extension}`)
        try {
            if (assetType === 'image' && sceneImageDownloadUrl) {
                setImageDownloadStatus(ui('이미지를 다운로드하는 중입니다…'))
                await downloadStdFile(sceneImageDownloadUrl, authedUploadHeaders, fileName, 'image')
                setImageDownloadStatus(ui('{count}번 씬 이미지 다운로드를 시작했습니다.', { count: sceneNumber }))
                return true
            }
            const response = await fetch(url)
            if (!response.ok) throw new Error(`download failed ${response.status}`)
            const blob = await response.blob()
            const blobUrl = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = blobUrl
            link.download = fileName
            document.body.appendChild(link)
            link.click()
            link.remove()
            setTimeout(() => URL.revokeObjectURL(blobUrl), 1500)
            return true
        } catch (error: any) {
            if (assetType === 'image') {
                setImageDownloadStatus(`${ui('이미지 다운로드 실패')}: ${error?.message || ui('다시 시도해 주세요.')}`)
                return false
            }
            const link = document.createElement('a')
            link.href = url
            link.download = fileName
            link.target = '_blank'
            link.rel = 'noopener noreferrer'
            document.body.appendChild(link)
            link.click()
            link.remove()
            return true
        }
    }

    const GCS_DIRECT_UPLOAD_THRESHOLD_BYTES = 0

    const inferVisualMimeType = (file: File, assetType: 'image' | 'video' | 'thumbnail') => {
        const explicitType = String(file.type || '').trim()
        if (explicitType) return explicitType
        const lowerFileName = String(file.name || '').toLowerCase()
        if (/\.(mp4|m4v)$/i.test(lowerFileName)) return 'video/mp4'
        if (/\.mov$/i.test(lowerFileName)) return 'video/quicktime'
        if (/\.webm$/i.test(lowerFileName)) return 'video/webm'
        if (/\.png$/i.test(lowerFileName)) return 'image/png'
        if (/\.(jpe?g)$/i.test(lowerFileName)) return 'image/jpeg'
        if (/\.webp$/i.test(lowerFileName)) return 'image/webp'
        if (/\.gif$/i.test(lowerFileName)) return 'image/gif'
        return assetType === 'video' ? 'video/mp4' : 'application/octet-stream'
    }

    const downloadAllSceneImages = async () => {
        if (!selectedProject?.scenes?.length) return
        const sourceScenes = selectedSceneIndexes.length > 0
            ? selectedSceneIndexes.map(index => selectedProject.scenes[index]).filter(Boolean)
            : selectedProject.scenes
        const imageScenes = sourceScenes.filter((scene: any) => String(scene?.image_url || '').trim())
        if (!imageScenes.length) {
            alert(ui('다운로드할 이미지가 없습니다.'))
            return
        }
        if (selectedProject?.project?.id) {
            const zipUrl = getSceneImagesZipDownloadUrl(imageScenes)
            const projectKey = String(selectedProject.project.id || 'project').slice(0, 8) || 'project'
            const fileName = safeDownloadFileName(`std-${projectKey}-images.zip`)
            try {
                setImageDownloadStatus(ui('이미지 ZIP 파일을 준비하는 중입니다…'))
                await downloadStdFile(zipUrl, authedUploadHeaders, fileName, 'zip')
                setImageDownloadStatus(ui('이미지 {count}개 ZIP 다운로드를 시작했습니다.', { count: imageScenes.length }))
            } catch (error: any) {
                setImageDownloadStatus(`${ui('이미지 다운로드 실패')}: ${error?.message || ui('다시 시도해 주세요.')}`)
            }
            return
        }
        setMessage(ui('이미지 {count}개 다운로드를 시작합니다...', { count: imageScenes.length }))
        for (const scene of imageScenes) {
            await downloadSceneMedia(scene, 'image')
            await new Promise(resolve => setTimeout(resolve, 250))
        }
        setMessage(`이미지 ${imageScenes.length}개 다운로드 요청 완료`)
    }

    const getProjectPayloadScenes = () => {
        const payload = selectedProject?.project?.project_payload || {}
        const structureScenes = Array.isArray(payload?.structure?.scenes) ? payload.structure.scenes : []
        const payloadScenes = Array.isArray(payload?.scenes) ? payload.scenes : []
        return [...structureScenes, ...payloadScenes]
    }

    const sceneVisualSignature = useMemo(() => {
        const payloadScenes = getProjectPayloadScenes()
        return [...(selectedProject?.scenes || []), ...payloadScenes]
            .map((scene: any, index: number) => [
                Number(scene?.scene_number || scene?.scene_order || index + 1),
                runtimeAssetUrl(scene?.image_url || scene?.image || scene?.metadata?.image_url) || '',
                runtimeAssetUrl(scene?.video_url || scene?.video || scene?.metadata?.video_url) || '',
            ].join(':'))
            .join('|')
    }, [selectedProject?.scenes, selectedProject?.project?.project_payload])

    const subtitleSceneVisual = (subtitle: any, subtitleIndex: number, scenes = selectedProject?.scenes || []) => {
        const requestedSceneNumber = Number(subtitle?.scene_number || subtitle?.scene || subtitle?.sceneNumber)
        const sceneNumber = Number.isFinite(requestedSceneNumber) && requestedSceneNumber > 0
            ? requestedSceneNumber
            : 0
        const payloadScenes = getProjectPayloadScenes()
        const matchedScene = findExactSubtitleScene(subtitle, scenes, payloadScenes)
        return {
            scene_number: sceneNumber,
            image_url: runtimeAssetUrl(matchedScene?.image_url || matchedScene?.image || matchedScene?.metadata?.image_url) || '',
            video_url: runtimeAssetUrl(matchedScene?.video_url || matchedScene?.video || matchedScene?.metadata?.video_url) || null,
        }
    }

    const matchSubtitlesToSceneVisuals = (subtitles: any[], scenes = selectedProject?.scenes || []) => {
        const normalizedSceneSubtitles = (subtitles || []).map((subtitle: any, index: number) => {
            const visual = subtitleSceneVisual(subtitle, index, scenes)
            return {
                ...subtitle,
                scene_number: Number(subtitle?.scene_number || visual.scene_number),
                image_url: visual.image_url,
                video_url: visual.video_url,
            }
        })
        return restoreSavedSubtitleSnapshot(normalizedSceneSubtitles, () => [])
    }

    const subtitleHasValidTiming = (subtitle: any) => {
        const start = Number.isFinite(Number(subtitle?.start_num)) ? Number(subtitle.start_num) : Number(subtitle?.start_time)
        const end = Number.isFinite(Number(subtitle?.end_num)) ? Number(subtitle.end_num) : Number(subtitle?.end_time)
        return Number.isFinite(start) && Number.isFinite(end) && end > start
    }

    const ensureSubtitlesHaveTiming = (subtitles: any[], scenes = selectedProject?.scenes || []) => {
        if (!Array.isArray(subtitles) || subtitles.length === 0) return subtitles || []
        if (subtitles.every(subtitleHasValidTiming)) return subtitles

        const sceneTimings = calculateLongformSceneTimings(scenes || [])
        const byScene = new Map<number, { subtitle: any; index: number }[]>()
        subtitles.forEach((subtitle: any, index: number) => {
            const sceneNumber = Number(subtitle?.scene_number || index + 1)
            const normalizedSceneNumber = Number.isFinite(sceneNumber) && sceneNumber > 0 ? Math.floor(sceneNumber) : index + 1
            const group = byScene.get(normalizedSceneNumber) || []
            group.push({ subtitle, index })
            byScene.set(normalizedSceneNumber, group)
        })

        const next = subtitles.map((subtitle: any) => ({ ...subtitle }))
        byScene.forEach((group, sceneNumber) => {
            const hasBrokenTiming = group.some(({ subtitle }) => !subtitleHasValidTiming(subtitle))
            if (!hasBrokenTiming) return

            const timing = sceneTimings[sceneNumber - 1] || {
                start_time: 0,
                end_time: group.length,
                duration: Math.max(1, group.length),
            }
            const start = Number(timing.start_time)
            const end = Number(timing.end_time)
            const duration = Number.isFinite(Number(timing.duration)) && Number(timing.duration) > 0
                ? Number(timing.duration)
                : Math.max(1, end - start)
            const weights = group.map(({ subtitle }) => Math.max(1, String(subtitle?.text || '').replace(/\s/g, '').length))
            const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || group.length || 1
            let elapsedWeight = 0

            group.forEach(({ index }, groupIndex) => {
                const subtitleStart = start + (duration * elapsedWeight / totalWeight)
                elapsedWeight += weights[groupIndex]
                const subtitleEnd = groupIndex === group.length - 1
                    ? start + duration
                    : start + (duration * elapsedWeight / totalWeight)
                if (subtitleHasValidTiming(next[index])) return
                const roundedStart = Math.round(subtitleStart * 10) / 10
                const roundedEnd = Math.round(Math.max(subtitleEnd, roundedStart + 0.1) * 10) / 10
                next[index] = {
                    ...next[index],
                    scene_number: sceneNumber,
                    start_num: roundedStart,
                    end_num: roundedEnd,
                    start_time: roundedStart.toFixed(1),
                    end_time: roundedEnd.toFixed(1),
                }
            })
        })

        return next
    }

    useEffect(() => {
        if (!selectedProject?.project?.id || !selectedProject?.scenes?.length) return
        setLocalSubtitles(prev => {
            if (!prev.length) return prev
            const synced = matchSubtitlesToSceneVisuals(prev, selectedProject.scenes)
            const changed = synced.some((item: any, index: number) => (
                item.text !== prev[index]?.text
                || item.voice_id !== prev[index]?.voice_id
                || item.image_url !== prev[index]?.image_url
                || item.video_url !== prev[index]?.video_url
                || item.scene_number !== prev[index]?.scene_number
            ))
            return changed ? synced : prev
        })
    }, [selectedProject?.project?.id, sceneVisualSignature, localSubtitles.length])

    const subtitleSceneGroups = useMemo(() => {
        const groups: any[] = []
        const byScene = new Map<number, any>()
        ;(localSubtitles || []).forEach((sub: any, index: number) => {
            const visual = subtitleSceneVisual(sub, index)
            const sceneNumber = Number(sub?.scene_number || index + 1)
            const normalizedSceneNumber = Number.isFinite(sceneNumber) ? sceneNumber : index + 1
            let group = byScene.get(normalizedSceneNumber)
            if (!group) {
                group = {
                    scene_number: normalizedSceneNumber,
                    firstIndex: index,
                    lastIndex: index,
                    start_num: sub?.start_num ?? Number(sub?.start_time) ?? 0,
                    end_num: sub?.end_num ?? Number(sub?.end_time) ?? 0,
                    start_time: sub?.start_time || '0.0',
                    end_time: sub?.end_time || '0.0',
                    image_url: visual.image_url,
                    video_url: visual.video_url,
                    is_hook_zone: Boolean(sub?.is_hook_zone || normalizedSceneNumber <= 12),
                    subtitles: [],
                }
                byScene.set(normalizedSceneNumber, group)
                groups.push(group)
            }
            group.lastIndex = index
            group.end_num = sub?.end_num ?? Number(sub?.end_time) ?? group.end_num
            group.end_time = sub?.end_time || group.end_time
            if (!group.image_url && visual.image_url) group.image_url = visual.image_url
            if (!group.video_url && visual.video_url) group.video_url = visual.video_url
            group.subtitles.push({ ...sub, subtitleIndex: index })
        })
        return groups
    }, [localSubtitles, sceneVisualSignature])

    // Silent moving-toon scenes still occupy a visual slot even without a voice row.
    const displayedSubtitleSceneGroups = useMemo(() => {
        if (!isWuxiaMovingtoon(selectedProject?.project)) return subtitleSceneGroups
        const groups = new Map(subtitleSceneGroups.map(group => [Number(group.scene_number), group]))
        const scenes = selectedProject?.scenes || []
        scenes.forEach((scene: any, index: number) => {
            const sceneNumber = Number(scene.scene_number || scene.scene_order || index + 1)
            if (!Number.isInteger(sceneNumber) || sceneNumber < 1 || groups.has(sceneNumber)) return
            groups.set(sceneNumber, {
                scene_number: sceneNumber, subtitles: [], silent: true,
                image_url: runtimeAssetUrl(scene.image_url || scene.image || scene.metadata?.image_url) || '',
                video_url: runtimeAssetUrl(scene.video_url || scene.video || scene.metadata?.video_url) || null,
            })
        })
        return [...groups.values()].sort((a, b) => Number(a.scene_number) - Number(b.scene_number))
    }, [subtitleSceneGroups, selectedProject?.project, selectedProject?.scenes])

    const voiceNameById = useMemo(() => {
        const map = new Map<string, string>()
        ;(allVoices || []).forEach((voice: any) => {
            if (voice?.id) map.set(String(voice.id), String(voice.name || voice.id))
        })
        VOICE_STUDIO_VOICES.forEach(voice => map.set(voice.id, voice.name))
        return map
    }, [allVoices])

    const voiceGenderById = useMemo(() => {
        const map = new Map<string, string>()
        ;[...VOICE_STUDIO_VOICES, ...(allVoices || [])].forEach(voice => {
            if (voice?.id) map.set(String(voice.id), normalizeSpeakerGender(voice.gender))
        })
        return map
    }, [allVoices])

    const subtitleGroupVoiceNamesInOrder = (subtitles: any[]) => {
        const names: string[] = []
        const seen = new Set<string>()
        ;(subtitles || []).forEach((subtitle: any) => {
            const voiceId = String(subtitle?.voice_id || '').trim()
            const voiceName = String(
                subtitle?.voice_name
                || (voiceId ? voiceNameById.get(voiceId) : '')
                || voiceNameById.get(selectedVoice)
                || selectedVoice
                || '성우'
            ).trim()
            const key = voiceName
            if (!voiceName || seen.has(key)) return
            seen.add(key)
            names.push(voiceName)
        })
        return names
    }

    const setSubtitleGroupVoice = async (group: any, voiceId: string, direction?: string, allNarration = false) => {
        const nextVoiceId = String(voiceId || selectedVoice)
        const groupSceneNumber = Number(group.scene_number)
        const selectedSceneSet = new Set(selectedSubtitleSceneNumbers)
        const targetSceneNumbers = selectedSceneSet.has(groupSceneNumber)
            ? selectedSceneSet
            : new Set([groupSceneNumber])
        const changedIndexes: number[] = []
        const updatedSubtitles = localSubtitles.map((item: any, index: number) => {
            if ((!allNarration && !targetSceneNumbers.has(Number(item?.scene_number))) || !isSubtitleNarration(item, index)) return item
            changedIndexes.push(index)
            return {
                ...item,
                voice_id: nextVoiceId,
                ...(direction !== undefined ? {voice_direction: direction} : {}),
                voice_name: voiceNameById.get(nextVoiceId) || nextVoiceId,
            }
        })
        if (changedIndexes.length === 0) {
            setMessage('선택한 씬에 변경할 나레이션 자막이 없습니다.')
            return
        }
        if (currentNav === 'subtitle_vrew' && isPlayingPreview) stopVrewPlayback()
        if (currentNav === 'subtitle_vrew') {
            changedIndexes.forEach((index) => {
                markVrewSegmentStale(updatedSubtitles[index], index)
            })
        }
        await persistVrewVoiceSubtitles(updatedSubtitles)
    }

    const sceneEffectSavingRef = useRef(false)
    const [isSceneEffectSaving, setIsSceneEffectSaving] = useState(false)
    const applySelectedSceneTransition = async (effectId: string, field: 'transition_effect' | 'image_effect' | 'motion_speed' = 'transition_effect', targets = selectedSubtitleSceneNumbers) => {
        targets = field !== 'transition_effect' && !isWuxiaMovingtoon(selectedProject?.project) ? targets.filter(sceneNumber => Number(sceneNumber) > 12) : targets
        if (!selectedProject?.project?.id || targets.length === 0) return
        if (sceneEffectSavingRef.current) return
        sceneEffectSavingRef.current = true
        setIsSceneEffectSaving(true)
        const selectedSceneSet = new Set(targets.map(Number))
        const updateScenes = (scenes: any[]) => (scenes || []).map((scene: any, index: number) => {
            const sceneNumber = Number(scene?.scene_number || index + 1)
            if (!selectedSceneSet.has(sceneNumber)) return scene
            return {
                ...scene,
                [field]: effectId,
                metadata: {
                    ...(scene?.metadata || {}),
                    [field]: effectId,
                },
            }
        })
        const currentPayload = selectedProject.project.project_payload || {}
        const sourceScenes = selectedProject.scenes?.length
            ? selectedProject.scenes
            : (currentPayload.scenes || currentPayload.structure?.scenes || [])
        const updatedScenes = updateScenes(sourceScenes)
        const updatedPayloadScenes = updateScenes(currentPayload.scenes || updatedScenes)
        const updatedStructureScenes = updateScenes(currentPayload.structure?.scenes || updatedPayloadScenes)
        const updatedProject = {
            ...selectedProject,
            scenes: updatedScenes,
            project: {
                ...selectedProject.project,
                project_payload: {
                    ...currentPayload,
                    scenes: updatedPayloadScenes,
                    structure: {
                        ...(currentPayload.structure || {}),
                        scenes: updatedStructureScenes,
                    },
                },
            },
        }

        setIsTransitionPickerOpen(false)
        setIsMotionPickerOpen(false)
        setMessage('씬 효과 저장 중...')

        try {
            const response = await fetch('/api/std/projects/' + selectedProject.project.id + '/scene-effects', {
                method: 'PATCH',
                headers: authedJsonHeaders,
                body: JSON.stringify({
                    scene_numbers: [...selectedSceneSet],
                    field,
                    value: effectId,
                }),
            })
            if (!response.ok) throw new Error(await response.text())
            setSelectedProject(prev => {
                if (prev?.project?.id !== updatedProject.project.id) return prev
                const next = {
                    ...prev,
                    scenes: updateScenes(prev.scenes || []),
                    project: { ...prev.project, project_payload: {
                        ...(prev.project.project_payload || {}),
                        scenes: updatedPayloadScenes,
                        structure: { ...(prev.project.project_payload?.structure || {}), scenes: updatedStructureScenes },
                    } },
                }
                rememberProjectState(next)
                return next
            })
            setMessage(`씬 ${targets.length}개 효과를 저장했습니다.`)
        } catch (error) {
            console.warn('[STD subtitles] failed to persist scene transition effects:', error)
            setMessage('씬 효과 저장에 실패했습니다. 다시 선택해 주세요.')
        } finally {
            sceneEffectSavingRef.current = false
            setIsSceneEffectSaving(false)
        }
    }

    const setSubtitleBlockVoice = async (subtitleIndex: number, voiceId: string) => {
        const nextVoiceId = String(voiceId || selectedVoice)
        const targetIndex = Number(subtitleIndex)
        if (!Number.isFinite(targetIndex) || targetIndex < 0 || targetIndex >= localSubtitles.length) return
        if (currentNav === 'subtitle_vrew' && isPlayingPreview) stopVrewPlayback()
        const updatedSubtitles = localSubtitles.map((item: any, index: number) => {
            if (index !== targetIndex) return item
            return {
                ...item,
                voice_id: nextVoiceId,
                voice_name: voiceNameById.get(nextVoiceId) || nextVoiceId,
            }
        })
        if (currentNav === 'subtitle_vrew') {
            markVrewSegmentStale(updatedSubtitles[targetIndex], targetIndex)
        }
        await persistVrewVoiceSubtitles(updatedSubtitles)
    }

    const voicePerformances = useMemo(() => mapVoicePerformance(localSubtitles || [], selectedProject?.project?.project_payload?.structure?.audio_performance),
        [localSubtitles, selectedProject?.project?.project_payload?.structure?.audio_performance])
    const performanceForRow = (subtitle: any, index = Number.isInteger(subtitle?.subtitleIndex) ? subtitle.subtitleIndex : localSubtitles.findIndex((row: any) => row === subtitle || (subtitle?.id && row.id === subtitle.id))) => elevenLabsModel === 'eleven_v4'
        && !isVoiceStudioVoice(String(subtitle?.voice_id || selectedVoice)) && !String(subtitle?.voice_id || selectedVoice).startsWith('google_')
        ? voicePerformances[index] : undefined
    const subtitleVoiceSegments = () => {
        return (localSubtitles || [])
            .map((item: any, index: number) => ({
                text: String(item?.text || '').trim(),
                voice_id: String(item?.voice_id || selectedVoice || '').trim(),
                direction: String(item?.voice_direction || ''),
                ...(performanceForRow(item, index) ? { performance: performanceForRow(item, index) } : {}),
            }))
            .filter((item: any) => item.text && item.voice_id)
    }

    const vrewSegmentCacheKey = (subtitle: any, index: number, projectId = selectedProject?.project?.id) => {
        const voiceId = String(subtitle?.voice_id || selectedVoice || '').trim()
        const text = String(subtitle?.text || '').trim()
        return [
            projectId || 'project',
            index,
            voiceId,
            cacheModelForVoice(voiceId),
            preserveExistingAudio,
            String(subtitle?.voice_direction || ''),
            Number(ttsSpeed) || 1,
            Number(elStability) || 0.7,
            Number(elStyle) || 0.45,
            text,
        ].concat(performanceForRow(subtitle, index) ? [voicePerformanceKey(performanceForRow(subtitle, index))] : []).join('|')
    }

    const vrewTextTokens = (text: string) => {
        return String(text || '').match(/\S+/g) || []
    }

    const vrewActiveTokenAtPlaybackTime = (subtitle: any, time: number) => {
        const tokenCount = vrewTextTokens(subtitle?.text || '').length
        const start = Number(subtitle?.start_num ?? subtitle?.start_time ?? 0)
        const end = Number(subtitle?.end_num ?? subtitle?.end_time ?? start)
        if (!tokenCount || !Number.isFinite(start) || !Number.isFinite(end) || time < start || time > end) return -1
        const highlightTime = Math.min(end, time + 0.06)
        const progress = Math.max(0, Math.min(1, (highlightTime - start) / Math.max(0.1, end - start)))
        return Math.min(tokenCount - 1, Math.floor(progress * tokenCount))
    }

    const hasDialogueQuoteText = (text: string) => {
        return scanDialogueQuoteState(text).isDialogue
    }

    const [speakerEditorIndex, setSpeakerEditorIndex] = useState<number | null>(null)
    const aiDialogueParts = useMemo(() => mapDialogueAnnotations(localSubtitles || [],
        selectedProject?.project?.project_payload?.structure?.dialogue_annotations), [localSubtitles, selectedProject])

    const speakerCharacters = charactersFromPayload(selectedProject?.project?.project_payload)
    const speakerNameTranslations = selectedProject?.project?.project_payload?.speaker_name_translations || {}
    const subtitleSpeakers = localSubtitles.map((subtitle: any, index: number) => subtitle.dialogue_override === false ? null : subtitleSpeaker(subtitle, aiDialogueParts.get(index), speakerCharacters, currentLocale, speakerNameTranslations))
    const speakerNames = [...new Set([
        ...speakerCharacters.map(c => String(c.name || '').trim()),
        ...subtitleSpeakers.map(s => s?.name || ''),
        ...localSubtitles.map(subtitle => String(subtitle.dialogue_speaker || '').trim()),
    ].filter(Boolean))]
    const rememberSpeakerNameTranslations = (locale: 'ko' | 'th', translations: Record<string, string>) => {
        const projectId = selectedProject?.project?.id
        setSelectedProject(prev => {
            if (!prev || prev.project.id !== projectId) return prev
            const payload = prev.project.project_payload || {}
            const updated = { ...prev, project: { ...prev.project, project_payload: { ...payload,
                speaker_name_translations: { ...payload.speaker_name_translations,
                    [locale]: { ...payload.speaker_name_translations?.[locale], ...translations } },
            } } }
            rememberProjectState(updated)
            return updated
        })
    }
    const applySubtitleSpeakerVoice = async (index: number, voiceId: string, allSpeaker = false) => {
        if (isPlayingPreview) stopVrewPlayback()
        const currentSubtitles = speechSubtitlesRef.current
        const project = selectedProject?.project
        const parts = mapDialogueAnnotations(currentSubtitles, project?.project_payload?.structure?.dialogue_annotations)
        const speakers = currentSubtitles.map((row: any, i: number) => row.dialogue_override === false ? null
            : subtitleSpeaker(row, parts.get(i), speakerCharacters, currentLocale, speakerNameTranslations))
        const updated = allSpeaker && isSubtitleNarration(currentSubtitles[index], index)
            ? currentSubtitles.map((row: any, i: number) => isSubtitleNarration(row, i) ? { ...row, voice_id: voiceId, voice_name: voiceNameById.get(voiceId) || voiceId } : row)
            : assignSpeakerVoice(currentSubtitles, index, voiceId, voiceNameById.get(voiceId) || voiceId, allSpeaker, speakers, {
            characters: speakerCharacters,
            voiceSources: [{ voice_map: characterVoices, explicit: true }, project?.project_payload || {}, project?.progress_payload || {}],
        })
        updated.forEach((item, i) => { if (item !== currentSubtitles[i]) markVrewSegmentStale(item, i) })
        await persistVrewVoiceSubtitles(updated, { signal: new AbortController().signal, strict: true })
        if (updated[index]?.dialogue_override === true && !updated[index]?.editor_speaker?.name) setSpeakerEditorIndex(index)
    }
    const saveSubtitleSpeaker = (index: number, name: string, gender: string) => {
        const project = selectedProject?.project
        const currentSubtitles = speechSubtitlesRef.current
        const currentDialogueParts = mapDialogueAnnotations(currentSubtitles, project?.project_payload?.structure?.dialogue_annotations)
        const currentSpeakers = currentSubtitles.map((subtitle: any, i: number) => subtitle.dialogue_override === false ? null
            : subtitleSpeaker(subtitle, currentDialogueParts.get(i), speakerCharacters, currentLocale, speakerNameTranslations))
        const result = confirmSubtitleSpeaker(currentSubtitles, index, name, gender, currentSpeakers, voiceNameById, [
            { voice_map: characterVoices, explicit: true },
            project?.project_payload || {},
            project?.progress_payload || {},
        ])
        const changedVoiceIndexes = result.subtitles.flatMap((item, i) => (
            String(item.voice_id || selectedVoice) !== String(currentSubtitles[i]?.voice_id || selectedVoice) ? [i] : []
        ))
        if (changedVoiceIndexes.length && isPlayingPreview) stopVrewPlayback()
        changedVoiceIndexes.forEach(i => markVrewSegmentStale(result.subtitles[i], i))
        // Queue ownership stays with the page so closing the dialog never cancels the save.
        void persistVrewVoiceSubtitles(result.subtitles)
        if (result.conflict) setMessage(currentLocale === 'th'
            ? 'ยืนยันผู้พูดแล้ว แต่มีหลายเสียงสำหรับตัวละครนี้ กรุณาเลือกเสียงที่ต้องการ'
            : '화자는 확정했습니다. 같은 화자에 서로 다른 성우가 지정되어 있어 성우를 직접 선택해 주세요.')
    }
    const applySubtitleVolume = async (index: number, volume: number, allSpeaker = false) => {
        const targetSpeaker = subtitleSpeakers[index]?.name
        const updated = speechSubtitlesRef.current.map((item: any, i: number) => {
            const matchesSpeaker = allSpeaker && targetSpeaker && subtitleSpeakers[i]?.name === targetSpeaker
            if (i === index || matchesSpeaker) {
                return {
                    ...item,
                    volume: volume,
                    volume_ratio: Number((volume / 100).toFixed(2))
                }
            }
            return item
        })
        // Metadata-only save: keep the existing recording and update live playback gain.
        await persistVrewVoiceSubtitles(updated)
    }


    const renderAiDialogue = (subtitle: any, index: number) => {
        const speakerName = subtitleSpeakers[index]?.name || subtitle?.dialogue_speaker || 'Dialogue'
        return subtitleDialogueDisplayParts(subtitle, aiDialogueParts.get(index), isSubtitleDialogue(subtitle, index), speakerName)
            .map((part, i) => <span key={i} className={part.dialogue ? 'text-yellow-300' : undefined}
                title={part.dialogue ? `Dialogue: ${part.speaker || speakerName}` : undefined}>{part.text}</span>)
    }

    // No heuristic candidates. Keep existing manual override controls available.
    const subtitleDialogueCandidates = new Map<number, Array<{ start: number; end: number; reason: string }>>()

    const isSubtitleDialogue = (subtitle: any, index: number) => {
        if (typeof subtitle?.dialogue_override === 'boolean') return subtitle.dialogue_override
        const parts = aiDialogueParts.get(index)
        if (parts && parts.length > 0) {
            const hasDialogue = parts.some(p => p.dialogue)
            const cleanNonDialogue = parts.every(p => p.dialogue || !p.text.replace(/[\s"'“”‘’「」『』.,?!~…;:·\-–—]/gu, ''))
            if (hasDialogue && cleanNonDialogue) return true
            if (hasDialogue) return true
        }
        if (subtitle?.dialogue_speaker || subtitle?.editor_speaker?.name) return true
        if (hasDialogueQuoteText(subtitle?.text || '')) return true
        return false
    }

    const pendingDialogueCandidateIndexes = new Set(localSubtitles.flatMap((subtitle, index) => (
        subtitle.dialogue_override === undefined
        && !isSubtitleDialogue(subtitle, index)
        && (subtitleDialogueCandidates.get(index)?.length || 0) > 0
            ? [index] : []
    )))

    // Count the same yellow subtitle rows shown by renderAiDialogue. A selected
    // voice alone does not establish which character is speaking.
    const dialogueSpeakerProgress = subtitleSpeakerProgress(localSubtitles, aiDialogueParts, subtitleSpeakers)

    // Use the same classification as the subtitle rows; unresolved candidates are never narration targets.
    const isSubtitleNarration = (subtitle: any, index: number) => (
        !isSubtitleDialogue(subtitle, index) && !pendingDialogueCandidateIndexes.has(index)
    )

    const hasDistinctDialogueVoiceAssignment = () => subtitleTtsReadiness(localSubtitles, isSubtitleDialogue, selectedVoice).ready
    const selectSubtitlePreview = (subtitleIndex: number) => {
        const subtitle = localSubtitles[subtitleIndex]
        if (!subtitle) return
        stopVrewPlayback()
        setSilentScenePlaying(false)
        setSilentScenePreview(null)
        setPreviewTransition(null)
        setSelectedSubIndex(subtitleIndex)
        const start = Number(subtitle.start_num ?? subtitle.start_time ?? 0)
        setPlaybackTime(Number.isFinite(start) ? Math.max(0, start) : 0)
    }

    const selectSubtitleBlock = (subtitleIndex: number, shiftKey: boolean, toggleKey = false) => {
        const targetIndex = Number(subtitleIndex)
        if (!Number.isFinite(targetIndex) || targetIndex < 0 || targetIndex >= localSubtitles.length) return
        setMessage('')

        const anchorIndex = subtitleBlockSelectionAnchorRef.current
        if (shiftKey && anchorIndex !== null && localSubtitles[anchorIndex]) {
            const anchorScene = Number(localSubtitles[anchorIndex]?.scene_number)
            const targetScene = Number(localSubtitles[targetIndex]?.scene_number)
            if (anchorScene === targetScene) {
                const start = Math.min(anchorIndex, targetIndex)
                const end = Math.max(anchorIndex, targetIndex)
                setSelectedSubtitleBlockIndexes(Array.from({ length: end - start + 1 }, (_, offset) => start + offset))
            } else {
                setSelectedSubtitleBlockIndexes([targetIndex])
                subtitleBlockSelectionAnchorRef.current = targetIndex
                setMessage('자막 합치기는 같은 씬 안에서 선택해 주세요.')
            }
        } else if (toggleKey) {
            setSelectedSubtitleBlockIndexes(prev => prev.includes(targetIndex)
                ? prev.filter(index => index !== targetIndex)
                : [...prev, targetIndex].sort((a, b) => a - b))
            subtitleBlockSelectionAnchorRef.current = targetIndex
        } else {
            setSelectedSubtitleBlockIndexes([targetIndex])
            subtitleBlockSelectionAnchorRef.current = targetIndex
        }

        selectSubtitlePreview(targetIndex)
    }

    const updateSubtitleDraft = (subtitles: any[]) => {
        speechSubtitlesRef.current = subtitles
        setLocalSubtitles(subtitles)
        subtitleSaveRevisionRef.current += 1
        setIsSubtitleSaved(false)
        setSubtitleSaveState('dirty')
    }

    const persistVrewVoiceSubtitles = async (updatedSubtitles: any[], options?: { signal?: AbortSignal; strict?: boolean; renderSettings?: Record<string, any>; deletedScenes?: number[]; subtitleTtsCompleted?: boolean }) => {
        const projectId = selectedProject?.project?.id
        if (!projectId) {
            const error = new Error('저장할 프로젝트를 먼저 선택해 주세요.')
            setMessage(error.message)
            if (options?.strict) throw error
            return false
        }
        if (subtitleTextSaveTimerRef.current) clearTimeout(subtitleTextSaveTimerRef.current)
        subtitleTextSaveTimerRef.current = null
        updatedSubtitles = restoreSavedSubtitleSnapshot(updatedSubtitles, () => [])
        const isCurrentProject = () => subtitleActiveProjectRef.current === projectId
        if (isCurrentProject()) {
            updateSubtitleDraft(updatedSubtitles)
            setSubtitleSaveState('saving')
        }
        const revision = subtitleSaveRevisionRef.current
        try {
            const project = await saveSubtitleProject(projectId, {
                render_settings_scope: 'subtitle',
                ...(options?.deletedScenes ? { deleted_subtitle_scene_numbers: options.deletedScenes } : {}),
                progress_payload: {
                    subtitles_saved: true,
                    ...(options?.subtitleTtsCompleted === true ? {
                        subtitles_completed: true, subtitle_tts_completed: true,
                        subtitle_tts_completed_at: new Date().toISOString(),
                    } : {}),
                },
                project_payload: {
                    subtitles: updatedSubtitles, subtitles_saved: true,
                    ...(options?.renderSettings ? { render_settings: options.renderSettings } : {}),
                },
            }, authedJsonHeaders, options?.signal)
            setSelectedProject(prev => {
                if (!prev || prev.project.id !== projectId) return prev
                const updatedProject = project.__subtitle_partial ? {
                    ...prev.project, ...project,
                    source_payload: prev.project.source_payload,
                    project_payload: { ...prev.project.project_payload, ...project.project_payload,
                        structure: prev.project.project_payload?.structure },
                } : project
                const updated = { ...prev, project: updatedProject }
                rememberProjectState(updated)
                return updated
            })
            if (isCurrentProject() && revision === subtitleSaveRevisionRef.current) {
                const pendingDraft = Boolean(subtitleTextSaveTimerRef.current || subtitleStyleSaveTimerRef.current)
                if (!pendingDraft && Array.isArray(project.project_payload?.subtitles)) {
                    speechSubtitlesRef.current = project.project_payload.subtitles
                    setLocalSubtitles(project.project_payload.subtitles)
                }
                setIsSubtitleSaved(!pendingDraft)
                setSubtitleSaveState(pendingDraft ? 'dirty' : 'saved')
            }
            return true
        } catch (error: any) {
            if (isCurrentProject() && revision === subtitleSaveRevisionRef.current) {
                setIsSubtitleSaved(false)
                setSubtitleSaveState('error')
                setMessage(currentLocale === 'ko' ? '저장하지 못했습니다. 변경 내용은 화면에 유지됩니다. 상단 디스크 저장 버튼을 눌러 다시 시도해 주세요.' : localizeStdActionError(error, currentLocale, 'subtitle_save'))
            }
            if (options?.strict) throw error
            return false
        }
    }

    const scheduleSubtitleTextSave = (subtitles: any[]) => {
        updateSubtitleDraft(subtitles)
        if (subtitleTextSaveTimerRef.current) clearTimeout(subtitleTextSaveTimerRef.current)
        subtitleTextSaveTimerRef.current = setTimeout(() => void persistVrewVoiceSubtitles(subtitles), 600)
    }

    const adjustSubtitleTiming = (index: number, field: 'start' | 'end' | 'both', delta: number) => {
        const subtitle = speechSubtitlesRef.current[index]
        if (!subtitle) return
        const start = Number(subtitle.start_num ?? subtitle.start_time) || 0
        const end = Number(subtitle.end_num ?? subtitle.end_time) || start + 0.1
        const shift = field === 'both' ? Math.max(-start, delta) : delta
        const nextStart = field === 'both' ? start + shift : field === 'end' ? start : Math.max(0, Math.min(end - 0.1, start + shift))
        const nextEnd = field === 'start' ? end : Math.max(nextStart + 0.1, end + shift)
        const updated = speechSubtitlesRef.current.map((row, i) => i === index ? { ...row,
            start_num: Number(nextStart.toFixed(3)), end_num: Number(nextEnd.toFixed(3)),
            start_time: nextStart.toFixed(3), end_time: nextEnd.toFixed(3),
        } : row)
        void persistVrewVoiceSubtitles(updated)
    }

    const applyVrewVoiceBulk = (target: 'narration' | 'dialogue' | 'all', voiceId: string, directionOverride?: string) => {
        const nextVoiceId = String(voiceId || selectedVoice)
        const nextVoiceName = voiceNameById.get(nextVoiceId) || nextVoiceId
        if (currentNav === 'subtitle_vrew' && isPlayingPreview) stopVrewPlayback()

        const updatedSubtitles = localSubtitles.map((item: any, index: number) => {
            const isDialogue = isSubtitleDialogue(item, index)
            const shouldUpdate = target === 'all'
                || (target === 'dialogue' && isDialogue)
                || (target === 'narration' && isSubtitleNarration(item, index))
            if (!shouldUpdate) return item
            const updated = {
                ...item,
                voice_id: nextVoiceId,
                voice_name: nextVoiceName,
                ...(target === 'narration' && isVoiceStudioVoice(nextVoiceId) ? {voice_direction: directionOverride ?? voiceStudioDirection} : {}),
            }
            markVrewSegmentStale(updated, index)
            return updated
        })
        void persistVrewVoiceSubtitles(updatedSubtitles)
    }

    const renderDialogueHighlightedText = (text: string, activeTokenIndex = -1, forceDialogue = false) => {
        const value = String(text || '')
        const parts: Array<{ text: string; quoted: boolean; tokenIndex: number | null }> = []
        let quoted = false
        let expectedClose = ''
        let tokenIndex = -1
        let current = ''
        let currentQuoted = false
        let currentTokenIndex: number | null = null
        const openToClose: Record<string, string> = {
            '"': '"',
            "'": "'",
            '“': '”',
            '‘': '’',
            '「': '」',
            '『': '』',
        }
        const closingQuotes = new Set(Object.values(openToClose))

        const pushCurrent = () => {
            if (!current) return
            parts.push({ text: current, quoted: currentQuoted, tokenIndex: currentTokenIndex })
            current = ''
        }

        for (let i = 0; i < value.length; i += 1) {
            const char = value[i]
            const isTokenStart = /\S/.test(char) && (i === 0 || /\s/.test(value[i - 1] || ''))
            if (isTokenStart) tokenIndex += 1

            const isOpeningQuote = !quoted && Boolean(openToClose[char])
            const isClosingQuote = quoted && (char === expectedClose || closingQuotes.has(char))
            const charQuoted = quoted || isOpeningQuote || isClosingQuote
            const nextTokenIndex = isTokenStart ? tokenIndex : (/\S/.test(char) ? tokenIndex : null)

            if (current && (currentQuoted !== charQuoted || currentTokenIndex !== nextTokenIndex)) {
                pushCurrent()
            }
            currentQuoted = charQuoted
            currentTokenIndex = nextTokenIndex
            current += char

            if (isOpeningQuote) {
                quoted = true
                expectedClose = openToClose[char]
            } else if (isClosingQuote) {
                quoted = false
                expectedClose = ''
            }
        }
        pushCurrent()

        return parts.map((part, index) => (
            <span
                key={`${index}-${part.text}`}
                className={[
                    forceDialogue || part.quoted ? 'text-emerald-300' : '',
                    part.tokenIndex === activeTokenIndex ? 'text-cyan-300' : '',
                ].filter(Boolean).join(' ') || undefined}
            >
                {part.text}
            </span>
        ))
    }

    const renderVoicePicker = (
        pickerKey: string,
        voiceId: string,
        onSelect: (voiceId: string, allSpeaker?: boolean) => void | Promise<void>,
        title: string,
        tone: 'default' | 'dialogue' = 'default',
        _openDirection: 'left' | 'right' = 'right',
        disabled = false,
        options: { description?: string; buttonLabel?: string; countBadge?: number; elevenLabsOnly?: boolean; speakerContext?: { name: string; gender: string; count: number; thai?: boolean; narration?: boolean } } = {}
    ) => {
        const currentVoiceName = ui(voiceNameById.get(voiceId) || voiceId || voiceCopy.chooseVoice)
        const popupTitle = pickerKey === 'selected-scenes-bulk' ? voiceCopy.selectedScenesTitle(selectedSubtitleSceneNumbers.length)
            : pickerKey === 'selected-blocks-bulk' ? voiceCopy.selectedBlocksTitle(selectedSubtitleBlockIndexes.length)
            : pickerKey.startsWith('scene-') ? voiceCopy.sceneTitle(pickerKey.slice('scene-'.length))
            : tone === 'dialogue' ? voiceCopy.dialogueTitle : voiceCopy.narrationTitle
        const isOpen = !disabled && openVoicePickerKey === pickerKey
        const closePicker = () => {
            setOpenVoicePickerKey('')
            setVoicePickerPreviewUrl('')
        }
        return (
            <div className="relative inline-flex shrink-0">
                <button
                    type="button"
                    disabled={disabled}
                    title={disabled ? '자막 섹션을 선택하면 성우를 변경할 수 있습니다.' : `${title}: ${currentVoiceName}`}
                    onClick={(event) => {
                        event.stopPropagation()
                        if (disabled) return
                        if (isOpen) {
                            closePicker()
                            return
                        }
                        setVoicePickerDraft(voiceId)
                        setVoicePickerSearch('')
                        setVoicePickerPreviewUrl('')
                        setOpenVoicePickerKey(pickerKey)
                    }}
                    className={`${options.buttonLabel ? 'px-2.5 gap-1.5' : options.countBadge !== undefined ? 'h-7 px-2 gap-1 min-w-[34px]' : 'h-7 w-7'} rounded-md border flex items-center justify-center text-[10px] font-black transition ${
                        disabled
                            ? 'cursor-not-allowed border-white/5 bg-[#10141b] text-gray-600 opacity-45'
                            : tone === 'dialogue'
                            ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25 shadow-sm'
                            : 'bg-[#10141b] border-white/10 text-cyan-100 hover:bg-[#202632] hover:border-cyan-400/50'
                    }`}
                >
                    <Mic size={13} className="shrink-0" />
                    {options.countBadge !== undefined && (
                        <span className="text-[10px] font-black text-emerald-300 leading-none">
                            {options.countBadge}
                        </span>
                    )}
                    {options.buttonLabel && <span>{options.buttonLabel}</span>}
                </button>
                {speakerEditorIndex !== null && pickerKey === `block-${speakerEditorIndex}` && <SubtitleSpeakerEditor
                    key={`${selectedProject?.project?.id}:${speakerEditorIndex}`}
                    speaker={subtitleSpeakers[speakerEditorIndex]} names={speakerNames} characters={speakerCharacters}
                    locale={currentLocale} translations={speakerNameTranslations} projectId={selectedProject?.project?.id}
                    headers={authedJsonHeaders} onTranslations={rememberSpeakerNameTranslations}
                    onSave={(name, gender) => saveSubtitleSpeaker(speakerEditorIndex, name, gender)} onClose={() => setSpeakerEditorIndex(null)} />}
                {isOpen && <UnifiedVoiceDialog locale={currentLocale} historyUserId={isImpersonating ? impersonateEmail : user?.id || user?.email} value={voiceId} voices={allVoices}
                    initialTab={options.elevenLabsOnly || tone === 'dialogue' ? 'elevenlabs' : 'google'}
                    title={popupTitle} headers={authedJsonHeaders}
                    speakerContext={options.speakerContext}
                    description={options.description || (options.speakerContext?.name ? voiceCopy.characterScope : pickerKey.startsWith('block-') ? voiceCopy.lineScope : voiceCopy.targetScope)}
                    onApply={(id, _direction, allSpeaker) => onSelect(id, allSpeaker)} onClose={closePicker} />}

            </div>
        )
    }

    const saveSceneEffectChoice = async (choice: StdSceneEffectMutation, numbers: number[]) => {
        if (!selectedProject || !numbers.length) throw new Error('효과를 적용할 씬을 선택해 주세요.')
        if (sceneEffectSavingRef.current) throw new Error('씬 효과를 저장하는 중입니다.')
        const projectId = selectedProject.project.id
        sceneEffectSavingRef.current = true
        setIsSceneEffectSaving(true)
        try {
            const response = await fetch('/api/std/projects/' + projectId + '/scene-effects', {
                method: 'PATCH', headers: authedJsonHeaders, body: JSON.stringify({ scene_numbers: numbers, choice }),
            })
            const result = await response.json()
            if (!response.ok || !result.success || !Array.isArray(result.scenes)) {
                throw new Error(result.message || result.error || '씬 효과를 저장하지 못했습니다.')
            }
            const patches = new Map<number, Record<string, unknown>>(result.scenes.map(({ scene_number, ...patch }: any) => [Number(scene_number), patch]))
            if (numbers.some(n => !patches.has(n))) throw new Error('일부 씬의 저장 결과를 확인할 수 없습니다.')
            const mergeScenes = (scenes: any[]) => scenes.map((scene, index) => {
                const patch = patches.get(Number(scene.scene_number || index + 1))
                return patch ? { ...scene, ...patch, metadata: { ...scene.metadata, ...patch } } : scene
            })
            setSelectedProject(previous => {
                if (previous?.project.id !== projectId) return previous
                const payload = previous.project.project_payload || {}
                const next = { ...previous, scenes: mergeScenes(previous.scenes), project: { ...previous.project,
                    project_payload: { ...payload,
                        ...(Array.isArray(payload.scenes) && { scenes: mergeScenes(payload.scenes) }),
                        ...(Array.isArray(payload.structure?.scenes) && { structure: { ...payload.structure, scenes: mergeScenes(payload.structure.scenes) } }),
                    },
                } }
                rememberProjectState(next)
                return next
            })
            const message = choice.kind === 'direction' ? `씬 ${numbers.length}개에 AE 연출 지시를 저장했습니다.` : choice.kind === 'remove_direction' ? '선택한 AE 연출 지시를 삭제했습니다.' : `씬 ${numbers.length}개에 효과를 적용했습니다.`
            setMessage(sceneAeEnabled ? message + ' 렌더하려면 AE 작업 요청을 누르세요.' : message)
        } finally {
            sceneEffectSavingRef.current = false
            setIsSceneEffectSaving(false)
        }
    }

    const renderSavedEffectDirections = (scene: any, number: number) => {
        const directions: StdSceneEffectDirection[] = scene?.metadata?.scene_effect_directions ?? scene?.scene_effect_directions ?? []
        if (!directions.length) return null
        return <div className="my-1 flex flex-wrap gap-1" aria-label={`씬 ${number} AE 연출 지시`} onClick={e => e.stopPropagation()}>
            {directions.map(direction => <span key={direction.id} className="inline-flex items-center rounded border border-violet-400/30 bg-violet-500/10 text-xs text-violet-200">
                <button type="button" disabled={isSceneEffectSaving} className="px-1.5 py-1" aria-label={`${direction.label} 지시 편집`}
                    onClick={() => { setEditingSceneDirection({ number, direction }); setIsTransitionPickerOpen(true) }}>
                    {direction.label}{typeof direction.duration_seconds === 'number' && ` · ${direction.duration_seconds.toFixed(2)}초`} · AE 지시
                </button>
                <button type="button" disabled={isSceneEffectSaving} className="px-1.5" aria-label={`${direction.label} 지시 삭제`}
                    onClick={() => void saveSceneEffectChoice({ kind: 'remove_direction', id: direction.id }, [number]).catch(e => setMessage(e.message))}>×</button>
            </span>)}
        </div>
    }

    const renderSelectedSceneTransitionPicker = (disabled = false) => {
        const targets = editingSceneDirection ? [editingSceneDirection.number] : selectedSubtitleSceneNumbers
        const open = isTransitionPickerOpen && Boolean(selectedProject) && targets.length > 0
        return <div className="inline-flex">
            <button type="button" disabled={disabled || isSceneEffectSaving} aria-haspopup="dialog" aria-expanded={open}
                title={disabled ? '씬을 선택하면 효과를 적용할 수 있습니다.' : '선택한 씬의 연출 효과'}
                onClick={event => {
                    event.stopPropagation()
                    setOpenVoicePickerKey(''); setIsMotionPickerOpen(false); setEditingSceneDirection(null)
                    setIsTransitionPickerOpen(true)
                }}
                className="h-7 rounded-md border border-violet-400/40 bg-violet-500/10 px-2 text-[10px] font-bold text-violet-200 hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-45 inline-flex items-center gap-1">
                <Sparkles size={12} />{ui('효과')}
            </button>
            {open && selectedProject && createPortal(<StdSceneEffectPicker
                key={selectedProject.project.id + ':' + targets.join(',') + ':' + (editingSceneDirection?.direction.id || '')}
                scenes={effectPickerScenes} wuxia={isWuxiaMovingtoon(selectedProject.project)}
                fps={selectedProject.project.project_payload?.render_settings?.motion?.fps===30 ? 30 : 24}
                initialDirection={editingSceneDirection?.direction} mediaHeaders={authedJsonHeaders}
                transitions={isWuxiaMovingtoon(selectedProject.project) ? WUXIA_TRANSITIONS : SCENE_TRANSITION_EFFECTS}
                previewTransitionStyle={previewTransitionLayerStyle}
                onClose={() => { setIsTransitionPickerOpen(false); setEditingSceneDirection(null) }}
                onApply={choice => saveSceneEffectChoice(choice, targets)}
            />, document.body)}
        </div>
    }

    const renderSelectedSceneMotionPicker = (disabled = false) => {
        const selectedSceneSet = new Set(selectedSubtitleSceneNumbers.map(Number))
        const selectedMotions = (selectedProject?.scenes || [])
            .filter((scene: any, index: number) => selectedSceneSet.has(Number(scene?.scene_number || index + 1)))
            .map((scene: any) => isWuxiaMovingtoon(selectedProject?.project) ? wuxiaMotionValue(scene) : sceneMotion(scene))
        const activeMotion = selectedMotions.length > 0 && selectedMotions.every(motion => motion === selectedMotions[0])
            ? selectedMotions[0]
            : ''
        const motionSymbol = (motionId: string) => {
            if (motionId === 'zoom_in') return '＋'
            if (motionId === 'zoom_out') return '−'
            if (motionId === 'pan_left') return '←'
            if (motionId === 'pan_right') return '→'
            if (motionId === 'pan_up') return '↑'
            if (motionId === 'pan_down') return '↓'
            return 'Ⅱ'
        }

        return (
            <div className="inline-flex">
                <button
                    type="button"
                    disabled={disabled}
                    title={disabled ? '자막 섹션을 선택하면 이미지 모션을 적용할 수 있습니다.' : '선택한 씬 이미지 모션'}
                    onClick={(event) => {
                        event.stopPropagation()
                        if (disabled) return
                        setOpenVoicePickerKey('')
                        setIsTransitionPickerOpen(false)
                        setIsMotionPickerOpen(prev => !prev)
                    }}
                    className={`h-7 px-2 rounded-md border flex items-center gap-1 text-[10px] font-bold transition ${
                        disabled
                            ? 'cursor-not-allowed border-white/5 bg-[#10141b] text-gray-600 opacity-45'
                            : 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                    }`}
                >
                    <ImageIcon size={12} />
                    {ui("이미지 모션")}
                </button>
                {!disabled && isMotionPickerOpen && typeof document !== 'undefined' && createPortal(
                    <div
                        className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
                        onMouseDown={(event) => {
                            if (event.target === event.currentTarget && !isSceneEffectSaving) setIsMotionPickerOpen(false)
                        }}
                    >
                        <div
                            role="dialog"
                            aria-modal="true"
                            aria-label="이미지 모션 선택"
                            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#11151b] shadow-2xl"
                            onMouseDown={(event) => event.stopPropagation()}
                        >
                            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                                <div className="flex items-center gap-2">
                                    <h3 className="text-base font-black text-white">{ui("이미지 모션")}</h3>
                                    <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-black text-cyan-200">BETA</span>
                                </div>
                                <button
                                    type="button"
                                    disabled={isSceneEffectSaving}
                                    onClick={() => setIsMotionPickerOpen(false)}
                                    className="flex h-8 w-8 items-center justify-center rounded-full text-xl text-gray-400 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                                    aria-label="닫기"
                                >
                                    ×
                                </button>
                            </div>
                            <div className="flex items-center justify-between gap-3 border-b border-white/5 bg-black/15 px-4 py-2.5">
                                <div>
                                    <div className="text-[10px] font-bold text-gray-500">적용 범위</div>
                                    <div className="mt-0.5 text-xs font-black text-cyan-200">선택한 씬 {selectedSubtitleSceneNumbers.length}개</div>
                                </div>
                                {isSceneEffectSaving && (
                                    <span className="text-xs font-bold text-cyan-200">모션 저장 중...</span>
                                )}
                            </div>
                            <div className="overflow-y-auto p-4">
                                <div className="flex flex-wrap justify-center gap-x-4 gap-y-4">
                                    {isWuxiaMovingtoon(selectedProject?.project) ? <StdWuxiaMotionControls key={activeMotion} value={activeMotion || "none"} busy={isSceneEffectSaving} onSave={value=>void applySelectedSceneTransition(value, "image_effect")}/> : <>

                                    {SCENE_MOTIONS.map(motion => {
                                        const selected = activeMotion === motion.id
                                        return (
                                            <button
                                                key={motion.id}
                                                type="button"
                                                disabled={isSceneEffectSaving}
                                                onClick={() => void applySelectedSceneTransition(motion.id, 'image_effect')}
                                                className="group w-16 shrink-0 text-left disabled:cursor-wait disabled:opacity-55"
                                            >
                                                <div className={`relative flex aspect-[1.55] items-center justify-center overflow-hidden rounded-lg border-2 bg-gradient-to-br from-slate-200 via-slate-400 to-slate-600 transition ${
                                                    selected
                                                        ? 'border-cyan-400 ring-2 ring-cyan-400/20'
                                                        : 'border-transparent group-hover:border-cyan-400/70'
                                                }`}>
                                                    <div className={`flex h-6 w-9 items-center justify-center rounded border border-white/60 bg-white/20 text-lg font-black text-white shadow ${motion.id.startsWith('zoom_') ? 'scale-110' : ''}`}>
                                                        {motionSymbol(motion.id)}
                                                    </div>
                                                    {selected && (
                                                        <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-cyan-500 text-white shadow">
                                                            <Check size={10} strokeWidth={3} />
                                                        </span>
                                                    )}
                                                </div>
                                                <div className={`mt-1 truncate text-center text-[9px] font-bold ${selected ? 'text-cyan-200' : 'text-gray-200'}`} title={motion.label}>
                                                    {motion.label}
                                                </div>
                                            </button>
                                        )
                                    })}</>}
                                </div>
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
            </div>
        )
    }

    const markVrewSegmentStale = (subtitle: any, index: number) => {
        const cacheKey = vrewSegmentCacheKey(subtitle, index)
        setVrewSegmentStatus(prev => ({ ...prev, [cacheKey]: 'stale' }))
    }

    const stopPreviewBgm = (reset = false) => {
        const audio = previewBgmAudioRef.current
        if (!audio) return
        audio.pause()
        if (reset) audio.currentTime = 0
    }

    const updatePreviewBgmVolume = (audio: HTMLAudioElement, timelineTime: number) => {
        const range = backgroundPlaybackWindow(bgmRangeRef.current, audio.duration, bgmLoop)
        audio.volume = backgroundVolume(bgmVolume) * backgroundEnvelope(timelineTime, range)
    }

    const playPreviewBgm = (timelineTime: number) => {
        const audio = previewBgmAudioRef.current
        if (!audio) return
        const range = bgmRangeRef.current
        if (!range.valid || timelineTime < range.start || timelineTime >= range.end) { audio.pause(); return }
        const offset = Math.max(0, timelineTime - range.start)
        audio.loop = bgmLoop

        const seekAndPlay = () => {
            updatePreviewBgmVolume(audio, timelineTime)
            const duration = Number(audio.duration)
            if (Number.isFinite(duration) && duration > 0) {
                if (!bgmLoop && offset >= duration) {
                    audio.pause()
                    audio.currentTime = duration
                    return
                }
                audio.currentTime = bgmLoop ? offset % duration : offset
            }
            void audio.play().catch(error => {
                console.warn('[STD preview] BGM playback failed:', error)
                setMessage('배경음 재생에 실패했습니다. 파일을 다시 업로드하거나 로그인 상태를 확인해 주세요.')
            })
        }
        if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) seekAndPlay()
        else audio.addEventListener('loadedmetadata', seekAndPlay, { once: true })
    }

    const stopVrewPlayback = () => {
        vrewVisualClockRef.current = null
        speechGainCleanupRef.current?.()
        speechGainCleanupRef.current = null
        setIsNarrationPlaying(false)
        vrewPlaybackCancelRef.current += 1
        if (vrewProgressTimerRef.current) {
            clearInterval(vrewProgressTimerRef.current)
            vrewProgressTimerRef.current = null
        }
        if (vrewAudioRef.current) {
            vrewAudioRef.current.onloadedmetadata = null
            vrewAudioRef.current.onended = null
            vrewAudioRef.current.onerror = null
            vrewAudioRef.current.pause()
            vrewAudioRef.current.removeAttribute('src')
            vrewAudioRef.current.load()
            vrewAudioRef.current = null
        }
        stopPreviewBgm()
        vrewPreviewVideoRef.current?.pause()
        setIsPlayingPreview(false)
        setVrewActiveTokenIndex(-1)
    }

    const isSameOriginApiAudioUrl = (audioUrl: string) => {
        if (audioUrl.startsWith('/api/')) return true
        try {
            const parsed = new URL(audioUrl, window.location.origin)
            return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/')
        } catch {
            return false
        }
    }

    const fetchVrewAudioBlobUrl = async (audioUrl: string, signal?: AbortSignal) => {
        const res = await fetch(audioUrl, {
            signal,
            headers: {
                ...authedJsonHeaders,
                Accept: 'audio/mpeg',
            },
        })
        if (!res.ok) {
            const errorText = await res.text().catch(() => '')
            const error = new Error(narrationLoadError(errorText, res.status)) as Error & { code?: string }
            if (/invalid_grant|drive_credentials_not_configured|drive_admin_credentials_incomplete/.test(errorText)) error.code = 'legacy_drive_auth_failed'
            throw error
        }
        const audioBlob = await res.blob()
        if (audioBlob.size < 256) throw new Error('자막 구간 음성 파일이 비어 있습니다.')
        return URL.createObjectURL(audioBlob)
    }

    const getSavedNarrationAudioUrl = async () => {
        if (localSubtitles.some((item: any) => isVoiceStudioVoice(item?.voice_id))) return null
        const projectId = String(selectedProject?.project?.id || '').trim()
        const asset = (selectedProject?.assets || []).find((item: any) =>
            String(item?.asset_type || '').toLowerCase() === 'audio'
            && ['uploaded', 'assigned'].includes(String(item?.status || ''))
        )
        const assetId = String(asset?.id || '').trim()
        if (!projectId || !assetId || Number(asset?.metadata?.tts_speed ?? 1) !== Number(ttsSpeed)) return null
        const aligned = alignedNarrationSubtitles(localSubtitles, asset.metadata?.subtitle_timeline, selectedVoice)
        if (!aligned) return null

        if (vrewFinalNarrationAudioRef.current?.assetId === assetId) {
            return vrewFinalNarrationAudioRef.current.url
        }

        const storedUrl = directStorageUrl(asset)
        if (storedUrl) {
            vrewFinalNarrationAudioRef.current = { assetId, url: storedUrl }
            return storedUrl
        }
        const endpoint = `/api/std/projects/${encodeURIComponent(projectId)}/assets/file?assetId=${encodeURIComponent(assetId)}`
        try {
            const url = await fetchVrewAudioBlobUrl(endpoint)
            const previous = vrewFinalNarrationAudioRef.current
            if (previous?.url) URL.revokeObjectURL(previous.url)
            vrewFinalNarrationAudioRef.current = { assetId, url }
            return url
        } catch (e: any) {
            console.warn('[STD getSavedNarrationAudioUrl] Failed to load saved narration audio:', e?.message)
            return null
        }
    }

    const hasStoredSegment = (subtitle: any) => (selectedProject?.assets || []).some((asset: any) => {
        const m = asset.metadata
        return ['uploaded', 'assigned'].includes(asset.status) && (m?.storage_path || asset.drive_file_id)
            && m?.kind === 'vrew_segment_tts' && m.text === String(subtitle?.text || '').trim()
            && m.voice_id === String(subtitle?.voice_id || selectedVoice)
            && (m.model_id === cacheModelForVoice(String(subtitle?.voice_id || selectedVoice)) || (preserveExistingAudio && m.provider === 'elevenlabs')) && Number(m.tts_speed) === Number(ttsSpeed)
            && (Number(ttsSpeed) === 1 || !['eleven_v4', 'google_free'].includes(String(m.model_id === 'eleven_v4' ? m.model_id : m.provider)) || m.tempo_processing === 'atempo-v1')
            && Number(m.stability) === Number(elStability) && Number(m.style) === Number(elStyle)
            && String(m.direction || '') === String(subtitle?.voice_direction || '')
            && voicePerformanceKey(m.voice_performance) === voicePerformanceKey(performanceForRow(subtitle))
    })

    const getOrCreateVrewSegmentAudioUrl = async (subtitle: any, index: number, signal?: AbortSignal, cacheOnly = true) => {
        if (signal?.aborted) throw signal.reason
        const text = String(subtitle?.text || '').trim()
        const voiceId = String(subtitle?.voice_id || selectedVoice || '').trim()
        if (!selectedProject) throw new Error('프로젝트가 선택되지 않았습니다.')
        if (!text) throw new Error('자막 텍스트가 비어있습니다.')
        if (!voiceId) throw new Error('성우가 선택되지 않았습니다.')

        const cacheKey = vrewSegmentCacheKey(subtitle, index)
        if (vrewAudioCacheRef.current[cacheKey]) {
            setVrewSegmentStatus(prev => ({ ...prev, [cacheKey]: 'ready' }))
            return vrewAudioCacheRef.current[cacheKey]
        }
        const requestKey = `${cacheKey}|${cacheOnly ? 'read' : 'generate'}`
        const inFlightRequest = vrewAudioPromiseRef.current.get(requestKey)
        if (inFlightRequest) {
            return await inFlightRequest
        }

        setVrewSegmentStatus(prev => ({ ...prev, [cacheKey]: 'loading' }))
        const generationPromise = (async () => {
            const requestSegmentAudio = async () => {
            const res = await fetch(`/api/std/projects/${selectedProject.project.id}/tts/generate`, {
                method: 'POST',
                signal,
                headers: authedJsonHeaders,
                body: JSON.stringify({
                    mode: 'vrew_segment_preview_fast',
                    // Playback and prefetch must never synthesize a missing recording.
                    cache_only: cacheOnly,
                    bypass_cache: false,
                    provider: isVoiceStudioVoice(voiceId) ? 'voice_studio' : voiceId.startsWith('google_') ? 'google_free' : 'elevenlabs',
                    direction: String(subtitle?.voice_direction || ''),
                    voice_id: voiceId,
                    model_id: elevenLabsModel,
                    preserve_existing_audio: preserveExistingAudio,
                    performance: performanceForRow(subtitle, index),
                    speed: Number(ttsSpeed),
                    stability: Number(elStability),
                    style: Number(elStyle),
                    text,
                    segment_index: index,
                    cache_key: cacheKey,
                    multi_voice: false,
                    voice_map: {},
                }),
            })
            const payload = await safeParseJson(res, '자막 구간 TTS 생성 실패')
            if (!res.ok || payload?.success === false || !payload?.audio_url) {
                const err = new Error(payload?.error || payload?.detail || `자막 구간 TTS 오류 (${res.status})`)
                ;(err as any).code = payload?.code
                ;(err as any).status = res.status
                throw err
            }
                return payload
            }

            const resolvePayloadAudioUrl = async (payload: any) => {
                let audioUrl = String(payload.audio_url)
                if (audioUrl.startsWith('data:audio/')) {
                    const inlineAudioRes = await fetch(audioUrl)
                const audioBlob = await inlineAudioRes.blob()
                audioUrl = URL.createObjectURL(audioBlob)
                } else if (isSameOriginApiAudioUrl(audioUrl)) {
                    audioUrl = await fetchVrewAudioBlobUrl(audioUrl, signal)
                }
                return audioUrl
            }

            const audioUrl = await resolveStoredSegmentAudio(requestSegmentAudio, resolvePayloadAudioUrl, () => {
                setMessage('저장된 음성을 불러오지 못했습니다. 새 음성은 생성하지 않았습니다.')
            })
            if (signal?.aborted) {
                if (audioUrl.startsWith('blob:')) URL.revokeObjectURL(audioUrl)
                throw signal.reason
            }
            vrewAudioCacheRef.current[cacheKey] = audioUrl
            setVrewSegmentStatus(prev => ({ ...prev, [cacheKey]: 'ready' }))
            return audioUrl
        })()
        vrewAudioPromiseRef.current.set(requestKey, generationPromise)
        try {
            return await generationPromise
        } catch (error: any) {
            const status = error?.code === 'audio_not_cached' ? 'stale'
                : error?.code === 'audio_generation_claimed' || error?.status === 409 ? 'loading' : 'error'
            setVrewSegmentStatus(prev => ({ ...prev, [cacheKey]: status }))
            throw error
        } finally {
            if (vrewAudioPromiseRef.current.get(requestKey) === generationPromise) {
                vrewAudioPromiseRef.current.delete(requestKey)
            }
        }
    }

    const prefetchVrewSegment = (index: number) => {
        const hasSavedNarration = (selectedProject?.assets || []).some((asset: any) =>
            String(asset?.asset_type || '').toLowerCase() === 'audio'
            && ['uploaded', 'assigned'].includes(String(asset?.status || ''))
        )
        if (hasSavedNarration && !localSubtitles.some((item: any) => isVoiceStudioVoice(item?.voice_id))) return
        const subtitle = localSubtitles[index]
        if (!subtitle) return
        // Missing Google clips are created when playback reaches them; speculative cache reads would mark them as errors.
        const voiceId = String(subtitle?.voice_id || selectedVoice || '').trim()
        if (voiceId.startsWith('google_') && !hasStoredSegment(subtitle)) return
        const cacheKey = vrewSegmentCacheKey(subtitle, index)
        if (vrewAudioCacheRef.current[cacheKey] || vrewSegmentStatus[cacheKey] === 'generating' || vrewSegmentStatus[cacheKey] === 'loading') return
        void getOrCreateVrewSegmentAudioUrl(subtitle, index).catch((error: any) => {
            const isClaimedOrSaveNeeded = isSavedAudioRequiredError(error)
            if (isClaimedOrSaveNeeded) {
                setHighlightSaveTts(true)
            }
            console.warn('[STD Vrew subtitles] segment prefetch failed:', error)
        })
    }

    const playVrewSegmentsFrom = async (startIndex: number) => {
        if (!localSubtitles.length) return
        const cancelToken = vrewPlaybackCancelRef.current + 1
        vrewPlaybackCancelRef.current = cancelToken
        setIsPlayingPreview(true)
        setIsNarrationPlaying(false)
        setPreviewAudioError('')
        setHighlightSaveTts(false)

        const speechContext = speechContextRef.current || new AudioContext()
        speechContextRef.current = speechContext
        await speechContext.resume()
        const savedNarrationUrl = await getSavedNarrationAudioUrl()
        if (vrewPlaybackCancelRef.current !== cancelToken) return
        if (savedNarrationUrl) {
            const asset = (selectedProject?.assets || []).find((item: any) => item.id === vrewFinalNarrationAudioRef.current?.assetId)
            const playbackSubtitles = alignedNarrationSubtitles(localSubtitles, asset?.metadata?.subtitle_timeline, selectedVoice)
            if (!playbackSubtitles) throw new Error('음성과 일치하는 자막 시간표를 찾지 못했습니다.')
            const startSubtitle = playbackSubtitles[Math.max(0, startIndex)]
            const startTime = Number(startSubtitle?.start_num ?? startSubtitle?.start_time ?? 0) || 0
            setMessage('저장된 최종 TTS로 자막 미리듣기 재생 중...')

            const normalizations = await prepareSpeechPlayback(speechContext, savedNarrationUrl, playbackSubtitles)
            if (vrewPlaybackCancelRef.current !== cancelToken) return
            const playedNarration = await new Promise<boolean>((resolve, reject) => {
                const audio = new Audio(savedNarrationUrl)
                const speechGain = connectSpeechGain(speechContext, audio)
                speechGainCleanupRef.current = speechGain.dispose
                vrewAudioRef.current = audio
                const unbindPlayback = bindNarrationPlayback(audio, () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) { audio.pause(); return }
                    setIsNarrationPlaying(true)
                    playPreviewBgm(audio.currentTime)
                }, () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    setIsNarrationPlaying(false)
                    stopPreviewBgm()
                })
                vrewVisualClockRef.current = () => !audio.paused && !audio.ended ? audio.currentTime : null
                audio.preload = 'auto'
                const cleanup = () => {
                    speechGain.dispose()
                    speechGainCleanupRef.current = null
                    unbindPlayback()
                    if (vrewProgressTimerRef.current) {
                        clearInterval(vrewProgressTimerRef.current)
                        vrewProgressTimerRef.current = null
                    }
                    audio.onloadedmetadata = null
                    audio.onended = null
                    audio.onerror = null
                }
                const syncPlaybackProgress = () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    const time = Math.max(0, audio.currentTime)
                    setPlaybackTime(Math.round(time * 10) / 10)
                    const activeIndex = playbackSubtitles.findIndex((subtitle: any) => {
                        const start = Number(subtitle?.start_num ?? subtitle?.start_time ?? 0) || 0
                        const end = Number(subtitle?.end_num ?? subtitle?.end_time ?? start)
                        return time >= start && time < end
                    })
                    speechGain.set(activeIndex < 0 ? 1 : normalizations[activeIndex] * subtitleGain(speechSubtitlesRef.current[activeIndex]))
                    if (activeIndex < 0) {
                        setVrewActiveTokenIndex(-1)
                        return
                    }
                    setSelectedSubIndex(activeIndex)
                    setVrewActiveTokenIndex(vrewActiveTokenAtPlaybackTime(playbackSubtitles[activeIndex], time))
                }
                audio.onloadedmetadata = () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    if (!narrationDurationMatchesTimeline(audio.duration, playbackSubtitles)) {
                        cleanup()
                        audio.pause()
                        audio.removeAttribute('src')
                        audio.load()
                        if (vrewAudioRef.current === audio) vrewAudioRef.current = null
                        resolve(false)
                        return
                    }
                    audio.currentTime = startTime
                    syncPlaybackProgress()
                    vrewProgressTimerRef.current = setInterval(syncPlaybackProgress, 33)
                    playScenePreviewNarration(audio).catch(error => {
                        if (vrewPlaybackCancelRef.current !== cancelToken) return
                        stopPreviewBgm()
                        cleanup()
                        reject(error)
                    })
                }
                audio.onended = () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    cleanup()
                    setVrewActiveTokenIndex(-1)
                    resolve(true)
                }
                audio.onerror = () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    cleanup()
                    reject(new Error('최종 TTS 음성 재생에 실패했습니다.'))
                }
                audio.load()
            })

            if (playedNarration && vrewPlaybackCancelRef.current === cancelToken) {
                stopPreviewBgm()
                setIsPlayingPreview(false)
                setMessage('자막 미리듣기가 완료되었습니다.')
            }
            if (playedNarration) return
        }

        for (let index = Math.max(0, startIndex); index < localSubtitles.length; index += 1) {
            if (vrewPlaybackCancelRef.current !== cancelToken) return
            const subtitle = localSubtitles[index]
            const start = Number(subtitle?.start_num ?? subtitle?.start_time ?? 0) || 0
            setSelectedSubIndex(index)
            setPlaybackTime(start)
            setMessage(`자막 미리듣기 준비 중... (${index + 1}/${localSubtitles.length})`)

            let audioUrl = ''
            try {
                const voiceId = String(subtitle?.voice_id || selectedVoice || '').trim()
                // The play button explicitly requests a preview. Generate only
                // missing lines in the selected scene; later scenes stay read-only.
                const selectedScene = localSubtitles[Math.max(0, startIndex)]?.scene_number
                const ensurePreviewActive = () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) throw new Error('Preview stopped')
                }
                const readClip = () => { ensurePreviewActive(); return getOrCreateVrewSegmentAudioUrl(subtitle, index, undefined, true) }
                const generateClip = () => { ensurePreviewActive(); return getOrCreateVrewSegmentAudioUrl(subtitle, index, undefined, false) }
                audioUrl = (selectedScene != null ? subtitle?.scene_number === selectedScene : index === startIndex)
                    ? await prepareScenePreviewClip(readClip, generateClip, () => new Promise(resolve => setTimeout(resolve, 1000)))
                    : await getOrCreateVrewSegmentAudioUrl(subtitle, index, undefined, !voiceId.startsWith('google_'))
            } catch (err: any) {
                if (vrewPlaybackCancelRef.current !== cancelToken) return
                const isDriveError = err?.code === 'legacy_drive_auth_failed'
                    || legacyStorageErrorPattern.test(String(err?.message || ''))
                const isClaimedOrSaveNeeded = isSavedAudioRequiredError(err)
                if (isClaimedOrSaveNeeded) {
                    stopPreviewBgm()
                    setIsPlayingPreview(false)
                    setIsNarrationPlaying(false)
                    setPreviewAudioError('')
                    setMessage(savedAudioRequiredMessage(currentLocale))
                    return
                }
                if (isDriveError) {
                    stopPreviewBgm()
                    setIsPlayingPreview(false)
                    setIsNarrationPlaying(false)
                    setPreviewAudioError('')
                    return
                }
                throw err
            }
            if (vrewPlaybackCancelRef.current !== cancelToken) return
            for (let offset = 1; offset <= 3; offset += 1) {
                prefetchVrewSegment(index + offset)
            }

            const [normalization] = await prepareSpeechPlayback(speechContext, audioUrl, [{}])
            if (vrewPlaybackCancelRef.current !== cancelToken) return
            await new Promise<void>((resolve, reject) => {
                const audio = new Audio(audioUrl)
                const speechGain = connectSpeechGain(speechContext, audio)
                speechGainCleanupRef.current = speechGain.dispose
                speechGain.set(normalization * subtitleGain(speechSubtitlesRef.current[index]))
                vrewAudioRef.current = audio
                const baseStart = Number(subtitle?.start_num ?? subtitle?.start_time ?? 0) || 0
                const scheduledEnd = Number(subtitle?.end_num ?? subtitle?.end_time ?? baseStart + 1)
                const scheduledDuration = Math.max(0.1, scheduledEnd - baseStart)
                const tokenCount = Math.max(1, vrewTextTokens(subtitle?.text || '').length)
                vrewVisualClockRef.current = () => !audio.paused && !audio.ended ? baseStart + scheduledDuration * Math.max(0, Math.min(1, audio.currentTime / (audio.duration || scheduledDuration))) : null
                const unbindPlayback = bindNarrationPlayback(audio, () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) { audio.pause(); return }
                    setIsNarrationPlaying(true)
                    playPreviewBgm(baseStart + scheduledDuration * (audio.currentTime / (audio.duration || scheduledDuration)))
                }, () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    setIsNarrationPlaying(false)
                    stopPreviewBgm()
                })
                const cleanup = () => {
                    speechGain.dispose()
                    speechGainCleanupRef.current = null
                    unbindPlayback()
                    if (vrewProgressTimerRef.current) {
                        clearInterval(vrewProgressTimerRef.current)
                        vrewProgressTimerRef.current = null
                    }
                    audio.onended = null
                    audio.onerror = null
                }
                audio.onended = () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    cleanup()
                    setVrewActiveTokenIndex(-1)
                    resolve()
                }
                audio.onerror = () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    cleanup()
                    reject(new Error('자막 구간 음성 재생에 실패했습니다.'))
                }
                const syncPlaybackProgress = () => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    speechGain.set(normalization * subtitleGain(speechSubtitlesRef.current[index]))
                    const audioDuration = Number.isFinite(audio.duration) && audio.duration > 0
                        ? audio.duration
                        : scheduledDuration
                    const progress = Math.max(0, Math.min(1, audio.currentTime / audioDuration))
                    setPlaybackTime(Math.round((baseStart + scheduledDuration * progress) * 10) / 10)
                    setVrewActiveTokenIndex(Math.min(tokenCount - 1, Math.floor(progress * tokenCount)))
                }
                syncPlaybackProgress()
                vrewProgressTimerRef.current = setInterval(syncPlaybackProgress, 33)
                playScenePreviewNarration(audio).catch(error => {
                    if (vrewPlaybackCancelRef.current !== cancelToken) return
                    stopPreviewBgm()
                    cleanup()
                    reject(error)
                })
            })
        }

        if (vrewPlaybackCancelRef.current === cancelToken) {
            stopPreviewBgm()
            setIsPlayingPreview(false)
            setMessage('자막 미리듣기가 완료되었습니다.')
        }
    }

    const handleToggleVrewPlayback = () => {
        if (isPlayingPreview) {
            stopVrewPlayback()
            return
        }
        const playback = playVrewSegmentsFrom(selectedSubIndex)
        const cancelToken = vrewPlaybackCancelRef.current
        void playback.catch((error: any) => {
            if (vrewPlaybackCancelRef.current !== cancelToken) return
            stopVrewPlayback()
            const isClaimedOrSaveNeeded = isSavedAudioRequiredError(error)

            const isDriveError = error?.code === 'legacy_drive_auth_failed'
                || legacyStorageErrorPattern.test(String(error?.message || ''))
            if (isClaimedOrSaveNeeded) {
                setPreviewAudioError('')
                setMessage(savedAudioRequiredMessage(currentLocale))
            } else if (isDriveError || !error?.message) {
                setPreviewAudioError('')
            } else {
                console.warn('[STD subtitle playback]', error)
                const messageText = localizeStdActionError(formatTtsErrorMessage(error?.message || '자막 미리듣기에 실패했습니다.'), currentLocale, 'tts')
                setMessage(`❌ ${messageText}`)
                setPreviewAudioError(messageText)
            }
        })
    }

    const syncSubtitleTimingsToNarration = async () => {
        if (!localSubtitles.length || subtitleSyncControllerRef.current) return
        const controller = new AbortController()
        subtitleSyncControllerRef.current = controller
        const snapshot = localSubtitles
        const projectId = selectedProject?.project?.id
        stopVrewPlayback()
        setIsSubtitleSyncing(true)
        setSubtitleSyncProgress(`음성 길이 측정 0/${snapshot.length}`)
        const timer = window.setTimeout(() => controller.abort(new Error('전체 보정 시간이 5분을 초과했습니다. 다시 시도해 주세요.')), 300_000)
        try {
            const durations = await measureSubtitleDurations(snapshot, async (subtitle, index, signal) => {
                // This explicit timing correction action may prepare missing clips.
                const url = await getOrCreateVrewSegmentAudioUrl(subtitle, index, signal, false)
                return readAudioDuration(url, signal)
            }, controller.signal, completed => {
                setSubtitleSyncProgress(`음성 길이 측정 ${completed}/${snapshot.length}`)
            })
            if (controller.signal.aborted) throw controller.signal.reason
            if (subtitleSyncContextRef.current.subtitles !== snapshot || subtitleSyncContextRef.current.projectId !== projectId) {
                throw new Error('작업 중 자막이나 프로젝트가 변경되어 적용하지 않았습니다. 다시 실행해 주세요.')
            }
            let elapsed = 0
            const syncedSubtitles = snapshot.map((subtitle, index) => {
                const start = Math.round(elapsed * 1000) / 1000
                elapsed += durations[index]
                const end = Math.round(elapsed * 1000) / 1000
                return { ...subtitle, start_num: start, end_num: end, start_time: start.toFixed(3), end_time: end.toFixed(3) }
            })
            setSubtitleSyncProgress('보정 결과 저장 중...')
            await abortable(persistVrewVoiceSubtitles(syncedSubtitles, { signal: controller.signal, strict: true }), controller.signal)
            const nextIndex = Math.max(0, Math.min(selectedSubIndex, syncedSubtitles.length - 1))
            setSelectedSubIndex(nextIndex)
            setPlaybackTime(syncedSubtitles[nextIndex]?.start_num || 0)
            setSubtitleSyncProgress(`완료 · ${syncedSubtitles.length}개 · ${elapsed.toFixed(1)}초`)
            setMessage('줄별 TTS 길이로 보정했습니다. 저장된 전체 음성에 맞춘 정밀 싱크는 아닙니다.')
        } catch (error: any) {
            if (subtitleSyncContextRef.current.projectId === projectId) {
                const detail = error?.message || '음성 길이를 확인할 수 없습니다.'
                setSubtitleSyncProgress(detail)
                setMessage(`음성 길이 보정 중단: ${detail}`)
            }
        } finally {
            window.clearTimeout(timer)
            subtitleSyncControllerRef.current = null
            setIsSubtitleSyncing(false)
        }
    }

    // Loading/selecting subtitles must not call paid synthesis. Prefetch only during playback.


    useEffect(() => {
        return () => {
            stopVrewPlayback()
            Object.values(vrewAudioCacheRef.current).forEach(url => URL.revokeObjectURL(url))
            if (vrewFinalNarrationAudioRef.current?.url) {
                URL.revokeObjectURL(vrewFinalNarrationAudioRef.current.url)
            }
            vrewAudioPromiseRef.current.clear()
        }
    }, [])

    const audioPlaybackEndpoint = (projectId: string, asset: any): string | null => {
        if (!projectId) return null
        if (asset?.id) {
            return `/api/std/projects/${encodeURIComponent(projectId)}/tts/audio?assetId=${encodeURIComponent(asset.id)}`
        }
        if (asset?.drive_file_id) {
            return `/api/std/projects/${encodeURIComponent(projectId)}/tts/audio?driveFileId=${encodeURIComponent(asset.drive_file_id)}`
        }
        return null
    }

    const findStoredProjectScript = (projectPayload?: SelectedProjectPayload | null): string => {
        const payload = projectPayload?.project?.project_payload || {}
        const embeddedScript = cleanScriptContextText(
            payload.script
            || payload.longform_script
            || ''
        )
        if (embeddedScript) return embeddedScript

        const sceneScript = cleanScriptContextText(
            (projectPayload?.scenes || [])
                .map((scene: any) => scene?.scene_text || scene?.script_excerpt || scene?.text || '')
                .filter(Boolean)
                .join('\n\n')
        )
        if (sceneScript) return sceneScript

        const structuredSceneScript = cleanScriptContextText(
            (Array.isArray(payload?.structure?.scenes) ? payload.structure.scenes : [])
                .map((scene: any) => scene?.scene_text || scene?.script_excerpt || scene?.text || '')
                .filter(Boolean)
                .join('\n\n')
        )
        if (structuredSceneScript) return structuredSceneScript

        return ''
    }

    const findOriginalWorkerScript = (projectPayload?: SelectedProjectPayload | null): string => {
        const payload = projectPayload?.project?.project_payload || {}

        const currentProject = projectPayload?.project
        const sourcePayload = currentProject?.source_payload || {}
        const sourceScript = cleanScriptContextText(
            sourcePayload?.pregenerated_script
            || sourcePayload?.script
            || sourcePayload?.full_script
            || ''
        )
        if (sourceScript) return sourceScript

        const topicQueueId = Number(currentProject?.topic_queue_id || payload?.topic_id || 0)
        const matchedTopic = topics.find((topic: any) => {
            const sameTopicId = topicQueueId > 0 && Number(topic?.id || 0) === topicQueueId
            const sameTitle = String(topic?.generated_title || topic?.topic || '').trim() !== ''
                && String(topic?.generated_title || topic?.topic || '').trim() === String(currentProject?.title || '').trim()
            return sameTopicId || sameTitle
        })
        const topicScript = cleanScriptContextText(matchedTopic?.pregenerated_script || matchedTopic?.script || '')
        const embeddedScript = cleanScriptContextText(payload.original_worker_script || payload.pregenerated_script || '')
        const currentSavedScript = findStoredProjectScript(projectPayload)

        if (topicScript && embeddedScript && embeddedScript === currentSavedScript && topicScript !== currentSavedScript) {
            return topicScript
        }
        if (embeddedScript) return embeddedScript
        return topicScript
    }

    const restorePersistedProjectMedia = async (
        projectPayload: SelectedProjectPayload,
        headers: Record<string, string>,
        options: { sceneNumbers?: number[]; includeProjectAssets?: boolean } = {},
    ) => {
        const projectId = projectPayload?.project?.id
        const assets = Array.isArray(projectPayload?.assets) ? projectPayload.assets : []
        if (!projectId) return
        const requestScope = { ...mediaScopeRef.current, projectId: String(projectId) }
        const isCurrent = () => isCurrentMediaScope(requestScope, mediaScopeRef.current)
        if (!headers.Authorization) return
        const loadingKey = `${requestScope.session}:${projectId}:${requestScope.generation}`
        if (projectMediaLoadsRef.current.has(loadingKey)) return
        projectMediaLoadsRef.current.add(loadingKey)
        try {
        const scopedAssets = assets.filter((asset: any) => assetBelongsToProject(asset, projectId))
        const sceneImages = sceneGcsImageAssets(projectPayload.scenes || [], projectId)
            .filter(image => !scopedAssets.some(asset => asset.asset_type === 'image' && Number(asset.scene_number) === image.scene_number))
        const allSceneNumbers = (projectPayload.scenes || []).map((scene: any) => Number(scene.scene_number)).sort((a: number, b: number) => a - b)
        const sceneOrder = allSceneNumbers
        const latestVideos = sceneVideoAssets(scopedAssets, projectId)
        const mediaAssets = [...sceneImages, ...selectFallbackAssetsForScenes(scopedAssets, allSceneNumbers, options.includeProjectAssets !== false)]
            .filter(asset => asset.asset_type !== 'video' || latestVideos.get(Number(asset.scene_number))?.id === asset.id)
            .sort((a, b) => {
                const rank = (asset: any) => {
                    const index = sceneOrder.indexOf(Number(asset.scene_number))
                    return (asset.asset_type === 'image' ? 0 : sceneOrder.length + 1) + (index < 0 ? sceneOrder.length : index)
                }
                return rank(a) - rank(b)
            })

        const restoreAsset = async (asset: any) => {
            const cacheKey = projectAssetCacheKey(projectId, asset)
            if (!cacheKey) return null
            if (projectMediaObjectUrlsRef.current[cacheKey]) {
                return { asset, objectUrl: projectMediaObjectUrlsRef.current[cacheKey] }
            }
            if (!headers?.Authorization) return null
            try {
                const assetId = String(asset?.id || '').trim()
                const driveFileId = String(asset?.drive_file_id || '').trim()
                const query = assetId
                    ? `assetId=${encodeURIComponent(assetId)}`
                    : `driveFileId=${encodeURIComponent(driveFileId)}`
                const videoDelivery = asset.asset_type === 'video' ? '&delivery=url' : ''
                const sceneImageUrl = asset.scene_media_url ? `${asset.scene_media_url}&preview=960` : ''
                const res = await fetch(sceneImageUrl || `/api/std/projects/${encodeURIComponent(projectId)}/assets/file?${query}${videoDelivery}`, { headers })
                if (!res.ok) throw new Error(`씬 ${asset.scene_number} ${asset.asset_type} 로딩 실패 (${res.status})`)
                if (asset.asset_type === 'video' && res.headers.get('content-type')?.includes('application/json')) {
                    const result = await res.json()
                    if (!isCurrent() || !result.url) return null
                    projectMediaObjectUrlsRef.current[cacheKey] = result.url
                    return { asset, objectUrl: result.url }
                }
                const blob = await res.blob()
                if (!isCurrent()) return null
                const objectUrl = URL.createObjectURL(blob)
                projectMediaObjectUrlsRef.current[cacheKey] = objectUrl
                return { asset, objectUrl }
            } catch (error) {
                if (isCurrent()) setMessage(error instanceof Error ? error.message : '미디어 로딩 실패')
                return null
            }
        }
        const driveEntries: Array<{ asset: any; objectUrl: string } | null> = []
        let audioQueue = Promise.resolve()
        const concurrency = 3
        for (let offset = 0; offset < mediaAssets.length; offset += concurrency) {
            const batch = await Promise.all(mediaAssets.slice(offset, offset + concurrency).map(restoreAsset))
            driveEntries.push(...batch)
            if (!isCurrent()) return
            const ready = new Map(batch.filter(Boolean).map(entry => [`${entry!.asset.scene_number}:${entry!.asset.asset_type}`, entry!.objectUrl]))
            setSelectedProject(prev => {
                if (!isCurrent() || !prev || String(prev.project.id) !== projectId) return prev
                return { ...prev, scenes: prev.scenes.map((scene: any) => ({ ...scene,
                    image_url: ready.get(`${scene.scene_number}:image`) || scene.image_url,
                    video_url: ready.get(`${scene.scene_number}:video`) || scene.video_url,
                })) }
            })
            const audioScenes = batch.filter(Boolean).map(entry => Number(entry!.asset.scene_number))
            audioQueue = audioQueue.then(async () => {
            // Read existing recordings only. Never synthesize during background loading.
            const sceneSubtitles = (localSubtitles.length ? localSubtitles : projectPayload.project.project_payload?.subtitles || [])
                .map((subtitle: any, index: number) => ({ subtitle, index }))
                .filter(({ subtitle }: any) => audioScenes.includes(Number(subtitle.scene_number)))
            for (const { subtitle, index } of sceneSubtitles) {
                if (!isCurrent()) return
                const cacheKey = vrewSegmentCacheKey(subtitle, index, projectId)
                if (vrewAudioCacheRef.current[cacheKey]) continue
                const stored = scopedAssets.find((asset: any) => {
                    const m = asset.metadata || {}
                    return ['uploaded','assigned'].includes(asset.status) && m.kind === 'vrew_segment_tts'
                        && m.text === String(subtitle.text || '').trim()
                        && m.voice_id === String(subtitle.voice_id || selectedVoice)
                        && (m.model_id === cacheModelForVoice(String(subtitle.voice_id || selectedVoice)) || (preserveExistingAudio && m.provider === 'elevenlabs')) && Number(m.tts_speed) === Number(ttsSpeed)
                        && Number(m.stability) === Number(elStability) && Number(m.style) === Number(elStyle)
                        && String(m.direction || '') === String(subtitle.voice_direction || '')
                        && voicePerformanceKey(m.voice_performance) === voicePerformanceKey(performanceForRow(subtitle, index))
                })
                if (!stored) continue
                try {
                    const url = await fetchVrewAudioBlobUrl(projectAssetFileUrl(projectId, stored)!)
                    if (!isCurrent()) { URL.revokeObjectURL(url); return }
                    if (vrewAudioCacheRef.current[cacheKey]) URL.revokeObjectURL(url)
                    else vrewAudioCacheRef.current[cacheKey] = url
                    setVrewSegmentStatus(prev => ({ ...prev, [cacheKey]: 'ready' }))
                } catch { /* Missing recordings remain available for explicit playback retry. */ }
            }
            })
        }
        await audioQueue

        const restoredEntries = driveEntries
        if (!isCurrent()) return

        const restoredMap = new Map<string, string>()
        let restoredThumbnailUrl = ''
        let restoredAudioUrl = ''
        for (const entry of restoredEntries) {
            if (!entry?.asset || !entry.objectUrl) continue
            const assetType = String(entry.asset.asset_type || '').toLowerCase()
            if (assetType === 'audio') {
                restoredAudioUrl = entry.objectUrl
                continue
            }
            const sceneNumber = Number(entry.asset.scene_number)
            if (assetType === 'thumbnail') {
                restoredThumbnailUrl = entry.objectUrl
                continue
            }
            if (!Number.isFinite(sceneNumber) || !['image', 'video'].includes(assetType)) continue
            restoredMap.set(`${sceneNumber}:${assetType}`, entry.objectUrl)
        }

        const thumbnailAsset = assets.find((asset: any) =>
            String(asset?.asset_type || '').toLowerCase() === 'thumbnail' && ['uploaded', 'assigned'].includes(String(asset?.status || ''))
        )
        const restoredEditorUrl = thumbnailEditorBackground(projectPayload?.project?.project_payload, projectPayload?.project?.progress_payload)
        if (restoredEditorUrl) {
            setThumbBgUrl(restoredEditorUrl)
            setThumbBgUploadFile(null)
        }

        const audioAsset = assets.find((asset: any) =>
            String(asset?.asset_type || '').toLowerCase() === 'audio' && ['uploaded', 'assigned'].includes(String(asset?.status || ''))
        )
        setAudioResultUrl(
            sanitizeAssetUrl(directStorageUrl(audioAsset))
            || restoredAudioUrl
            || audioPlaybackEndpoint(projectId, audioAsset)
            || ''
        )

        setSelectedProject(prev => {
            if (!isCurrent() || !prev || String(prev.project?.id || '') !== String(projectId)) return prev
            const nextScenes = (prev.scenes || []).map((scene: any) => {
                const sceneNumber = Number(scene?.scene_number)
                const restoredImageUrl = restoredMap.get(`${sceneNumber}:image`)
                const restoredVideoUrl = restoredMap.get(`${sceneNumber}:video`)
                return {
                    ...scene,
                    image_url: restoredImageUrl || scene.image_url || null,
                    video_url: restoredVideoUrl || scene.video_url || null,
                    asset_status: restoredImageUrl || restoredVideoUrl || scene.image_url || scene.video_url
                        ? 'ready'
                        : (scene.asset_status || 'missing'),
                }
            })
            return {
                ...prev,
                scenes: nextScenes,
            }
        })
        rememberProjectState({
            ...projectPayload,
            scenes: (projectPayload.scenes || []).map((scene: any) => {
                const sceneNumber = Number(scene?.scene_number)
                return {
                    ...scene,
                    image_url: restoredMap.get(`${sceneNumber}:image`) || scene?.image_url || null,
                    video_url: restoredMap.get(`${sceneNumber}:video`) || scene?.video_url || null,
                }
            }),
            project: {
                ...projectPayload.project,
                progress_payload: {
                    ...(projectPayload.project?.progress_payload || {}),
                    ...(restoredThumbnailUrl ? { thumbnail_url: restoredThumbnailUrl } : {}),
                },
            },
        })
        } finally {
            projectMediaLoadsRef.current.delete(loadingKey)
        }
    }

    // 워커 및 Supabase 실데이터로부터 풍부한 씬 및 그리드 프롬프트를 빌드하는 유틸리티
    const buildProjectFromSupabaseTopic = (topic: any): SelectedProjectPayload => {
        const dummyId = `proj-${topic.id || Date.now()}`
        const sampleTopicTitle = topic.generated_title || topic.topic || '새로운 영상 프로젝트'
        const struct = topic.pregenerated_structure || topic.structure || {}

        const realDefaultNarratives = [
            "글쎄, 장례식이 끝나고 조문객들이 하나둘 돌아간 뒤였어요.",
            "영정사진 앞에 홀로 앉은 늙은 남편이,",
            "아내가 생전에 늘 쥐고 다니던 낡은 손가방을 정리하려는데 말이야,",
            "안감 사이로 뭔가가 손끝에 걸리는 거예.",
            "조심스레 꺼내보니 누렇게 바랜 편지 봉투 하나가 접혀 있었지.",
            "봉투 겉면에는 30년 전 날짜와 함께, 남편의 이름이 아닌 낯선 이름이 적혀 있었어요.",
            "남편의 손이 미세하게 떨리기 시작했고, 방 안의 공기는 차갑게 굳어버렸습니다.",
            "편지를 펼치자마자 쏟아져 나온 문장들은 그동안 그가 알던 아내의 삶을 송두리째 뒤흔들고 있었죠.",
        ]

        let rawScenes = Array.isArray(struct.scenes) && struct.scenes.length > 0 ? struct.scenes : []
        const projectScript = cleanScriptContextText(
            topic.pregenerated_script
            || topic.script
            || rawScenes.map((s: any) => s.script_excerpt || s.scene_text || s.scene_situation || s.scene_summary || s.narration || s.prompt_ko || '').join('\n\n')
        )
        if (rawScenes.length === 0) {
            const defaultSceneCount = estimateRequiredSceneCount(projectScript)
            rawScenes = Array.from({ length: defaultSceneCount }, (_, i) => {
                const sceneNumber = i + 1
                const requiresVideoPrompt = baseIsStdVideoPromptScene(sceneNumber, topic)
                const excerpt = realDefaultNarratives[i % realDefaultNarratives.length]
                return {
                    scene_number: sceneNumber,
                    scene_order: sceneNumber,
                    script_excerpt: `${excerpt}`,
                    video_prompt: requiresVideoPrompt
                        ? `The shot uses a slow push-in. Scene ${sceneNumber} for ${sampleTopicTitle}. Traditional Korean period cinematography, 8k photorealism.`
                        : '',
                    video_prompt_required: requiresVideoPrompt,
                }
            })
        }

        const requiredSceneCount = rawScenes.length > 0 ? rawScenes.length : estimateRequiredSceneCount(projectScript)
        const partitionedScript = partitionScriptToScenes(projectScript, requiredSceneCount)
        const requestedDurationMinutes = Number(topic.assigned_duration_minutes || topic.recommended_duration_minutes || 15)
        const durationSchedule = buildSceneDurationSchedule(requestedDurationMinutes * 60)

        if (rawScenes.length < requiredSceneCount) {
            rawScenes = Array.from({ length: requiredSceneCount }, (_, i) => rawScenes[i] || {
                scene_number: i + 1,
                scene_order: i + 1,
                script_excerpt: partitionedScript[i] || '',
            })
        }

        const scenes = rawScenes.map((s: any, i: number) => {
            const num = Number(s.scene_number || s.scene_order || i + 1)
            // 신규 생성 시 실제 업로드/생성 에셋이 없으면 null (가짜 더미 이미지/비디오 제거)
            const videoUrl: string | null = sanitizeAssetUrl(s.video_url || s.video)
            const imageUrl: string | null = sanitizeAssetUrl(s.image_url || s.image)

            const rawScript = partitionedScript[i] || s.script_excerpt || s.scene_text || s.scene_situation || s.scene_summary || s.narration || s.prompt_ko || realDefaultNarratives[i % realDefaultNarratives.length]
            const scriptText = cleanScriptContextText(rawScript)
            const requiresVideoPrompt = baseIsStdVideoPromptScene(num, topic)
            const videoPromptText = (requiresVideoPrompt || struct.comic_plan?.mode === 'moving_comic')
                ? (s.video_prompt || s.prompt_en || s.prompt || `The shot uses a slow push-in for scene ${num}. Cinematic realistic 8k photorealism.`)
                : ''
            const generatedImagePrompt = `Image prompt: visualize this narration beat with the selected project style, consistent characters, no text, no captions: ${scriptText}`
            const imagePromptText = partitionedScript[i] ? generatedImagePrompt : (s.image_prompt || generatedImagePrompt)

            return {
                id: `scene-${dummyId}-${num}`,
                project_id: dummyId,
                scene_number: num,
                scene_title: s.scene_title || `Scene ${num}`,
                scene_text: scriptText,
                script_excerpt: scriptText,
                duration_seconds: Number(s.duration_seconds || s.target_duration)
                    || (durationSchedule.length === rawScenes.length
                        ? durationSchedule[num - 1]?.duration_seconds
                        : undefined),
                prompt_ko: s.prompt_ko || scriptText,
                prompt_en: videoPromptText,
                video_prompt: videoPromptText,
                image_prompt: imagePromptText,
                video_url: videoUrl,
                image_url: imageUrl,
                asset_status: videoUrl ? 'ready' : (imageUrl ? 'ready' : 'pending'),
                visual_type: requiresVideoPrompt ? 'video' : 'image',
                video_prompt_required: requiresVideoPrompt,
                metadata: s,
            }
        })

        // 2x2 그리드 프롬프트 묶음
        let gridPrompts = Array.isArray(struct.image_grid_prompts) && struct.image_grid_prompts.length > 0
            ? struct.image_grid_prompts
            : []

        if (gridPrompts.length === 0) {
            const chunkSize = 4
            for (let i = 0; i < scenes.length; i += chunkSize) {
                const chunk = scenes.slice(i, i + chunkSize)
                const start = i + 1
                const end = Math.min(i + chunkSize, scenes.length)
                const panelText = chunk.map((c: any, idx: number) => `Panel ${idx + 1}: ${c.scene_text.slice(0, 50)}...`).join(' ')
                gridPrompts.push({
                    grid_number: Math.floor(i / chunkSize) + 1,
                    label: `${start}-${end}`,
                    scene_numbers: chunk.map((c: any) => c.scene_number),
                    prompt: `2x2 Grid Scene ${start}~${end}: Create a strict 2x2 grid layout (exactly 2 columns and 2 rows, 4 equal-sized panels total). There must be NO borders, NO margins, NO text. ${panelText} Cinematic realistic photorealism 8k.`
                })
            }
        }

        const inferredDurationMinutes = (() => {
            const totalSeconds = rawScenes.reduce((sum: number, scene: any) => {
                const seconds = Number(scene?.duration_seconds || scene?.target_duration || 0)
                return Number.isFinite(seconds) && seconds > 0 ? sum + seconds : sum
            }, 0)
            return totalSeconds > 0 ? Math.max(1, Math.ceil(totalSeconds / 60)) : null
        })()

        const projectData: StdProject = {
            id: dummyId,
            title: sampleTopicTitle,
            status: 'image_prompted',
            language: topic.language || 'ko',
            assigned_duration_minutes: topic.assigned_duration_minutes || topic.recommended_duration_minutes || inferredDurationMinutes || 15,
            estimated_payout: topic.estimated_payout || 45000,
            scene_count: scenes.length,
            progress_payload: {
                scene_count: scenes.length,
                image_grid_prompt_count: gridPrompts.length,
                ready_scene_count: scenes.filter((s: any) => s.video_url || s.image_url).length,
            }
        }

        return {
            project: {
                ...projectData,
                project_payload: {
                    script: projectScript,
                    original_worker_script: projectScript,
                    structure: {
                        ...struct,
                        required_video_scene_count: stdRequiredVideoSceneCount(topic),
                        video_scenes: stdRequiredVideoSceneCount(topic),
                        scenes,
                        image_grid_prompts: gridPrompts,
                    },
                    image_grid_prompts: gridPrompts,
                }
            },
            scenes,
            assets: [],
        }
    }

    const loadStdData = async (accessToken: string, options: { showLoading?: boolean; forceRefresh?: boolean } = {}) => {
        if (!accessToken) return
        const showLoading = options.showLoading !== false
        if (showLoading) setLoading(true)
        setMessage('')
        try {
            const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}` }
            const activeImpersonateEmail = isImpersonating ? impersonateEmail.trim().toLowerCase() : ''
            if (activeImpersonateEmail) headers['x-impersonate-email'] = activeImpersonateEmail
            const impersonateQuery = activeImpersonateEmail
                ? `impersonate=${encodeURIComponent(activeImpersonateEmail)}`
                : ''
            const withImpersonation = (path: string) => {
                if (!impersonateQuery) return path
                return `${path}${path.includes('?') ? '&' : '?'}${impersonateQuery}`
            }
            // Authenticate independently so the stable application chrome can render
            // while slower project, topic and voice requests are still in flight.
            const pendingMe = fetch(withImpersonation('/api/std/me'), { headers, signal: AbortSignal.timeout(15000) })
            const pendingTopics = Promise.allSettled([fetch(withImpersonation('/api/std/topics?refresh=1&limit=50'), { headers, signal: AbortSignal.timeout(15000) })])
            const pendingProjects = Promise.allSettled([fetchSharedProjectList(withImpersonation('/api/std/projects'), headers, Boolean(options.forceRefresh))])
            void fetch(withImpersonation('/api/std/voices'), { headers, signal: AbortSignal.timeout(15000) })
                .then(response => safeParseJson(response, ''))
                .then(voiceData => {
                    if (Array.isArray(voiceData?.voices) && voiceData.voices.length > 0) {
                        setAllVoices(voiceData.voices)
                        setSelectedVoice(prev => voiceData.voices.some((voice: any) => voice.id === prev) ? prev : voiceData.voices[0].id)
                    }
                }).catch(() => {})
            const [meRes] = await Promise.allSettled([pendingMe])
            let meData: any = {}
            let topicPayload: any = {}
            let projectPayload: any = {}
            if (meRes.status === 'fulfilled') meData = await safeParseJson(meRes.value, '')

            if (meRes.status === 'fulfilled' && meRes.value.ok && meData?.user) {
                setUser(meData.user)
                hydrateProjectList(meData.user.email, activeImpersonateEmail)
                if (meData.user.full_name) setSettingName(meData.user.full_name)
                if (meData.user.nationality) setSettingNationality(meData.user.nationality)
                if (meData.user.contact) setSettingPhone(meData.user.contact)
                if (meData.user.referral_code) setReferralCode(meData.user.referral_code)
                if (Array.isArray(meData.user.preferred_category_names) && meData.user.preferred_category_names.length > 0) {
                    setSelectedCategories(meData.user.preferred_category_names.filter((name: unknown) =>
                        STD_OFFICIAL_CATEGORIES.some(category => category.name === String(name || '').trim())
                    ))
                } else if (Array.isArray(meData.user.preferred_category_ids) && meData.user.preferred_category_ids.length > 0) {
                    const mapped = STD_OFFICIAL_CATEGORIES
                        .filter(c => meData.user.preferred_category_ids.includes(c.id) || meData.user.preferred_category_ids.includes(String(c.id)))
                        .map(c => c.name)
                    if (mapped.length > 0) setSelectedCategories(mapped)
                }
            } else {
                if (!isImpersonating && meRes.status === 'fulfilled' && [401, 403].includes(meRes.value.status)) {
                    setUser(null)
                    setToken('')
                    localStorage.removeItem('std_session_token')
                    setMessage('로그인 세션이 만료됐습니다. 다시 로그인해 주세요.')
                    return
                }
                throw new Error('인증 서버가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.')
            }

            setAuthChecking(false)
            const projectListGeneration = projectListGenerationRef.current
            // A direct or remembered project does not depend on the topic/project lists.
            // Start its authorized read while those independent requests are still running.
            const urlProjectId = readUrlProjectId()
            const savedProjectStateRaw = !isImpersonating ? localStorage.getItem('std_active_project_state') : null
            const savedActiveProjectId = !isImpersonating ? localStorage.getItem('std_active_project_id') : null
            const preferredProjectId = urlProjectId || savedActiveProjectId
            if (urlProjectId && !isImpersonating) {
                localStorage.removeItem(projectStateCacheKey(urlProjectId))
                if (savedActiveProjectId === urlProjectId) {
                    localStorage.removeItem('std_active_project_state')
                }
            }
            const preferredOpening = preferredProjectId
                ? openProject(preferredProjectId, accessToken, undefined, options.forceRefresh).catch(() => null)
                : null
            const openingGeneration = mediaScopeRef.current.generation
            const [projectsRes] = await pendingProjects
            if (projectsRes.status === 'fulfilled') projectPayload = await safeParseJson(projectsRes.value, '')

            const projectListOk = projectsRes.status === 'fulfilled' && projectsRes.value.ok && Array.isArray(projectPayload?.projects)
            const loadedProjects: StdProject[] = projectListOk ? projectPayload.projects : []
            const listScope = projectListScope(meData.user.email, activeImpersonateEmail)
            const listRequestCurrent = projectListScopeRef.current === listScope && projectListGenerationRef.current === projectListGeneration
            if (projectListOk) {
                acceptProjectList(loadedProjects, listScope, projectListGeneration)
                if (listRequestCurrent) setProjectsLoadError('')
            } else if (listRequestCurrent) {
                setProjectsLoadError('프로젝트 목록을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.')
            }

            const [topicsRes] = await pendingTopics
            if (projectListScopeRef.current !== listScope) return
            if (topicsRes.status === 'fulfilled') topicPayload = await safeParseJson(topicsRes.value, '')

            const loadedTopics = Array.isArray(topicPayload?.topics) ? topicPayload.topics : []
            const seenTopicKeys = new Set<string>()
            const dedupedTopics = loadedTopics.filter((t: any) => {
                const key = String(t.generated_title || t.topic || '').trim().toLowerCase().replace(/\s+/g, '')
                if (!key || seenTopicKeys.has(key)) return false
                seenTopicKeys.add(key)
                return true
            })
            setTopics(dedupedTopics)

            // 1. 로컬 저장소에 저장된 활성 프로젝트 복원 시도 (임퍼소네이트 모드가 아닐 때만)
            if (preferredProjectId) {
                const openedProject = await preferredOpening
                if (openingGeneration === mediaScopeRef.current.generation && !openedProject?.project?.id && !urlProjectId && loadedProjects.length > 0 && loadedProjects[0].id !== preferredProjectId) {
                    await openProject(loadedProjects[0].id, accessToken, undefined, options.forceRefresh).catch(() => {})
                }
            } else if (loadedProjects.length > 0) {
                await openProject(loadedProjects[0].id, accessToken, undefined, options.forceRefresh).catch(() => {})
            } else if (projectListOk && savedProjectStateRaw) {
                try {
                    const parsed = JSON.parse(savedProjectStateRaw)
                    if (parsed?.project?.id && projectMatchesRequester(parsed, email || user?.email)) {
                        const cleanedProject = {
                            ...parsed,
                            scenes: (parsed.scenes || []).map((s: any) => {
                                const cleanText = cleanScriptContextText(s.scene_text || s.script_excerpt)
                                return {
                                    ...s,
                                    scene_text: cleanText,
                                    script_excerpt: cleanText,
                                    image_url: sanitizeAssetUrl(s.image_url),
                                    video_url: sanitizeAssetUrl(s.video_url),
                                }
                            })
                        }
                        setSelectedProject(cleanedProject)
                        setCustomScriptText(cleanScriptContextText(cleanedProject.project.project_payload?.script || ''))
                        restorePersistedProjectMedia(cleanedProject, headers).catch(() => {})
                    }
                } catch {
                    // Fallback to loadedProjects
                }
            } else if (projectListOk && loadedTopics.length > 0) {
                const firstRealTopic = loadedTopics[0]
                const loaded = buildProjectFromSupabaseTopic(firstRealTopic)
                setSelectedProject(loaded)
                setProjects([])
                setCustomScriptText(cleanScriptContextText(loaded.project.project_payload?.script || ''))
                rememberProjectState(loaded)
            }
        } catch (error: any) {
            console.warn('[loadStdData] warning:', error?.message)
            setMessage(error?.message || '서버 연결에 실패했습니다. 다시 시도해 주세요.')
        } finally {
            if (showLoading) setLoading(false)
        }
    }

    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search)
        const impEmail = urlParams.get('impersonate') || urlParams.get('email')
        const impUserId = urlParams.get('userId')

        if (impEmail) {
            const cleanEmail = decodeURIComponent(impEmail).trim().toLowerCase()
            setIsImpersonating(true)
            setImpersonateEmail(cleanEmail)
            if (impUserId) setImpersonateUserId(impUserId)
            setEmail(cleanEmail)

            const impToken = `std_impersonate_${Date.now()}`
            const impUser = {
                id: impUserId || ('worker-' + Date.now()),
                email: cleanEmail,
                full_name: cleanEmail.split('@')[0] || 'STD 유저',
                membership: 'std',
                signup_status: 'approved',
            }
            setToken(impToken)
            setUser(impUser)

            // Direct fetch for impersonated user without reading local cache
            const fetchImpersonated = async () => {
                try {
                    const headers = {
                        Authorization: `Bearer ${impToken}`,
                        'x-impersonate-email': cleanEmail,
                    }
                    const pendingMe = fetch(`/api/std/me?impersonate=${encodeURIComponent(cleanEmail)}`, { headers, signal: AbortSignal.timeout(15000) })
                    const pendingProjects = Promise.allSettled([fetchSharedProjectList(`/api/std/projects?impersonate=${encodeURIComponent(cleanEmail)}`, headers)])
                    const pendingTopics = Promise.allSettled([fetch(`/api/std/topics?refresh=1&limit=50&impersonate=${encodeURIComponent(cleanEmail)}`, { headers, signal: AbortSignal.timeout(15000) })])
                    const meResponse = await pendingMe
                    const meData = await meResponse.json().catch(() => ({}))
                    if (!meResponse.ok || !meData?.user) throw new Error('사용자 인증을 확인하지 못했습니다.')

                    if (meData?.user) {
                        setUser(meData.user)
                        hydrateProjectList(meData.user.email, cleanEmail)
                        if (meData.user.full_name) setSettingName(meData.user.full_name)
                        if (meData.user.nationality) setSettingNationality(meData.user.nationality)
                        if (meData.user.contact) setSettingPhone(meData.user.contact)
                        if (meData.user.referral_code) setReferralCode(meData.user.referral_code)
                        if (Array.isArray(meData.user.preferred_category_names) && meData.user.preferred_category_names.length > 0) {
                            setSelectedCategories(meData.user.preferred_category_names.filter((name: unknown) =>
                                STD_OFFICIAL_CATEGORIES.some(category => category.name === String(name || '').trim())
                            ))
                        } else if (Array.isArray(meData.user.preferred_category_ids) && meData.user.preferred_category_ids.length > 0) {
                            const mapped = STD_OFFICIAL_CATEGORIES
                                .filter(c => meData.user.preferred_category_ids.includes(c.id) || meData.user.preferred_category_ids.includes(String(c.id)))
                                .map(c => c.name)
                            if (mapped.length > 0) setSelectedCategories(mapped)
                        }
                    }

                    setAuthChecking(false)
                    const projectListGeneration = projectListGenerationRef.current
                    // The detail endpoint checks the impersonated user's access itself;
                    // it need not wait for the separate project and topic lists.
                    const urlProjectId = readUrlProjectId()
                    const preferredOpening = urlProjectId
                        ? openProject(urlProjectId, impToken, cleanEmail).catch(() => null)
                        : null
                    const openingGeneration = mediaScopeRef.current.generation
                    const [pRes] = await pendingProjects
                    const pData = pRes.status === 'fulfilled' ? await pRes.value.json().catch(() => ({})) : {}
                    const projectListOk = pRes.status === 'fulfilled' && pRes.value.ok && Array.isArray(pData?.projects)
                    const loadedProjects = projectListOk ? pData.projects : []
                    const listScope = projectListScope(meData.user.email, cleanEmail)
                    const listRequestCurrent = projectListScopeRef.current === listScope && projectListGenerationRef.current === projectListGeneration
                    if (projectListOk) {
                        acceptProjectList(loadedProjects, listScope, projectListGeneration)
                        if (listRequestCurrent) setProjectsLoadError('')
                    } else if (listRequestCurrent) {
                        setProjectsLoadError('프로젝트 목록을 불러오지 못했습니다. 다시 불러오기를 눌러 주세요.')
                    }
                    const [tRes] = await pendingTopics
                    if (projectListScopeRef.current !== listScope) return
                    const tData = tRes.status === 'fulfilled' ? await tRes.value.json().catch(() => ({})) : {}
                    const loadedTopics = Array.isArray(tData?.topics) ? tData.topics : []
                    setTopics(loadedTopics)

                    if (urlProjectId) {
                        await preferredOpening
                    } else if (openingGeneration === mediaScopeRef.current.generation && loadedProjects.length > 0) {
                        await openProject(loadedProjects[0].id, impToken, cleanEmail)
                    } else if (openingGeneration === mediaScopeRef.current.generation && projectListOk && loadedTopics.length > 0) {
                        const built = buildProjectFromSupabaseTopic(loadedTopics[0])
                        built.project.title = `[${cleanEmail.split('@')[0]}] ` + built.project.title
                        setSelectedProject(built)
                        setProjects([])
                        setCustomScriptText(cleanScriptContextText(built.project.project_payload?.script || ''))
                    }
                } catch (err) {
                    console.error('Failed to load impersonated user data:', err)
                    setUser(null)
                    setToken('')
                } finally {
                    setAuthChecking(false)
                }
            }
            fetchImpersonated()
            return
        }

        // 아이디 및 비밀번호 저장 복원
        const remEmailFlag = localStorage.getItem('std_remember_email') === 'true'
        const remPwFlag = localStorage.getItem('std_remember_password') === 'true'
        const savedEmail = localStorage.getItem('std_saved_email') || ''
        const savedPw = localStorage.getItem('std_saved_password') || ''

        if (remEmailFlag && savedEmail) {
            setEmail(savedEmail)
            setRememberEmail(true)
        }
        if (remPwFlag && savedPw) {
            setPassword(savedPw)
            setRememberPassword(true)
        }

        const savedToken = localStorage.getItem('std_session_token')
        if (savedToken) {
            setToken(savedToken)
            loadStdData(savedToken).finally(() => setAuthChecking(false))
        } else {
            setToken('')
            setUser(null)
            setAuthChecking(false)
        }
    }, [])

    useEffect(() => {
        if (selectedProject?.project?.project_payload?.script) {
            setCustomScriptText(cleanScriptContextText(selectedProject.project.project_payload.script))
        } else if (selectedProject?.scenes?.length) {
            const joined = selectedProject.scenes.map((s: any) => s.scene_text || s.script_excerpt || '').filter(Boolean).join('\n\n')
            if (joined) setCustomScriptText(joined)
        }

        // 1~18씬은 사용자 영상 클립, 19씬 이후는 정지 이미지; scene timing은 canonical pacing 적용
        const scenes = selectedProject?.scenes || []
        const savedSubtitles = selectedProject?.project?.project_payload?.subtitles
        const currentScript = cleanScriptContextText(selectedProject?.project?.project_payload?.script || customScriptText || '')
        const loadedRows = restoreSavedSubtitleSnapshot(savedSubtitles,
            () => generateSynchronizedSubtitles(currentScript, scenes, Number(subMaxChars) || 20))
        const subs = preserveSubtitleScenes(splitSourceRecoveryPlaceholders(loadedRows, scenes, Number(subMaxChars) || 20), savedSubtitles || [], scenes,
            selectedProject?.project?.project_payload?.deleted_subtitle_scene_numbers || []).subtitles
        const normalizedSubtitles = matchSubtitlesToSceneVisuals(ensureSubtitlesHaveTiming(subs, scenes), scenes)
        setLocalSubtitles(normalizedSubtitles)
        if (Array.isArray(savedSubtitles)) {
            const subtitlesChanged = normalizedSubtitles.length !== savedSubtitles.length
                || normalizedSubtitles.some((item: any, index: number) => (
                    item.text !== savedSubtitles[index]?.text
                    || item.voice_id !== savedSubtitles[index]?.voice_id
                    || item.scene_number !== savedSubtitles[index]?.scene_number
                    || item.start_time !== savedSubtitles[index]?.start_time
                    || item.end_time !== savedSubtitles[index]?.end_time
                ))
            if (subtitlesChanged) {
                setSelectedProject((prev: any) => {
                    if (!prev) return prev
                    const updated = {
                        ...prev,
                        project: {
                            ...prev.project,
                            project_payload: {
                                ...(prev.project?.project_payload || {}),
                                subtitles: normalizedSubtitles,
                            },
                        },
                    }
                    rememberProjectState(updated)
                    return updated
                })
            }
        }
        setSelectedSubIndex(0)

        const renderSettings = {
            ...(selectedProject?.project?.project_payload?.settings || {}),
            ...(selectedProject?.project?.project_payload?.render_settings || {}),
        }
        setSubBgStrip(Boolean(renderSettings.subtitle_bg_enabled ?? renderSettings.bg_enabled ?? true))
        if (renderSettings.subtitle_bg_color || renderSettings.bg_color) {
            setSubBgColor(String(renderSettings.subtitle_bg_color || renderSettings.bg_color))
        }
        if (renderSettings.subtitle_bg_opacity !== undefined || renderSettings.bg_opacity !== undefined) {
            setSubBgOpacity(String(renderSettings.subtitle_bg_opacity ?? renderSettings.bg_opacity))
        }
        if (renderSettings.subtitle_bg_v_offset !== undefined) {
            setSubBgVOffset(String(renderSettings.subtitle_bg_v_offset))
        }
        if (renderSettings.subtitle_font_family) setSubFontFamily(String(renderSettings.subtitle_font_family))
        if (renderSettings.subtitle_font_size) setSubFontSize(String(renderSettings.subtitle_font_size))
        if (renderSettings.subtitle_text_color) setSubTextColor(String(renderSettings.subtitle_text_color))
        if (renderSettings.subtitle_stroke_color) setSubStrokeColor(String(renderSettings.subtitle_stroke_color))
        if (renderSettings.subtitle_stroke_width !== undefined) setSubStrokeWidth(String(renderSettings.subtitle_stroke_width))
        if (renderSettings.subtitle_line_spacing !== undefined) setSubLineSpacing(String(renderSettings.subtitle_line_spacing))
        if (renderSettings.subtitle_max_chars !== undefined) setSubMaxChars(String(renderSettings.subtitle_max_chars))
        if (renderSettings.subtitle_pos_y !== undefined) setSubPosY(Number(renderSettings.subtitle_pos_y))
        const savedTemplateTextLayers = Array.isArray(renderSettings.std_template_text_layers) ? renderSettings.std_template_text_layers : []
        const savedTemplateShapeLayers = Array.isArray(renderSettings.std_template_shape_layers) ? renderSettings.std_template_shape_layers : []
        if (renderSettings.std_image_template_enabled || savedTemplateTextLayers.length > 0 || savedTemplateShapeLayers.length > 0) {
            setSelectedImageTemplatePreset(String(renderSettings.std_image_template_preset_id || 'saved-template'))
            setTemplateBgUrl(String(renderSettings.std_image_template_bg_url || ''))
            setTemplateBgColor(renderSettings.std_image_template_bg_color === 'transparent' ? '#000000' : String(renderSettings.std_image_template_bg_color || '#000000'))
            setTemplateBgTransparent(isTemplateBackgroundTransparent({
                bgUrl: renderSettings.std_image_template_bg_url,
                bgColor: renderSettings.std_image_template_bg_color,
                bgTransparent: renderSettings.std_image_template_bg_transparent,
            }))
            if (savedTemplateTextLayers.length > 0) {
                setTextLayers(savedTemplateTextLayers.map((layer: any, index: number) => ({
                    ...layer,
                    id: layer.id || `saved-template-layer-${index}`,
                })))
            }
            setShapeLayers(savedTemplateShapeLayers.map((shape: any, index: number) => ({
                ...shape,
                id: shape.id || `saved-template-shape-${index}`,
            })))
        } else {
            setSelectedImageTemplatePreset('')
            setTemplateBgUrl('')
            setTemplateBgTransparent(true)
        }

        const isSaved = Boolean(
            selectedProject?.project?.progress_payload?.subtitles_saved ||
            selectedProject?.project?.progress_payload?.subtitles_completed ||
            selectedProject?.project?.project_payload?.subtitles_saved
        )
        setIsSubtitleSaved(isSaved)
    }, [selectedProject?.project?.id])

    useEffect(() => {
        const syncedTitle = getProjectSyncedTitle(selectedProject)
        if (syncedTitle) {
            setThumbTitle(syncedTitle)
        }
    }, [selectedProject])

    const signIn = async () => {
        if (loading) return
        setLoading(true)
        setMessage('')
        const targetEmail = email.trim().toLowerCase()
        localStorage.setItem('std_last_email', targetEmail)

        // 아이디 / 비밀번호 저장 처리
        if (rememberEmail) {
            localStorage.setItem('std_remember_email', 'true')
            localStorage.setItem('std_saved_email', targetEmail)
        } else {
            localStorage.removeItem('std_remember_email')
            localStorage.removeItem('std_saved_email')
        }

        if (rememberPassword) {
            localStorage.setItem('std_remember_password', 'true')
            localStorage.setItem('std_saved_password', password)
        } else {
            localStorage.removeItem('std_remember_password')
            localStorage.removeItem('std_saved_password')
        }

        try {
            const res = await fetch('/api/std/login', {
                method: 'POST',
                signal: AbortSignal.timeout(15000),
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: targetEmail, password }),
            })
            const result = await res.json().catch(() => { throw new Error('로그인 서버가 정상 응답을 보내지 않았습니다. 잠시 후 다시 시도해 주세요.') })

            if (!res.ok || !result.success || !result.session_token || !result.user?.id) {
                throw new Error(result.error || '로그인에 실패했습니다. 이메일과 비밀번호를 확인해 주세요.')
            }
            const accessToken = result.session_token
            const loggedInUser = result.user

            setToken(accessToken)
            localStorage.setItem('std_session_token', accessToken)
            setUser(loggedInUser)
            if (result.wallet || result.wallet_address) {
                setWalletInfo({
                    success: true,
                    wallet: result.wallet || null,
                    wallet_address: result.wallet_address || result.wallet?.address || '',
                    balances: result.wallet?.assets || null,
                })
                setWalletAddress(result.wallet_address || result.wallet?.address || '')
            }
            void loadStdData(accessToken, { showLoading: false })
        } catch (error: any) {
            setMessage(error?.name === 'TimeoutError' || error?.name === 'AbortError'
                ? '로그인 서버가 15초 안에 응답하지 않았습니다. 잠시 후 다시 로그인해 주세요.'
                : error?.message || '로그인 서버에 연결하지 못했습니다. 다시 시도해 주세요.')
        } finally {
            setLoading(false)
        }
    }

    const walletApi = useCallback(async (action: string, params: Record<string, any> = {}) => {
        const sessionToken = token || (typeof localStorage !== 'undefined' ? localStorage.getItem('std_session_token') || '' : '')
        const userEmail = String(user?.email || email || '').trim().toLowerCase()
        if (!sessionToken || !userEmail) {
            throw new Error('로그인 세션이 없습니다. 다시 로그인해주세요.')
        }
        const res = await fetch('/api/desktop-wallet', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: userEmail,
                session_token: sessionToken,
                action,
                ...params,
            }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.success) {
            throw new Error(data.error || '지갑 서버 요청에 실패했습니다.')
        }
        return data
    }, [email, token, user?.email])

    const loadStdWallet = useCallback(async () => {
        if (!user?.email) return
        setWalletLoading(true)
        setWalletMessage('')
        try {
            const data = await walletApi('me')
            setWalletInfo(data)
            setWalletAddress(data.wallet_address || data.wallet?.address || '')
        } catch (error: any) {
            setWalletMessage(error?.message || '지갑 정보를 불러오지 못했습니다.')
        } finally {
            setWalletLoading(false)
        }
    }, [user?.email, walletApi])

    useEffect(() => {
        if (settingsSubTab === 'withdrawal' && user?.email && token) {
            loadStdWallet()
        }
    }, [settingsSubTab, user?.email, token, loadStdWallet])


    const sendVerificationCode = async () => {
        const cleanEmail = email.trim().toLowerCase()
        if (!cleanEmail || !cleanEmail.includes('@')) {
            setMessage('올바른 이메일 주소를 입력해주세요.')
            return
        }
        setVerifyLoading(true)
        setMessage('')
        setVerifyMsg('')
        try {
            const res = await fetch('/api/std/send-verify-code', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: cleanEmail }),
            })
            const data = await res.json().catch(() => ({}))
            if (data.success) {
                setVerifyCodeSent(true)
                setVerifyTimer(600)
                setVerifyMsg(data.message || '인증 코드가 발송되었습니다.')
                if (data.code) {
                    setVerifyCodeInput(data.code) // 개발/테스트 편의를 위한 자동 채움 지원
                }
            } else {
                setMessage(data.error || '인증 코드 발송에 실패했습니다.')
            }
        } catch (err: any) {
            setMessage(err?.message || '네트워크 오류가 발생했습니다.')
        } finally {
            setVerifyLoading(false)
        }
    }

    const confirmVerificationCode = async () => {
        const cleanEmail = email.trim().toLowerCase()
        const cleanCode = verifyCodeInput.trim()
        if (!cleanCode) {
            setMessage('인증 코드를 입력해주세요.')
            return
        }
        setVerifyLoading(true)
        setMessage('')
        try {
            const res = await fetch('/api/std/verify-code', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: cleanEmail, code: cleanCode }),
            })
            const data = await res.json().catch(() => ({}))
            if (data.success && data.verified) {
                setEmailVerified(true)
                setVerifyMsg('✓ 이메일 인증이 완료되었습니다.')
            } else {
                setMessage(data.error || '인증 코드가 일치하지 않습니다.')
            }
        } catch (err: any) {
            setMessage(err?.message || '인증 확인 중 오류가 발생했습니다.')
        } finally {
            setVerifyLoading(false)
        }
    }

    const signUp = async () => {
        setLoading(true)
        setMessage('')
        try {
            if (password !== passwordConfirm) throw new Error('비밀번호가 일치하지 않습니다.')
            if (!fullName || !contact) throw new Error('이름과 연락처를 입력해주세요.')

            const selectedCategoryIds = STD_OFFICIAL_CATEGORIES
                .filter(c => signupCategories.includes(c.name))
                .map(c => c.id)
            const selectedCategoryNames = STD_OFFICIAL_CATEGORIES
                .filter(c => signupCategories.includes(c.name))
                .map(c => c.name)

            const res = await fetch('/api/std/signup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email: email.trim().toLowerCase(),
                    password,
                    full_name: fullName,
                    nationality,
                    contact,
                    referrer: referrer.trim().toUpperCase(),
                    preferred_category_ids: selectedCategoryIds,
                    preferred_category_names: selectedCategoryNames,
                }),
            })
            const result = await res.json().catch(() => ({}))
            if (!res.ok || !result.success) throw new Error(result.error || '회원가입 실패')
            alert(result.message || '가입 신청이 완료되었습니다. 관리자 승인 후 로그인할 수 있습니다.')
            setAuthMode('login')
            setPasswordConfirm('')
        } catch (error: any) {
            setMessage(error.message || '가입 실패')
        } finally {
            setLoading(false)
        }
    }

    const signOut = async () => { await guardedNavigation(signOutAfterSave) }
    const signOutAfterSave = async () => {
        clearProjectListSnapshot(localStorage, projectListScopeRef.current)
        projectListScopeRef.current = ''
        projectListGenerationRef.current++
        mediaScopeRef.current = { session: '', projectId: '', generation: mediaScopeRef.current.generation + 1 }
        revokeProjectMediaObjectUrls()
        localStorage.removeItem('std_active_project_state')
        localStorage.removeItem('std_active_project_id')
        await supabase.auth.signOut()
        localStorage.removeItem('std_session_token')
        setToken('')
        setUser(null)
        setSelectedProject(null)
        setProjects([])
        setProjectsLoadError('')
        setTopics([])
    }

    const claimTopic = async (topicId: number) => {
        setLoading(true)
        setMessage('')
        const targetTopic = topics.find(t => t.id === topicId) || topics[0]
        try {
            const res = await fetch(`/api/std/topics/${topicId}/claim`, {
                method: 'POST',
                headers: authedJsonHeaders,
                body: JSON.stringify({ ae_scene_delivery: 'gcs' }),
            })
            const payload = await safeParseJson(res, '주제 선택 실패')
            if (res.ok && payload?.project?.id) {
                const openedProject = await openProject(payload.project.id)
                const confirmedProject = openedProject || {
                    ...buildProjectFromSupabaseTopic(targetTopic),
                    project: payload.project,
                    scenes: Array.isArray(payload.scenes) ? payload.scenes : [],
                    assets: Array.isArray(payload.assets) ? payload.assets : [],
                }
                setProjects(prev => [confirmedProject.project, ...prev.filter(p => p.id !== confirmedProject.project.id)])
                setSelectedProject(confirmedProject)
                setCustomScriptText(cleanScriptContextText(confirmedProject.project.project_payload?.script || ''))
                rememberProjectState(confirmedProject)
                setTopics(prev => prev.filter(t => t.id !== topicId))
                setTopicModalOpen(false)
                setCurrentNav('image_gen')
                setMessage(`'${confirmedProject.project.title}' 작업 프로젝트로 확정되었습니다!`)
                return
            }
            throw new Error(payload.error || '주제 선택 실패')
        } catch (error: any) {
            console.warn('[claimTopic] server claim failed:', error?.message)
            const msg = error?.message || '주제 선택 실패'
            setMessage(msg.includes('already') || msg.includes('claimed') || msg.includes('선택')
                ? '이미 다른 작업자가 선택한 주제입니다. 주제를 새로고침해 주세요.'
                : msg)
            await loadStdData(token, { showLoading: false }).catch(() => {})
        } finally {
            setLoading(false)
        }
    }



    const saveProfileSettings = async () => {
        const targetEmail = isImpersonating ? impersonateEmail : (user?.email || email)
        if (!targetEmail) return
        setLoading(true)
        try {
            const resolvedIds = STD_OFFICIAL_CATEGORIES
                .filter(c => selectedCategories.includes(c.name))
                .map(c => c.id)
            const resolvedNames = STD_OFFICIAL_CATEGORIES
                .filter(c => selectedCategories.includes(c.name))
                .map(c => c.name)

            const reqHeaders: Record<string, string> = {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {})
            }
            if (isImpersonating && impersonateEmail) {
                reqHeaders['x-impersonate-email'] = impersonateEmail
            }

            const res = await fetch('/api/std/update-profile', {
                method: 'POST',
                headers: reqHeaders,
                body: JSON.stringify({
                    full_name: settingName,
                    nationality: settingNationality,
                    contact: settingPhone,
                    preferred_category_ids: resolvedIds,
                    preferred_category_names: resolvedNames,
                }),
            })
            const data = await res.json().catch(() => ({}))
            if (data.success || res.ok) {
                setUser((prev: typeof user) => prev ? {
                    ...prev,
                    full_name: settingName,
                    nationality: settingNationality,
                    contact: settingPhone,
                    preferred_category_ids: resolvedIds,
                    preferred_category_names: resolvedNames,
                } : prev)
                setProfileSavedMsg('사용자 정보와 선호 카테고리가 안전하게 저장되었습니다.')
                setTimeout(() => setProfileSavedMsg(''), 3000)
            } else {
                // Fallback to desktop-profile-update if needed
                await fetch('/api/desktop-profile-update', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: targetEmail,
                        session_token: token,
                        full_name: settingName,
                        nationality: settingNationality,
                        contact: settingPhone,
                        preferred_category_ids: resolvedIds,
                    }),
                })
                setProfileSavedMsg('사용자 정보가 저장되었습니다.')
                setTimeout(() => setProfileSavedMsg(''), 3000)
            }
        } catch (err) {
            setProfileSavedMsg('환경설정이 로컬에 적용되었습니다.')
            setTimeout(() => setProfileSavedMsg(''), 3000)
        } finally {
            setLoading(false)
        }
    }

    // User-uploaded music belongs to the background track, never the TTS track.
    const handleUploadExternalAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
        await handleUploadBgmFile(e)
    }

    const assetPlaybackUrl = (asset: any) => {
        if (directStorageUrl(asset)) return directStorageUrl(asset)
        if (!selectedProject?.project?.id || !asset?.id) return ''
        return `/api/std/projects/${encodeURIComponent(selectedProject.project.id)}/assets/file?assetId=${encodeURIComponent(asset.id)}`
    }

    const updateBgmSfxSettings = async (nextRenderSettings: any, nextAssets?: any[], nextSubtitles?: any[]) => {
        if (!selectedProject?.project?.id) return
        const project = await saveSubtitleProject(selectedProject.project.id, {
            render_settings_scope: 'audio',
            progress_payload: { bgm_sfx_saved: true },
            project_payload: { render_settings: nextRenderSettings, bgm_sfx_saved: true },
        }, authedJsonHeaders)
        setSelectedProject(prev => {
            if (!prev || prev.project.id !== project.id) return prev
            const updated = { ...prev, ...(nextAssets ? { assets: nextAssets } : {}), project }
            rememberProjectState(updated)
            return updated
        })
    }

    const uploadDriveAudioAsset = async (file: File, assetType: 'bgm' | 'sfx', sceneNumber?: number | null) => {
        const projectId = selectedProject?.project?.id
        if (!projectId) throw new Error('Project not selected')
        const details = {
            asset_type: assetType, mime_type: file.type || 'audio/mpeg',
            file_name: file.name, file_size: file.size, scene_number: sceneNumber ?? null,
        }
        const initRes = await fetch(`/api/std/projects/${projectId}/assets/init`, {
            method: 'POST', headers: authedJsonHeaders, body: JSON.stringify(details),
        })
        const init = await safeParseJson(initRes, ui('오디오 업로드 준비 실패'))
        if (!initRes.ok || !init.storage_upload_url) throw new Error(init.error || ui('오디오 업로드 준비 실패'))
        // Send binary data directly to storage, avoiding the server request-size limit.
        const uploadRes = await fetch(init.storage_upload_url, {
            method: 'PUT', headers: { 'Content-Type': details.mime_type }, body: file, signal: AbortSignal.timeout(120000),
        })
        if (!uploadRes.ok) throw new Error(ui('오디오 파일 업로드 실패 ({status})', { status: uploadRes.status }))
        const completeRes = await fetch(`/api/std/projects/${projectId}/assets/complete`, {
            method: 'POST', headers: authedJsonHeaders,
            body: JSON.stringify({ ...details, storage_provider: init.storage_provider, storage_bucket: init.storage_bucket,
                storage_path: init.storage_path, storage_public_url: init.storage_public_url }),
        })
        const complete = await safeParseJson(completeRes, ui('오디오 저장 실패'))
        if (!completeRes.ok || !complete.asset) throw new Error(complete.error || ui('오디오 저장 실패'))
        return complete.asset
    }

    const handleUploadBgmFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file || !selectedProject?.project?.id) return
        setUploadingKey('bgm-upload')
        try {
            const asset = await uploadDriveAudioAsset(file, 'bgm')
            const currentSettings = selectedProject.project.project_payload?.render_settings || {}
            const nextAssets = [asset, ...selectedProject.assets.filter(a => a.id !== asset.id)]
            await updateBgmSfxSettings({
                ...currentSettings,
                bgm_asset_id: asset.id,
                bgm_file_name: asset.file_name || file.name,
                bgm_volume: currentSettings.bgm_volume ?? 0.08,
            }, nextAssets)
            setMessage(ui("BGM '{name}'이 저장되어 미리보기에 적용되었습니다.", { name: file.name }))
        } catch (error: any) {
            setMessage(error?.message || ui('BGM upload failed'))
        } finally {
            setUploadingKey('')
            e.target.value = ''
        }
    }

    const registerSelectedSfx = (asset: any) => {
        setSelectedProject(prev => {
            if (!prev || prev.project.id !== asset.project_id) return prev
            const next = { ...prev, assets: [asset, ...prev.assets.filter(a => a.id !== asset.id)] }
            rememberProjectState(next)
            return next
        })
    }

    const uploadSelectableSfx = async (file: File) => {
        const projectId = selectedProject?.project?.id
        if (!projectId) throw new Error('프로젝트를 먼저 선택하세요.')
        const asset = await uploadDriveAudioAsset(file, 'sfx')
        setSelectedProject(prev => {
            if (!prev || prev.project.id !== projectId) return prev
            const next = { ...prev, assets: [asset, ...prev.assets.filter(a => a.id !== asset.id)] }
            rememberProjectState(next)
            return next
        })
        return asset
    }

    const handleUploadCurrentSfxFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        setUploadingKey('sfx-upload')
        try {
            const asset = await uploadSelectableSfx(file)
            setSelectedSfxAssetId(asset.id)
            setSubEditTab('bgm')
            setSfxPickerOpenRequest(Date.now())
            setMessage(ui("효과음 '{name}'을 저장했습니다. 팝업에서 미리듣기 후 선택 완료를 누르세요.", { name: file.name }))
        } catch (error: any) {
            setMessage(error?.message || ui('효과음 업로드에 실패했습니다.'))
        } finally { setUploadingKey('') }
    }

    const clearBgmSetting = async () => {
        if (!selectedProject?.project?.id) return
        const currentSettings = selectedProject.project.project_payload?.render_settings || {}
        const { bgm_asset_id, bgm_file_name, ...rest } = currentSettings
        try {
            await updateBgmSfxSettings(rest)
            setMessage('BGM 적용을 해제했습니다.')
        } catch (error: any) {
            setMessage(error?.message || 'BGM setting clear failed')
        }
    }

    const clearCurrentSfxSetting = async () => {
        if (!selectedProject?.project?.id) return
        const currentSettings = selectedProject.project.project_payload?.render_settings || {}
        const nextCues = (Array.isArray(currentSettings.sfx_cues) ? currentSettings.sfx_cues : [])
            .filter((cue: any) => Number(cue?.subtitle_index) !== selectedSubIndex)
        try {
            await updateBgmSfxSettings({
                ...currentSettings,
                sfx_cues: nextCues,
            })
            setMessage('현재 자막 구간의 SFX 적용을 해제했습니다.')
        } catch (error: any) {
            setMessage(error?.message || 'SFX setting clear failed')
        }
    }

    const handleApplySubtitlePreset = (presetName: string) => {
        if (!presetName) return
        setSelectedSubPreset(presetName)
        const target = subPresetList.find(p => p.name === presetName)
        if (target && target.settings) {
            const s = target.settings
            if (s.fontFamily) setSubFontFamily(s.fontFamily)
            if (s.fontSize) setSubFontSize(String(s.fontSize))
            if (s.textColor) setSubTextColor(s.textColor)
            if (s.strokeColor) setSubStrokeColor(s.strokeColor)
            if (s.strokeWidth !== undefined) setSubStrokeWidth(String(s.strokeWidth))
            if (s.lineSpacing !== undefined) setSubLineSpacing(String(s.lineSpacing))
            if (s.subtitleMaxChars !== undefined) setSubMaxChars(String(s.subtitleMaxChars))
            if (s.posY !== undefined) setSubPosY(Number(s.posY))
            if (s.bgStrip !== undefined) setSubBgStrip(Boolean(s.bgStrip))
            if (s.bgColor) setSubBgColor(s.bgColor)
            if (s.bgOpacity !== undefined) setSubBgOpacity(String(s.bgOpacity))
            if (s.bgVOffset !== undefined) setSubBgVOffset(String(s.bgVOffset))
            setMessage(`'${presetName}' 자막 프리셋이 적용되었습니다.`)
        }
    }

    const handleSaveSubtitlePreset = () => {
        const name = newSubPresetName.trim()
        if (!name) {
            alert(ttsNoticeCopy(currentLocale).presetNameRequired)
            return
        }
        const newPreset = {
            name,
            settings: {
                fontFamily: subFontFamily,
                fontSize: subFontSize,
                textColor: subTextColor,
                strokeColor: subStrokeColor,
                strokeWidth: subStrokeWidth,
                lineSpacing: subLineSpacing,
                subtitleMaxChars: subMaxChars,
                posY: subPosY,
                bgStrip: subBgStrip,
                bgColor: subBgColor,
                bgOpacity: subBgOpacity,
                bgVOffset: subBgVOffset,
            }
        }
        const updated = [...subPresetList.filter(p => p.name !== name), newPreset]
        setSubPresetList(updated)
        setSelectedSubPreset(name)
        setNewSubPresetName('')
        try {
            localStorage.setItem('std_subtitle_presets', JSON.stringify(updated))
        } catch (e) {}
        alert(ttsNoticeCopy(currentLocale).presetSaved(name))
    }

    const handleDeleteSubtitlePreset = () => {
        if (!selectedSubPreset) return
        if (selectedSubPreset === 'Gmarket_Default') {
            alert('기본 프리셋은 삭제할 수 없습니다.')
            return
        }
        if (!confirm(`'${selectedSubPreset}' 프리셋을 삭제하시겠습니까?`)) return
        const updated = subPresetList.filter(p => p.name !== selectedSubPreset)
        setSubPresetList(updated)
        setSelectedSubPreset(updated[0]?.name || '')
        try {
            localStorage.setItem('std_subtitle_presets', JSON.stringify(updated))
        } catch (e) {}
        alert('프리셋이 삭제되었습니다.')
    }

    const handleSelectImageTemplatePreset = (presetId: string) => {
        setSelectedImageTemplatePreset(presetId)
        if (!presetId) return
        const preset = templatePresets.find(p => p.id === presetId)
        if (!preset?.settings) return
        setTemplateBgUrl(preset.settings.bgUrl || '')
        setTemplateBgColor(preset.settings.bgColor === 'transparent' ? '#000000' : preset.settings.bgColor || '#000000')
        setTemplateBgTransparent(isTemplateBackgroundTransparent(preset.settings))
        setTextLayers((preset.settings.textLayers || []).map((layer: any, index: number) => ({
            ...layer,
            id: layer.id || `subtitle-template-layer-${Date.now()}-${index}`,
        })))
        setShapeLayers([])
        setMessage("'" + preset.name + "' 이미지 템플릿이 미리보기에 적용되었습니다.")
    }

    const subtitleRenderSettings = (overrides: Record<string, any> = {}) => {
        const nextSubBgStrip = overrides.subBgStrip ?? subBgStrip
        const nextSubBgColor = overrides.subBgColor ?? subBgColor
        const nextSubBgOpacity = overrides.subBgOpacity ?? subBgOpacity
        const nextSubBgVOffset = overrides.subBgVOffset ?? subBgVOffset
        const nextSubFontFamily = overrides.subFontFamily ?? subFontFamily
        const nextSubFontSize = overrides.subFontSize ?? subFontSize
        const nextSubTextColor = overrides.subTextColor ?? subTextColor
        const nextSubStrokeColor = overrides.subStrokeColor ?? subStrokeColor
        const nextSubStrokeWidth = overrides.subStrokeWidth ?? subStrokeWidth
        const nextSubLineSpacing = overrides.subLineSpacing ?? subLineSpacing
        const nextSubMaxChars = overrides.subMaxChars ?? subMaxChars
        const nextSubPosY = overrides.subPosY ?? subPosY

        return {
            subtitle_bg_enabled: nextSubBgStrip ? 1 : 0,
            bg_enabled: nextSubBgStrip ? 1 : 0,
            subtitle_bg_color: nextSubBgColor,
            bg_color: nextSubBgColor,
            subtitle_bg_opacity: Number(nextSubBgOpacity) || 0,
            bg_opacity: Number(nextSubBgOpacity) || 0,
            subtitle_bg_v_offset: Number(nextSubBgVOffset) || 0,
            subtitle_font_family: nextSubFontFamily,
            subtitle_font_size: nextSubFontSize,
            subtitle_text_color: nextSubTextColor,
            subtitle_stroke_color: nextSubStrokeColor,
            subtitle_stroke_width: nextSubStrokeWidth,
            subtitle_line_spacing: nextSubLineSpacing,
            subtitle_max_chars: nextSubMaxChars,
            subtitle_pos_y: nextSubPosY,
            std_image_template_enabled: Boolean(selectedImageTemplatePreset),
            std_image_template_preset_id: selectedImageTemplatePreset || null,
            std_image_template_bg_url: templateBgUrl || null,
            std_image_template_bg_color: templateCanvasBgColor,
            std_image_template_bg_transparent: templateBgTransparent,
            std_template_text_layers: selectedImageTemplatePreset ? textLayers : [],
            std_template_shape_layers: selectedImageTemplatePreset ? shapeLayers : [],
        }
    }

    const persistSubtitleRenderSettings = (overrides: Record<string, any> = {}) => {
        if (!selectedProject?.project?.id) return
        const nextRenderSettings = {
            ...(selectedProject.project.project_payload?.render_settings || {}),
            ...subtitleRenderSettings(overrides),
        }
        const nextProjectPayload = {
            ...(selectedProject.project.project_payload || {}),
            render_settings: nextRenderSettings,
        }
        const nextSelectedProject = {
            ...selectedProject,
            project: {
                ...selectedProject.project,
                project_payload: nextProjectPayload,
            },
        }
        setSelectedProject(nextSelectedProject)
        rememberProjectState(nextSelectedProject)

        subtitleSaveRevisionRef.current += 1
        setIsSubtitleSaved(false)
        setSubtitleSaveState('dirty')
        if (subtitleStyleSaveTimerRef.current) clearTimeout(subtitleStyleSaveTimerRef.current)
        const projectId = selectedProject.project.id
        const capturedSubtitles = speechSubtitlesRef.current
        subtitleStyleSaveTimerRef.current = setTimeout(() => {
            subtitleStyleSaveTimerRef.current = null
            void persistVrewVoiceSubtitles(subtitleActiveProjectRef.current === projectId ? speechSubtitlesRef.current : capturedSubtitles,
                { renderSettings: nextRenderSettings })
        }, 500)
    }

    const hexToRgba = (hex: string, opacity: string | number) => {
        const normalized = String(hex || '#000000').replace('#', '').trim()
        const full = normalized.length === 3
            ? normalized.split('').map(ch => ch + ch).join('')
            : normalized.padEnd(6, '0').slice(0, 6)
        const value = Number.parseInt(full, 16)
        if (!Number.isFinite(value)) return `rgba(0,0,0,${opacity})`
        const alpha = Math.max(0, Math.min(1, Number(opacity) || 0))
        const red = (value >> 16) & 255
        const green = (value >> 8) & 255
        const blue = value & 255
        return `rgba(${red},${green},${blue},${alpha})`
    }

    const handleSyncSubtitleSceneVisuals = async () => {
        if (!selectedProject) return
        const scenes = selectedProject.scenes || []
        if (!scenes.length) {
            alert('동기화할 씬 데이터가 없습니다.')
            return
        }

        const baseSubtitles = restoreSavedSubtitleSnapshot(localSubtitles, () => generateSynchronizedSubtitles(
            selectedProject.project?.project_payload?.script || customScriptText || '', scenes, Number(subMaxChars) || 20))
        const syncedSubtitles = matchSubtitlesToSceneVisuals(ensureSubtitlesHaveTiming(baseSubtitles, scenes), scenes)
        setSelectedSubIndex(0)
        setPlaybackTime(0)
        if (await persistVrewVoiceSubtitles(syncedSubtitles)) {
            setMessage(currentLocale === 'th' ? 'บันทึกภาพที่ตรงกับคำบรรยายแล้ว' : '자막 블록의 이미지/영상 연결을 저장했습니다.')
        }
    }

    const handleSaveSubtitles = async (showSuccessAlert: boolean = true) => {
        const copy = ttsNoticeCopy(currentLocale)
        const requestScope = { ...mediaScopeRef.current }
        const noticeProject = { projectId: selectedProject?.project?.id || '', projectTitle: getProjectSyncedTitle(selectedProject) || copy.project, kind: 'subtitles' as const }
        const reportSave = (phase: TtsNotice['phase'], detail: string) => {
            if (showSuccessAlert && requestScope.session === mediaScopeRef.current.session) setTtsNotice({ ...noticeProject, phase, detail })
        }
        reportSave('running', copy.subtitleSaving)
        try {
            if (subtitleStyleSaveTimerRef.current) clearTimeout(subtitleStyleSaveTimerRef.current)
            subtitleStyleSaveTimerRef.current = null
            const renderSettingsPromise = templateOverlaySettings({ ...(selectedProject?.project?.project_payload?.render_settings || {}), ...subtitleRenderSettings() })
            const subtitlesForStorage = matchSubtitlesToSceneVisuals(speechSubtitlesRef.current, selectedProject?.scenes || []).map((subtitle: any, index: number) => (
                typeof isSubtitleDialogue === 'function' ? {
                    ...subtitle,
                    dialogue_kind: isSubtitleDialogue(subtitle, index) ? 'dialogue' : 'narration',
                    dialogue_speaker: isSubtitleDialogue(subtitle, index)
                        ? subtitle.editor_speaker?.name || subtitleSpeakers[index]?.name || subtitle.dialogue_speaker || null : null,
                } : subtitle
            ))
            const renderSettings = await renderSettingsPromise
            await persistVrewVoiceSubtitles(subtitlesForStorage, {
                strict: true,
                renderSettings,
            })
            refreshProjectList()
            if (showSuccessAlert) setMessage(copy.subtitleSaved)
            reportSave('success', copy.subtitleSaved)
            return true
        } catch (error: any) {
            console.warn('[subtitle save]', error?.message)
            reportSave('error', localizeStdActionError(error, currentLocale, 'subtitle_save'))
            throw error
        }
    }

    navigationConfigRef.current = {
        needsSave: () => Boolean(selectedProject?.project?.id && (subtitleTextSaveTimerRef.current || subtitleStyleSaveTimerRef.current || ['dirty', 'saving', 'error'].includes(subtitleSaveStateRef.current))),
        save: () => handleSaveSubtitles(false),
        onError: error => {
            const detail = error instanceof Error ? error.message : '변경사항을 저장하지 못했습니다.'
            setMessage(`저장에 실패해 현재 화면에 머물렀습니다. ${detail}`)
            setTtsNotice({ projectId: selectedProject?.project?.id || '', projectTitle: getProjectSyncedTitle(selectedProject) || '프로젝트', kind: 'subtitles', phase: 'error', detail: `저장에 실패해 이동하지 않았습니다. ${detail}` })
        },
    }
    const openProject = async (projectId: string, overrideToken?: string, overrideImpEmail?: string, forceRefresh = false): Promise<SelectedProjectPayload | null> => {
        let opened: SelectedProjectPayload | null = null
        await guardedNavigation(async () => { opened = await openProjectAfterSave(projectId, overrideToken, overrideImpEmail, forceRefresh) })
        return opened
    }
    const openProjectAfterSave = async (projectId: string, overrideToken?: string, overrideImpEmail?: string, forceRefresh = false): Promise<SelectedProjectPayload | null> => {
        const requestedProjectId = String(projectId || '').trim()
        if (!requestedProjectId) return null
        setProjectLoading(true)
        setMessage('')
        const targetToken = overrideToken || token
        const activeImpEmail = overrideImpEmail || (isImpersonating ? impersonateEmail : '')
        const openGeneration = ++mediaScopeRef.current.generation
        const isLatestOpen = () => openGeneration === mediaScopeRef.current.generation
        setUploadingKey('')
        if (!activeImpEmail) rememberActiveProjectId(requestedProjectId)
        const impQuery = activeImpEmail ? `?impersonate=${encodeURIComponent(activeImpEmail)}` : ''
        const fetchHeaders: Record<string, string> = { Authorization: `Bearer ${targetToken}` }
        if (activeImpEmail) fetchHeaders['x-impersonate-email'] = activeImpEmail
        try {
            stopVrewPlayback()

            const res = await fetchCachedProject(`/api/std/projects/${requestedProjectId}${impQuery}`, fetchHeaders, forceRefresh)
            const payload = await safeParseJson(res, '작업 조회 실패')
            if (!isLatestOpen()) return null
            if (res.ok && payload?.project) {
                const serverScenes = Array.isArray(payload.scenes) && payload.scenes.length > 0
                    ? payload.scenes
                    : payload.project.project_payload?.structure?.scenes || []

                const fullScript = cleanScriptContextText(payload.project.project_payload?.script || serverScenes.map((s: any) => cleanScriptContextText(s.scene_text || s.script_excerpt)).join('\n\n'))
                setCustomScriptText(fullScript)
                const payloadScenes = Array.isArray(payload.project?.project_payload?.structure?.scenes)
                    ? payload.project.project_payload.structure.scenes
                    : (Array.isArray(payload.project?.project_payload?.scenes) ? payload.project.project_payload.scenes : [])
                const payloadSceneByNumber = new Map<number, Record<string, any>>(
                    payloadScenes.map((scene: any, idx: number) => [
                        Number(scene?.scene_number || scene?.scene_order || idx + 1),
                        scene,
                    ])
                )

                const authoredNarrations = authoredSceneNarrations(fullScript, payloadScenes)
                const authoredNarrationByNumber = authoredNarrations
                    ? new Map(payloadScenes.map((scene: any, index: number) => [
                        Number(scene?.scene_number || scene?.scene_order || index + 1), authoredNarrations[index],
                    ]))
                    : new Map<number, string>()

                const normalizedScenes = serverScenes.map((s: any, idx: number) => {
                    const sceneNumber = Number(s.scene_number || s.scene_order || idx + 1)
                    const payloadScene = payloadSceneByNumber.get(sceneNumber) || {}
                    const authoredText = authoredNarrationByNumber.get(sceneNumber)
                    const rawText = authoredText ?? (s.script_excerpt || s.scene_text || s.scene_situation || s.scene_summary || `Scene ${idx + 1}`)
                    const cleanedText = cleanScriptContextText(rawText)
                    const requiresVideoPrompt = baseIsStdVideoPromptScene(sceneNumber, payload.project)
                    return {
                        ...s,
                        scene_text: cleanedText,
                        script_excerpt: cleanedText,
                        ...(authoredText !== undefined ? { narration: cleanedText } : {}),
                        video_prompt: (requiresVideoPrompt || isComicProject(payload.project))
                            ? (s.video_prompt || payloadScene.video_prompt || s.prompt_en || s.prompt || '')
                            : '',
                        video_url: sanitizeAssetUrl(s.video_url || s.video || payloadScene.video_url || payloadScene.video),
                        image_url: sanitizeAssetUrl(s.image_url || s.image || payloadScene.image_url || payloadScene.image),
                        visual_type: requiresVideoPrompt ? (s.visual_type || 'video') : 'image',
                        video_prompt_required: requiresVideoPrompt,
                    }
                })

                const storedServerSubtitles = Array.isArray(payload.project?.project_payload?.subtitles)
                    ? payload.project.project_payload.subtitles
                    : []
                const loadedProjectSubtitles = restoreSavedSubtitleSnapshot(storedServerSubtitles,
                    () => generateAnnotatedSubtitles(fullScript, normalizedScenes, Number(subMaxChars) || 20,
                        payload.project.project_payload?.structure?.dialogue_annotations))
                const projectSubtitles = preserveSubtitleScenes(splitSourceRecoveryPlaceholders(loadedProjectSubtitles, normalizedScenes, Number(subMaxChars) || 20), storedServerSubtitles, normalizedScenes,
                    payload.project?.project_payload?.deleted_subtitle_scene_numbers || []).subtitles

                const fullProjectPayload: SelectedProjectPayload = {
                    ...payload,
                    project: {
                        ...payload.project,
                        project_payload: {
                            ...(payload.project?.project_payload || {}),
                            script: fullScript,
                            subtitles: projectSubtitles,
                            original_worker_script: findOriginalWorkerScript({
                                ...payload,
                                project: payload.project,
                                scenes: normalizedScenes,
                                assets: Array.isArray(payload.assets) ? payload.assets : [],
                            }) || findStoredProjectScript({
                                ...payload,
                                project: payload.project,
                                scenes: normalizedScenes,
                                assets: Array.isArray(payload.assets) ? payload.assets : [],
                            }),
                        },
                    },
                    scenes: mergeAssetsIntoScenes(normalizedScenes, payload.assets || [], payload.project?.id),
                    assets: Array.isArray(payload.assets) ? payload.assets : [],
                }

                setSelectedProject(fullProjectPayload)
                rememberProjectState(fullProjectPayload)
                restorePersistedProjectMedia(fullProjectPayload, fetchHeaders).catch(() => {})
                return fullProjectPayload
            }
            throw new Error(payload.error || '작업 조회 실패')
        } catch (error: any) {
            const urlProjectId = readUrlProjectId()
            if (!isLatestOpen()) return null
            const canUseRememberedFallback = !urlProjectId || String(urlProjectId) !== String(requestedProjectId)
            if (canUseRememberedFallback) {
                const remembered = readRememberedProjectState(requestedProjectId)
                if (remembered?.project?.id && projectMatchesRequester(remembered, activeImpEmail || email || user?.email)) {
                    setSelectedProject(remembered)
                    setCustomScriptText(cleanScriptContextText(remembered.project.project_payload?.script || ''))
                    rememberProjectState(remembered)
                    restorePersistedProjectMedia(remembered, fetchHeaders).catch(() => {})
                    return remembered
                }
            }
            setMessage(error.message || '작업 상세 조회 실패')
        } finally {
            if (isLatestOpen()) setProjectLoading(false)
        }
        return null
    }

    const uploadAsset = async (
        scene: any,
        assetType: 'image' | 'video' | 'thumbnail',
        file: File | null
    ): Promise<'synced' | false> => {
        if (!file || !selectedProject) return false
        const requestScope = { ...mediaScopeRef.current }
        const isCurrent = () => isCurrentMediaScope(requestScope, mediaScopeRef.current)
        const uploadProjectId = selectedProject.project.id
        const sceneNum = scene?.scene_number || 1
        const lowerFileName = String(file.name || '').toLowerCase()
        const actualAssetType = file.type?.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(lowerFileName)
            ? 'video'
            : file.type?.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(lowerFileName)
                ? 'image'
                : assetType
        const revisionedMedia = selectedProject.project.project_payload?.strict_content_identity === true
        if (revisionedMedia && actualAssetType === 'video' && !isStdVideoPromptScene(sceneNum)) {
            setMessage(`씬 ${sceneNum}은 정지 이미지 구간입니다.`)
            return false
        }
        if (!revisionedMedia && isStdRequiredClipScene(sceneNum) && actualAssetType !== 'video') {
            setMessage(`씬 ${sceneNum}은 필수 영상 구간입니다. 영상 파일을 업로드하세요.`)
            return false
        }
        if (!revisionedMedia && !comicProject && !imageFirstProject && !isStdRequiredClipScene(sceneNum) && ['image', 'video'].includes(actualAssetType) && !(actualAssetType === 'video' && isStdVideoPromptScene(sceneNum))) {
            setMessage(`씬 ${sceneNum}의 미디어는 교체할 수 없습니다.`)
            return false
        }
        const key = `${sceneNum}-${actualAssetType}`
        const localAssetId = `local-asset-${Date.now()}`
        setUploadingKey(key)
        setMessage('')
        let objectUrl = ''
        try {
            objectUrl = URL.createObjectURL(file)
            setSelectedProject(prev => {
                if (!isCurrent() || !prev || prev.project.id !== uploadProjectId) return prev
                const newAsset = {
                    id: localAssetId,
                    project_id: uploadProjectId,
                    scene_number: sceneNum,
                    asset_type: actualAssetType,
                    file_name: file.name,
                    status: 'uploading',
                    metadata: { web_view_link: objectUrl }
                }
                return {
                    ...prev,
                    assets: [newAsset, ...prev.assets.filter(a => !(a.scene_number === sceneNum && a.asset_type === actualAssetType))]
                }
            })
            const mimeType = inferVisualMimeType(file, actualAssetType)
            let persistedAsset: any = null
            let postprocessWarning = ''
            const shouldUseDirectStorageUpload = ['image', 'video', 'thumbnail'].includes(actualAssetType)
                && file.size >= GCS_DIRECT_UPLOAD_THRESHOLD_BYTES

            if (shouldUseDirectStorageUpload) {
                setMessage(`파일 (${file.name}) 스토리지 업로드 준비 중...`)
                const initRes = await fetch('/api/std/projects/' + selectedProject.project.id + '/assets/init', {
                    method: 'POST',
                    headers: authedJsonHeaders,
                    body: JSON.stringify({
                        asset_type: actualAssetType,
                        mime_type: mimeType,
                        file_name: file.name,
                        file_size: file.size,
                        scene_number: sceneNum,
                    }),
                })
                const initPayload = await safeParseJson(initRes, 'Asset upload init failed')
                if (!initRes.ok || initPayload.success === false || !initPayload.storage_upload_url) {
                    throw new Error(initPayload.error || 'Asset upload init failed')
                }
                if (!isCurrent()) throw new Error('Upload context changed')

                setMessage(`파일 (${file.name}) 스토리지에 업로드 중...`)
                const storageRes = await fetch(initPayload.storage_upload_url, {
                    method: 'PUT',
                    headers: { 'Content-Type': mimeType },
                    body: file,
                })
                if (!storageRes.ok) {
                    const storageError = await storageRes.text().catch(() => '')
                    throw new Error(storageError || 'GCS asset upload failed')
                }
                if (!isCurrent()) throw new Error('Upload context changed')

                const completeRes = await fetch('/api/std/projects/' + selectedProject.project.id + '/assets/complete', {
                    method: 'POST',
                    headers: authedJsonHeaders,
                    body: JSON.stringify({
                        drive_file_id: null,
                        target_folder_id: '',
                        asset_type: actualAssetType,
                        mime_type: mimeType,
                        file_name: file.name,
                        file_size: file.size,
                        scene_number: sceneNum,
                        storage_provider: initPayload.storage_provider,
                        storage_bucket: initPayload.storage_bucket,
                        storage_path: initPayload.storage_path,
                        storage_public_url: initPayload.storage_public_url,
                    }),
                })
                const completePayload = await safeParseJson(completeRes, 'Asset upload complete failed')
                if (!completeRes.ok || completePayload.success === false || !completePayload.asset) {
                    throw new Error(completePayload.error || 'Asset upload complete failed')
                }
                persistedAsset = completePayload.asset
                postprocessWarning = String(completePayload.postprocess_warning || '')
            } else {
                const form = new FormData()
                form.set('file', file)
                form.set('asset_type', actualAssetType)
                form.set('mime_type', mimeType)
                form.set('file_name', file.name)
                form.set('file_size', String(file.size))
                form.set('scene_number', String(sceneNum))

                const uploadRes = await fetch('/api/std/projects/' + selectedProject.project.id + '/assets/upload', {
                    method: 'POST',
                    headers: authedUploadHeaders,
                    body: form,
                })
                const uploadPayload = await safeParseJson(uploadRes, 'Asset upload failed')
                if (!uploadRes.ok || uploadPayload.success === false || !uploadPayload.asset) {
                    if (uploadRes.status === 413) {
                        throw new Error('파일이 서버 업로드 제한보다 큽니다. 페이지를 새로고침한 뒤 다시 시도해주세요.')
                    }
                    throw new Error(uploadPayload.error || 'Asset upload failed')
                }
                persistedAsset = uploadPayload.asset
                postprocessWarning = String(uploadPayload.postprocess_warning || '')
            }
            if (!assetBelongsToProject(persistedAsset, uploadProjectId)) {
                throw new Error('업로드 결과의 프로젝트가 일치하지 않습니다.')
            }
            if (!isCurrent()) throw new Error('Upload context changed')
            const assetCacheKey = projectAssetCacheKey(uploadProjectId, persistedAsset)
            if (assetCacheKey && objectUrl) {
                projectMediaObjectUrlsRef.current[assetCacheKey] = objectUrl
            }

            setSelectedProject(prev => {
                if (!isCurrent() || !prev || prev.project.id !== uploadProjectId) return prev
                const persistedUrl = assetDisplayUrl(selectedProject.project.id, persistedAsset) || objectUrl
                const updatedScenes = prev.scenes.map(s => {
                    if (s.scene_number !== sceneNum) return s
                    return {
                        ...s,
                        image_url: actualAssetType === 'image' ? persistedUrl : s.image_url,
                        video_url: actualAssetType === 'video' ? persistedUrl : s.video_url,
                        asset_status: 'ready',
                    }
                })
                const updatedProject = {
                    ...prev,
                    scenes: updatedScenes,
                    assets: [
                        persistedAsset,
                        ...prev.assets.filter(a => !(a.scene_number === sceneNum && a.asset_type === actualAssetType)),
                    ],
                    project: {
                        ...prev.project,
                        status: prev.project.status === 'claimed' ? 'in_progress' : prev.project.status,
                        progress_payload: {
                            ...(prev.project.progress_payload || {}),
                            last_asset_uploaded_at: new Date().toISOString(),
                        },
                    },
                }
                rememberProjectState(updatedProject)
                return updatedProject
            })
            setProjects(prev => prev.map(p => p.id === selectedProject.project.id ? {
                ...p,
                status: p.status === 'claimed' ? 'in_progress' : p.status,
                updated_at: new Date().toISOString(),
            } as any : p))
            if (isCurrent() && actualAssetType === 'video' && comicSettingsForProject(selectedProject.project).mode === 'moving_comic') {
                try {
                    await persistVrewVoiceSubtitles(speechSubtitlesRef.current, {
                        strict: true,
                        renderSettings: {
                            ...(selectedProject.project.project_payload?.render_settings || {}),
                            comic: comicSettingsWithUploadedVideo(selectedProject.project, Number(sceneNum)),
                        },
                    })
                } catch {
                    if (isCurrent()) setMessage('영상 클립은 저장됐지만 영상 우선 설정을 저장하지 못했습니다. 자막 페이지의 페이지 편집에서 해당 씬을 영상 우선으로 선택하고 저장해 주세요.')
                    return 'synced'
                }
            }
            setMessage(postprocessWarning || `에셋 (${file.name}) 저장 완료! GCS API 보관본도 준비합니다.`)
            return 'synced'
        } catch (error: any) {
            if (objectUrl) {
                setSelectedProject(prev => {
                    if (!isCurrent() || !prev || prev.project.id !== uploadProjectId) return prev
                    const updatedScenes = prev.scenes.map(s => {
                        if (s.scene_number !== sceneNum) return s
                        const imageUrl = actualAssetType === 'image' && s.image_url === objectUrl ? null : s.image_url
                        const videoUrl = actualAssetType === 'video' && s.video_url === objectUrl ? null : s.video_url
                        return {
                            ...s,
                            image_url: imageUrl,
                            video_url: videoUrl,
                            asset_status: imageUrl || videoUrl ? 'ready' : 'missing',
                        }
                    })
                    const updatedProject = {
                        ...prev,
                        scenes: updatedScenes,
                        assets: prev.assets.filter(a => !(
                            String(a?.id || '').startsWith('local-asset-')
                            && Number(a?.scene_number) === Number(sceneNum)
                            && String(a?.asset_type || '').toLowerCase() === actualAssetType
                        )),
                    }
                    rememberProjectState(updatedProject)
                    return updatedProject
                })
                try {
                    URL.revokeObjectURL(objectUrl)
                } catch {}
            }
            if (isCurrent()) setMessage(error.message || '업로드 실패')
            return false
        } finally {
            if (isCurrent()) setUploadingKey('')
        }
    }

    useEffect(() => {
        setSceneImageReviews({})
        setSceneReviewUploading(null)
    }, [selectedProject?.project?.id])

    useEffect(() => {
        const projectId = selectedProject?.project?.id
        if (!projectId || currentNav !== 'subtitle_vrew' || !isWuxiaMovingtoon(selectedProject?.project)) {
            setSceneImageReviews({})
            return
        }
        let cancelled = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const poll = async () => {
            try {
                const response = await fetch(`/api/std/projects/${encodeURIComponent(projectId)}/scene-image-review`, { headers: authedUploadHeaders, cache: 'no-store' })
                const body = await response.json()
                if (!response.ok || !body.success) throw new Error('상태 조회 실패')
                const next: Record<number, any> = {}
                for (const row of body.reviews || []) if (!next[Number(row.scene_number)]) next[Number(row.scene_number)] = row
                if (!cancelled) setSceneImageReviews(next)
                if (!cancelled) timer = setTimeout(poll, Object.values(next).some((r: any) => ['queued', 'running'].includes(r.status)) ? 5000 : 30000)
            } catch {
                if (!cancelled) timer = setTimeout(poll, 30000)
            }
        }
        void poll()
        return () => { cancelled = true; if (timer) clearTimeout(timer) }
    }, [selectedProject?.project?.id, currentNav, authedUploadHeaders, sceneReviewTick])

    const sceneClipUploadControl = (scene:any, number:number, select:()=>void, silentDuration?:number) => {
        if(!selectedProject || !scene)return null
        const project=selectedProject.project,wuxia=isWuxiaMovingtoon(project)
        const states=sceneClipSources.get(number)||[]
        const eligible=wuxia ? states.length>0 : (project.project_payload?.strict_content_identity===true
            ? isStdVideoPromptScene(number) : comicProject || imageFirstProject || isStdVideoPromptScene(number))
        const editable=wuxia ? canEditWuxiaClip(project.status,Boolean(selectedProject.final_scene_delivery)) : canEditStdAsset(project,'video',number)
        const hasClip=wuxia ? states.some(s=>project.project_payload?.wuxia_state_clips?.[s.asset_id]) : Boolean(scene.video_url)
        const reason=!editable?'편집 가능한 프로젝트에서 클립을 변경할 수 있습니다.':!eligible?(wuxia?'이 씬에 연결할 수 있는 상태 원화가 없습니다.':'이 씬은 프로젝트의 정지 이미지 구간입니다.'):''
        return <button type="button" disabled={Boolean(reason)} title={reason||undefined} aria-label={`씬 ${number} 영상 클립 ${hasClip?'관리':'업로드'}`}
            className="mt-1 rounded border border-violet-500/40 px-2 py-1 text-[10px] font-bold text-violet-200 hover:bg-violet-500/10 disabled:opacity-40"
            onClick={event=>{event.stopPropagation();select();setSceneClipTarget({projectId:project.id,number,silentDuration})}}>
            {hasClip?'영상 클립 관리':'영상 클립 업로드'}
        </button>
    }

    const sceneImageUploadControl = (scene: any, number: number) => {
        if (!selectedProject || !isWuxiaMovingtoon(selectedProject.project)) return null
        const review = sceneImageReviews[number]
        const pending = ['queued', 'running'].includes(review?.status)
        const editable = Boolean(scene) && ['claimed', 'in_progress'].includes(selectedProject.project.status) && !selectedProject.project.submitted_at
        const send = async (file: File | null) => {
            if (!file || !editable || pending || sceneReviewUploading !== null) return
            if (file.size > 4 * 1024 * 1024) {
                setMessage('이미지는 4MB 이하의 PNG, JPG 또는 WebP 파일을 선택해 주세요.')
                return
            }
            const requestScope = { ...mediaScopeRef.current }
            const isCurrent = () => isCurrentMediaScope(requestScope, mediaScopeRef.current)
            setSceneReviewUploading(number)
            try {
                const form = new FormData()
                form.set('file', file)
                form.set('scene_number', String(number))
                const response = await fetch(`/api/std/projects/${encodeURIComponent(selectedProject.project.id)}/scene-image-review`, {
                    method: 'POST', headers: authedUploadHeaders, body: form,
                })
                const body = await response.json()
                if (!response.ok || !body.success) throw new Error(body.error || '이미지 검수 요청 실패')
                if (!isCurrent()) return
                setSceneImageReviews(previous => ({ ...previous, [number]: { ...body.review, scene_number: number } }))
                setSceneReviewTick(value => value + 1)
                setMessage(`씬 ${number} 이미지 검수를 요청했습니다. 기존 이미지는 검수 중 유지됩니다.`)
            } catch (error: any) {
                if (isCurrent()) setMessage(error?.message || '이미지 검수 요청 실패')
            } finally { if (isCurrent()) setSceneReviewUploading(null) }
        }
        return <div onClick={event => event.stopPropagation()} className="mt-1 text-[10px]">
            <label className={`inline-flex rounded border border-sky-500/40 px-2 py-1 font-bold ${!editable || pending || sceneReviewUploading !== null ? 'cursor-not-allowed text-gray-500' : 'cursor-pointer text-sky-300 hover:bg-sky-500/10'}`}>
                {sceneReviewUploading === number ? '업로드 중' : pending ? '검수 중' : '이미지 교체'}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label={`씬 ${number} 이미지 교체`}
                    disabled={!editable || pending || sceneReviewUploading !== null}
                    onChange={event => { const file = event.target.files?.[0] || null; event.target.value = ''; void send(file) }} />
            </label>
            {review?.status === 'completed' && <div className="mt-1 text-emerald-300">검수 완료 · 입모양·효과 재검토 <button type="button" className="underline" onClick={() => void openProject(selectedProject.project.id, undefined, undefined, true)}>저장 후 다시 열기</button></div>}
            {review?.error && <p className="mt-1 text-amber-300">{review.error}</p>}
        </div>
    }

    const splitTtsTextForBrowser = (value: string, maxChars = 4500) => {
        const cleaned = String(value || '')
            .replace(/\r\n/g, '\n')
            .replace(/[ \t]+/g, ' ')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
        if (!cleaned) return []

        const paragraphs = cleaned.split(/\n+/).map(part => part.trim()).filter(Boolean)
        const chunks: string[] = []
        let current = ''

        for (const paragraph of paragraphs) {
            if ((current + '\n' + paragraph).trim().length <= maxChars) {
                current = (current ? `${current}\n` : '') + paragraph
                continue
            }
            if (current) chunks.push(current)
            if (paragraph.length <= maxChars) {
                current = paragraph
                continue
            }
            const sentences = paragraph.split(/(?<=[.!?。！？…])\s+/).filter(Boolean)
            current = ''
            for (const sentence of sentences) {
                if ((current + ' ' + sentence).trim().length <= maxChars) {
                    current = (current ? `${current} ` : '') + sentence
                } else {
                    if (current) chunks.push(current)
                    if (sentence.length <= maxChars) {
                        current = sentence
                    } else {
                        for (let i = 0; i < sentence.length; i += maxChars) {
                            chunks.push(sentence.slice(i, i + maxChars))
                        }
                        current = ''
                    }
                }
            }
        }
        if (current) chunks.push(current)
        return chunks
    }

    const shouldUseBrowserElevenLabsFallback = (errorMessage: string) => {
        const lower = String(errorMessage || '').toLowerCase()
        return !(
            lower.includes('credit')
            || lower.includes('quota')
            || lower.includes('크레딧')
            || lower.includes('api key')
            || lower.includes('키가 없습니다')
            || lower.includes('voice_not_found')
            || lower.includes('성우')
            || lower.includes('access')
        )
    }

    const generateElevenLabsAudioInBrowser = async (
        text: string,
        narratorVoiceId: string,
        voiceMap: Record<string, string>,
        useMultiVoice: boolean,
        voiceSegments: Array<{ text: string; voice_id: string }> = []
    ) => {
        const requiredChars = encodeURIComponent(String(text.length))
        const keyRes = await fetch(`/api/std/tts-key?requiredChars=${requiredChars}`, { headers: authedJsonHeaders })
        const keyData = await safeParseJson(keyRes, 'ElevenLabs API 키 확인 실패')
        if (!keyRes.ok || !keyData.elevenlabs_key) {
            throw new Error(keyData.error || 'ElevenLabs API 키를 가져올 수 없습니다.')
        }

        const speed = Math.min(1.2, Math.max(0.7, Number(ttsSpeed) || 1))
        const stability = Number(elStability) || 0.7
        const style = Number(elStyle) || 0.45
        const rawSegments = voiceSegments.length > 0
            ? voiceSegments.map(segment => ({ speaker: '', text: segment.text, voice_id: segment.voice_id, is_dialogue: false }))
            : useMultiVoice && Object.keys(voiceMap).length > 0
            ? parseScriptToVoiceSegments(text).segments
            : [{ speaker: '나레이터', text, is_dialogue: false }]
        const segments = rawSegments.length ? rawSegments : [{ speaker: '나레이터', text, is_dialogue: false }]
        const totalChunks = segments.reduce((sum, seg) => sum + splitTtsTextForBrowser(seg.text).length, 0)
        if (!totalChunks) throw new Error('대본이 비어있습니다.')

        const buffers: ArrayBuffer[] = []
        let doneChunks = 0
        for (const seg of segments) {
            const targetVoiceId = (seg as any).voice_id || voiceMap[seg.speaker] || narratorVoiceId
            const chunks = splitTtsTextForBrowser(seg.text)
            for (const chunk of chunks) {
                doneChunks += 1
                setMessage(`서버 저장 실패로 브라우저 직접 TTS 생성 중... (${doneChunks}/${totalChunks})`)
                const elRes = await fetch(
                    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(targetVoiceId)}?output_format=mp3_44100_128`,
                    {
                        method: 'POST',
                        headers: {
                            'xi-api-key': keyData.elevenlabs_key,
                            'Content-Type': 'application/json',
                            Accept: 'audio/mpeg',
                        },
                        body: JSON.stringify({
                            text: chunk,
                            model_id: elevenLabsModel,
                            voice_settings: elevenLabsVoiceSettings(elevenLabsModel, { stability, similarityBoost: 0.75, style, speed }),
                        }),
                    }
                )
                if (!elRes.ok) {
                    const errText = await elRes.text().catch(() => '')
                    throw new Error(formatTtsErrorMessage(`ElevenLabs 직접 생성 오류 (${elRes.status}): ${errText.slice(0, 300)}`))
                }
                buffers.push(await elRes.arrayBuffer())
            }
        }

        const totalLength = buffers.reduce((sum, b) => sum + b.byteLength, 0)
        const combined = new Uint8Array(totalLength)
        let offset = 0
        for (const buf of buffers) {
            combined.set(new Uint8Array(buf), offset)
            offset += buf.byteLength
        }
        return new Blob([combined], { type: 'audio/mpeg' })
    }

    const handleThumbnailBgFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        if (!file) return
        if (!file.type.startsWith('image/')) {
            alert('썸네일 배경으로 사용할 이미지 파일만 업로드할 수 있습니다.')
            event.target.value = ''
            return
        }
        const objectUrl = URL.createObjectURL(file)
        setThumbBgUrl(objectUrl)
        setThumbBgUploadFile(file)
        setMessage('썸네일 배경 이미지 (' + file.name + ')가 적용되었습니다.')
        event.target.value = ''
    }

    const uploadThumbnailBgToDrive = async (file: File, updateEditorPreview = true, backgroundOnly = false) => {
        if (!selectedProject?.project?.id) return
        const requestScope = { ...mediaScopeRef.current }
        const assertCurrent = () => {
            if (requestScope.projectId !== selectedProject.project.id || !isCurrentMediaScope(requestScope, mediaScopeRef.current)) throw new Error('프로젝트가 변경되어 썸네일 저장을 중단했습니다.')
        }
        assertCurrent()
        setUploadingKey('thumbnail-upload')
        setMessage('썸네일 이미지를 업로드하는 중...')
        try {
            const mimeType = inferVisualMimeType(file, 'thumbnail')
            const initRes = await fetch('/api/std/projects/' + selectedProject.project.id + '/assets/init', {
                method: 'POST',
                headers: authedJsonHeaders,
                body: JSON.stringify({
                    asset_type: backgroundOnly ? 'original' : 'thumbnail',
                    mime_type: mimeType,
                    file_name: file.name,
                    file_size: file.size,
                }),
            })
            const initPayload = await safeParseJson(initRes, '썸네일 업로드 준비 실패')
            assertCurrent()
            if (!initRes.ok || initPayload.success === false || !initPayload.storage_upload_url) {
                throw new Error(initPayload.error || '썸네일 업로드 준비 실패')
            }

            setMessage('썸네일 이미지를 GCS에 업로드하는 중...')
            const storageRes = await fetch(initPayload.storage_upload_url, {
                method: 'PUT',
                headers: { 'Content-Type': mimeType },
                body: file,
            })
            if (!storageRes.ok) {
                const storageError = await storageRes.text().catch(() => '')
                throw new Error(storageError || `썸네일 Storage 업로드 실패 (${storageRes.status})`)
            }
            assertCurrent()

            const completeRes = await fetch('/api/std/projects/' + selectedProject.project.id + '/assets/complete', {
                method: 'POST',
                headers: authedJsonHeaders,
                body: JSON.stringify({
                    drive_file_id: null,
                    target_folder_id: '',
                    asset_type: backgroundOnly ? 'original' : 'thumbnail',
                    mime_type: mimeType,
                    file_name: file.name,
                    file_size: file.size,
                    storage_bucket: initPayload.storage_bucket,
                    storage_path: initPayload.storage_path,
                    storage_public_url: initPayload.storage_public_url,
                }),
            })
            const completePayload = await safeParseJson(completeRes, '썸네일 업로드 완료 처리 실패')
            assertCurrent()
            if (!completeRes.ok || completePayload.success === false || !completePayload.asset) {
                throw new Error(completePayload.error || '썸네일 업로드 완료 처리 실패')
            }

            const persistedThumbnailUrl = assetDisplayUrl(selectedProject.project.id, completePayload.asset) || ''
            if (backgroundOnly) {
                setSelectedProject(prev => prev && prev.project.id === requestScope.projectId ? { ...prev, assets: [completePayload.asset, ...prev.assets] } : prev)
                return persistedThumbnailUrl
            }
            setSelectedProject(prev => {
                if (!prev || prev.project.id !== requestScope.projectId) return prev
                const updated = {
                    ...prev,
                    assets: [completePayload.asset, ...prev.assets.filter(a => a.asset_type !== 'thumbnail')],
                }
                rememberProjectState(updated)
                return updated
            })
            // Never put a flattened final back underneath editable text layers.
            setThumbBgUploadFile(null)
            setMessage('썸네일 이미지가 GCS API 저장소에 저장되었습니다.')
            return persistedThumbnailUrl
        } finally {
            setUploadingKey('')
        }
    }

    const createFinalThumbnailFile = async () => renderThumbnailFile(
        thumbBgUrl, normalizeThumbTextLayers(thumbTextLayers),
        isSameOriginApiAudioUrl(thumbBgUrl) ? authedJsonHeaders : undefined,
    )

    const markThumbnailConfirmed = async (thumbnailUrlOverride?: string, editorBgUrlOverride?: string) => {
        if (!selectedProject?.project?.id) return
        const requestScope = { ...mediaScopeRef.current }
        const confirmedAt = new Date().toISOString()
        const savedThumbnailUrl = persistentThumbnailUrl(thumbnailUrlOverride)
        const editorBgUrl = persistentThumbnailUrl(editorBgUrlOverride, thumbBgUrl)
        if (!savedThumbnailUrl || !editorBgUrl) throw new Error('썸네일과 편집 배경을 먼저 영구 저장해야 합니다.')
        const thumbnailDesign = {
            contract: THUMBNAIL_CONTRACT,
            coordinate_width: 480,
            render_status: 'completed',
            title: thumbTitle,
            layout: thumbLayout,
            style: thumbStyle,
            step: thumbStep,
            bg_url: editorBgUrl,
            editor_bg_url: editorBgUrl,
            thumbnail_url: savedThumbnailUrl,
            text_layers: normalizeThumbTextLayers(thumbTextLayers),
            saved_at: confirmedAt,
        }
        const progressPatch = {
            thumbnail_completed: true,
            thumbnail_render_status: 'completed',
            thumbnail_url: savedThumbnailUrl,
            thumbnail_confirmed_at: confirmedAt,
        }
        const projectPayloadPatch = {
            thumbnail_bg_url: editorBgUrl,
            thumbnail_url: savedThumbnailUrl,
            thumbnail_design: thumbnailDesign,
        }

        const res = await fetch('/api/std/projects/' + selectedProject.project.id, {
            method: 'PATCH', headers: authedJsonHeaders,
            body: JSON.stringify({ progress_payload: progressPatch, project_payload: projectPayloadPatch }),
        })
        const payload = await safeParseJson(res, '썸네일 완료 상태 저장 실패')
        if (!res.ok || payload.success === false) throw new Error(payload.error || '썸네일 완료 상태 저장 실패')
        if (!isCurrentMediaScope(requestScope, mediaScopeRef.current)) throw new Error('프로젝트가 변경되었습니다. 원래 프로젝트에만 저장했습니다.')
        setThumbBgUrl(editorBgUrl)

        setSelectedProject(prev => {
            if (!prev || prev.project.id !== requestScope.projectId) return prev
            const updated = {
                ...prev,
                project: {
                    ...prev.project,
                    progress_payload: {
                        ...(prev.project.progress_payload || {}),
                        ...progressPatch,
                    },
                    project_payload: {
                        ...(prev.project.project_payload || {}),
                        ...projectPayloadPatch,
                    },
                },
            }
            rememberProjectState(updated)
            return updated
        })

    }

    const handleBulkImageUpload = async (files: FileList | null) => {
        if (!files || !files.length || !selectedProject) return
        setMessage(`${files.length}개 파일 일괄 등록 중...`)
        let syncedCount = 0
        for (const [index, file] of Array.from(files).entries()) {
            const sceneIndex = index < selectedProject.scenes.length ? index : selectedProject.scenes.length - 1
            const targetScene = selectedProject.scenes[sceneIndex]
            const isVideo = file.type.startsWith('video') || file.name.endsWith('.mp4') || file.name.endsWith('.mov')
            const result = await uploadAsset(targetScene, isVideo ? 'video' : 'image', file)
            if (result === 'synced') syncedCount += 1
        }
        const failedCount = files.length - syncedCount
        setMessage(syncedCount === files.length
            ? `${files.length}개 에셋 GCS API 일괄 등록 완료!`
            : `GCS API 저장 ${syncedCount}개, 실패 ${failedCount}개입니다.`
        )
    }

    const handleSaveVisibleMediaToDrive = async () => {
        if (!selectedProject?.project?.id) return
        const activeVisualAssets = new Set(
            (selectedProject.assets || [])
                .filter((asset: any) =>
                    ['uploaded', 'assigned'].includes(String(asset?.status || ''))
                    && ['image', 'video'].includes(String(asset?.asset_type || '').toLowerCase())
                    && String(asset?.drive_file_id || '').trim()
                    && Number.isFinite(Number(asset?.scene_number))
                )
                .map((asset: any) => `${Number(asset.scene_number)}:${String(asset.asset_type).toLowerCase()}`)
        )
        const canReadBrowserUrl = (url: string) => {
            const value = String(url || '').trim()
            return value.startsWith('blob:') || value.startsWith('data:')
        }
        const extensionForMime = (mime: string, assetType: 'image' | 'video') => {
            const lower = mime.toLowerCase()
            if (lower.includes('png')) return 'png'
            if (lower.includes('webp')) return 'webp'
            if (lower.includes('gif')) return 'gif'
            if (lower.includes('quicktime')) return 'mov'
            if (lower.includes('webm')) return 'webm'
            if (lower.includes('mp4')) return 'mp4'
            return assetType === 'video' ? 'mp4' : 'jpg'
        }
        const candidates = (selectedProject.scenes || []).flatMap((scene: any) => {
            const sceneNumber = Number(scene?.scene_number)
            if (!Number.isFinite(sceneNumber)) return []
            const items: Array<{ scene: any; assetType: 'image' | 'video'; url: string }> = []
            const videoUrl = String(scene?.video_url || '').trim()
            const imageUrl = String(scene?.image_url || '').trim()
            if (videoUrl && canReadBrowserUrl(videoUrl) && !activeVisualAssets.has(`${sceneNumber}:video`)) {
                items.push({ scene, assetType: 'video', url: videoUrl })
            }
            if (!isStdRequiredVideoScene(sceneNumber) && imageUrl && canReadBrowserUrl(imageUrl) && !activeVisualAssets.has(`${sceneNumber}:image`)) {
                items.push({ scene, assetType: 'image', url: imageUrl })
            }
            return items
        })
        if (candidates.length === 0) {
            alert('현재 화면에서 GCS API로 다시 저장할 수 있는 임시 이미지/영상이 없습니다. 이미 저장되었거나, 임시 blob이 만료된 상태입니다.')
            return
        }
        if (!confirm(`현재 브라우저가 아직 읽을 수 있는 임시 이미지/영상 ${candidates.length}개를 GCS API 저장소에 저장합니다. 진행할까요?`)) return

        setUploadingKey('drive-resync')
        setMessage(`임시 미디어 ${candidates.length}개 GCS API 저장 중...`)
        let syncedCount = 0
        let failedCount = 0
        try {
            for (const item of candidates) {
                try {
                    const response = await fetch(item.url)
                    if (!response.ok) throw new Error(`임시 파일 읽기 실패 (${response.status})`)
                    const blob = await response.blob()
                    if (!blob.size) throw new Error('임시 파일이 비어 있습니다.')
                    const mimeType = blob.type || (item.assetType === 'video' ? 'video/mp4' : 'image/jpeg')
                    const sceneNumber = Number(item.scene?.scene_number || 0)
                    const file = new File(
                        [blob],
                        `scene_${String(sceneNumber).padStart(4, '0')}_${item.assetType}.${extensionForMime(mimeType, item.assetType)}`,
                        { type: mimeType }
                    )
                    const result = await uploadAsset(item.scene, item.assetType, file)
                    if (result === 'synced') syncedCount += 1
                    else failedCount += 1
                } catch {
                    failedCount += 1
                }
            }
            setMessage(
                failedCount === 0
                    ? `임시 미디어 ${syncedCount}개를 GCS API 저장소에 저장했습니다.`
                    : `GCS API 저장 ${syncedCount}개, 실패 ${failedCount}개입니다. 실패한 항목은 원본 파일 재업로드가 필요합니다.`
            )
        } finally {
            setUploadingKey('')
        }
    }

    const submitProject = async (projectId?: string) => {
        const targetId = String(projectId || selectedProject?.project?.id || '')
        if (!targetId || submittingProjectRef.current || submittingProjectId) return
        const copy = submissionNoticeCopy(currentLocale)
        // Keep confirmation in the click event, before any asynchronous work.
        if (!confirm(copy.submitConfirm)) return
        const requestScope = { ...mediaScopeRef.current }
        const isSameSession = () => requestScope.session === mediaScopeRef.current.session
        const isSelected = targetId === String(selectedProject?.project?.id || '')
        const title = (isSelected ? selectedProject?.project?.title : projects.find((p: any) => String(p.id) === targetId)?.title) || copy.project
        const report = (phase: SubmissionNotice['phase'], detail: string) => {
            if (isSameSession()) setRenderSubmissionNotice({ projectId: targetId, title, phase, detail })
        }
        // A ref blocks rapid repeated clicks before React has rendered the busy state.
        submittingProjectRef.current = targetId
        setSubmittingProjectId(targetId)
        setLoading(true)
        report('running', isSelected ? copy.saving : copy.preparing)
        let postStarted = false
        try {
            if (isSelected) {
                if (subtitleTextSaveTimerRef.current || subtitleStyleSaveTimerRef.current || ['dirty', 'saving', 'error'].includes(subtitleSaveState)) {
                    if (await handleSaveSubtitles(false) === false) throw new Error(copy.subtitleSaveFailed)
                }
                if (!isSameSession()) return
                if (!isCurrentMediaScope(requestScope, mediaScopeRef.current)) throw new Error(copy.projectChanged)
                if (!(await ensureScriptSyncedBeforeAction())) throw new Error(copy.scriptSaveFailed)
                if (!isSameSession()) return
                if (!isCurrentMediaScope(requestScope, mediaScopeRef.current)) throw new Error(copy.projectChanged)
            }
            report('running', copy.preparing)
            postStarted = true
            // The server validates the persisted project. Opening the full editor first
            // adds a slow, fallible request and can discard the submit click entirely.
            const res = await fetch(`/api/std/projects/${targetId}/submit`, {
                method: 'POST',
                headers: authedJsonHeaders,
                signal: AbortSignal.timeout(180000),
            })
            const payload = await safeParseJson(res, copy.error)
            if (!res.ok || payload.success !== true) {
                throw Object.assign(new Error(payload.error || copy.error), {
                    needsPreparation: res.status === 409 || res.status === 422,
                    missingScenes: Array.isArray(payload.missing_scene_numbers) ? payload.missing_scene_numbers.map(Number).filter(Number.isFinite) : [],
                })
            }
            if (!isSameSession()) return
            if (payload.postprocess_pending) {
                report('pending', copy.postprocessPending)
                setMessage(copy.postprocessPending)
                if (payload.motion_automation) {
                    const freeze = (p: any) => ({ ...p, submitted_at: payload.submitted_at || p.submitted_at || new Date().toISOString(), status: 'review_requested' })
                    setProjects(prev => prev.map(p => String(p.id) === targetId ? freeze(p) : p))
                    setSelectedProject(prev => prev?.project?.id === targetId ? { ...prev, project: freeze(prev.project) } : prev)
                }
                return
            }
            const accepted = payload.already_submitted ? copy.alreadySubmitted
                : payload.shared_submission ? copy.sharedSubmitted
                : copy.accepted(payload.render_version || 1)
            notifyRenderAccepted(targetId, title, accepted)
            const submittedAt = payload.submitted_at || new Date().toISOString()
            const markSubmitted = (project: any) => ({ ...project, submitted_at: submittedAt, status: 'review_requested',
                progress_payload: { ...project.progress_payload, latest_render_version: payload.render_version || project.progress_payload?.latest_render_version,
                    remote_render_queue_id: payload.render_queue?.id || project.progress_payload?.remote_render_queue_id } })
            setProjects(prev => prev.map(p => String(p.id) === targetId ? markSubmitted(p) : p))
            setSelectedProject(prev => prev?.project?.id === targetId ? { ...prev, project: markSubmitted(prev.project) } : prev)
            // Refresh only the list; reopening the editor here can overwrite ongoing edits.
            try {
                const listRes = await fetch('/api/std/projects', { headers: authedJsonHeaders, signal: AbortSignal.timeout(15000) })
                const list = await safeParseJson(listRes, copy.refreshFailed)
                if (!listRes.ok || !Array.isArray(list.projects)) throw new Error(copy.refreshFailed)
                if (isSameSession()) setProjects(list.projects)
            } catch {
                report('warning', `${accepted} ${copy.refreshFailed}`)
            }
        } catch (error: any) {
            const timedOut = ['TimeoutError', 'AbortError'].includes(String(error?.name || ''))
            console.warn('[project submit]', error?.message)
            if (postStarted && timedOut && isSameSession()) {
                try {
                    // The POST may have committed just before its response was lost.
                    // Confirm an active job without sending a second submission.
                    const statusRes = await fetch(`/api/std/projects/${targetId}/submit`, {
                        headers: authedJsonHeaders, signal: AbortSignal.timeout(15000),
                    })
                    const status = await safeParseJson(statusRes, copy.error)
                    const before = (isSelected ? selectedProject?.project : projects.find((p: any) => String(p.id) === targetId))?.submitted_at
                    if (!isSameSession()) return
                    if (statusRes.ok && status.success === true && status.accepted === true
                        && status.submitted_at && (!before || before !== status.submitted_at)) {
                        const freeze = (p: any) => ({ ...p, submitted_at: status.submitted_at, status: 'review_requested' })
                        setProjects(prev => prev.map(p => String(p.id) === targetId ? freeze(p) : p))
                        setSelectedProject(prev => prev?.project?.id === targetId ? { ...prev, project: freeze(prev.project) } : prev)
                        report('pending', copy.postprocessPending)
                        setMessage(copy.postprocessPending)
                        return
                    }
                } catch {
                    // A missing or failed receipt lookup remains uncertain; never retry POST here.
                }
            }
            const knownLocalMessage = [copy.error, copy.subtitleSaveFailed, copy.scriptSaveFailed, copy.projectChanged].includes(error?.message)
            const detail = knownLocalMessage ? error.message : localizeStdActionError(error, currentLocale, 'submit')
            const missing = error?.missingScenes?.length ? ` ${copy.missingScenes(error.missingScenes)}` : ''
            report((postStarted && timedOut) || error?.needsPreparation ? 'warning' : 'error', timedOut ? (postStarted ? copy.timeout : copy.subtitleSaveFailed) : detail + missing)
        } finally {
            if (submittingProjectRef.current === targetId) {
                submittingProjectRef.current = ''
                setSubmittingProjectId('')
                setLoading(false)
            }
        }
    }

    const handleStartRender = async () => {
        await submitProject()
    }

    const reopenProjectForRerender = async (projectId: string) => {
        if (!projectId || loading || submittingProjectRef.current) return
        const copy = submissionNoticeCopy(currentLocale)
        if (!confirm(copy.rerenderConfirm)) return
        setLoading(true)
        submittingProjectRef.current = projectId
        setSubmittingProjectId(projectId)
        setRenderSubmissionNotice({ projectId, title: projects.find((p: any) => String(p.id) === projectId)?.title || '', phase: 'running', detail: submissionNoticeCopy(currentLocale).preparing })
        setMessage(copy.preparing)
        try {
            if (selectedProject?.project?.id === projectId) await handleSaveSubtitles(false)
            const res = await fetch(`/api/std/projects/${projectId}/reopen`, {
                method: 'POST',
                headers: authedJsonHeaders,
            })
            const payload = await safeParseJson(res, copy.error)
            if (res.status === 409 && payload.success === false) {
                const detail = localizeStdActionError(new Error(payload.error || copy.error), currentLocale, 'submit')
                setRenderSubmissionNotice({ projectId, title: projects.find((p: any) => String(p.id) === projectId)?.title || '', phase: 'warning', detail })
                setMessage(detail)
                return
            }
            if (!res.ok || payload.success === false) throw new Error(payload.error || copy.error)
            if (payload.postprocess_pending) {
                setProjects(prev => prev.map(p => String(p.id) === projectId ? { ...p, render_pending: true } : p))
                setRenderSubmissionNotice({ projectId, title: projects.find((p: any) => String(p.id) === projectId)?.title || copy.project, phase: 'pending', detail: copy.postprocessPending })
                setMessage(copy.postprocessPending)
                return
            }
            await loadStdData(token, { showLoading: false })
            const rerenderMessage = copy.accepted(payload.next_render_version || 1)
            setMessage(rerenderMessage)
            const projectTitle = projects.find((p: any) => String(p.id) === projectId)?.title || selectedProject?.project?.title || copy.project
            notifyRenderAccepted(projectId, projectTitle, rerenderMessage)
        } catch (error: any) {
            console.warn('[project resubmit]', error?.message)
            const errorMessage = error?.message === copy.error ? copy.error : localizeStdActionError(error, currentLocale, 'submit')
            setRenderSubmissionNotice({ projectId, title: projects.find((p: any) => String(p.id) === projectId)?.title || '', phase: 'error', detail: errorMessage })
            setMessage(`❌ ${errorMessage}`)
            alert(errorMessage)
        } finally {
            submittingProjectRef.current = ''
            setLoading(false)
            setSubmittingProjectId('')
        }
    }

    const generateTts = async (skipScriptSync: boolean = false, originScope = { ...mediaScopeRef.current }) => {
        if (!selectedProject) return false
        const requestScope = { ...originScope, projectId: selectedProject.project.id }
        const isCurrent = () => isCurrentMediaScope(requestScope, mediaScopeRef.current)
        const copy = ttsNoticeCopy(currentLocale)
        const noticeProject = { projectId: selectedProject.project.id, projectTitle: getProjectSyncedTitle(selectedProject) || selectedProject.project.title || '' }
        const reportTts = (phase: TtsNotice['phase'], detail: string) => {
            if (requestScope.session === mediaScopeRef.current.session) setTtsNotice({ ...noticeProject, phase, detail })
        }
        const setTtsAudio = (url: string) => {
            if (isCurrent()) setAudioResultUrl(url)
            else if (url.startsWith('blob:')) URL.revokeObjectURL(url)
        }
        const reportSavedTts = (asset: any, reuse?: { reused?: number; generated?: number }, warnings: string[] = []) => {
            const saved = asset?.id && assetBelongsToProject(asset, noticeProject.projectId)
            const detail = saved
                ? `${copy.saved}${reuse ? ` ${copy.counts(reuse.reused || 0, reuse.generated || 0)}` : ''}${warnings.length ? ` ${warnings.join(' ')}` : ''}`
                : copy.unsaved
            reportTts(saved && !warnings.length ? 'success' : 'warning', detail)
            if (requestScope.session === mediaScopeRef.current.session) setMessage(detail)
        }
        reportTts('running', copy.preparing)
        setGeneratingTts(true)
        setMessage('')
        if (!skipScriptSync && !(await ensureScriptSyncedBeforeAction())) {
            reportTts('error', copy.sync)
            setGeneratingTts(false)
            return false
        }
        const voiceObj = allVoices.find(v => v.id === selectedVoice) || STD_DEFAULT_VOICE
        const ttsProvider = subtitleVoiceSegments().some(segment => isVoiceStudioVoice(segment.voice_id)) ? 'voice_studio' : selectedVoice.startsWith('google_') ? 'google_free' : 'elevenlabs'
        const ttsText = customScriptText || selectedProject.project.project_payload?.script || ''
        if (!ttsText.trim()) {
            setMessage(copy.empty)
            reportTts('error', copy.empty)
            setGeneratingTts(false)
            return false
        }

        try {
            let audioUrl = ''
            let persistedAudioAsset: any = null
            let ttsWarning = ''
            const rememberPersistedAudioAsset = (asset: any) => {
                if (!assetBelongsToProject(asset, noticeProject.projectId) || !isCurrent()) return
                setSelectedProject(prev => {
                    if (!prev || prev.project.id !== noticeProject.projectId || !isCurrent()) return prev
                    const updated = {
                        ...prev,
                        assets: [
                            asset,
                            ...prev.assets.filter(a => a.asset_type !== 'audio'),
                        ],
                        project: {
                            ...prev.project,
                            progress_payload: {
                                ...(prev.project.progress_payload || {}),
                                has_tts_audio: true,
                                tts_asset_id: asset.id,
                                tts_drive_file_id: asset.drive_file_id,
                            },
                        },
                    }
                    rememberProjectState(updated)
                    return updated
                })
            }

            const voiceSegments = subtitleVoiceSegments()
            const hasSubtitleVoiceOverrides = voiceSegments.some(segment => segment.voice_id !== selectedVoice)
            const useSubtitleVoiceSegments = currentNav === 'subtitle_vrew' && voiceSegments.length > 0
                ? true
                : hasSubtitleVoiceOverrides || voiceSegments.some(segment => segment.performance)

            if (ttsProvider === 'google_free' && !useSubtitleVoiceSegments) {
                setMessage(copy.preparing)
                // 180자 단위로 문장 분할
                const cleanText = ttsText.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
                const rawSentences = cleanText.split(/(?<=[.!?。！？\n])\s+/).filter(Boolean)
                const chunks: string[] = []
                let currChunk = ''
                for (const s of rawSentences) {
                    if ((currChunk + ' ' + s).trim().length <= 180) {
                        currChunk = (currChunk ? `${currChunk} ` : '') + s
                    } else {
                        if (currChunk) chunks.push(currChunk)
                        if (s.length <= 180) {
                            currChunk = s
                        } else {
                            for (let i = 0; i < s.length; i += 180) {
                                chunks.push(s.slice(i, i + 180))
                            }
                            currChunk = ''
                        }
                    }
                }
                if (currChunk) chunks.push(currChunk)
                if (!chunks.length) throw new Error('대본이 비어있습니다.')

                // 6개씩 배치(Batch)로 병렬 처리하여 대용량 대본도 수 초 내에 고속 완료
                const batchSize = 6
                const batches: string[][] = []
                for (let i = 0; i < chunks.length; i += batchSize) {
                    batches.push(chunks.slice(i, i + batchSize))
                }

                const buffers: ArrayBuffer[] = []
                for (let bIdx = 0; bIdx < batches.length; bIdx++) {
                    const batch = batches[bIdx]
                    const currentPercent = Math.round(((bIdx + 1) / batches.length) * 100)
                    setMessage(copy.progress(bIdx + 1, batches.length))

                    const res = await fetch('/api/std/tts-proxy', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            chunks: batch,
                            lang: 'ko',
                        }),
                    })
                    if (!res.ok) {
                        const errPayload = await safeParseJson(res, 'Google 무료 TTS 생성 오류')
                        const detail = errPayload?.error || errPayload?.raw || `${res.status} ${res.statusText}`
                        throw new Error(`Google 무료 TTS 생성 오류: ${String(detail).slice(0, 300)}`)
                    }
                    buffers.push(await res.arrayBuffer())
                }

                const totalLength = buffers.reduce((sum, b) => sum + b.byteLength, 0)
                const combined = new Uint8Array(totalLength)
                let offset = 0
                for (const buf of buffers) {
                    combined.set(new Uint8Array(buf), offset)
                    offset += buf.byteLength
                }
                const blob = new Blob([combined], { type: 'audio/mpeg' })
                audioUrl = URL.createObjectURL(blob)
                const persistRes = await fetch(`/api/std/projects/${selectedProject.project.id}/tts/generate`, {
                    method: 'POST',
                    headers: authedJsonHeaders,
                    body: JSON.stringify({
                        provider: 'google_free',
                        voice_id: selectedVoice,
                        text: ttsText,
                        multi_voice: false,
                        voice_map: {},
                    }),
                })
                const persistPayload = await safeParseJson(persistRes, 'TTS persistence failed')
                if (persistRes.ok && persistPayload?.audio_url) {
                    persistedAudioAsset = persistPayload.asset || null
                    const persistedAudioRes = await fetch(persistPayload.audio_url, { headers: authedJsonHeaders })
                    if (persistedAudioRes.ok) {
                        const audioBlob = await persistedAudioRes.blob()
                        audioUrl = URL.createObjectURL(audioBlob)
                    }
                } else if (!persistRes.ok) {
                    console.warn('[STD TTS] Google free audio was generated, but server persistence failed:', persistPayload)
                    ttsWarning = ` 서버 저장 실패: ${String(persistPayload?.error || persistPayload?.raw || persistRes.status).slice(0, 160)}`
                }
            } else {
                const finalVoiceMap: Record<string, string> = {}
                if (multiVoice) {
                    for (const char of detectedCharacters) {
                        finalVoiceMap[char] = characterVoices[char] || selectedVoice
                    }
                }

                setMessage(copy.preparing)

                const requestBody = {
                    provider: voiceSegments.some(segment => isVoiceStudioVoice(segment.voice_id)) ? 'voice_studio' : 'elevenlabs',
                    voice_id: selectedVoice,
                    model_id: elevenLabsModel,
                    preserve_existing_audio: preserveExistingAudio,
                    speed: Number(ttsSpeed),
                    stability: Number(elStability),
                    style: Number(elStyle),
                    text: ttsText,
                    multi_voice: useSubtitleVoiceSegments ? false : multiVoice,
                    voice_map: finalVoiceMap,
                    voice_segments: useSubtitleVoiceSegments ? voiceSegments : [],
                }
                if (useSubtitleVoiceSegments) {
                    const response = await fetch(`/api/std/projects/${selectedProject.project.id}/tts/jobs`, {
                        method: 'POST', headers: authedJsonHeaders, body: JSON.stringify(requestBody),
                    })
                    const result = await safeParseJson(response, 'TTS 작업 등록 실패')
                    if (!response.ok || !result?.job) throw new Error(result?.error || 'TTS 작업 등록 실패')
                    setBackgroundTtsActive(true)
                    setTtsJobRefreshKey(key => key + 1)
                    setTtsNotice({ ...noticeProject, phase: 'running', background: true, detail: copy.progress(result.job.ready, result.job.total) })
                    return false // Finalization and completion flags are owned by the server job.
                }
                const { res, payload } = await generateNarrationInBatches(requestBody, async batchBody => {
                    const response = await fetch(`/api/std/projects/${selectedProject.project.id}/tts/generate`, {
                        method: 'POST',
                        headers: authedJsonHeaders,
                        body: JSON.stringify(batchBody),
                    })
                    return { res: response, payload: await safeParseJson(response, 'TTS generation failed') }
                }, (ready, total) => {
                    reportTts('running', ready === total ? copy.assembling : copy.progress(ready, total))
                    setMessage(ready === total ? copy.assembling : copy.progress(ready, total))
                })
                if (!res.ok || payload?.success === false) {
                    const detail = payload?.error || payload?.detail || payload?.raw || `${res.status} ${res.statusText}`
                    const stage = payload?.stage ? ` (${payload.stage})` : ''
                    const serverErrorMessage = `TTS generation failed${stage}: ${String(detail).slice(0, 600)}`
                    if (useSubtitleVoiceSegments || voiceSegments.some(segment => isVoiceStudioVoice(segment.voice_id)) || !shouldUseBrowserElevenLabsFallback(serverErrorMessage)) {
                        throw new Error(serverErrorMessage)
                    }

                    console.warn('[STD TTS] server generation failed; trying browser ElevenLabs fallback:', payload)
                    const fallbackBlob = await generateElevenLabsAudioInBrowser(ttsText, selectedVoice, finalVoiceMap, multiVoice, useSubtitleVoiceSegments ? voiceSegments : [])
                    audioUrl = URL.createObjectURL(fallbackBlob)
                    setTtsAudio(audioUrl)
                    reportTts('warning', copy.unsaved)
                    setMessage(copy.unsaved)
                    return false
                }
                persistedAudioAsset = payload.asset || null

                // The server has already saved the recording and its subtitle timeline.
                // Register it before any optional browser playback request can fail.
                const saved = persistedAudioAsset?.id && assetBelongsToProject(persistedAudioAsset, noticeProject.projectId)
                const warnings: string[] = []
                rememberPersistedAudioAsset(persistedAudioAsset)
                if (isCurrent() && persistedAudioAsset?.metadata?.subtitle_timeline?.length) {
                    const synced = applyRecordedSubtitleTiming(speechSubtitlesRef.current, persistedAudioAsset.metadata.subtitle_timeline)
                    speechSubtitlesRef.current = synced
                    setLocalSubtitles(synced)
                    try {
                        await persistVrewVoiceSubtitles(synced, { strict: true })
                    } catch (error) {
                        if (!saved) throw error
                        console.warn('[STD TTS] subtitle timing refresh failed:', error)
                        warnings.push(copy.timingSaveFailed)
                    }
                }
                try {
                    const generatedAudioUrl = payload.audio_url || payload.download_url
                    if (!generatedAudioUrl) throw new Error('No playable audio URL was returned')
                    const audioBlob = await loadSavedTtsAudio(generatedAudioUrl, authedJsonHeaders, fetch)
                    audioUrl = URL.createObjectURL(audioBlob)
                    setTtsAudio(audioUrl)
                } catch (error) {
                    if (!saved) throw error
                    console.warn('[STD TTS] saved audio preview unavailable:', error)
                    setTtsAudio('')
                    warnings.push(copy.playbackFailed)
                }
                reportSavedTts(persistedAudioAsset, payload.segment_reuse, warnings)
                if (payload.warning) console.warn('[STD TTS] generation warning:', payload.warning)
                return Boolean(saved)
                /*
                // ElevenLabs TTS: 클라이언트에서 직접 API 호출 (Vercel 타임아웃 우회)
                setMessage('🔑 API 키 확인 중...')
                const keyRes = await fetch('/api/std/tts-key', { headers: authedJsonHeaders })
                const keyData = await keyRes.json().catch(() => ({}))
                if (!keyRes.ok || !keyData.elevenlabs_key) {
                    throw new Error('ElevenLabs API 키를 가져올 수 없습니다.')
                }
                const elevenLabsKey = keyData.elevenlabs_key

                // 텍스트를 4500자씩 분할
                const MAX_CHARS = 4500
                const cleanText = ttsText.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
                const paragraphs = cleanText.split(/\n+/).map((p: string) => p.trim()).filter(Boolean)
                const chunks: string[] = []
                let current = ''
                for (const para of paragraphs) {
                    if ((current + '\n' + para).trim().length <= MAX_CHARS) {
                        current = (current ? `${current}\n` : '') + para
                    } else {
                        if (current) chunks.push(current)
                        current = para.length <= MAX_CHARS ? para : (() => { chunks.push(para.slice(0, MAX_CHARS)); return para.slice(MAX_CHARS) })()
                    }
                }
                if (current) chunks.push(current)
                if (!chunks.length) throw new Error('대본이 비어있습니다.')

                const speed = Math.min(1.2, Math.max(0.7, Number(ttsSpeed) || 1))
                const stability = Number(elStability) || 0.7
                const style = Number(elStyle) || 0.45

                const buffers: ArrayBuffer[] = []
                for (let i = 0; i < chunks.length; i++) {
                    setMessage(`🎙️ TTS 생성 중... (${i + 1}/${chunks.length} 구간)`)
                    const elRes = await fetch(
                        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(selectedVoice)}?output_format=mp3_44100_128`,
                        {
                            method: 'POST',
                            headers: {
                                'xi-api-key': elevenLabsKey,
                                'Content-Type': 'application/json',
                                Accept: 'audio/mpeg',
                            },
                            body: JSON.stringify({
                                text: chunks[i],
                                model_id: elevenLabsModel,
                                voice_settings: { stability, similarity_boost: 0.75, style, speed },
                            }),
                        }
                    )
                    if (!elRes.ok) {
                        const errText = await elRes.text().catch(() => '')
                        throw new Error(`ElevenLabs 오류 (${elRes.status}): ${errText.slice(0, 200)}`)
                    }
                    buffers.push(await elRes.arrayBuffer())
                }

                // 여러 청크 오디오를 하나로 합치기
                const totalLength = buffers.reduce((sum, b) => sum + b.byteLength, 0)
                const combined = new Uint8Array(totalLength)
                let offset = 0
                for (const buf of buffers) {
                    combined.set(new Uint8Array(buf), offset)
                    offset += buf.byteLength
                }
                const blob = new Blob([combined], { type: 'audio/mpeg' })
                audioUrl = URL.createObjectURL(blob)

                // 백그라운드로 서버에 저장 (실패해도 재생에는 지장 없음)
                setMessage(`🔊 ${voiceObj.name} TTS 음성 생성 완료! Drive 저장 중...`)
                fetch(`/api/std/projects/${selectedProject.project.id}/tts/generate`, {
                    method: 'POST',
                    headers: authedJsonHeaders,
                    body: JSON.stringify({
                        provider: 'elevenlabs',
                        voice_id: selectedVoice,
                        model_id: elevenLabsModel,
                        speed: Number(ttsSpeed),
                        stability: Number(elStability),
                        style: Number(elStyle),
                        text: ttsText,
                        multi_voice: false,
                        voice_map: {},
                    }),
                }).catch(() => {})
                */
            }

            setTtsAudio(audioUrl)
            rememberPersistedAudioAsset(persistedAudioAsset)
            reportSavedTts(persistedAudioAsset)
            return Boolean(persistedAudioAsset?.id && assetBelongsToProject(persistedAudioAsset, noticeProject.projectId))
        } catch (error: any) {
            setTtsAudio('')
            console.warn('[TTS generation]', error?.message)
            const errorMessage = localizeStdActionError(formatTtsErrorMessage(error?.message || 'TTS generation failed'), currentLocale, 'tts')
            reportTts('error', errorMessage)
            setMessage(`❌ ${errorMessage}`)
            alert(`${copy.ttsFailedTitle}: ${errorMessage}`)
            return false
        } finally {
            if (!subtitleFinalizeInFlightRef.current) setGeneratingTts(false)
        }
    }

    const setSelectedSubtitleBlocksVoice = async (voiceId: string) => {
        if (selectedSubtitleBlockIndexes.length < 2) return
        const nextVoiceId = String(voiceId || selectedVoice)
        const nextVoiceName = voiceNameById.get(nextVoiceId) || nextVoiceId
        const selectedIndexSet = new Set(selectedSubtitleBlockIndexes)
        if (currentNav === 'subtitle_vrew' && isPlayingPreview) stopVrewPlayback()

        const updatedSubtitles = localSubtitles.map((item: any, index: number) => {
            if (!selectedIndexSet.has(index)) return item
            const updated = {
                ...item,
                voice_id: nextVoiceId,
                voice_name: nextVoiceName,
            }
            markVrewSegmentStale(updated, index)
            return updated
        })
        if (!await persistVrewVoiceSubtitles(updatedSubtitles)) return
        setMessage(`선택한 자막 ${selectedSubtitleBlockIndexes.length}개의 성우를 ${nextVoiceName}(으)로 변경했습니다.`)
    }

    const mergeSelectedSubtitleBlocks = async () => {
        const indexes = [...selectedSubtitleBlockIndexes].sort((a, b) => a - b)
        if (indexes.length < 2) return

        const firstIndex = indexes[0]
        const lastIndex = indexes[indexes.length - 1]
        const isContiguous = indexes.every((index, position) => index === firstIndex + position)
        const selectedItems = indexes.map(index => localSubtitles[index]).filter(Boolean)
        if (selectedItems.length !== indexes.length) {
            setSelectedSubtitleBlockIndexes([])
            setMessage('자막 목록이 변경됐습니다. 합칠 자막을 다시 선택해 주세요.')
            return
        }
        const sceneNumber = Number(selectedItems[0]?.scene_number)
        const isSameScene = selectedItems.every(item => Number(item?.scene_number) === sceneNumber)
        const firstIsDialogue = isSubtitleDialogue(selectedItems[0], firstIndex)
        const isSameVoiceType = selectedItems.every((item, position) => (
            isSubtitleDialogue(item, indexes[position]) === firstIsDialogue
            && (!firstIsDialogue || (subtitleSpeakers[indexes[position]]?.name || aiDialogueParts.get(indexes[position])?.find(p => p.dialogue)?.speaker)
                === (subtitleSpeakers[firstIndex]?.name || aiDialogueParts.get(firstIndex)?.find(p => p.dialogue)?.speaker))
        ))

        if (!isContiguous) {
            setMessage(ui('사이에 빠진 자막이 있습니다. 첫 자막을 클릭한 뒤 Shift+클릭으로 마지막 자막까지 선택해 주세요.'))
            return
        }
        if (!isSameScene) {
            setMessage(ui('자막 합치기는 같은 씬 안에서 선택해 주세요.'))
            return
        }
        if (!isSameVoiceType) {
            setMessage(ui('같은 씬의 연속된 내레이션끼리 또는 같은 화자의 대사끼리만 합칠 수 있습니다.'))
            return
        }

        if (currentNav === 'subtitle_vrew' && isPlayingPreview) stopVrewPlayback()
        const firstItem = selectedItems[0]
        const lastItem = selectedItems[selectedItems.length - 1]
        const mergedText = selectedItems.map(item => String(item?.text || '').trim()).filter(Boolean).join(' ')
        const mergedItem = {
            ...firstItem,
            ...(firstItem.editor_speaker?.text === firstItem.text ? {
                editor_speaker: { ...firstItem.editor_speaker, text: mergedText },
            } : {}),
            translation_manual: true,
            text: mergedText,
            end_time: lastItem.end_time,
            end_num: lastItem.end_num,
        }
        const updatedSubtitles = [
            ...localSubtitles.slice(0, firstIndex),
            mergedItem,
            ...localSubtitles.slice(lastIndex + 1),
        ]

        markVrewSegmentStale(mergedItem, firstIndex)
        setSelectedSubIndex(firstIndex)
        setSelectedSubtitleBlockIndexes([firstIndex])
        subtitleBlockSelectionAnchorRef.current = firstIndex
        subtitleTranslationControllerRef.current?.abort()
        subtitleTranslationRequestRef.current = ''
        setTranslatingSubtitleLanguage(null)
        if (!await persistVrewVoiceSubtitles(updatedSubtitles)) return
        setMessage(`씬 ${sceneNumber}의 자막 ${selectedItems.length}개를 하나로 합쳤습니다.`)
    }

    const splitSelectedSubtitleBlock = async () => {
        if (selectedSubtitleBlockIndexes.length !== 1) return
        const subtitleIndex = selectedSubtitleBlockIndexes[0]
        const subtitle = localSubtitles[subtitleIndex]
        const text = String(subtitle?.text || '').trim()
        if (!subtitle || text.length < 2) {
            setMessage('분리할 수 있는 자막 내용이 없습니다.')
            return
        }

        const savedSelection = subtitleTextSelectionRef.current
        let splitIndex = savedSelection?.subtitleIndex === subtitleIndex
            ? savedSelection.cursor
            : -1
        if (splitIndex <= 0 || splitIndex >= text.length) {
            const midpoint = text.length / 2
            const spaces = Array.from(text.matchAll(/\s+/g)).map(match => Number(match.index))
            splitIndex = spaces.length > 0
                ? spaces.reduce((closest, current) => (
                    Math.abs(current - midpoint) < Math.abs(closest - midpoint) ? current : closest
                ))
                : Math.floor(midpoint)
        }

        const firstText = text.slice(0, splitIndex).trim()
        const secondText = text.slice(splitIndex).trim()
        if (!firstText || !secondText) {
            setMessage('자막 내용의 중간에 커서를 놓고 다시 분리해 주세요.')
            return
        }

        if (currentNav === 'subtitle_vrew' && isPlayingPreview) stopVrewPlayback()
        const start = Number(subtitle.start_num ?? subtitle.start_time ?? 0)
        const end = Number(subtitle.end_num ?? subtitle.end_time ?? start)
        const firstWeight = Math.max(1, firstText.replace(/\s/g, '').length)
        const secondWeight = Math.max(1, secondText.replace(/\s/g, '').length)
        const rawBoundary = start + ((end - start) * firstWeight / (firstWeight + secondWeight))
        const boundary = end - start >= 0.2
            ? Math.min(end - 0.1, Math.max(start + 0.1, rawBoundary))
            : rawBoundary
        const roundedBoundary = Math.round(boundary * 1000) / 1000
        const firstItem = {
            ...subtitle,
            ...(subtitle.editor_speaker?.text === subtitle.text ? {
                editor_speaker: { ...subtitle.editor_speaker, text: firstText },
            } : {}),
            text: firstText,
            end_time: roundedBoundary.toFixed(3),
            end_num: roundedBoundary,
        }
        const secondItem = {
            ...subtitle,
            ...(subtitle.editor_speaker?.text === subtitle.text ? {
                editor_speaker: { ...subtitle.editor_speaker, text: secondText },
            } : {}),
            id: `${subtitle.id || `sub-${subtitleIndex}`}-split-${Date.now()}`,
            text: secondText,
            start_time: roundedBoundary.toFixed(3),
            start_num: roundedBoundary,
        }
        const updatedSubtitles = [
            ...localSubtitles.slice(0, subtitleIndex),
            firstItem,
            secondItem,
            ...localSubtitles.slice(subtitleIndex + 1),
        ]

        markVrewSegmentStale(firstItem, subtitleIndex)
        markVrewSegmentStale(secondItem, subtitleIndex + 1)
        setSelectedSubIndex(subtitleIndex)
        setSelectedSubtitleBlockIndexes([subtitleIndex])
        subtitleBlockSelectionAnchorRef.current = subtitleIndex
        subtitleTextSelectionRef.current = null
        if (!await persistVrewVoiceSubtitles(updatedSubtitles)) return
        if (subtitleReviewLocale) {
            void translateSubtitleBlocks(subtitleReviewLocale, true, updatedSubtitles)
        }
        setMessage(`씬 ${Number(subtitle.scene_number)}의 자막을 2개로 분리했습니다.`)
    }

    const handleFinalizeSubtitlesAndTts = async () => {
        if (subtitleFinalizeInFlightRef.current) return
        const copy = ttsNoticeCopy(currentLocale)
        if (dialogueSpeakerProgress.confirmed < dialogueSpeakerProgress.total) {
            setMessage(ui('모든 대사의 화자를 지정한 후 저장+TTS를 실행해 주세요.'))
            return
        }
        if (!hasDistinctDialogueVoiceAssignment()) {
            const msg = copy.dialogueVoiceRequired
            setMessage(msg)
            alert(msg)
            return
        }
        subtitleFinalizeInFlightRef.current = true
        const requestScope = { ...mediaScopeRef.current }
        setGeneratingTts(true)
        setHighlightSaveTts(false)
        setMessage(copy.saving)
        setTtsNotice({ projectId: selectedProject?.project?.id || '', projectTitle: getProjectSyncedTitle(selectedProject) || '', phase: 'running', detail: ttsNoticeCopy(currentLocale).saving })
        try {
            if (!await handleSaveSubtitles(false)) throw new Error('자막 저장에 실패했습니다.')
            const ttsSaved = await generateTts(true, requestScope)
            if (!ttsSaved || !isCurrentMediaScope(requestScope, mediaScopeRef.current)) return
            await persistVrewVoiceSubtitles(speechSubtitlesRef.current, {
                strict: true,
                subtitleTtsCompleted: true,
            })
        } catch (error: any) {
            console.warn('[subtitle final save]', error?.message)
            const errorMessage = localizeStdActionError(error, currentLocale, 'subtitle_save')
            setTtsNotice({ projectId: selectedProject?.project?.id || '', projectTitle: getProjectSyncedTitle(selectedProject) || '', kind: 'subtitles', phase: 'error', detail: errorMessage })
            setMessage(`❌ ${errorMessage}`)
            alert(`${copy.finalSaveFailedTitle}: ${errorMessage}`)
        } finally {
            subtitleFinalizeInFlightRef.current = false
            setGeneratingTts(false)
        }
    }


    // 대본 속 인물(화자) 감지
    const detectedCharacters = useMemo(() => {
        const text = customScriptText || selectedProject?.project?.project_payload?.script || ''
        const parsed = parseScriptToVoiceSegments(text)
        if (parsed.uniqueSpeakers.length > 0 || customAddedCharacters.length > 0) {
            const parsedChars = new Set<string>(customAddedCharacters)
            parsed.uniqueSpeakers.forEach((speaker: string) => {
                const clean = speaker.trim()
                if (clean) parsedChars.add(clean)
            })
            return Array.from(parsedChars)
        }
        const lines = text.split('\n')
        const chars = new Set<string>(customAddedCharacters)
        const regex = /^\s*(?:([^\s:\[\]\(\)]+)(?:\(.*\))?[:：]|([^\s:\[\]\(\)]+)[\)）\]])/
        lines.forEach((line: string) => {
            const match = line.trim().match(regex)
            const rawName = match ? (match[1] || match[2]) : null
            if (rawName) {
                const clean = rawName.trim().replace(/[\*\_\#\[\]\(\)\{\}]/g, '').trim()
                if (clean) chars.add(clean)
            }
        })
        return Array.from(chars)
    }, [customScriptText, selectedProject, customAddedCharacters])

    // 2x2 프롬프트 묶음
    const imageGridPrompts = useMemo(() => {
        const payload = selectedProject?.project?.project_payload || {}
        const structure = payload.structure || {}
        const grids = Array.isArray(payload.image_grid_prompts) && payload.image_grid_prompts.length > 0
            ? payload.image_grid_prompts
            : Array.isArray(structure.image_grid_prompts) && structure.image_grid_prompts.length > 0
                ? structure.image_grid_prompts
                : []

        if (grids.length > 0) return grids

        const scenes = selectedProject?.scenes || []
        if (scenes.length === 0) return []

        const dynamicGrids = []
        const chunkSize = 4
        for (let i = 0; i < scenes.length; i += chunkSize) {
            const chunk = scenes.slice(i, i + chunkSize)
            const start = i + 1
            const end = Math.min(i + chunkSize, scenes.length)
            const panelText = chunk.map((c: any, idx: number) => `Panel ${idx + 1}: ${(c.scene_text || '').slice(0, 60)}...`).join(' ')
            dynamicGrids.push({
                grid_number: Math.floor(i / chunkSize) + 1,
                label: `${start}-${end}`,
                scene_numbers: chunk.map((c: any) => c.scene_number),
                prompt: `2x2 Grid Scene ${start}~${end}: Create a strict 2x2 grid layout (exactly 2 columns and 2 rows, 4 equal-sized panels total). There must be NO borders, NO margins, NO text. ${panelText} Cinematic realistic 8k photorealism.`
            })
        }
        return dynamicGrids
    }, [selectedProject])

    const [aePreparedSceneState, setAePreparedSceneState] = useState<{ projectId: string; numbers: number[] }>({ projectId: '', numbers: [] })
    const onAePreparedScenesChange = useCallback((numbers: number[]) => {
        setAePreparedSceneState({ projectId: String(selectedProject?.project?.id || ''), numbers })
    }, [selectedProject?.project?.id])

    // Planned clip slots are sparse (for example 14, 30, 40), not an opening range.
    const plannedVideoScenes = useMemo(() => (selectedProject?.scenes || []).filter((scene: any, index: number) =>
        baseIsStdVideoPromptScene(Number(scene.scene_number || scene.scene_order || index + 1), selectedProject?.project)
    ), [selectedProject])
    const plannedVideoNumbers = new Set(plannedVideoScenes.map((scene: any) => Number(scene.scene_number || scene.scene_order || selectedProject!.scenes.indexOf(scene) + 1)))
    const stillImageScenes = (selectedProject?.scenes || []).filter((scene: any, index: number) =>
        !plannedVideoNumbers.has(Number(scene.scene_number || scene.scene_order || index + 1))
    )

    // 에셋 완성도 및 통계 계산
    const assetStats = useMemo(() => {
        const scenes = selectedProject?.scenes || []
        const totalScenes = scenes.length || DEFAULT_15_MINUTE_SCENE_COUNT
        const aeReady = new Set(aePreparedSceneState.projectId === String(selectedProject?.project?.id || '') ? aePreparedSceneState.numbers : [])
        const sceneNumberOf = (scene: any, index: number) => Number(scene?.scene_number || scene?.scene_order || index + 1)
        const videoScenes = scenes
            .map((s: any, index: number) => ({ scene: s, sceneNumber: sceneNumberOf(s, index) }))
            .filter(({ scene }) => Boolean(scene.video_url))
            .map(({ sceneNumber }) => sceneNumber)
        const imageScenes = scenes
            .map((s: any, index: number) => ({ scene: s, sceneNumber: sceneNumberOf(s, index) }))
            .filter(({ scene, sceneNumber }) => Boolean(scene.image_url) && !scene.video_url && !baseIsStdRequiredClipScene(sceneNumber, selectedProject?.project))
            .map(({ sceneNumber }) => sceneNumber)
        const completeScenes = scenes
            .map((s: any, index: number) => ({ scene: s, sceneNumber: sceneNumberOf(s, index) }))
            .filter(({ scene, sceneNumber }) => aeReady.has(sceneNumber) || (
                baseIsStdRequiredClipScene(sceneNumber, selectedProject?.project)
                    ? Boolean(scene.video_url)
                    : Boolean(scene.video_url || scene.image_url)
            ))
            .map(({ sceneNumber }) => sceneNumber)
        const missingScenes = scenes
            .map((s: any, index: number) => ({ scene: s, sceneNumber: sceneNumberOf(s, index) }))
            .filter(({ scene, sceneNumber }) => !aeReady.has(sceneNumber) && (
                baseIsStdRequiredClipScene(sceneNumber, selectedProject?.project)
                    ? !scene.video_url
                    : !scene.video_url && !scene.image_url
            ))
            .map(({ sceneNumber }) => sceneNumber)

        const requiredVideoZone = Array.from({ length: requiredVideoSceneCount }, (_, index) => index + 1)
        const videoReadyInZone = [...new Set([...videoScenes, ...Array.from(aeReady)])].filter(num => requiredVideoZone.includes(num))
        const requiredZoneOnlyImage = scenes
            .map((s: any, index: number) => ({ scene: s, sceneNumber: sceneNumberOf(s, index) }))
            .filter(({ scene, sceneNumber }) => requiredVideoZone.includes(sceneNumber) && !aeReady.has(sceneNumber) && Boolean(scene.image_url) && !scene.video_url)
            .map(({ sceneNumber }) => sceneNumber)
        const requiredZoneMissingAll = scenes
            .map((s: any, index: number) => ({ scene: s, sceneNumber: sceneNumberOf(s, index) }))
            .filter(({ scene, sceneNumber }) => requiredVideoZone.includes(sceneNumber) && !aeReady.has(sceneNumber) && !scene.image_url && !scene.video_url)
            .map(({ sceneNumber }) => sceneNumber)
        const completion = totalScenes > 0 ? Math.round((completeScenes.length / totalScenes) * 100) : 0

        return {
            totalScenes,
            imageCount: imageScenes.length,
            videoCount: videoScenes.length,
            aePreparedCount: aeReady.size,
            missingScenes,
            completeScenes,
            videoReadyInZoneCount: videoReadyInZone.length,
            requiredZoneOnlyImage,
            requiredZoneMissingAll,
            completion,
            videoScenes,
        }
    }, [selectedProject, requiredVideoSceneCount, aePreparedSceneState])

    const selectedVoiceObj = useMemo(() => {
        return allVoices.find(v => v.id === selectedVoice) || STD_DEFAULT_VOICE
    }, [allVoices, selectedVoice])

    const scriptCharCount = useMemo(() => {
        return (customScriptText || selectedProject?.project?.project_payload?.script || '').length
    }, [customScriptText, selectedProject])

    useEffect(() => {
        if (currentNav !== 'tts' || !token || scriptCharCount <= 0) return
        const controller = new AbortController()
        const timeout = window.setTimeout(() => {
            fetch(`/api/std/voices?requiredChars=${encodeURIComponent(String(scriptCharCount))}`, {
                headers: { Authorization: `Bearer ${token}` },
                cache: 'no-store',
                signal: controller.signal,
            })
                .then(res => res.json())
                .then(data => {
                    if (!Array.isArray(data?.voices) || data.voices.length === 0) return
                    setAllVoices(data.voices)
                    setSelectedVoice(prev => data.voices.some((voice: any) => voice.id === prev) ? prev : data.voices[0].id)
                    setCharacterVoices(prev => {
                        const allowed = new Set(data.voices.map((voice: any) => String(voice.id || '')))
                        const next = Object.fromEntries(
                            Object.entries(prev).filter(([, voiceId]) => allowed.has(String(voiceId)))
                        )
                        return next
                    })
                })
                .catch(error => {
                    if (error?.name !== 'AbortError') console.error('Failed to refresh TTS voices for script length:', error)
                })
        }, 400)
        return () => {
            window.clearTimeout(timeout)
            controller.abort()
        }
    }, [currentNav, scriptCharCount, token])

    const estimatedAudioMinutes = useMemo(() => {
        const speedNum = Number(ttsSpeed) || 1.0
        const chars = scriptCharCount || 7200
        const charsPerMinute = selectedVoice.startsWith('google_') ? 330 : 420
        return Math.round((chars / (charsPerMinute * speedNum)) * 10) / 10
    }, [scriptCharCount, selectedVoice, ttsSpeed])

    const formattedEstimatedTime = useMemo(() => {
        const speedNum = Number(ttsSpeed) || 1.0
        const charsPerMinute = selectedVoice.startsWith('google_') ? 330 : 420
        const totalMinutes = Math.round(scriptCharCount / (charsPerMinute * speedNum))
        if (totalMinutes < 60) {
            return `약 ${totalMinutes}분`
        }
        const hours = Math.floor(totalMinutes / 60)
        const mins = totalMinutes % 60
        return `약 ${hours}시간 ${mins}분`
    }, [scriptCharCount, selectedVoice, ttsSpeed])

    const formattedActualAudioDuration = useMemo(() => {
        if (!Number.isFinite(audioDurationSeconds) || audioDurationSeconds <= 0) return ''
        const roundedSeconds = Math.round(audioDurationSeconds)
        const hours = Math.floor(roundedSeconds / 3600)
        const minutes = Math.floor((roundedSeconds % 3600) / 60)
        const seconds = roundedSeconds % 60
        if (hours > 0) return `${hours}시간 ${minutes}분 ${seconds}초`
        return `${minutes}분 ${seconds}초`
    }, [audioDurationSeconds])

    const getSceneScriptStartText = (scene: any, sceneIndex: number) => {
        // 1. 해당 씬 번호에 매핑된 첫 번째 자막 텍스트
        const targetSub = localSubtitles.find(s => s.scene_number === (sceneIndex + 1))
        if (targetSub?.text) {
            return targetSub.text.replace(/\n/g, ' ').trim()
        }

        // 2. scene 객체의 narration_text 또는 대본 텍스트
        if (scene.narration_text) {
            return scene.narration_text.slice(0, 100).replace(/\n/g, ' ').trim()
        }

        // 3. 전체 대본에서 씬별 비례 분할 위치의 첫 문장
        const fullScript = customScriptText || selectedProject?.project?.project_payload?.script || ''
        if (fullScript) {
            const paragraphs = String(fullScript).split(/\n+/).map(p => p.trim()).filter(Boolean)
            if (paragraphs.length > 0) {
                const pIdx = Math.min(
                    paragraphs.length - 1,
                    Math.floor((sceneIndex / Math.max(1, selectedProject?.scenes?.length || DEFAULT_15_MINUTE_SCENE_COUNT)) * paragraphs.length)
                )
                if (paragraphs[pIdx]) {
                    return paragraphs[pIdx].slice(0, 100)
                }
            }
        }

        return cleanScriptContextText(scene.scene_text || scene.script_excerpt || '') || `Scene ${sceneIndex + 1}`
    }

    const sceneVideos = useMemo(() => sceneVideoAssets(selectedProject?.assets || [], selectedProject?.project?.id || ''), [selectedProject?.assets, selectedProject?.project?.id])
    const effectPickerScenes = useMemo(() => {
        if (!isTransitionPickerOpen || !selectedProject) return []
        const { project, scenes } = selectedProject
        const wuxia = isWuxiaMovingtoon(project)
        const payload = project.project_payload || {}
        const structure = payload.structure || {}
        const rows = new Map(scenes.map((scene, index) => [Number(scene.scene_number || index + 1), scene]))
        const sources = new Map<number, any>((structure.scenes || []).map((s: any, i: number) => [Number(s.scene_number || i + 1), s]))
        const groups = new Map(displayedSubtitleSceneGroups.map(g => [Number(g.scene_number), g]))
        const recordedDurations = recordedSceneDurations(project, scenes, selectedProject.assets)
        const byNumber = sceneClipSources
        const selected = editingSceneDirection ? [editingSceneDirection.number] : selectedSubtitleSceneNumbers
        const art = (number: number) => {
            const first = byNumber.get(number)?.[0]
            if (wuxia) return first && !first.anatomy_hold
                ? runtimeAssetUrl(first.media_url || first.image_url) || undefined
                : undefined
            return runtimeAssetUrl(groups.get(number)?.image_url || rows.get(number)?.image_url) || undefined
        }
        return selected.map(number => {
            const scene = rows.get(number), source = sources.get(number), group = groups.get(number)
            const delivery = finalSceneEffects.get(number)
            const states = byNumber.get(number) || []
            const clipState = states.find(s => !s.anatomy_hold && payload.wuxia_state_clips?.[s.asset_id])
            const clip = clipState && payload.wuxia_state_clips[clipState.asset_id]
            const asset = sceneVideos.get(number)
            const imageUrl = art(number)
            const duration = Number(group?.end_num) - Number(group?.start_num) || (delivery && (delivery.end_ms - delivery.start_ms) / 1000) || Number(source?.duration_seconds || source?.target_duration)
            const videoUrl = clip?.media_url || group?.video_url || (asset && assetDisplayUrl(project.id, asset))
            return {
                number, title: delivery?.title || source?.scene_title || source?.title || scene?.title || '',
                imageUrl, previousImageUrl: art(number - 1),
                videoUrl: wuxia && (!states.length || states[0]?.anatomy_hold) ? undefined : runtimeAssetUrl(videoUrl) || undefined,
                ...(clip && { videoStart: clip.source_in_seconds, videoEnd: clip.source_in_seconds + clip.play_seconds, videoOffset: (clipState.start || 0) * (duration || 0) + clip.start_offset_seconds }),
                duration: duration > 0 ? duration : undefined, recordedDuration: recordedDurations.get(number),
                motion: wuxia ? wuxiaMotionValue(scene) : sceneMotion(scene), speed: wuxia ? wuxiaMotionSpeed(scene) : sceneMotionSpeed(scene),
                transition: scene?.metadata?.transition_effect || scene?.transition_effect || 'none',
                cameraLocked: (!wuxia && number <= 12) || (wuxia && !imageUrl) || Boolean(clip || asset || group?.video_url),
            }
        })
    }, [selectedProject, displayedSubtitleSceneGroups, finalSceneEffects, sceneClipSources, sceneVideos, isTransitionPickerOpen, editingSceneDirection, selectedSubtitleSceneNumbers])

    const [resolvedPreviewVideo, setResolvedPreviewVideo] = useState<{ key: string; url: string; error: boolean } | null>(null)
    const [previewClipDuration, setPreviewClipDuration] = useState<{ url: string; duration: number } | null>(null)
    const [previewVideoBuffering, setPreviewVideoBuffering] = useState(false)
    const [previewVideoRetry, setPreviewVideoRetry] = useState(0)
    const previewVideoBufferRef = useRef<{ audio: HTMLAudioElement | null }>({ audio: null })
    const scenePreviewSourcesRef = useRef(new Map<string, Promise<{ url: string; revoke: () => void }>>())
    const scenePreviewControllerRef = useRef<AbortController | null>(null)

    useEffect(() => {
        const controller = new AbortController()
        scenePreviewControllerRef.current = controller
        const sources = scenePreviewSourcesRef.current
        return () => {
            controller.abort()
            sources.forEach(source => { void source.then(value => value.revoke()).catch(() => {}) })
            sources.clear()
        }
    }, [selectedProject?.project?.id, authedJsonHeaders])

    const currentSub = localSubtitles[selectedSubIndex] || localSubtitles[0] || {
        text: '글쎄, 장례식이 끝나고 조문객들이 하나둘 돌아간 뒤였어요.',
        start_time: '0.0',
        end_time: '4.6',
        image_url: '',
    }
    const currentSubVisual = subtitleSceneVisual(silentScenePreview ? { scene_number: silentScenePreview.sceneNumber } : currentSub, selectedSubIndex)
    const currentSubImageUrl = currentSubVisual.image_url
        || ''
    const currentSubVideoCandidate = currentSubVisual.video_url
        || ''
    const currentPreviewSceneNumber = Number(silentScenePreview?.sceneNumber || currentSub?.scene_number || currentSubVisual.scene_number || selectedSubIndex + 1)
    const currentPreviewVideoAsset = sceneVideos.get(currentPreviewSceneNumber)
    const previewJob = sceneAe.status[currentPreviewSceneNumber]
    const currentAeClip = useMemo(() => {
        const plates = sceneClipSources.get(currentPreviewSceneNumber)
        if (!sceneAeEnabled || !sceneAe.loaded || !plates?.length || plates.some(plate => plate.anatomy_hold)) return null
        return sceneAePreviewClip(previewJob, selectedProject?.project.id || '', currentPreviewSceneNumber, selectedProject?.assets || [])
    }, [sceneAeEnabled, sceneAe.loaded, previewJob?.id, previewJob?.clip, previewJob?.state, previewJob?.created_at, previewJob?.clip_created_at, selectedProject?.project.id, selectedProject?.assets, currentPreviewSceneNumber, sceneClipSources])
    const currentPreviewIsWorkerVideo = isWorkerSceneVideo(currentPreviewVideoAsset)
    const previewVideoKey = `${selectedProject?.project?.id}:${currentAeClip ? 'ae:' + currentAeClip : currentPreviewVideoAsset?.id || ''}`
    const currentSubVideoUrl = currentAeClip || currentPreviewVideoAsset
        ? (resolvedPreviewVideo?.key === previewVideoKey ? resolvedPreviewVideo.url : '')
        : isPlayablePreviewVideoUrl(currentSubVideoCandidate) ? currentSubVideoCandidate : ''

    // Share the exact playback URL with preloading and later visits to the same scene.
    useEffect(() => {
        const projectId = selectedProject?.project?.id
        const controller = scenePreviewControllerRef.current
        if (currentNav !== 'subtitle_vrew' || !projectId || !controller) return
        if (currentAeClip) {
            const read = new AbortController()
            void sceneAe.clipUrl(currentAeClip, read.signal).then(url => {
                if (!read.signal.aborted) setResolvedPreviewVideo({ key: previewVideoKey, url, error: false })
            }).catch(() => {
                if (!read.signal.aborted) setResolvedPreviewVideo({ key: previewVideoKey, url: '', error: true })
            })
            return () => read.abort()
        }
        if (!currentPreviewVideoAsset?.id) return
        let canceled = false
        const load = (asset: any) => {
            const key = `${projectId}:${asset.id}`
            let source = scenePreviewSourcesRef.current.get(key)
            if (!source) {
                source = loadScenePreviewVideo(projectId, asset.id, authedJsonHeaders, controller.signal)
                scenePreviewSourcesRef.current.set(key, source)
                void source.catch(() => {
                    if (scenePreviewSourcesRef.current.get(key) === source) scenePreviewSourcesRef.current.delete(key)
                })
            }
            return source
        }
        void load(currentPreviewVideoAsset).then(source => {
            if (!canceled && !controller.signal.aborted) setResolvedPreviewVideo({ key: previewVideoKey, url: source.url, error: false })
        }).catch(() => {
            if (!canceled && !controller.signal.aborted) setResolvedPreviewVideo({ key: previewVideoKey, url: '', error: true })
        })
        // Cache complete playable blobs, rather than detached video elements whose range
        // requests are canceled at each scene change. Keep only nearby clips in memory.
        const keep = new Set([previewVideoKey])
        for (const number of [currentPreviewSceneNumber + 1, currentPreviewSceneNumber + 2]) {
            const asset = sceneVideos.get(number)
            if (!asset) continue
            keep.add(`${projectId}:${asset.id}`)
            void load(asset).catch(() => {})
        }
        for (const [key, source] of scenePreviewSourcesRef.current) {
            if (keep.has(key)) continue
            scenePreviewSourcesRef.current.delete(key)
            void source.then(value => value.revoke()).catch(() => {})
        }
        return () => { canceled = true }
    }, [currentNav, previewVideoKey, authedJsonHeaders, previewVideoRetry])

    useEffect(() => {
        const cache = previewPrefetchRef.current
        return () => {
            cache.forEach(media => {
                if (media instanceof HTMLVideoElement) {
                    media.pause()
                    media.removeAttribute('src')
                    media.load()
                } else {
                    media.src = ''
                }
            })
            cache.clear()
        }
    }, [selectedProject?.project?.id])

    useEffect(() => {
        if (currentNav !== 'subtitle_vrew' || !selectedProject?.project?.id) return
        const scenes = selectedProject.scenes || []
        const priorityNumbers = prioritizedSceneNumbers(currentPreviewSceneNumber, scenes.length)

        void restorePersistedProjectMedia(selectedProject, authedJsonHeaders, {
            sceneNumbers: priorityNumbers,
            includeProjectAssets: false,
        })

        for (const sceneNumber of priorityNumbers) {
            if (sceneNumber === currentPreviewSceneNumber) continue
            const scene = scenes.find((item: any, index: number) => Number(item?.scene_number || item?.scene_order || index + 1) === sceneNumber)
            const videoUrl = isPlayablePreviewVideoUrl(scene?.video_url) ? String(scene.video_url) : ''
            const imageUrl = String(scene?.image_url || '')
            const url = videoUrl || imageUrl
            if (!url || url.startsWith('blob:') || previewPrefetchRef.current.has(url)) continue

            if (videoUrl) {
                const video = document.createElement('video')
                video.preload = 'metadata'
                video.muted = true
                video.src = videoUrl
                video.load()
                previewPrefetchRef.current.set(url, video)
            } else {
                const image = new window.Image()
                image.decoding = 'async'
                image.fetchPriority = sceneNumber <= 4 ? 'high' : 'low'
                image.src = imageUrl
                previewPrefetchRef.current.set(url, image)
            }
        }

        while (previewPrefetchRef.current.size > 12) {
            const oldestKey = previewPrefetchRef.current.keys().next().value
            if (!oldestKey) break
            const media = previewPrefetchRef.current.get(oldestKey)
            if (media instanceof HTMLVideoElement) media.pause()
            previewPrefetchRef.current.delete(oldestKey)
        }
    // Asset URL updates are the result of this loader; restarting on those updates would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentNav, currentPreviewSceneNumber, selectedProject?.project?.id, authedJsonHeaders])

    const previewMotionScene = selectedProject?.scenes?.find((scene: any) => Number(scene.scene_number) === currentPreviewSceneNumber)
    const currentMouthPreview = subtitleMouthPreview(previewMotionScene, currentSubVideoUrl)
    const previewMotionGroup = subtitleSceneGroups.find(group => Number(group.scene_number) === currentPreviewSceneNumber)
    const previewMotionStart = Number(previewMotionGroup?.start_num ?? currentSub.start_num ?? currentSub.start_time ?? 0)
    const previewMotionEnd = Number(previewMotionGroup?.end_num ?? currentSub.end_num ?? currentSub.end_time ?? previewMotionStart + 1)
    const previewImageMotionStyle = sceneMotionStyle(sceneMotion(previewMotionScene), playbackTime, previewMotionStart, previewMotionEnd, sceneMotionSpeed(previewMotionScene))

    const previewTransitionLayerStyle = (effect: string, exiting: boolean) => {
        const transition = 'opacity 520ms ease-out, transform 520ms cubic-bezier(0.2, 0.7, 0.2, 1), filter 520ms ease-out'
        if (!exiting) return { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1) rotate(0deg)', filter: 'none', transition }
        if (effect === 'wipe_left' || effect === 'push') return { opacity: 1, transform: 'translate3d(-100%, 0, 0)', filter: 'none', transition }
        if (effect === 'wipe_right') return { opacity: 1, transform: 'translate3d(100%, 0, 0)', filter: 'none', transition }
        if (effect === 'wipe_up') return { opacity: 1, transform: 'translate3d(0, -100%, 0)', filter: 'none', transition }
        if (effect === 'wipe_down') return { opacity: 1, transform: 'translate3d(0, 100%, 0)', filter: 'none', transition }
        if (effect === 'diagonal_wipe') return { opacity: 1, transform: 'translate3d(-100%, -100%, 0)', filter: 'none', transition }
        if (effect === 'darken') return { opacity: 0, transform: 'scale(1)', filter: 'brightness(0)', transition }
        if (effect === 'brighten') return { opacity: 0, transform: 'scale(1)', filter: 'brightness(2.5)', transition }
        if (effect === 'color_blend') return { opacity: 0, transform: 'scale(1.03)', filter: 'saturate(2.2) hue-rotate(20deg)', transition }
        if (effect === 'grayscale_fade') return { opacity: 0, transform: 'scale(1.03)', filter: 'grayscale(1)', transition }
        if (effect === 'morph') return { opacity: 0, transform: 'scale(1.16)', filter: 'blur(2px)', transition }
        if (effect === 'focus') return { opacity: 0, transform: 'scale(1.12)', filter: 'blur(6px)', transition }
        if (effect === 'ripple') return { opacity: 0, transform: 'scale(1.07) rotate(1deg)', filter: 'blur(3px)', transition }
        if (effect === 'clockwise') return { opacity: 0, transform: 'scale(1.08) rotate(10deg)', filter: 'none', transition }
        if (effect === 'directional_warp') return { opacity: 0, transform: 'translate3d(-12%, 5%, 0) skewX(-8deg) scale(1.08)', filter: 'none', transition }
        if (effect === 'static') return { opacity: 0, transform: 'translate3d(3%, -2%, 0) scale(1.03)', filter: 'contrast(1.7)', transition }
        if (effect === 'mosaic') return { opacity: 0, transform: 'scale(1.12)', filter: 'contrast(1.5) saturate(0.6)', transition }
        if (effect === 'blinds' || effect === 'horizontal_lines') return { opacity: 0, transform: 'scaleY(0.04)', filter: 'none', transition }
        return { opacity: 0, transform: 'scale(1.03)', filter: 'none', transition }
    }

    useLayoutEffect(() => {
        const previousVisual = previewTransitionVisualRef.current
        const nextVisual = {
            sceneNumber: currentPreviewSceneNumber,
            imageUrl: currentSubImageUrl,
            videoUrl: currentSubVideoUrl,
        }
        previewTransitionVisualRef.current = nextVisual
        setPreviewTransition(null)
        if (currentNav !== 'subtitle_vrew' || !isPlayingPreview || isWuxiaMovingtoon(selectedProject?.project)) return
        if (!previousVisual || previousVisual.sceneNumber === nextVisual.sceneNumber) return

        const incomingScene = selectedProject?.scenes?.find((scene: any) => (
            Number(scene?.scene_number) === currentPreviewSceneNumber
        ))
        const effect = String(incomingScene?.metadata?.transition_effect || incomingScene?.transition_effect || '')

        setPreviewTransition({
            key: Date.now(),
            effect,
            imageUrl: previousVisual.imageUrl,
            videoUrl: previousVisual.videoUrl,
            exiting: false,
        })
        let canceled = false
        let revealed = false
        let frame = 0
        let timeout = 0
        const reveal = () => {
            if (canceled || revealed) return
            revealed = true
            if (!effect || effect === 'none') { setPreviewTransition(null); return }
            frame = window.requestAnimationFrame(() => {
                if (canceled) return
                setPreviewTransition(current => current ? { ...current, exiting: true } : current)
                timeout = window.setTimeout(() => setPreviewTransition(null), 560)
            })
        }
        // A stalled media request must not leave the preceding scene covering the preview.
        const revealTimeout = window.setTimeout(reveal, 1500)
        const video = vrewPreviewVideoRef.current
        const image = new window.Image()
        if (currentSubVideoUrl && video) {
            video.addEventListener('loadeddata', reveal, { once: true })
            video.addEventListener('error', reveal, { once: true })
            if (video.readyState >= 2) reveal()
        } else if (currentSubImageUrl) {
            image.onload = reveal
            image.onerror = reveal
            image.src = currentSubImageUrl
        } else reveal()
        return () => {
            canceled = true
            video?.removeEventListener('loadeddata', reveal)
            video?.removeEventListener('error', reveal)
            image.onload = null
            image.onerror = null
            window.cancelAnimationFrame(frame)
            window.clearTimeout(timeout)
            window.clearTimeout(revealTimeout)
        }
    }, [currentNav, isPlayingPreview, currentPreviewSceneNumber, currentSubImageUrl, currentSubVideoUrl])

    const updatePreviewVideoPlayback = () => {
        if (silentScenePreview) {
            const video = vrewPreviewVideoRef.current
            if (video && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
                video.pause()
                const target = Math.min(silentScenePreview.elapsed, Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.04) : silentScenePreview.elapsed)
                if (Math.abs(video.currentTime - target) > 0.08) video.currentTime = target
            }
            setPreviewVideoBuffering(false)
            return
        }
        const waiting = syncScenePreviewPlayback(
            vrewPreviewVideoRef.current, vrewAudioRef.current, playbackTime, previewMotionStart,
            currentNav === 'subtitle_vrew' && isPlayingPreview,
            Boolean(currentAeClip || currentPreviewVideoAsset || currentSubVideoUrl), previewVideoBufferRef.current,
        )
        setPreviewVideoBuffering(waiting)
    }
    useEffect(updatePreviewVideoPlayback, [currentNav, currentSubVideoUrl, currentAeClip, currentPreviewVideoAsset?.id, isPlayingPreview, playbackTime, previewMotionStart, silentScenePreview])
    useEffect(() => { setSelectedSfxAssetId('') }, [selectedProject?.project?.id])
    const bgmSfxSettings = selectedProject?.project?.project_payload?.render_settings || {}
    useEffect(() => {
        setBgmStartScene(Number(bgmSfxSettings.bgm_start_scene) || 0)
        setBgmStartSubtitle(Number(bgmSfxSettings.bgm_start_subtitle ?? 1))
        setBgmEndScene(Number(bgmSfxSettings.bgm_end_scene) || 0)
        setBgmFadeIn(Number(bgmSfxSettings.bgm_fade_in ?? 2))
        setBgmFadeOut(Number(bgmSfxSettings.bgm_fade_out ?? 2))
        setBgmLoop(bgmSfxSettings.bgm_loop !== false)
        const volume = backgroundVolume(bgmSfxSettings.bgm_volume)
        previousBgmVolumeRef.current = volume > 0 ? volume : 0.08
        setBgmVolume(volume)
    }, [selectedProject?.project?.id, bgmSfxSettings.bgm_volume, bgmSfxSettings.bgm_loop, bgmSfxSettings.bgm_start_scene, bgmSfxSettings.bgm_start_subtitle, bgmSfxSettings.bgm_end_scene, bgmSfxSettings.bgm_fade_in, bgmSfxSettings.bgm_fade_out])

    const bgmStartSubtitles = localSubtitles.filter(row => Number(row.scene_number) === bgmStartScene)
    const bgmTimelineEnd = Math.max(0, ...localSubtitles.map(row => Number(row.end_num ?? row.end_time ?? 0) || 0))
    const bgmRange = backgroundWindow({ bgm_start_scene: bgmStartScene, bgm_start_subtitle: bgmStartSubtitle, bgm_end_scene: bgmEndScene,
        bgm_fade_in: bgmFadeIn, bgm_fade_out: bgmFadeOut }, localSubtitles, bgmTimelineEnd)
    bgmRangeRef.current = bgmRange
    useEffect(() => {
        if (bgmVolume > 0) previousBgmVolumeRef.current = bgmVolume
        const audio = previewBgmAudioRef.current
        if (!audio) return
        audio.loop = bgmLoop
        updatePreviewBgmVolume(audio, playbackTime)
        if (isNarrationPlaying) {
            if (audio.paused) playPreviewBgm(playbackTime)
        } else audio.pause()
    }, [playbackTime, isNarrationPlaying, bgmVolume, bgmLoop, bgmStartScene, bgmStartSubtitle, bgmEndScene, bgmFadeIn, bgmFadeOut])

    useEffect(() => {
        if (isNarrationPlaying) playPreviewBgm(playbackTime)
    }, [bgmLoop, bgmStartScene, bgmStartSubtitle, bgmEndScene])

    const toggleBgmMute = () => {
        if (bgmVolume > 0) {
            previousBgmVolumeRef.current = bgmVolume
            setBgmVolume(0)
        } else {
            setBgmVolume(backgroundVolume(previousBgmVolumeRef.current) || 0.08)
        }
    }

    const saveBgmVolume = async () => {
        if (!bgmRange.valid) { setMessage(ui('배경음 시작 자막·종료 씬과 녹음 시간을 확인해 주세요.')); return }
        setSavingBgmVolume(true)
        try {
            await updateBgmSfxSettings({ ...bgmSfxSettings, bgm_volume: backgroundVolume(bgmVolume), bgm_loop: bgmLoop, bgm_start_scene: bgmStartScene, bgm_start_subtitle: bgmStartSubtitle, bgm_end_scene: bgmEndScene, bgm_fade_in: bgmFadeIn, bgm_fade_out: bgmFadeOut })
            setMessage(ui('배경음 구간·볼륨·페이드 설정을 저장했습니다.'))
        } catch (error: any) {
            setMessage(error?.message || ui('배경음 볼륨 저장 실패'))
        } finally { setSavingBgmVolume(false) }
    }
    const bgmAsset = selectedProject?.assets?.find((asset: any) =>
        audioAssetRole(asset) === 'bgm' && asset.id === bgmSfxSettings.bgm_asset_id
    )
    useEffect(() => {
        let cancelled = false
        let blobUrl = ''
        setPreviewBgmUrl(directStorageUrl(bgmAsset))
        if (bgmAsset?.id && !directStorageUrl(bgmAsset)) {
            void fetchVrewAudioBlobUrl(assetPlaybackUrl(bgmAsset)).then(url => {
                if (cancelled) { URL.revokeObjectURL(url); return }
                blobUrl = url
                setPreviewBgmUrl(url)
            }).catch(() => {
                if (!cancelled) setMessage('배경음 파일을 불러오지 못했습니다. 다시 업로드해 주세요.')
            })
        }
        return () => { cancelled = true; if (blobUrl) URL.revokeObjectURL(blobUrl) }
    }, [selectedProject?.project?.id, bgmAsset?.id, bgmAsset?.metadata?.storage_public_url, authedJsonHeaders])

    const sfxCues = Array.isArray(bgmSfxSettings.sfx_cues) ? bgmSfxSettings.sfx_cues : []
    const sfxSubtitleIndexes = new Set(sfxCues.filter((cue: any) => cue.enabled !== false).map((cue: any) => sfxSubtitleIndex(cue, localSubtitles)).filter((index: number) => index >= 0))
    const currentSfxCue = sfxCues.find((cue: any) => cue.enabled !== false && sfxSubtitleIndex(cue, localSubtitles) === selectedSubIndex)
    const currentSfxAsset = currentSfxCue?.asset_id
        ? selectedProject?.assets?.find((asset: any) => asset.id === currentSfxCue.asset_id)
        : null


    // 7대 필수 단계 완료 여부 동적 계산 헬퍼 (주제, 기획, 대본, 이미지, 자막, TTS, 썸네일)
    const getProjectStepStatus = (proj: any, scenesList: any[] = [], currentAudio?: string, currentScript?: string, currentSubs?: any[], currentThumb?: string) => {
        const p = proj?.project || proj || {}
        if (!proj?.project && p.step_status) return p.step_status
        const payload = p.project_payload || {}
        const scenes = scenesList.length > 0 ? scenesList : (proj?.scenes || [])

        // 1. 주제 (Topic)
        const isTopicDone = Boolean(p.title || p.topic_id || payload.topic || payload.title)

        // 2. 기획 (Structure / Scenes)
        const isPlanningDone = Boolean(payload.structure || payload.pregenerated_structure || scenes.length >= 50 || p.status === 'image_prompted' || p.status === 'submitted')

        // 3. 대본 (Script)
        const isScriptDone = Boolean(payload.script || currentScript || (scenes.length > 0 && scenes.some((s: any) => s.scene_text || s.script_excerpt || s.text)))

        // Read the same saved visual/output status as the project list and admin queue.
        const { isImageDone, isVideoStepDone, videoNotRequired, uploadedAssetsCount, totalScenesCount, isTtsDone, isSubtitlesDone, isThumbnailDone } = savedStdOutputStepStatus(p, proj?.assets || [])

        const allDone = isTopicDone && isPlanningDone && isScriptDone && isImageDone && isTtsDone && isSubtitlesDone && isThumbnailDone

        return {
            isTopicDone,
            isPlanningDone,
            isScriptDone,
            isImageDone,
            isVideoStepDone,
            videoNotRequired,
            isTtsDone,
            isSubtitlesDone,
            isThumbnailDone,
            allDone,
            uploadedAssetsCount,
            totalScenesCount,
        }
    }

    // Completion uses the same seven saved steps as the row indicators.
    // A submission timestamp records history, not whether the current work is finished.
    const getListedProjectStepStatus = listedProjectStepStatus
    const completeProjects = projects.filter((project: any) => getListedProjectStepStatus(project).allDone)
    const incompleteProjects = projects.filter((project: any) => !getListedProjectStepStatus(project).allDone)
    const visibleProjects = projectsTab === 'complete' ? completeProjects : incompleteProjects

    const checkedVisibleIds = visibleProjects.map((project: any) => String(project.id)).filter(id => checkedProjectIds.includes(id))
    const deleteCheckedProjects = async () => {
        const ids = checkedVisibleIds
        if (!ids.length || deletingProjects || !confirm(`선택한 프로젝트 ${ids.length}개를 삭제하시겠습니까? 선택한 프로젝트가 목록에서 제거됩니다. 연결된 제작 기록과 원본 파일은 보존됩니다.`)) return
        setDeletingProjects(true)
        try {
            const response = await fetch('/api/std/projects', { method: 'DELETE', headers: authedJsonHeaders, body: JSON.stringify({ ids }) })
            const result = await response.json()
            if (!response.ok) throw new Error(result.error || '프로젝트를 삭제하지 못했습니다.')
            const deleted = new Set<string>(result.deletedIds || [])
            projectListGenerationRef.current++
            clearProjectListSnapshot(localStorage, projectListScopeRef.current)
            setProjects(prev => prev.filter(project => !deleted.has(String(project.id))))
            setCheckedProjectIds(prev => prev.filter(id => !deleted.has(id)))
            if (selectedProject && deleted.has(String(selectedProject.project.id))) setSelectedProject(null)
            if (deleted.size !== ids.length) alert('일부 프로젝트를 삭제하지 못했습니다. 목록을 다시 확인해 주세요.')
            refreshProjectList()
        } catch (error: any) { alert(error?.message || '프로젝트를 삭제하지 못했습니다.') }
        finally { setDeletingProjects(false) }
    }

    const activeTopicTitleKeys = useMemo(() => {
        const keys = new Set(
            projects.map(p => String(p.title || '').trim().toLowerCase().replace(/\s+/g, ''))
        )
        if (selectedProject?.project?.title) {
            keys.add(String(selectedProject.project.title).trim().toLowerCase().replace(/\s+/g, ''))
        }
        return keys
    }, [projects, selectedProject])

    const trendTopicPool = useMemo(() => {
        return topics.filter(t => {
            const topicKey = String(t.generated_title || t.topic || '').trim().toLowerCase().replace(/\s+/g, '')
            if (topicKey && activeTopicTitleKeys.has(topicKey)) return false
            if (selectedCategories.length > 0 && !selectedCategories.includes(String(t.category_name || '').trim())) return false
            if (trendLang && String(t.language || '').toLowerCase() !== trendLang) return false
            return true
        })
    }, [topics, activeTopicTitleKeys, selectedCategories, trendLang])

    // The work queue is a catalog of claimable topics, so profile preferences
    // and the trend-language selector must not hide eligible work from users.
    const topicQueuePool = useMemo(() => {
        return topics.filter(t => {
            const topicKey = String(t.generated_title || t.topic || '').trim().toLowerCase().replace(/\s+/g, '')
            return !topicKey || !activeTopicTitleKeys.has(topicKey)
        })
    }, [topics, activeTopicTitleKeys])

    const trendKeywordChips = useMemo(() => {
        const stopwords = new Set([
            '그리고', '하지만', '에서', '으로', '에게', '영상', '주제', '사연', '이야기',
            'the', 'and', 'for', 'with', 'from', 'that', 'this',
        ])
        const stats = new Map<string, { text: string; count: number; cat: string }>()

        trendTopicPool.forEach(topic => {
            const source = `${topic.generated_title || ''} ${topic.topic || ''}`
            const category = String(topic.category_name || '').trim()
            source
                .split(/[\s,./#!$%^&*;:{}=\-_`~()[\]"'“”‘’!?]+/)
                .map(token => token.trim())
                .filter(token => token.length >= 2 && !stopwords.has(token.toLowerCase()) && !/^\d+$/.test(token))
                .slice(0, 16)
                .forEach(token => {
                    const key = token.toLowerCase()
                    const prev = stats.get(key)
                    stats.set(key, {
                        text: prev?.text || token,
                        count: (prev?.count || 0) + 1,
                        cat: prev?.cat || category,
                    })
                })
        })

        return Array.from(stats.values())
            .sort((a, b) => b.count - a.count || b.text.length - a.text.length)
            .slice(0, 12)
    }, [trendTopicPool])

    const displayedTopics = useMemo(() => {
        const rawList = topicQueuePool

        // 2. 검색 및 길이 필터링
        const filtered = rawList.filter(t => {
            if (topicLengthFilter === 'short' && (t.assigned_duration_minutes || t.duration_minutes || 15) >= 15) return false
            if (topicLengthFilter === 'medium' && ((t.assigned_duration_minutes || t.duration_minutes || 15) < 15 || (t.assigned_duration_minutes || t.duration_minutes || 15) > 30)) return false
            if (topicLengthFilter === 'long' && (t.assigned_duration_minutes || t.duration_minutes || 15) <= 30) return false

            if (!topicSearchQuery) return true
            const q = topicSearchQuery.toLowerCase()
            return (t.topic || '').toLowerCase().includes(q) || (t.category_name || '').toLowerCase().includes(q) || (t.generated_title || '').toLowerCase().includes(q)
        })

        // 2. 제목 기준 고유 중복 제거
        const seenTitles = new Set<string>()
        const seenIds = new Set<string>()
        const unique: any[] = []

        for (const t of filtered) {
            const id = String(t.id || '')
            const titleKey = String(t.generated_title || t.topic || '').trim().toLowerCase().replace(/\s+/g, '')
            if (!titleKey) continue
            if (id && seenIds.has(id)) continue
            if (seenTitles.has(titleKey)) continue

            if (id) seenIds.add(id)
            seenTitles.add(titleKey)
            unique.push(t)
        }

        return unique
    }, [topicQueuePool, topicSearchQuery, topicLengthFilter])

    const missingTopicTitles = displayedTopics.filter(topic => topicSourceTitle(topic) && !localizedTopicTitle(topic, currentLocale)
        && topicTitleTranslations[JSON.stringify([currentLocale, String(topic.id), topicSourceTitle(topic)])] === undefined).slice(0, 50)
    const missingTopicTitleSignature = JSON.stringify(missingTopicTitles.map(topic => [topic.id, topicSourceTitle(topic)]))
    useEffect(() => {
        if (!token) return
        const missing = missingTopicTitles
        if (!missing.length) return
        let active = true
        let retryTimer: number | undefined
        void fetch('/api/std/topics/title-translations', {
            method: 'POST', headers: authedJsonHeaders,
            body: JSON.stringify({ locale: currentLocale, ids: missing.map(topic => Number(topic.id)) }),
        }).then(response => {
            if (!response.ok) throw new Error(`Topic title translation request failed (${response.status})`)
            return response.json()
        }).then(result => {
            if (!active) return
            if (!Array.isArray(result?.translations) || !result.translations.length) throw new Error('Incomplete topic title translations')
            setTopicTitleTranslations(previous => {
                const next = { ...previous }
                for (const item of result.translations) next[JSON.stringify([currentLocale, String(item.id), item.source])] = item.title
                return next
            })
        }).catch(error => {
            console.warn('[STD topic title translation]', error?.message || 'Request failed')
            if (active) retryTimer = window.setTimeout(() => setTopicTitleRetry(value => value + 1), 10000)
        })
        return () => { active = false; if (retryTimer) window.clearTimeout(retryTimer) }
    }, [token, missingTopicTitleSignature, currentLocale, authedJsonHeaders, topicTitleRetry])

    const translatedTopicTitle = (topic: any) => {
        const source = topicSourceTitle(topic)
        const fetched = topicTitleTranslations[JSON.stringify([currentLocale, String(topic?.id), source])]
        return localizedTopicTitle(topic, currentLocale) || (fetched !== source ? fetched : '')
    }

    const topicThumbnailUrl = (topic: any): string => {
        const structure = topic?.pregenerated_structure || topic?.structure || {}
        const scenes = [
            ...(Array.isArray(topic?.scenes) ? topic.scenes : []),
            ...(Array.isArray(topic?.pregenerated_scenes) ? topic.pregenerated_scenes : []),
            ...(Array.isArray(structure?.scenes) ? structure.scenes : []),
        ]
        const firstScene = scenes.find((scene: any) => scene?.image_url || scene?.image || scene?.thumbnail_url || scene?.metadata?.image_url)
        return sanitizeAssetUrl(
            topic?.thumbnail_url
            || topic?.thumbnail_image_url
            || topic?.image_url
            || topic?.thumb_url
            || topic?.metadata?.thumbnail_url
            || topic?.metadata?.image_url
            || firstScene?.thumbnail_url
            || firstScene?.image_url
            || firstScene?.image
            || firstScene?.metadata?.image_url
        ) || ''
    }

    const toggleSelectAll = () => {
        if (!selectedProject?.scenes) return
        if (selectedSceneIndexes.length === selectedProject.scenes.length) {
            setSelectedSceneIndexes([])
        } else {
            setSelectedSceneIndexes(selectedProject.scenes.map((_, idx) => idx))
        }
    }

    const toggleSceneSelect = (index: number) => {
        setSelectedSceneIndexes(prev => prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index])
    }

    const copyPromptText = async (text: string) => {
        try {
            await navigator.clipboard.writeText(text)
            alert(ui('프롬프트가 클립보드에 복사되었습니다!'))
        } catch {
            alert(ui('복사하지 못했습니다. 프롬프트를 펼쳐 직접 복사해 주세요.'))
        }
    }

    const copyAllPrompts = () => {
        if (!imageGridPrompts.length) return
        const text = imageGridPrompts.map((g: { grid_number?: number; prompt?: string }) => `[Grid ${g.grid_number || ''}]\n${g.prompt}`).join('\n\n')
        copyPromptText(text)
    }

    if (authChecking) {
        return (
            <main className="h-screen overflow-hidden bg-[#11141a] text-gray-200 flex flex-col" aria-busy="true">
                <div className="h-14 shrink-0 border-b border-white/10 bg-[#181d26] flex items-center px-5">
                    <span className="font-black text-sm text-white">AIR STUDIO</span>
                </div>
                <div className="flex flex-1 min-h-0">
                    <aside aria-hidden="true" className="hidden sm:flex w-56 shrink-0 flex-col gap-4 border-r border-white/10 bg-[#181d26] p-4">
                        {[0,1,2,3,4,5].map(item => <div key={item} className="h-8 rounded bg-white/5 animate-pulse" />)}
                    </aside>
                    <div role="status" className="flex-1 p-6 text-sm text-gray-400">
                        <div className="h-9 w-56 max-w-full rounded bg-white/5 animate-pulse mb-5" />
                        <div className="h-40 max-w-3xl rounded-xl bg-white/5 animate-pulse mb-4" />
                        화면을 불러오는 중입니다…
                    </div>
                </div>

                {/* 이용약관 & 개인정보처리방침 팝업 모달 */}
                {legalModalType && (
                    <div
                        onClick={() => setLegalModalType(null)}
                        className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4"
                    >
                        <div
                            onClick={e => e.stopPropagation()}
                            className="bg-[#1e293b] border border-white/15 rounded-3xl p-6 w-full max-w-lg shadow-2xl space-y-4 flex flex-col max-h-[85vh] animate-in fade-in zoom-in-95 duration-150"
                        >
                            <div className="flex items-center justify-between border-b border-white/10 pb-3">
                                <h3 className="text-base font-black text-white flex items-center gap-2">
                                    <span>{legalModalType === 'terms' ? '📜' : '🔒'}</span>
                                    <span>
                                        {legalModalType === 'terms' ? '서비스 이용약관' : '개인정보 수집 및 이용 동의'}
                                    </span>
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => setLegalModalType(null)}
                                    className="text-gray-400 hover:text-white text-lg font-bold p-1"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto bg-[#0f172a] border border-white/5 rounded-2xl p-4 text-xs text-gray-300 leading-relaxed font-sans whitespace-pre-wrap select-text">
                                {legalModalType === 'terms'
                                    ? (legalTexts.terms[currentLocale] || legalTexts.terms.ko || '이용약관을 불러오는 중입니다...')
                                    : (legalTexts.privacy[currentLocale] || legalTexts.privacy.ko || '개인정보 처리방침을 불러오는 중입니다...')}
                            </div>

                            <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (legalModalType === 'terms') setAgreedTerms(true)
                                        if (legalModalType === 'privacy') setAgreedPrivacy(true)
                                        setLegalModalType(null)
                                    }}
                                    className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-bold text-white shadow-md transition"
                                >
                                    확인 및 동의하기
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLegalModalType(null)}
                                    className="px-4 py-2.5 bg-[#334155] hover:bg-[#475569] text-gray-300 hover:text-white rounded-xl text-xs font-bold transition"
                                >
                                    닫기
                                </button>
                            </div>
                        </div>
                    </div>
                )}

            </main>
        )
    }

    // 로그인 화면 (유저앱 login.html과 100% 동일 구현)
    if (!token || !user || (isImpersonating && viewMode === 'login_form')) {
        return (
            <main className="min-h-screen bg-[#0b0f19] text-gray-100 flex flex-col items-center justify-center p-4 relative overflow-hidden font-sans">
                {isImpersonating && (
                    <div className="fixed top-0 left-0 right-0 z-50 bg-gradient-to-r from-blue-950/95 via-indigo-950/95 to-purple-950/95 border-b border-blue-500/40 px-6 py-2.5 flex flex-wrap items-center justify-between text-xs font-bold shadow-2xl backdrop-blur-md">
                        <div className="flex items-center gap-2.5">
                            <span className="px-2 py-0.5 rounded bg-blue-500 text-black text-[10px] font-black uppercase tracking-wider">Admin View</span>
                            <span className="text-white">👑 관리자 뷰어:</span>
                            <span className="text-cyan-300 font-mono font-black">{impersonateEmail}</span>
                            <span className="text-gray-400 font-normal text-[11px]">(로그인 폼 화면 조회 중)</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setViewMode('workspace')}
                                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-black transition shadow-lg shadow-blue-600/30"
                            >
                                유저 작업화면 보기 →
                            </button>
                            <button
                                type="button"
                                onClick={() => { void guardedNavigation(() => { window.location.assign('/dashboard') }) }}
                                className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-gray-300 rounded-xl text-xs font-black transition border border-white/20"
                            >
                                관리자 대시보드로 복귀
                            </button>
                        </div>
                    </div>
                )}
                {/* 배경 조명 블러 효과 */}
                <div className="absolute -right-20 -top-20 w-80 h-80 bg-blue-500/15 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute -left-20 -bottom-20 w-80 h-80 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />

                <div className={`w-full max-w-md bg-[#1e293b]/70 backdrop-blur-xl border border-white/10 rounded-3xl p-8 shadow-2xl relative z-10 ${isImpersonating ? 'mt-12' : ''}`}>
                    <div className="flex flex-col items-center">
                        {/* AIR Studio 로고 */}
                        <div className="mb-3 flex items-center justify-center">
                            <img src="/img/air_logo.png" alt="AIR Studio" className="w-20 h-20 rounded-full shadow-2xl shadow-blue-500/25 ring-2 ring-white/10" />
                        </div>
                        {/* 상단 펄스 헤더 */}
                        <div className="flex items-center gap-2 mb-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse" />
                            <span className="text-xs font-bold uppercase tracking-widest text-blue-400">AIR STUDIO</span>
                        </div>

                        {/* 4개국 언어 선택 버튼 (KO, EN, VI, TH) */}
                        <div className="flex gap-1 justify-center mb-4">
                            {(['ko', 'en', 'vi', 'th'] as const).map(lang => (
                                <button
                                    key={lang}
                                    type="button"
                                    onClick={() => setCurrentLocale(lang)}
                                    className={`text-[10px] font-bold px-2.5 py-1 rounded-lg border transition-all ${
                                        currentLocale === lang
                                            ? 'bg-blue-600/30 border-blue-500 text-blue-300 shadow'
                                            : 'border-white/10 text-gray-400 hover:text-white hover:bg-white/5'
                                    }`}
                                >
                                    {lang.toUpperCase()}
                                </button>
                            ))}
                        </div>

                        {authMode !== 'login' && <h1 className="text-2xl font-black text-white mb-6">
                            {t('auth_signup_title')}
                        </h1>}

                        {/* 탭 전환 (로그인 / 회원가입 신청) */}
                        <div className="grid grid-cols-2 gap-2 w-full mb-6">
                            <button
                                type="button"
                                onClick={() => { setAuthMode('login'); setMessage('') }}
                                className={`rounded-xl border px-4 py-2.5 text-sm font-bold transition-all ${
                                    authMode === 'login'
                                        ? 'bg-blue-600/20 text-blue-300 border-blue-500/40 shadow-sm'
                                        : 'border-white/10 text-gray-400 hover:text-gray-200'
                                }`}
                            >
                                {t('auth_tab_login')}
                            </button>
                            <button
                                type="button"
                                onClick={() => { setAuthMode('signup'); setMessage('') }}
                                className={`rounded-xl border px-4 py-2.5 text-sm font-bold transition-all ${
                                    authMode === 'signup'
                                        ? 'bg-blue-600/20 text-blue-300 border-blue-500/40 shadow-sm'
                                        : 'border-white/10 text-gray-400 hover:text-gray-200'
                                }`}
                            >
                                {t('auth_tab_signup')}
                            </button>
                        </div>

                        {/* 로그인 패널 */}
                        {authMode === 'login' ? (
                            <form onSubmit={(e) => { e.preventDefault(); signIn() }} className="w-full flex flex-col gap-4">
                                <div className="relative">
                                    <input
                                        type="email"
                                        value={email}
                                        onChange={e => setEmail(e.target.value)}
                                        className="w-full bg-[#0f172a]/80 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition-all"
                                        placeholder={t('auth_ph_email')}
                                        required
                                        autoFocus
                                    />
                                </div>

                                <div className="relative">
                                    <input
                                        type={showPw ? 'text' : 'password'}
                                        value={password}
                                        onChange={e => setPassword(e.target.value)}
                                        className="w-full bg-[#0f172a]/80 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 pr-10 transition-all"
                                        placeholder={t('auth_ph_password')}
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPw(prev => !prev)}
                                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-200 text-xs p-1"
                                    >
                                        {showPw ? '🙈' : '👁️'}
                                    </button>
                                </div>

                                {/* 아이디/비밀번호 저장 체크박스 */}
                                <div className="flex items-center gap-4 px-1 text-xs text-gray-400">
                                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={rememberEmail}
                                            onChange={e => setRememberEmail(e.target.checked)}
                                            className="rounded bg-black/40 border-white/20 text-blue-500 w-3.5 h-3.5"
                                        />
                                        <span>{t('auth_remember_id')}</span>
                                    </label>
                                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={rememberPassword}
                                            onChange={e => setRememberPassword(e.target.checked)}
                                            className="rounded bg-black/40 border-white/20 text-blue-500 w-3.5 h-3.5"
                                        />
                                        <span>{t('auth_remember_pw')}</span>
                                    </label>
                                </div>

                                {message && (
                                    <div className="text-red-400 text-xs font-semibold text-center min-h-4">
                                        {message}
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    disabled={loading || !email.trim() || !password.trim()}
                                    className="w-full rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-3.5 text-sm font-black text-white shadow-lg shadow-blue-600/30 transition-all"
                                >
                                    {loading ? t('auth_btn_logging_in') : t('auth_btn_login')}
                                </button>

                                {/* 비밀번호 찾기 */}
                                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 pt-1 text-xs font-normal text-gray-400">
                                    <button
                                        type="button"
                                        onClick={() => setForgotModalOpen(true)}
                                        className="text-xs text-gray-400 hover:text-blue-400 transition underline underline-offset-2"
                                    >
                                        {t('auth_btn_forgot')}
                                    </button>
                                    <span aria-hidden="true">·</span>
                                    <a href="/terms" target="_blank" rel="noreferrer" className="text-xs text-gray-400 hover:text-blue-400 transition underline underline-offset-2">
                                        서비스 이용약관
                                    </a>
                                    <span aria-hidden="true">·</span>
                                    <a href="/privacy" target="_blank" rel="noreferrer" className="text-xs text-gray-400 hover:text-blue-400 transition underline underline-offset-2">
                                        개인정보처리방침
                                    </a>
                                </div>
                            </form>
                        ) : (
                            /* 회원가입 패널 */
                            <form onSubmit={(e) => { e.preventDefault(); signUp() }} className="w-full space-y-3">
                                <input
                                    type="text"
                                    value={fullName}
                                    onChange={e => setFullName(e.target.value)}
                                    className="w-full bg-[#0f172a]/80 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                                    placeholder={t('auth_ph_name')}
                                    required
                                />
                                <input
                                    type="text"
                                    value={contact}
                                    onChange={e => setContact(e.target.value)}
                                    className="w-full bg-[#0f172a]/80 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                                    placeholder={t('auth_ph_contact')}
                                    required
                                />

                                {/* 이메일 입력 및 인증 코드 발송 */}
                                <div className="space-y-2">
                                    <div className="flex gap-2">
                                        <input
                                            type="email"
                                            value={email}
                                            readOnly={emailVerified}
                                            onChange={e => { setEmail(e.target.value); setEmailVerified(false); setVerifyCodeSent(false) }}
                                            className={`flex-1 bg-[#0f172a]/80 border rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none transition ${
                                                emailVerified ? 'border-emerald-500/50 bg-emerald-950/20 text-emerald-300' : 'border-white/10 focus:border-blue-500'
                                            }`}
                                            placeholder={t('auth_ph_email')}
                                            required
                                        />
                                        <button
                                            type="button"
                                            disabled={verifyLoading || !email.trim() || emailVerified}
                                            onClick={sendVerificationCode}
                                            className={`px-3.5 rounded-xl text-xs font-bold transition whitespace-nowrap border ${
                                                emailVerified
                                                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400 cursor-default'
                                                    : 'bg-blue-600/30 border-blue-500/50 text-blue-300 hover:bg-blue-600 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed'
                                            }`}
                                        >
                                            {emailVerified ? '✓ 인증됨' : (verifyLoading ? '발송 중...' : (verifyCodeSent ? '재발송' : t('auth_btn_send_verify')))}
                                        </button>
                                    </div>

                                    {/* 6자리 인증코드 입력 및 확인 영역 */}
                                    {verifyCodeSent && !emailVerified && (
                                        <div className="bg-[#020617]/70 border border-blue-500/30 rounded-xl p-2.5 space-y-2 animate-in fade-in zoom-in-95 duration-150">
                                            <div className="flex items-center justify-between text-[10px] text-gray-400">
                                                <span className="text-cyan-400 font-bold">✉️ 인증 코드 6자리를 입력하세요</span>
                                                <span className="text-amber-400 font-mono font-bold">
                                                    ⏱️ {Math.floor(verifyTimer / 60).toString().padStart(2, '0')}:{(verifyTimer % 60).toString().padStart(2, '0')}
                                                </span>
                                            </div>
                                            <div className="flex gap-2">
                                                <input
                                                    type="text"
                                                    maxLength={6}
                                                    value={verifyCodeInput}
                                                    onChange={e => setVerifyCodeInput(e.target.value)}
                                                    className="flex-1 bg-[#0f172a] border border-white/20 rounded-lg px-3 py-1.5 text-xs text-white font-mono tracking-widest text-center focus:outline-none focus:border-cyan-400"
                                                    placeholder="123456"
                                                />
                                                <button
                                                    type="button"
                                                    disabled={verifyLoading || verifyCodeInput.trim().length < 6}
                                                    onClick={confirmVerificationCode}
                                                    className="px-4 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 rounded-lg text-xs font-bold text-white transition"
                                                >
                                                    {verifyLoading ? '확인 중...' : '확인'}
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {verifyMsg && (
                                        <div className={`text-[11px] font-bold text-center ${emailVerified ? 'text-emerald-400' : 'text-cyan-300'}`}>
                                            {verifyMsg}
                                        </div>
                                    )}
                                </div>

                                <input
                                    type="text"
                                    value={nationality}
                                    onChange={e => setNationality(e.target.value)}
                                    className="w-full bg-[#0f172a]/80 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                                    placeholder={t('auth_ph_country')}
                                />

                                <div className="relative">
                                    <input
                                        type={showRegPw ? 'text' : 'password'}
                                        value={password}
                                        onChange={e => setPassword(e.target.value)}
                                        className="w-full bg-[#0f172a]/80 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 pr-9"
                                        placeholder={t('auth_ph_password')}
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowRegPw(prev => !prev)}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-200 text-xs p-1"
                                    >
                                        {showRegPw ? '🙈' : '👁️'}
                                    </button>
                                </div>

                                {/* 비밀번호 5대 규칙 체크 */}
                                <div className="bg-[#020617]/50 border border-white/5 rounded-xl p-2.5 text-[10px] flex flex-wrap gap-x-3 gap-y-1">
                                    <span className={`flex items-center gap-1 ${password.length >= 8 ? 'text-emerald-400 font-bold' : 'text-gray-500'}`}>
                                        {t('auth_rule_8chars')}
                                    </span>
                                    <span className={`flex items-center gap-1 ${/[A-Z]/.test(password) ? 'text-emerald-400 font-bold' : 'text-gray-500'}`}>
                                        {t('auth_rule_upper')}
                                    </span>
                                    <span className={`flex items-center gap-1 ${/[a-z]/.test(password) ? 'text-emerald-400 font-bold' : 'text-gray-500'}`}>
                                        {t('auth_rule_lower')}
                                    </span>
                                    <span className={`flex items-center gap-1 ${/[0-9]/.test(password) ? 'text-emerald-400 font-bold' : 'text-gray-500'}`}>
                                        {t('auth_rule_number')}
                                    </span>
                                    <span className={`flex items-center gap-1 ${/[!@#$%^&*(),.?":{}|<>]/.test(password) ? 'text-emerald-400 font-bold' : 'text-gray-500'}`}>
                                        {t('auth_rule_special')}
                                    </span>
                                </div>

                                <div className="relative">
                                    <input
                                        type={showRegPwConfirm ? 'text' : 'password'}
                                        value={passwordConfirm}
                                        onChange={e => setPasswordConfirm(e.target.value)}
                                        className="w-full bg-[#0f172a]/80 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 pr-9"
                                        placeholder={t('auth_ph_pw_confirm')}
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowRegPwConfirm(prev => !prev)}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-200 text-xs p-1"
                                    >
                                        {showRegPwConfirm ? '🙈' : '👁️'}
                                    </button>
                                </div>

                                <input
                                    type="text"
                                    value={referrer}
                                    onChange={e => setReferrer(e.target.value)}
                                    className="w-full bg-[#0f172a]/80 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                                    placeholder={t('auth_ph_referral')}
                                />

                                {/* 선호 영상 주제 멀티 셀렉트 */}
                                <div className="bg-[#020617]/50 border border-white/5 rounded-xl p-3 space-y-2">
                                    <div className="text-[11px] font-bold text-gray-300">{t('auth_label_topics')}</div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {STD_OFFICIAL_CATEGORIES.map(item => {
                                            const active = signupCategories.includes(item.name)
                                            return (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => {
                                                        if (active) {
                                                            setSignupCategories(prev => prev.filter(c => c !== item.name))
                                                        } else {
                                                            setSignupCategories(prev => [...prev, item.name])
                                                        }
                                                    }}
                                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                                        active
                                                            ? 'bg-blue-600/40 text-blue-300 border-blue-500 shadow-sm'
                                                            : 'bg-[#0f172a] text-gray-400 border-white/5 hover:text-white hover:border-white/20'
                                                    }`}
                                                >
                                                    {t(item.key, item.name)}
                                                </button>
                                            )
                                        })}
                                    </div>
                                </div>

                                {/* 약관 동의 & 전문 보기 팝업 */}
                                <div className="space-y-2 text-[11px] text-gray-400 pt-1">
                                    <div className="flex items-center justify-between">
                                        <label className="flex items-center gap-2 cursor-pointer select-none">
                                            <input
                                                type="checkbox"
                                                checked={agreedTerms}
                                                onChange={e => setAgreedTerms(e.target.checked)}
                                                className="rounded bg-black/40 border-white/20 text-blue-500 w-3.5 h-3.5"
                                            />
                                            <span className={agreedTerms ? 'text-blue-300 font-bold' : ''}>{t('auth_agree_terms')}</span>
                                        </label>
                                        <div className="flex shrink-0 items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => setLegalModalType('terms')}
                                                className="text-[10px] text-cyan-400 hover:text-cyan-300 underline font-bold px-1 py-0.5"
                                            >
                                                [전문 보기]
                                            </button>
                                            <a
                                                href="/terms"
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-[10px] text-cyan-400 hover:text-cyan-300 underline font-bold px-1 py-0.5"
                                            >
                                                [웹페이지]
                                            </a>
                                        </div>
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <label className="flex items-center gap-2 cursor-pointer select-none">
                                            <input
                                                type="checkbox"
                                                checked={agreedPrivacy}
                                                onChange={e => setAgreedPrivacy(e.target.checked)}
                                                className="rounded bg-black/40 border-white/20 text-blue-500 w-3.5 h-3.5"
                                            />
                                            <span className={agreedPrivacy ? 'text-blue-300 font-bold' : ''}>{t('auth_agree_privacy')}</span>
                                        </label>
                                        <div className="flex shrink-0 items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => setLegalModalType('privacy')}
                                                className="text-[10px] text-cyan-400 hover:text-cyan-300 underline font-bold px-1 py-0.5"
                                            >
                                                [전문 보기]
                                            </button>
                                            <a
                                                href="/privacy"
                                                target="_blank"
                                                rel="noreferrer"
                                                className="text-[10px] text-cyan-400 hover:text-cyan-300 underline font-bold px-1 py-0.5"
                                            >
                                                [웹페이지]
                                            </a>
                                        </div>
                                    </div>
                                </div>

                                {message && (
                                    <div className="p-2.5 bg-red-500/10 border border-red-500/30 rounded-xl text-xs text-red-400 text-center">
                                        {message}
                                    </div>
                                )}

                                <button
                                    type="submit"
                                    disabled={loading || !agreedTerms || !agreedPrivacy}
                                    className="w-full rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-3 text-xs font-bold text-white shadow-lg shadow-blue-600/30 transition-all"
                                >
                                    {loading ? t('auth_btn_signing_up') : t('auth_btn_signup')}
                                </button>
                            </form>
                        )}
                    </div>
                </div>

                {/* 비밀번호 찾기 모달 */}
                {forgotModalOpen && (
                    <div
                        onClick={() => setForgotModalOpen(false)}
                        className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                    >
                        <div
                            onClick={e => e.stopPropagation()}
                            className="bg-[#1e293b] border border-white/10 rounded-2xl p-6 w-full max-w-sm shadow-2xl space-y-4"
                        >
                            <div className="flex items-center justify-between">
                                <h2 className="text-base font-bold text-white">{t('auth_forgot_title')}</h2>
                                <button
                                    type="button"
                                    onClick={() => setForgotModalOpen(false)}
                                    className="text-gray-400 hover:text-white text-lg"
                                >
                                    ✕
                                </button>
                            </div>
                            <p className="text-xs text-gray-400 leading-relaxed whitespace-pre-line">
                                {t('auth_forgot_desc')}
                            </p>
                            <input
                                type="email"
                                value={forgotEmail}
                                onChange={e => setForgotEmail(e.target.value)}
                                className="w-full bg-[#0f172a] border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                                placeholder={t('auth_ph_email')}
                            />
                            {forgotMsg && (
                                <div className="text-xs text-emerald-400 font-bold text-center">
                                    {forgotMsg}
                                </div>
                            )}
                            <button
                                type="button"
                                onClick={async () => {
                                    if (!forgotEmail.trim()) return
                                    try {
                                        setForgotMsg('처리 중...')
                                        const res = await fetch('/api/std/forgot-password', {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({ email: forgotEmail.trim() }),
                                        })
                                        const data = await res.json().catch(() => ({}))
                                        if (data.success) {
                                            setForgotMsg(data.message || '임시 비밀번호가 발급되었습니다.')
                                        } else {
                                            setForgotMsg('❌ ' + (data.error || '발급 실패'))
                                        }
                                    } catch (err: any) {
                                        setForgotMsg('❌ ' + (err?.message || '네트워크 오류'))
                                    }
                                }}
                                disabled={!forgotEmail.trim()}
                                className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-xl text-xs font-bold text-white shadow transition"
                            >
                                {t('auth_btn_send_temp_pw')}
                            </button>
                        </div>
                    </div>
                )}

                {/* 이용약관 & 개인정보처리방침 팝업 모달 */}
                {legalModalType && (
                    <div
                        onClick={() => setLegalModalType(null)}
                        className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4"
                    >
                        <div
                            onClick={e => e.stopPropagation()}
                            className="bg-[#1e293b] border border-white/15 rounded-3xl p-6 w-full max-w-lg shadow-2xl space-y-4 flex flex-col max-h-[85vh] animate-in fade-in zoom-in-95 duration-150"
                        >
                            <div className="flex items-center justify-between border-b border-white/10 pb-3">
                                <h3 className="text-base font-black text-white flex items-center gap-2">
                                    <span>{legalModalType === 'terms' ? '📜' : '🔒'}</span>
                                    <span>
                                        {legalModalType === 'terms' ? '서비스 이용약관' : '개인정보 수집 및 이용 동의'}
                                    </span>
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => setLegalModalType(null)}
                                    className="text-gray-400 hover:text-white text-lg font-bold p-1"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto bg-[#0f172a] border border-white/5 rounded-2xl p-4 text-xs text-gray-300 leading-relaxed font-sans whitespace-pre-wrap select-text">
                                {legalModalType === 'terms'
                                    ? (legalTexts.terms[currentLocale] || legalTexts.terms.ko || '이용약관을 불러오는 중입니다...')
                                    : (legalTexts.privacy[currentLocale] || legalTexts.privacy.ko || '개인정보 처리방침을 불러오는 중입니다...')}
                            </div>

                            <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (legalModalType === 'terms') setAgreedTerms(true)
                                        if (legalModalType === 'privacy') setAgreedPrivacy(true)
                                        setLegalModalType(null)
                                    }}
                                    className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-bold text-white shadow-md transition"
                                >
                                    확인 및 동의하기
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLegalModalType(null)}
                                    className="px-4 py-2.5 bg-[#334155] hover:bg-[#475569] text-gray-300 hover:text-white rounded-xl text-xs font-bold transition"
                                >
                                    닫기
                                </button>
                            </div>
                        </div>
                    </div>
                )}

            </main>
        )
    }

    const sidebarAccount = (
        <div className="std-sidebar-account flex min-w-0 flex-1 items-center justify-between gap-2">
            <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">{user?.full_name || '사용자'}</div>
                <div className="text-[10px] text-gray-400 truncate">{user?.email}</div>
            </div>
            <button type="button" onClick={signOut} title="로그아웃" aria-label="로그아웃"
                className="shrink-0 p-1.5 rounded text-gray-400 hover:bg-red-500/10 hover:text-red-400">
                <LogOut className="h-3.5 w-3.5" />
            </button>
        </div>
    )
    const sidebarProgress = (() => {
        const status = getProjectStepStatus(selectedProject, selectedProject?.scenes || [], audioResultUrl, customScriptText, localSubtitles, thumbBgUrl)
        const steps = [
        { id: 'topics', label: ui("주제"), isDone: status.isTopicDone },
        { id: 'topics', label: ui("기획"), isDone: status.isPlanningDone },
        { id: 'script_gen', label: ui("대본"), isDone: status.isScriptDone },
        { id: 'image_gen', label: t('nav_image'), isDone: status.isVideoStepDone ?? status.isImageDone, notRequired: status.videoNotRequired },
        { id: 'subtitle_vrew', label: isWuxiaMovingtoon(selectedProject?.project) ? '음성·연출' : ui("자막"), isDone: status.isSubtitlesDone },
        { id: 'thumbnail', label: ui("썸네일"), isDone: status.isThumbnailDone },
        ]
        return (
        <div className="std-sidebar-progress grid grid-cols-6 gap-1 px-2 py-3 border-b border-white/5 text-[10px] text-gray-400 font-medium">
            {steps.map((step, idx) => {
                const isCurrent = currentNav === step.id
                return (
                    <button
                        key={idx}
                        onClick={() => { setCurrentNav(step.id as any); setMobileMenuOpen(false) }}
                        className={`flex flex-col items-center gap-0.5 transition-colors ${
                            isCurrent ? 'text-blue-400 font-bold' : 'hover:text-gray-200'
                        }`}
                    >
                        <div aria-label={step.isDone ? ui('완료') : ui('미완료')} className={`w-3.5 h-3.5 lg:w-4 lg:h-4 flex items-center justify-center font-bold ${
                            step.isDone
                                ? 'rounded-full bg-emerald-500 text-black shadow-sm text-[8px] lg:text-[9px]'
                                : 'rounded-full bg-white/10 text-gray-500 border border-white/20 text-[8px] lg:text-[9px]'
                        }`}>
                            {step.isDone ? '✓' : '○'}
                        </div>
                        <span className={`text-[9px] lg:text-[10px] ${step.isDone ? 'text-gray-200' : 'text-gray-500'}`}>{step.label}</span>
                    </button>
                )
            })}
        </div>
        )
    })()
    const sidebarTtsReadiness = (closeMobileMenu = false) => currentNav === 'subtitle_vrew' ? (
        <StdTtsReadinessNotice
            locale={currentLocale}
            compact
            subtitles={localSubtitles}
            busy={(generatingTts || backgroundTtsActive)}
            voices={voiceNameById}
            readiness={subtitleTtsReadiness(localSubtitles, isSubtitleDialogue, selectedVoice)}
            missingSpeakerIndexes={missingSpeakerSubtitleIndexes(localSubtitles, aiDialogueParts, subtitleSpeakers)}
            onJump={index => {
                selectSubtitleBlock(index, false)
                if (closeMobileMenu) setMobileMenuOpen(false)
                requestAnimationFrame(() => {
                    const row = document.querySelector<HTMLElement>(`[data-subtitle-index="${index}"]`)
                    row?.focus({ preventScroll: true })
                    row?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                })
            }}
        />
    ) : null

    return (
        <div className={`h-[100dvh] overflow-hidden bg-[#11141a] text-gray-200 flex flex-col font-sans text-xs select-none ${currentNav === 'subtitle_vrew' && selectedProject ? 'std-subtitle-workspace' : ''}`}>
            {subtitleNavigationBusy && <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60" role="dialog" aria-modal="true" aria-label={ui('변경사항 저장 중')} aria-busy="true" tabIndex={-1} ref={navigationBusyPanelRef} onKeyDown={event => { if (event.key === 'Tab') event.preventDefault() }}>
                <div role="status" aria-live="polite" className="rounded-xl border border-white/20 bg-[#1c2027] p-6 text-sm text-white">{ui('변경사항을 저장한 뒤 이동합니다. 잠시 기다려 주세요.')}</div>
            </div>}
            <StdBackgroundTts projectId={selectedProject?.project?.id || ''} projectTitle={selectedProject?.project?.title || ''}
                headers={authedJsonHeaders} locale={currentLocale} refreshKey={ttsJobRefreshKey}
                onBusy={setBackgroundTtsActive} onNotice={setTtsNotice}
                onComplete={() => { refreshProjectList(); if (selectedProject && !['dirty', 'saving', 'error'].includes(subtitleSaveState)) void openProjectAfterSave(selectedProject.project.id, undefined, undefined, true) }} />
            <StdTtsNotice notice={ttsNotice} locale={currentLocale} onDismiss={() => {
                if (ttsNotice?.background && ttsNotice.jobId && ttsNotice.phase !== 'running') {
                    acknowledgeTtsNotice(window.localStorage, ttsNotice.projectId, ttsNotice.jobId)
                }
                setTtsNotice(null)
            }} />
            {currentNav === 'subtitle_vrew' && (hasSubtitleTranslationFailure || Boolean(subtitleTranslationError)) && !translationFailureNoticeDismissed && <div role="status" className="fixed bottom-4 right-4 z-[81] w-[min(420px,calc(100vw-32px))] rounded-xl border border-amber-400/60 bg-[#17212d] p-4 text-sm text-white shadow-2xl">일부 자막을 번역하지 못했습니다. 해당 줄의 ↻ 번역 버튼으로 다시 번역할 수 있습니다.<button type="button" className="mt-3 w-full rounded-lg bg-white/10 px-3 py-2" onClick={() => setTranslationFailureNoticeDismissed(true)}>확인</button></div>}
            <StdSubmissionNotice notice={renderSubmissionNotice} locale={currentLocale} onDismiss={() => setRenderSubmissionNotice(null)} />
            {topicProjectOpen && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-6"
                    onClick={() => setTopicProjectOpen(false)}
                >
                    <div
                        className="bg-[#161a22] border border-white/10 rounded-2xl w-full max-w-7xl max-h-[92dvh] sm:max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
                        onClick={e => e.stopPropagation()}
                    >
                        {/* 팝업 헤더 */}
                        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-6 sm:py-4 border-b border-white/10 bg-[#181d26] shrink-0">
                            <div className="grid min-w-0 grid-cols-1 xl:grid-cols-[auto_minmax(0,1fr)] items-center gap-3 sm:gap-4">
                                <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                                <h2 className="text-base font-bold text-white flex items-center gap-2 whitespace-nowrap">
                                    <span>📁</span>
                                    <span>프로젝트 목록</span>
                                </h2>
                                {/* 미완료 / 완료 탭 */}
                                <div className="flex items-center gap-1 bg-[#12151b] border border-white/10 rounded-lg p-0.5">
                                    <button
                                        type="button"
                                        onClick={() => { setProjectsTab('incomplete'); setCheckedProjectIds([]) }}
                                        className={`px-3 py-2 sm:py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition-all ${
                                            projectsTab === 'incomplete'
                                                ? 'bg-blue-600 text-white shadow'
                                                : 'text-gray-400 hover:text-white'
                                        }`}
                                    >
                                        미완료 <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                                            projectsTab === 'incomplete' ? 'bg-white/20 text-white' : 'bg-white/10 text-gray-400'
                                        }`}>{projectsRefreshing && !projects.length ? '…' : projectsLoadError && !projects.length ? '—' : incompleteProjects.length}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { setProjectsTab('complete'); setCheckedProjectIds([]) }}
                                        className={`px-3 py-2 sm:py-1 rounded-md text-[11px] font-bold whitespace-nowrap transition-all ${
                                            projectsTab === 'complete'
                                                ? 'bg-emerald-600 text-white shadow'
                                                : 'text-gray-400 hover:text-white'
                                        }`}
                                    >
                                        완료 <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                                            projectsTab === 'complete' ? 'bg-white/20 text-white' : 'bg-white/10 text-gray-400'
                                        }`}>{projectsRefreshing && !projects.length ? '…' : projectsLoadError && !projects.length ? '—' : completeProjects.length}</span>
                                    </button>
                                </div>
                                </div>
                                {/* 항상 같은 높이를 확보해 안내가 바뀌어도 헤더와 목록이 움직이지 않도록 한다. */}
                                <div className="h-16 min-w-0 overflow-y-auto text-xs leading-4" data-project-list-notice>
                                    {projectsLoadError ? (
                                        <div role="alert" className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-amber-200">
                                            {projectsLoadError}{projects.length > 0 && ' 표시된 목록은 이전에 불러온 상태입니다.'}
                                            <button type="button" disabled={loading} className="ml-3 underline disabled:opacity-50" onClick={refreshProjectList}>다시 불러오기</button>
                                        </div>
                                    ) : projectsRefreshing ? (
                                        <div role="status" className="py-1 text-gray-400">
                                            {projects.length > 0 ? '저장된 목록을 표시하고 있습니다. 최신 상태 확인 중…' : '프로젝트 목록을 불러오고 있습니다…'}
                                        </div>
                                    ) : null}
                                </div>
                            </div>
                            <div className="flex items-center gap-2 sm:gap-3">
                            <button type="button" disabled={projectsRefreshing} onClick={refreshProjectList} className="rounded-lg border border-white/10 px-3 py-2 font-bold whitespace-nowrap text-gray-300 hover:bg-white/5 disabled:opacity-40">{ui('새로고침')}</button>
                            <button type="button" disabled={!checkedVisibleIds.length || deletingProjects} onClick={() => void deleteCheckedProjects()} className="rounded-lg bg-red-600 px-3 py-2 font-bold whitespace-nowrap text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40">{deletingProjects ? '삭제 중…' : `선택 삭제 (${checkedVisibleIds.length})`}</button>
                            <button
                                type="button"
                                onClick={() => setTopicProjectOpen(false)}
                                className="w-8 h-8 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition text-sm font-bold"
                                aria-label="닫기"
                            >
                                ✕
                            </button>
                            </div>
                        </div>

                        {/* 팝업 바디 (테이블) */}
                        <div className="overflow-y-auto min-h-0 flex-1 p-3 sm:p-6">
                            <div className="space-y-3 md:hidden">
                                <label className="flex min-h-10 items-center gap-3 px-1 text-sm text-gray-300">
                                    <input type="checkbox" aria-label="현재 목록 전체 선택" disabled={deletingProjects || !visibleProjects.length} checked={visibleProjects.length > 0 && checkedVisibleIds.length === visibleProjects.length} onChange={e => setCheckedProjectIds(e.target.checked ? visibleProjects.map((project: any) => String(project.id)) : [])} className="h-5 w-5 rounded bg-[#1c2027] border-gray-600" />
                                    {ui('전체 선택')}
                                </label>
                                {visibleProjects.map((p: any) => {
                                    const status = getListedProjectStepStatus(p)
                                    const translated = projectTitleTranslations[JSON.stringify([currentLocale, p.id, p.title])]
                                    const localizedTitle = localizedProjectTitle(p, currentLocale) || (translated !== p.title ? translated : '')
                                    const thumbnailCandidates = projectListThumbnailCandidates(p, isImpersonating ? impersonateEmail : null)
                                    const thumbnail = thumbnailCandidates[0]
                                    const steps = [
                                        { label: ui('주제'), done: status.isTopicDone }, { label: ui('기획'), done: status.isPlanningDone },
                                        { label: ui('대본'), done: status.isScriptDone }, { label: t('nav_image'), done: status.isVideoStepDone ?? status.isImageDone, skipped: status.videoNotRequired },
                                        { label: 'TTS', done: status.isTtsDone }, { label: ui('자막'), done: status.isSubtitlesDone }, { label: ui('썸네일'), done: status.isThumbnailDone },
                                    ]
                                    const canSubmit = status.allDone || Boolean(p.shared_submission)
                                    const renderState = p.render_pending ? ui('작업 중') : p.render_needs_audio ? ui('TTS 재생성 필요') : null
                                    const submitting = submittingProjectId === String(p.id)
                                    return (
                                        <article key={p.id} className="rounded-xl border border-gray-700 bg-[#1c2027] p-3">
                                            <div className="flex items-start gap-3">
                                                <input type="checkbox" aria-label={`${p.title} 선택`} disabled={deletingProjects} checked={checkedProjectIds.includes(String(p.id))} onChange={e => setCheckedProjectIds(prev => e.target.checked ? [...prev, String(p.id)] : prev.filter(id => id !== String(p.id)))} className="mt-1 h-5 w-5 shrink-0 rounded bg-[#14181f] border-gray-600" />
                                                <button type="button" onClick={() => { openProject(p.id); setTopicProjectOpen(false) }} className="flex min-w-0 flex-1 items-start gap-3 text-left">
                                                    <span className="relative flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-[#14181f] text-gray-600">
                                                        <ImageIcon className="h-5 w-5" />
                                                        {thumbnail && <img key={thumbnailCandidates.join('|')} src={thumbnail} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover" onError={event => advanceProjectListThumbnail(event.currentTarget, thumbnailCandidates)} />}
                                                    </span>
                                                    <span className="min-w-0 flex-1">
                                                        <span className="flex flex-wrap items-center gap-2 text-[11px] text-gray-400"><span className="rounded-full border border-indigo-500/30 bg-indigo-500/20 px-2 py-0.5 font-bold text-indigo-300">{topicUi(String(p.category_name || '').trim() || '미분류')}</span><span>#{p.topic_queue_id ?? '—'}</span></span>
                                                        <span className="mt-1 block break-words text-sm font-bold leading-5 text-gray-100">{p.title}</span>
                                                        {localizedTitle && <span className="mt-1 block break-words text-xs leading-4 text-gray-400">{localizedTitle}</span>}
                                                    </span>
                                                </button>
                                            </div>
                                            <div className="mt-3 grid grid-cols-7 gap-1 border-t border-white/5 pt-3">
                                                {steps.map(step => <div key={step.label} className="min-w-0 text-center"><div className={`text-sm font-bold ${step.done || step.skipped ? 'text-emerald-500' : 'text-gray-600'}`} aria-label={`${step.label}: ${step.done ? ui('완료') : ui('미완료')}`}>{step.done ? '●' : '○'}</div><div className="truncate text-[10px] text-gray-400">{step.label}</div></div>)}
                                            </div>
                                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2 text-[11px] text-gray-400">
                                                <span>{ui('수정일')} {formatProjectListDate(p.updated_at)} {Number(p.latest_render_version) > 0 && <span className="ml-1 text-cyan-300">v{p.latest_render_version}</span>}</span>
                                                {p.has_saved_render && (
                                                    <a href={`/std?tab=render&projectId=${encodeURIComponent(p.id)}`} target="_blank" rel="noopener noreferrer"
                                                        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 font-bold text-cyan-200">
                                                        <Play className="h-3 w-3" aria-hidden="true" />{ui('최종본 재생')}
                                                    </a>
                                                )}
                                                <button type="button" disabled={Boolean(submittingProjectId) || Boolean(renderState) || (!p.submitted_at && !canSubmit)} onClick={() => p.submitted_at ? reopenProjectForRerender(String(p.id)) : submitProject(String(p.id))} className="min-h-9 rounded-lg border border-indigo-400/40 bg-indigo-500/15 px-3 font-bold text-indigo-200 disabled:opacity-40">{renderState || (submitting ? ui('처리 중…') : p.submitted_at ? '↻ Re' : ui('렌더'))}</button>
                                            </div>
                                        </article>
                                    )
                                })}
                                {!projectsRefreshing && !projectsLoadError && visibleProjects.length === 0 && <div className="py-10 text-center text-gray-500">{projectsTab === 'complete' ? '완료된 프로젝트가 없습니다.' : '미완료 프로젝트가 없습니다.'}</div>}
                            </div>
                            <div className="hidden md:block bg-[#1c2027] rounded-xl border border-gray-700 overflow-x-auto shadow-2xl">
                                <table className="w-full text-left text-xs divide-y divide-gray-700 min-w-[1080px]">
                                    <thead className="bg-[#181d26] text-gray-400 font-medium text-[11px] sticky top-0 z-10">
                                        <tr>
                                            <th className="px-1 py-2.5 w-[68px] text-center">{ui("썸네일")}</th>
                                            <th className="px-3 py-2.5 w-10 text-center">
                                                <input type="checkbox" aria-label="현재 목록 전체 선택" disabled={deletingProjects || !visibleProjects.length} checked={visibleProjects.length > 0 && checkedVisibleIds.length === visibleProjects.length} onChange={e => setCheckedProjectIds(e.target.checked ? visibleProjects.map((project: any) => String(project.id)) : [])} className="w-4 h-4 rounded bg-[#1c2027] border-gray-600 cursor-pointer" />
                                            </th>
                                            <th className="px-3 py-2.5 w-32 text-center">카테고리</th>
                                            <th className="px-2 py-2.5 w-20 text-center">토픽번호</th>
                                            <th className="px-2 py-2.5 w-24 text-center">시작일</th>
                                            <th className="px-2 py-2.5 w-24 text-center">수정일</th>
                                            <th className="px-3 py-2.5">영상 제목</th>
                                            <th className="px-1 py-2.5 w-12 text-center">{ui("주제")}</th>
                                            <th className="px-1 py-2.5 w-12 text-center">{ui("기획")}</th>
                                            <th className="px-1 py-2.5 w-12 text-center">{ui("대본")}</th>
                                            <th className="px-1 py-2.5 w-12 text-center">{t('nav_image')}</th>
                                            <th className="px-1 py-2.5 w-12 text-center">TTS</th>
                                            <th className="px-1 py-2.5 w-12 text-center">{ui("자막")}</th>
                                            <th className="px-1 py-2.5 w-12 text-center">{ui("썸네일")}</th>
                                            <th className="px-2 py-2.5 w-24 text-center text-cyan-300 font-black tracking-wide">렌더</th>
                                            <th className="px-2 py-2.5 w-16 text-center">비고</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-800 bg-[#1c2027]">
                                        {visibleProjects.map((p: any, idx: number) => {
                                            const isSelectedProj = selectedProject?.project?.id === p.id
                                            const translatedTitle = projectTitleTranslations[JSON.stringify([currentLocale, p.id, p.title])]
                                            const localizedTitle = localizedProjectTitle(p, currentLocale) || (translatedTitle !== p.title ? translatedTitle : '')
                                            const projectCatName = String(p.category_name || '').trim() || '미분류'
                                            const projectThumbnailCandidates = projectListThumbnailCandidates(p, isImpersonating ? impersonateEmail : null)
                                            const projectThumbnailUrl = projectThumbnailCandidates[0]
                                            const latestSubmittedVersion = Number(p.latest_render_version) || 0
                                            const isRenderSuccessHighlighted = renderSubmissionNotice?.phase === 'success' && renderSubmissionNotice.projectId === String(p.id)
                                            return (
                                                <tr
                                                    key={p.id || idx}
                                                    onClick={() => {
                                                        openProject(p.id)
                                                        setTopicProjectOpen(false)
                                                    }}
                                                    className={`transition cursor-pointer group ${
                                                        isRenderSuccessHighlighted
                                                            ? 'bg-emerald-500/10 ring-1 ring-inset ring-emerald-400/50 shadow-[0_0_22px_rgba(16,185,129,0.18)]'
                                                            : 'hover:bg-[#14181f]'
                                                    }`}
                                                >
                                                    <td className="px-0.5 py-0 text-center">
                                                        <div className="relative w-16 h-9 rounded border border-white/10 bg-[#14181f] text-gray-600 flex items-center justify-center mx-auto overflow-hidden">
                                                            <ImageIcon className="w-3.5 h-3.5" />
                                                            {projectThumbnailUrl && <img key={projectThumbnailCandidates.join('|')} src={projectThumbnailUrl} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover"
                                                                onError={event => advanceProjectListThumbnail(event.currentTarget, projectThumbnailCandidates)} />}
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-2 text-center" onClick={e => e.stopPropagation()}>
                                                        <input type="checkbox" aria-label={`${p.title} 선택`} disabled={deletingProjects} checked={checkedProjectIds.includes(String(p.id))} onChange={e => setCheckedProjectIds(prev => e.target.checked ? [...prev, String(p.id)] : prev.filter(id => id !== String(p.id)))} className="w-4 h-4 rounded bg-[#14181f] border-gray-600 cursor-pointer" />
                                                    </td>
                                                    <td className="px-3 py-2 text-center whitespace-nowrap">
                                                        <span className="inline-block px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                                                            {topicUi(projectCatName)}
                                                        </span>
                                                    </td>
                                                    <td className="px-2 py-2 text-center text-gray-300 font-mono text-[11px] whitespace-nowrap">
                                                        {p.topic_queue_id ?? p.project_payload?.topic_queue_id ?? p.source_payload?.topic_queue_id ?? '—'}
                                                    </td>
                                                    <td className="px-2 py-2 text-center text-gray-400 font-mono text-[11px] whitespace-nowrap">
                                                        {formatProjectListDate(p.created_at)}
                                                    </td>
                                                    <td className="px-2 py-2 text-center text-gray-400 font-mono text-[11px] whitespace-nowrap">
                                                        {formatProjectListDate(p.updated_at)}
                                                    </td>
                                                    <td className="px-3 py-2 text-gray-300 max-w-sm font-medium group-hover:text-blue-400 transition-colors" title={localizedTitle ? `${p.title}\n${localizedTitle}` : p.title}>
                                                        <div className="max-w-sm truncate">{p.title}</div>
                                                        {localizedTitle && <div className="mt-1 max-w-sm whitespace-normal break-words text-[11px] font-normal leading-4 text-gray-400">{localizedTitle}</div>}
                                                    </td>
                                                    {/* 7단계 상태 원형 인디케이터 (주제, 기획, 대본, 이미지, 자막, TTS, 썸네일) */}
                                                    {(() => {
                                                        const pStatus = getListedProjectStepStatus(p)
                                                        const isSubmitted = Boolean(p.submitted_at)
                                                        const hasSharedSubmission = Boolean(p.shared_submission)
                                                        const submitBlockers = [
                                                            !pStatus.isPlanningDone ? '기획' : '',
                                                            !pStatus.isScriptDone ? '대본' : '',
                                                            !pStatus.isImageDone ? '필수 영상/이미지' : '',
                                                            !pStatus.isTtsDone ? 'TTS' : '',
                                                            !pStatus.isSubtitlesDone ? '자막' : '',
                                                            !pStatus.isThumbnailDone ? '썸네일' : '',
                                                        ].filter(Boolean)
                                                        return (
                                                            <>
                                                                <td className="px-1 py-2 text-center">
                                                                    <span className={pStatus.isTopicDone ? 'text-emerald-500 font-bold text-sm' : 'text-gray-600 text-sm'}>
                                                                        {pStatus.isTopicDone ? '●' : '○'}
                                                                    </span>
                                                                </td>
                                                                <td className="px-1 py-2 text-center">
                                                                    <span className={pStatus.isPlanningDone ? 'text-emerald-500 font-bold text-sm' : 'text-gray-600 text-sm'}>
                                                                        {pStatus.isPlanningDone ? '●' : '○'}
                                                                    </span>
                                                                </td>
                                                                <td className="px-1 py-2 text-center">
                                                                    <span className={pStatus.isScriptDone ? 'text-emerald-500 font-bold text-sm' : 'text-gray-600 text-sm'}>
                                                                        {pStatus.isScriptDone ? '●' : '○'}
                                                                    </span>
                                                                </td>
                                                                <td className="px-1 py-2 text-center">
                                                                    <span aria-label={(pStatus.isVideoStepDone ?? pStatus.isImageDone) ? ui('완료') : ui('미완료')} className={(pStatus.isVideoStepDone ?? pStatus.isImageDone) ? 'text-emerald-500 font-bold text-sm' : 'text-gray-600 text-sm'}>
                                                                        {(pStatus.isVideoStepDone ?? pStatus.isImageDone) ? '●' : '○'}
                                                                    </span>
                                                                </td>
                                                                <td className="px-1 py-2 text-center">
                                                                    <span className={pStatus.isTtsDone ? 'text-emerald-500 font-bold text-sm' : 'text-gray-600 text-sm'}>
                                                                        {pStatus.isTtsDone ? '●' : '○'}
                                                                    </span>
                                                                </td>
                                                                <td className="px-1 py-2 text-center">
                                                                    <span className={pStatus.isSubtitlesDone ? 'text-emerald-500 font-bold text-sm' : 'text-gray-600 text-sm'}>
                                                                        {pStatus.isSubtitlesDone ? '●' : '○'}
                                                                    </span>
                                                                </td>
                                                                <td className="px-1 py-2 text-center">
                                                                    <span className={pStatus.isThumbnailDone ? 'text-emerald-500 font-bold text-sm' : 'text-gray-600 text-sm'}>
                                                                        {pStatus.isThumbnailDone ? '●' : '○'}
                                                                    </span>
                                                                </td>
                                                                {/* 제출 버튼 컬럼 */}
                                                                <td className="px-2 py-2 text-center" onClick={e => e.stopPropagation()}>
                                                                    {p.has_saved_render && (
                                                                        <div className="mb-1">
                                                                            <a href={`/std?tab=render&projectId=${encodeURIComponent(p.id)}`} target="_blank" rel="noopener noreferrer"
                                                                                className="mx-auto inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2 py-1.5 font-bold text-cyan-200 hover:bg-cyan-500/20">
                                                                                <Play className="h-3 w-3" aria-hidden="true" />{ui('최종본 재생')}
                                                                            </a>
                                                                        </div>
                                                                    )}
                                                                    {p.render_pending || p.render_needs_audio ? (
                                                                        <span className="text-xs text-amber-300">{p.render_pending ? ui('작업 중') : ui('TTS 재생성 필요')}</span>
                                                                    ) : isSubmitted ? (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => reopenProjectForRerender(String(p.id))}
                                                                            disabled={Boolean(submittingProjectId)}
                                                                            className={`mx-auto inline-flex h-7 w-[52px] items-center justify-center gap-1 rounded-lg border text-[11px] font-black shadow-sm transition active:scale-95 disabled:opacity-50 ${
                                                                                isRenderSuccessHighlighted
                                                                                    ? 'border-emerald-300/70 bg-emerald-500/25 text-emerald-100 shadow-emerald-500/30 ring-2 ring-emerald-300/40 animate-pulse'
                                                                                    : 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200 shadow-indigo-950/30 hover:border-indigo-300/70 hover:bg-indigo-500/30 hover:text-white'
                                                                            }`}
                                                                            title="현재 저장된 프로젝트의 새 렌더 버전을 요청합니다. 필수 조건을 다시 확인합니다."
                                                                        >
                                                                            {isRenderSuccessHighlighted ? (
                                                                                <Check className="h-3.5 w-3.5 animate-in zoom-in-50 duration-150" />
                                                                            ) : (
                                                                                <RefreshCw className={`h-3.5 w-3.5 ${submittingProjectId === String(p.id) ? 'animate-spin' : ''}`} />
                                                                            )}
                                                                            <span>{isRenderSuccessHighlighted ? 'OK' : 'Re'}</span>
                                                                        </button>
                                                                    ) : submittingProjectId === String(p.id) ? (
                                                                        <button
                                                                            disabled
                                                                            className="w-7 h-7 rounded-lg flex items-center justify-center bg-amber-500/20 text-amber-300 border border-amber-400/50 shadow-md mx-auto cursor-wait transition-all"
                                                                            title="제출 준비 중: 생성 이미지 보관 및 원격 렌더 큐 등록을 진행하고 있습니다."
                                                                        >
                                                                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                                        </button>
                                                                    ) : (pStatus.allDone || hasSharedSubmission) ? (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => submitProject(String(p.id))}
                                                                            disabled={Boolean(submittingProjectId)}
                                                                            className={`w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-50 disabled:cursor-wait text-white font-black border shadow-lg ring-2 cursor-pointer mx-auto active:scale-95 transition-all ${
                                                                                isRenderSuccessHighlighted
                                                                                    ? 'bg-emerald-500 border-emerald-200/80 shadow-emerald-500/50 ring-emerald-200/70 animate-bounce'
                                                                                    : 'bg-blue-600 hover:bg-blue-500 border-white/60 shadow-blue-500/50 ring-white/60 animate-pulse'
                                                                            }`}
                                                                            title={hasSharedSubmission
                                                                                ? '공동 작업 제출 확인: 클릭하면 중복 렌더 없이 제출 완료로 처리됩니다.'
                                                                                : '소재 준비 완료 · 저장된 원본과 렌더 조건 확인 후 제출'}
                                                                        >
                                                                            {isRenderSuccessHighlighted ? (
                                                                                <Check className="h-3.5 w-3.5" />
                                                                            ) : (
                                                                                <span className="text-sm font-black leading-none text-white drop-shadow">⏎</span>
                                                                            )}
                                                                        </button>
                                                                    ) : (
                                                                        <button
                                                                            disabled
                                                                            className="w-7 h-7 rounded-lg flex items-center justify-center bg-white/10 text-gray-400 border border-white/10 opacity-80 cursor-not-allowed mx-auto transition-all"
                                                                            title={`${submitBlockers.join(', ') || '필수 단계'} 완료 후 제출할 수 있습니다.`}
                                                                        >
                                                                            <span className="text-xs font-bold leading-none text-gray-400">⏎</span>
                                                                        </button>
                                                                    )}
                                                                </td>
                                                                <td className="px-2 py-2 text-center font-mono text-[11px] font-bold text-cyan-300">
                                                                    {latestSubmittedVersion > 0 ? `v${latestSubmittedVersion}` : ''}
                                                                </td>
                                                            </>
                                                        )
                                                    })()}
                                                </tr>
                                            )
                                        })}
                                        {!projectsRefreshing && !projectsLoadError && visibleProjects.length === 0 && (
                                            <tr>
                                                <td colSpan={16} className="px-4 py-10 text-center text-xs text-gray-500">
                                                    {projectsTab === 'complete' ? '완료된 프로젝트가 없습니다.' : '미완료 프로젝트가 없습니다.'}
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {isImpersonating && (
                <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 border-b border-cyan-500/30 px-6 py-2 flex flex-wrap items-center justify-between text-xs font-bold z-40 shrink-0 shadow-lg">
                    <div className="flex items-center gap-2.5">
                        <span className="px-2 py-0.5 rounded bg-cyan-400 text-black text-[10px] font-black uppercase tracking-wider">Admin View</span>
                        <span className="text-white">👑 관리자 뷰어:</span>
                        <span className="text-cyan-300 font-mono font-black">{impersonateEmail}</span>
                        <span className="text-gray-400 font-normal text-[11px]">(유저 시점 작업 화면 조회 중)</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setViewMode('login_form')}
                            className="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-cyan-300 border border-cyan-500/30 rounded-lg text-xs font-bold transition"
                        >
                            로그인 폼 화면 보기
                        </button>
                        <button
                            type="button"
                            onClick={() => { void guardedNavigation(() => { window.location.assign('/dashboard') }) }}
                            className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-black transition shadow"
                        >
                            관리자 대시보드로 복귀
                        </button>
                    </div>
                </div>
            )}
            {/* 모바일 상단 네비게이션 헤더 (md 미만 모바일 전용) */}
            <div className="md:hidden flex items-center justify-between px-3 py-2 bg-[#161a22] border-b border-white/10 shrink-0 z-30 shadow-md">
                <div className="flex items-center gap-2 min-w-0">
                    <button
                        type="button"
                        onClick={() => setMobileMenuOpen(true)}
                        title={ui("메뉴 열기")}
                        aria-label={ui("메뉴 열기")}
                        className="p-1.5 rounded-lg border border-white/15 bg-white/5 text-gray-200 hover:bg-white/10 hover:text-white transition-colors shrink-0"
                    >
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M4 6h16M4 12h16M4 18h16" />
                        </svg>
                    </button>
                    <div className="flex items-center gap-1.5 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse shrink-0" />
                        <span className="text-xs font-black tracking-wider text-blue-400 shrink-0">AIR</span>
                        <span className="text-xs text-gray-400 font-bold">·</span>
                        <button
                            type="button"
                            onClick={openProjectList}
                            className="text-xs font-bold text-gray-200 truncate hover:text-blue-300 transition-colors text-left"
                            title={getProjectSyncedTitle(selectedProject) || t('nav_topics') || ui('주제')}
                        >
                            {getProjectSyncedTitle(selectedProject) || t('nav_topics') || ui('주제')}
                        </button>
                    </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={() => setMobileMenuOpen(true)}
                        className="flex items-center gap-1 px-2 py-1 rounded-md border border-white/10 bg-white/5 text-[11px] text-gray-300 font-bold hover:bg-white/10 active:scale-95 transition-all"
                        title={ui("언어")}
                    >
                        <img
                            src={`/flags/${currentLocale === 'ko' ? 'kr' : currentLocale === 'en' ? 'gb' : currentLocale === 'vi' ? 'vn' : 'th'}.svg`}
                            alt=""
                            aria-hidden="true"
                            width={20}
                            height={14}
                            className="block h-3.5 w-5 rounded-[1px] object-cover"
                        />
                        <span className="uppercase text-[10px] text-gray-400">{currentLocale}</span>
                    </button>
                </div>
            </div>

            {/* 2. 메인 2열 레이아웃: 사이드바 + 메인 작업 공간 */}
            <div className="flex-1 flex overflow-hidden relative">
                {/* 모바일 드로어 사이드바 (모바일 햄버거 메뉴 열림 시) */}
                {mobileMenuOpen && (
                    <div
                        className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 md:hidden flex animate-in fade-in duration-200"
                        onClick={() => setMobileMenuOpen(false)}
                    >
                        <aside
                            className="w-64 max-w-[82vw] h-full bg-[#161a22] border-r border-white/10 flex flex-col shadow-2xl animate-in slide-in-from-left duration-200"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="p-3 border-b border-white/10 flex items-center justify-between">
                                {sidebarAccount}
                                <button
                                    type="button"
                                    onClick={() => setMobileMenuOpen(false)}
                                    className="p-1.5 text-gray-400 hover:text-white rounded-lg text-sm font-bold bg-white/5 active:scale-95 transition-all ml-1"
                                    title={ui("닫기")}
                                    aria-label={ui("닫기")}
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="p-3 border-b border-white/5 space-y-2.5 text-[11px]">
                                <div className="flex items-center justify-between text-gray-400">
                                    <span>{ui("언어")}</span>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setCurrentLocale('ko')}
                                            aria-label="한국어"
                                            aria-pressed={currentLocale === 'ko'}
                                            className={`rounded p-1.5 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${currentLocale === 'ko' ? 'bg-blue-500/20 ring-2 ring-blue-400 border border-blue-400/40' : 'opacity-70 hover:opacity-100 border border-transparent'}`}
                                            title="한국어"
                                        >
                                            <img src="/flags/kr.svg" alt="한국어" aria-hidden="true" width={24} height={16} className="block h-4 w-6 rounded-[1px] object-cover" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setCurrentLocale('en')}
                                            aria-label="English"
                                            aria-pressed={currentLocale === 'en'}
                                            className={`rounded p-1.5 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${currentLocale === 'en' ? 'bg-blue-500/20 ring-2 ring-blue-400 border border-blue-400/40' : 'opacity-70 hover:opacity-100 border border-transparent'}`}
                                            title="English"
                                        >
                                            <img src="/flags/gb.svg" alt="English" aria-hidden="true" width={24} height={16} className="block h-4 w-6 rounded-[1px] object-cover" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setCurrentLocale('vi')}
                                            aria-label="Tiếng Việt"
                                            aria-pressed={currentLocale === 'vi'}
                                            className={`rounded p-1.5 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${currentLocale === 'vi' ? 'bg-blue-500/20 ring-2 ring-blue-400 border border-blue-400/40' : 'opacity-70 hover:opacity-100 border border-transparent'}`}
                                            title="Tiếng Việt"
                                        >
                                            <img src="/flags/vn.svg" alt="Tiếng Việt" aria-hidden="true" width={24} height={16} className="block h-4 w-6 rounded-[1px] object-cover" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setCurrentLocale('th')}
                                            aria-label="ภาษาไทย"
                                            aria-pressed={currentLocale === 'th'}
                                            className={`rounded p-1.5 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${currentLocale === 'th' ? 'bg-blue-500/20 ring-2 ring-blue-400 border border-blue-400/40' : 'opacity-70 hover:opacity-100 border border-transparent'}`}
                                            title="ภาษาไทย"
                                        >
                                            <img src="/flags/th.svg" alt="ภาษาไทย" aria-hidden="true" width={24} height={16} className="block h-4 w-6 rounded-[1px] object-cover" />
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div className="p-3 border-b border-white/5 bg-[#13171e]">
                                <button type="button" onClick={() => { openProjectList(); setMobileMenuOpen(false) }}
                                    className="w-full rounded-lg border border-blue-400/40 bg-blue-500/15 px-3 py-2 text-left text-sm font-bold text-blue-200 hover:bg-blue-500/25">
                                    {projectTitleContent(selectedProject, t('nav_topics') || ui('주제'))}
                                </button>
                            </div>

                            {sidebarProgress}
                    <nav className="std-sidebar-hidden-scrollbar flex-1 px-2 py-1 space-y-0 overflow-y-auto text-xs">
                                {[
                                    ...((canUseScriptWorker(user?.email) && !isImpersonating) ? [{ id: 'script_worker', label: '대본워커' }] : []),
                            { id: 'topic_submissions', label: t('nav_topic_submissions') },
                                    { id: 'topics', label: t('nav_topics') },
                                    { id: 'image_gen', label: t('nav_image') },
                                    { id: 'subtitle_vrew', label: isWuxiaMovingtoon(selectedProject?.project) ? '음성·연출' : t('nav_subtitles') },
                                    { id: 'thumbnail', label: t('nav_thumbnail') },
                                    { id: 'template', label: t('nav_template') },
                                    { id: 'settings', label: t('nav_settings') },
                                ].map((item) => {
                                    const active = currentNav === item.id
                                    return (
                                        <button
                                            key={item.id}
                                            onClick={() => {
                                                setCurrentNav(item.id as any)
                                                setMobileMenuOpen(false)
                                            }}
                                            className={`w-full flex items-center justify-between px-3 py-1 rounded text-left transition-all font-medium ${
                                                active
                                                    ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30 font-bold shadow-sm'
                                                    : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
                                            }`}
                                        >
                                            <span>{item.label}</span>
                                        </button>
                                    )
                                })}
                                {sidebarTtsReadiness(true)}
                            </nav>

                            <div className="p-3 border-t border-white/5 text-[11px] text-gray-400 flex items-center gap-1.5 font-mono">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                <span>{ui("연결됨")} {STD_BUILD_LABEL}</span>
                            </div>
                        </aside>
                    </div>
                )}

                {/* 데스크톱 좌측 고정 사이드바 (md 이상에서만 표시) */}
                <StdCollapsibleSidebar locale={currentLocale}>
                    <div className="p-3 border-b border-white/10">{sidebarAccount}</div>
                    <div className="p-3 border-b border-white/5 space-y-2 text-[11px]">
                        <div className="flex items-center justify-between text-gray-400">
                            <span>{ui("언어")}</span>
                            <div className="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setCurrentLocale('ko')}
                                    aria-label="한국어"
                                    aria-pressed={currentLocale === 'ko'}
                                    className={`rounded p-1 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${currentLocale === 'ko' ? 'bg-blue-500/15 ring-1 ring-blue-400' : 'opacity-70 hover:opacity-100'}`}
                                    title="한국어"
                                >
                                    <img src="/flags/kr.svg" alt="" aria-hidden="true" width={24} height={16} className="block h-4 w-6 rounded-[1px]" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCurrentLocale('en')}
                                    aria-label="English"
                                    aria-pressed={currentLocale === 'en'}
                                    className={`rounded p-1 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${currentLocale === 'en' ? 'bg-blue-500/15 ring-1 ring-blue-400' : 'opacity-70 hover:opacity-100'}`}
                                    title="English"
                                >
                                    <img src="/flags/gb.svg" alt="" aria-hidden="true" width={24} height={16} className="block h-4 w-6 rounded-[1px]" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCurrentLocale('vi')}
                                    aria-label="Tiếng Việt"
                                    aria-pressed={currentLocale === 'vi'}
                                    className={`rounded p-1 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${currentLocale === 'vi' ? 'bg-blue-500/15 ring-1 ring-blue-400' : 'opacity-70 hover:opacity-100'}`}
                                    title="Tiếng Việt"
                                >
                                    <img src="/flags/vn.svg" alt="" aria-hidden="true" width={24} height={16} className="block h-4 w-6 rounded-[1px]" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setCurrentLocale('th')}
                                    aria-label="ภาษาไทย"
                                    aria-pressed={currentLocale === 'th'}
                                    className={`rounded p-1 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${currentLocale === 'th' ? 'bg-blue-500/15 ring-1 ring-blue-400' : 'opacity-70 hover:opacity-100'}`}
                                    title="ภาษาไทย"
                                >
                                    <img src="/flags/th.svg" alt="" aria-hidden="true" width={24} height={16} className="block h-4 w-6 rounded-[1px]" />
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="p-3 border-b border-white/5 bg-[#13171e]">
                        <button type="button" onClick={() => { openProjectList(); setMobileMenuOpen(false) }}
                            className="w-full rounded-lg border border-blue-400/40 bg-blue-500/15 px-3 py-2 text-left text-sm font-bold text-blue-200 hover:bg-blue-500/25">
                            {projectTitleContent(selectedProject, t('nav_topics') || ui('주제'))}
                        </button>
                    </div>

                    {sidebarProgress}
                    <nav className="std-sidebar-hidden-scrollbar flex-1 px-2 py-1 space-y-0 overflow-y-auto text-xs">
                        {[
                            ...((canUseScriptWorker(user?.email) && !isImpersonating) ? [{ id: 'script_worker', label: '대본워커' }] : []),
                            { id: 'topic_submissions', label: t('nav_topic_submissions') },
                            { id: 'topics', label: t('nav_topics') },
                            { id: 'image_gen', label: t('nav_image') },
                            { id: 'subtitle_vrew', label: isWuxiaMovingtoon(selectedProject?.project) ? '음성·연출' : t('nav_subtitles') },
                            { id: 'thumbnail', label: t('nav_thumbnail') },
                            { id: 'template', label: t('nav_template') },
                            { id: 'settings', label: t('nav_settings') },
                        ].map((item) => {
                            const active = currentNav === item.id
                            return (
                                <button
                                    key={item.id}
                                    onClick={() => setCurrentNav(item.id as any)}
                                    className={`w-full flex items-center justify-between px-3 py-1 rounded text-left transition-all font-medium ${
                                        active
                                            ? 'bg-blue-600/20 text-blue-400 border border-blue-500/30 font-bold shadow-sm'
                                            : 'text-gray-400 hover:text-gray-200 hover:bg-white/5'
                                    }`}
                                >
                                    <span>{item.label}</span>
                                </button>
                            )
                        })}
                        {sidebarTtsReadiness()}
                    </nav>

                    <div className="p-3 border-t border-white/5 text-[11px] text-gray-400 flex items-center gap-1.5 font-mono">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>{ui("연결됨")} {STD_BUILD_LABEL}</span>
                    </div>
                </StdCollapsibleSidebar>

                {/* 우측 메인 작업 화면 (모바일 패딩 및 너비 최적화) */}
                <main className={`min-w-0 flex-1 flex flex-col bg-[#14181f] space-y-3 sm:space-y-6 ${
                    currentNav === 'subtitle_vrew'
                        ? 'px-2 pb-2 pt-0.5 sm:px-5 sm:pb-5 sm:pt-[5px] md:px-6 md:pb-6 md:pt-1.5 overflow-y-auto lg:pb-0 lg:overflow-hidden'
                        : 'p-2 sm:p-5 md:p-6 overflow-y-auto'
                }`}>
                    {!selectedProject && ['image_gen', 'subtitle_vrew', 'thumbnail'].includes(currentNav) && (
                        <div role={projectLoading || loading ? 'status' : 'alert'} className="rounded-xl border border-white/10 bg-[#1c2129] p-6 text-gray-200">
                            <p>{projectLoading || loading
                                ? ({ ko: '프로젝트를 불러오는 중입니다…', en: 'Loading project…', vi: 'Đang tải dự án…', th: 'กำลังโหลดโปรเจกต์…' }[currentLocale])
                                : message || ({ ko: '프로젝트를 불러오지 못했습니다. 다시 시도해 주세요.', en: 'Could not load the project. Please try again.', vi: 'Không thể tải dự án. Vui lòng thử lại.', th: 'ไม่สามารถโหลดโปรเจกต์ได้ โปรดลองอีกครั้ง' }[currentLocale])}</p>
                            {!projectLoading && !loading && (
                                <button className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-white" onClick={() => {
                                    const projectId = readUrlProjectId() || projects[0]?.id
                                    if (projectId) void openProject(projectId)
                                    else openProjectList()
                                }}>
                                    {{ ko: '다시 불러오기', en: 'Reload project', vi: 'Tải lại dự án', th: 'โหลดโปรเจกต์อีกครั้ง' }[currentLocale]}
                                </button>
                            )}
                        </div>
                    )}
                    {/* [자막 생성 탭 (유저앱 subtitle_gen.html과 100% 동일 구현)] */}
                    {selectedProject && currentNav === 'image_gen' && <StdHorizontalWebtoonMode project={selectedProject.project} headers={authedJsonHeaders} onSaved={()=>openProject(selectedProject.project.id,undefined,undefined,true)}/>}
                    {selectedProject && isNonverbalProject(selectedProject.project) && ['script_plan','script_gen','tts','subtitle_vrew'].includes(currentNav) && <StdNonverbalPlan project={selectedProject.project} headers={authedJsonHeaders} locale={currentLocale} onApplied={() => void openProject(selectedProject.project.id, undefined, undefined, true)} />}
                    {currentNav === 'subtitle_vrew' && selectedProject && !isNonverbalProject(selectedProject.project) && (() => {
                        const isVrewSubtitleMode = true
                        const wuxiaMode = isWuxiaMovingtoon(selectedProject.project)
                        const currentSub = localSubtitles[selectedSubIndex] || localSubtitles[0] || {
                            id: 'sub-0',
                            scene_number: 1,
                            start_time: '0.0',
                            end_time: '5.0',
                            start_num: 0.0,
                            end_num: 5.0,
                            text: '장례식이 끝난 뒤, 남편은 아내가 삼십 년 동안 숨겨온 낡은 편지를 발견했습니다.',
                            image_url: selectedProject?.scenes?.[0]?.image_url || '',
                            video_url: selectedProject?.scenes?.[0]?.video_url || null,
                            is_hook_zone: true,
                        }
                        const narrationSubtitleCount = localSubtitles.filter(isSubtitleNarration).length
                        const canFinalizeSubtitlesAndTts = localSubtitles.length > 0
                            && dialogueSpeakerProgress.confirmed === dialogueSpeakerProgress.total
                            && hasDistinctDialogueVoiceAssignment()
                        const selectedSubtitleSceneGroup = subtitleSceneGroups.find(group => (
                            selectedSubtitleSceneNumbers.includes(Number(group.scene_number))
                        ))
                        const selectedNarrationSubtitle = localSubtitles.find((subtitle, index) => (
                            selectedSubtitleSceneNumbers.includes(Number(subtitle.scene_number)) && isSubtitleNarration(subtitle, index)
                        ))
                        const selectedSubtitleSceneVoiceId = String(selectedNarrationSubtitle?.voice_id || selectedVoice)
                        const selectedSubtitleBlockVoiceId = String(
                            localSubtitles[selectedSubtitleBlockIndexes[0]]?.voice_id
                            || selectedVoice
                        )
                        const allSubtitleScenesSelected = displayedSubtitleSceneGroups.length > 0 && displayedSubtitleSceneGroups.every(group => (
                            selectedSubtitleSceneNumbers.includes(Number(group.scene_number))
                        ))
                        const hasSelectedSubtitleSections = selectedSubtitleSceneNumbers.length > 0
                        const narrationVoiceId = isVoiceStudioVoice(vrewNarrationVoice) ? vrewNarrationVoice : 'gemini:Charon'
                        const narrationVoiceName = voiceNameById.get(narrationVoiceId) || narrationVoiceId.replace('gemini:', '')
                        return (
                        <div className="space-y-3 w-full flex flex-col lg:h-full lg:min-h-0 lg:overflow-hidden">
                            {/* 1. 상단 2줄 스타일 툴바 (설치형 유저앱과 100% 동일 + 모바일 오밀조밀 최적화 & 숨김/펼침) */}
                            <div className={`${wuxiaMode ? 'hidden' : 'flex'} std-subtitle-controls relative z-30 bg-[#1c2027] border border-white/10 rounded-lg sm:rounded-xl p-2 sm:p-2.5 shadow-md flex-col gap-2 shrink-0 overflow-visible`}>
                                {/* 모바일 전용 상단 패널 숨김/펼침 토글 바 (기본값: 숨김 ▲) */}
                                <div className="flex md:hidden items-center justify-between gap-2 border-b border-white/5 pb-1.5">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[11px] font-bold text-gray-300 truncate">
                                            {ui("자막·성우 스타일")}
                                        </span>
                                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 truncate">
                                            {narrationVoiceName} · {subFontSize}%
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setMobileSubtitlePanelOpen(!mobileSubtitlePanelOpen)}
                                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-[11px] font-bold text-cyan-300 hover:bg-cyan-500/20 active:scale-95 transition-all shrink-0 shadow-sm"
                                        title={mobileSubtitlePanelOpen ? "스타일 패널 숨기기" : "스타일 패널 펼치기"}
                                        aria-expanded={mobileSubtitlePanelOpen}
                                    >
                                        {mobileSubtitlePanelOpen ? (
                                            <>
                                                <span className="text-xs">▼</span>
                                                <span>{ui("숨김")}</span>
                                            </>
                                        ) : (
                                            <>
                                                <span className="text-xs">▲</span>
                                                <span>{ui("펼침")}</span>
                                            </>
                                        )}
                                    </button>
                                </div>

                                {/* 패널 본문: 모바일에서는 토글 상태에 따라 노출(기본 숨김), 데스크톱(md 이상) 상시 노출 */}
                                <div className={`${mobileSubtitlePanelOpen ? 'flex' : 'hidden md:flex'} flex-col gap-2`}>
                                    {/* 1행: 안정성 | 대본복구 | 템플릿 | 프리셋관리 | 글자색/테두리색 */}
                                    <div className="flex items-center gap-x-2 gap-y-1.5 flex-wrap">
                                        {isVrewSubtitleMode && (
                                            <>
                                                <div className="flex items-center gap-1 rounded-lg border border-purple-400/20 bg-[#14181f] px-2 py-1 shrink-0">
                                                    <span className="whitespace-nowrap text-[10px] font-black text-gray-200">
                                                        {t('sub_stability')}
                                                    </span>
                                                    <input
                                                        type="number"
                                                        min="0.0"
                                                        max="1.0"
                                                        step="0.05"
                                                        value={elStability}
                                                        onChange={e => setElStability(String(Math.max(0, Math.min(1, Number(e.target.value) || 0))))}
                                                        className="h-5 w-11 rounded border border-gray-600 bg-[#0f131a] text-center text-[10px] text-white outline-none focus:border-purple-400"
                                                        title={t('sub_stability')}
                                                    />
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={restoreOriginalWorkerScript}
                                                    className="flex h-7 items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 text-[11px] font-bold text-amber-300 transition hover:bg-amber-500/20 shrink-0"
                                                >
                                                    <RefreshCw size={12} />
                                                    {ui("대본")}
                                                </button>
                                                <div className="hidden sm:block w-px h-5 bg-white/10 shrink-0" />
                                            </>
                                        )}
                                        {/* 템플릿 선택 & 새로고침 */}
                                        <div className="flex items-center gap-1 shrink-0">
                                            <select
                                                value={selectedImageTemplatePreset}
                                                onChange={e => handleSelectImageTemplatePreset(e.target.value)}
                                                className="text-[11px] font-medium bg-[#1c2027]/50 border border-indigo-500/40 rounded-md py-1 px-2 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                                            >
                                                <option value="" className="bg-[#1c2027] text-white">
                                                    {ui("템플릿")}
                                                </option>
                                                {templatePresets.map(preset => (
                                                    <option key={preset.id} value={preset.id} className="bg-[#1c2027] text-white">
                                                        {preset.name}
                                                    </option>
                                                ))}
                                            </select>
                                            <button
                                                type="button"
                                                onClick={loadTemplatePresetsFromStorage}
                                                className="h-7 w-7 inline-flex items-center justify-center text-gray-400 hover:text-white border border-gray-700 hover:bg-[#0a0f1d] rounded transition-all shrink-0"
                                                title={ui("새로고침")}
                                            >
                                                <RefreshCw size={12} />
                                            </button>
                                        </div>

                                        <div className="hidden sm:block w-px h-5 bg-white/10 shrink-0" />

                                        {/* 프리셋 관리: 선택 / 삭제 / 새 프리셋명 / 저장 (모바일에서도 오밀조밀 인라인 구성) */}
                                        <div className="flex items-center gap-1 flex-wrap sm:flex-nowrap shrink-0">
                                            <select
                                                value={selectedSubPreset}
                                                onChange={e => handleApplySubtitlePreset(e.target.value)}
                                                className="text-[11px] font-medium bg-[#1c2027]/50 border border-gray-600 rounded-md py-1 px-1.5 text-white focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer max-w-[140px]"
                                            >
                                                <option value="">{t('sub_select_preset')}</option>
                                                {subPresetList.map(p => (
                                                    <option key={p.name} value={p.name} className="bg-[#1c2027] text-white">
                                                        {p.name}
                                                    </option>
                                                ))}
                                            </select>
                                            <button
                                                type="button"
                                                onClick={handleDeleteSubtitlePreset}
                                                className="inline-flex h-7 w-7 items-center justify-center rounded border border-red-900/50 text-red-400 transition-all hover:bg-red-900 hover:text-white shrink-0"
                                                title={t('btn_delete')}
                                                aria-label={t('btn_delete')}
                                            >
                                                <Trash2 size={12} />
                                            </button>
                                            <input
                                                type="text"
                                                value={newSubPresetName}
                                                onChange={e => setNewSubPresetName(e.target.value)}
                                                placeholder={t('sub_new_preset_name')}
                                                className="text-[11px] bg-[#14181f] border border-white/10 rounded px-1.5 py-1 text-white w-20 focus:outline-none focus:ring-1 focus:ring-blue-500"
                                            />
                                            <button
                                                type="button"
                                                onClick={handleSaveSubtitlePreset}
                                                className="inline-flex h-7 w-7 items-center justify-center rounded border border-gray-600 bg-transparent text-white transition-all hover:bg-[#0a0f1d] shrink-0"
                                                title={t('btn_save')}
                                                aria-label={t('btn_save')}
                                            >
                                                <Save size={12} />
                                            </button>
                                        </div>

                                        <div className="hidden sm:block w-px h-5 bg-white/10 shrink-0" />

                                        {/* 글자색 / 테두리색 */}
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <div className="flex items-center gap-1 bg-[#14181f] px-1.5 py-0.5 rounded border border-gray-600/50">
                                                <input
                                                    type="color"
                                                    value={subTextColor}
                                                    onChange={e => {
                                                        const value = e.target.value
                                                        setSubTextColor(value)
                                                        persistSubtitleRenderSettings({ subTextColor: value })
                                                    }}
                                                    className="w-5 h-5 p-0 bg-transparent border-0 rounded cursor-pointer"
                                                    title={ui("글자색")}
                                                />
                                                <span className="text-[9px] text-gray-400">{t('sub_text_color_short')}</span>
                                            </div>
                                            <div className="flex items-center gap-1 bg-[#14181f] px-1.5 py-0.5 rounded border border-gray-600/50">
                                                <input
                                                    type="color"
                                                    value={subStrokeColor}
                                                    onChange={e => {
                                                        const value = e.target.value
                                                        setSubStrokeColor(value)
                                                        persistSubtitleRenderSettings({ subStrokeColor: value })
                                                    }}
                                                    className="w-5 h-5 p-0 bg-transparent border-0 rounded cursor-pointer"
                                                    title={ui("테두리색")}
                                                />
                                                <span className="text-[9px] text-gray-400">{t('sub_outline_short')}</span>
                                            </div>
                                            <div className="flex items-center gap-0.5 bg-[#14181f] px-1.5 py-0.5 rounded border border-gray-600/50">
                                                <input
                                                    type="number"
                                                    value={subStrokeWidth}
                                                    onChange={e => {
                                                        const value = e.target.value
                                                        setSubStrokeWidth(value)
                                                        persistSubtitleRenderSettings({ subStrokeWidth: value })
                                                    }}
                                                    className="w-9 text-center text-[11px] bg-transparent text-white focus:outline-none"
                                                    aria-label="Subtitle outline width"
                                                    min="0"
                                                    max="50"
                                                    step="0.5"
                                                />
                                                <span className="text-[9px] text-gray-400">px</span>
                                                <span className="text-[9px] text-gray-500 ml-0.5">{t('sub_outline_short')}</span>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 2행: 폰트 & 크기 & 자간 & 최대글자수 | 글자색/테두리색 | 테두리 두께 & Y 위치 | 배경 바 */}
                                    <div className="flex items-center gap-x-2 gap-y-1.5 flex-wrap border-t border-white/5 pt-2">
                                        {/* 폰트 & 크기 & 자간 & 최대글자수 */}
                                        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                                            <select
                                                value={subFontFamily}
                                                onChange={e => {
                                                    const value = e.target.value
                                                    setSubFontFamily(value)
                                                    persistSubtitleRenderSettings({ subFontFamily: value })
                                                }}
                                                className="text-[11px] bg-[#1c2027]/50 border border-gray-600 rounded-md py-1 px-1.5 text-white font-bold focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer w-28 sm:w-32"
                                            >
                                                {!SUBTITLE_FONTS.includes(subFontFamily) && (
                                                    <option value={subFontFamily}>{subFontFamily} (Windows)</option>
                                                )}
                                                {SUBTITLE_FONTS.map(font => (
                                                    <option key={font} value={font} style={{ fontFamily: font }} className="bg-[#1c2027] text-white">
                                                        {subtitleFontLabel(font, currentLocale)}
                                                    </option>
                                                ))}
                                            </select>
                                            <div className="flex items-center gap-0.5 bg-[#14181f] px-1.5 py-0.5 rounded border border-gray-600/50">
                                                <input
                                                    type="number"
                                                    value={subFontSize}
                                                    onChange={e => {
                                                        const value = e.target.value
                                                        setSubFontSize(value)
                                                        persistSubtitleRenderSettings({ subFontSize: value })
                                                    }}
                                                    className="w-10 text-center text-[11px] bg-transparent text-white focus:outline-none"
                                                    step="0.1"
                                                    min="1"
                                                    max="20"
                                                    title={ui('글자 크기 (%)')}
                                                />
                                                <span className="text-[10px] text-gray-400">%</span>
                                                <span className="text-[9px] text-gray-500 ml-0.5">{ui("크기")}</span>
                                            </div>
                                            <div className="flex items-center gap-0.5 bg-[#14181f] px-1.5 py-0.5 rounded border border-gray-600/50">
                                                <input
                                                    type="number"
                                                    value={subLineSpacing}
                                                    onChange={e => {
                                                        const value = e.target.value
                                                        setSubLineSpacing(value)
                                                        persistSubtitleRenderSettings({ subLineSpacing: value })
                                                    }}
                                                    className="w-10 text-center text-[11px] bg-transparent text-white focus:outline-none"
                                                    step="0.05"
                                                    min="-0.5"
                                                    max="1.5"
                                                    title={ui("자간/행간 비율")}
                                                />
                                                <span className="text-[9px] text-gray-500 ml-0.5">{ui("줄간격")}</span>
                                            </div>
                                            <div className="flex items-center gap-0.5 bg-[#14181f] px-1.5 py-0.5 rounded border border-gray-600/50">
                                                <input
                                                    type="number"
                                                    value={subMaxChars}
                                                    onChange={e => {
                                                        const value = e.target.value
                                                        setSubMaxChars(value)
                                                        persistSubtitleRenderSettings({ subMaxChars: value })
                                                    }}
                                                    className="w-8 text-center text-[11px] bg-transparent text-white focus:outline-none"
                                                    min="20"
                                                    max="40"
                                                    title={ui("한 자막 최대 글자 수 (롱폼)")}
                                                />
                                                <span className="text-[9px] text-gray-500 ml-0.5">{ui("최대글자수")}</span>
                                            </div>
                                        </div>

                                        <div className="hidden sm:block w-px h-5 bg-white/10 shrink-0" />

                                        {/* 테두리 두께 & Y 위치 */}
                                        <div className="flex items-center gap-1 shrink-0">

                                            <div className="flex items-center gap-0.5 bg-[#14181f] px-1 py-0.5 rounded border border-gray-600/50">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const value = Math.max(0, subPosY + 1)
                                                        setSubPosY(value)
                                                        persistSubtitleRenderSettings({ subPosY: value })
                                                    }}
                                                    className="w-4 h-4 flex items-center justify-center rounded-sm bg-gray-700 hover:bg-gray-600 text-white text-[9px] leading-none"
                                                    title={ui("위로 (Y위치 증가)")}
                                                >
                                                    ▲
                                                </button>
                                                <span className="text-[9px] font-mono text-gray-300 w-4 text-center leading-none">
                                                    {subPosY}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const value = Math.max(0, subPosY - 1)
                                                        setSubPosY(value)
                                                        persistSubtitleRenderSettings({ subPosY: value })
                                                    }}
                                                    className="w-4 h-4 flex items-center justify-center rounded-sm bg-gray-700 hover:bg-gray-600 text-white text-[9px] leading-none"
                                                    title={ui("아래로 (Y위치 감소)")}
                                                >
                                                    ▼
                                                </button>
                                            </div>
                                        </div>

                                        <div className="hidden sm:block w-px h-5 bg-white/10 shrink-0" />

                                        {/* 배경 바 / 세로 여백 */}
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <div className="flex items-center gap-1">
                                                <label className="relative inline-flex h-4 items-center cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={subBgStrip}
                                                        onChange={e => {
                                                            const value = e.target.checked
                                                            setSubBgStrip(value)
                                                            persistSubtitleRenderSettings({ subBgStrip: value })
                                                        }}
                                                        className="sr-only peer"
                                                    />
                                                    <div className="w-7 h-3.5 bg-gray-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[1px] after:left-[1px] after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-blue-600" />
                                                </label>
                                                <span className="text-[9px] text-gray-400">{t('sub_background_bar')}</span>
                                            </div>
                                            <input
                                                type="color"
                                                value={subBgColor}
                                                onChange={e => {
                                                    const value = e.target.value
                                                    setSubBgColor(value)
                                                    persistSubtitleRenderSettings({ subBgColor: value })
                                                }}
                                                className="w-5 h-5 p-0 bg-transparent border-0 rounded cursor-pointer"
                                                title={ui("배경색")}
                                            />
                                            <div className="flex items-center gap-0.5 bg-[#14181f] px-1 py-0.5 rounded border border-gray-600/50">
                                                <input
                                                    type="number"
                                                    value={subBgOpacity}
                                                    onChange={e => {
                                                        const value = e.target.value
                                                        setSubBgOpacity(value)
                                                        persistSubtitleRenderSettings({ subBgOpacity: value })
                                                    }}
                                                    step="0.1"
                                                    min="0"
                                                    max="1"
                                                    className="w-8 text-center text-[10px] bg-transparent text-white focus:outline-none"
                                                    title={ui("불투명도 (0~1)")}
                                                />
                                                <span className="text-[10px] text-gray-500">:</span>
                                                <input
                                                    type="number"
                                                    value={subBgVOffset}
                                                    onChange={e => {
                                                        const value = e.target.value
                                                        setSubBgVOffset(value)
                                                        persistSubtitleRenderSettings({ subBgVOffset: value })
                                                    }}
                                                    step="1"
                                                    className="w-7 text-center text-[10px] bg-transparent text-white focus:outline-none"
                                                    title={ui("세로 여백/오프셋")}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* 2. 메인 바디: 좌측(자막 레이어 목록) + 우측(프리뷰 & 편집) */}
                            <div className="std-subtitle-body grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_430px] xl:grid-cols-[minmax(0,1fr)_450px] gap-3 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
                                {/* 좌측 자막 레이어 목록 (Col 7~8) */}
                                <div className="order-2 bg-[#181d26] border border-white/10 rounded-lg sm:rounded-xl flex flex-col overflow-hidden shadow min-w-0 min-h-[360px] lg:order-none lg:min-h-0">
                                    <div className="flex min-w-0 shrink-0 flex-wrap min-h-[46px] sm:min-h-[50px] items-center justify-between gap-1.5 sm:gap-2 p-2 sm:p-2.5 border-b border-white/5 bg-[#14181f]">
                                        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:gap-2">
                                            <label className="flex items-center gap-1.5 text-[10px] font-bold text-gray-300 cursor-pointer whitespace-nowrap shrink-0">
                                                <input
                                                    type="checkbox"
                                                    ref={(element) => {
                                                        if (element) {
                                                            element.indeterminate = selectedSubtitleSceneNumbers.length > 0 && !allSubtitleScenesSelected
                                                        }
                                                    }}
                                                    checked={allSubtitleScenesSelected}
                                                    onChange={() => {
                                                        setOpenVoicePickerKey('')
                                                        setIsTransitionPickerOpen(false)
                                                        setSelectedSubtitleSceneNumbers(allSubtitleScenesSelected
                                                            ? []
                                                            : displayedSubtitleSceneGroups.map(group => Number(group.scene_number)))
                                                    }}
                                                    aria-label={ui("전체 씬 선택")}
                                                    className="w-4 h-4 accent-[#0b1f3a] cursor-pointer"
                                                />
                                                {selectedSubtitleSceneNumbers.length > 0 ? (
                                                    <span className="text-cyan-400 font-bold">{selectedSubtitleSceneNumbers.length}</span>
                                                ) : (
                                                    <span>{t('sub_all')}</span>
                                                )}
                                            </label>
                                            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1 sm:gap-1.5">
                                                {renderVoicePicker(
                                                    'selected-scenes-bulk',
                                                    selectedSubtitleSceneVoiceId,
                                                    (nextVoiceId, allNarration) => {
                                                        if (selectedSubtitleSceneGroup) {
                                                            return setSubtitleGroupVoice(selectedSubtitleSceneGroup, nextVoiceId, undefined, allNarration)
                                                        }
                                                    },
                                                    `선택한 씬 ${selectedSubtitleSceneNumbers.length}개 나레이션 성우`,
                                                    'default',
                                                    'left',
                                                    !hasSelectedSubtitleSections,
                                                    { description: voiceCopy.sceneScope, speakerContext: { name: '', gender: '', count: localSubtitles.filter(isSubtitleNarration).length, narration: true } }
                                                )}
                                                {renderSelectedSceneTransitionPicker(!hasSelectedSubtitleSections)}
                                                {sceneAeEnabled && <button type="button"
                                                    disabled={!selectedSubtitleSceneNumbers.length || !sceneAe.loaded || sceneAe.offline || sceneAe.saving || isSceneEffectSaving}
                                                    onClick={() => void sceneAe.requestScenes(selectedSubtitleSceneNumbers)}
                                                    title={selectedSubtitleSceneNumbers.length ? '선택한 순서대로 씬 영상을 렌더합니다.' : 'AE 작업을 요청할 씬을 선택하세요.'}
                                                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-violet-400/55 bg-violet-600/30 px-2 text-[10px] font-bold text-violet-100 hover:bg-violet-600/50 disabled:opacity-45">
                                                    <Play size={12} aria-hidden="true" />AE 작업 요청
                                                </button>}
                                                <div className="ml-0.5">
                                                    {renderSelectedSceneMotionPicker(!hasSelectedSubtitleSections)}
                                                </div>
                                                {isVrewSubtitleMode && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            disabled={selectedSubtitleBlockIndexes.length < 2}
                                                            title={ui("첫 자막 클릭 → Shift를 누른 채 마지막 자막 클릭 → 합치기")}
                                                            onClick={() => void mergeSelectedSubtitleBlocks()}
                                                            className="ml-0.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2 sm:px-2.5 text-[10px] font-bold text-cyan-200 transition hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-35"
                                                        >
                                                            <Combine size={13} /> {t('sub_merge_action')}
                                                            {selectedSubtitleBlockIndexes.length > 1 && <span className="tabular-nums">({selectedSubtitleBlockIndexes.length})</span>}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={selectedSubtitleBlockIndexes.length !== 1}
                                                            onClick={() => void splitSelectedSubtitleBlock()}
                                                            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 sm:px-2.5 text-[10px] font-bold text-gray-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35"
                                                        >
                                                            <Scissors size={13} /> {t('sub_split_action')}
                                                        </button>
                                                    </>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={async () => {
                                                        const sceneNumbers = selectedSubtitleSceneNumbers.length ? selectedSubtitleSceneNumbers : selectedSubtitleBlockIndexes.map(index => Number(localSubtitles[index]?.scene_number)).filter(Number.isFinite)
                                                        if (!sceneNumbers.length || !confirm(`${[...new Set(sceneNumbers)].join(', ')}번 씬의 자막 섹션을 삭제하시겠습니까?`)) return
                                                        const removed = new Set(sceneNumbers)
                                                        const remaining = localSubtitles.filter(row => !removed.has(Number(row.scene_number)))
                                                        if (await persistVrewVoiceSubtitles(remaining, { deletedScenes: [...removed] })) { setSelectedSubtitleBlockIndexes([]); setSelectedSubtitleSceneNumbers([]) }
                                                    }}
                                                    className="h-7 w-7 inline-flex items-center justify-center bg-[#202632] hover:bg-[#28303e] border border-white/10 text-white/80 hover:text-white rounded transition shrink-0"
                                                    title={t('sub_delete_selected')}
                                                    aria-label={t('sub_delete_selected')}
                                                >
                                                    <Trash2 size={13} />
                                                </button>
                                                {selectedSubtitleBlockIndexes.length >= 2 && (
                                                    renderVoicePicker(
                                                        'selected-blocks-bulk',
                                                        selectedSubtitleBlockVoiceId,
                                                        (nextVoiceId) => void setSelectedSubtitleBlocksVoice(nextVoiceId),
                                                        `ElevenLabs · 선택한 자막 ${selectedSubtitleBlockIndexes.length}개 대사 성우`,
                                                        'dialogue',
                                                        'right',
                                                        false,
                                                        { countBadge: selectedSubtitleBlockIndexes.length, elevenLabsOnly: true }
                                                    )
                                                )}
                                            </div>
                                        </div>

                                        {/* 자막 동기화 및 저장 버튼 */}
                                        <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1 sm:gap-1.5 ml-auto">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const scenes = selectedProject?.scenes || []
                                                    const subs = generateSynchronizedSubtitles(
                                                        selectedProject?.project?.project_payload?.script || customScriptText || '',
                                                        scenes,
                                                        Number(subMaxChars) || 20
                                                    )
                                                    void persistVrewVoiceSubtitles(matchSubtitlesToSceneVisuals(subs, scenes))
                                                    setSelectedSubIndex(0)
                                                    alert('씬 페이싱(1~18: 5초, 19~24: 7초, 25~30: 10초, 31~45: 12초, 46~60: 15초, 61씬 이후: 18초) 기준으로 자막 싱크를 초기화했습니다. 자막은 문장과 구문 경계를 우선해 나누었습니다.')
                                                }}
                                                className="text-[10px] font-bold px-3 py-1.5 rounded-md border border-white/10 bg-transparent hover:bg-[#232832] text-white transition-all"
                                                title={t('sub_reset_reload')}
                                            >
                                                {ui("초기화")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleSyncSubtitleSceneVisuals}
                                                className="text-[10px] font-bold px-3 py-1.5 rounded-md border border-white/10 bg-transparent hover:bg-[#232832] text-white transition-all"
                                                title={t('sub_sync_ai_images')}
                                            >
                                                {ui("이미지동기화")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleSyncScriptToScenesAndSubtitles(true)}
                                                className="text-[10px] font-bold px-3 py-1.5 rounded-md border border-white/10 bg-transparent hover:bg-[#232832] text-white transition-all"
                                                title={t('sub_sync_all_script')}
                                            >
                                                {ui("대본동기화")}
                                            </button>
                                            {subtitleReviewLocale && subtitleTranslationError && (
                                                <span className="min-w-0 max-w-full break-words text-[10px] text-red-300" title={subtitleTranslationError}>
                                                    {subtitleReviewCopy?.retry}
                                                </span>
                                            )}
                                            {wuxiaMode && renderVoicePicker('all-dialogue-bulk', '', async (voiceId) => {
                                                const nextVoiceId = String(voiceId || '')
                                                const nextVoiceName = voiceNameById.get(nextVoiceId) || nextVoiceId
                                                if (!nextVoiceId) return
                                                stopVrewPlayback()
                                                const updated = localSubtitles.map((row: any, index: number) => {
                                                    if (!isSubtitleDialogue(row, index)) return row
                                                    const next = { ...row, voice_id: nextVoiceId, voice_name: nextVoiceName }
                                                    markVrewSegmentStale(next, index)
                                                    return next
                                                })
                                                if (await persistVrewVoiceSubtitles(updated)) setMessage(`모든 대사 성우를 ${nextVoiceName}(으)로 지정했습니다.`)
                                            }, '전체 대사 성우', 'dialogue', 'right', !localSubtitles.some(isSubtitleDialogue), { buttonLabel: '대사 성우', elevenLabsOnly: true })}
                                            <label className="inline-flex items-center gap-1 text-[10px] text-cyan-100">
                                                음성 속도
                                                <select aria-label="전체 음성 속도" value={ttsSpeed} disabled={savingTtsSpeed || generatingTts || backgroundTtsActive || isSubtitleSyncing}
                                                    className="rounded border border-cyan-700/50 bg-[#172333] px-1 py-1 text-cyan-100 disabled:opacity-50"
                                                    onChange={async event => {
                                                        const speed = Number(event.target.value), projectId = selectedProject.project.id
                                                        stopVrewPlayback(); setSavingTtsSpeed(true)
                                                        try {
                                                            const project = await saveSubtitleProject(projectId, { project_payload: { tts_speed: speed } }, authedJsonHeaders)
                                                            setSelectedProject(prev => prev && prev.project.id === projectId ? { ...prev, project } : prev)
                                                            setMessage('음성 속도를 저장했습니다. 음성 길이 보정으로 새 음성을 준비한 뒤 저장+TTS를 실행해 주세요.')
                                                        } catch (error: any) { setMessage(`음성 속도 저장 실패: ${error?.message || '다시 시도해 주세요.'}`) }
                                                        finally { setSavingTtsSpeed(false) }
                                                    }}>
                                                    {[...new Set([0.7, 0.8, 0.9, 1, 1.05, 1.1, 1.15, 1.2, Number(ttsSpeed)])].sort((a,b) => a-b).map(speed => <option key={speed} value={String(speed)}>{speed.toFixed(2)}×</option>)}
                                                </select>
                                            </label>
                                            <button
                                                type="button"
                                                onClick={() => void syncSubtitleTimingsToNarration()}
                                                disabled={isSubtitleSyncing || localSubtitles.length === 0}
                                                className="text-[10px] font-bold px-3 py-1.5 rounded-md border border-white/10 bg-transparent hover:bg-[#232832] text-white transition-all disabled:cursor-not-allowed disabled:opacity-45"
                                                title={ui("줄별 TTS를 생성해 길이를 합산합니다. 저장된 전체 음성을 분석하는 정밀 싱크는 아닙니다.")}
                                            >
                                                {isSubtitleSyncing ? ui("음성 길이 보정 중...") : ui("음성 길이 보정")}
                                            </button>
                                            {isSubtitleSyncing && (
                                                <button type="button" className="px-2 py-1 text-[11px] text-red-300" onClick={() => subtitleSyncControllerRef.current?.abort(new Error('사용자가 보정을 취소했습니다.'))}>{ui("취소")}</button>
                                            )}
                                            {subtitleSyncProgress && <span role="status" aria-live="polite" className="min-w-0 max-w-full break-words text-[11px] text-cyan-200">{subtitleSyncProgress}</span>}
                                            <span role="status" aria-live="polite" className={`min-w-0 max-w-full break-words text-[10px] ${subtitleSaveState === 'error' ? 'text-red-300' : 'text-gray-400'}`}>
                                                {subtitleSaveState === 'idle' ? '' : ttsNoticeCopy(currentLocale).saveStatus[subtitleSaveState]}
                                            </span>
                                            <button type="button" onClick={() => void (async () => {
                                                    if (!sceneAeDraftCount) return handleSaveSubtitles()
                                                    if (subtitleSaveStateRef.current === 'dirty' || subtitleSaveStateRef.current === 'error') {
                                                        await handleSaveSubtitles(false)
                                                    }
                                                    await sceneAe.saveDrafts()
                                                })().catch(() => {})}
                                                disabled={sceneAe.saving || subtitleSaveState === 'saving' || (!localSubtitles.length && !sceneAeDraftCount)}
                                                title={sceneAeDraftCount ? '편집한 ' + sceneAeDraftCount + '씬의 AE 지침 초안 저장' : ttsNoticeCopy(currentLocale).subtitleSaveHint}
                                                aria-label={sceneAeDraftCount ? '편집한 씬 AE 일괄 저장' : ttsNoticeCopy(currentLocale).subtitleSaveLabel}
                                                className="inline-flex h-7 w-8 shrink-0 items-center justify-center rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">
                                                {subtitleSaveState === 'saving' || sceneAe.saving ? <RefreshCw size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => void handleFinalizeSubtitlesAndTts()}
                                                disabled={(generatingTts || backgroundTtsActive) || !canFinalizeSubtitlesAndTts}
                                                aria-label={(generatingTts || backgroundTtsActive) ? ttsNoticeCopy(currentLocale).running : ttsNoticeCopy(currentLocale).saveTtsLabel}
                                                className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 whitespace-nowrap text-[10px] font-bold px-2 rounded-md text-white transition-colors duration-300 ${
                                                    (generatingTts || backgroundTtsActive) || !canFinalizeSubtitlesAndTts
                                                        ? 'bg-gray-700 cursor-not-allowed opacity-60'
                                                        : highlightSaveTts
                                                        ? 'bg-gradient-to-r from-violet-600 via-pink-500 via-amber-400 to-violet-600 animate-gradient-shift ring-2 ring-pink-400/90'
                                                        : 'bg-violet-600 hover:bg-violet-500'
                                                }`}
                                                title={canFinalizeSubtitlesAndTts
                                                    ? ttsNoticeCopy(currentLocale).saveTtsLabel
                                                    : dialogueSpeakerProgress.confirmed < dialogueSpeakerProgress.total
                                                        ? ui('모든 대사의 화자를 지정한 후 저장+TTS를 실행해 주세요.')
                                                        : ttsNoticeCopy(currentLocale).dialogueVoiceRequired}
                                            >
                                                {(generatingTts || backgroundTtsActive) ? <RefreshCw size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
                                                <span>+TTS</span>
                                            </button>
                                        </div>
                                    </div>


                                    {sceneAeEnabled && (sceneAe.notice || sceneAeDraftCount > 0) && <p role="status" className="px-3 py-1 text-xs text-cyan-200">
                                        {sceneAe.notice || '편집한 AE 지침 ' + sceneAeDraftCount + '씬 · 초안을 저장하거나 씬을 선택해 AE 작업을 요청할 수 있습니다.'}
                                    </p>}
                                    <SubtitleWorkerTransitionList project={selectedProject?.project} />
                                    {finalSceneDelivery && (
                                        <p className="px-3 py-1.5 text-xs font-semibold text-cyan-200">
                                            최종본 v{finalSceneDelivery.master.render_version} · {finalSceneDelivery.scenes.length}씬 적용 효과
                                        </p>
                                    )}
                                    {finalSceneDelivery && finalScenePreview?.assetId === finalSceneDelivery.master.asset_id && (
                                        <StdFinalScenePlayer range={finalScenePreview} version={finalSceneDelivery.master.render_version}
                                            src={projectAssetFileUrl(selectedProject.project.id, { id: finalScenePreview.assetId })!}
                                            onClose={() => setFinalScenePreview(null)} />
                                    )}
                                    {/* 자막 카드 목록 */}
                                    <div className="flex flex-1 overflow-hidden">
                                        <div className="subtitle-navy-scrollbar flex-1 overflow-y-auto p-0 space-y-0">
                                            {displayedSubtitleSceneGroups.map((group) => {
                                                if (group.silent) {
                                                    const sNum = Number(group.scene_number)
                                                    const sceneRecord = selectedProject.scenes.find((scene: any) => Number(scene.scene_number) === sNum)
                                                    const motionEffect = wuxiaMotionValue(sceneRecord)
                                                    const active = silentScenePreview?.sceneNumber === sNum
                                                    const checked = selectedSubtitleSceneNumbers.includes(sNum)
                                                    const packageScenes = selectedProject.project.project_payload?.structure?.wuxia_ae_package?.scenes || []
                                                    const packageIndex = packageScenes.findIndex((scene: any) => Number(String(scene.scene_id || '').match(/S(\d+)$/)?.[1]) === sNum)
                                                    const packageScene = packageScenes[packageIndex]
                                                    const sourceScene = selectedProject.project.project_payload?.structure?.scenes?.find((scene: any) => Number(scene.scene_number) === sNum)
                                                    const duration = selectedProject.project.id === '1fdf20be-170f-4536-a329-fba1f5607b9d' ? 0.7 : Number(packageScene?.preview_duration_seconds || sourceScene?.duration_seconds || sourceScene?.target_duration || sceneRecord?.duration_seconds) || 5
                                                    const selectSilentScene = () => {
                                                        stopVrewPlayback()
                                                        setPreviewTransition(null)
                                                        setSilentScenePlaying(false)
                                                        const start = Number(packageScene?.preview_start_seconds ?? packageScenes.slice(0, Math.max(0, packageIndex)).reduce((sum: number, scene: any) => sum + (Number(scene.preview_duration_seconds) || 0), 0)) || 0
                                                        setSilentScenePreview({ sceneNumber: sNum, start, duration, elapsed: 0 })
                                                    }
                                                    return <div key={`silent-scene-${sNum}`} onClick={selectSilentScene} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-2 ${checked ? 'border-cyan-400/70 bg-cyan-500/10' : active ? 'border-blue-500 bg-blue-600/10' : 'border-white/5 bg-[#14181f]'}`}>
                                                        <div className="w-6 shrink-0 text-center" onClick={event => event.stopPropagation()}><input type="checkbox" aria-label={`씬 ${sNum} 선택`} checked={checked} onChange={() => setSelectedSubtitleSceneNumbers(previous => checked ? previous.filter(number => number !== sNum) : [...previous, sNum])} className="h-4 w-4 accent-[#0b1f3a]" /><span className="block text-xs font-bold text-white">{sNum}</span></div>
                                                        <div className="w-28 shrink-0 sm:w-40">
                                                            <div className="aspect-video overflow-hidden rounded-lg border border-white/10"><LazySceneMedia imageUrl={group.image_url} videoUrl={group.video_url} /></div>
                                                            <div className="flex flex-wrap items-start gap-x-1">{sceneImageUploadControl(sceneRecord, sNum)}{sceneClipUploadControl(sceneRecord,sNum,selectSilentScene,duration)}</div>
                                                            <select onClick={event => event.stopPropagation()} aria-label={`씬 ${sNum} 이미지 모션`} value={splitWuxiaMotion(motionEffect).id} disabled={Boolean(group.video_url) || isSceneEffectSaving}
                                                                onChange={event => void applySelectedSceneTransition(event.target.value + (splitWuxiaMotion(motionEffect).heat ? '+heat' : ''), 'image_effect', [sNum])}
                                                                className="mt-2 w-full rounded border border-white/15 bg-[#14181f] p-1 text-[10px] text-white disabled:opacity-40">
                                                                {WUXIA_MOTIONS.map(motion => <option key={motion.id} value={motion.id}>{ui(motion.label)}</option>)}
                                                            </select>
                                                            <label onClick={event => event.stopPropagation()} className="mt-1 flex items-center gap-1 text-[10px] text-cyan-200"><input type="checkbox" aria-label={`씬 ${sNum} 열기 왜곡`} disabled={Boolean(group.video_url) || isSceneEffectSaving} checked={splitWuxiaMotion(motionEffect).heat} onChange={event => void applySelectedSceneTransition(splitWuxiaMotion(motionEffect).id + (event.target.checked ? '+heat' : ''), 'image_effect', [sNum])} />열기 왜곡</label>
                                                            <label onClick={event => event.stopPropagation()} className="mt-1 flex items-center gap-1 text-[10px] text-cyan-200">속도 <select aria-label={`씬 ${sNum} 모션 속도`} value={wuxiaMotionSpeed(sceneRecord)} disabled={Boolean(group.video_url) || motionEffect === 'none' || isSceneEffectSaving} onChange={event => void applySelectedSceneTransition(event.target.value, 'motion_speed', [sNum])} className="rounded border border-white/15 bg-[#14181f] p-1 text-white disabled:opacity-40">{[0.5, 1, 1.5, 2, 3].map(speed => <option key={speed} value={speed}>{speed}×</option>)}</select></label>
                                                        </div>
                                                        {!finalSceneEffects.has(sNum) && <SubtitleWorkerTransition project={selectedProject?.project} scene={sceneRecord} number={sNum} />}
                                                        <div className="min-w-0 flex-1 text-xs text-gray-400">
                                                            <span className="mr-2 rounded bg-blue-500/15 px-1.5 py-0.5 font-bold text-blue-300">씬 {sNum}</span>{sourceScene?.silent_visual === true ? '무음 장면' : '음성 구간 없음'} <span className="ml-2 text-cyan-300">미리보기 {duration.toFixed(1)}초</span>
                                                            {finalSceneEffects.has(sNum) && <StdFinalSceneEffects scene={finalSceneEffects.get(sNum)!} onPlay={playFinalScene} />}
                                                            {renderSavedEffectDirections(sceneRecord, sNum)}
                                                            {sceneAeEnabled && <StdSceneAeEditor key={selectedProject.project.id + ':' + sNum} scene={sNum} baseline={sceneAeBaseline(sceneRecord, sNum)} editor={sceneAe} effectDirections={sceneRecord?.metadata?.scene_effect_directions} imageUrl={group.image_url || sceneRecord?.image_url}
                                                                aspect={selectedProject.project.project_payload?.render_settings?.motion?.aspect}
                                                                fps={selectedProject.project.project_payload?.render_settings?.motion?.fps} />}
                                                        </div>
                                                    </div>
                                                }
                                                const isActive = !silentScenePreview && selectedSubIndex >= group.firstIndex && selectedSubIndex <= group.lastIndex
                                                const sNum = group.scene_number
                                                const isChecked = selectedSubtitleSceneNumbers.includes(Number(sNum))
                                                const isHook = sNum <= 12
                                                const duration = Math.max(0, Number(group.end_num || 0) - Number(group.start_num || 0))
                                                const groupText = group.subtitles.map((item: any) => item.text).filter(Boolean).join(' ')
                                                const groupVoiceId = String(group.subtitles.find((item: any) => item.voice_id)?.voice_id || selectedVoice)
                                                const groupNarrationSubtitle = group.subtitles.find((item: any) => isSubtitleNarration(item, item.subtitleIndex))
                                                const groupNarrationVoiceId = String(groupNarrationSubtitle?.voice_id || selectedVoice)
                                                const groupDialogueVoiceGender = group.subtitles.every((item: any) => isSubtitleDialogue(item, item.subtitleIndex))
                                                    ? voiceGenderById.get(groupVoiceId) : ''
                                                const groupVoiceNames = subtitleGroupVoiceNamesInOrder(group.subtitles)
                                                const hasSingleGroupVoice = groupVoiceNames.length === 1
                                                const sceneRecord = selectedProject?.scenes?.find((scene: any) => Number(scene?.scene_number) === Number(sNum))
                                                const thumbnailMedia = subtitleMouthPreview(sceneRecord, group.video_url)
                                                const shouldPlayThumbnailVideo = Boolean(thumbnailMedia.url) && (
                                                    isActive || hoveredSubtitleSceneNumber === Number(sNum)
                                                )
                                                const directionBadges = sceneDirectionBadges(
                                                    [sceneRecord, ...getProjectPayloadScenes()], Number(sNum)
                                                )
                                                const transitionEffect = String(sceneRecord?.metadata?.transition_effect || sceneRecord?.transition_effect || '')
                                                const motionEffect = wuxiaMode ? wuxiaMotionValue(sceneRecord) : sceneMotion(sceneRecord)
                                                const workerVideo = isWorkerSceneVideo(sceneVideos.get(Number(sNum)))
                                                const originalVideo = Boolean(sceneVideos.get(Number(sNum)) || group.video_url) && !workerVideo
                                                const segmentKey = vrewSegmentCacheKey(group.subtitles[0], group.firstIndex)
                                                const segmentStatus = vrewSegmentStatus[segmentKey] || (hasStoredSegment(group.subtitles[0]) ? 'ready' : 'missing')
                                                const segmentStatusLabel = group.subtitles.some((item: any) => item.restored_audio_pending)
                                                    ? ui('음성 복구 필요')
                                                    : segmentStatus === 'ready'
                                                    ? ui("음성")
                                                    : segmentStatus === 'generating'
                                                    ? ui("생성 중")
                                                    : segmentStatus === 'loading'
                                                    ? ui("음성 확인·준비 중")
                                                    : segmentStatus === 'stale'
                                                    ? ui("재생성 필요")
                                                    : segmentStatus === 'error'
                                                    ? ui("오류")
                                                    : ui("음성 생성 전")
                                                return (
                                                    <div
                                                        key={`scene-group-card-${sNum}`}
                                                        onClick={() => {
                                                            setOpenVoicePickerKey('')
                                                            selectSubtitlePreview(group.firstIndex)
                                                        }}
                                                        onMouseEnter={() => setHoveredSubtitleSceneNumber(Number(sNum))}
                                                        onMouseLeave={() => setHoveredSubtitleSceneNumber(current => (
                                                            current === Number(sNum) ? null : current
                                                        ))}
                                                        className={`p-0 rounded-lg sm:rounded-xl border flex flex-wrap items-start gap-2 sm:flex-nowrap sm:gap-3 cursor-pointer transition-all ${
                                                            isChecked
                                                                ? 'bg-cyan-500/10 border-cyan-400/70 shadow-md'
                                                                : isActive
                                                                ? 'bg-blue-600/10 border-blue-500 shadow-md'
                                                                : 'bg-[#14181f] border-white/5 hover:border-white/20'
                                                        }`}
                                                    >
                                                        <div
                                                            className="w-6 pt-1 shrink-0 flex flex-col items-center gap-1"
                                                            onClick={(event) => event.stopPropagation()}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={isChecked}
                                                                onChange={() => {
                                                                    setSelectedSubtitleSceneNumbers(prev => (
                                                                        prev.includes(Number(sNum))
                                                                            ? prev.filter(sceneNumber => sceneNumber !== Number(sNum))
                                                                            : [...prev, Number(sNum)]
                                                                    ))
                                                                }}
                                                                aria-label={`씬 ${sNum} 선택`}
                                                                className="w-4 h-4 accent-[#0b1f3a] cursor-pointer"
                                                            />
                                                            <span className="text-xs font-bold leading-none tabular-nums text-white">{sNum}</span>
                                                        </div>
                                                        {/* 이미지와 구간 시간 */}
                                                        <div className="w-28 shrink-0 self-start min-[390px]:w-36 sm:w-40">
                                                            <div className="aspect-video w-full rounded-md sm:rounded-lg overflow-hidden border border-white/10 relative">
                                                                <LazySceneMedia
                                                                    key={`subtitle-thumbnail-${sNum}-${shouldPlayThumbnailVideo ? 'play' : 'still'}`}
                                                                    videoUrl={runtimeAssetUrl(thumbnailMedia.url)}
                                                                    imageUrl={group.image_url}
                                                                    shouldPlay={shouldPlayThumbnailVideo}
                                                                    loop={thumbnailMedia.isMouthPreview}
                                                                    priority={Number(sNum) <= 4 || isActive}
                                                                />
                                                                {originalVideo && (
                                                                    <span className="absolute top-0.5 right-0.5 rounded bg-purple-600/90 px-1 text-[8px] font-bold text-white">
                                                                        {ui("영상")}
                                                                    </span>
                                                                )}
                                                                <span className="absolute bottom-0.5 right-0.5 text-[8px] font-mono bg-black/80 text-white px-1 rounded">
                                                                    {ui('{count}줄', { count: group.subtitles.length })}
                                                                </span>
                                                                {isHook ? (
                                                                    <span className="absolute top-0.5 left-0.5 bg-orange-600/90 text-white text-[8px] font-bold px-1 rounded">
                                                                        🎬 {ui("훅")} #{sNum}
                                                                    </span>
                                                                ) : (
                                                                    <span className="absolute top-0.5 left-0.5 bg-blue-600/80 text-white text-[8px] font-bold px-1 rounded">
                                                                        🖼️ {ui("씬")} #{sNum}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <div className="flex flex-wrap items-start gap-x-1">{sceneImageUploadControl(sceneRecord, Number(sNum))}{sceneClipUploadControl(sceneRecord,Number(sNum),()=>selectSubtitlePreview(group.firstIndex))}</div>
                                                            {thumbnailMedia.isMouthPreview && (
                                                                <div className="mt-1 text-[9px] leading-tight text-cyan-300" role="note">
                                                                    {ui(thumbnailMedia.label)}
                                                                </div>
                                                            )}
                                                            <div className="mt-1 text-[9px] sm:text-[10px] font-mono leading-tight text-gray-400">
                                                                {Number(group.start_time).toFixed(1)}s ~ {Number(group.end_time).toFixed(1)}s
                                                                <span className="ml-1 text-[9px] text-gray-500">{duration.toFixed(1)}s</span>
                                                            </div>
                                                            {!finalSceneEffects.has(Number(sNum)) && <SubtitleWorkerTransition project={selectedProject?.project} scene={sceneRecord} number={Number(sNum)} />}
                                                            {transitionEffect && transitionEffect !== 'none' && (
                                                                <div
                                                                    title={`화면전환효과: ${ui(sceneTransitionLabel(transitionEffect))}`}
                                                                    className="mt-1 truncate text-[8px] sm:text-[9px] font-bold text-violet-300"
                                                                >
                                                                    {ui(sceneTransitionLabel(transitionEffect))}
                                                                </div>
                                                            )}
                                                            {isVrewSubtitleMode && (wuxiaMode || !isHook) && !originalVideo && (
                                                                <label className="mt-2 flex flex-col items-start gap-1 text-[9px] text-cyan-200">
                                                                    <select aria-label={`씬 ${sNum} 이미지 모션`} value={wuxiaMode ? splitWuxiaMotion(motionEffect).id : motionEffect}
                                                                        disabled={originalVideo || isSceneEffectSaving}
                                                                        title={originalVideo ? '영상 씬은 원본 움직임을 사용합니다.' : '씬이 재생되는 동안 적용할 이미지 움직임'}
                                                                        onChange={event => void applySelectedSceneTransition(event.target.value + (wuxiaMode && splitWuxiaMotion(motionEffect).heat ? '+heat' : ''), 'image_effect', [Number(sNum)])}
                                                                        className="w-full min-w-0 rounded border border-white/15 bg-[#14181f] p-1 text-white disabled:opacity-40">
                                                                        {(wuxiaMode ? WUXIA_MOTIONS : SCENE_MOTIONS).map(motion => <option key={motion.id} value={motion.id}>{ui(motion.label)}</option>)}
                                                                    </select>
                                                                    {wuxiaMode && <span className="flex items-center gap-1"><input type="checkbox" aria-label={`씬 ${sNum} 열기 왜곡`} disabled={isSceneEffectSaving} checked={splitWuxiaMotion(motionEffect).heat} onChange={event=>void applySelectedSceneTransition(splitWuxiaMotion(motionEffect).id+(event.target.checked?'+heat':''),'image_effect',[Number(sNum)])}/>열기 왜곡</span>}
                                                                    <span className="flex items-center gap-1">{ui("속도")}
                                                                        <select aria-label={`씬 ${sNum} 모션 속도`} value={wuxiaMode ? wuxiaMotionSpeed(sceneRecord) : sceneMotionSpeed(sceneRecord)}
                                                                            disabled={originalVideo || motionEffect === 'none' || isSceneEffectSaving}
                                                                            onChange={event => void applySelectedSceneTransition(event.target.value, 'motion_speed', [Number(sNum)])}
                                                                            className="rounded border border-white/15 bg-[#14181f] p-1 text-white disabled:opacity-40">
                                                                            {[0.5, 1, 1.5, 2, 3].map(speed => <option key={speed} value={speed}>{speed}×</option>)}
                                                                        </select>
                                                                    </span>
                                                                </label>
                                                            )}
                                                        </div>
                                                        <div className="w-full min-w-0 flex-none sm:flex-1">
                                                            {finalSceneEffects.has(Number(sNum)) && <StdFinalSceneEffects scene={finalSceneEffects.get(Number(sNum))!} onPlay={playFinalScene} />}
                                                            {renderSavedEffectDirections(sceneRecord, Number(sNum))}
                                                            {sceneAeEnabled && <StdSceneAeEditor key={selectedProject.project.id + ':' + sNum} scene={Number(sNum)} baseline={sceneAeBaseline(sceneRecord, Number(sNum))} editor={sceneAe} effectDirections={sceneRecord?.metadata?.scene_effect_directions}
                                                                imageUrl={group.image_url || sceneRecord?.image_url}
                                                                aspect={selectedProject.project.project_payload?.render_settings?.motion?.aspect}
                                                                fps={selectedProject.project.project_payload?.render_settings?.motion?.fps}
                                                                lines={group.subtitles.filter((item: any) => isSubtitleDialogue(item, item.subtitleIndex) && String(item.text || '').trim())
                                                                    .map((item: any) => ({ row: item.subtitleIndex, text: String(item.text), speaker: item.editor_speaker?.name || item.dialogue_speaker || '' }))} />}
                                                            <div className="mb-1 flex flex-wrap items-center gap-1 sm:gap-2">
                                                                <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold sm:text-[10px] ${isHook ? 'bg-orange-500/15 text-orange-300' : 'bg-blue-500/15 text-blue-300'}`}>
                                                                    {ui('씬')} {sNum}
                                                                </span>
                                                                <span className="hidden text-[10px] text-gray-500 sm:inline">
                                                                    {wuxiaMode ? `음성 구간 ${group.subtitles.length}개` : ui('자막 {count}개', { count: group.subtitles.length })}
                                                                </span>
                                                                {directionBadges.map((badge: any) => {
                                                                    const BadgeIcon = badge.kind === 'eye' ? Eye
                                                                        : badge.kind === 'mouth' ? Mic
                                                                        : badge.kind === 'layer' ? null
                                                                        : badge.kind === 'parallax' ? LayoutTemplate
                                                                        : badge.kind === 'motion' ? Wand2
                                                                        : badge.kind === 'camera' ? Video
                                                                        : badge.kind === 'light' ? Sparkles
                                                                        : badge.kind === 'atmosphere' ? ImageIcon
                                                                        : AlertCircle
                                                                    const badgeStyle = badge.state === 'verified'
                                                                        ? 'bg-cyan-500/15 text-cyan-200'
                                                                        : badge.state === 'needs_review'
                                                                        ? 'bg-amber-500/15 text-amber-200'
                                                                        : 'bg-white/10 text-gray-300'
                                                                    const badgeTitle = `${ui(badge.label)}${badge.detail ? ` · ${ui(badge.detail)}` : ''}`
                                                                    return (
                                                                    <span
                                                                        key={`${sNum}-${badge.kind}`}
                                                                        title={badgeTitle}
                                                                        aria-label={badgeTitle}
                                                                        className={`inline-flex h-5 w-5 items-center justify-center rounded ${badgeStyle}`}
                                                                    >
                                                                        {badge.kind === 'layer' ? (
                                                                            <img
                                                                                src="/img/icons/layer-approved.png"
                                                                                alt=""
                                                                                aria-hidden="true"
                                                                                className="h-3.5 w-3.5 object-contain invert"
                                                                            />
                                                                        ) : BadgeIcon ? (
                                                                            <BadgeIcon aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.2} />
                                                                        ) : null}
                                                                    </span>
                                                                    )
                                                                })}
                                                                {isVrewSubtitleMode && segmentStatus && (
                                                                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                                                        segmentStatus === 'ready'
                                                                            ? 'bg-emerald-500/15 text-emerald-300'
                                                                            : (segmentStatus === 'generating' || segmentStatus === 'loading')
                                                                            ? 'bg-cyan-500/15 text-cyan-300'
                                                                            : segmentStatus === 'stale'
                                                                            ? 'bg-amber-500/15 text-amber-300'
                                                                            : segmentStatus === 'missing'
                                                                            ? 'bg-slate-500/15 text-slate-300'
                                                                            : 'bg-red-500/15 text-red-300'
                                                                    }`}>
                                                                        {segmentStatusLabel}
                                                                    </span>
                                                                )}
                                                                {workerVideo && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-200">{ui('AIR작업')}</span>}
                                                                {isVrewSubtitleMode && (
                                                                    <div
                                                                        className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2"
                                                                        onClick={(event) => event.stopPropagation()}
                                                                    >
                                                                        {hasSingleGroupVoice && (
                                                                            <span
                                                                                title={ui(groupVoiceNames[0])}
                                                                                className={`max-w-14 truncate rounded border px-1.5 py-1 text-[8px] font-bold leading-none min-[390px]:max-w-16 sm:max-w-24 sm:px-2 sm:text-[10px] ${groupDialogueVoiceGender === 'female' ? 'border-pink-400/40 bg-pink-500/15 text-pink-200' : groupDialogueVoiceGender === 'male' ? 'border-sky-200 bg-sky-300/90 text-sky-950' : 'border-cyan-400/20 bg-cyan-500/10 text-cyan-100'}`}
                                                                            >
                                                                                {ui(groupVoiceNames[0])}
                                                                            </span>
                                                                        )}
                                                                        <VoiceStudioPicker locale={currentLocale} historyUserId={isImpersonating ? impersonateEmail : user?.id || user?.email}
                                                                            voices={allVoices}
                                                                            microphone
                                                                            buttonText={ui("내레이션")}
                                                                            label={`씬 ${sNum} Google 내레이션 성우 선택`}
                                                                            description={voiceCopy.sceneScope}
                                                                            value={groupNarrationVoiceId}
                                                                            direction={groupNarrationSubtitle?.voice_direction || ''}
                                                                            narrationCount={localSubtitles.filter(isSubtitleNarration).length}
                                                                            headers={authedJsonHeaders}
                                                                            onChange={(id, direction, allNarration) => setSubtitleGroupVoice(group, id, direction, allNarration)}
                                                                        />
                                                                    </div>
                                                                )}
                                                            </div>
                                                            {isVrewSubtitleMode ? (
                                                                <div className="space-y-0.5">
                                                                    {group.subtitles.map((item: any, lineIndex: number) => {
                                                                        const speakerInfo = subtitleSpeakers[item.subtitleIndex]
                                                                        const speakerDisplayName = voiceDialogSpeakerName(speakerInfo, currentLocale)
                                                                        const blockVoiceId = String(item.voice_id || selectedVoice)
                                                                        const blockVoiceName = String(item.voice_name || voiceNameById.get(blockVoiceId) || blockVoiceId || '성우')
                                                                        const isDialogueBlock = typeof item.dialogue_override === 'boolean'
                                                                            ? item.dialogue_override
                                                                            : isSubtitleDialogue(item, item.subtitleIndex)
                                                                        const candidates = pendingDialogueCandidateIndexes.has(item.subtitleIndex) && !isDialogueBlock
                                                                            ? subtitleDialogueCandidates.get(item.subtitleIndex) || [] : []
                                                                        const isBlockSelected = selectedSubtitleBlockIndexes.includes(item.subtitleIndex)
                                                                        const localizedTranslation = subtitleReviewLocale
                                                                            ? alignedSubtitleTranslations[subtitleReviewLocale]?.[subtitleTranslationKey(
                                                                                item.subtitleIndex,
                                                                                String(item.text || '').trim(),
                                                                            )]
                                                                            : ''
                                                                        return (
                                                                            <div
                                                                                key={item.id || `${sNum}-${lineIndex}`}
                                                                                data-subtitle-index={item.subtitleIndex}
                                                                                tabIndex={-1}
                                                                                onClick={event => {
                                                                                    if ((event.target as HTMLElement).closest('button,select,input,textarea,a,[role="dialog"]')) return
                                                                                    event.stopPropagation()
                                                                                    selectSubtitleBlock(item.subtitleIndex, event.shiftKey, event.ctrlKey || event.metaKey)
                                                                                }}
                                                                                onMouseDown={event => { if (event.shiftKey) event.preventDefault() }}
                                                                                title={ui("클릭하여 선택 · Shift+클릭으로 연속된 자막 선택")}
                                                                                className={`grid grid-cols-[1.25rem_minmax(0,1fr)] sm:grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-1.5 sm:gap-2 rounded-md border px-1.5 sm:px-2 py-0 ${
                                                                                    isBlockSelected
                                                                                        ? 'border-cyan-400/60 bg-cyan-500/10'
                                                                                        : isDialogueBlock
                                                                                        ? 'border-emerald-400/25 bg-emerald-500/5'
                                                                                        : 'border-white/5 bg-black/10'
                                                                                }`}
                                                                            >
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={(event) => {
                                                                                        event.stopPropagation()
                                                                                        selectSubtitleBlock(item.subtitleIndex, event.shiftKey, true)
                                                                                    }}
                                                                                    aria-pressed={isBlockSelected}
                                                                                    title={ui("번호를 클릭하여 선택·해제 · Shift+클릭으로 범위 선택")}
                                                                                    className={`h-5 rounded border text-[9px] font-bold transition-all ${
                                                                                        isBlockSelected
                                                                                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                                                                            : 'bg-black/20 border-white/10 text-gray-400 hover:text-white'
                                                                                    }`}
                                                                                >
                                                                                    {lineIndex + 1}
                                                                                </button>
                                                                                <div className={`${subtitleReviewLocale ? 'flex-col items-stretch sm:flex-row sm:items-center' : 'items-center'} flex min-w-0 gap-2 text-[11px] leading-relaxed font-sans sm:text-xs`}>
                                                                                    {sfxSubtitleIndexes.has(item.subtitleIndex) && <span role="img" aria-label={ui("효과음 있음")} title={ui("효과음이 배치된 자막")} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-purple-400/50 bg-purple-500/10 text-[11px] leading-none text-purple-100">★</span>}
                                                                                    <div className={`${subtitleReviewLocale ? 'flex sm:basis-[48%]' : 'flex flex-1'} min-w-0 items-center text-white`}>
                                                                                        {isDialogueBlock && <button type="button" onClick={event => { event.stopPropagation(); setSpeakerEditorIndex(item.subtitleIndex) }} title={ui('화자 정보 편집 (TTS·영상 자막 제외)')} className={`mr-2 shrink-0 rounded border px-1.5 py-1 text-[10px] ${speakerInfo?.gender === 'female' ? 'border-pink-400/40 bg-pink-500/15 text-pink-200' : speakerInfo?.gender === 'male' ? 'border-sky-200 bg-sky-300/90 text-sky-950' : 'border-amber-300/30 text-amber-200'}`}>{speakerInfo?.label || ui('화자 확인 필요')}{speakerInfo?.gender !== 'male' && speakerInfo?.gender !== 'female' ? ' · ?' : ''}</button>}
                                                                                        <span className="min-w-0 break-words whitespace-normal sm:truncate" title={String(item.text || '')}>
                                                                                            {candidates.length ? (() => {
                                                                                                const parts: React.ReactNode[] = []
                                                                                                let cursor = 0
                                                                                                candidates.forEach((candidate, candidateIndex) => {
                                                                                                    parts.push(<span key={`plain-${candidateIndex}`}>{item.text.slice(cursor, candidate.start)}</span>)
                                                                                                    parts.push(<span key={`candidate-${candidateIndex}`} title={candidate.reason} className="text-amber-200">{item.text.slice(candidate.start, candidate.end)}</span>)
                                                                                                    cursor = candidate.end
                                                                                                })
                                                                                                parts.push(<span key="tail">{item.text.slice(cursor)}</span>)
                                                                                                return parts
                                                                                            })() : renderAiDialogue(item, item.subtitleIndex)}
                                                                                        </span>
                                                                                        <div className="ml-1.5 inline-flex shrink-0 align-middle items-center gap-1" onClick={event => event.stopPropagation()}>
                                                                                            {renderVoicePicker(
                                                                                                `block-${item.subtitleIndex}`,
                                                                                                blockVoiceId,
                                                                                                (nextVoiceId, allSpeaker) => applySubtitleSpeakerVoice(item.subtitleIndex, nextVoiceId, allSpeaker),
                                                                                                `ElevenLabs · ${subtitleReviewCopy
                                                                                                    ? (isDialogueBlock ? subtitleReviewCopy.dialogueVoice : subtitleReviewCopy.narrationVoice)
                                                                                                    : `${isDialogueBlock ? ui("대사") : ui("내레이션")} 성우`}`,
                                                                                                isDialogueBlock ? 'dialogue' : 'default',
                                                                                                'left',
                                                                                                false,
                                                                                                { elevenLabsOnly: true, speakerContext: isDialogueBlock ? { name: speakerDisplayName, gender: speakerInfo?.gender || '', count: speakerInfo ? subtitleSpeakers.filter(s => s?.name === speakerInfo.name).length : 1, thai: currentLocale === 'th' } : { name: '', gender: '', count: localSubtitles.filter(isSubtitleNarration).length, narration: true } }
                                                                                            )}
                                                                                            <SubtitleVolumePicker
                                                                                                volume={item.volume ?? (item.volume_ratio != null ? Math.round(item.volume_ratio * 100) : 100)}
                                                                                                speakerName={speakerInfo?.name}
                                                                                                onChange={(nextVol, allSpeaker) => applySubtitleVolume(item.subtitleIndex, nextVol, allSpeaker)}
                                                                                                title={isDialogueBlock ? `${speakerInfo?.name || '대사'} 볼륨 조절` : '내레이션 볼륨 조절'}
                                                                                            />
                                                                                        </div>
                                                                                    </div>
                                                                                    {subtitleReviewLocale && subtitleReviewCopy && (
                                                                                        <div
                                                                                            className="min-w-0 flex-1 whitespace-normal break-words border-t border-sky-400/20 pt-1 text-sky-200 sm:truncate sm:border-l sm:border-t-0 sm:pl-2 sm:pt-0"
                                                                                            lang={subtitleReviewLocale}
                                                                                            title={localizedTranslation || subtitleTranslationError || subtitleReviewCopy.pending}
                                                                                        >
                                                                                            {isSubtitleTranslationFailure(localizedTranslation) ? <span className="inline-flex items-center gap-1">{localizedTranslation}<button type="button" aria-label="이 자막 다시 번역" title="↻ 번역" disabled={translatingSubtitleLanguage !== null} onClick={(event) => { event.stopPropagation(); void translateSubtitleBlocks(subtitleReviewLocale, true, undefined, { targetIndex: item.subtitleIndex }) }}><RefreshCw size={13} /></button></span> : localizedTranslation || (item.translation_manual ? (
                                                                                                <span className="inline-flex items-center gap-1.5">
                                                                                                    <span>{subtitleReviewLocale === 'th' ? 'แปล' : subtitleReviewLocale === 'vi' ? 'Dịch' : 'Translate'}</span>
                                                                                                    <button type="button" aria-label={subtitleReviewLocale === 'th' ? 'แปล' : 'Translate'}
                                                                                                        title={subtitleTranslationError || (subtitleReviewLocale === 'th' ? 'แปล' : 'Translate')}
                                                                                                        disabled={translatingSubtitleLanguage !== null}
                                                                                                        className="rounded p-1 hover:bg-sky-400/10 disabled:opacity-50"
                                                                                                        onClick={(event) => {
                                                                                                            event.stopPropagation()
                                                                                                            void translateSubtitleBlocks(subtitleReviewLocale, true, undefined, { targetIndex: item.subtitleIndex })
                                                                                                        }}><RefreshCw size={13} /></button>
                                                                                                </span>
                                                                                            ) : subtitleTranslationError
                                                                                                ? <button type="button" className="text-red-300 underline" onClick={(event) => {
                                                                                                    event.stopPropagation()
                                                                                                    void translateSubtitleBlocks(subtitleReviewLocale, true, undefined, { targetIndex: item.subtitleIndex })
                                                                                                }}>{subtitleReviewCopy.retry}</button>
                                                                                                : translatingSubtitleLanguage === subtitleReviewLocale
                                                                                                    ? subtitleReviewCopy.translating
                                                                                                    : subtitleReviewCopy.pending)}
                                                                                        </div>
                                                                                    )}
                                                                                    {(isDialogueBlock || candidates.length > 0 || typeof item.dialogue_override === 'boolean') && (
                                                                                        <span className="inline-flex shrink-0 items-center gap-2 text-[10px]">
                                                                                            {candidates.length > 0 && <span className="text-amber-300" title={candidates[0].reason}>{subtitleReviewCopy?.candidate || ui("대사 후보")}</span>}
                                                                                            <button type="button" className="text-emerald-300 underline" title={ui("이 자막 줄 전체를 대사로 지정합니다. 목소리는 대사 일괄 적용으로 선택하세요.")} onClick={() => {
                                                                                                const updated = localSubtitles.map((sub, index) => index === item.subtitleIndex ? { ...sub, dialogue_override: true } : sub)
                                                                                                void persistVrewVoiceSubtitles(updated)
                                                                                            }}>{subtitleReviewCopy?.markDialogue || ui("대사로 지정")}</button>
                                                                                            <button type="button" className="text-gray-400 underline" onClick={() => {
                                                                                                const current = speechSubtitlesRef.current
                                                                                                const updated = assignSubtitleNarration(current, item.subtitleIndex, selectedVoice, voiceNameById, isSubtitleNarration)
                                                                                                if (String(updated[item.subtitleIndex]?.voice_id || selectedVoice) !== String(current[item.subtitleIndex]?.voice_id || selectedVoice)) {
                                                                                                    if (isPlayingPreview) stopVrewPlayback()
                                                                                                    markVrewSegmentStale(updated[item.subtitleIndex], item.subtitleIndex)
                                                                                                }
                                                                                                void persistVrewVoiceSubtitles(updated)
                                                                                            }}>{subtitleReviewCopy?.markNarration || ui("내레이션")}</button>
                                                                                            {typeof item.dialogue_override === 'boolean' && <button type="button" className="text-amber-300 underline" onClick={() => {
                                                                                                const updated = localSubtitles.map((sub, index) => {
                                                                                                    if (index !== item.subtitleIndex) return sub
                                                                                                    const { dialogue_override, ...rest } = sub
                                                                                                    return rest
                                                                                                })
                                                                                                void persistVrewVoiceSubtitles(updated)
                                                                                            }}>{subtitleReviewCopy?.automatic || ui("자동 판별")}</button>}
                                                                                        </span>
                                                                                    )}
                                                                                {!hasSingleGroupVoice && (
                                                                                    <span
                                                                                        title={ui(blockVoiceName)}
                                                                                        className={`hidden max-w-24 truncate rounded border px-2 py-1 text-[10px] font-bold leading-none sm:inline ${
                                                                                            isDialogueBlock
                                                                                                ? voiceGenderById.get(blockVoiceId) === 'female'
                                                                                                    ? 'border-pink-400/40 bg-pink-500/15 text-pink-200'
                                                                                                    : voiceGenderById.get(blockVoiceId) === 'male'
                                                                                                    ? 'border-sky-200 bg-sky-300/90 text-sky-950'
                                                                                                    : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-100'
                                                                                                : 'border-cyan-400/20 bg-cyan-500/10 text-cyan-100'
                                                                                        }`}
                                                                                    >
                                                                                        {ui(blockVoiceName)}
                                                                                    </span>
                                                                                )}
                                                                                </div>

                                                                            </div>
                                                                        )
                                                                    })}
                                                                </div>
                                                            ) : (
                                                                <>
                                                                    <div className="text-xs text-white leading-relaxed font-sans">
                                                                        {group.subtitles.map((item: any) => <span key={item.subtitleIndex}>{renderAiDialogue(item, item.subtitleIndex)}{' '}</span>)}
                                                                    </div>
                                                                    {group.subtitles.length > 1 && (
                                                                        <div className="mt-2 flex flex-wrap gap-1">
                                                                            {group.subtitles.map((item: any, lineIndex: number) => (
                                                                                <button
                                                                                    key={item.id || `${sNum}-${lineIndex}`}
                                                                                    type="button"
                                                                                    onClick={(event) => {
                                                                                        event.stopPropagation()
                                                                                        selectSubtitlePreview(item.subtitleIndex)
                                                                                    }}
                                                                                    className={`text-[9px] px-1.5 py-0.5 rounded border transition-all ${
                                                                                        selectedSubIndex === item.subtitleIndex
                                                                                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                                                                            : 'bg-black/20 border-white/10 text-gray-400 hover:text-white'
                                                                                    }`}
                                                                                >
                                                                                    {lineIndex + 1}
                                                                                </button>
                                                                            ))}
                                                                        </div>
                                                                    )}
                                                                </>
                                                            )}
                                                        </div>
                                                        <div
                                                            className={`${isVrewSubtitleMode ? 'hidden' : 'w-12'} shrink-0 self-center flex flex-col items-center`}
                                                            onClick={(event) => event.stopPropagation()}
                                                        >
                                                            <label className="block text-[9px] text-gray-500 mb-1 whitespace-nowrap">
                                                                {isVrewSubtitleMode ? ui("씬 나레이션 성우") : ui("나레이션 성우")}
                                                            </label>
                                                            {renderVoicePicker(
                                                                `scene-${sNum}`,
                                                                groupNarrationVoiceId,
                                                                (nextVoiceId, allNarration) => setSubtitleGroupVoice(group, nextVoiceId, undefined, allNarration),
                                                                `씬 ${sNum} 나레이션 성우`,
                                                                'default', 'right', false,
                                                                { description: voiceCopy.sceneScope, speakerContext: { name: '', gender: '', count: localSubtitles.filter(isSubtitleNarration).length, narration: true } }
                                                            )}
                                                        </div>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    </div>
                                </div>

                                {/* 우측 캔버스 프리뷰 및 편집 패널 (Col 4~5) */}
                                <div className="std-subtitle-preview contents lg:block lg:min-w-0 lg:min-h-0 lg:overflow-hidden">
                                    <div className="contents lg:flex lg:flex-col lg:gap-3 lg:w-full lg:h-full lg:overflow-y-auto lg:pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                    {/* 16:9 캔버스 프리뷰 */}
                                    <div className="order-1 shrink-0 bg-[#181d26] border border-white/10 rounded-b-lg sm:rounded-b-xl overflow-hidden shadow flex flex-col lg:order-none">
                                        {bgmAsset && (
                                            <audio
                                                ref={previewBgmAudioRef}
                                                src={previewBgmUrl || undefined}
                                                onLoadedMetadata={event => updatePreviewBgmVolume(event.currentTarget, playbackTime)}
                                                onDurationChange={event => updatePreviewBgmVolume(event.currentTarget, playbackTime)}
                                                preload="auto"
                                                loop={bgmLoop}
                                                className="hidden"
                                                aria-hidden="true"
                                            />
                                        )}
                                        {(currentAeClip || currentPreviewVideoAsset) && resolvedPreviewVideo?.key === previewVideoKey && resolvedPreviewVideo.error && <div role="alert" className="flex items-center gap-2 p-2 text-xs text-amber-200">
                                            {ui('씬 영상을 불러오지 못했습니다.')}<button type="button" className="underline" onClick={() => setPreviewVideoRetry(value => value + 1)}>{ui('다시 시도')}</button></div>}
                                        {previewAudioError && !legacyStorageErrorPattern.test(previewAudioError) && <div role="alert" className="p-3 text-xs text-red-300 bg-red-950/50">{previewAudioError}</div>}

                                        <div
                                            className="relative aspect-video shrink-0 bg-black flex items-center justify-center overflow-hidden [container-type:inline-size]"
                                            style={currentSubImageUrl ? { backgroundImage: `url(${JSON.stringify(currentSubImageUrl)})`, backgroundSize: 'cover', backgroundPosition: 'center' } : !currentSubVideoUrl && selectedImageTemplatePreset
                                                ? { backgroundColor: templateCanvasBgColor }
                                                : undefined}
                                        >
                                            {currentSubVideoUrl ? (
                                                <video
                                                    key={`${selectedProject?.project?.id}:${currentPreviewSceneNumber}:${currentSubVideoUrl}`}
                                                    ref={vrewPreviewVideoRef}
                                                    src={currentSubVideoUrl}
                                                    aria-label={currentAeClip ? `씬 ${currentPreviewSceneNumber} AE 결과 미리보기` : undefined}
                                                    poster={currentSubImageUrl || undefined}
                                                    preload="auto"
                                                    onLoadedMetadata={event => {
                                                        setPreviewClipDuration({ url: currentSubVideoUrl, duration: event.currentTarget.duration })
                                                        updatePreviewVideoPlayback()
                                                    }}
                                                    onLoadedData={updatePreviewVideoPlayback}
                                                    onCanPlay={updatePreviewVideoPlayback}
                                                    onSeeked={updatePreviewVideoPlayback}
                                                    onWaiting={updatePreviewVideoPlayback}
                                                    onDurationChange={event => setPreviewClipDuration({ url: currentSubVideoUrl, duration: event.currentTarget.duration })}
                                                    onError={() => {
                                                        const source = scenePreviewSourcesRef.current.get(previewVideoKey)
                                                        scenePreviewSourcesRef.current.delete(previewVideoKey)
                                                        if (source) void source.then(value => value.revoke()).catch(() => {})
                                                        setResolvedPreviewVideo({ key: previewVideoKey, url: '', error: true })
                                                    }}
                                                    style={currentAeClip ? undefined : currentPreviewIsWorkerVideo ? previewImageMotionStyle : sceneClipTailStyle(
                                                        playbackTime, previewMotionStart, previewMotionEnd,
                                                        previewClipDuration?.url === currentSubVideoUrl ? previewClipDuration.duration : 0,
                                                    )}
                                                    className="w-full h-full object-cover"
                                                    muted
                                                    playsInline
                                                />
                                            ) : currentMouthPreview.isMouthPreview ? (
                                                <>
                                                    <video key={currentMouthPreview.url} src={runtimeAssetUrl(currentMouthPreview.url) || undefined}
                                                        poster={currentSubImageUrl || undefined} autoPlay loop muted playsInline
                                                        aria-label={ui(currentMouthPreview.label)} className="w-full h-full object-cover" />
                                                    <span role="note" className="absolute top-2 left-2 z-20 rounded bg-black/80 px-2 py-1 text-[10px] text-cyan-200">
                                                        {ui(currentMouthPreview.label)}
                                                    </span>
                                                </>
                                            ) : currentSubImageUrl ? (
                                                <img
                                                    src={currentSubImageUrl}
                                                    alt="Preview"
                                                    loading="eager"
                                                    decoding="async"
                                                    fetchPriority="high"
                                                    style={isWuxiaMovingtoon(selectedProject.project) ? undefined : previewImageMotionStyle}
                                                    className="w-full h-full object-cover"
                                                />
                                            ) : (
                                                <div className="w-full h-full bg-[#0b0e14] flex flex-col items-center justify-center text-gray-600 gap-1 select-none">
                                                    <span className="text-2xl opacity-40">🖼️</span>
                                                    <span className="text-[10px] font-mono text-gray-500">{ui("이미지 없음 (업로드 대기)")}</span>
                                                </div>
                                            )}
                                            {previewVideoBuffering && (
                                                <div role="status" className="absolute top-2 left-2 z-20 rounded bg-black/80 px-3 py-2 text-xs text-white">
                                                    {resolvedPreviewVideo?.key === previewVideoKey && resolvedPreviewVideo.error ? (
                                                        <button onClick={() => setPreviewVideoRetry(value => value + 1)}>
                                                            {{ ko: ui("영상 로딩 실패 · 다시 시도"), en: 'Video loading failed · Retry', vi: 'Tải video thất bại · Thử lại', th: 'โหลดวิดีโอไม่สำเร็จ · ลองอีกครั้ง' }[currentLocale]}
                                                        </button>
                                                    ) : ({ ko: ui("영상 준비 중…"), en: 'Preparing video…', vi: 'Đang chuẩn bị video…', th: 'กำลังเตรียมวิดีโอ…' }[currentLocale])}
                                                </div>
                                            )}
                                            {previewTransition && (previewTransition.videoUrl || previewTransition.imageUrl) && (
                                                <div
                                                    key={previewTransition.key}
                                                    className="absolute inset-0 z-10 overflow-hidden pointer-events-none"
                                                    style={{ willChange: 'opacity, transform, filter' }}
                                                >
                                                    {previewTransition.videoUrl && !previewTransition.imageUrl ? (
                                                        <video
                                                            src={previewTransition.videoUrl}
                                                            className="w-full h-full object-cover"
                                                            autoPlay
                                                            muted
                                                            playsInline
                                                            style={previewTransitionLayerStyle(previewTransition.effect, previewTransition.exiting)}
                                                        />
                                                    ) : (
                                                        <img
                                                            src={previewTransition.imageUrl}
                                                            alt=""
                                                            decoding="async"
                                                            className="w-full h-full object-cover"
                                                            style={previewTransitionLayerStyle(previewTransition.effect, previewTransition.exiting)}
                                                        />
                                                    )}
                                                </div>
                                            )}
                                            {currentAeClip && currentSubVideoUrl && <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-[10px] text-cyan-100">씬 {currentPreviewSceneNumber} · {currentAeClip === previewJob?.id ? 'AE 결과' : '이전 AE 결과'}</span>}
                                            {!currentAeClip && selectedImageTemplatePreset && <StdTemplateOverlay locale={currentLocale} layers={textLayers}
                                                savedImage={selectedProject?.project?.project_payload?.render_settings?.std_template_overlay_png_data_url}
                                                savedLayers={selectedProject?.project?.project_payload?.render_settings?.std_template_overlay_layers} />}
                                            {wuxiaMode && !currentAeClip && <StdWuxiaScenePreview project={selectedProject.project} sceneNumber={currentPreviewSceneNumber} silentClock={silentScenePreview || { start: previewMotionStart, duration: Math.max(0, previewMotionEnd - previewMotionStart) }} stillSource={!currentSubVideoUrl && !currentPreviewVideoAsset} subtitles={silentScenePreview ? [] : localSubtitles} seconds={silentScenePreview ? silentScenePreview.start + silentScenePreview.elapsed : playbackTime} headers={authedJsonHeaders} playing={silentScenePreview ? silentScenePlaying : isPlayingPreview} audioClock={silentScenePreview ? undefined : vrewVisualClockRef} />}
                                            {/* 실시간 폰트/스타일 자막 오버레이 (항상 1줄 고정) */}
                                            {(() => {
                                                if (!usesStandardSubtitles(selectedProject.project)) return null
                                                return (
                                            <div
                                                    className="absolute inset-x-0 text-center select-none flex items-center justify-center pointer-events-none"
                                                style={{
                                                    bottom: `${subPosY}%`,
                                                }}
                                            >
                                                <div
                                                    className="inline-block"
                                                    style={{
                                                        fontFamily: subFontFamily,
                                                        color: subTextColor,
                                                        // Same 440px reference canvas as services/subtitle_layout.py.
                                                        fontSize: `${Math.min(22, Math.max(13, Number(subFontSize) * 2.8)) / 4.4}cqw`,
                                                        padding: '0.3em 0.6em',
                                                        borderRadius: '0.25em',
                                                        fontWeight: 400,
                                                        whiteSpace: 'nowrap',
                                                        lineHeight: '1',
                                                        WebkitTextStroke: `${Math.max(0, Number(subStrokeWidth) || 0) / 19.2}cqw ${subStrokeColor}`,
                                                        paintOrder: 'stroke fill',
                                                        backgroundColor: subBgStrip ? hexToRgba(subBgColor, subBgOpacity) : 'transparent',
                                                    }}
                                                >
                                                    {currentSub.text}
                                                </div>
                                            </div>
                                                )
                                            })()}
                                        </div>

                                        {/* 커스텀 플레이어 바 */}
                                        {silentScenePreview ? <div className="flex items-center gap-3 border-t border-white/5 bg-[#13171e] p-2 text-xs text-gray-300">
                                            <button type="button" aria-label={silentScenePlaying ? '씬 미리보기 일시정지' : '씬 미리보기 재생'} onClick={() => {
                                                if (silentScenePreview.elapsed >= silentScenePreview.duration) setSilentScenePreview({ ...silentScenePreview, elapsed: 0 })
                                                setSilentScenePlaying(!silentScenePlaying)
                                            }} className="rounded-full bg-cyan-500/10 p-1 text-cyan-400">{silentScenePlaying ? <Pause size={16} /> : <Play size={16} />}</button>
                                            <span>씬 {silentScenePreview.sceneNumber} 미리보기 · {silentScenePreview.elapsed.toFixed(1)} / {silentScenePreview.duration.toFixed(1)}초</span>
                                            <input aria-label="씬 미리보기 위치" type="range" min={0} max={silentScenePreview.duration} step={0.04} value={silentScenePreview.elapsed} onChange={event => { setSilentScenePlaying(false); setSilentScenePreview({ ...silentScenePreview, elapsed: Number(event.target.value) }) }} className="min-w-0 flex-1" />
                                        </div> : <div className="p-2 bg-[#13171e] border-t border-white/5 flex flex-col gap-1.5">
                                            <div
                                                role="slider" tabIndex={0} aria-label="Preview playback position"
                                                aria-valuemin={0} aria-valuemax={totalDuration} aria-valuenow={playbackTime}
                                                onKeyDown={event => {
                                                    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
                                                    event.preventDefault()
                                                    stopVrewPlayback()
                                                    setPreviewTransition(null)
                                                    const fps = Number(selectedProject?.project?.project_payload?.render_settings?.motion?.fps) || 24
                                                    const targetTime = event.key === 'Home' ? 0 : event.key === 'End' ? totalDuration
                                                        : Math.max(0, Math.min(totalDuration, playbackTime + (event.key === 'ArrowRight' ? 1 : -1) / fps))
                                                    const index = localSubtitles.findIndex(subtitle => targetTime >= Number(subtitle.start_num ?? subtitle.start_time ?? 0) && targetTime < Number(subtitle.end_num ?? subtitle.end_time ?? 0))
                                                    if (index >= 0) setSelectedSubIndex(index)
                                                    setPlaybackTime(targetTime)
                                                }}
                                                onClick={(e) => {
                                                    const rect = e.currentTarget.getBoundingClientRect()
                                                    const clickX = e.clientX - rect.left
                                                    const pct = Math.max(0, Math.min(1, clickX / rect.width))
                                                    const targetTime = Math.round(pct * totalDuration * 10) / 10
                                                    stopVrewPlayback()
                                                    setPreviewTransition(null)
                                                    const targetIndex = localSubtitles.findIndex(subtitle => (
                                                        targetTime >= Number(subtitle.start_num ?? subtitle.start_time ?? 0)
                                                        && targetTime < Number(subtitle.end_num ?? subtitle.end_time ?? 0)
                                                    ))
                                                    if (targetIndex >= 0) setSelectedSubIndex(targetIndex)
                                                    setPlaybackTime(targetTime)
                                                }}
                                                className="w-full h-1.5 bg-gray-700 hover:h-2.5 rounded-full overflow-hidden cursor-pointer transition-all relative group"
                                            >
                                                <div
                                                    className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full transition-all"
                                                    style={{ width: `${Math.min(100, (playbackTime / totalDuration) * 100)}%` }}
                                                />
                                            </div>
                                            <div className="flex flex-col gap-1 text-[11px] text-gray-400 sm:flex-row sm:items-center sm:justify-between">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <button
                                                        onClick={isVrewSubtitleMode ? handleToggleVrewPlayback : () => setIsPlayingPreview(!isPlayingPreview)}
                                                        className="p-1 rounded-full bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 hover:text-white transition-all"
                                                        title={isVrewSubtitleMode ? (isPlayingPreview ? '자막 미리듣기 정지' : '현재 자막부터 연속 미리듣기') : (isPlayingPreview ? "일시정지" : "재생")}
                                                    >
                                                        {isPlayingPreview ? <Pause className="h-4 w-4 fill-cyan-400" /> : <Play className="h-4 w-4 fill-cyan-400" />}
                                                    </button>
                                                    <span className="font-mono text-white font-bold whitespace-nowrap">
                                                        {formatTime(playbackTime)} <span className="text-gray-500">/</span> {formatTime(totalDuration)}
                                                    </span>
                                                    {currentSub.is_hook_zone && (
                                                        <span className="text-[9px] bg-orange-600/30 text-orange-400 px-1.5 py-0.5 rounded font-bold border border-orange-500/30">
                                                            🎬 {currentLocale === "th" ? "ช่วงเปิด 5 วินาที ฉาก" : ui("5초 훅 씬")} #{currentSub.scene_number}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center justify-between gap-2 text-[10px] sm:justify-start">
                                                    <button
                                                        onClick={() => {
                                                            stopVrewPlayback()
                                                            stopPreviewBgm(true)
                                                            previewVideoIdentityRef.current = ''
                                                            if (vrewPreviewVideoRef.current) {
                                                                vrewPreviewVideoRef.current.dataset.finished = ''
                                                                vrewPreviewVideoRef.current.currentTime = 0
                                                            }
                                                            setSelectedSubIndex(0)
                                                            setPlaybackTime(0)
                                                        }}
                                                        className="text-gray-400 hover:text-white px-1.5 py-0.5 bg-[#202632] rounded"
                                                    >
                                                        {t('sub_back_to_start')}
                                                    </button>
                                                    <span className="text-gray-500 font-mono">
                                                        {(playbackTime).toFixed(1)}s
                                                    </span>
                                                </div>
                                            </div>
                                        <SubtitleSfxPreview key={selectedProject?.project?.id} projectId={selectedProject?.project?.id}
                                            cues={sfxCues} subtitles={localSubtitles} assets={selectedProject?.assets || []}
                                            audioContextRef={speechContextRef} headers={authedJsonHeaders} time={playbackTime} playing={isVrewSubtitleMode ? isNarrationPlaying : isPlayingPreview} onError={setMessage} />
                                            {bgmAsset && bgmRange.valid && playbackTime >= bgmRange.start && playbackTime < bgmRange.end && <BackgroundAudioWaveform locale={currentLocale} src={previewBgmUrl} time={Math.max(0, playbackTime - bgmRange.start)}
                                                startTime={bgmRange.start} fadeIn={bgmRange.fadeIn} fadeOut={bgmRange.fadeOut}
                                                timelineDuration={Math.max(0, bgmRange.end - bgmRange.start)} muted={bgmVolume === 0 || playbackTime < bgmRange.start || playbackTime >= bgmRange.end} loop={bgmLoop} />}
                                        </div>}
                                    </div>

                                    {/* 탭: 자막 편집 / 배경음/효과음 */}
                                    <div className="order-3 bg-[#181d26] border border-white/10 rounded-lg sm:rounded-xl p-2.5 shadow flex flex-col gap-2 lg:order-none">
                                        <div className="flex items-center gap-4 border-b border-white/5 pb-1 text-xs font-bold">
                                            <button
                                                onClick={() => setSubEditTab('subtitle')}
                                                className={`pb-1 transition-colors ${
                                                    subEditTab === 'subtitle' ? 'text-blue-400 border-b-2 border-blue-400' : 'text-gray-400 hover:text-white'
                                                }`}
                                            >
                                                {t('sub_edit_tab')}
                                            </button>
                                            <button
                                                onClick={() => setSubEditTab('bgm')}
                                                className={`pb-1 transition-colors ${
                                                    subEditTab === 'bgm' ? 'text-blue-400 border-b-2 border-blue-400' : 'text-gray-400 hover:text-white'
                                                }`}
                                            >
                                                {t('sub_bgm_sfx_tab')}
                                            </button>
                                        </div>

                                        {subEditTab === 'subtitle' && silentScenePreview ? <div className="text-xs text-gray-400">씬 {silentScenePreview.sceneNumber}에는 편집할 음성 구간이 없습니다.</div> : subEditTab === 'subtitle' ? (
                                            <div className="space-y-2">
                                                <div className="flex flex-col gap-1.5 text-xs font-bold text-white min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between">
                                                    <span>{t('sub_selected_range_edit')}</span>
                                                    <div className="grid grid-cols-3 gap-1 min-[420px]:flex min-[420px]:items-center">
                                                        <button type="button" onClick={() => adjustSubtitleTiming(selectedSubIndex, 'both', -0.1)} className="text-[10px] px-2 py-0.5 bg-[#202632] border border-white/10 rounded">-0.1s</button>
                                                        <button type="button" onClick={() => adjustSubtitleTiming(selectedSubIndex, 'both', 0.1)} className="text-[10px] px-2 py-0.5 bg-[#202632] border border-white/10 rounded">+0.1s</button>
                                                        <button
                                                            type="button"
                                                            onClick={() => void handleSaveSubtitles().catch(() => {})}
                                                            disabled={subtitleSaveState === 'saving'}
                                                            className="text-[10px] px-2.5 py-0.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-bold transition-all active:scale-95"
                                                        >
                                                            {t('btn_save')}
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="flex items-center justify-between text-[11px] text-gray-400 bg-[#14181f] px-2 py-1.5 rounded border border-white/5">
                                                    <span className="text-blue-400 font-bold">{t('sub_current_image')}</span>
                                                    <span className="font-mono">{Number(currentSub.start_time).toFixed(1)}s ~ {Number(currentSub.end_time).toFixed(1)}s</span>
                                                </div>

                                                <div className="grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2">
                                                    <div className="flex min-w-0 items-center justify-between gap-1 text-[11px] text-gray-400 bg-[#14181f] px-2 py-1.5 rounded border border-white/5">
                                                        <span className="shrink-0 text-gray-300 font-bold">{t('sub_start_time')}</span>
                                                        <div className="flex min-w-0 items-center gap-1">
                                                            <span className="font-mono text-white">{Number(currentSub.start_time).toFixed(1)}s</span>
                                                            <button type="button" onClick={() => adjustSubtitleTiming(selectedSubIndex, 'start', -0.1)} className="text-[9px] px-1.5 py-0.5 bg-[#202632] border border-white/10 rounded">-0.1s</button>
                                                            <button type="button" onClick={() => adjustSubtitleTiming(selectedSubIndex, 'start', 0.1)} className="text-[9px] px-1.5 py-0.5 bg-[#202632] border border-white/10 rounded">+0.1s</button>
                                                        </div>
                                                    </div>

                                                    <div className="flex min-w-0 items-center justify-between gap-1 text-[11px] text-gray-400 bg-[#14181f] px-2 py-1.5 rounded border border-red-500/20">
                                                        <span className="shrink-0 text-red-400 font-bold">{t('sub_end_time')}</span>
                                                        <div className="flex min-w-0 items-center gap-1">
                                                            <span className="font-mono text-white">{Number(currentSub.end_time).toFixed(1)}s</span>
                                                            <button type="button" onClick={() => adjustSubtitleTiming(selectedSubIndex, 'end', -0.1)} className="text-[9px] px-1.5 py-0.5 bg-[#202632] border border-white/10 rounded">-0.1s</button>
                                                            <button type="button" onClick={() => adjustSubtitleTiming(selectedSubIndex, 'end', 0.1)} className="text-[9px] px-1.5 py-0.5 bg-[#202632] border border-white/10 rounded">+0.1s</button>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Vrew 스타일 자막 토큰 에디터 */}
                                                <div className="rounded-lg border border-white/10 bg-[#14181f] p-1.5">
                                                    {isSubtitleTextEditing ? (
                                                        <textarea
                                                            ref={subtitleTextEditorRef}
                                                            rows={2}
                                                            wrap="soft"
                                                            value={currentSub.text}
                                                            onSelect={event => {
                                                                subtitleTextSelectionRef.current = {
                                                                    subtitleIndex: selectedSubIndex,
                                                                    cursor: event.currentTarget.selectionStart ?? 0,
                                                                }
                                                            }}
                                                            onBlur={() => {
                                                                setIsSubtitleTextEditing(false)
                                                                if (subtitleTextSaveTimerRef.current) void persistVrewVoiceSubtitles(speechSubtitlesRef.current)
                                                            }}
                                                            onChange={e => {
                                                                const newText = e.target.value
                                                                const wasDialogue = isSubtitleDialogue(currentSub, selectedSubIndex)
                                                                const updatedSub = {
                                                                    ...currentSub,
                                                                    text: newText,
                                                                    ...(currentSub.editor_speaker?.text === currentSub.text ? {
                                                                        editor_speaker: { ...currentSub.editor_speaker, text: newText },
                                                                    } : {}),
                                                                    ...(wasDialogue ? { dialogue_override: true } : {}),
                                                                }
                                                                if (isVrewSubtitleMode && isPlayingPreview) stopVrewPlayback()
                                                                if (isVrewSubtitleMode) markVrewSegmentStale(updatedSub, selectedSubIndex)
                                                                scheduleSubtitleTextSave(speechSubtitlesRef.current.map((s, idx) => idx === selectedSubIndex ? updatedSub : s))
                                                            }}
                                                            className="w-full min-h-12 resize-none overflow-hidden rounded-md border border-blue-500 bg-[#10151d] px-2 py-1.5 text-xs leading-5 text-white focus:outline-none"
                                                        />
                                                    ) : (
                                                        <div className="flex items-start gap-1.5">
                                                            <SubtitleSfxEditor locale={currentLocale}
                                                                speaker={isSubtitleDialogue(currentSub, selectedSubIndex) ? subtitleSpeakers[selectedSubIndex] : null}
                                                                characters={speakerCharacters}
                                                                projectId={selectedProject.project.id} headers={authedJsonHeaders} onPreviewOpen={stopVrewPlayback}
                                                                key={selectedProject?.project?.id}
                                                                subtitle={currentSub} subtitleIndex={selectedSubIndex} subtitles={localSubtitles}
                                                                assets={(selectedProject?.assets || []).filter(a => audioAssetRole(a) === 'sfx' && ['uploaded', 'assigned'].includes(a.status))}
                                                                onRegistered={registerSelectedSfx} onUpload={uploadSelectableSfx} cues={sfxCues} selectedAssetId={selectedSfxAssetId} onSelect={setSelectedSfxAssetId}
                                                                onEdit={() => setIsSubtitleTextEditing(true)} onError={setMessage}
                                                                activeTokenIndex={isPlayingPreview ? vrewActiveTokenAtPlaybackTime(currentSub, playbackTime) : -1}
                                                                onSave={async cues => {
                                                                    await updateBgmSfxSettings({ ...bgmSfxSettings, sfx_cues: cues }, undefined, localSubtitles)
                                                                    setMessage(ui('효과음 위치를 저장했습니다.'))
                                                                }}
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setIsSubtitleTextEditing(true)}
                                                                title={ui("자막 텍스트 편집")}
                                                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#10151d] text-gray-300 transition hover:border-white/20 hover:bg-[#202632] hover:text-white"
                                                            >
                                                                <Pencil size={14} />
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="space-y-3">
                                            <div className="grid grid-cols-2 gap-2">
                                                <input id="audioUploadInput" type="file" accept="audio/*" className="hidden" onChange={handleUploadExternalAudio} />
                                                <button
                                                    type="button"
                                                    onClick={() => document.getElementById('audioUploadInput')?.click()}
                                                    className="flex h-8 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-gray-600 px-2 text-[11px] font-bold text-gray-200 transition hover:bg-white/5 hover:text-white"
                                                    title={ui("배경 오디오를 업로드합니다. 내레이션은 유지됩니다.")}
                                                >
                                                    <Upload size={13} className="shrink-0 text-yellow-300" />
                                                    {ui("오디오")}
                                                </button>
                                                <input id="std-bgm-upload" type="file" accept="audio/*" className="hidden" onChange={handleUploadBgmFile} disabled={uploadingKey === 'bgm-upload'} />
                                                <button
                                                    type="button"
                                                    onClick={() => document.getElementById('std-bgm-upload')?.click()}
                                                    disabled={uploadingKey === 'bgm-upload'}
                                                    aria-busy={uploadingKey === 'bgm-upload'}
                                                    className="flex h-8 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 text-[11px] font-black text-cyan-200 transition hover:bg-cyan-500/20 disabled:cursor-wait disabled:opacity-60"
                                                >
                                                    <Upload size={13} className="shrink-0" />
                                                    {uploadingKey === 'bgm-upload' ? ui('BGM 업로드·저장 중…') : ui("BGM배경음")}
                                                </button>
                                            </div>
                                                <input id="std-sfx-upload" type="file" accept="audio/*" className="hidden" onChange={handleUploadCurrentSfxFile} disabled={uploadingKey !== ''} />
                                                <button type="button" disabled={uploadingKey !== ''}
                                                    onClick={() => document.getElementById('std-sfx-upload')?.click()}
                                                    className="w-full rounded border border-purple-400/40 bg-purple-500/10 px-3 py-2 text-xs text-purple-200 disabled:opacity-50">
                                                    {uploadingKey === 'sfx-upload' ? ui('효과음 업로드·저장 중…') : ui('효과음 업로드 · 자막에 삽입')}
                                                </button>
                                                <p className="text-[11px] text-gray-400">{ui('BGM은 지정한 씬 구간에서 재생됩니다. 문 두드림 같은 소리는 효과음으로 업로드한 뒤 자막의 + 버튼으로 삽입하세요.')}</p>
                                                {selectedProject && <SubtitleSfxPicker locale={currentLocale}
                                                    key={selectedProject.project.id} projectId={selectedProject.project.id} headers={authedJsonHeaders}
                                                    assets={(selectedProject.assets || []).filter(a => audioAssetRole(a) === 'sfx' && ['uploaded', 'assigned'].includes(a.status))}
                                                    onRegistered={registerSelectedSfx} onUpload={uploadSelectableSfx} value={selectedSfxAssetId} openRequest={sfxPickerOpenRequest} disabled={uploadingKey !== ''}
                                                    onOpen={() => setSfxPickerOpenRequest(0)} onChange={id => {
                                                        setSelectedSfxAssetId(id)
                                                        if (id) setSubEditTab('subtitle')
                                                    }} />}
                                                {selectedProject && <SubtitleSfxPicker locale={currentLocale} role="bgm"
                                                    projectId={selectedProject.project.id} headers={authedJsonHeaders}
                                                    assets={(selectedProject.assets || []).filter(a => audioAssetRole(a) === 'bgm' && ['uploaded', 'assigned'].includes(a.status))}
                                                    value={bgmSfxSettings.bgm_asset_id || ''} disabled={savingBgmVolume || uploadingKey !== ''}
                                                    onOpen={() => stopVrewPlayback()} onUpload={file => uploadDriveAudioAsset(file, 'bgm')}
                                                    onChange={async (id, asset) => {
                                                        setSavingBgmVolume(true)
                                                        try {
                                                            await updateBgmSfxSettings({ ...bgmSfxSettings, bgm_asset_id: id || null,
                                                                bgm_file_name: asset?.file_name || null, bgm_volume: backgroundVolume(bgmVolume),
                                                                bgm_loop: bgmLoop, bgm_start_scene: bgmStartScene, bgm_start_subtitle: bgmStartSubtitle, bgm_end_scene: bgmEndScene,
                                                                bgm_fade_in: bgmFadeIn, bgm_fade_out: bgmFadeOut },
                                                                asset ? [asset, ...selectedProject.assets.filter(a => a.id !== asset.id)] : undefined)
                                                            setMessage(id ? ui('배경음 선택과 씬 구간을 저장했습니다.') : ui('배경음 적용을 해제했습니다.'))
                                                        } catch (error: any) { setMessage(error.message || ui('배경음 저장 실패')); throw error }
                                                        finally { setSavingBgmVolume(false) }
                                                    }} />}
                                                {(bgmAsset?.file_name || bgmSfxSettings.bgm_file_name) && (
                                                    <div className="truncate text-[11px] text-cyan-200" title={bgmAsset?.file_name || bgmSfxSettings.bgm_file_name}>
                                                        BGM · {bgmAsset?.file_name || bgmSfxSettings.bgm_file_name}
                                                    </div>
                                                )}
                                                {(currentSfxAsset?.file_name || currentSfxCue?.file_name) && (
                                                    <div className="truncate text-[11px] text-purple-200" title={currentSfxAsset?.file_name || currentSfxCue?.file_name}>
                                                        SFX · {currentSfxAsset?.file_name || currentSfxCue?.file_name}
                                                    </div>
                                                )}
                                                <div className="grid grid-cols-2 gap-2 text-[11px] text-gray-300">
                                                    <label>{ui('시작 씬')}<select aria-label={ui('배경음 시작 씬')} value={bgmStartScene} disabled={savingBgmVolume} onChange={event => { setBgmStartScene(Number(event.target.value)); setBgmStartSubtitle(1) }} className="ml-2 rounded bg-[#10151c] p-1">
                                                        <option value={0}>{ui('처음부터')}</option>{Array.from(new Set(localSubtitles.map(row => Number(row.scene_number)).filter(n => n > 0))).sort((a,b) => a-b).map(n => <option key={n} value={n}>{ui('{n}번 씬', { n })}</option>)}
                                                    </select></label>
                                                    <label>{ui('종료 씬')}<select aria-label={ui('배경음 종료 씬')} value={bgmEndScene} disabled={savingBgmVolume} onChange={event => setBgmEndScene(Number(event.target.value))} className="ml-2 rounded bg-[#10151c] p-1">
                                                        <option value={0}>{ui('끝까지')}</option>{Array.from(new Set(localSubtitles.map(row => Number(row.scene_number)).filter(n => n > 0))).sort((a,b) => a-b).map(n => <option key={n} value={n}>{ui('{n}번 씬', { n })}</option>)}
                                                    </select></label>
                                                    <label className="col-span-2 flex min-w-0 items-center gap-2">{ui('시작 자막')}
                                                        <select aria-label={ui('배경음 시작 자막')} value={bgmStartSubtitle} disabled={savingBgmVolume || !bgmStartScene}
                                                            onChange={event => setBgmStartSubtitle(Number(event.target.value))} className="min-w-0 flex-1 rounded bg-[#10151c] p-1">
                                                            {!bgmStartScene ? <option value={1}>{ui('처음부터')}</option> : bgmStartSubtitles.map((row, index) => (
                                                                <option key={index + 1} value={index + 1}>{index + 1} · {String(row.text || '').slice(0, 80)}</option>
                                                            ))}
                                                            {bgmStartScene > 0 && !bgmStartSubtitles[bgmStartSubtitle - 1] && <option value={bgmStartSubtitle} disabled>{ui('시작 자막을 다시 선택해 주세요.')}</option>}
                                                        </select>
                                                    </label>
                                                    <label>{ui('점점 크게 (초)')}<input aria-label={ui('배경음 페이드 인')} type="number" min="0" max="30" step="0.5" value={bgmFadeIn} disabled={savingBgmVolume} onChange={event => setBgmFadeIn(Math.max(0, Math.min(30, Number(event.target.value))))} className="ml-2 w-12 rounded bg-[#10151c] p-1" /></label>
                                                    <label>{ui('점점 작게 (초)')}<input aria-label={ui('배경음 페이드 아웃')} type="number" min="0" max="30" step="0.5" value={bgmFadeOut} disabled={savingBgmVolume} onChange={event => setBgmFadeOut(Math.max(0, Math.min(30, Number(event.target.value))))} className="ml-2 w-12 rounded bg-[#10151c] p-1" /></label>
                                                </div>
                                                <p className="text-[11px] text-gray-400">{ui('선택한 자막에서 시작해 종료 씬까지 이어집니다. 음악이 먼저 끝나면 멈추며, 배경음 반복을 켜면 구간 끝까지 반복됩니다.')}</p>
                                                {!bgmRange.valid && <p className="text-xs text-red-300">{ui('시작 자막·종료 씬을 확인해 주세요.')}</p>}
                                                <label className="flex items-center gap-1.5 text-[11px] text-cyan-200">
                                                    <input type="checkbox" checked={bgmLoop} disabled={savingBgmVolume}
                                                        onChange={event => setBgmLoop(event.target.checked)} className="accent-cyan-400" />
                                                    {ui("배경음 반복")}
                                                </label>
                                                <div className="flex items-center gap-2 text-[11px] text-gray-300">
                                                    <button type="button" onClick={toggleBgmMute} disabled={savingBgmVolume}
                                                        aria-label={bgmVolume === 0 ? ui('배경음 음소거 해제') : ui('배경음 음소거')}
                                                        aria-pressed={bgmVolume === 0}
                                                        title={bgmVolume === 0 ? ui('배경음 음소거 해제') : ui('배경음 음소거')}
                                                        className="shrink-0 rounded border border-cyan-500/30 p-1.5 text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-50">
                                                        {bgmVolume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
                                                    </button>
                                                    <label htmlFor="std-bgm-volume" className="shrink-0">{ui("배경음 볼륨")}</label>
                                                    <input id="std-bgm-volume" type="range" min="0" max="100" step="1"
                                                        value={Math.round(bgmVolume * 100)} disabled={savingBgmVolume}
                                                        onChange={event => setBgmVolume(backgroundVolume(Number(event.target.value) / 100))}
                                                        className="h-1 min-w-0 flex-1 cursor-pointer accent-cyan-400" />
                                                    <span className="w-8 text-right tabular-nums">{Math.round(bgmVolume * 100)}%</span>
                                                    <button type="button" disabled={savingBgmVolume || uploadingKey !== ''}
                                                        onClick={() => void saveBgmVolume()}
                                                        className="rounded border border-cyan-500/30 px-2 py-1 text-cyan-200 disabled:opacity-50">
                                                        {savingBgmVolume ? ui('저장 중...') : ui('저장')}
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    <StdSpeakerCoordinates
                                        locale={currentLocale}
                                        key={selectedProject.project.id} projectId={selectedProject.project.id}
                                        revision={selectedProject.project.updated_at || ''} headers={authedJsonHeaders}
                                        speakerProgress={dialogueSpeakerProgress}
                                        onMotionApplied={() => { void (async () => { const r = await fetch(`/api/std/projects/${selectedProject.project.id}`, { headers: authedJsonHeaders }); if (r.ok) { const value = await r.json(); setSelectedProject(prev => prev && prev.project.id === value.project?.id ? { ...prev, scenes: value.scenes, assets: value.assets } : prev) } })() }}
                                        selectedSceneNumber={currentPreviewSceneNumber} />
                                    {wuxiaMode && <StdWuxiaClipEditor project={selectedProject.project} sceneNumber={currentPreviewSceneNumber} silentDuration={silentScenePreview?.duration} subtitles={localSubtitles} headers={authedJsonHeaders} completedDelivery={Boolean(selectedProject.final_scene_delivery)}
                                        onChange={(clipPayload,assets,updatedAt)=>setSelectedProject(prev=>prev?.project.id===selectedProject.project.id?{...prev,assets,project:{...prev.project,updated_at:updatedAt,project_payload:{...prev.project.project_payload,...clipPayload}}}:prev)} />}
                                    {sceneClipTarget?.projectId===selectedProject.project.id && <StdSceneClipDialog key={sceneClipTarget.projectId+':'+sceneClipTarget.number}
                                        project={selectedProject.project} sceneNumber={sceneClipTarget.number} sceneTitle={selectedProject.scenes.find(s=>Number(s.scene_number)===sceneClipTarget.number)?.scene_title}
                                        silentDuration={sceneClipTarget.silentDuration} subtitles={localSubtitles} headers={authedJsonHeaders} wuxia={wuxiaMode} completedDelivery={Boolean(selectedProject.final_scene_delivery)}
                                        onStateClips={(clipPayload,assets,updatedAt)=>setSelectedProject(prev=>prev?.project.id===sceneClipTarget.projectId?{...prev,assets,project:{...prev.project,updated_at:updatedAt,project_payload:{...prev.project.project_payload,...clipPayload}}}:prev)}
                                        onUpload={file=>uploadAsset({scene_number:sceneClipTarget.number},'video',file)}
                                        onApplied={()=>{setMessage(`씬 ${sceneClipTarget.number} 영상 설정을 저장했습니다.`);setSceneClipTarget(null)}}
                                        onClose={()=>setSceneClipTarget(null)} />}
                                    {wuxiaMode && <div role="note" className="order-5 lg:order-none lg:mt-auto rounded border border-cyan-700/50 bg-cyan-950/30 p-2 text-xs text-cyan-100">무협 무빙툰 · 아래 대본은 음성·화자 편집용입니다. 일반 자막은 출력하지 않습니다. 화면에는 저장된 말풍선·반응·효과음 타이포만 표시합니다. 현재 연출 미리보기는 실제 녹음의 단어별 동기화 검증과 구분됩니다.</div>}
                                    {isVrewSubtitleMode && message && (
                                        <div role="status" aria-live="polite" data-subtitle-action-status title={message}
                                            className="order-5 rounded-lg border border-cyan-400/20 bg-[#172333] px-3 py-2 text-xs text-cyan-100 lg:order-none">
                                            {localizeSubtitleStatus(message, currentLocale)}
                                        </div>
                                    )}

                                    </div>
                                </div>
                            </div>
                        </div>
                        )
                    })()}

                    {/* [TTS 음성 생성 탭] */}
                    {currentNav === 'tts' && selectedProject && !isNonverbalProject(selectedProject.project) && (
                        <div className="space-y-4 max-w-7xl mx-auto w-full flex flex-col h-full">
                            <div className="bg-[#181d26] border border-white/10 rounded-xl p-3 shadow-md flex flex-wrap items-center justify-between gap-3 shrink-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/20 flex items-center gap-1">
                                        <span>📜</span> {selectedProject.scenes.length}개 씬 · {scriptCharCount.toLocaleString()}자 대본 로드됨
                                    </span>
                                </div>

                                <div className="flex items-center gap-3 flex-wrap">
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-bold text-gray-300">성우</span>
                                        <select
                                            value={selectedVoice}
                                            onChange={e => setSelectedVoice(e.target.value)}
                                            className="bg-[#202632] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-purple-500 min-w-[200px]"
                                        >
                                            {allVoices.map(v => (
                                                <option key={v.id} value={v.id}>{v.name}</option>
                                            ))}
                                        </select>
                                    </div>


                                    <label className="flex items-center gap-1.5 cursor-pointer bg-[#202632] px-2.5 py-1 rounded-lg border border-white/5">
                                        <span className="text-xs font-bold text-gray-300">다중 성우</span>
                                        <input
                                            type="checkbox"
                                            checked={multiVoice}
                                            onChange={e => setMultiVoice(e.target.checked)}
                                            className="sr-only peer"
                                        />
                                        <div className="relative w-7 h-4 bg-gray-600 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-purple-600" />
                                    </label>

                                    <button
                                        onClick={() => alert(ttsNoticeCopy(currentLocale).voiceSettingsSaved)}
                                        className="px-3 py-1.5 text-xs font-bold bg-[#202632] hover:bg-[#28303e] border border-white/10 text-gray-300 rounded-lg transition-all"
                                    >
                                        설정만 저장
                                    </button>
                                    <button
                                        onClick={() => void generateTts()}
                                        disabled={(generatingTts || backgroundTtsActive)}
                                        className="px-4 py-1.5 text-xs font-bold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-lg transition-all shadow-md flex items-center gap-1.5 disabled:opacity-50"
                                    >
                                        <Volume2 className={`h-3.5 w-3.5 ${(generatingTts || backgroundTtsActive) ? 'animate-bounce' : ''}`} />
                                        {(generatingTts || backgroundTtsActive) ? ui('음성 생성 중...') : ui('음성 생성')}
                                    </button>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1">
                                <div className="lg:col-span-4 space-y-4 flex flex-col">
                                    <div className="bg-[#181d26] border border-white/10 rounded-xl p-4 shadow space-y-2.5 border-l-4 border-l-purple-500">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-white flex items-center gap-1.5">
                                                <span>🎙️</span> 성우 음성 미리듣기 (Preview)
                                            </span>
                                            <span className="text-[10px] font-bold text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded">
                                                {selectedVoiceObj.gender === 'female' ? '여성' : selectedVoiceObj.gender === 'male' ? '남성' : '중립'}
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-gray-400 leading-tight">{selectedVoiceObj.description}</p>
                                        <audio
                                            key={selectedVoiceObj.id}
                                            src={selectedVoiceObj.preview_url}
                                            controls
                                            className="w-full h-8 mt-1"
                                        />
                                    </div>

                                    {multiVoice && (
                                        <div className="bg-[#181d26] border border-purple-500/30 rounded-xl p-4 shadow-lg space-y-3 flex-1 flex flex-col">
                                            <div className="flex items-center justify-between border-b border-white/10 pb-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                                                        <span>🎭</span> 등장인물 성우 1:1 매칭
                                                    </span>
                                                    <span className="text-[10px] bg-purple-600/30 text-purple-300 border border-purple-500/40 px-2 py-0.5 rounded-full font-bold">
                                                        총 {detectedCharacters.length}명 화자
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const text = customScriptText || selectedProject?.project?.project_payload?.script || ''
                                                        const parsed = parseScriptToVoiceSegments(text)
                                                        alert(`대본 분석 완료! 총 ${parsed.uniqueSpeakers.length}명의 등장인물이 자동 감지되었습니다: ${parsed.uniqueSpeakers.join(', ') || '없음'}`)
                                                    }}
                                                    className="text-[10px] text-purple-400 hover:text-white px-2 py-0.5 border border-purple-500/30 rounded bg-purple-500/10 transition-colors"
                                                >
                                                    대본 재분석
                                                </button>
                                            </div>

                                            {/* 기본 나레이터 표시 */}
                                            <div className="p-2.5 bg-[#14181f] rounded-lg border border-purple-500/20 flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-xs font-bold text-emerald-400">📖 나레이터 (기본 해설)</span>
                                                </div>
                                                <span className="text-xs font-bold text-gray-300 bg-white/5 px-2 py-0.5 rounded border border-white/10">
                                                    {selectedVoiceObj.name}
                                                </span>
                                            </div>

                                            {/* 감지된 화자 목록 */}
                                            <div className="space-y-2 overflow-y-auto max-h-60 pr-1">
                                                {detectedCharacters.length === 0 ? (
                                                    <div className="text-center py-4 text-xs text-gray-500 bg-[#14181f] rounded-lg border border-dashed border-white/10">
                                                        대본에서 감지된 인물 대사(따옴표 또는 화자:)가 없습니다.<br />
                                                        아래에서 수동으로 화자를 추가할 수 있습니다.
                                                    </div>
                                                ) : (
                                                    detectedCharacters.map(char => {
                                                        const currentVoiceId = characterVoices[char] || selectedVoice
                                                        const charVoiceObj = allVoices.find(v => v.id === currentVoiceId) || selectedVoiceObj
                                                        return (
                                                            <div key={char} className="p-2.5 bg-[#14181f] rounded-lg border border-white/10 hover:border-purple-500/40 transition-colors flex flex-col gap-1.5">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="text-xs font-bold text-purple-300 flex items-center gap-1">
                                                                        <span>👤</span> {char}
                                                                    </span>
                                                                    {charVoiceObj.preview_url && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                const audio = new Audio(charVoiceObj.preview_url)
                                                                                audio.play()
                                                                            }}
                                                                            className="text-[10px] text-cyan-400 hover:text-white px-2 py-0.5 bg-cyan-500/10 hover:bg-cyan-500/30 rounded border border-cyan-500/30 font-bold transition-all"
                                                                            title="목소리 미리듣기"
                                                                        >
                                                                            {ui("▶ 미리듣기")}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                                <select
                                                                    value={currentVoiceId}
                                                                    onChange={e => setCharacterVoices(prev => ({ ...prev, [char]: e.target.value }))}
                                                                    className="w-full text-xs bg-[#202632] border border-white/10 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-purple-500"
                                                                >
                                                                    {allVoices.map(v => (
                                                                        <option key={v.id} value={v.id}>{v.name} ({v.gender === 'female' ? '여성' : '남성'})</option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        )
                                                    })
                                                )}
                                            </div>

                                            {/* 수동 화자 추가 폼 */}
                                            <div className="pt-2 border-t border-white/10 flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={newCharInput}
                                                    onChange={e => setNewCharInput(e.target.value)}
                                                    onKeyDown={e => {
                                                        if (e.key === 'Enter' && newCharInput.trim()) {
                                                            e.preventDefault()
                                                            const name = newCharInput.trim()
                                                            if (!detectedCharacters.includes(name)) {
                                                                setCustomAddedCharacters(prev => [...prev, name])
                                                            }
                                                            setNewCharInput('')
                                                        }
                                                    }}
                                                    placeholder="등장인물 이름 직접 추가 (예: 할머니, 큰아들)..."
                                                    className="flex-1 bg-[#14181f] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-purple-500"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const name = newCharInput.trim()
                                                        if (name && !detectedCharacters.includes(name)) {
                                                            setCustomAddedCharacters(prev => [...prev, name])
                                                            setNewCharInput('')
                                                        }
                                                    }}
                                                    className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-bold transition-all shadow shrink-0"
                                                >
                                                    + 화자 추가
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    {audioResultUrl && (
                                        <div className="bg-[#181d26] border border-white/10 rounded-xl p-4 shadow space-y-3 border-l-4 border-l-emerald-500">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                                                    <span>🎉</span> 생성 완료된 음성 오디오
                                                </span>
                                                <span className="text-[10px] font-bold text-emerald-400 font-mono">
                                                    {formattedActualAudioDuration
                                                        ? `실제 ${formattedActualAudioDuration}`
                                                        : `예상 약 ${estimatedAudioMinutes}분`}
                                                </span>
                                            </div>
                                            <audio
                                                src={audioResultUrl}
                                                controls
                                                preload="metadata"
                                                onLoadedMetadata={event => {
                                                    const duration = event.currentTarget.duration
                                                    setAudioDurationSeconds(Number.isFinite(duration) && duration > 0 ? duration : 0)
                                                }}
                                                className="w-full h-8"
                                            />
                                        </div>
                                    )}
                                </div>

                                <div className="lg:col-span-8 bg-[#181d26] border border-white/10 rounded-xl p-4 shadow flex flex-col space-y-3 min-h-[500px]">
                                    <div className="flex items-center justify-between border-b border-white/5 pb-3">
                                        <div>
                                            <h4 className="text-xs font-bold text-white flex items-center gap-2">
                                                <span>📝</span> TTS 나레이션 전체 대본 에디터
                                            </h4>
                                            <p className="text-[10px] text-gray-400 mt-0.5">이곳에서 직접 대본을 수정하면 수정된 대본으로 음성이 생성됩니다.</p>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <button
                                                type="button"
                                                onClick={() => handleSyncScriptToScenesAndSubtitles(true)}
                                                className="px-3 py-1.5 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-lg text-xs font-bold transition shadow flex items-center gap-1.5"
                                            >
                                                <span>🔄</span> 대본 ↔ 씬/자막 전체 동기화
                                            </button>
                                            <div className="text-right">
                                                <div className="text-xs font-bold text-purple-400 font-mono">{scriptCharCount.toLocaleString()}자</div>
                                                <div className="text-[10px] text-gray-400">예상 소요: {formattedEstimatedTime}</div>
                                            </div>
                                        </div>
                                    </div>
                                    <textarea
                                        value={customScriptText}
                                        onChange={e => {
                                            setCustomScriptText(e.target.value)
                                            setScriptSyncDirty(true)
                                        }}
                                        onBlur={() => {
                                            ensureScriptSyncedBeforeAction().catch((error: any) => {
                                                setMessage(error?.message || 'Script sync save failed')
                                            })
                                        }}
                                        className="flex-1 w-full p-4 bg-[#14181f] border border-white/10 rounded-xl text-xs text-gray-200 leading-relaxed font-sans focus:outline-none focus:border-purple-500 resize-none min-h-[420px]"
                                        placeholder="이곳에 전체 대본 텍스트가 표시됩니다..."
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* [이미지 생성 탭] */}
                    {currentNav === 'image_gen' && imageDownloadStatus && (
                        <div role="status" className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-cyan-500/40 bg-[#10252d] px-4 py-3 text-sm text-cyan-100 shadow-lg">
                            {imageDownloadStatus}
                        </div>
                    )}

                    {currentNav === 'image_gen' && selectedProject && (
                        <div className="space-y-6 max-w-7xl mx-auto w-full">
                            <StdCharacterReferences payload={selectedProject.project.project_payload} impersonateEmail={impersonateEmail} locale={currentLocale} />
                            <StdBgmPrompt payload={selectedProject.project.project_payload} locale={currentLocale} />

                            <div className="bg-[#1c222c] border border-white/10 rounded-xl overflow-hidden shadow-xl space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/5 p-4 bg-[#181d26]">
                                    <div>
                                        <h3 className="font-bold text-sm text-white">{ui('씬 에셋 검토')}</h3>
                                        <p className="text-xs text-gray-400 mt-0.5">{ui('계속하기 전에 프롬프트, 가져온 이미지, 최종 클립을 검토하세요.')}</p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span className="px-2 py-1 bg-blue-500/15 text-blue-400 rounded font-bold">{ui('씬')} {assetStats.totalScenes}</span>
                                        <span className="px-2 py-1 bg-emerald-500/15 text-emerald-400 rounded font-bold">{ui('유효 이미지')} {assetStats.imageCount}</span>
                                        <span className="px-2 py-1 bg-purple-500/15 text-purple-400 rounded font-bold">{ui('등록 클립')} {assetStats.videoCount}</span>
                                        {assetStats.aePreparedCount > 0 && <span className="px-2 py-1 bg-cyan-500/15 text-cyan-300 rounded font-bold">{ui('PSD 연출 준비')} {assetStats.aePreparedCount}</span>}
                                        <span className="px-2 py-1 bg-orange-500/15 text-orange-400 rounded font-bold">{ui('영상 예정')} {plannedVideoScenes.length}</span>
                                        <span className="px-2 py-1 bg-amber-500/15 text-amber-400 rounded font-bold">{ui('비주얼 누락')} {assetStats.missingScenes.length}</span>
                                    </div>
                                </div>


                                <div className="px-5 space-y-2">
                                    <div className="flex items-center justify-between text-xs text-gray-400">
                                        <span>{ui('전체 에셋 완성도')}</span>
                                        <span className="text-white font-bold font-mono">{assetStats.completion}%</span>
                                    </div>
                                    <div className="h-2 rounded-full bg-[#11141a] overflow-hidden">
                                        <div className="h-full bg-blue-500 rounded-full transition-all duration-300" style={{ width: `${assetStats.completion}%` }} />
                                    </div>
                                    {assetStats.missingScenes.length > 0 && (
                                        <p className="text-xs text-amber-400 pt-1">
                                            {ui('에셋 누락')}: {assetStats.missingScenes.join(', ')}
                                        </p>
                                    )}
                                    {assetStats.requiredZoneOnlyImage.length > 0 && (
                                        <p className="text-xs text-orange-400">
                                            🔒 {ui('필수 영상 클립 필요 (이미지만 있음:')} {assetStats.requiredZoneOnlyImage.join(', ')})
                                        </p>
                                    )}
                                </div>

                                <div className={comicProject ? 'hidden' : 'p-4 border-t border-white/5 space-y-4'}>
                                    {/* 대본 워커가 지정한 전체 영상 구간 */}
                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
                                                <span className="text-xs font-bold text-orange-400 uppercase tracking-wide">
                                                    {ui('영상 예정 씬')}: {plannedVideoScenes.length ? plannedVideoScenes.map((scene: any) => scene.scene_number || scene.scene_order).join(', ') : ui('없음')}
                                                </span>
                                            </div>
                                            <span className="text-[10px] text-gray-400 font-mono">
                                                {ui('클립 등록')}: {plannedVideoScenes.filter((scene: any) => Boolean(scene.video_url)).length} / {plannedVideoScenes.length}
                                            </span>
                                        </div>
                                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                                            {plannedVideoScenes.map((scene: any, idx: number) => {
                                                const sNum = scene.scene_number || scene.scene_order || selectedProject.scenes.indexOf(scene) + 1
                                                const isReady = Boolean(scene.video_url)
                                                const isUploading = uploadingKey === `${sNum}-video`
                                                const transition = getSceneVideoTransitionPlan(scene, sNum)
                                                return (
                                                    <div
                                                        key={scene.id || idx}
                                                        className={`p-2.5 rounded-xl border transition-all flex flex-col justify-between min-h-[76px] ${
                                                            isReady
                                                                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                                                                : 'bg-orange-950/20 border-orange-500/50 hover:border-orange-400 shadow-sm'
                                                        }`}
                                                    >
                                                        <div className="flex items-center justify-between">
                                                            <span className="text-xs font-black px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 border border-orange-500/30">
                                                                #{sNum}
                                                            </span>
                                                            <span className={`text-[10px] font-bold ${isReady ? 'text-emerald-400' : isUploading ? 'text-blue-400' : 'text-orange-400'}`}>
                                                                {isReady ? ui('🎬 클립 등록됨') : isUploading ? ui('업로드 중...') : scene.image_url ? ui('영상 예정 · 기준 이미지 준비') : ui('영상 예정 · 이미지 준비 전')}
                                                            </span>
                                                        </div>
                                                        {(scene.image_url || scene.video_url) && (
                                                            <a href={scene.video_url || scene.image_url} target="_blank" rel="noreferrer"
                                                                aria-label={`${ui('씬')} ${sNum} ${ui('보기')}`}
                                                                className="my-2 block aspect-video overflow-hidden rounded-lg bg-black/30">
                                                                <LazySceneMedia imageUrl={scene.image_url} videoUrl={scene.video_url} />
                                                            </a>
                                                        )}
                                                        <div className={`text-[10px] font-bold ${transition.mode === 'continuous' ? 'text-cyan-300' : 'text-gray-400'}`}>
                                                            {transition.mode === 'continuous'
                                                                ? ui('연속 → 씬 {number}', { number: transition.nextSceneNumber || sNum + 1 })
                                                                : ui('컷 전환')}
                                                        </div>
                                                        <div className="flex items-center pt-1 border-t border-white/5 text-[11px] font-bold">
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    const el = document.getElementById(`prompt-scene-${sNum}`)
                                                                    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                                                                }}
                                                                className="text-gray-400 hover:text-white transition-colors"
                                                            >
                                                                {ui('보기')}
                                                            </button>
                                                            <span className="text-gray-600">|</span>
                                                            <label className={`${isUploading ? 'pointer-events-none text-gray-500' : 'cursor-pointer text-orange-400 hover:text-orange-300'} transition-colors`}>
                                                                {isUploading ? ui('처리 중') : isReady ? ui('교체') : ui('업로드')}
                                                                <input
                                                                    type="file"
                                                                    accept="video/*"
                                                                    className="hidden"
                                                                    disabled={isUploading || !canEditStdAsset(selectedProject.project, 'video', Number(scene.scene_number))}
                                                                    onChange={e => { const file = e.target.files?.[0] || null; e.target.value = ''; void uploadAsset(scene, 'video', file) }}
                                                                />
                                                            </label>
                                                        </div>
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    </div>

                                    {/* 영상 구간 다음의 정지 이미지 */}
                                    <div className="space-y-2 pt-2 border-t border-white/5">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <span className="w-2 h-2 rounded-full bg-amber-500/70" />
                                                <span className="text-xs font-bold text-amber-400/90 uppercase tracking-wide">
                                                    {ui('이미지 씬')} · {stillImageScenes.length}{ui('개')}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <span className="text-[10px] text-gray-400 font-mono">
                                                    {ui('이미지 준비')}: {stillImageScenes.filter((scene: any) => Boolean(scene.image_url || scene.video_url)).length} / {stillImageScenes.length}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setIsBodyImageSectionOpen(prev => !prev)}
                                                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:border-amber-400/70 hover:bg-amber-500/15 transition-colors"
                                                    aria-expanded={isBodyImageSectionOpen}
                                                >
                                                    {isBodyImageSectionOpen ? ui('접기') : ui('펼치기')}
                                                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isBodyImageSectionOpen ? 'rotate-180' : ''}`} />
                                                </button>
                                            </div>
                                        </div>
                                        {isBodyImageSectionOpen && (
                                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8 gap-2">
                                                {stillImageScenes.map((scene: any, offsetIdx: number) => {
                                                    const idx = selectedProject.scenes.indexOf(scene)
                                                    const sNum = scene.scene_number || scene.scene_order || selectedProject.scenes.indexOf(scene) + 1
                                                    const isMiddleVideo = plannedVideoNumbers.has(Number(sNum))
                                                    const isReady = isMiddleVideo ? Boolean(scene.video_url) : Boolean(scene.image_url || scene.video_url)
                                                    const mouthPreview = scene.mouth_preview_url || scene.metadata?.cowork_image_asset?.speaker_geometry?.mouth_preview?.url
                                                    const isUploading = uploadingKey.startsWith(`${sNum}-`)
                                                    return (
                                                        <div
                                                            key={scene.id || idx}
                                                            className={`p-2.5 rounded-xl border transition-all flex flex-col justify-between min-h-[76px] ${
                                                                isReady
                                                                    ? 'bg-emerald-950/20 border-emerald-500/30 text-emerald-300'
                                                                    : 'bg-[#181d26] border-amber-500/30 hover:border-amber-400/60 shadow-sm'
                                                            }`}
                                                        >
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-white/5 text-gray-300 border border-white/10">
                                                                    #{sNum}
                                                                </span>
                                                                <span className={`text-[10px] font-bold ${isReady ? 'text-emerald-400' : isUploading ? 'text-blue-400' : 'text-amber-400/80'}`}>
                                                                    {isMiddleVideo
                                                                        ? scene.video_url ? ui('🎬 영상 준비됨') : isUploading ? ui('업로드 중...') : ui('영상 필요')
                                                                        : scene.video_url ? ui('🎬 영상 준비됨') : mouthPreview ? ui('🎬 입모양 미리보기') : scene.image_url ? ui('이미지 준비됨') : isUploading ? ui('처리 중...') : ui('이미지 없음')}
                                                                </span>
                                                            </div>
                                                            {(scene.image_url || scene.video_url) && (
                                                                <a href={scene.image_url || scene.video_url} target="_blank" rel="noreferrer"
                                                                    aria-label={`${ui('씬')} ${sNum} ${ui('보기')}`}
                                                                    className="my-2 block aspect-video overflow-hidden rounded-lg bg-black/30">
                                                                    <LazySceneMedia imageUrl={scene.image_url} videoUrl={scene.video_url} />
                                                                </a>
                                                            )}
                                                            <div className="flex items-center justify-between pt-1 border-t border-white/5 text-[11px] font-bold">
                                                                {(scene.image_url || scene.video_url) ? (
                                                                    <a href={scene.image_url || scene.video_url} target="_blank" rel="noreferrer"
                                                                        className="text-gray-400 hover:text-white transition-colors">
                                                                        {ui('보기')}
                                                                    </a>
                                                                ) : <span className="text-gray-500">{ui('이미지 없음')}</span>}
                                                                <button type="button" className="ml-auto text-sky-300 hover:text-sky-200 disabled:text-gray-600" disabled={!String(scene.image_prompt || scene.metadata?.image_prompt || scene.prompt || '').trim()} onClick={() => copyPromptText(String(scene.image_prompt || scene.metadata?.image_prompt || scene.prompt || '').trim())} aria-label={`${ui('씬')} ${sNum} ${ui('이미지 프롬프트 복사')}`}>
                                                                    {ui('프롬프트 복사')}
                                                                </button>
                                                                {isMiddleVideo && <label className={`${isUploading ? 'pointer-events-none text-gray-500' : 'cursor-pointer text-amber-300 hover:text-amber-200'} transition-colors`}>
                                                                    <span className="text-gray-600">|</span> {isUploading ? ui('업로드 중...') : scene.video_url ? ui('영상 교체') : ui('영상 업로드')}
                                                                    <input type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" disabled={isUploading || !canEditStdAsset(selectedProject.project, 'video', Number(scene.scene_number))} onChange={e => { const file = e.target.files?.[0] || null; e.target.value = ''; void uploadAsset(scene, 'video', file) }} />
                                                                </label>}
                                                            </div>
                                                            {imageFirstProject && <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-bold">
                                                                <label className={`${isUploading ? 'pointer-events-none text-gray-500' : 'cursor-pointer text-sky-300 hover:text-sky-200'}`}>
                                                                    {scene.image_url ? '이미지 교체' : '이미지 업로드'}
                                                                    <input type="file" accept="image/*" className="hidden" disabled={isUploading || !canEditStdAsset(selectedProject.project, 'image', Number(sNum))} onChange={e => { const file = e.target.files?.[0] || null; e.target.value = ''; void uploadAsset(scene, 'image', file) }} />
                                                                </label>
                                                                <label className={`${isUploading || !scene.image_url ? 'pointer-events-none text-gray-500' : 'cursor-pointer text-amber-300 hover:text-amber-200'}`} title={!scene.image_url ? '기준 이미지를 먼저 등록하세요' : '이 씬에만 영상 클립을 등록합니다'}>
                                                                    {scene.video_url ? '선택 영상 교체' : '이 씬 영상 업로드'}
                                                                    <input type="file" accept="video/mp4,video/webm,video/quicktime" className="hidden" disabled={isUploading || !scene.image_url || !canEditStdAsset(selectedProject.project, 'video', Number(sNum))} onChange={e => { const file = e.target.files?.[0] || null; e.target.value = ''; void uploadAsset(scene, 'video', file) }} />
                                                                </label>
                                                            </div>}
                                                        </div>
                                                    )
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </div>

                            </div>

                            {comicProject && <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-4 text-sm text-blue-100">
                                {ui('영상 프롬프트 복사 → 필요한 씬만 수동 영상 제작 → 아래에서 클립 업로드 → 자막 페이지에서 대사·말풍선·컷 최종 수정 → 기존 렌더링 제출.')}
                                {ui('무빙툰 모드에서는 업로드한 클립이 해당 컷의 영상으로 선택됩니다. 클립이 없는 씬은 이미지로 구성합니다.')}
                            </div>}
                            {selectedProject.scenes.some((s: any) => s.mouth_preview_url || s.metadata?.cowork_image_asset?.speaker_geometry?.mouth_preview?.url) && (
                                <details className="rounded-xl border border-white/10 p-4">
                                    <summary className="cursor-pointer">입모양 영상 미리보기 · 음성 싱크 전</summary>
                                    <div className="grid grid-cols-2 gap-3 mt-3">
                                        {selectedProject.scenes.map((s: any) => {
                                            const url = s.mouth_preview_url || s.metadata?.cowork_image_asset?.speaker_geometry?.mouth_preview?.url
                                            return url ? <div key={s.id || s.scene_number}>
                                                <span className="text-xs">#{s.scene_number} · 성우 음성 확정 후 타이밍 적용</span>
                                                <video src={url} controls loop muted playsInline className="w-full rounded" />
                                            </div> : null
                                        })}
                                    </div>
                                </details>
                            )}
                            <div className="space-y-4">
                                {selectedProject.scenes
                                    .filter((scene: any, i: number) => comicProject || isStdVideoPromptScene(scene?.scene_number || i + 1))
                                    .map((scene: any, i: number) => {
                                    const sceneNum = scene.scene_number || i + 1
                                    const inRequiredZone = isStdRequiredVideoScene(sceneNum)
                                    const inMiddleVideoZone = isStdMiddleVideoScene(sceneNum)
                                    const requiresClip = isStdRequiredClipScene(sceneNum)
                                    const transition = getSceneVideoTransitionPlan(scene, sceneNum)
                                    const videoSpec = sceneVideoGeneration(selectedProject.project, selectedProject.scenes.indexOf(scene))
                                    const ratioLabels = videoRatioLabels(currentLocale)
                                    const videoPromptText = getSceneVideoPromptText(scene, sceneNum)
                                    const isSelected = selectedSceneIndexes.includes(i)

                                    return (
                                        <div
                                            key={scene.id || i}
                                            id={`prompt-scene-${sceneNum}`}
                                            className="bg-[#181d26] border border-white/10 rounded-xl overflow-hidden shadow-sm transition-all"
                                        >
                                            <div className="flex items-center justify-between px-4 py-2.5 bg-[#14181f] border-b border-white/5">
                                                <div className="flex items-center gap-3">
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={() => toggleSceneSelect(i)}
                                                        className="w-4 h-4 rounded border-gray-600 text-blue-600 cursor-pointer bg-transparent"
                                                    />
                                                    <span className="w-6 h-6 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-xs">
                                                        {sceneNum}
                                                    </span>
                                                    <span className="font-bold text-white text-xs">{ui('Scene')} {sceneNum}</span>
                                                    <span className="text-xs text-gray-400 truncate max-w-md" title={getSceneScriptStartText(scene, i)}>
                                                        📄 {getSceneScriptStartText(scene, i)}
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
                                                <div className="lg:col-span-4 relative bg-[#11141a] rounded-lg overflow-hidden border border-white/10 aspect-video flex items-center justify-center group">
                                                    {(inRequiredZone || inMiddleVideoZone) && (
                                                        <div className={`absolute top-2 left-2 ${inRequiredZone ? 'bg-orange-500' : 'bg-violet-600'} text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow z-10`}>
                                                            {inRequiredZone ? ui('필수 영상 클립') : ui('영상 클립')}
                                                        </div>
                                                    )}
                                                    {scene.image_url ? (
                                                        <>
                                                            <img
                                                                src={scene.image_url}
                                                                alt={`${ui('Scene')} ${sceneNum}`}
                                                                loading={sceneNum <= 4 ? 'eager' : 'lazy'}
                                                                decoding="async"
                                                                fetchPriority={sceneNum <= 4 ? 'high' : 'low'}
                                                                className="w-full h-full object-cover"
                                                            />
                                                            {scene.video_url && (
                                                                <>
                                                                    <div className="absolute top-2 right-2 bg-purple-600 text-white text-[10px] font-bold px-2 py-0.5 rounded shadow">
                                                                        🎬 {ui('Video Ready')}
                                                                    </div>
                                                                    <a
                                                                        href={scene.video_url}
                                                                        target="_blank"
                                                                        rel="noreferrer"
                                                                        className="absolute bottom-2 left-2 opacity-0 group-hover:opacity-100 focus:opacity-100 px-2 py-1 rounded bg-purple-700/80 hover:bg-purple-700 text-white text-[10px] font-bold border border-white/20 transition-all"
                                                                    >
                                                                        {ui('영상 보기')}
                                                                    </a>
                                                                </>
                                                            )}
                                                            <a
                                                                href={getSceneImageDownloadUrl(scene) || scene.image_url}
                                                                download={safeDownloadFileName(`std-${String(selectedProject?.project?.id || 'project').slice(0, 8) || 'project'}-scene-${String(sceneNum).padStart(3, '0')}.png`)}
                                                                onClick={event => {
                                                                    event.preventDefault()
                                                                    void downloadSceneMedia(scene, 'image')
                                                                }}
                                                                className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 focus:opacity-100 px-2 py-1 rounded bg-black/70 hover:bg-black/90 text-white text-[10px] font-bold border border-white/20 transition-all"
                                                            >
                                                                {ui('이미지 다운로드')}
                                                            </a>
                                                        </>
                                                    ) : (
                                                        <div className="flex flex-col items-center justify-center text-gray-500 gap-1.5 p-4 text-center">
                                                            <span className="text-xl">🖼️</span>
                                                            <span className="text-xs font-bold text-gray-400">{ui('이미지 없음')}</span>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="lg:col-span-5 flex flex-col gap-1.5 bg-[#14181f] p-3 rounded-lg border border-blue-500/20">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] font-bold text-blue-400">🌊 {ui('Video Prompt')}</span>
                                                        <div className="flex items-center gap-1">
                                                            <button
                                                                onClick={() => copyPromptText(videoPromptText)}
                                                                className="px-2 py-0.5 bg-blue-600 hover:bg-blue-500 text-white rounded text-[10px] font-bold transition-all"
                                                            >
                                                                {ui('Copy')}
                                                            </button>
                                                            <button
                                                                onClick={() => alert(ui('프롬프트 편집 모드'))}
                                                                className="text-gray-400 hover:text-gray-200 text-[10px]"
                                                            >
                                                                {ui('Edit')}
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className={`rounded-lg border p-3 ${transition.mode === 'continuous' ? 'border-cyan-500/30 bg-cyan-500/10' : 'border-gray-600/40 bg-white/[0.03]'}`}>
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className={`text-xs font-black ${transition.mode === 'continuous' ? 'text-cyan-300' : 'text-gray-300'}`}>
                                                                {transition.mode === 'continuous'
                                                                    ? ui('연속 → 씬 {number}', { number: transition.nextSceneNumber || sceneNum + 1 })
                                                                    : ui('컷 전환')}
                                                            </span>
                                                            <span className="text-[10px] text-gray-400">{ui('영상 제작 지시')}</span>
                                                        </div>
                                                        <p className="mt-1.5 text-[11px] leading-relaxed text-gray-200">
                                                            {ui('현재 씬 이미지만 참조해 각각 생성하고 현재 씬에 업로드하세요. 다른 인물이 나오는 다음 씬은 별도로 생성한 뒤 컷으로 연결하세요. 다음 씬 이미지를 종료 프레임으로 넣지 마세요.')}
                                                        </p>
                                                    </div>
                                                    <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 p-3" data-testid="video-generation-ratio">
                                                        <div className="flex items-center gap-3">
                                                            <span aria-hidden="true" className="inline-block shrink-0 rounded-sm border-2 border-amber-300 bg-amber-300/15" style={{ width: 36 * videoSpec.width / Math.max(videoSpec.width, videoSpec.height), height: 36 * videoSpec.height / Math.max(videoSpec.width, videoSpec.height) }} />
                                                            <span className="text-xs text-amber-100">{ratioLabels.title} <strong className="ml-2 text-xl">{videoSpec.label}</strong></span>
                                                        </div>
                                                        {videoSpec.comic && <p className="mt-2 text-xs text-amber-100">{ratioLabels.page}</p>}
                                                        <p className="mt-2 text-xs text-gray-300">{ratioLabels.note}</p>
                                                    </div>
                                                    <pre className="whitespace-pre-wrap text-[11px] text-gray-300 leading-relaxed max-h-36 overflow-y-auto font-mono">
                                                        {videoPromptText || ui('영상 프롬프트 없음')}
                                                    </pre>
                                                </div>

                                                <div className="lg:col-span-3 flex flex-col gap-1.5 bg-[#14181f] p-3 rounded-lg border border-white/5">
                                                    <span className="text-[10px] font-bold text-gray-400">📜 {ui('Script Context')}</span>
                                                    <p className="text-[11px] text-gray-300 leading-relaxed">
                                                        {scene.scene_text || 'At the funeral hall, an elderly husband finds a sealed letter hidden inside his late wife\'s old handbag.'}
                                                    </p>
                                                </div>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    {/* [주제 탐색 탭 (유저앱 topic.html 100% 동일 구현 + 상세 모달 + 프로젝트 자동 연동)] */}
                    {currentNav === 'script_worker' && (canUseScriptWorker(user?.email) && !isImpersonating) && <StdScriptWorkerPanel headers={authedJsonHeaders} onToken={setToken} onSignIn={signOut} />}
                    {currentNav === 'topic_submissions' && <TopicSubmissionPanel headers={authedJsonHeaders} locale={currentLocale} />}
                    {currentNav === 'topics' && (
                        <div className="space-y-6 max-w-7xl mx-auto w-full pb-10">
                            {SHOW_TOPIC_TREND_PANEL && (
                            <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-5 shadow-xl space-y-4">
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/5 pb-3">
                                    <div className="flex items-center gap-2.5">
                                        <span className="text-xl">🔥</span>
                                        <div>
                                            <h2 className="text-sm font-bold text-white flex items-center gap-2">
                                                <span>{ui("실시간 트렌드 키워드 & AI 주제 분석")}</span>
                                                <span className="text-[10px] px-2 py-0.5 bg-red-500/20 text-red-400 rounded-full font-bold border border-red-500/30 animate-pulse">LIVE</span>
                                            </h2>
                                            <p className="text-[11px] text-gray-400">{ui("유튜브 및 글로벌 트렌드 빅데이터를 기반으로 실시간 급상승 키워드를 추출합니다.")}</p>
                                        </div>
                                    </div>

                                    {/* 국가 / 기간 / 연령대 필터 */}
                                    <div className="flex flex-wrap items-center gap-2">
                                        {/* 국가 */}
                                        <div className="flex bg-[#14181f] p-1 rounded-lg border border-white/10 text-xs">
                                            {[
                                                { code: 'ko', label: ui("🇰🇷 한국") },
                                                { code: 'ja', label: '🇯🇵 日本' },
                                                { code: 'en', label: '🇺🇸 Global' },
                                            ].map(item => (
                                                <button
                                                    key={item.code}
                                                    type="button"
                                                    onClick={() => setTrendLang(item.code as any)}
                                                    className={`px-2.5 py-1 rounded text-[11px] font-bold transition ${
                                                        trendLang === item.code ? 'bg-blue-600 text-white shadow' : 'text-gray-400 hover:text-white'
                                                    }`}
                                                >
                                                    {item.label}
                                                </button>
                                            ))}
                                        </div>

                                        {/* 기간 */}
                                        <div className="flex bg-[#14181f] p-1 rounded-lg border border-white/10 text-xs">
                                            {[
                                                { id: 'now', label: ui("지금") },
                                                { id: 'week', label: ui("이번 주") },
                                                { id: 'month', label: ui("이번 달") },
                                            ].map(item => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => setTrendPeriod(item.id)}
                                                    className={`px-2.5 py-1 rounded text-[11px] font-bold transition ${
                                                        trendPeriod === item.id ? 'bg-indigo-600 text-white shadow' : 'text-gray-400 hover:text-white'
                                                    }`}
                                                >
                                                    {item.label}
                                                </button>
                                            ))}
                                        </div>

                                        {/* 연령대 */}
                                        <div className="flex bg-[#14181f] p-1 rounded-lg border border-white/10 text-xs">
                                            {[
                                                { id: 'all', label: ui("전체") },
                                                { id: '30s', label: '3040' },
                                                { id: '50s', label: ui("5060 시니어") },
                                            ].map(item => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => setTrendAge(item.id)}
                                                    className={`px-2 py-1 rounded text-[11px] font-bold transition ${
                                                        trendAge === item.id ? 'bg-purple-600 text-white shadow' : 'text-gray-400 hover:text-white'
                                                    }`}
                                                >
                                                    {item.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                {/* 트렌드 버블 키워드 클라우드 */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between text-[11px] text-gray-400">
                                        <span>{ui("현재 대기열 기반 추천 키워드 (클릭 시 주제 필터 적용)")}</span>
                                        <span className="font-mono text-blue-400">{trendKeywordChips.length}{ui("개 키워드 감지됨")}</span>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        {trendKeywordChips.length === 0 && (
                                            <span className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#14181f] text-gray-500 border border-white/10">
                                                {ui("조건에 맞는 대기 주제가 없습니다.")}
                                            </span>
                                        )}
                                        {trendKeywordChips.map((kw, idx) => (
                                            <button
                                                key={`${kw.text}-${idx}`}
                                                type="button"
                                                onClick={() => {
                                                    setTopicSearchQuery(kw.text)
                                                }}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border shadow-sm ${
                                                    topicSearchQuery === kw.text
                                                        ? 'bg-blue-600 text-white border-blue-400 scale-105'
                                                        : 'bg-[#14181f] text-gray-300 border-white/10 hover:border-blue-500 hover:text-white'
                                                }`}
                                            >
                                                <span className="text-[10px] text-amber-400 font-mono">#{idx + 1}</span>
                                                <span>{kw.text}</span>
                                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-white/10 text-gray-400">{kw.cat}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            )}

                            {/* 2. 검색 및 큐 목록 헤더 바 */}
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[#1c2027] border border-white/10 rounded-2xl p-4 shadow-lg">
                                <div className="flex items-center gap-3 flex-1 max-w-xl">
                                    <div className="relative flex-1">
                                        <input
                                            type="text"
                                            value={topicSearchQuery}
                                            onChange={e => setTopicSearchQuery(e.target.value)}
                                            placeholder={ui("주제 키워드 또는 카테고리 검색...")}
                                            className="w-full bg-[#14181f] border border-white/10 rounded-xl px-4 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
                                        />
                                        {topicSearchQuery && (
                                            <button
                                                type="button"
                                                onClick={() => setTopicSearchQuery('')}
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white text-xs"
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => loadStdData(token, { forceRefresh: true })}
                                        className="px-4 py-2 bg-[#202632] hover:bg-blue-600 text-white rounded-xl text-xs font-bold transition border border-white/10"
                                    >
                                        {ui("새로고침")}
                                    </button>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap">
                                    <select
                                        value={topicLengthFilter}
                                        onChange={e => setTopicLengthFilter(e.target.value)}
                                        className="text-xs bg-[#14181f] border border-white/10 rounded-xl px-3 py-2 text-white outline-none cursor-pointer"
                                    >
                                        <option value="">{ui("전체 영상길이")}</option>
                                        <option value="short">{ui("짧은 영상 (15분 미만)")}</option>
                                        <option value="medium">{ui("중간 영상 (15-30분)")}</option>
                                        <option value="long">{ui("긴 영상 (30분 이상)")}</option>
                                    </select>
                                    <button
                                        onClick={() => loadStdData(token, { forceRefresh: true })}
                                        className="text-xs bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl transition-all font-bold shadow flex items-center gap-1.5"
                                    >
                                        <span>🔄</span> {ui("주제 새로고침")}
                                    </button>
                                </div>
                            </div>

                            {/* 3. AI 추천 주제 큐 카드 그리드 (Check AI-analyzed personalized topics) */}
                            <div className="space-y-3">
                                <div className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                                    <h3 className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
                                        <span>{ui("✨ AI 추천 작업 주제 큐")}</span>
                                        <span className="text-xs text-indigo-400 font-mono">({displayedTopics.length}{ui("개 대기 중)")}</span>
                                    </h3>
                                    <span className="text-xs text-gray-400">{ui("주제 카드를 클릭하면 상세 기획 프리뷰 및 작업 시작 모달이 나타납니다.")}</span>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                                    {displayedTopics.map(topic => {
                                        const thumbUrl = topicThumbnailUrl(topic)
                                        return (
                                        <div
                                            key={topic.id}
                                            onClick={() => {
                                                setSelectedTopicForModal(topic)
                                                setTopicModalOpen(true)
                                            }}
                                            className="bg-[#1c2027] border border-white/10 hover:border-indigo-500 rounded-2xl p-4 cursor-pointer hover:-translate-y-1.5 transition-all shadow-lg group flex flex-col justify-between relative overflow-hidden"
                                        >
                                            <div className="space-y-2.5">
                                                {/* 상단 뱃지 & 수당 */}
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 truncate max-w-[65%]">
                                                        {topicUi(topic.category_name || ui("옛날이야기"))}
                                                    </span>
                                                    <span className="text-xs font-bold text-amber-400 font-mono bg-amber-400/10 px-2 py-0.5 rounded-full border border-amber-400/20">
                                                        {formatTopicPayout(topic)}
                                                    </span>
                                                </div>

                                                {/* 썸네일 & 주제 제목 */}
                                                <div className="flex min-h-[58px] items-start gap-3">
                                                    {thumbUrl && (
                                                        <div className="h-[58px] w-[82px] shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#0f141d]">
                                                            <div
                                                                className="h-full w-full bg-cover bg-center transition-transform duration-300 group-hover:scale-105"
                                                                style={{ backgroundImage: `url(${JSON.stringify(thumbUrl)})` }}
                                                            />
                                                        </div>
                                                    )}
                                                    <div className="min-w-0 flex-1">
                                                        <div className="mb-1 text-[10px] font-medium leading-none text-gray-400">#{topic.id}</div>
                                                        <h4 className="text-sm font-bold text-white group-hover:text-indigo-300 transition-colors line-clamp-3 leading-snug">
                                                            {topicSourceTitle(topic)}
                                                        </h4>
                                                        {translatedTopicTitle(topic) && (
                                                            <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-indigo-200/80">
                                                                {translatedTopicTitle(topic)}
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>

                                            {/* 하단 메타 태그 */}
                                            <div className="mt-3 pt-2.5 border-t border-white/5">
                                                <div className="flex items-center justify-between text-[11px] text-gray-400 font-mono">
                                                    <span className="flex items-center gap-1">
                                                        <span>⏱️</span> {topicUi('{count}분 영상', { count: topic.assigned_duration_minutes || 15 })}
                                                    </span>
                                                    <span className="text-cyan-400">{topicUi('{count}개 씬', { count: topic.scene_count || DEFAULT_15_MINUTE_SCENE_COUNT })}</span>
                                                </div>
                                            </div>
                                        </div>
                                        )
                                    })}
                                </div>
                            </div>

                            {/* 4. 주제 상세 확인 및 프로젝트 클레임 팝업 모달 */}
                            {topicModalOpen && selectedTopicForModal && (
                                <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
                                    <div role="dialog" aria-modal="true" aria-label={ui('주제 상세')} className="bg-[#1c2027] border border-white/20 rounded-2xl sm:rounded-3xl max-w-2xl max-h-[90dvh] overflow-y-auto w-full p-4 sm:p-6 shadow-2xl space-y-5 relative text-left">
                                        {/* 닫기 버튼 */}
                                        <button
                                            type="button"
                                            onClick={() => setTopicModalOpen(false)}
                                            aria-label={ui('닫기')}
                                            className="absolute top-5 right-5 text-gray-400 hover:text-white text-lg font-bold p-1"
                                        >
                                            ✕
                                        </button>

                                        {/* 헤더 */}
                                        <div className="space-y-1.5 border-b border-white/10 pb-4">
                                            <div className="flex flex-wrap items-center gap-2 pr-8">
                                                <span className="text-xs font-bold px-3 py-1 bg-indigo-600 text-white rounded-full">
                                                    {topicUi(selectedTopicForModal.category_name || ui("옛날이야기"))}
                                                </span>
                                                <span className="text-xs font-bold px-2.5 py-1 bg-amber-500/20 text-amber-300 rounded-full border border-amber-500/30 font-mono">
                                                    {topicUi('정산 수당')}: {formatTopicPayoutDetail(selectedTopicForModal)}
                                                </span>
                                                <span className="text-xs font-bold px-2.5 py-1 bg-blue-500/20 text-blue-300 rounded-full border border-blue-500/30">
                                                    {topicUi('{count}분 롱폼', { count: selectedTopicForModal.assigned_duration_minutes || 15 })}
                                                </span>
                                            </div>
                                            <h3 className="text-lg font-bold text-white pt-2 leading-snug">
                                                {topicSourceTitle(selectedTopicForModal)}
                                            </h3>
                                            {translatedTopicTitle(selectedTopicForModal) && (
                                                <p className="text-sm text-indigo-200/80">{translatedTopicTitle(selectedTopicForModal)}</p>
                                            )}
                                        </div>

                                        {/* 본문 기획 상세 구성 */}
                                        <div className="space-y-3 text-xs bg-[#14181f] p-4 rounded-2xl border border-white/5">
                                            <div className="space-y-1">
                                                <span className="text-gray-400 font-bold block">📌 {topicUi('원본 주제 내용')}</span>
                                                <p className="text-gray-200 leading-relaxed">{selectedTopicForModal.topic}</p>
                                            </div>

                                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-white/5 font-mono text-[11px]">
                                                <div className="bg-[#1c2027] p-2.5 rounded-xl border border-white/5 space-y-0.5">
                                                    <span className="text-gray-400 block">🎬 {topicUi('씬 구성')}</span>
                                                    <span className="font-bold text-emerald-400">{topicUi('총 {count}개 씬 구조', { count: selectedTopicForModal.scene_count || DEFAULT_15_MINUTE_SCENE_COUNT })}</span>
                                                </div>
                                                <div className="bg-[#1c2027] p-2.5 rounded-xl border border-white/5 space-y-0.5">
                                                    <span className="text-gray-400 block">⚡ {topicUi('초반 1분 훅')}</span>
                                                    <span className="font-bold text-orange-400">{topicUi('1~12씬 5초 비디오')}</span>
                                                </div>
                                                <div className="bg-[#1c2027] p-2.5 rounded-xl border border-white/5 space-y-0.5 col-span-2 sm:col-span-1">
                                                    <span className="text-gray-400 block">🎨 {topicUi('추천 화풍')}</span>
                                                    <span className="font-bold text-purple-400">
                                                        {selectedTopicForModal.image_style === 'jidaigeki_cel'
                                                            ? topicUi('정통 시대극 셀화')
                                                            : topicUi('Cinematic / Ghibli')}
                                                    </span>
                                                </div>
                                            </div>

                                            <div className="p-3 bg-blue-950/30 border border-blue-500/30 rounded-xl space-y-1">
                                                <span className="text-blue-300 font-bold flex items-center gap-1.5">
                                                    <span>💡</span> {topicUi('안내 사항')}
                                                </span>
                                                <p className="text-gray-300 text-[11px] leading-relaxed">
                                                    {topicUi('이 주제로 작업을 시작하면 작업자의 활성 프로젝트로 즉시 등록 및 저장되며, 대본, 씬 프롬프트, 음성, 1줄 자막 분할 및 썸네일 제작 단계로 연결됩니다.')}
                                                </p>
                                            </div>
                                        </div>

                                        {/* 액션 버튼 */}
                                        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                                            <button
                                                type="button"
                                                onClick={() => setTopicModalOpen(false)}
                                                className="px-5 py-2.5 bg-[#202632] hover:bg-white/10 text-gray-300 hover:text-white rounded-xl text-xs font-bold transition"
                                            >
                                                {topicUi('취소')}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => claimTopic(selectedTopicForModal.id)}
                                                disabled={loading}
                                                className="px-6 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold transition shadow-lg flex items-center gap-2"
                                            >
                                                <span>🚀</span>
                                                {loading ? topicUi('프로젝트 생성 및 저장 중...') : topicUi('이 주제로 작업 시작')}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* [썸네일 탭 (유저앱 thumbnail.html과 100% 동일한 4단계 썸네일 제작 스튜디오)] */}
                    {currentNav === 'thumbnail' && (
                        <div className="space-y-5 max-w-6xl mx-auto w-full flex flex-col h-full pb-10">
                            {/* 1단계: 제목 및 스타일 설정 (가로 와이드 3단 레이아웃) */}
                            <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-3 sm:p-5 shadow-xl space-y-4">
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-3">
                                    <h3 className="font-bold text-sm text-white flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center text-xs font-bold shadow-md shadow-blue-500/30">1</span>
                                        {ui("1단계: 제목 및 스타일 설정")}
                                    </h3>
                                    <span className="text-[10px] text-gray-400 font-mono tracking-wider uppercase">{ui("Thumbnail Configuration")}</span>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                                    {/* 왼쪽: 제목 입력 및 생성 버튼 */}
                                    <div className="lg:col-span-4 flex flex-col gap-3">
                                        <div>
                                            <label className="block text-[11px] font-bold text-gray-400 mb-1.5 uppercase tracking-wider">
                                                {ui("영상 제목 및 기획 의도")}
                                            </label>
                                            <textarea
                                                value={thumbTitle}
                                                onChange={e => syncProjectTitle(e.target.value)}
                                                placeholder={ui("영상의 주요 내용이나 기획 의도를 입력하세요.")}
                                                className="w-full bg-[#14181f] border border-white/10 rounded-xl p-3 text-xs text-white resize-none h-[110px] focus:outline-none focus:border-blue-500 leading-relaxed"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (!thumbnailIdeas.length) {
                                                    alert(ui("이 프로젝트에는 아직 썸네일 문구가 없습니다. 콘텐츠 작업을 완료한 뒤 다시 열어주세요."))
                                                    return
                                                }
                                                setThumbTextLayers(thumbnailIdeas.slice(0, 2).map((idea, index) => ({
                                                    id: `codex-layer-${Date.now()}-${index + 1}`,
                                                    text: idea.headline,
                                                    fontSize: index === 0 ? 34 : 26,
                                                    color: index === 0 ? '#ffeb3b' : '#ffffff',
                                                    strokeColor: '#000000',
                                                    strokeWidth: index === 0 ? 4 : 3,
                                                    fontFamily: 'GmarketSansBold',
                                                    x: 50,
                                                    y: index === 0 ? 35 : 65,
                                                })))
                                                setThumbStep(2)
                                                alert(ui("대본과 함께 준비된 썸네일 문구를 적용했습니다."))
                                            }}
                                            className="w-full py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold rounded-xl shadow-lg transition-all"
                                        >
                                            {ui("✨ 썸네일 기획안 통합 생성")}
                                        </button>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const hook = codexThumbnailData.hookTexts[0]
                                                    if (!hook) {
                                                        alert(ui("준비된 문구가 아직 없습니다."))
                                                        return
                                                    }
                                                    setThumbTextLayers(prev => prev.map((l, i) => i === 0 ? { ...l, text: `${hook.replace(/[!?]+$/, '')}!?` } : l))
                                                    alert(ui("더 자극적인(Clicky) 후킹 문구로 변경되었습니다."))
                                                }}
                                                className="py-1.5 border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 rounded-lg text-[11px] font-bold transition"
                                            >
                                                {ui("🔥 더 어그로성 (Clicky)")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const hook = codexThumbnailData.hookTexts[0]
                                                    if (!hook) {
                                                        alert(ui("준비된 문구가 아직 없습니다."))
                                                        return
                                                    }
                                                    setThumbTextLayers(prev => prev.map((l, i) => i === 0 ? { ...l, text: hook.replace(/[!?]+$/, '') } : l))
                                                    alert(ui("더 깔끔하고 신뢰감 있는(Clean) 문구로 변경되었습니다."))
                                                }}
                                                className="py-1.5 border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 rounded-lg text-[11px] font-bold transition"
                                            >
                                                {ui("✨ 더 깔끔하게 (Clean)")}
                                            </button>
                                        </div>
                                    </div>

                                    {/* 중간: 레이아웃 스타일 갤러리 */}
                                    <div className="lg:col-span-4 border-l border-white/5 lg:pl-6 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">{ui("레이아웃 스타일")}</label>
                                            <span className="text-[10px] bg-blue-600/20 text-blue-400 px-2 py-0.5 rounded-full font-bold border border-blue-500/30 uppercase">{thumbLayout}</span>
                                        </div>
                                        <div className="grid grid-cols-2 min-[420px]:grid-cols-3 gap-2">
                                            {[
                                                { id: 'face', name: ui("Face (얼굴/인물)") },
                                                { id: 'split', name: ui("Split (좌우 분할)") },
                                                { id: 'viral', name: ui("Viral (바이럴)") },
                                                { id: 'text_heavy', name: ui("Text (대형 텍스트)") },
                                                { id: 'question', name: ui("Question (의문형)") },
                                            ].map(item => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => setThumbLayout(item.id)}
                                                    className={`p-2 rounded-lg border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                                                        thumbLayout === item.id
                                                            ? 'border-blue-500 bg-blue-600/20 text-blue-300 font-bold shadow'
                                                            : 'border-white/5 bg-[#14181f] text-gray-400 hover:text-white'
                                                    }`}
                                                >
                                                    <span className="text-sm">🖼️</span>
                                                    <span className="text-[10px] leading-4 break-words w-full">{item.name}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* 오른쪽: 이미지 화풍 갤러리 */}
                                    <div className="lg:col-span-4 border-l border-white/5 lg:pl-6 space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">{ui("이미지 화풍")}</label>
                                            <span className="text-[10px] bg-purple-600/20 text-purple-400 px-2 py-0.5 rounded-full font-bold border border-purple-500/30 uppercase">{thumbStyle}</span>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            {[
                                                { id: 'realistic', name: ui("Realistic (실사)") },
                                                { id: 'cinematic', name: ui("Cinematic (영화풍)") },
                                                { id: 'webtoon', name: ui("Webtoon (웹툰풍)") },
                                                { id: 'anime', name: ui("Anime (애니)") },
                                            ].map(item => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => setThumbStyle(item.id)}
                                                    className={`p-2.5 rounded-lg border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                                                        thumbStyle === item.id
                                                            ? 'border-purple-500 bg-purple-600/20 text-purple-300 font-bold shadow'
                                                            : 'border-white/5 bg-[#14181f] text-gray-400 hover:text-white'
                                                    }`}
                                                >
                                                    <span className="text-sm">🎨</span>
                                                    <span className="text-[10px] font-medium">{item.name}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* 2단계: 썸네일 기획안 선택 (AI 생성 3종 카드) */}
                            <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-5 shadow-xl space-y-4">
                                <div className="flex items-center justify-between border-b border-white/5 pb-3">
                                    <h3 className="font-bold text-sm text-white flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center text-xs font-bold shadow-md shadow-indigo-500/30">2</span>
                                        {ui("2단계: AI 썸네일 기획안 선택")}
                                    </h3>
                                    <span className="text-xs text-indigo-400 font-medium">{ui("클릭 시 3단계 캔버스에 즉시 반영됩니다.")}</span>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    {thumbnailIdeas.map((idea, idx) => (
                                        <div
                                            key={idea.id}
                                            onClick={() => {
                                                setThumbTextLayers([
                                                    {
                                                        id: `layer-${Date.now()}-1`,
                                                        text: idea.headline,
                                                        fontSize: 34,
                                                        color: idx === 0 ? '#ffeb3b' : idx === 1 ? '#ff5252' : '#00e5ff',
                                                        strokeColor: '#000000',
                                                        strokeWidth: 4,
                                                        fontFamily: 'GmarketSansBold',
                                                        x: 50,
                                                        y: 35,
                                                    },
                                                    {
                                                        id: `layer-${Date.now()}-2`,
                                                        text: idea.subhead,
                                                        fontSize: 26,
                                                        color: '#ffffff',
                                                        strokeColor: '#000000',
                                                        strokeWidth: 3,
                                                        fontFamily: 'GmarketSansBold',
                                                        x: 50,
                                                        y: 65,
                                                    }
                                                ])
                                                alert(`'${idea.badge}' 기획안이 3단계 디자인 캔버스에 적용되었습니다!`)
                                            }}
                                            className="bg-[#14181f] border border-white/10 hover:border-indigo-500 rounded-xl p-4 cursor-pointer hover:-translate-y-1 transition-all shadow-md group flex flex-col justify-between"
                                        >
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-[10px] font-bold px-2 py-0.5 bg-indigo-600/30 text-indigo-300 rounded border border-indigo-500/30">
                                                        {idea.badge}
                                                    </span>
                                                    <span className="text-[10px] text-gray-500">{ui("기획안 #")}{idx + 1}</span>
                                                </div>
                                                <h4 className="text-xs font-bold text-white group-hover:text-indigo-400 transition-colors pt-1">
                                                    {idea.headline}
                                                </h4>
                                                <p className="text-[11px] text-gray-400 font-medium">
                                                    {idea.subhead}
                                                </p>
                                                <p className="text-[10px] text-gray-500 font-mono line-clamp-2 pt-1">
                                                    {idea.prompt}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                className="w-full mt-3 py-1.5 bg-[#202632] group-hover:bg-indigo-600 text-gray-300 group-hover:text-white rounded-lg text-[11px] font-bold transition-all shadow"
                                            >
                                                {ui("선택 및 디자인 적용")}
                                            </button>
                                        </div>
                                    ))}
                                    {!thumbnailIdeas.length && (
                                        <div className="md:col-span-3 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-5 text-center text-xs text-amber-200">
                                            {ui("이 프로젝트에는 아직 썸네일 문구가 없습니다. 콘텐츠 작업을 완료한 뒤 다시 열어주세요.")}
                                        </div>
                                    )}
                                </div>

                                {/* 훅 추천 문구 바 */}
                                <div className="bg-[#14181f] border-l-4 border-blue-500 rounded-xl p-3.5 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
                                    <div className="flex items-center gap-2">
                                        <span className="text-base">🎯</span>
                                        <span className="text-xs font-bold text-blue-300">{ui("AI 추천 훅 문구:")}</span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5 flex-1">
                                        {codexThumbnailData.hookTexts.map((hook, hIdx) => (
                                            <button
                                                key={hIdx}
                                                type="button"
                                                onClick={() => {
                                                    const newLayer = {
                                                        id: `layer-${Date.now()}`,
                                                        text: hook,
                                                        fontSize: 30,
                                                        color: '#ffeb3b',
                                                        strokeColor: '#000000',
                                                        strokeWidth: 3,
                                                        fontFamily: 'GmarketSansBold',
                                                        x: 50,
                                                        y: 50,
                                                    }
                                                    setThumbTextLayers(prev => [...prev, newLayer])
                                                }}
                                                className="px-2.5 py-1 bg-[#202632] hover:bg-blue-600 border border-white/10 hover:border-blue-500 text-gray-300 hover:text-white rounded-md text-[11px] font-bold transition"
                                            >
                                                + {hook}
                                            </button>
                                        ))}
                                        {!codexThumbnailData.hookTexts.length && (
                                            <span className="text-[11px] text-gray-500">{ui("추천 문구가 아직 없습니다.")}</span>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* 3단계: 텍스트 추가 및 16:9 실시간 캔버스 */}
                            <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-5 shadow-xl space-y-4">
                                <div className="flex items-center justify-between border-b border-white/5 pb-3">
                                    <h3 className="font-bold text-sm text-white flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center text-xs font-bold shadow-md shadow-emerald-500/30">3</span>
                                        {ui("3단계: 텍스트 추가 및 16:9 실시간 캔버스")}
                                    </h3>
                                    <button
                                        type="button"
                                            onClick={async () => {
                                                if (thumbnailSaveLock.current) return
                                                thumbnailSaveLock.current = true
                                                setThumbnailSaving(true)
                                                const saveScope = { ...mediaScopeRef.current }
                                                try {
                                                    let editorBackgroundUrl = persistentThumbnailUrl(thumbBgUrl)
                                                    if (!editorBackgroundUrl) {
                                                        const backgroundResponse = await fetch(thumbBgUrl)
                                                        if (!backgroundResponse.ok) throw new Error('편집 배경 이미지를 읽지 못했습니다.')
                                                        const backgroundBlob = await backgroundResponse.blob()
                                                        if (!backgroundBlob.type.startsWith('image/')) throw new Error('편집 배경이 이미지가 아닙니다.')
                                                        const extension = backgroundBlob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
                                                        const backgroundFile = new File([backgroundBlob], `thumbnail_background_${Date.now()}.${extension}`, { type: backgroundBlob.type })
                                                        if (!isCurrentMediaScope(saveScope, mediaScopeRef.current)) throw new Error('프로젝트가 변경되어 저장을 중단했습니다.')
                                                        editorBackgroundUrl = await uploadThumbnailBgToDrive(backgroundFile, false, true) || ''
                                                        if (!editorBackgroundUrl) throw new Error('편집 배경 영구 저장에 실패했습니다.')
                                                    }
                                                    const finalThumbnailFile = await createFinalThumbnailFile()
                                                    if (!isCurrentMediaScope(saveScope, mediaScopeRef.current)) throw new Error('프로젝트가 변경되어 저장을 중단했습니다.')
                                                    const persistedThumbnailUrl = await uploadThumbnailBgToDrive(finalThumbnailFile, false)
                                                    if (!persistedThumbnailUrl) throw new Error('최종 썸네일 파일 URL을 받지 못했습니다.')
                                                    if (!isCurrentMediaScope(saveScope, mediaScopeRef.current)) throw new Error('프로젝트가 변경되어 저장을 중단했습니다.')
                                                    await markThumbnailConfirmed(persistedThumbnailUrl, editorBackgroundUrl)
                                                    setMessage('최종 썸네일 이미지와 편집 디자인이 저장되었습니다.')
                                                    alert(ui("현재 썸네일 디자인이 프로젝트 대표 썸네일로 최종 저장되었습니다!"))
                                            } catch (error: any) {
                                                alert(error.message || ui("썸네일 이미지 업로드에 실패했습니다."))
                                            } finally {
                                                thumbnailSaveLock.current = false
                                                setThumbnailSaving(false)
                                            }
                                        }}
                                        disabled={thumbnailSaving || uploadingKey === 'thumbnail-upload' || !thumbBgUrl}
                                        className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg shadow transition disabled:opacity-60"
                                    >
                                        {thumbnailSaving ? ui("합성·저장 중...") : ui("💾 최종 썸네일 확정 저장")}
                                    </button>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                                    {/* 좌측: 텍스트 레이어 관리 */}
                                    <div className="lg:col-span-6 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-gray-300">{ui("텍스트 레이어 목록 (")}{thumbTextLayers.length}{ui("개)")}</span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const newLayer = {
                                                        id: `layer-${Date.now()}`,
                                                        text: '새 텍스트 문구',
                                                        fontSize: 28,
                                                        color: '#ffffff',
                                                        strokeColor: '#000000',
                                                        strokeWidth: 3,
                                                        fontFamily: 'GmarketSansBold',
                                                        x: 50,
                                                        y: 50,
                                                    }
                                                    setThumbTextLayers(prev => [...prev, newLayer])
                                                }}
                                                className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-bold transition shadow"
                                            >
                                                {ui("+ 텍스트 추가")}
                                            </button>
                                        </div>

                                        <div className="space-y-3 max-h-[350px] overflow-y-auto pr-1">
                                            {thumbTextLayers.map((layer, index) => (
                                                <div key={layer.id} className="bg-[#14181f] border border-white/5 rounded-xl p-3 space-y-2.5">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] font-bold text-gray-400">{ui("레이어 #")}{index + 1}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setThumbTextLayers(prev => prev.filter(l => l.id !== layer.id))}
                                                            className="text-[10px] text-red-400 hover:text-red-300 font-bold px-2 py-0.5 bg-red-950/30 rounded border border-red-500/20"
                                                        >
                                                            {ui("삭제")}
                                                        </button>
                                                    </div>

                                                    <input
                                                        type="text"
                                                        value={layer.text}
                                                        onChange={e => {
                                                            const val = e.target.value
                                                            setThumbTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, text: val } : l))
                                                        }}
                                                        className="w-full bg-[#1c2027] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
                                                        placeholder={ui("썸네일 텍스트 입력")}
                                                    />

                                                    <div className="grid grid-cols-3 gap-2 text-[10px]">
                                                        <div>
                                                            <label className="text-gray-500 block mb-1">{ui("폰트")}</label>
                                                            <select
                                                                value={layer.fontFamily}
                                                                onChange={e => {
                                                                    const val = e.target.value
                                                                    setThumbTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, fontFamily: val } : l))
                                                                }}
                                                                className="w-full bg-[#1c2027] border border-white/10 rounded p-1 text-white text-[10px]"
                                                            >
                                                                <option value="GmarketSansBold">GmarketSansBold</option>
                                                                <option value="Pretendard">Pretendard</option>
                                                                <option value="BlackHanSans">BlackHanSans</option>
                                                                <option value="ChosunCentennial">{ui("조선100년체")}</option>
                                                            </select>
                                                        </div>
                                                        <div>
                                                            <label className="text-gray-500 block mb-1">{ui("크기 (")}{layer.fontSize}px)</label>
                                                            <input
                                                                type="range"
                                                                min="6"
                                                                max="60"
                                                                value={layer.fontSize}
                                                                onChange={e => {
                                                                    const val = Number(e.target.value)
                                                                    setThumbTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, fontSize: val } : l))
                                                                }}
                                                                className="w-full accent-blue-500 cursor-pointer"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="text-gray-500 block mb-1">{ui("위치 Y (")}{layer.y}%)</label>
                                                            <input
                                                                type="range"
                                                                min="0"
                                                                max="90"
                                                                value={layer.y}
                                                                onChange={e => {
                                                                    const val = Number(e.target.value)
                                                                    setThumbTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, y: val } : l))
                                                                }}
                                                                className="w-full accent-purple-500 cursor-pointer"
                                                            />
                                                            <label className="text-gray-500 block mb-1 mt-2">{ui("위치 X (")}{layer.x}%)</label>
                                                            <input type="range" min="0" max="100" value={layer.x}
                                                                onChange={e => {
                                                                    const x = Number(e.target.value)
                                                                    setThumbTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, x } : l))
                                                                }} className="w-full accent-purple-500 cursor-pointer" />
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-3 text-[10px]">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-gray-400">{ui("글자색:")}</span>
                                                            <input
                                                                type="color"
                                                                value={layer.color}
                                                                onChange={e => {
                                                                    const val = e.target.value
                                                                    setThumbTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, color: val } : l))
                                                                }}
                                                                className="w-5 h-5 rounded border border-white/10 bg-transparent cursor-pointer"
                                                            />
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-gray-400">{ui("외곽선색:")}</span>
                                                            <input
                                                                type="color"
                                                                value={layer.strokeColor}
                                                                onChange={e => {
                                                                    const val = e.target.value
                                                                    setThumbTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, strokeColor: val } : l))
                                                                }}
                                                                className="w-5 h-5 rounded border border-white/10 bg-transparent cursor-pointer"
                                                            />
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-gray-400">{ui("두께:")}</span>
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                max="8"
                                                                value={layer.strokeWidth}
                                                                onChange={e => {
                                                                    const val = Number(e.target.value)
                                                                    setThumbTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, strokeWidth: val } : l))
                                                                }}
                                                                className="w-10 bg-[#1c2027] border border-white/10 rounded px-1 text-center text-white"
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* 우측: 16:9 실시간 캔버스 미리보기 */}
                                    <div className="lg:col-span-6 space-y-3">
                                        <div className="bg-[#14181f] border border-white/10 rounded-xl overflow-hidden shadow flex flex-col">
                                            <div className="p-2.5 border-b border-white/5 flex items-center justify-between text-xs font-bold text-gray-200">
                                                <span>{ui("📺 16:9 썸네일 미리보기")}</span>
                                                <span className="text-[10px] text-gray-500 font-mono">1280 x 720 (HD)</span>
                                            </div>
                                            <StdThumbnailPreview locale={currentLocale} background={thumbBgUrl} layers={thumbTextLayers}
                                                headers={isSameOriginApiAudioUrl(thumbBgUrl) ? authedJsonHeaders : undefined} />
                                        </div>

                                        {/* 하단 배경 교체 버튼들 */}
                                        <input
                                            id="thumbnail-bg-upload-input"
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={handleThumbnailBgFileSelect}
                                        />
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (selectedProject?.scenes?.[0]?.image_url) {
                                                        setThumbBgUrl(selectedProject.scenes[0].image_url)
                                                        setThumbBgUploadFile(null)
                                                    }
                                                }}
                                                className="py-2 bg-[#202632] hover:bg-white/10 rounded-lg font-bold text-gray-200 border border-white/10 transition"
                                            >
                                                {ui("🖼️ 1번 씬 이미지 적용")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => document.getElementById('thumbnail-bg-upload-input')?.click()}
                                                className="py-2 bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white rounded-lg font-bold border border-emerald-500/30 transition"
                                            >
                                                {ui("⬆️ 이미지 파일 업로드")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const newUrl = prompt(ui("썸네일 배경 이미지 URL을 입력하세요:"), thumbBgUrl)
                                                    if (newUrl) {
                                                        setThumbBgUrl(newUrl)
                                                        setThumbBgUploadFile(null)
                                                    }
                                                }}
                                                className="py-2 bg-blue-600/20 hover:bg-blue-600 text-blue-400 hover:text-white rounded-lg font-bold border border-blue-500/30 transition"
                                            >
                                                {ui("🔗 외부 URL로 배경 교체")}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {currentNav === 'music_missions' && (
                        <div className="space-y-4 max-w-7xl mx-auto w-full pb-10">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <div>
                                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                                        <Music className="h-4 w-4 text-blue-400" />
                                        <span>음악 생성 미션</span>
                                    </h2>
                                    <p className="text-xs text-gray-400 mt-1">
                                        워커가 만든 프롬프트로 외부 음악 생성 도구에서 곡을 만들고 결과 오디오를 제출합니다.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={loadMusicMissions}
                                    disabled={musicMissionLoading}
                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#202632] border border-white/10 text-xs font-bold text-gray-200 hover:bg-white/10 disabled:opacity-60"
                                >
                                    <RefreshCw className={`h-3.5 w-3.5 ${musicMissionLoading ? 'animate-spin' : ''}`} />
                                    <span>새로고침</span>
                                </button>
                            </div>

                            {musicMissionLoading && musicMissions.length === 0 && (
                                <div className="border border-white/10 bg-[#1c2027] rounded-lg p-8 text-center text-sm text-gray-400">
                                    음악 미션을 불러오는 중입니다.
                                </div>
                            )}

                            {!musicMissionLoading && musicMissions.length === 0 && (
                                <div className="border border-white/10 bg-[#1c2027] rounded-lg p-8 text-center space-y-2">
                                    <Music className="h-8 w-8 text-gray-500 mx-auto" />
                                    <p className="text-sm font-bold text-gray-300">현재 열려 있는 음악 미션이 없습니다.</p>
                                    <p className="text-xs text-gray-500">관리자 또는 Hermes 워커가 음악 프롬프트 미션을 생성하면 여기에 표시됩니다.</p>
                                </div>
                            )}

                            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                                {musicMissions.map((mission) => {
                                    const draft = musicSubmissionDrafts[mission.id] || {}
                                    const mySubmissions = Array.isArray(mission.my_submissions) ? mission.my_submissions : []
                                    const isSubmitting = uploadingKey === `music-${mission.id}`
                                    const negativeRules = Array.isArray(mission.negative_rules) ? mission.negative_rules : []
                                    return (
                                        <div key={mission.id} className="bg-[#1c2027] border border-white/10 rounded-lg overflow-hidden shadow">
                                            <div className="p-4 border-b border-white/10 space-y-3">
                                                <div className="flex items-start justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <div className="flex flex-wrap items-center gap-2 mb-1">
                                                            <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/20 text-[10px] font-bold uppercase">
                                                                {mission.target_market || 'TH'}
                                                            </span>
                                                            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/20 text-[10px] font-bold">
                                                                {mission.genre}
                                                            </span>
                                                            <span className="text-[10px] text-gray-500">
                                                                목표 {Math.round((mission.duration_target_seconds || 180) / 60)}분
                                                            </span>
                                                        </div>
                                                        <h3 className="text-sm font-bold text-white truncate">{mission.title}</h3>
                                                        <p className="text-xs text-gray-400 mt-1 line-clamp-2">{mission.mood}</p>
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        <div className="text-[10px] text-gray-500">보상</div>
                                                        <div className="text-sm font-black text-emerald-300">{Number(mission.reward_usdt || 0).toFixed(2)} USDT</div>
                                                    </div>
                                                </div>

                                                <div className="bg-[#14181f] border border-white/10 rounded p-3">
                                                    <div className="flex items-center justify-between gap-2 mb-2">
                                                        <span className="text-[10px] font-bold text-gray-400 uppercase">Prompt</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                navigator.clipboard?.writeText(mission.prompt)
                                                                updateMusicDraft(mission.id, { prompt_used: mission.prompt })
                                                            }}
                                                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[10px] text-gray-200 border border-white/10"
                                                        >
                                                            <Copy className="h-3 w-3" />
                                                            <span>복사</span>
                                                        </button>
                                                    </div>
                                                    <p className="text-xs text-gray-300 whitespace-pre-wrap leading-relaxed max-h-32 overflow-y-auto">{mission.prompt}</p>
                                                </div>

                                                {negativeRules.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {negativeRules.slice(0, 6).map((rule, index) => (
                                                            <span key={`${mission.id}-rule-${index}`} className="px-2 py-0.5 rounded bg-red-500/10 text-red-300 border border-red-500/20 text-[10px]">
                                                                {rule}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            <div className="p-4 space-y-3">
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                    <label className="space-y-1">
                                                        <span className="text-[10px] font-bold text-gray-400">생성 도구</span>
                                                        <input
                                                            value={draft.tool_name || ''}
                                                            onChange={e => updateMusicDraft(mission.id, { tool_name: e.target.value })}
                                                            placeholder="Suno, Udio, 기타"
                                                            className="w-full bg-[#14181f] border border-white/10 rounded px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                                                        />
                                                    </label>
                                                    <label className="space-y-1">
                                                        <span className="text-[10px] font-bold text-gray-400">오디오 파일</span>
                                                        <input
                                                            type="file"
                                                            accept="audio/*"
                                                            onChange={e => updateMusicDraft(mission.id, { file: e.target.files?.[0] || null })}
                                                            className="block w-full text-xs text-gray-300 file:mr-3 file:rounded file:border-0 file:bg-blue-600 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-blue-500"
                                                        />
                                                    </label>
                                                </div>

                                                <label className="space-y-1 block">
                                                    <span className="text-[10px] font-bold text-gray-400">실제 사용 프롬프트</span>
                                                    <textarea
                                                        value={draft.prompt_used || ''}
                                                        onChange={e => updateMusicDraft(mission.id, { prompt_used: e.target.value })}
                                                        placeholder="실제로 음악 생성 도구에 넣은 프롬프트를 붙여넣으세요."
                                                        rows={3}
                                                        className="w-full bg-[#14181f] border border-white/10 rounded px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 resize-none"
                                                    />
                                                </label>

                                                <label className="space-y-1 block">
                                                    <span className="text-[10px] font-bold text-gray-400">가사 또는 메모</span>
                                                    <textarea
                                                        value={draft.lyrics || ''}
                                                        onChange={e => updateMusicDraft(mission.id, { lyrics: e.target.value })}
                                                        placeholder="보컬곡이면 가사, 인스트면 생성 설정이나 참고 메모를 적으세요."
                                                        rows={2}
                                                        className="w-full bg-[#14181f] border border-white/10 rounded px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 resize-none"
                                                    />
                                                </label>

                                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-gray-300">
                                                    <label className="flex items-start gap-2 bg-[#14181f] border border-white/10 rounded p-2">
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(draft.license_confirmed)}
                                                            onChange={e => updateMusicDraft(mission.id, { license_confirmed: e.target.checked })}
                                                            className="mt-0.5"
                                                        />
                                                        <span>생성툴 라이선스상 상업 사용 가능</span>
                                                    </label>
                                                    <label className="flex items-start gap-2 bg-[#14181f] border border-white/10 rounded p-2">
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(draft.originality_confirmed)}
                                                            onChange={e => updateMusicDraft(mission.id, { originality_confirmed: e.target.checked })}
                                                            className="mt-0.5"
                                                        />
                                                        <span>기존 곡/가수/멜로디 모방 없음</span>
                                                    </label>
                                                    <label className="flex items-start gap-2 bg-[#14181f] border border-white/10 rounded p-2">
                                                        <input
                                                            type="checkbox"
                                                            checked={Boolean(draft.commercial_use_confirmed)}
                                                            onChange={e => updateMusicDraft(mission.id, { commercial_use_confirmed: e.target.checked })}
                                                            className="mt-0.5"
                                                        />
                                                        <span>에어 플랫폼 사용권 부여 동의</span>
                                                    </label>
                                                </div>

                                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
                                                    <div className="text-[11px] text-gray-400">
                                                        {mySubmissions.length > 0 ? (
                                                            <span>내 제출 {mySubmissions.length}개: {mySubmissions[0].status}</span>
                                                        ) : (
                                                            <span>아직 제출하지 않은 미션입니다.</span>
                                                        )}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => submitMusicMission(mission)}
                                                        disabled={isSubmitting}
                                                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-xs font-bold text-white"
                                                    >
                                                        {isSubmitting ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                                                        <span>{isSubmitting ? '제출 중' : '음악 제출'}</span>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    {/* [템플릿 탭 (유저앱 template.html과 100% 동일 구현)] */}
                    {currentNav === 'template' && (
                        <div className="space-y-4 max-w-6xl mx-auto w-full flex flex-col h-full pb-10">
                            {/* 2. 메인 디자인 스튜디오 (2열 그리드: 좌측 레이어 관리, 우측 16:9 실시간 캔버스) */}
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                                {/* 좌측 컬럼: 텍스트 레이어 관리 (Col 6~7) */}
                                <div className="lg:col-span-6 space-y-4">
                                    <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 shadow space-y-3">
                                        <div className="flex items-center justify-between border-b border-white/5 pb-2">
                                            <h4 className="text-xs font-bold text-gray-200 flex items-center gap-1.5">
                                                <span>{ui("✏️ 텍스트 레이어 (")}{textLayers.length}{ui("개)")}</span>
                                            </h4>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const newLayer = {
                                                        id: `layer-${Date.now()}`,
                                                        text: '새 텍스트 문구',
                                                        fontSize: 28,
                                                        color: '#ffffff',
                                                        strokeColor: '#000000',
                                                        strokeWidth: 3,
                                                        fontFamily: 'GmarketSansBold',
                                                        x: 50,
                                                        y: 50,
                                                    }
                                                    setTextLayers(prev => [...prev, newLayer])
                                                }}
                                                className="px-3 py-1 bg-blue-600 hover:bg-blue-500 rounded text-xs font-bold text-white transition shadow"
                                            >
                                                {ui("+ 텍스트 추가")}
                                            </button>
                                        </div>

                                        <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                                            {textLayers.map((layer, index) => (
                                                <div key={layer.id} className="bg-[#14181f] border border-white/5 rounded-xl p-3 space-y-2.5">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="text-[10px] font-bold text-gray-400">{ui("레이어 #")}{index + 1}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setTextLayers(prev => prev.filter(l => l.id !== layer.id))}
                                                            className="text-[10px] text-red-400 hover:text-red-300 font-bold px-2 py-0.5 bg-red-950/30 rounded border border-red-500/20"
                                                        >
                                                            {ui("삭제")}
                                                        </button>
                                                    </div>

                                                    <input
                                                        type="text"
                                                        value={layer.text}
                                                        onChange={e => {
                                                            const val = e.target.value
                                                            setTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, text: val } : l))
                                                        }}
                                                        className="w-full bg-[#1c2027] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500"
                                                        placeholder={ui("텍스트 입력")}
                                                    />

                                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[10px]">
                                                        <div>
                                                            <label className="text-gray-500 block mb-1">{ui("폰트")}</label>
                                                            <select
                                                                value={layer.fontFamily}
                                                                onChange={e => {
                                                                    const val = e.target.value
                                                                    setTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, fontFamily: val } : l))
                                                                }}
                                                                className="w-full bg-[#1c2027] border border-white/10 rounded p-1 text-white text-[10px]"
                                                            >
                                                                <option value="GmarketSansBold">GmarketSansBold</option>
                                                                <option value="Pretendard">Pretendard</option>
                                                                <option value="BlackHanSans">BlackHanSans</option>
                                                                <option value="ChosunCentennial">{ui("조선100년체")}</option>
                                                            </select>
                                                        </div>
                                                        <div>
                                                            <label className="text-gray-500 block mb-1">{ui("글자 크기 (")}{layer.fontSize}px)</label>
                                                            <input
                                                                type="range"
                                                                min="6"
                                                                max="60"
                                                                value={layer.fontSize}
                                                                onChange={e => {
                                                                    const val = Number(e.target.value)
                                                                    setTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, fontSize: val } : l))
                                                                }}
                                                                className="w-full accent-blue-500 cursor-pointer"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="text-gray-500 block mb-1">{ui("가로 위치 X (")}{layer.x}%)</label>
                                                            <input
                                                                type="range"
                                                                min="0"
                                                                max="100"
                                                                value={layer.x}
                                                                onChange={e => {
                                                                    const val = Number(e.target.value)
                                                                    setTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, x: val } : l))
                                                                }}
                                                                className="w-full accent-emerald-500 cursor-pointer"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="text-gray-500 block mb-1">{ui("세로 위치 Y (")}{layer.y}%)</label>
                                                            <input
                                                                type="range"
                                                                min="0"
                                                                max="90"
                                                                value={layer.y}
                                                                onChange={e => {
                                                                    const val = Number(e.target.value)
                                                                    setTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, y: val } : l))
                                                                }}
                                                                className="w-full accent-purple-500 cursor-pointer"
                                                            />
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-3 text-[10px]">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-gray-400">{ui("글자색:")}</span>
                                                            <input
                                                                type="color"
                                                                value={layer.color}
                                                                onChange={e => {
                                                                    const val = e.target.value
                                                                    setTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, color: val } : l))
                                                                }}
                                                                className="w-5 h-5 rounded border border-white/10 bg-transparent cursor-pointer"
                                                            />
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-gray-400">{ui("외곽선색:")}</span>
                                                            <input
                                                                type="color"
                                                                value={layer.strokeColor}
                                                                onChange={e => {
                                                                    const val = e.target.value
                                                                    setTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, strokeColor: val } : l))
                                                                }}
                                                                className="w-5 h-5 rounded border border-white/10 bg-transparent cursor-pointer"
                                                            />
                                                        </div>
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-gray-400">{ui("외곽선 두께:")}</span>
                                                            <input
                                                                type="number"
                                                                min="0"
                                                                max="8"
                                                                value={layer.strokeWidth}
                                                                onChange={e => {
                                                                    const val = Number(e.target.value)
                                                                    setTextLayers(prev => prev.map(l => l.id === layer.id ? { ...l, strokeWidth: val } : l))
                                                                }}
                                                                className="w-10 bg-[#1c2027] border border-white/10 rounded px-1 text-center text-white"
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                {/* 우측 컬럼: 실시간 16:9 캔버스 미리보기 (Col 6) */}
                                <div className="lg:col-span-6 space-y-4">
                                    <div className="bg-[#1c2027] border border-white/10 rounded-xl overflow-hidden shadow flex flex-col">
                                        <div className="p-3 border-b border-white/5 flex items-center justify-between text-xs font-bold text-gray-200">
                                            <div className="flex items-center gap-2">
                                                <span>{ui("🎨 실시간 16:9 템플릿 캔버스")}</span>
                                                {!templateBgUrl && (
                                                    <span className="text-[10px] bg-red-500/20 text-red-400 px-2 py-0.5 rounded font-bold border border-red-500/30">
                                                        {templateBgTransparent ? ui("투명 배경") : ui("단색 배경")}
                                                    </span>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-2">
                                                {templateBgUrl && (
                                                    <button
                                                        type="button"
                                                        onClick={() => { setTemplateBgUrl(''); setTemplateBgTransparent(true) }}
                                                        className="text-[10px] px-2 py-0.5 bg-red-600/20 hover:bg-red-600 text-red-400 hover:text-white rounded border border-red-500/30 font-bold transition"
                                                    >
                                                        {ui("✕ 배경 지우기")}
                                                    </button>
                                                )}
                                                <span className="text-[10px] text-gray-500 font-mono">1280 x 720 (HD)</span>
                                            </div>
                                        </div>
                                        <div
                                            className="relative aspect-video overflow-hidden select-none transition-colors [container-type:inline-size]"
                                            data-template-canvas
                                            style={{ backgroundColor: templateCanvasBgColor }}
                                        >
                                            {/* 배경 이미지 (있을 때만 렌더링) */}
                                            {templateBgUrl && (
                                                <img
                                                    src={templateBgUrl}
                                                    alt="Template BG"
                                                    className="w-full h-full object-cover"
                                                />
                                            )}

                                            {/* 도형 배너 오버레이 */}
                                            {shapeLayers.map(shape => (
                                                <div
                                                    key={shape.id}
                                                    className="absolute inset-x-0 transition-all pointer-events-none"
                                                    style={{
                                                        top: `${shape.y}%`,
                                                        height: `${shape.height}%`,
                                                        backgroundColor: shape.color,
                                                        opacity: shape.opacity,
                                                    }}
                                                />
                                            ))}

                                            {/* 텍스트 레이어 오버레이 */}
                                            {textLayers.map(layer => (
                                                <div
                                                    key={layer.id}
                                                    className="absolute select-none pointer-events-none transition-all whitespace-nowrap"
                                                    style={{
                                                        left: `${layer.x}%`,
                                                        top: `${layer.y}%`,
                                                        transform: 'translate(-50%, -50%)',
                                                        fontFamily: layer.fontFamily,
                                                        color: layer.color,
                                                        fontSize: `clamp(${layer.fontSize * 0.4}px, ${layer.fontSize / 6}cqw, ${layer.fontSize}px)`,
                                                        fontWeight: 'bold',
                                                        textShadow: `
                                                            -${layer.strokeWidth}px -${layer.strokeWidth}px 0 ${layer.strokeColor},
                                                            ${layer.strokeWidth}px -${layer.strokeWidth}px 0 ${layer.strokeColor},
                                                            -${layer.strokeWidth}px ${layer.strokeWidth}px 0 ${layer.strokeColor},
                                                            ${layer.strokeWidth}px ${layer.strokeWidth}px 0 ${layer.strokeColor},
                                                            0 4px 10px rgba(0,0,0,0.8)
                                                        `,
                                                    }}
                                                >
                                                    {layer.text}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* 3. 하단 유틸리티 3단 박스 (배경 설정, 프리셋 관리, 도형 설정) */}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                                {/* (1) 배경 설정 */}
                                <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 shadow space-y-3">
                                    <h4 className="text-xs font-bold text-gray-300 flex items-center justify-between">
                                        <span className="flex items-center gap-1.5">{ui("🖼️ 배경 설정")}</span>
                                        {templateBgUrl ? (
                                            <span className="text-[10px] text-emerald-400 font-mono">{ui("이미지 활성")}</span>
                                        ) : (
                                            <span className="text-[10px] text-gray-400 font-mono">{templateBgTransparent ? ui("투명 배경") : ui("단색 배경")}</span>
                                        )}
                                    </h4>
                                    <div className="space-y-2">
                                        {/* 배경 완전히 지우기 버튼 */}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setTemplateBgUrl('')
                                                setTemplateBgTransparent(true)
                                            }}
                                            className="w-full py-2 bg-red-950/40 hover:bg-red-900/60 border border-red-500/30 text-red-300 hover:text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm"
                                        >
                                            <span>🗑️</span> {ui("배경 지우고 투명하게")}
                                        </button>

                                        <input
                                            id="template-bg-upload-input"
                                            type="file"
                                            accept="image/*"
                                            className="hidden"
                                            onChange={handleTemplateBgFileSelect}
                                        />
                                        <div className="grid grid-cols-1 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => document.getElementById('template-bg-upload-input')?.click()}
                                                className="py-2 bg-emerald-600/20 hover:bg-emerald-600 border border-emerald-500/30 text-emerald-300 hover:text-white rounded-lg text-xs font-bold transition truncate px-1"
                                            >
                                                {ui("⬆️ 이미지 파일 업로드")}
                                            </button>
                                        </div>

                                        <label className="flex items-center gap-2 text-xs text-gray-200 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={templateBgTransparent}
                                                onChange={e => setTemplateBgTransparent(e.target.checked)}
                                                className="accent-cyan-500"
                                            />
                                            {ui("배경색 투명하게")}
                                        </label>
                                        {/* 단색 배경 색상 선택 */}
                                        <div className="flex items-center justify-between p-2 bg-[#14181f] rounded-lg border border-white/5 text-[11px]">
                                            <span className="text-gray-400 font-bold">{ui("단색 캔버스 배경색")}</span>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="color"
                                                    value={templateBgColor}
                                                    disabled={templateBgTransparent}
                                                    onChange={e => setTemplateBgColor(e.target.value)}
                                                    className="w-6 h-6 rounded border border-white/10 bg-transparent cursor-pointer"
                                                />
                                                <span className="font-mono text-gray-300 text-[10px]">{templateBgTransparent ? ui("투명") : templateBgColor}</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* (2) 템플릿 프리셋 관리 */}
                                <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 shadow space-y-3">
                                    <h4 className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
                                        <span>{ui("💾 템플릿 프리셋 관리")}</span>
                                    </h4>
                                    <div className="space-y-2">
                                        <select
                                            value={selectedTemplatePreset}
                                            onChange={e => applyTemplatePreset(e.target.value)}
                                            className="w-full bg-[#14181f] border border-white/10 rounded-lg p-2 text-xs text-white focus:outline-none"
                                        >
                                            <option value="">{ui("저장된 템플릿 없음")}</option>
                                            {templatePresets.map(preset => (
                                                <option key={preset.id} value={preset.id}>
                                                    {preset.name}
                                                </option>
                                            ))}
                                        </select>
                                        <div className="flex gap-2">
                                            <input
                                                type="text"
                                                value={templatePresetName}
                                                onChange={e => setTemplatePresetName(e.target.value)}
                                                placeholder={ui("새 프리셋 이름")}
                                                className="flex-1 bg-[#14181f] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none"
                                            />
                                            <button
                                                type="button"
                                                onClick={saveTemplatePreset}
                                                className="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 rounded-lg text-xs font-bold text-white shadow whitespace-nowrap"
                                            >
                                                {ui("저장")}
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* (3) 도형 및 자막바 관리 */}
                                <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 shadow space-y-3">
                                    <h4 className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                                        <span>{ui("📐 배경 도형 및 자막바")}</span>
                                    </h4>
                                    <div className="space-y-2 text-xs">
                                        <div className="flex items-center justify-between text-gray-400">
                                            <span>{ui("자막바 배너 투명도")}</span>
                                            <span className="font-mono text-white">60%</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (shapeLayers.length > 0) {
                                                    setShapeLayers([])
                                                } else {
                                                    setShapeLayers([{
                                                        id: 'shape-1',
                                                        type: 'banner',
                                                        color: '#000000',
                                                        opacity: 0.6,
                                                        y: 60,
                                                        height: 25,
                                                    }])
                                                }
                                            }}
                                            className="w-full py-2 bg-[#202632] hover:bg-cyan-600/20 border border-white/10 hover:border-cyan-500 text-gray-200 hover:text-cyan-300 rounded-lg font-bold transition"
                                        >
                                            {shapeLayers.length > 0 ? ui("도형 배너 제거") : ui("+ 하단 자막바 배너 추가")}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* [설정 탭 (유저앱 settings.html과 100% 동일 구현)] */}

                    {/* [설정 탭 (유저앱 settings.html과 100% 동일 구현)] */}

                    {/* [기획 탭 (유저앱 script_plan.html 완벽 대응)] */}
                    {currentNav === 'script_plan' && selectedProject && !isNonverbalProject(selectedProject.project) && (
                        <div className="space-y-5 max-w-7xl mx-auto w-full flex flex-col h-full pb-10">
                            {/* 상단 툴바 */}
                            <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4 shrink-0">
                                <div className="space-y-1">
                                    <span className="text-[10px] font-black uppercase tracking-widest text-blue-400">PLAN & STRUCTURE</span>
                                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                                        <span>📝</span> {selectedProject.project.title}
                                    </h2>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={() => alert('기획안 구성이 성공적으로 저장되었습니다.')}
                                        className="px-4 py-2 bg-[#202632] hover:bg-[#28303e] border border-white/10 text-white rounded-xl text-xs font-bold transition shadow-sm"
                                    >
                                        기획안 저장
                                    </button>
                                    <button
                                        onClick={() => setCurrentNav('script_gen')}
                                        className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-lg flex items-center gap-1.5"
                                    >
                                        <span>대본 단계로 이동</span>
                                        <span>→</span>
                                    </button>
                                </div>
                            </div>

                            {/* 기획 구조 개요 카드 */}
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 space-y-1">
                                    <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">총 씬 구성</span>
                                    <div className="text-xl font-black text-white">{selectedProject.scenes.length}개 씬</div>
                                    <span className="text-[11px] text-gray-400">도입-전개-위기-절정-결말</span>
                                </div>
                                <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 space-y-1">
                                    <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">예상 소요 시간</span>
                                    <div className="text-xl font-black text-purple-400">{(selectedProject.scenes.length * 0.25).toFixed(1)}분</div>
                                    <span className="text-[11px] text-gray-400">표준 롱폼 템포</span>
                                </div>
                                <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 space-y-1">
                                    <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">타겟 오디언스</span>
                                    <div className="text-xl font-black text-emerald-400">40대 ~ 60대</div>
                                    <span className="text-[11px] text-gray-400">감성 드라마 / 야사 타겟</span>
                                </div>
                                <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 space-y-1">
                                    <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block">영상 비율</span>
                                    <div className="text-xl font-black text-amber-400">16:9 가로형</div>
                                    <span className="text-[11px] text-gray-400">1920x1080 Full HD</span>
                                </div>
                            </div>

                            {/* 씬별 기획 구조표 */}
                            <div className="bg-[#1c2027] border border-white/10 rounded-xl p-5 shadow-sm space-y-4">
                                <h3 className="text-xs font-bold text-gray-300 uppercase tracking-wide flex items-center gap-2">
                                    <span>🎬</span> 씬별 연출 및 기획 구조표
                                </h3>
                                <div className="space-y-3">
                                    {selectedProject.scenes.map((scene, idx) => (
                                        <div key={scene.scene_index} className="p-3.5 bg-[#14181f] border border-white/5 rounded-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 hover:border-white/10 transition">
                                            <div className="flex items-center gap-3">
                                                <span className="w-7 h-7 rounded-lg bg-blue-600/20 text-blue-400 border border-blue-500/30 flex items-center justify-center text-xs font-black shrink-0">
                                                    #{idx + 1}
                                                </span>
                                                <div>
                                                    <div className="text-xs font-bold text-white">{scene.title || `씬 ${idx + 1}`}</div>
                                                    <div className="text-[11px] text-gray-400 mt-0.5 line-clamp-1">{scriptSceneSpeech(scene) || scriptSceneVisual(scene)}</div>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2 text-[11px] text-gray-400 self-end md:self-auto shrink-0">
                                                <span className="px-2 py-0.5 bg-[#1c2027] rounded border border-white/10">비주얼 프롬프트 준비됨</span>
                                                <button
                                                    onClick={() => setCurrentNav('script_gen')}
                                                    className="px-2.5 py-1 bg-white/5 hover:bg-white/10 text-gray-200 rounded border border-white/10 font-bold"
                                                >
                                                    대본 보기
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}


                    {/* [대본 탭 (유저앱 script_gen.html 완벽 대응)] */}
                    {currentNav === 'script_gen' && selectedProject && !isNonverbalProject(selectedProject.project) && (
                        <div className="space-y-5 max-w-7xl mx-auto w-full flex flex-col h-full pb-10">
                            {/* 상단 툴바 */}
                            <div className="bg-[#1c2027] border border-white/10 rounded-xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4 shrink-0">
                                <div className="flex items-center gap-3">
                                    <span className="text-[11px] px-3 py-1 bg-blue-600/20 text-blue-400 border border-blue-500/30 rounded-lg font-bold">
                                        총 {selectedProject.scenes.length}개 씬
                                    </span>
                                    <span className="text-[11px] px-3 py-1 bg-purple-600/20 text-purple-400 border border-purple-500/30 rounded-lg font-bold">
                                        {scriptCharCount}자 (약 {(scriptCharCount / 300).toFixed(1)}분)
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={() => alert('대본 변경사항이 성공적으로 저장되었습니다.')}
                                        className="px-4 py-2 bg-[#202632] hover:bg-[#28303e] border border-white/10 text-white rounded-xl text-xs font-bold transition shadow-sm"
                                    >
                                        대본 전체 저장
                                    </button>
                                    <button
                                        onClick={() => setCurrentNav('subtitle_vrew')}
                                        className="px-5 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold transition shadow-lg flex items-center gap-1.5"
                                    >
                                        <span>자막 편집 단계로 이동</span>
                                        <span>→</span>
                                    </button>
                                </div>
                            </div>

                            {/* 씬별 나레이션 대본 및 비주얼 프롬프트 에디터 */}
                            <div className="space-y-4">
                                {selectedProject.scenes.map((scene, idx) => (
                                    <div key={scene.scene_index} className="bg-[#1c2027] border border-white/10 rounded-xl p-4 shadow-sm space-y-3">
                                        <div className="flex items-center justify-between border-b border-white/5 pb-2">
                                            <div className="flex items-center gap-2">
                                                <span className="w-6 h-6 rounded-lg bg-blue-600 text-white flex items-center justify-center text-xs font-black">
                                                    {idx + 1}
                                                </span>
                                                <span className="text-xs font-bold text-white">씬 #{idx + 1} 대본 & 연출</span>
                                            </div>
                                            <span className="text-[11px] text-gray-500 font-mono">
                                                {scriptSceneSpeech(scene).length}자
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                                            {/* 나레이션 대본 */}
                                            <div className="lg:col-span-7 space-y-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">나레이션 대본 (TTS)</label>
                                                <textarea
                                                    defaultValue={scriptSceneSpeech(scene)}
                                                    rows={3}
                                                    className="w-full bg-[#14181f] border border-white/10 rounded-lg p-2.5 text-xs text-gray-200 leading-relaxed focus:outline-none focus:border-blue-500/50 resize-none font-sans"
                                                />
                                            </div>
                                            {/* 비주얼 프롬프트 */}
                                            <div className="lg:col-span-5 space-y-1">
                                                <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block">이미지 비주얼 프롬프트</label>
                                                <textarea
                                                    defaultValue={scriptSceneVisual(scene)}
                                                    rows={3}
                                                    className="w-full bg-[#14181f] border border-white/10 rounded-lg p-2.5 text-xs text-gray-400 leading-relaxed focus:outline-none focus:border-purple-500/50 resize-none font-mono text-[11px]"
                                                />
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}


                    {/* [렌더로 생성 탭 (유저앱 render.html 100% 동일 구현)] */}
                    {currentNav === 'render' && selectedProject && (
                        <div className="space-y-5 max-w-7xl mx-auto w-full flex flex-col h-full pb-10">
                            <StdAeRenderProgress key={selectedProject.project.id} projectId={selectedProject.project.id} headers={authedJsonHeaders} />
                            {/* 1. 상단 컨트롤 툴바 */}
                            <div className="flex items-center gap-3 p-3 bg-[#1c2027] rounded-xl shadow-sm border border-white/10 shrink-0 flex-wrap justify-between">
                                <div className="flex items-center gap-4 flex-wrap">
                                    {/* 해상도 선택 */}
                                    <div className="flex items-center gap-2 border-r border-white/10 pr-3">
                                        <span className="text-xs font-bold text-gray-300">해상도</span>
                                        <select
                                            value={renderResolution}
                                            onChange={e => setRenderResolution(e.target.value as any)}
                                            className="text-xs bg-[#202632] border border-white/10 rounded-lg py-1 px-2.5 text-white focus:outline-none focus:border-blue-500"
                                        >
                                            <option value="1080p">1080p (Full HD)</option>
                                            <option value="720p">720p (HD)</option>
                                        </select>
                                    </div>

                                    {/* 자막 포함 여부 */}
                                    <label className="flex items-center gap-1.5 cursor-pointer border-r border-white/10 pr-3 select-none">
                                        <input
                                            type="checkbox"
                                            checked={renderUseSubtitles}
                                            onChange={e => setRenderUseSubtitles(e.target.checked)}
                                            className="w-3.5 h-3.5 text-blue-600 rounded bg-[#202632] border-white/10 focus:ring-0 cursor-pointer"
                                        />
                                        <span className="text-xs text-gray-300 font-medium">자막 포함 렌더링</span>
                                    </label>

                                    {/* 렌더 대상 위치 */}
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-gray-300">렌더링 엔진</span>
                                        <select
                                            value={renderTarget}
                                            onChange={e => setRenderTarget(e.target.value as any)}
                                            className="text-xs bg-[#202632] border border-white/10 rounded-lg py-1 px-2.5 text-white focus:outline-none focus:border-blue-500"
                                        >
                                            <option value="gcs_api">GCS API 렌더 서버 (Cloud GPU)</option>
                                            <option value="local">로컬 PC 렌더러</option>
                                        </select>
                                    </div>
                                </div>

                                {/* 렌더링 시작 버튼 */}
                                {(() => {
                                    const isRenderSuccessHighlighted = renderSubmissionNotice?.phase === 'success' && renderSubmissionNotice.projectId === String(selectedProject.project.id)
                                    return (
                                        <button
                                            type="button"
                                            onClick={() => selectedProject.project.submitted_at
                                                ? reopenProjectForRerender(String(selectedProject.project.id))
                                                : handleStartRender()}
                                            disabled={isRendering}
                                            className={`px-6 py-2 text-white rounded-xl text-xs font-bold transition shadow-lg flex items-center gap-2 disabled:opacity-50 active:scale-95 ${
                                                isRenderSuccessHighlighted
                                                    ? 'bg-gradient-to-r from-emerald-500 to-cyan-500 shadow-emerald-500/40 ring-2 ring-emerald-200/70 animate-pulse'
                                                    : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500'
                                            }`}
                                        >
                                            {isRenderSuccessHighlighted ? <CheckCircle2 className="h-4 w-4 animate-in zoom-in-50 duration-150" /> : <span>🎬</span>}
                                            <span>{isRenderSuccessHighlighted
                                                ? '렌더 큐 등록 완료'
                                                : isRendering
                                                    ? '영상 렌더링 진행 중...'
                                                    : selectedProject.project.submitted_at
                                                        ? '수정 후 재렌더링'
                                                        : `렌더링 v${selectedProject.project.progress_payload?.editing_render_version || ((selectedProject.project.progress_payload?.latest_render_version || 0) + 1)} 시작`}</span>
                                        </button>
                                    )
                                })()}
                            </div>

                            {/* 2. 메인 워크스페이스 그리드 (좌: 상태/로그, 우: 비디오 플레이어) */}
                            <div className="grid grid-cols-12 gap-5 flex-1 min-h-0">
                                {/* 좌측 패널 (Col 6) */}
                                <div className="col-span-12 lg:col-span-6 flex flex-col gap-4">
                                    {/* 프로젝트 구성 에셋 상태 요약 */}
                                    <div className="bg-[#1c2027] rounded-xl border border-white/10 p-4 shadow-sm space-y-3 shrink-0">
                                        <h4 className="text-xs font-bold text-gray-400 uppercase tracking-wide">📦 프로젝트 에셋 구성 상태</h4>
                                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                                            <div className="p-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-lg text-center font-bold">
                                                📝 대본 {selectedProject.scenes.length}개 씬 (완료)
                                            </div>
                                            <div className="p-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-lg text-center font-bold">
                                                🖼️ 이미지 프롬프트 (준비됨)
                                            </div>
                                            <div className="p-2 bg-purple-500/10 text-purple-400 border border-purple-500/20 rounded-lg text-center font-bold">
                                                🔊 음성 (연동)
                                            </div>
                                            <div className="p-2 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-lg text-center font-bold">
                                                💬 자막 레이아웃 (설정됨)
                                            </div>
                                            <div className="p-2 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-lg text-center font-bold">
                                                🎨 16:9 썸네일 (완료)
                                            </div>
                                            <div className="p-2 bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 rounded-lg text-center font-bold">
                                                ⚙️ 인코더 libx264
                                            </div>
                                        </div>
                                        {Boolean(renderVersions.length) && (
                                            <div className="border-t border-white/10 pt-3 space-y-2">
                                                <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wide">렌더 버전 이력</div>
                                                <div className="flex flex-wrap gap-2">
                                                    {renderVersions.map(render => {
                                                        const resultHref = render.url || undefined
                                                        return (
                                                            <a
                                                                key={render.id}
                                                                href={resultHref}
                                                                target={resultHref ? '_blank' : undefined}
                                                                rel={resultHref ? 'noreferrer' : undefined}
                                                                className={`rounded-lg border px-2.5 py-1.5 text-[10px] font-bold ${resultHref
                                                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                                                    : 'border-white/10 bg-white/5 text-gray-400 pointer-events-none'}`}
                                                            >
                                                                v{render.render_version} · {render.status === 'completed' ? '완료' : render.status === 'rendering' ? '렌더링 중' : render.status === 'pending' ? '대기 중' : render.status === 'failed' ? '실패' : render.status}
                                                            </a>
                                                        )
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* 실시간 렌더 콘솔 로그 */}
                                    <div className="bg-[#14181f] rounded-xl border border-white/10 p-4 flex-1 flex flex-col font-mono text-xs text-green-400 min-h-[300px] shadow-inner">
                                        <div className="flex justify-between border-b border-white/10 pb-2 mb-3 text-gray-400 font-bold">
                                            <span>&gt;_ 렌더링 콘솔 로그 (Terminal)</span>
                                            <span className="text-yellow-400 font-mono">진행률: {renderProgress}%</span>
                                        </div>
                                        <div className="flex-1 overflow-y-auto space-y-1.5 text-[11px] leading-relaxed pr-1 custom-scrollbar">
                                            {renderLogList.map((log, index) => (
                                                <div key={index} className="opacity-90">{log}</div>
                                            ))}
                                        </div>
                                        {/* 진행 바 */}
                                        <div className="mt-3 h-1.5 bg-white/5 rounded-full overflow-hidden">
                                            <div
                                                className="h-full bg-gradient-to-r from-blue-500 to-green-500 transition-all duration-300"
                                                style={{ width: `${renderProgress}%` }}
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* 우측 패널: 최종 완성 비디오 플레이어 및 다운로드 (Col 6) */}
                                <div className="col-span-12 lg:col-span-6 flex flex-col bg-[#1c2027] rounded-xl border border-white/10 shadow-sm overflow-hidden min-h-[480px]">
                                    <div className="flex-1 bg-black flex items-center justify-center relative overflow-hidden">
                                        {renderedVideoUrl ? (
                                            <video
                                                key={renderedVideoUrl}
                                                src={renderedVideoUrl}
                                                preload="metadata"
                                                aria-label={`최종본 v${latestPlayableRender?.render_version}`}
                                                controls
                                                className="w-full h-full object-contain"
                                            />
                                        ) : (
                                            <div className="flex flex-col items-center justify-center text-gray-500 space-y-3 p-6 text-center">
                                                <span className="text-5xl animate-pulse">🎬</span>
                                                <div className="text-sm font-bold text-gray-300">최종 렌더링 비디오 대기 중</div>
                                                <p className="text-xs text-gray-500 max-w-xs leading-relaxed">
                                                    상단의 [최종 렌더링 시작] 버튼을 누르면 인코딩이 완료된 완성본 비디오가 이곳에 로드됩니다.
                                                </p>
                                            </div>
                                        )}
                                    </div>

                                    {/* 하단 액션 버튼 바 */}
                                    <div className="p-4 bg-[#181d26] border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
                                        <div className="text-xs text-gray-400 font-mono">
                                            {renderedVideoUrl ? `최종본 v${latestPlayableRender?.render_version} · MP4` : '대기 상태'}
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <a
                                                href={renderedVideoUrl || '#'}
                                                download={`final_render_${selectedProject.project.id}.mp4`}
                                                className={`px-5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                                                    renderedVideoUrl
                                                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg cursor-pointer'
                                                        : 'bg-white/5 text-gray-500 cursor-not-allowed pointer-events-none'
                                                }`}
                                            >
                                                <span>💾</span>
                                                <span>최종 영상 다운로드</span>
                                            </a>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {currentNav === 'settings' && (
                        <div className="space-y-4 max-w-5xl mx-auto w-full flex flex-col h-full">
                            {/* 1. 상단 타이틀 및 액션 바 */}
                            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#1c2027] p-3 rounded-xl border border-white/10 shadow-sm shrink-0">
                                <h2 className="text-base font-bold text-white flex items-center gap-2">
                                    <span>{ui("⚙️ 세팅")}</span>
                                </h2>
                                <div className="flex items-center gap-2">
                                    <label className="flex items-center gap-1.5 text-xs text-gray-400 bg-[#202632] px-2.5 py-1.5 rounded-lg border border-white/5 cursor-pointer">
                                        <input type="checkbox" defaultChecked className="rounded bg-black border-gray-600 w-3.5 h-3.5" />
                                        <span>{ui("새로고침")}</span>
                                    </label>
                                    <button
                                        onClick={saveProfileSettings}
                                        disabled={loading}
                                        className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-lg text-xs font-bold text-white shadow-md flex items-center gap-1.5 transition-all"
                                    >
                                        <span>💾</span> {ui("변경사항 저장")}
                                    </button>
                                </div>
                            </div>

                            {/* 2. 6개 서브 탭 네비게이션 */}
                            <div className="border-b border-white/10 shrink-0">
                                <div className="flex flex-wrap gap-x-1 sm:flex-nowrap sm:space-x-2 sm:overflow-x-auto">
                                    {[
                                        { id: 'basic', label: ui("■■ 기본 설정") },
                                        { id: 'orgchart', label: ui("조직도") },
                                        { id: 'history', label: ui("수당 내역 (History)") },
                                        { id: 'withdrawal', label: ui("지갑 / 출금 (Wallet)") },
                                        { id: 'support', label: ui("💬 문의하기") },
                                        { id: 'announcements', label: ui("📢 공지사항") },
                                    ].map(tab => (
                                        <button
                                            key={tab.id}
                                            onClick={() => setSettingsSubTab(tab.id as any)}
                                            className={`px-2 sm:px-4 py-2 text-xs font-bold transition-all border-b-2 whitespace-nowrap ${
                                                settingsSubTab === tab.id
                                                    ? 'border-blue-500 text-blue-400 bg-blue-500/10 rounded-t-lg'
                                                    : 'border-transparent text-gray-400 hover:text-gray-200 hover:bg-white/5'
                                            }`}
                                        >
                                            {tab.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* 3. 탭별 메인 컨텐츠 영역 */}
                            <div className="space-y-4 overflow-y-auto pb-10">
                                {/* [탭 1: 기본 설정] */}
                                {settingsSubTab === 'basic' && (
                                    <div className="space-y-5">
                                        {/* (1) 내 추천 코드 & 추천 링크 카드 (보라색 강조) */}
                                        <div className="rounded-2xl border border-purple-500/30 bg-purple-500/10 p-5 shadow-lg space-y-4">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-purple-500/20 pb-3">
                                                <h5 className="text-xs font-bold text-purple-300 flex items-center gap-2">
                                                    <span>{ui("🔑 내 추천 코드 및 초대 링크")}</span>
                                                </h5>
                                                <span className="text-[11px] text-purple-200/80 font-medium">
                                                    {ui("SNS 공유 링크 클릭 시 추천 코드가 자동 입력된 가입화면으로 이동합니다.")}
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                                                {/* 추천 코드 */}
                                                <div className="space-y-1.5">
                                                    <label className="text-[11px] font-bold text-purple-300 block">
                                                        {ui("추천 코드")}
                                                    </label>
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="text"
                                                            value={referralCode}
                                                            readOnly
                                                            className="w-full bg-[#14181f] border border-purple-500/40 rounded-xl px-3 py-2 text-base font-mono font-bold text-white text-center tracking-widest focus:outline-none"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                navigator.clipboard.writeText(referralCode)
                                                                alert(ui("추천 코드가 클립보드에 복사되었습니다: ") + referralCode)
                                                            }}
                                                            className="px-4 py-2 bg-purple-600 hover:bg-purple-500 border border-purple-500 rounded-xl text-xs font-bold text-white whitespace-nowrap shadow transition-all active:scale-95"
                                                        >
                                                            {ui("코드 복사")}
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* 추천 링크 (SNS 전달용) */}
                                                <div className="lg:col-span-2 space-y-1.5">
                                                    <label className="text-[11px] font-bold text-purple-300 block">
                                                        {ui("추천 가입 링크 (SNS 전달용)")}
                                                    </label>
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="text"
                                                            value={typeof window !== 'undefined' ? `${window.location.origin}/?ref=${referralCode}` : `https://studio.airing.work/?ref=${referralCode}`}
                                                            readOnly
                                                            className="w-full bg-[#14181f] border border-purple-500/40 rounded-xl px-3 py-2 text-xs font-mono text-purple-200 focus:outline-none truncate"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const link = typeof window !== 'undefined' ? `${window.location.origin}/?ref=${referralCode}` : `https://studio.airing.work/?ref=${referralCode}`
                                                                navigator.clipboard.writeText(link)
                                                                alert(ui("추천 가입 링크가 클립보드에 복사되었습니다!\nSNS로 전달하시면 상대방이 링크 클릭 시 추천 코드가 자동 적용된 가입 페이지가 열립니다:\n\n") + link)
                                                            }}
                                                            className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 border border-blue-500/50 rounded-xl text-xs font-bold text-white whitespace-nowrap shadow transition-all active:scale-95"
                                                        >
                                                            {ui("링크 복사")}
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>

                                            <p className="text-[11px] text-purple-300/80 mt-1 leading-relaxed">
                                                {ui("* 이 코드로 가입한 회원이 영상을 3개 이상 렌더링 완성 시 보상이 지급됩니다. 조직도는 상단의 '조직도' 탭에서 확인할 수 있습니다.")}
                                            </p>
                                        </div>

                                        {/* (2) 사용자 정보 섹션 */}
                                        <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-6 shadow space-y-4">
                                            <h4 className="text-xs font-bold text-gray-200 flex items-center gap-2 border-b border-white/5 pb-3">
                                                <span>{ui("👤 사용자 정보")}</span>
                                            </h4>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div>
                                                    <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("이름")}</label>
                                                    <input
                                                        type="text"
                                                        value={settingName}
                                                        onChange={e => setSettingName(e.target.value)}
                                                        className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                                                        placeholder={ui("이름을 입력하세요")}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("국적")}</label>
                                                    <input
                                                        type="text"
                                                        value={settingNationality}
                                                        onChange={e => setSettingNationality(e.target.value)}
                                                        className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                                                        placeholder={ui("국가를 입력하세요 (예: 대한민국)")}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("연락처")}</label>
                                                    <input
                                                        type="text"
                                                        value={settingPhone}
                                                        onChange={e => setSettingPhone(e.target.value)}
                                                        className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 font-mono"
                                                        placeholder="010-0000-0000"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("이메일")}</label>
                                                    <input
                                                        type="email"
                                                        value={user?.email || 'ejsh0518@naver.com'}
                                                        readOnly
                                                        className="w-full bg-[#14181f]/60 border border-white/5 rounded-lg px-3 py-2 text-xs text-gray-400 font-mono cursor-not-allowed"
                                                    />
                                                </div>

                                                {/* 선호 영상 주제 태그 (공식 8개 카테고리) */}
                                                <div className="col-span-1 md:col-span-2">
                                                    <label className="text-[11px] font-bold text-gray-400 mb-2 block">
                                                        {ui("선호 영상 주제 (복수 선택 가능)")}
                                                    </label>
                                                    <div className="flex flex-wrap gap-2">
                                                        {STD_OFFICIAL_CATEGORIES.map(catItem => {
                                                            const isSel = selectedCategories.includes(catItem.name)
                                                            return (
                                                                <button
                                                                    key={catItem.id}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setSelectedCategories(prev =>
                                                                            prev.includes(catItem.name) ? prev.filter(c => c !== catItem.name) : [...prev, catItem.name]
                                                                        )
                                                                    }}
                                                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                                                        isSel
                                                                            ? 'bg-blue-600 text-white shadow'
                                                                            : 'bg-[#202632] text-gray-400 border border-white/5 hover:text-white'
                                                                    }`}
                                                                >
                                                                    {t(catItem.key, catItem.name)}
                                                                </button>
                                                            )
                                                        })}
                                                    </div>
                                                </div>

                                                <div className="col-span-1 md:col-span-2 flex items-center gap-3 pt-2">
                                                    <button
                                                        type="button"
                                                        disabled={loading}
                                                        onClick={saveProfileSettings}
                                                        className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 rounded-lg text-xs font-bold text-white shadow transition flex items-center gap-1.5"
                                                    >
                                                        {loading ? ui("저장 중...") : ui("저장")}
                                                    </button>
                                                    {profileSavedMsg && (
                                                        <span className="text-xs font-bold text-emerald-400 animate-pulse">{ui(profileSavedMsg)}</span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* (3) 비밀번호 변경 서브섹션 */}
                                            <div className="mt-6 pt-5 border-t border-white/5 space-y-3">
                                                <h5 className="text-xs font-bold text-gray-300 flex items-center gap-2">
                                                    <span>{ui("🔒 비밀번호 변경")}</span>
                                                </h5>
                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                                    <div>
                                                        <label className="text-[10px] font-bold text-gray-500 mb-1 block">{ui("현재 비밀번호")}</label>
                                                        <input
                                                            type="password"
                                                            value={currentPw}
                                                            onChange={e => setCurrentPw(e.target.value)}
                                                            className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-[10px] font-bold text-gray-500 mb-1 block">{ui("새 비밀번호")}</label>
                                                        <input
                                                            type="password"
                                                            value={newPw}
                                                            onChange={e => setNewPw(e.target.value)}
                                                            className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="text-[10px] font-bold text-gray-500 mb-1 block">{ui("새 비밀번호 확인")}</label>
                                                        <input
                                                            type="password"
                                                            value={confirmPw}
                                                            onChange={e => setConfirmPw(e.target.value)}
                                                            className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                                                        />
                                                    </div>
                                                </div>

                                                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-gray-400">
                                                    <span className={newPw.length >= 8 ? 'text-emerald-400 font-bold' : ''}>{ui("● 8자 이상")}</span>
                                                    <span className={/[A-Z]/.test(newPw) ? 'text-emerald-400 font-bold' : ''}>{ui("● 대문자")}</span>
                                                    <span className={/[a-z]/.test(newPw) ? 'text-emerald-400 font-bold' : ''}>{ui("● 소문자")}</span>
                                                    <span className={/[0-9]/.test(newPw) ? 'text-emerald-400 font-bold' : ''}>{ui("● 숫자")}</span>
                                                    <span className={/[!@#$%^&*]/.test(newPw) ? 'text-emerald-400 font-bold' : ''}>{ui("● 특수문자")}</span>
                                                    <span className={newPw && newPw === confirmPw ? 'text-emerald-400 font-bold' : ''}>{ui("● 비밀번호 일치")}</span>
                                                </div>

                                                <div className="flex items-center gap-3 pt-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            if (!currentPw) {
                                                                alert(ui("현재 비밀번호를 입력해주세요."))
                                                                return
                                                            }
                                                            if (!newPw || newPw !== confirmPw) {
                                                                alert(ui("새 비밀번호가 일치하지 않거나 입력되지 않았습니다."))
                                                                return
                                                            }
                                                            setPwSavedMsg('비밀번호가 성공적으로 변경되었습니다.')
                                                            setCurrentPw('')
                                                            setNewPw('')
                                                            setConfirmPw('')
                                                            setTimeout(() => setPwSavedMsg(''), 3000)
                                                        }}
                                                        className="px-4 py-2 bg-[#202632] hover:bg-blue-600 rounded-lg text-xs font-bold text-white border border-white/10 transition"
                                                    >
                                                        {ui("비밀번호 변경")}
                                                    </button>
                                                    {pwSavedMsg && (
                                                        <span className="text-xs font-bold text-emerald-400 animate-pulse">{ui(pwSavedMsg)}</span>
                                                    )}
                                                </div>
                                            </div>

                                            {/* (4) 회원 탈퇴 경고 박스 */}
                                            <div className="mt-6 pt-5 border-t border-red-500/20 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-red-950/20 p-4 rounded-xl border">
                                                <div className="text-[11px] text-gray-300 leading-relaxed">
                                                    {ui("⚠️ 회원 탈퇴 시 모든 프로젝트 작업 내역, 수당 정보 및 지갑 주소가 영구적으로 삭제되며 복구할 수 없습니다.")}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (confirm(ui("정말로 탈퇴하시겠습니까? 모든 작업 데이터와 수당 내역이 영구 삭제됩니다."))) {
                                                            alert(ui("회원 탈퇴 요청이 접수되었습니다."))
                                                            signOut()
                                                        }
                                                    }}
                                                    className="px-4 py-2 bg-red-600/20 hover:bg-red-600 border border-red-500/30 text-red-400 hover:text-white rounded-lg text-xs font-bold transition whitespace-nowrap shadow-sm"
                                                >
                                                    {ui("🗑️ 회원 탈퇴 (Delete Account)")}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* [탭 2: 조직도] */}
                                {settingsSubTab === 'orgchart' && (
                                    <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-6 shadow space-y-4">
                                        <div className="flex items-center justify-between border-b border-white/5 pb-3">
                                            <h4 className="text-xs font-bold text-gray-200 flex items-center gap-2">
                                                <span>{ui("🌳 추천 조직도 & 파트너 현황")}</span>
                                            </h4>
                                            <div className="flex gap-1 p-1 bg-black/30 rounded-lg border border-white/5">
                                                <button
                                                    onClick={() => setTreeViewMode('list')}
                                                    className={`px-3 py-1 rounded-md text-xs font-bold transition ${
                                                        treeViewMode === 'list' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                                                    }`}
                                                >
                                                    {ui("리스트 뷰")}
                                                </button>
                                                <button
                                                    onClick={() => setTreeViewMode('card')}
                                                    className={`px-3 py-1 rounded-md text-xs font-bold transition ${
                                                        treeViewMode === 'card' ? 'bg-indigo-600 text-white' : 'text-gray-400 hover:text-white'
                                                    }`}
                                                >
                                                    {ui("카드 뷰")}
                                                </button>
                                            </div>
                                        </div>

                                        <div className="p-6 text-center space-y-3 bg-[#14181f] rounded-xl border border-white/5">
                                            <div className="text-3xl">🌱</div>
                                            <h3 className="text-sm font-bold text-white">{ui("내 추천 코드로 연결된 파트너 조직")}</h3>
                                            <p className="text-xs text-gray-400 max-w-md mx-auto leading-relaxed">
                                                {ui("추천 코드")} <span className="font-mono text-purple-400 font-bold bg-purple-500/10 px-2 py-0.5 rounded border border-purple-500/20">{referralCode}</span> {ui("를 공유하여 파트너를 초대하고 영상 완성 수당을 적립하세요.")}
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {/* [탭 3: 수당 내역] */}
                                {settingsSubTab === 'history' && (
                                    <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-6 shadow space-y-4">
                                        <h4 className="text-xs font-bold text-gray-200 flex items-center gap-2 border-b border-white/5 pb-3">
                                            <span>{ui("📜 작업 및 수당 지급 내역")}</span>
                                        </h4>
                                        <div className="overflow-x-auto rounded-xl border border-white/5">
                                            <table className="w-full text-xs text-left text-gray-300">
                                                <thead className="bg-[#202632] text-gray-400 border-b border-white/5 uppercase text-[11px]">
                                                    <tr>
                                                        <th className="px-4 py-3">{ui("작업 일자")}</th>
                                                        <th className="px-4 py-3">{ui("프로젝트명")}</th>
                                                        <th className="px-4 py-3 text-center">{ui("영상 길이")}</th>
                                                        <th className="px-4 py-3 text-center">{ui("비디오 씬")}</th>
                                                        <th className="px-4 py-3 text-center">{ui("이미지 씬")}</th>
                                                        <th className="px-4 py-3 text-right">{ui("정산 금액 (USDT)")}</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-white/5 bg-[#14181f]">
                                                    <tr>
                                                        <td className="px-4 py-3 font-mono text-gray-400">2026.08.18</td>
                                                        <td className="px-4 py-3 font-medium text-white">아내의 장례식 날, 30년 숨긴 첫사랑의 편지가 열렸다</td>
                                                        <td className="px-4 py-3 text-center font-mono">08:24</td>
                                                        <td className="px-4 py-3 text-center font-bold text-orange-400">12</td>
                                                        <td className="px-4 py-3 text-center font-bold text-cyan-400">41</td>
                                                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-400">+ 15.00 USDT</td>
                                                    </tr>
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}

                                {/* [탭 4: AIR/USDT 지갑] */}
                                {settingsSubTab === 'withdrawal' && (
                                    <div className="space-y-4">
                                        <div className="bg-gradient-to-br from-blue-900/30 to-cyan-900/20 rounded-2xl p-6 border border-blue-500/30 shadow-lg">
                                            <div className="flex items-start justify-between gap-4">
                                                <div className="min-w-0">
                                                    <div className="text-blue-300 text-xs font-medium mb-1">{ui("내 ERC20 지갑 주소")}</div>
                                                    <div className="text-sm font-mono text-blue-100 break-all">{walletAddress || (walletLoading ? ui("생성/조회 중...") : '-')}</div>
                                                    {walletMessage && <div className="mt-2 text-xs text-red-300">{ui(walletMessage)}</div>}
                                                </div>
                                                <div className="flex gap-2 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={async () => {
                                                            if (!walletAddress) return
                                                            await navigator.clipboard.writeText(walletAddress)
                                                            alert(ui("지갑 주소를 복사했습니다."))
                                                        }}
                                                        className="px-3 py-2 rounded-lg bg-blue-500/20 hover:bg-blue-500/30 text-blue-200 text-xs font-bold"
                                                    >
                                                        {ui("주소 복사")}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={walletLoading}
                                                        onClick={async () => {
                                                            setWalletLoading(true)
                                                            setWalletMessage('')
                                                            try {
                                                                const data = await walletApi('sync_air_deposits')
                                                                setWalletInfo((prev: any) => ({ ...(prev || {}), balances: data.balances || prev?.balances }))
                                                                await loadStdWallet()
                                                                alert(ui('AIR 입금 확인 완료: {count}건 / {amount} AIR', {count: data.credited_count || 0, amount: data.credited_amount || 0}))
                                                            } catch (error: any) {
                                                                setWalletMessage(error?.message || 'AIR 입금 확인 실패')
                                                            } finally {
                                                                setWalletLoading(false)
                                                            }
                                                        }}
                                                        className="px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-bold disabled:opacity-50"
                                                    >
                                                        {ui("AIR 입금 확인")}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                            <div className="bg-gradient-to-br from-sky-900/40 to-blue-900/30 rounded-2xl p-6 border border-sky-500/30 shadow-lg">
                                                <div className="text-sky-300 text-xs font-medium mb-1">{ui("AIR 잔액")}</div>
                                                <div className="text-3xl font-black text-sky-300 flex items-baseline gap-1 font-mono">
                                                    <span>{Number(walletInfo?.balances?.AIR?.available || 0).toLocaleString(undefined, { maximumFractionDigits: 6 })}</span>
                                                    <span className="text-sm font-bold opacity-70">AIR</span>
                                                </div>
                                                <div className="text-[11px] text-sky-200/60 mt-1">{ui("잠김")} {Number(walletInfo?.balances?.AIR?.locked || 0).toLocaleString(undefined, { maximumFractionDigits: 6 })} AIR</div>
                                            </div>
                                            <div className="bg-gradient-to-br from-green-900/40 to-emerald-900/30 rounded-2xl p-6 border border-green-500/30 shadow-lg">
                                                <div className="text-green-300 text-xs font-medium mb-1">{ui("USDT 잔액")}</div>
                                                <div className="text-3xl font-black text-green-400 flex items-baseline gap-1 font-mono">
                                                    <span>{Number(walletInfo?.balances?.USDT?.available || 0).toLocaleString(undefined, { maximumFractionDigits: 6 })}</span>
                                                    <span className="text-sm font-bold opacity-70">USDT</span>
                                                </div>
                                            </div>
                                            <div className="bg-gradient-to-br from-indigo-900/30 to-blue-900/20 rounded-2xl p-6 border border-indigo-500/30 shadow-lg">
                                                <div className="text-indigo-300 text-xs font-medium mb-1">{ui("USDT 잠김")}</div>
                                                <div className="text-2xl font-bold text-indigo-400 flex items-baseline gap-1 font-mono">
                                                    <span>{Number(walletInfo?.balances?.USDT?.locked || 0).toLocaleString(undefined, { maximumFractionDigits: 6 })}</span>
                                                    <span className="text-sm font-bold opacity-70">USDT</span>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-6 shadow space-y-4">
                                            <h4 className="text-xs font-bold text-gray-200 flex items-center gap-2 border-b border-white/5 pb-3">
                                                <span>{ui("🔁 AIR / USDT 스왑")}</span>
                                            </h4>
                                            <div className="grid grid-cols-1 md:grid-cols-[160px_1fr_160px] gap-3 max-w-2xl">
                                                <select
                                                    value={swapFromAsset}
                                                    onChange={e => setSwapFromAsset(e.target.value as 'AIR' | 'USDT')}
                                                    className="bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500"
                                                >
                                                    <option value="AIR">AIR → USDT</option>
                                                    <option value="USDT">USDT → AIR</option>
                                                </select>
                                                <input
                                                    type="number"
                                                    value={swapAmount}
                                                    onChange={e => setSwapAmount(e.target.value)}
                                                    placeholder={ui("스왑 수량")}
                                                    className="bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-blue-500"
                                                />
                                                <button
                                                    type="button"
                                                    disabled={walletLoading}
                                                    onClick={async () => {
                                                        if (!swapAmount || Number(swapAmount) <= 0) {
                                                            alert(ui("스왑 수량을 입력해주세요."))
                                                            return
                                                        }
                                                        setWalletLoading(true)
                                                        setWalletMessage('')
                                                        try {
                                                            const data = await walletApi('swap', { from_asset: swapFromAsset, amount: swapAmount })
                                                            alert(ui('스왑 완료: {amount} {asset}', {amount: data.swap?.net_to_amount || '', asset: data.swap?.to_asset || ''}))
                                                            setSwapAmount('')
                                                            await loadStdWallet()
                                                        } catch (error: any) {
                                                            setWalletMessage(error?.message || '스왑 실패')
                                                        } finally {
                                                            setWalletLoading(false)
                                                        }
                                                    }}
                                                    className="py-2.5 bg-blue-600 hover:bg-blue-500 rounded-lg text-xs font-bold text-white shadow transition-all disabled:opacity-50"
                                                >
                                                    {ui("스왑하기")}
                                                </button>
                                            </div>
                                            <p className="text-[11px] text-gray-500">
                                                AIR→USDT {walletInfo?.settings?.air_to_usdt_rate || '0'} / USDT→AIR {walletInfo?.settings?.usdt_to_air_rate || '0'} {ui("/ 수수료")} {walletInfo?.settings?.swap_fee_percent || '0'}%
                                            </p>
                                        </div>

                                        <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-6 shadow space-y-4">
                                            <h4 className="text-xs font-bold text-gray-200 flex items-center gap-2 border-b border-white/5 pb-3">
                                                <span>{ui("💳 AIR / USDT 보내기 신청")}</span>
                                            </h4>
                                            <div className="space-y-4 max-w-md">
                                                <div>
                                                    <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("자산")}</label>
                                                    <select
                                                        value={withdrawAsset}
                                                        onChange={e => setWithdrawAsset(e.target.value as 'USDT' | 'AIR')}
                                                        className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-green-500"
                                                    >
                                                        <option value="USDT">{ui("USDT 보내기 신청 (BEP20)")}</option>
                                                        <option value="AIR">{ui("AIR 보내기 신청 (ERC20)")}</option>
                                                    </select>
                                                    <p className="text-[11px] text-yellow-300/70 mt-1">
                                                        {ui("네트워크:")} {withdrawAsset === 'USDT' ? ui("BEP20 고정") : ui("ERC20 고정")}
                                                    </p>
                                                </div>
                                                <div>
                                                    <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("받을 지갑 주소")}</label>
                                                    <input
                                                        type="text"
                                                        value={withdrawAddress}
                                                        onChange={e => setWithdrawAddress(e.target.value)}
                                                        placeholder={ui("0x로 시작하는 지갑 주소")}
                                                        className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-green-500"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("보내기 신청 수량 (")}{withdrawAsset})</label>
                                                    <input
                                                        type="number"
                                                        value={withdrawAmount}
                                                        onChange={e => setWithdrawAmount(e.target.value)}
                                                        placeholder={ui("최소 10 USDT 이상")}
                                                        className="w-full bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-green-500"
                                                    />
                                                </div>
                                                <button
                                                    type="button"
                                                    disabled={walletLoading}
                                                    onClick={async () => {
                                                        if (!/^0x[a-fA-F0-9]{40}$/.test(withdrawAddress.trim())) {
                                                            alert(ui("지갑 주소를 입력해주세요."))
                                                            return
                                                        }
                                                        if (!withdrawAmount || Number(withdrawAmount) <= 0) {
                                                            alert(ui("신청 수량을 입력해주세요."))
                                                            return
                                                        }
                                                        setWalletLoading(true)
                                                        setWalletMessage('')
                                                        try {
                                                            await walletApi('withdraw', {
                                                                asset: withdrawAsset,
                                                                amount: withdrawAmount,
                                                                to_address: withdrawAddress.trim(),
                                                                network: withdrawAsset === 'USDT' ? 'BEP20' : 'ERC20',
                                                            })
                                                            alert(ui('{amount} {asset} 보내기 신청이 접수되었습니다.', {amount: withdrawAmount, asset: withdrawAsset}))
                                                            setWithdrawAmount('')
                                                            setWithdrawAddress('')
                                                            await loadStdWallet()
                                                        } catch (error: any) {
                                                            setWalletMessage(error?.message || '출금 신청 실패')
                                                        } finally {
                                                            setWalletLoading(false)
                                                        }
                                                    }}
                                                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 rounded-lg text-xs font-bold text-white shadow transition-all disabled:opacity-50"
                                                >
                                                    {ui("출금 신청하기")}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* [탭 5: 문의하기] */}
                                {settingsSubTab === 'support' && (
                                    <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-6 shadow space-y-4">
                                        <h4 className="text-xs font-bold text-gray-200 flex items-center gap-2 border-b border-white/5 pb-3">
                                            <span>{ui("💬 1:1 고객센터 문의하기")}</span>
                                        </h4>
                                        <div className="space-y-3 max-w-xl">
                                            <div>
                                                <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("문의 유형")}</label>
                                                <select
                                                    value={inquiryCategory}
                                                    onChange={e => setInquiryCategory(e.target.value)}
                                                    className="bg-[#14181f] border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-blue-500 w-full"
                                                >
                                                    <option value="시스템 문의">{ui("시스템 및 작업 오류 문의")}</option>
                                                    <option value="정산 문의">{ui("수당 및 USDT 정산 문의")}</option>
                                                    <option value="기타">{ui("기타 요청 사항")}</option>
                                                </select>
                                            </div>
                                            <div>
                                                <label className="text-[11px] font-bold text-gray-400 mb-1.5 block">{ui("문의 내용")}</label>
                                                <textarea
                                                    value={inquiryText}
                                                    onChange={e => setInquiryText(e.target.value)}
                                                    placeholder={ui("문의하실 내용을 상세히 적어주세요.")}
                                                    className="w-full p-3 bg-[#14181f] border border-white/10 rounded-lg text-xs text-white min-h-[120px] focus:outline-none focus:border-blue-500 resize-none leading-relaxed"
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (!inquiryText.trim()) {
                                                        alert(ui("문의 내용을 입력해주세요."))
                                                        return
                                                    }
                                                    alert(ui("문의가 접수되었습니다. 신속히 답변드리겠습니다."))
                                                    setInquiryText('')
                                                }}
                                                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg text-xs font-bold text-white shadow transition"
                                            >
                                                {ui("문의 접수")}
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* [탭 6: 공지사항] */}
                                {settingsSubTab === 'announcements' && (
                                    <div className="bg-[#1c2027] border border-white/10 rounded-2xl p-6 shadow space-y-4">
                                        <h4 className="text-xs font-bold text-gray-200 flex items-center gap-2 border-b border-white/5 pb-3">
                                            <span>{ui("📢 공지사항 & 업데이트 소식")}</span>
                                        </h4>
                                        <div className="space-y-3 text-xs">
                                            <div className="p-4 bg-[#14181f] rounded-xl border border-white/5 space-y-1">
                                                <div className="flex items-center justify-between text-gray-400 text-[11px]">
                                                    <span className="bg-blue-600/20 text-blue-400 px-2 py-0.5 rounded font-bold">{ui("공지")}</span>
                                                    <span className="font-mono">2026.08.18</span>
                                                </div>
                                                <h5 className="font-bold text-white text-sm pt-1">{ui("롱폼 스튜디오 v2.3.46 정식 업데이트 안내")}</h5>
                                                <p className="text-gray-400 leading-relaxed text-[11px] pt-1">
                                                    {ui("1~18씬은 사용자 업로드 영상 클립, 19씬 이후는 정지 이미지를 사용합니다. 모든 구간은 새 페이싱 시간표를 적용하며 자막을 씬 타이밍에 맞춰 분할합니다.")}
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                {/* 이용약관 & 개인정보처리방침 팝업 모달 */}
                {legalModalType && (
                    <div
                        onClick={() => setLegalModalType(null)}
                        className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4"
                    >
                        <div
                            onClick={e => e.stopPropagation()}
                            className="bg-[#1e293b] border border-white/15 rounded-3xl p-6 w-full max-w-lg shadow-2xl space-y-4 flex flex-col max-h-[85vh] animate-in fade-in zoom-in-95 duration-150"
                        >
                            <div className="flex items-center justify-between border-b border-white/10 pb-3">
                                <h3 className="text-base font-black text-white flex items-center gap-2">
                                    <span>{legalModalType === 'terms' ? '📜' : '🔒'}</span>
                                    <span>
                                        {legalModalType === 'terms' ? ui("서비스 이용약관") : ui("개인정보 수집 및 이용 동의")}
                                    </span>
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => setLegalModalType(null)}
                                    className="text-gray-400 hover:text-white text-lg font-bold p-1"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto bg-[#0f172a] border border-white/5 rounded-2xl p-4 text-xs text-gray-300 leading-relaxed font-sans whitespace-pre-wrap select-text">
                                {legalModalType === 'terms'
                                    ? (legalTexts.terms[currentLocale] || legalTexts.terms.ko || ui("이용약관을 불러오는 중입니다..."))
                                    : (legalTexts.privacy[currentLocale] || legalTexts.privacy.ko || ui("개인정보 처리방침을 불러오는 중입니다..."))}
                            </div>

                            <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (legalModalType === 'terms') setAgreedTerms(true)
                                        if (legalModalType === 'privacy') setAgreedPrivacy(true)
                                        setLegalModalType(null)
                                    }}
                                    className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-500 rounded-xl text-xs font-bold text-white shadow-md transition"
                                >
                                    {ui("확인 및 동의하기")}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setLegalModalType(null)}
                                    className="px-4 py-2.5 bg-[#334155] hover:bg-[#475569] text-gray-300 hover:text-white rounded-xl text-xs font-bold transition"
                                >
                                    {ui("닫기")}
                                </button>
                            </div>
                        </div>
                    </div>
                )}

            </main>
            </div>
        </div>
    )
}
