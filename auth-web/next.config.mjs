
import dotenv from 'dotenv'
import { existsSync, readFileSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function loadEnvIfExists(envPath) {
    if (existsSync(envPath)) {
        const parsed = dotenv.parse(readFileSync(envPath))
        for (const [key, value] of Object.entries(parsed)) {
            if (!process.env[key]) {
                process.env[key] = value
            }
        }
    }
}

// Keep deployment/runtime env authoritative, then fill local gaps from
// auth-web/.env.local and finally the repository-root .env used by workers.
loadEnvIfExists(path.join(__dirname, '.env.local'))
loadEnvIfExists(path.join(__dirname, '..', '.env'))

const deploymentCommit = String(
    process.env.VERCEL_GIT_COMMIT_SHA
    || process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA
    || process.env.GITHUB_SHA
    || 'local'
).slice(0, 8)

/** @type {import('next').NextConfig} */
const nextConfig = {
    experimental: {
        serverComponentsExternalPackages: ['ffmpeg-static','playwright-core','@sparticuz/chromium'],
        outputFileTracingIncludes: {
            '/api/admin/costco': ['./node_modules/@sparticuz/chromium/bin/*','./node_modules/playwright-core/lib/**/*'],
            '/api/cron/costco': ['./node_modules/@sparticuz/chromium/bin/*','./node_modules/playwright-core/lib/**/*'],
            '/api/std/screen-review/produce': ['./node_modules/ffmpeg-static/ffmpeg','./node_modules/ffmpeg-static/ffmpeg.exe'],
            '/api/cron/web-series': ['./public/fonts/NotoSansJP-Bold.woff','./public/fonts/NotoSansKR-Bold.ttf','./node_modules/ffmpeg-static/ffmpeg','./node_modules/ffmpeg-static/ffmpeg.exe'],
            '/api/cron/daily-fortune': ['./assets/daily-fortune/*','./public/fonts/NotoSansKR-Bold.ttf','./node_modules/ffmpeg-static/ffmpeg'],
            '/api/std/daily-fortune/*': ['./assets/daily-fortune/*','./public/fonts/NotoSansKR-Bold.ttf','./node_modules/ffmpeg-static/ffmpeg'],
            '/api/std/daily-scripture/*': ['./public/fonts/NotoSansKR-Bold.ttf','./node_modules/ffmpeg-static/ffmpeg'],
            '/api/std/daily-english-fortune/*': ['./public/fonts/NotoSansKR-Bold.ttf','./node_modules/ffmpeg-static/ffmpeg'],
            '/api/cron/*': ['./public/fonts/NotoSansKR-Bold.ttf','./lib/travel-original.mp3'],
            '/api/std/ai-chat/*': ['./public/fonts/NotoSansKR-Bold.ttf','./lib/travel-original.mp3'],
            '/api/std/shopping-videos': ['./public/fonts/NotoSansKR-Bold.ttf','./lib/travel-original.mp3'],
            '/api/std/projects/*/*': ['./public/fonts/NotoSansKR-Bold.ttf'],
            '/api/std/projects/*/bubble-layout': ['./node_modules/ffmpeg-static/ffmpeg'],
            '/api/std/projects/*/scene-ae': [
                './node_modules/ffmpeg-static/ffmpeg',
                './public/fonts/effect-brush/NanumBrushScript-Regular.ttf',
                './public/fonts/BlackHanSans-Regular.ttf',
                './public/fonts/*.ttf', './public/fonts/*.otf', './public/fonts/*.woff',
            ],
            '/api/std/projects/*/scene-work': [
                './node_modules/ffmpeg-static/ffmpeg',
                './public/fonts/effect-brush/NanumBrushScript-Regular.ttf',
                './public/fonts/*.ttf', './public/fonts/*.otf', './public/fonts/*.woff',
            ],
            '/api/std/projects/*/scene-panels': ['./public/fonts/BlackHanSans-Regular.ttf'],
            '/api/std/projects/*/speaker-coordinates': ['./node_modules/ffmpeg-static/ffmpeg'],
            '/api/std/projects/*/tts/generate': ['./node_modules/ffmpeg-static/ffmpeg'],
        },
    },
    env: {
        NEXT_PUBLIC_BUILD_COMMIT: deploymentCommit,
    },
    eslint: {
        // 빌드 시 린트 에러를 무시합니다 (배포 테스트용)
        ignoreDuringBuilds: true,
    },
    async headers() {
        return [{source:'/oauth/authorize',headers:[
            {key:'Content-Security-Policy',value:"frame-ancestors 'none'"},
            {key:'X-Frame-Options',value:'DENY'},
            {key:'Referrer-Policy',value:'no-referrer'},
            {key:'Cache-Control',value:'private, no-store'}
        ]}]
    },
    async redirects() {
        return [
            {
                source: '/',
                destination: '/std',
                permanent: false,
            },
        ];
    },
};

export default nextConfig;
