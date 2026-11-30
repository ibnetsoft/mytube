import { Fragment, useId } from 'react'
import type { effectTextDesign, EffectBrushPaths } from '@/lib/stdEffectText'

type Design = ReturnType<typeof effectTextDesign>
const svgPath = (paths: EffectBrushPaths) => paths.map(points => 'M' + points.map(p => p.join(' ')).join('L') + 'Z').join(' ')

export default function TypographyMarks({ design }: { design: Design }) {
    const id = useId()
    if (design.paint) return <>{design.paint.map((paint, i) => {
        const gradient = paint.gradient
        const gradientId = id + '-gradient-' + i
        return <Fragment key={i}>
            {gradient && <defs><linearGradient id={gradientId} gradientUnits="userSpaceOnUse"
                x1={gradient.start[0]} y1={gradient.start[1]} x2={gradient.end[0]} y2={gradient.end[1]}>
                <stop offset="0" stopColor={paint.fill} /><stop offset="1" stopColor={gradient.endColor} />
            </linearGradient></defs>}
            <path d={svgPath(paint.paths || design.paths)} fill={gradient ? 'url(#' + gradientId + ')' : paint.fill || 'none'} fillRule="evenodd"
                stroke={paint.stroke} strokeWidth={paint.width} strokeLinejoin="round" opacity={paint.opacity ?? 1}
                transform={paint.offset ? 'translate(' + paint.offset.join(' ') + ')' : undefined}
                style={paint.blur ? { filter: 'blur(' + paint.blur + 'px)' } : undefined} />
        </Fragment>
    })}</>
    const glow = design.preset === 'brush_glow'
    return design.vector ? <path d={svgPath(design.paths)} fill={design.color} fillRule="evenodd" stroke="#fff4ed" strokeWidth="6"
        strokeLinejoin="round" style={{ filter: 'drop-shadow(0px 0px 12px #ff3a41) drop-shadow(0px 0px 22px #ff152b)' }} />
        : <text textAnchor="middle" dominantBaseline="central" fill={design.color} stroke={glow ? '#fff4ed' : '#181219'}
            strokeWidth={glow ? 8 : 12} strokeLinejoin="round" paintOrder="stroke"
            fontFamily="Black Han Sans, Malgun Gothic, sans-serif" fontWeight={800}
            fontSize={Math.min(235,560/Math.max(2,design.text.length))}>{design.text}</text>
}
