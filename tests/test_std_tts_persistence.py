from pathlib import Path


STD_PAGE = Path("auth-web/app/std/page.tsx").read_text(encoding="utf-8")
# The active web product uses authorized Storage/GCS audio, not the removed
# browser-directory module. Keep persistence and ownership checks on that path.
STD_AUDIO_CACHE = Path("auth-web/lib/stdSegmentAudioCache.ts").read_text(encoding="utf-8")
STD_ASSET_READER = Path("auth-web/app/api/std/projects/[projectId]/assets/file/route.ts").read_text(encoding="utf-8")
STD_AUDIO_ROUTE = Path("auth-web/app/api/std/projects/[projectId]/tts/audio/route.ts").read_text(encoding="utf-8")
STD_TTS_KEY_ROUTE = Path("auth-web/app/api/std/tts-key/route.ts").read_text(encoding="utf-8")
STD_TTS_GENERATE_WRAPPER = Path("auth-web/app/api/std/projects/[projectId]/tts/generate/route.ts").read_text(encoding="utf-8")
STD_TTS_GENERATE_ROUTE = Path("auth-web/lib/stdTtsGenerate.ts").read_text(encoding="utf-8")
STD_VOICES_ROUTE = Path("auth-web/app/api/std/voices/route.ts").read_text(encoding="utf-8")
STD_GOOGLE_DRIVE = Path("auth-web/lib/stdGoogleDrive.ts").read_text(encoding="utf-8")


def test_std_tts_page_restores_audio_and_exposes_worker_script_restore():
    assert "if (assetType === 'audio')" in STD_PAGE
    assert "let restoredAudioUrl = ''" in STD_PAGE
    import re
    compact = re.sub(r"\s+", " ", STD_PAGE)
    assert "setAudioResultUrl( sanitizeAssetUrl(directStorageUrl(audioAsset)) || restoredAudioUrl || audioPlaybackEndpoint(projectId, audioAsset) || '' )" in compact
    assert "const restoreOriginalWorkerScript = async () => {" in STD_PAGE
    assert "onClick={restoreOriginalWorkerScript}" in STD_PAGE
    assert "original_worker_script: projectScript," in STD_PAGE


def test_std_tts_page_displays_actual_audio_metadata_duration_after_generation():
    assert "const [audioDurationSeconds, setAudioDurationSeconds] = useState(0)" in STD_PAGE
    assert 'preload="metadata"' in STD_PAGE
    assert "onLoadedMetadata={event =>" in STD_PAGE
    assert "setAudioDurationSeconds(Number.isFinite(duration) && duration > 0 ? duration : 0)" in STD_PAGE
    assert "? `실제 ${formattedActualAudioDuration}`" in STD_PAGE
    assert "selectedVoice.startsWith('google_') ? 330 : 420" in STD_PAGE


def test_std_persistent_store_supports_audio_assets():
    assert "export async function persistTtsAudio" in STD_AUDIO_CACHE
    assert "uploadGcsBuffer({objectPath: path, buffer, contentType: 'audio/mpeg'})" in STD_AUDIO_CACHE
    assert "if (assetType === 'audio')" in STD_PAGE
    assert "export { GET } from '../../assets/file/route'" in STD_AUDIO_ROUTE


def test_std_audio_reconnect_uses_authenticated_existing_project_and_asset():
    assert "await requireStdUser(req)" in STD_ASSET_READER
    assert "query.eq('employee_email', employeeEmail)" in STD_ASSET_READER
    assert "loadStdProject(params.projectId, auth.requester.email)" in STD_ASSET_READER
    assert ".eq('project_id', project.id)" in STD_ASSET_READER
    assert "Asset does not have a storage path" in STD_ASSET_READER


def test_std_tts_routes_filter_masked_keys_and_retry_elevenlabs_fallbacks():
    assert "export { POST } from '@/lib/stdTtsGenerate'" in STD_TTS_GENERATE_WRAPPER
    assert "getConfiguredElevenLabsKeys" in STD_TTS_KEY_ROUTE
    assert "getConfiguredElevenLabsKeys" in STD_TTS_GENERATE_ROUTE
    assert "FALLBACK_ELEVENLABS_MODEL_IDS = ['eleven_v3', 'eleven_multilingual_v2']" in STD_TTS_GENERATE_ROUTE
    assert "shouldRetryElevenLabsWithAlternateModel" in STD_TTS_GENERATE_ROUTE
    assert "selectUsableElevenLabsKeys(apiKeys, largestChunkChars)" in STD_TTS_GENERATE_ROUTE
    assert "inspectElevenLabsKey" in STD_TTS_GENERATE_ROUTE
    assert "잔여 ${item.remaining.toLocaleString('ko-KR')}자 < 청크 필요" in STD_TTS_GENERATE_ROUTE
    assert "DEFAULT_ELEVENLABS_VOICE_ID" in STD_TTS_GENERATE_ROUTE
    assert "voiceId: DEFAULT_ELEVENLABS_VOICE_ID" not in STD_TTS_GENERATE_ROUTE
    assert "등록된 다음 백업 키를 확인합니다" in STD_TTS_GENERATE_ROUTE
    assert "const keySlot = typeof keyCandidate === 'string' ? keyIndex + 1 : keyCandidate.keySlot" in STD_TTS_GENERATE_ROUTE
    assert "elevenlabs_key_slots: elevenLabsTrace?.keySlots || []" in STD_TTS_GENERATE_ROUTE
    assert "[STD TTS] ElevenLabs generation trace" in STD_TTS_GENERATE_ROUTE
    assert "elevenlabs_model_ids: elevenLabsTrace?.modelIds || []" in STD_TTS_GENERATE_ROUTE


def test_std_tts_failures_are_logged_with_chunk_and_key_context():
    assert "recordStdTtsFailure" in STD_TTS_GENERATE_ROUTE
    assert "task_type: 'std_tts_generate'" in STD_TTS_GENERATE_ROUTE
    assert "prompt_summary: `project=${input.project?.id || '-'} text=${input.textLength || 0} chunks=${input.chunkCount || 0} stage=${input.stage}`" in STD_TTS_GENERATE_ROUTE
    assert "[STD TTS] generation failed" in STD_TTS_GENERATE_ROUTE
    assert "elevenlabs_key_preflight: ttsDebug.keyInspections" in STD_TTS_GENERATE_ROUTE


def test_std_tts_uses_persisted_audio_through_authorized_storage_reader():
    assert "audio_url: audioUrl" in STD_TTS_GENERATE_ROUTE
    assert "persisted_audio_url: audioUrl" in STD_TTS_GENERATE_ROUTE
    assert "await persistTtsAudio" in STD_TTS_GENERATE_ROUTE
    assert "assetStorageRef(asset.metadata)" in STD_ASSET_READER
    assert "storage/v1/object/authenticated/" in STD_ASSET_READER
    assert "downloadGcsObject" in STD_ASSET_READER
    assert "cache: 'no-store'" in STD_ASSET_READER


def test_std_tts_hides_custom_voices_unavailable_to_current_primary_key():
    assert "const usableVoiceIds = new Set<string>()" in STD_VOICES_ROUTE
    assert "customVoices.filter(voice => usableVoiceIds.has" in STD_VOICES_ROUTE
    assert "for (const cv of availableCustomVoices)" in STD_VOICES_ROUTE
    assert "for (const cv of customVoices)" not in STD_VOICES_ROUTE
    assert "voiceId: DEFAULT_ELEVENLABS_VOICE_ID" not in STD_TTS_GENERATE_ROUTE
