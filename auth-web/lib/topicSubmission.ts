import domesticStyle from './japaneseDomesticDramaStyle.json'
import { NONVERBAL_MODE } from './stdNonverbal'
import documentaryStyle from './japaneseHistoricalDocumentaryStyle.json'
import { shortsSubmissionSettings } from './stdShortsProduction'
import type { OutputFormat } from './stdOutputFormat'
import type { ShortsProduction } from './stdShortsProduction'
import { shoppingSelection, type ShoppingSelection } from './shoppingShorts'
import { normalizeShoppingAssets, resolveShoppingAssets, type ShoppingAssetSelection } from './shoppingAssetLibrary'
import { shortsResourceSelection, shortsResourceCategory, type ShortsResourceSelection } from './shortsResources'
export type TopicSubmission = {
    title: string; youtube_url: string; story: string; character_notes: string;
    requirements: string; category: string; duration_minutes: number;
    language: string; input_language: string; setting_country: string; era_region: string; image_style: string;
    script_style: string; production_mode: string; ae_scene_delivery: 'gcs'; transcript: string; historical_source_notes: string;
    character_images: { name: string; data: string }[];
    output_format?: OutputFormat; shorts_production?: ShortsProduction; duration_seconds?: number;
    shorts_resource?: ShortsResourceSelection;
    content_type?: 'shopping_shorts'; product_url?: string; product_details?: string; shopping_production?: ShoppingSelection; shopping_asset_selection?: ShoppingAssetSelection;
}

