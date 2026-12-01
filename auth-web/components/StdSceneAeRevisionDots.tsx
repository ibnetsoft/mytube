import type { SupportedLocale } from '@/lib/i18n'
import { sceneEffectUi } from '@/lib/stdSceneEffectUi'

export default function StdSceneAeRevisionDots({ count, locale }: { count?: number; locale?: SupportedLocale }) {
    if (!count) return null
    const label = sceneEffectUi(locale, 'AE 반영 {count}회', { count })
    return <span className="ml-1 inline-flex max-w-full flex-wrap items-center gap-0.5 align-middle"
        data-ae-revisions={count} title={label} role="img" aria-label={label}>
        {Array.from({ length: count }, (_, i) => <span key={i} className="size-1.5 shrink-0 rounded-full bg-lime-300" />)}
    </span>
}
