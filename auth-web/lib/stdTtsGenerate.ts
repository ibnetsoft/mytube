import { changeMp3Tempo } from '@/lib/stdNarrationMp3'
import {storyNarrationClock} from './stdStoryNarrationClock'
import {shoppingNarrationClock} from './stdShoppingNarrationClock'
import {productVisualPlan} from './shoppingProductVisuals'
import {assertChatTtsActive} from './stdAiChatTtsGuard'
import { preserveAudioAnchors } from '@/lib/stdAudioAnchors'
import { normalizeVoicePerformance, performanceTextForChunk, elevenLabsVoiceSettings, VoicePerformance } from '@/lib/stdVoicePerformance'
import { ensureSyncedMouthPreview } from '@/lib/stdSubmissionPipeline'
import { loadStdProjectAssets } from '@/lib/stdProjectAssets'
import { assetContentIdentity, bindProjectContent, persistContentRevision, fileContentHash } from '@/lib/stdContentIdentity'
import { applyRecordedSubtitleTiming } from '@/lib/stdRecordedSubtitleTiming'
import { NextResponse } from 'next/server'
import { assembleStoredNarration, prepareStoredNarration } from '@/lib/stdStoredNarration'
import { NARRATION_BATCH_SIZE, BACKGROUND_NARRATION_BATCH_SIZE } from '@/lib/stdNarrationBatch'
import { completedScriptTtsProgress } from '@/lib/stdTtsCompletion'
import { createHash, randomUUID } from 'crypto'
import { segmentAudioKey, legacySegmentMatches, persistSegmentAudio, persistTtsAudio } from '@/lib/stdSegmentAudioCache'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { shortsSelectedVideoScenes, shortsRenderSettingsForNewTopic, shortsSpokenScript, recordedManualShortsSubtitles } from '@/lib/stdShortsProduction'
import { requireStdUser } from '@/lib/stdWeb'
import {
    driveFileLink, downloadStdDriveFile,
} from '@/lib/stdGoogleDrive'
import { syncStdProjectToLegacy } from '@/lib/stdLegacySync'
import { parseScriptToVoiceSegments, ScriptVoiceSegment } from '@/lib/stdMultiVoice'
import { getConfiguredElevenLabsKeys } from '@/lib/elevenLabsKeys'
import { generateVoiceStudioMp3 } from '@/lib/stdVoiceStudio'
import { isVoiceStudioVoice, mergeVoiceStudioSegments } from '@/lib/voiceStudioCatalog'
import { downloadGcsObject } from '@/lib/gcsStorage'
const maxDuration = 300


const DEFAULT_ELEVENLABS_VOICE_ID = 'FGY2WhTYpPnrIDTdsKH5'
const DEFAULT_ELEVENLABS_MODEL_ID = 'eleven_v4'
const FALLBACK_ELEVENLABS_MODEL_IDS = ['eleven_v3', 'eleven_multilingual_v2']
const MAX_CHARS_PER_REQUEST = 4500
const ELEVENLABS_KEY_INSPECTION_TTL_MS = 60_000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const elevenLabsKeyInspectionCache = new Map<string, {
    expiresAt: number
    value: ElevenLabsKeyCandidate
}>()

type ElevenLabsKeyCandidate = {
    apiKey: string
    keySlot: number
    remaining: number | null
    tier?: string | null
    skipped?: boolean
    reason?: string
}