export function validateTopicSubmission(input: any): TopicSubmission {
    if (!input || typeof input !== 'object') throw new Error('입력 내용을 확인하세요.')
    const text = (key: string, max: number, required = false) => {
        if (input[key] != null && typeof input[key] !== 'string') throw new Error(`${key}: 문자열을 입력하세요.`)
        const value = (input[key] || '').trim()
        if ((required && !value) || value.length > max) throw new Error(`${key}: 필수 입력 및 최대 ${max}자를 확인하세요.`)
        return value
    }
    const youtube_url = text('youtube_url', 2048)
    if (youtube_url) {
        let valid = false
        try {
            const u = new URL(youtube_url)
            const parts = u.pathname.split('/').filter(Boolean)
            const id = u.hostname === 'youtu.be' && parts.length === 1 ? parts[0]
                : ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(u.hostname)
                    ? (u.pathname === '/watch' ? u.searchParams.get('v') : parts.length === 2 && ['shorts', 'embed', 'live'].includes(parts[0]) ? parts[1] : '') : ''
            valid = ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password && !u.port && /^[\w-]{11}$/.test(id || '')
        } catch { /* Invalid URL */ }
        if (!valid) throw new Error('올바른 YouTube 영상 URL을 입력하세요.')
    }
    const output = shortsSubmissionSettings(input)
    const shorts = output.output_format?.mode === 'shorts'
    const content_type = text('content_type', 40)
    if (content_type && content_type !== 'shopping_shorts') throw new Error('콘텐츠 유형을 확인하세요.')
    const shopping = content_type === 'shopping_shorts'
    const shorts_resource = shortsResourceSelection(input.shorts_resource)
    if (shorts_resource && (!shorts || shopping || input.production_mode !== 'standard')) throw new Error('리소스 카테고리는 일반 쇼츠·기존 영상 모드에서 선택하세요.')
    if (!shopping && input.shopping_production != null) throw new Error('쇼핑 영상 구성은 쇼핑 쇼츠에서 선택하세요.')
    const shopping_production = shopping ? shoppingSelection(input.shopping_production) : undefined
    if (!shopping && input.shopping_asset_selection != null) throw new Error('쇼핑 모델·템플릿은 쇼핑 쇼츠에서 선택하세요.')
    const shopping_asset_selection=shopping ? normalizeShoppingAssets(input.shopping_asset_selection) : undefined
    if (shopping && !shorts) throw new Error('쇼핑 쇼츠는 쇼츠 · 세로 9:16으로 등록하세요.')
    const product_url = text('product_url', 2048, shopping)
    if (product_url) {
        if (!shopping) throw new Error('상품 페이지 URL은 쇼핑 쇼츠에서 입력하세요.')
        try {
            const url = new URL(product_url)
            if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error()
        } catch { throw new Error('올바른 쇼핑몰 상품 페이지 URL을 입력하세요.') }
    }
    if (shopping_asset_selection) resolveShoppingAssets(shopping_asset_selection,null,product_url)
    const duration_minutes = shorts ? Math.ceil(output.duration_seconds! / 60) : Number(input.duration_minutes)
    if (!Number.isInteger(duration_minutes) || duration_minutes < 1 || duration_minutes > 60) throw new Error('분량은 1~60분입니다.')
    const input_language = input.input_language == null ? 'ko' : text('input_language', 2, true)
    if (!['ko', 'en', 'vi', 'th'].includes(input_language)) throw new Error('입력 언어를 확인하세요.')
    const language = text('language', 2, true)
    if (!['ko', 'en', 'ja', 'es'].includes(language)) throw new Error('대본 언어를 선택하세요.')
    const production_mode = text('production_mode', 20, true)
    if (!['standard', 'moving_comic', NONVERBAL_MODE].includes(production_mode)) throw new Error('제작 모드를 선택하세요.')
    const ae_scene_delivery = input.ae_scene_delivery == null ? 'gcs' : text('ae_scene_delivery', 5, true)
    if (ae_scene_delivery !== 'gcs') throw new Error('AE 씬 영상은 GCS로만 전달할 수 있습니다.')
    const images = input.character_images || []
    if (!Array.isArray(images) || images.length > 3) throw new Error('이미지는 최대 3장입니다.')
    const character_images = images.map((image: any) => {
        if (typeof image?.name !== 'string' || !image.name.trim() || image.name.length > 120 || typeof image?.data !== 'string') throw new Error('캐릭터 이미지 정보를 확인하세요.')
        const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image.data)
        if (!match || image.data.length > 700000) throw new Error('이미지는 PNG/JPEG/WebP, 장당 500KB 이하로 등록하세요.')
        const bytes = Buffer.from(match[2], 'base64')
        const signature = match[1] === 'png' ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
            : match[1] === 'jpeg' ? bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
                : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
        if (!signature || bytes.length > 512000) throw new Error('이미지 형식 또는 크기가 올바르지 않습니다.')
        return { name: image.name.trim(), data: image.data }
    })
    const image_style = shorts_resource ? shortsResourceCategory(shorts_resource).image_style : text('image_style', 80, true)
    const nonverbal = production_mode === NONVERBAL_MODE
    if (nonverbal && duration_minutes > 10) throw new Error('논버벌 유아 애니메이션은 1~10분입니다.')
    if (nonverbal && ['jp_domestic_watercolor', 'sumi_e_ukiyo_e', 'jidaigeki_cel', 'realistic', 'cinematic', '3d'].includes(image_style)) throw new Error('논버벌 관절 애니메이션은 2D 애니메이션·일러스트 스타일을 선택하세요.')
    const documentary = image_style === documentaryStyle.image_style
    const domestic = image_style === domesticStyle.image_style
    const folktale = image_style === 'jidaigeki_cel'
    return { title: text('title', 200, true), youtube_url, story: text('story', 2500, !(domestic && youtube_url)) || '입력한 한국 영상의 사건 흐름을 일본 현지 사정에 맞게 각색',
        character_notes: text('character_notes', 1500), requirements: text('requirements', 1000),
        category: domestic ? domesticStyle.category : text('category', 80, true), duration_minutes: documentary && !shorts ? 30 : duration_minutes, language: domestic || documentary || folktale ? 'ja' : language, input_language, production_mode: domestic || documentary ? 'standard' : production_mode, ae_scene_delivery,
        script_style: nonverbal ? NONVERBAL_MODE : domestic ? domesticStyle.key : documentary ? documentaryStyle.key : 'story',
        setting_country: domestic || documentary || folktale ? '일본' : text('setting_country', 80, true), era_region: domestic ? '현대 일본 · 도쿄 근교 주거지역' : documentary && ['', '현대', '현대 지방 소도시'].includes(text('era_region', 120)) ? '주제 인물의 실제 생존 시대·지역' : text('era_region', 120, true),
        historical_source_notes: documentary ? text('historical_source_notes', 12000) : '',
        image_style, transcript: text('transcript', 40000), character_images, ...output,
        ...(shorts_resource ? { shorts_resource } : {}),
        ...(shopping ? { content_type: 'shopping_shorts' as const, product_url, product_details:text('product_details',12000), shopping_production, ...(shopping_asset_selection ? {shopping_asset_selection} : {}) } : {}) }
}