function cleanTtsText(value: string) {
    return String(value || '')
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

function splitText(text: string, maxChars = MAX_CHARS_PER_REQUEST) {
    const cleaned = cleanTtsText(text)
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

function shouldRotateElevenLabsKey(status: number, detail: string) {
    const message = String(detail || '').toLowerCase()
    if (status === 402) return true
    return (
        message.includes('insufficient balance')
        || message.includes('insufficient credits')
        || message.includes('credit')
        || message.includes('quota')
        || message.includes('billing')
        || message.includes('payment required')
        || message.includes('payment_required')
        || message.includes('payment_issue')
        || message.includes('invalid_api_key')
        || message.includes('invalid api key')
        || message.includes('unauthorized')
        || message.includes('access denied')
    )
}

function isElevenLabsVoiceAccessError(status: number, detail: string) {
    if (![400, 401, 403, 404, 422].includes(status)) return false
    const message = String(detail || '').toLowerCase()
    return (
        message.includes('voice_not_found')
        || message.includes('voice is not available')
        || message.includes('voice_access_denied')
        || message.includes('access to this voice')
        || message.includes('free users')
    )
}

function parseElevenLabsQuotaError(detail: string) {
    const raw = String(detail || '')
    let message = raw
    try {
        const parsed = JSON.parse(raw)
        message = String(parsed?.detail?.message || parsed?.message || raw)
    } catch {}

    const match = message.match(/you have\s+([\d,]+)\s+credits?\s+remaining,\s+while\s+([\d,]+)\s+credits?\s+are required/i)
    if (!match) return null

    const remaining = Number(match[1].replace(/,/g, ''))
    const required = Number(match[2].replace(/,/g, ''))
    if (!Number.isFinite(remaining) || !Number.isFinite(required)) return null
    return { remaining, required }
}

function shouldRetryElevenLabsWithAlternateModel(status: number, detail: string) {
    if (status !== 400 && status !== 422) return false
    const message = String(detail || '').toLowerCase()
    return (
        message.includes('model')
        || message.includes('does not support')
        || message.includes('unsupported')
        || message.includes('not available')
        || message.includes('invalid_request_error')
    )
}

function buildElevenLabsModelCandidates(modelId: string) {
    // An explicit v4 choice must never return older audio under a v4 cache key.
    if (modelId === 'eleven_v4') return [modelId]
    const candidates = [String(modelId || '').trim(), ...FALLBACK_ELEVENLABS_MODEL_IDS]
    return candidates.filter((value, index) => value && candidates.indexOf(value) === index)
}

function safeFileKey(value: string) {
    return String(value || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'segment'
}

async function inspectElevenLabsKey(apiKey: string, keySlot: number): Promise<ElevenLabsKeyCandidate> {
    const cacheKey = createHash('sha1').update(apiKey).digest('hex')
    const cached = elevenLabsKeyInspectionCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
        return { ...cached.value, apiKey, keySlot }
    }

    let result: ElevenLabsKeyCandidate
    try {
        const res = await fetch('https://api.elevenlabs.io/v1/user/subscription', {
            headers: {
                'xi-api-key': apiKey,
                Accept: 'application/json',
            },
            cache: 'no-store',
        })
        if (!res.ok) {
            const detail = await res.text().catch(() => '')
            result = {
                apiKey,
                keySlot,
                remaining: null,
                skipped: [401, 402, 403].includes(res.status),
                reason: `subscription_check_failed_${res.status}: ${detail.slice(0, 180)}`,
            }
        }
        else {
            const data = await res.json().catch(() => ({}))
            const limit = Number(data?.character_limit || 0)
            const used = Number(data?.character_count || 0)
            const remaining = Number.isFinite(limit) && Number.isFinite(used) && limit > 0
                ? Math.max(0, limit - used)
                : null
            result = {
                apiKey,
                keySlot,
                remaining,
                tier: data?.tier || null,
            }
        }
    } catch (error: any) {
        result = {
            apiKey,
            keySlot,
            remaining: null,
            skipped: false,
            reason: `subscription_check_error: ${error?.message || String(error)}`,
        }
    }
    elevenLabsKeyInspectionCache.set(cacheKey, {
        expiresAt: Date.now() + ELEVENLABS_KEY_INSPECTION_TTL_MS,
        value: result,
    })
    return result
}

export async function selectUsableElevenLabsKeys(apiKeys: string[], requiredChunkChars: number) {
    const inspections = await Promise.all(apiKeys.map((apiKey, index) => inspectElevenLabsKey(apiKey, index + 1)))
    const minRequired = Math.max(1, Math.min(MAX_CHARS_PER_REQUEST, requiredChunkChars || MAX_CHARS_PER_REQUEST))
    const candidates = inspections
        .map((item) => {
            if (item.skipped) return item
            if (item.remaining != null && item.remaining < minRequired) {
                return {
                    ...item,
                    skipped: true,
                    reason: `잔여 ${item.remaining.toLocaleString('ko-KR')}자 < 청크 필요 ${minRequired.toLocaleString('ko-KR')}자`,
                }
            }
            return item
        })
    return {
        usableKeys: candidates.filter(item => !item.skipped).map(item => item.apiKey),
        usableSlots: candidates.filter(item => !item.skipped).map(item => item.keySlot),
        inspections: candidates.map(({ apiKey, ...safe }) => safe),
    }
}

async function recordStdTtsFailure(input: {
    requester: any
    project: any
    stage: string
    error: any
    provider: string
    modelId: string
    textLength?: number
    chunkCount?: number
    keyInspections?: any[]
}) {
    const userId = String(input.requester?.user?.id || input.requester?.profile?.id || '')
    if (!UUID_RE.test(userId)) return
    try {
        await supabaseAdmin.from('ai_logs').insert({
            user_id: userId,
            task_type: 'std_tts_generate',
            model_id: input.modelId,
            provider: input.provider,
            status: 'failed',
            prompt_summary: `project=${input.project?.id || '-'} text=${input.textLength || 0} chunks=${input.chunkCount || 0} stage=${input.stage}`,
            error_msg: String(input.error?.message || input.error || 'TTS generation failed').slice(0, 500),
            elapsed_time: 0,
            input_tokens: input.textLength || 0,
            output_tokens: 0,
            worker_email: input.requester?.email || null,
        })
    } catch {}
}

export async function generateSingleElevenLabsChunk(input: {
    apiKeys: Array<string | ElevenLabsKeyCandidate>
    voiceId: string
    modelId: string
    chunk: string
    speed?: number
    stability?: number
    similarityBoost?: number
    style?: number
}): Promise<{ audioBuffer: Buffer; keySlot: number; modelId: string }> {
    const voiceSettings = elevenLabsVoiceSettings(input.modelId, input)

    let lastError = 'ElevenLabs API key is not configured'
    let definiteRejection = true
    let paymentIssue = false
    const quotaErrors: Array<{ remaining: number; required: number }> = []
    // Tagged v3 narration must never fall through to a model that reads the tags aloud.
    const modelCandidates = input.modelId === 'eleven_v3' && input.chunk.includes('[') ? [input.modelId] : buildElevenLabsModelCandidates(input.modelId)
    for (let keyIndex = 0; keyIndex < input.apiKeys.length; keyIndex += 1) {
        const keyCandidate = input.apiKeys[keyIndex]
        const apiKey = typeof keyCandidate === 'string' ? keyCandidate : keyCandidate.apiKey
        const keySlot = typeof keyCandidate === 'string' ? keyIndex + 1 : keyCandidate.keySlot
        for (let modelIndex = 0; modelIndex < modelCandidates.length; modelIndex += 1) {
            const currentModelId = modelCandidates[modelIndex] || DEFAULT_ELEVENLABS_MODEL_ID
            const res = await fetch(
                `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(input.voiceId)}?output_format=mp3_44100_128`,
                {
                    method: 'POST',
                    headers: {
                        'xi-api-key': apiKey,
                        'Content-Type': 'application/json',
                        Accept: 'audio/mpeg',
                    },
                    body: JSON.stringify({
                        text: input.chunk,
                        model_id: currentModelId,
                        voice_settings: Object.keys(voiceSettings).length ? voiceSettings : undefined,
                    }),
                }
            )

            if (res.ok) {
                const arrayBuffer = await res.arrayBuffer()
                const audioBuffer = Buffer.from(arrayBuffer)
                const contentType = String(res.headers.get('content-type') || '').toLowerCase()
                if (audioBuffer.length < 256 || (contentType && !contentType.includes('audio') && !contentType.includes('octet-stream'))) {
                    throw new Error(`ElevenLabs returned an invalid audio response (${audioBuffer.length} bytes, ${contentType || 'unknown type'})`)
                }
                return { audioBuffer, keySlot, modelId: currentModelId }
            }

            const errText = await res.text()
            if (res.status >= 500 || res.status === 408 || res.status === 429) definiteRejection = false
            if (/payment_issue|payment_required|failed or incomplete payment/i.test(errText)) paymentIssue = true
            lastError = `ElevenLabs TTS API error (${res.status}): ${errText}`
            const quotaError = parseElevenLabsQuotaError(errText)
            if (quotaError) quotaErrors.push(quotaError)

            if (isElevenLabsVoiceAccessError(res.status, errText)) {
                lastError = `선택한 성우(${input.voiceId})를 현재 ElevenLabs 키로 사용할 수 없습니다. 등록된 다음 백업 키를 확인합니다.`
                break
            }

            const hasAlternateModel = modelIndex < modelCandidates.length - 1
            if (hasAlternateModel && shouldRetryElevenLabsWithAlternateModel(res.status, errText)) {
                continue
            }

            if (!shouldRotateElevenLabsKey(res.status, errText)) {
                throw Object.assign(new Error(lastError), { noAudioProduced: definiteRejection })
            }
            break
        }
    }

    if (quotaErrors.length) {
        const totalRemaining = quotaErrors.reduce((sum, item) => sum + item.remaining, 0)
        const required = Math.max(...quotaErrors.map((item) => item.required))
        throw Object.assign(new Error(
            `ElevenLabs 크레딧이 부족합니다. 등록된 키 ${input.apiKeys.length}개 중 확인된 총 잔여 크레딧은 ${totalRemaining.toLocaleString('ko-KR')}이고, 현재 음성 청크 생성에는 ${required.toLocaleString('ko-KR')}크레딧이 필요합니다. 관리자 페이지에서 키를 충전하거나 잔여 크레딧이 충분한 백업 키를 추가해 주세요.`
        ), { noAudioProduced: definiteRejection })
    }

    if (paymentIssue && definiteRejection) lastError = 'ElevenLabs 결제가 실패했거나 완료되지 않아 음성을 생성하지 못했습니다. 등록된 API 키 계정의 청구서와 결제 상태를 확인해 주세요. (payment_issue)'
    throw Object.assign(new Error(lastError), { noAudioProduced: definiteRejection })
}

async function generateElevenLabsMp3(input: {
    apiKeys: Array<string | ElevenLabsKeyCandidate>
    voiceId: string
    modelId: string
    text: string
    voiceSegments?: Array<{ text: string; voiceId: string; direction?: string; performance?: VoicePerformance }>
    performance?: VoicePerformance
    language?: string
    speed?: number
    stability?: number
    similarityBoost?: number
    style?: number
    multiVoice?: boolean
    voiceMap?: Record<string, string>
}) {
    const usedKeySlots = new Set<number>()
    const usedModelIds = new Set<string>()

    const rememberChunk = (result: { audioBuffer: Buffer; keySlot: number; modelId: string }) => {
        usedKeySlots.add(result.keySlot)
        usedModelIds.add(result.modelId)
        return result.audioBuffer
    }
    const speechChunks = (source: string, performance?: VoicePerformance) => {
        let from = 0
        return splitText(source).map(chunk => {
            const spoken = ['eleven_v4','eleven_v3'].includes(input.modelId) ? performanceTextForChunk(source, chunk, from, performance) : chunk
            from = source.indexOf(chunk, from) + chunk.length
            return spoken
        })
    }

    if (input.voiceSegments && input.voiceSegments.length > 0) {
        const buffers: Buffer[] = []
        for (const seg of mergeVoiceStudioSegments(input.voiceSegments)) {
            const targetVoiceId = seg.voiceId || input.voiceId || DEFAULT_ELEVENLABS_VOICE_ID
            if (isVoiceStudioVoice(targetVoiceId)) {
                for (const chunk of splitText(seg.text, 1000)) {
                    buffers.push(await generateVoiceStudioMp3({text:chunk,voiceId:targetVoiceId,direction:seg.direction,speed:input.speed,language:input.language}))
                }
                usedModelIds.add('gemini-2.5-flash-tts')
                continue
            }
            const chunks = speechChunks(seg.text, seg.performance)
            for (const chunk of chunks) {
                const result = await generateSingleElevenLabsChunk({
                    apiKeys: input.apiKeys,
                    voiceId: targetVoiceId,
                    modelId: input.modelId,
                    chunk,
                    speed: input.speed,
                    stability: input.stability,
                    similarityBoost: input.similarityBoost,
                    style: input.style,
                })
                buffers.push(rememberChunk(result))
            }
        }
        return {
            audioBuffer: Buffer.concat(buffers),
            keySlots: Array.from(usedKeySlots).sort((a, b) => a - b),
            modelIds: Array.from(usedModelIds),
        }
    }

    // 1. 멀티 보이스 모드인 경우
    if (input.multiVoice && input.voiceMap && Object.keys(input.voiceMap).length > 0) {
        const { segments } = parseScriptToVoiceSegments(input.text)
        if (!segments.length) throw new Error('TTS multi-voice text has no segments')

        const buffers: Buffer[] = []
        for (const seg of segments) {
            const targetVoiceId = input.voiceMap[seg.speaker] || input.voiceId || DEFAULT_ELEVENLABS_VOICE_ID
            const chunks = splitText(seg.text)
            for (const chunk of chunks) {
                const result = await generateSingleElevenLabsChunk({
                    apiKeys: input.apiKeys,
                    voiceId: targetVoiceId,
                    modelId: input.modelId,
                    chunk,
                    speed: input.speed,
                    stability: input.stability,
                    similarityBoost: input.similarityBoost,
                    style: input.style,
                })
                buffers.push(rememberChunk(result))
            }
        }
        return {
            audioBuffer: Buffer.concat(buffers),
            keySlots: Array.from(usedKeySlots).sort((a, b) => a - b),
            modelIds: Array.from(usedModelIds),
        }
    }

    // 2. 단일 보이스 모드
    const chunks = speechChunks(input.text, input.performance)
    if (!chunks.length) throw new Error('TTS text is empty')

    const buffers: Buffer[] = []
    for (const chunk of chunks) {
        const result = await generateSingleElevenLabsChunk({
            apiKeys: input.apiKeys,
            voiceId: input.voiceId,
            modelId: input.modelId,
            chunk,
            speed: input.speed,
            stability: input.stability,
            similarityBoost: input.similarityBoost,
            style: input.style,
        })
        buffers.push(rememberChunk(result))
    }

    return {
        audioBuffer: Buffer.concat(buffers),
        keySlots: Array.from(usedKeySlots).sort((a, b) => a - b),
        modelIds: Array.from(usedModelIds),
    }
}

async function generateSingleGoogleTranslateChunk(chunk: string, lang: string = 'ko'): Promise<Buffer> {
    const normalizedLang = String(lang || 'ko').trim().toLowerCase()
    const tl = normalizedLang.startsWith('ja') || normalizedLang.startsWith('jp')
        ? 'ja'
        : normalizedLang.startsWith('en')
        ? 'en'
        : 'ko'

    const url = new URL('https://translate.google.com/translate_tts')
    url.searchParams.set('ie', 'UTF-8')
    url.searchParams.set('client', 'tw-ob')
    url.searchParams.set('tl', tl)
    url.searchParams.set('q', chunk)

    const res = await fetch(url.toString(), {
        headers: {
            'User-Agent': 'Mozilla/5.0 AIR Studio TTS',
            Accept: 'audio/mpeg,*/*',
        },
    })
    if (!res.ok) {
        const errText = await res.text().catch(() => '')
        throw new Error(`Google free TTS error (${res.status}): ${errText.slice(0, 200)}`)
    }

    return Buffer.from(await res.arrayBuffer())
}

async function generateGoogleFreeMp3(text: string, lang: string = 'ko') {
    const chunks = splitText(text, 180)
    if (!chunks.length) throw new Error('TTS text is empty')

    const buffers: Buffer[] = []
    for (const chunk of chunks) {
        buffers.push(await generateSingleGoogleTranslateChunk(chunk, lang))
    }
    return Buffer.concat(buffers)
}

function buildTtsText(project: any, scenes: any[], overrideText?: string) {
    const raw = String(
        overrideText
        || shortsSpokenScript(project)
        || project.project_payload?.script
        || project.project_payload?.longform_script
        || ''
    ).trim()
    if (raw) return raw

    const parts = (scenes || [])
        .map((scene: any) => String(scene.script_excerpt || scene.scene_text || scene.prompt_ko || '').trim())
        .filter(Boolean)
    return parts.join('\n\n').trim()
}

function topicIdFromProjectParam(projectId: string): number | null {
    const value = String(projectId || '').trim()
    const match = value.match(/^(?:proj-)?(\d+)$/i)
    if (match) return Number(match[1])
    return null
}

function isRetryableProjectRead(result: any): boolean {
    if (!result?.error) return false
    const status = Number(result.status || result.error.status || 0)
    if ([408, 429, 500, 502, 503, 504].includes(status)) return true
    const detail = `${result.error.message || ''} ${result.error.details || ''} ${result.error.code || ''}`
    return /fetch failed|failed to fetch|network error|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|socket hang up|connection (?:terminated|closed)/i.test(detail)
}

async function readProjectWithRetry(read: () => PromiseLike<any>) {
    for (let attempt = 0; ; attempt++) {
        let result: any
        try {
            result = await read()
        } catch (error: any) {
            result = { data: null, error: { message: String(error?.message || error), code: error?.code } }
        }
        if (!isRetryableProjectRead(result) || attempt >= 2) return result
        // Only repeat a read, before any provider call or project creation can run.
        await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 250 : 750))
    }
}

export async function loadStdProject(projectId: string, employeeEmail: string) {
    const topicQueueId = topicIdFromProjectParam(projectId)

    const projectQuery = () => {
        const query = supabaseAdmin.from('std_projects').select('*')
        return UUID_RE.test(projectId)
            ? query.eq('id', projectId)
            : query.eq('topic_queue_id', topicQueueId)
    }
    if (!UUID_RE.test(projectId) && (topicQueueId == null || !Number.isFinite(topicQueueId))) {
        return { data: null, error: null }
    }

    // A failed lookup is not evidence that a project is missing. Never continue
    // to a broader lookup or provisioning after a database error.
    const userRes = await readProjectWithRetry(() => projectQuery().eq('employee_email', employeeEmail).maybeSingle())
    if (userRes.error || userRes.data) return userRes

    // Preserve the existing lookup for projects opened through admin testing.
    const anyRes = await readProjectWithRetry(() => projectQuery().maybeSingle())
    if (anyRes.error || anyRes.data) return anyRes

    // Auto-provision a legacy numeric topic only after successful empty reads.
    if (topicQueueId != null && Number.isFinite(topicQueueId)) {
        const topicRes = await readProjectWithRetry(() => supabaseAdmin
            .from('topics_queue')
            .select('*, categories(*)')
            .eq('id', topicQueueId)
            .maybeSingle())
        if (topicRes.error) return topicRes
        const topicRow = topicRes.data

        if (topicRow) {
            const title = topicRow.generated_title || topicRow.topic || '새로운 영상 프로젝트'
            const struct = topicRow.pregenerated_structure || {}
            const scenes = Array.isArray(struct.scenes) ? struct.scenes : []
            const now = new Date().toISOString()
            const shortsSettings = shortsRenderSettingsForNewTopic(topicRow)

            const insertPayload = {
                topic_queue_id: topicRow.id,
                category_id: topicRow.category_id,
                employee_email: employeeEmail,
                title: title,
                status: 'claimed',
                total_scenes: scenes.length || 53,
                video_scenes: 0,
                image_scenes: scenes.length || 53,
                actual_payout: topicRow.estimated_payout || 10000,
                assigned_duration_minutes: topicRow.assigned_duration_minutes || 15,
                project_payload: {
                    topic_id: topicRow.id,
                    title: title,
                    script: topicRow.pregenerated_script || '',
                    structure: struct,
                    status: 'claimed',
                    tts_speed: topicRow.progress_payload?.tts_speed || 1,
                    ...(shortsSettings ? { render_settings: shortsSettings } : {}),
                },
                progress_payload: {
                    status: 'claimed',
                    scenes_count: scenes.length || 53,
                    tts_speed: topicRow.progress_payload?.tts_speed || 1,
                },
                claimed_at: now,
                updated_at: now,
            }

            const { data: createdProject, error: createErr } = await supabaseAdmin
                .from('std_projects')
                .insert(insertPayload)
                .select()
                .single()
            if (createErr) return { data: null, error: createErr }

            if (createdProject) {
                await supabaseAdmin
                    .from('topics_queue')
                    .update({
                        assigned_employee_email: employeeEmail,
                        status: 'assigned',
                        updated_at: now,
                    })
                    .eq('id', topicRow.id)

                return { data: createdProject, error: null }
            }
        }
    }

    return { data: null, error: null }
}

export async function POST(req: Request, { params }: { params: { projectId: string } }) {
    const auth = await requireStdUser(req)
    if (!auth.ok) return auth.response

    const body = await req.json().catch(() => ({}))
    // Run linkage is reserved for the coordinator's internal calls.
    delete body.production_run_id

    const projectResult = await loadStdProject(params.projectId, auth.requester.email)
    const { data: project, error: projectError } = projectResult

    if (projectError) {
        console.error('[STD TTS] project lookup failed', {
            projectId: params.projectId,
            code: projectError.code,
            message: projectError.message,
        })
        return NextResponse.json({
            success: false,
            code: 'project_lookup_failed',
            stage: 'load_project',
            error: `프로젝트 정보를 불러오지 못했습니다. 다시 시도해 주세요. (${projectError.message})`,
        }, { status: isRetryableProjectRead(projectResult) ? 503 : 500 })
    }
    if (!project) return NextResponse.json({ success: false, error: 'Project not found' }, { status: 404 })

    return runTts(body, auth, project)
}

type OwnedTtsClaim = { path: string; requestId: string }

async function releaseOwnedTtsClaim(claim: OwnedTtsClaim | null) {
    if (!claim) return
    try {
        const storage = supabaseAdmin.storage.from('content-assets')
        const { data, error } = await storage.download(claim.path)
        if (error || !data) return
        const stored = JSON.parse(await data.text())
        if (stored.request_id !== claim.requestId) return
        await storage.remove([claim.path])
    } catch {
        // A claim we cannot verify stays in place; persisted audio is still reusable.
    }
}

export async function runTts(body: any, auth: any, project: any, finalizeSubtitles = false, backgroundJobId?: string, revisionAlreadyRecorded = false) {
    await assertChatTtsActive(body,auth.requester.email,project.id)
    // Nested segment lookups use the same immutable project snapshot. Its
    // revision has already been secured by the outer request; repeating the
    // full snapshot hash and database check for every subtitle adds heavy load.
    if (!revisionAlreadyRecorded) await persistContentRevision(supabaseAdmin, project)
    let scenes: any[] = []
    if (!cleanTtsText(body?.text)) {
        const { data: scenesData, error: scenesError } = await supabaseAdmin
            .from('std_project_scenes')
            .select('*')
            .eq('project_id', project.id)
            .order('scene_number', { ascending: true })
        const canIgnoreScenesError = scenesError?.message?.includes('invalid input syntax for type uuid')
        scenes = canIgnoreScenesError ? [] : (scenesData || [])
        if (scenesError && !canIgnoreScenesError) {
            return NextResponse.json({ success: false, error: scenesError.message }, { status: 500 })
        }
    }

    let stage = 'prepare'
    let ownedSegmentClaim: OwnedTtsClaim | null = null
    const ttsDebug: {
        textLength: number
        chunkCount: number
        keyInspections: any[]
    } = {
        textLength: 0,
        chunkCount: 0,
        keyInspections: [],
    }
    try {
        stage = 'build_text'
        const text = buildTtsText(project, scenes, body?.text)
        if (!text) return NextResponse.json({ success: false, error: 'TTS text is empty' }, { status: 400 })

        const provider = String(body?.provider || 'elevenlabs').trim()
        const voiceId = String(
            body?.voice_id
            || project.progress_payload?.voice_id
            || project.project_payload?.voice_id
            || DEFAULT_ELEVENLABS_VOICE_ID
        ).trim()
        const modelId = String(body?.model_id || DEFAULT_ELEVENLABS_MODEL_ID).trim()
        const cacheModelForVoice = (id: string) => isVoiceStudioVoice(id) || id.startsWith('google_') ? 'eleven_multilingual_v2' : modelId
        const expressive = modelId === 'eleven_v4' || (modelId === 'eleven_v3' &&
            project.project_payload?.shopping_automation?.settings?.travel?.profile === 'travel_vlog/v1')
        const performance = provider === 'elevenlabs' && expressive ? normalizeVoicePerformance(body?.performance, text) : undefined
        const projectTtsSpeed = Math.max(0.7, Math.min(1.2, Number(
            body?.speed
            ?? project.project_payload?.tts_speed
            ?? project.progress_payload?.tts_speed
            ?? project.source_payload?.progress_payload?.tts_speed
            ?? 1
        ) || 1))
        const multiVoice = Boolean(body?.multi_voice)
        const voiceMap = body?.voice_map || {}
        const fastSegmentPreview = body?.mode === 'vrew_segment_preview_fast'
        const segmentPreview = body?.mode === 'vrew_segment_preview' || fastSegmentPreview || body?.segment_preview === true
        const segmentIndex = Number(body?.segment_index)
        const segmentIdentity = {
            text, provider, voiceId, modelId: cacheModelForVoice(voiceId), speed: projectTtsSpeed,
            direction: String(body?.direction || ''),
            stability: body?.stability ?? 0.7, style: body?.style ?? null,
            language: String(project.language || 'ko'),
            ...(projectTtsSpeed !== 1 && (provider === 'google_free' || (provider === 'elevenlabs' && modelId === 'eleven_v4')) ? { tempoProcessing: 'atempo-v1' } : {}),
            ...(performance ? { performance } : {}),
        }
        const segmentCacheKey = segmentPreview ? segmentAudioKey(segmentIdentity) : ''
        if (segmentPreview && segmentCacheKey) {
            stage = 'lookup_segment_cache'
            let { data: cachedAsset, error: cachedAssetError } = await supabaseAdmin
                .from('std_project_assets')
                .select('*')
                .eq('project_id', project.id)
                .eq('asset_type', 'other')
                .in('status', ['uploaded', 'assigned'])
                .eq('metadata->>kind', 'vrew_segment_tts')
                .eq('metadata->>cache_key', segmentCacheKey)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle()
            if (cachedAssetError) throw cachedAssetError
            // Match legacy recordings by content/settings, not their old subtitle index.
            if (!cachedAsset) {
                const legacy = await supabaseAdmin.from('std_project_assets').select('*')
                    .eq('project_id', project.id).eq('asset_type', 'other')
                    .in('status', ['uploaded', 'assigned'])
                    .eq('metadata->>kind', 'vrew_segment_tts')
                    .eq('metadata->>text', segmentIdentity.text)
                    .eq('metadata->>voice_id', segmentIdentity.voiceId)
                    .order('created_at', { ascending: false }).limit(100)
                if (legacy.error) throw legacy.error
                cachedAsset = (legacy.data || []).filter((asset: any) => legacySegmentMatches(asset.metadata, segmentIdentity,
                    provider === 'elevenlabs' && body?.preserve_existing_audio !== false))
                    .sort((a: any, b: any) => Number(Boolean(b.metadata?.storage_path)) - Number(Boolean(a.metadata?.storage_path)))[0]
            }
            if (cachedAsset?.metadata?.storage_path) {
                const audioUrl = `/api/std/projects/${encodeURIComponent(project.id)}/assets/file?assetId=${encodeURIComponent(cachedAsset.id)}`
                return NextResponse.json({
                    success: true,
                    cached: true,
                    asset: cachedAsset,
                    drive_file: {
                        id: cachedAsset.drive_file_id,
                        name: cachedAsset.file_name,
                        mimeType: cachedAsset.mime_type,
                        size: cachedAsset.file_size,
                        webViewLink: cachedAsset.metadata?.web_view_link || driveFileLink(cachedAsset.drive_file_id),
                    },
                    audio_url: audioUrl,
                    download_url: audioUrl,
                    persisted_audio_url: audioUrl,
                    web_view_link: cachedAsset.metadata?.web_view_link || driveFileLink(cachedAsset.drive_file_id),
                    message: 'Vrew 구간 TTS 캐시를 불러왔습니다.',
                })
            }
        }
        if (segmentPreview) {
            if (body?.cache_only||(fastSegmentPreview&&productVisualPlan(project))) return NextResponse.json({ success: false, code: 'audio_not_cached', error: '저장된 구간 음성이 없습니다.' }, { status: 404 })
            const claimPath = `std/${project.id}/tts/claims/${segmentCacheKey}.json`
            const forceClaim = Boolean(body?.force_claim || body?.force_regenerate)
            const requestId = randomUUID()
            const writeClaim = async (upsert: boolean) => {
                const result = await supabaseAdmin.storage.from('content-assets').upload(
                    claimPath,
                    Buffer.from(JSON.stringify({ request_id: requestId, requested_at: new Date().toISOString() })),
                    { contentType: 'application/json', upsert },
                )
                if (!result.error) ownedSegmentClaim = { path: claimPath, requestId }
                return result
            }

            if (!forceClaim) {
                const claim = await writeClaim(false)
                if (claim.error && !/duplicate|already exists|exists/i.test(claim.error.message || '') && String(claim.error.statusCode) !== '409') {
                    throw new Error('중복 생성 방지 상태를 확인할 수 없어 음성을 생성하지 않았습니다.')
                }
                if (claim.error) {
                    let isStale = false
                    try {
                        const { data: existingClaimData } = await supabaseAdmin.storage.from('content-assets').download(claimPath)
                        if (existingClaimData) {
                            const parsed = JSON.parse(await existingClaimData.text())
                            const requestedAt = new Date(parsed.requested_at).getTime()
                            if (Number.isFinite(requestedAt) && Date.now() - requestedAt > (maxDuration + 30) * 1000) {
                                isStale = true
                            }
                        }
                    } catch {}

                    if (isStale) {
                        const replacement = await writeClaim(true)
                        if (replacement.error) throw new Error('음성 생성 상태를 갱신하지 못했습니다. 잠시 후 다시 시도해 주세요.')
                    } else {
                        return NextResponse.json({
                            success: false,
                            code: 'audio_generation_claimed',
                            error: '이 음성의 생성 요청이 이미 진행 중이거나 저장 확인이 필요합니다. 잠시 후 다시 시도해 주세요.',
                        }, { status: 409 })
                    }
                }
            } else {
                const replacement = await writeClaim(true)
                if (replacement.error) throw new Error('음성 생성 상태를 갱신하지 못했습니다. 잠시 후 다시 시도해 주세요.')
            }
        }
        const voiceSegments = Array.isArray(body?.voice_segments)
            ? body.voice_segments
                .map((segment: any) => ({
                    text: String(segment?.text || '').trim(),
                    voiceId: String(segment?.voice_id || segment?.voiceId || voiceId).trim(),
                    direction: String(segment?.direction || ''),
                    performance: expressive && !isVoiceStudioVoice(String(segment?.voice_id || segment?.voiceId || voiceId))
                        ? normalizeVoicePerformance(segment?.performance, cleanTtsText(String(segment?.text || ''))) : undefined,
                }))
                .filter((segment: { text: string; voiceId: string }) => segment.text && segment.voiceId)
            : []

        const textChunks = splitText(text)
        const chunkCount = textChunks.length
        const largestChunkChars = textChunks.reduce((max, chunk) => Math.max(max, chunk.length), 0)
        ttsDebug.textLength = text.length
        ttsDebug.chunkCount = chunkCount
        let audioBuffer: Buffer
        let elevenLabsTrace: { keySlots: number[]; modelIds: string[] } | null = null
        let elevenLabsKeyInspections: any[] = []
        let segmentReuse: { reused: number; generated: number } | null = null
        let subtitleTimeline: { text: string; voice_id: string; start: number; end: number }[] | null = null
        let storyTiming:{durationSeconds:number;sceneTimingStarts:number[]}|undefined
        const prepareOnly = body?.mode === 'prepare_narration_segments'
        const assembleOnly = body?.mode === 'assemble_narration_segments'
        if ((prepareOnly && (!voiceSegments.length || voiceSegments.length > (finalizeSubtitles ? BACKGROUND_NARRATION_BATCH_SIZE : NARRATION_BATCH_SIZE)))
            || (assembleOnly && !voiceSegments.length)) {
            return NextResponse.json({ success: false, error: '잘못된 음성 준비 묶음입니다.' }, { status: 400 })
        }
        if (!segmentPreview && voiceSegments.length) {
            stage = 'assemble_saved_segments'
            const segmentKey = (segment: { text: string; voiceId: string; direction?: string; performance?: VoicePerformance }) => {
                const segmentProvider = isVoiceStudioVoice(segment.voiceId) ? 'voice_studio' : segment.voiceId.startsWith('google_') ? 'google_free' : 'elevenlabs'
                const segmentModel = cacheModelForVoice(segment.voiceId)
                return segmentAudioKey({
                    text: segment.text, provider: segmentProvider, voiceId: segment.voiceId, modelId: segmentModel,
                    speed: projectTtsSpeed, direction: segment.direction || '',
                    stability: body?.stability ?? 0.7, style: body?.style ?? null, language: String(project.language || 'ko'),
                    ...(projectTtsSpeed !== 1 && (segmentProvider === 'google_free' || (segmentProvider === 'elevenlabs' && modelId === 'eleven_v4')) ? { tempoProcessing: 'atempo-v1' } : {}),
                    ...(segment.performance ? { performance: segment.performance } : {}),
                })
            }
            const preparedAssets = new Map<string, any>()
            if (assembleOnly || prepareOnly) {
                // Fetch metadata in batches instead of one or two DB calls per subtitle.
                const keys = Array.from(new Set(voiceSegments.map(segmentKey)))
                for (let offset = 0; offset < keys.length; offset += 100) {
                    const { data, error } = await supabaseAdmin.from('std_project_assets').select('*')
                        .eq('project_id', project.id).eq('asset_type', 'other')
                        .in('status', ['uploaded', 'assigned']).eq('metadata->>kind', 'vrew_segment_tts')
                        .in('metadata->>cache_key', keys.slice(offset, offset + 100))
                        .order('created_at', { ascending: false }).limit(1000)
                    if (error) throw error
                    for (const asset of data || []) {
                        if (asset.metadata?.storage_path && !preparedAssets.has(asset.metadata.cache_key)) {
                            preparedAssets.set(asset.metadata.cache_key, asset)
                        }
                    }
                }
            }
            const narrationIo: Parameters<typeof assembleStoredNarration>[1] = {
                resolve: async (segment, index, cacheOnly) => {
                    await assertChatTtsActive(body,auth.requester.email,project.id)
                    if (assembleOnly || prepareOnly) {
                        const asset = preparedAssets.get(segmentKey(segment))
                        if (asset) return { asset, cached: true }
                        // Older-model clips keep their original cache keys and recordings.
                        // Resolve those read-only instead of relabeling or regenerating them.
                    }
                    const result = await runTts({
                        ...body, text: segment.text, voice_id: segment.voiceId,
                        provider: isVoiceStudioVoice(segment.voiceId) ? 'voice_studio' : segment.voiceId.startsWith('google_') ? 'google_free' : 'elevenlabs',
                        direction: segment.direction, voice_segments: [], multi_voice: false,
                        performance: segment.performance,
                        mode: 'vrew_segment_preview', segment_index: index + (prepareOnly ? Math.max(0, Number(body.segment_offset) || 0) : 0), cache_only: cacheOnly,
                        force_claim: false, force_regenerate: false,
                    }, auth, project, false, undefined, true)
                    const payload = await result.json()
                    if (cacheOnly && result.status === 404 && payload.code === 'audio_not_cached') return null
                    if (!result.ok || !payload.success || !payload.asset) {
                        const subtitleNumber = index + (prepareOnly ? Math.max(0, Number(body.segment_offset) || 0) : 0) + 1
                        const failure = new Error(`자막 ${subtitleNumber}번: ${payload.error || '저장된 구간 음성을 준비하지 못했습니다.'}`)
                        Object.assign(failure, {
                            ttsProvider: payload.provider || (isVoiceStudioVoice(segment.voiceId) ? 'voice_studio' : segment.voiceId.startsWith('google_') ? 'google_free' : 'elevenlabs'),
                            ttsModelId: payload.model_id,
                        })
                        throw failure
                    }
                    return { asset: payload.asset, cached: Boolean(payload.cached) }
                },
                read: async (asset) => {
                    const m = asset.metadata || {}
                    if (m.gcs_path || m.storage_provider === 'gcs') {
                        try {
                            return await downloadGcsObject({bucket: m.gcs_bucket || m.storage_bucket, objectPath: m.gcs_path || m.storage_path})
                        } catch (error) {
                            if (m.storage_provider === 'gcs' && !m.supabase_path) throw error
                        }
                    }
                    if (asset.metadata?.storage_path) {
                        const { data, error } = await supabaseAdmin.storage.from(asset.metadata.storage_bucket || 'content-assets').download(asset.metadata.storage_path)
                        if (!error && data) {
                            return Buffer.from(await data.arrayBuffer())
                        }
                    }
                    if (asset.drive_file_id) {
                        try {
                            return await downloadStdDriveFile(asset.drive_file_id)
                        } catch (driveErr) {
                            console.warn('[assembleStoredNarration] legacy drive download failed, will regenerate:', driveErr)
                        }
                    }
                    throw new Error('저장된 음성 파일을 읽을 수 없습니다.')
                },
            }
            if (prepareOnly) {
                stage = 'prepare_segment_references'
                const prepared = await prepareStoredNarration(voiceSegments, narrationIo.resolve,
                    { generationConcurrency: shortsSelectedVideoScenes(project) !== null ? 1 : 4 })
                return NextResponse.json({ success: true, prepared: prepared.prepared,
                    segment_reuse: { reused: prepared.reused, generated: prepared.generated } })
            }
            const assembled = await assembleStoredNarration(voiceSegments, narrationIo, { allowGenerate: !assembleOnly,
                ...(body.spoken_gap_seconds===.17||shortsSelectedVideoScenes(project) !== null ? {spokenGapSeconds:.17} : {}),
                ...(body.production_run_id?{storyClock:storyNarrationClock(project)??shoppingNarrationClock(project)}:{}) })
            if('sceneTimingStarts' in assembled&&assembled.sceneTimingStarts)storyTiming={durationSeconds:assembled.durationSeconds!,sceneTimingStarts:assembled.sceneTimingStarts}
            audioBuffer = assembled.audioBuffer
            subtitleTimeline = assembled.timeline
            segmentReuse = { reused: assembled.reused, generated: assembled.generated }
        } else if (provider === 'google_free' || voiceId.startsWith('google_')) {
            stage = 'generate_google_free'
            const projectLang = String(
                body?.target_language
                || body?.language
                || project.language
                || project.project_payload?.target_language
                || project.project_payload?.language
                || 'ko'
            ).trim().toLowerCase()
            audioBuffer = await generateGoogleFreeMp3(text, projectLang)
        } else {
            const synthesisSegments = voiceSegments.length ? voiceSegments : isVoiceStudioVoice(voiceId) ? [{text, voiceId, direction:String(body?.direction || '')}] : []
            const needsElevenLabs = !synthesisSegments.length || synthesisSegments.some((segment: {voiceId:string}) => !isVoiceStudioVoice(segment.voiceId))
            stage = 'load_elevenlabs_key'
            const apiKeys = needsElevenLabs ? await getConfiguredElevenLabsKeys() : []
            if (needsElevenLabs && !apiKeys.length) {
                throw Object.assign(new Error('ElevenLabs API key is not configured'), { noAudioProduced: true })
            }
            const keySelection = needsElevenLabs ? await selectUsableElevenLabsKeys(apiKeys, largestChunkChars) : {usableKeys:[],usableSlots:[],inspections:[]}
            elevenLabsKeyInspections = keySelection.inspections
            ttsDebug.keyInspections = elevenLabsKeyInspections
            if (needsElevenLabs && !keySelection.usableKeys.length) {
                const totalRemaining = elevenLabsKeyInspections.reduce(
                    (sum, item) => sum + (Number.isFinite(item.remaining) ? Number(item.remaining) : 0),
                    0
                )
                if (elevenLabsKeyInspections.some(item => /payment_issue|payment_required|failed or incomplete payment/i.test(String(item.reason || '')))) {
                    throw Object.assign(new Error('ElevenLabs 결제가 실패했거나 완료되지 않아 음성을 생성하지 못했습니다. 등록된 API 키 계정의 청구서와 결제 상태를 확인해 주세요. (payment_issue)'), { noAudioProduced: true })
                }
                throw Object.assign(new Error(
                    `ElevenLabs 사용 가능한 키가 없습니다. 현재 대본은 ${text.length.toLocaleString('ko-KR')}자, ${chunkCount}개 청크이며 가장 긴 청크는 ${largestChunkChars.toLocaleString('ko-KR')}자입니다. 확인된 총 잔여 크레딧은 ${totalRemaining.toLocaleString('ko-KR')}자입니다.`
                ), { noAudioProduced: true })
            }

            stage = needsElevenLabs ? 'generate_elevenlabs' : 'generate_voice_studio'
            const generationResult = await generateElevenLabsMp3({
                apiKeys: keySelection.usableKeys.map((apiKey, index) => ({
                    apiKey,
                    keySlot: keySelection.usableSlots[index],
                    remaining: null,
                })),
                voiceId,
                modelId,
                text,
                voiceSegments: synthesisSegments,
                performance,
                language: ({ko:'ko-KR',en:'en-US',ja:'ja-JP',vi:'vi-VN',th:'th-TH'} as Record<string,string>)[String(project.language || 'ko')] || String(project.language || 'ko-KR'),
                speed: projectTtsSpeed,
                stability: body?.stability == null ? 0.7 : Number(body.stability),
                similarityBoost: body?.similarity_boost == null ? undefined : Number(body.similarity_boost),
                style: body?.style == null ? undefined : Number(body.style),
                multiVoice,
                voiceMap,
            })
            audioBuffer = generationResult.audioBuffer
            elevenLabsTrace = {
                keySlots: generationResult.keySlots,
                modelIds: generationResult.modelIds,
            }
            console.info('[STD TTS] ElevenLabs generation trace', {
                projectId: project.id,
                keySlots: elevenLabsTrace.keySlots,
                modelIds: elevenLabsTrace.modelIds,
                textLength: text.length,
                chunkCount,
                keyPreflight: elevenLabsKeyInspections,
            })
        }

        // v4 and Google free do not accept the synthesis speed parameter.
        // Stored segment audio is already processed, so never process an assembly twice.
        if ((!voiceSegments.length || segmentPreview) && projectTtsSpeed !== 1
            && (provider === 'google_free' || (provider === 'elevenlabs' && modelId === 'eleven_v4'))) {
            audioBuffer = await changeMp3Tempo(audioBuffer, projectTtsSpeed)
        }

        const now = new Date().toISOString()
        const safeProjectKey = String(project.topic_queue_id || project.id).replace(/[^a-zA-Z0-9_-]/g, '')
        const segmentHash = segmentPreview
            ? createHash('sha1').update(segmentCacheKey || text).digest('hex').slice(0, 12)
            : ''
        const fileName = segmentPreview
            ? `vrew_segment_${safeProjectKey}_${Number.isFinite(segmentIndex) ? String(segmentIndex + 1).padStart(4, '0') : '0000'}_${segmentHash}.mp3`
            : `std_tts_${safeProjectKey}_${Date.now()}.mp3`
        if (segmentPreview) {
            stage = 'persist_segment_audio'
            await assertChatTtsActive(body,auth.requester.email,project.id)
            const asset = await persistSegmentAudio(supabaseAdmin, {
                projectId: project.id, project, cacheKey: segmentCacheKey, identity: segmentIdentity,
                audioBuffer, fileName, segmentIndex, generatedBy: auth.requester.email,
            })
            await releaseOwnedTtsClaim(ownedSegmentClaim)
            const audioUrl = `/api/std/projects/${encodeURIComponent(project.id)}/assets/file?assetId=${encodeURIComponent(asset.id)}`
            return NextResponse.json({
                success: true, segment_preview: true, cached: false,
                persistence_pending: false, asset, file_name: fileName,
                cache_key: segmentCacheKey, audio_url: audioUrl,
                message: '자막 구간 음성을 저장했습니다.',
            })
        }
        stage = 'persist_narration_storage'
        const storagePath = `std/${project.id}/tts/${fileName}`
        const gcsMetadata = await persistTtsAudio(storagePath, audioBuffer)

        const { data: asset, error: assetError } = await supabaseAdmin.from('std_project_assets').insert({
            project_id: project.id, scene_id: null, scene_number: null, asset_type: 'audio',
            file_name: fileName, mime_type: 'audio/mpeg', file_size: audioBuffer.length,
            status: 'uploaded', uploaded_by: auth.requester.user.id,
            metadata: {
                ...gcsMetadata,
                sha256: fileContentHash(audioBuffer),
                content_identity: assetContentIdentity(project, { type: 'audio', timeline: subtitleTimeline || [], jobId: fileName }),
                provider, voice_id: voiceId, model_id: modelId, tts_speed: projectTtsSpeed,
                multi_voice: multiVoice, voice_map: voiceMap, voice_segments: voiceSegments,
                segment_reuse: segmentReuse,
                subtitle_timeline: subtitleTimeline,
                ...(subtitleTimeline?.length ? { audio_format: 'mp3-44100-mono-seekable-v1',
                    duration_seconds: subtitleTimeline[subtitleTimeline.length - 1].end } : {}),
                ...(storyTiming?{duration_seconds:storyTiming.durationSeconds,scene_timing_starts:storyTiming.sceneTimingStarts,story_clock_contract:'story_recorded_clock/v1'}:{}),
                text_length: text.length, chunk_count: chunkCount, generated_by: auth.requester.email,
                elevenlabs_key_slots: elevenLabsTrace?.keySlots || [],
                elevenlabs_model_ids: elevenLabsTrace?.modelIds || [],
            },
        }).select('*').single()
        if (assetError) throw assetError
        const latest = await supabaseAdmin.from('std_projects').select('updated_at').eq('id', project.id).single()
        if (latest.error) throw latest.error
        if (latest.data.updated_at !== project.updated_at) {
            await supabaseAdmin.from('std_project_assets').update({ status: 'replaced' }).eq('id', asset.id)
            throw new Error('음성 생성 중 프로젝트가 변경됐습니다. 생성된 음성은 보존했으며 현재 대본에 자동 연결하지 않았습니다.')
        }
        const audioUrl = `/api/std/projects/${encodeURIComponent(project.id)}/assets/file?assetId=${encodeURIComponent(asset.id)}`
        project.project_payload = preserveAudioAnchors(project.project_payload, project.project_payload)
        const savedSubtitles = project.project_payload?.subtitles || []
        const subtitleRows = savedSubtitles.length ? savedSubtitles : recordedManualShortsSubtitles(project, subtitleTimeline || []) || []
        const syncedSubtitles = applyRecordedSubtitleTiming(subtitleRows, subtitleTimeline || [])
        const nextState = {
            progress_payload: {
                ...completedScriptTtsProgress(project.progress_payload || {}, text, buildTtsText(project, scenes)),
                has_tts_audio: true, tts_generated_at: now, tts_asset_id: asset.id,
                ...(finalizeSubtitles ? { subtitles_completed: true, subtitle_tts_completed: true, subtitle_tts_completed_at: now,
                    ...(backgroundJobId ? { background_tts_job_id: backgroundJobId } : {}) } : {}),
                tts_drive_file_id: null, tts_file_name: fileName,
                voice_id: voiceId, tts_model_id: modelId, tts_speed: projectTtsSpeed, multi_voice: multiVoice,
                voice_map: voiceMap, voice_segments: voiceSegments,
            },
            project_payload: bindProjectContent(project, { ...(project.project_payload || {}), subtitle_source_audio_id: asset.id, subtitles: syncedSubtitles, audio_url: audioUrl, tts_url: audioUrl,
                voice_id: voiceId, tts_model_id: modelId, tts_speed: projectTtsSpeed, multi_voice: multiVoice,
                voice_map: voiceMap, voice_segments: voiceSegments }),
            updated_at: now,
        }
        await assertChatTtsActive(body,auth.requester.email,project.id)
        const { error: stateError } = body.production_run_id
            ? await supabaseAdmin.rpc('std_ai_chat_commit_narration',{p_run:body.production_run_id,p_revision:project.updated_at,p_asset:asset.id,p_payload:nextState.project_payload,p_progress:nextState.progress_payload})
            : await supabaseAdmin.from('std_projects').update(nextState).eq('id',project.id).eq('updated_at',project.updated_at).select('id').single()
        if (stateError) throw stateError
        // AE work is queued after voice finalization; no render/model call delays this response.
        try {
            const saved = await supabaseAdmin.from('std_projects').select('*').eq('id', project.id).single()
            const loaded = await loadStdProjectAssets(supabaseAdmin, project.id, '*')
            const previewScenes = scenes.length ? scenes : (await supabaseAdmin.from('std_project_scenes')
                .select('*').eq('project_id', project.id).order('scene_number')).data
            if (saved.data && loaded.data && previewScenes?.length) await ensureSyncedMouthPreview(saved.data, previewScenes, loaded.data)
        } catch (previewError: any) { console.warn('[STD TTS] synced preview preparation:', previewError.message) }
        // Retire old narration only after the replacement is durably saved.
        const { error: replaceError } = await supabaseAdmin.from('std_project_assets')
            .update({ status: 'replaced', updated_at: now }).eq('project_id', project.id)
            .eq('asset_type', 'audio').neq('id', asset.id).in('status', ['uploaded', 'assigned'])
        if (replaceError) throw replaceError


        try {
            stage = 'sync_legacy'
            await syncStdProjectToLegacy(project.id)
        } catch {}

        return NextResponse.json({
            success: true,
            asset,
            drive_file: null,
            segment_reuse: segmentReuse,
            audio_url: audioUrl,
            download_url: audioUrl,
            persisted_audio_url: audioUrl,
            web_view_link: '',
            elevenlabs_key_slots: elevenLabsTrace?.keySlots || [],
            elevenlabs_model_ids: elevenLabsTrace?.modelIds || [],
            message: multiVoice ? '등장인물 멀티 보이스 TTS 음성이 성공적으로 생성되었습니다!' : 'TTS 음성이 성공적으로 생성되었습니다!',
        })
    } catch (error: any) {
        // Only release when no paid audio could have been produced. A later
        // chunk failure, timeout, or persistence failure has an uncertain outcome.
        const singleSegmentRequest = ttsDebug.chunkCount <= 1 && !body?.multi_voice && !(Array.isArray(body?.voice_segments) && body.voice_segments.length)
        if (stage === 'load_elevenlabs_key' || (error?.noAudioProduced === true && (stage !== 'generate_elevenlabs' || singleSegmentRequest))) {
            await releaseOwnedTtsClaim(ownedSegmentClaim)
        }
        const failedProvider = String(error?.ttsProvider
            || (error?.name === 'VoiceStudioCloudError' ? 'voice_studio' : body?.provider || 'elevenlabs'))
        const failedModel = String(error?.ttsModelId
            || (failedProvider === 'voice_studio' ? 'gemini-2.5-flash-tts' : body?.model_id || DEFAULT_ELEVENLABS_MODEL_ID))
        console.error('[STD TTS] generation failed', {
            projectId: project.id,
            provider: failedProvider,
            modelId: failedModel,
            stage,
            textLength: ttsDebug.textLength,
            chunkCount: ttsDebug.chunkCount,
            keyPreflight: ttsDebug.keyInspections,
            error: error?.message || String(error),
        })
        await recordStdTtsFailure({
            requester: auth.requester,
            project,
            stage,
            error,
            provider: failedProvider,
            modelId: failedModel,
            textLength: ttsDebug.textLength,
            chunkCount: ttsDebug.chunkCount,
            keyInspections: ttsDebug.keyInspections,
        })
        return NextResponse.json(
            {
                success: false,
                error: error?.message || 'TTS generation failed',
                provider: failedProvider,
                model_id: failedModel,
                stage,
                text_length: ttsDebug.textLength,
                chunk_count: ttsDebug.chunkCount,
                elevenlabs_key_preflight: ttsDebug.keyInspections,
            },
            { status: 500 }
        )
    }
}
