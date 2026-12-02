/** Effect lettering presets shared by the artwork preview and frozen AE plan. */
export const EFFECT_TEXT_STYLES = [
    { id:'brush_glow', label:'붓획·발광', color:'#aa111f', example:'검기·기운' },
    { id:'ink', label:'굵은 먹 글자', color:'#1f171d', example:'무게감 있는 효과음' },
    { id:'speed', label:'질주·속도선', color:'#fbf4db', example:'휙·슈욱' },
    { id:'impact', label:'충격·파편', color:'#ffb423', example:'콰앙·쿵' },
    { id:'metal', label:'금속·검광', color:'#a3cbef', example:'챙·카앙' },
    { id:'aura', label:'기운·오라', color:'#4cffab', example:'우웅·파앗' },
    { id:'echo', label:'잔향·속삭임', color:'#c7b6ff', example:'사르륵·스윽' },
] as const

export type EffectTextPreset = typeof EFFECT_TEXT_STYLES[number]['id']
export type EffectBrushPaths = [number,number][][]
type Point = [number,number]

export type EffectTextOutline = { enabled: boolean; color: string; width: number }
export type EffectTextGradient = { endColor: string; direction: 'horizontal' | 'vertical' | 'diagonal' }
export type EffectTextAppearance = { fillMode?: 'solid'; outline?: EffectTextOutline; gradient?: EffectTextGradient }

export type EffectPaint = {
    /** Omitted paths draw the primary glyph outlines. */
    paths?: EffectBrushPaths
    fill?: string; stroke?: string; width?: number; opacity?: number; blur?: number; offset?: Point
    role?: 'glyph-fill' | 'glyph-outline' | 'caption-background'
    gradient?: { endColor: string; start: Point; end: Point }
}

export const effectTextStyle = (id: string) => EFFECT_TEXT_STYLES.find(style => style.id===id)
export const usesHorizontalOutline = (preset: EffectTextPreset) => ['speed','impact','metal','echo'].includes(preset)

const p = (x:number,y:number): Point => [x,y]
const round = (n: number) => Math.round(n*100)/100
const mix = (hex: string, target: string, amount: number) => '#' + [1,3,5].map(start => {
    const component=(value:string)=>parseInt(value.slice(start,start+2),16)
    return Math.round(component(hex)*(1-amount)+component(target)*amount).toString(16).padStart(2,'0')
}).join('')
const transform = (paths:EffectBrushPaths, sx:number, sy:number, shear=0):EffectBrushPaths =>
    paths.map(outline=>outline.map(([x,y])=>p(round(x*sx+y*shear),round(y*sy))))

function bounds(geometry:EffectBrushPaths) {
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
    for(const contour of geometry)for(const [x,y] of contour){
        x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y)
    }
    return { x0,x1,y0,y1 }
}

export function defaultEffectOutline(preset: EffectTextPreset, color: string): EffectTextOutline {
    const light=mix(color,'#ffffff',.77), dark=mix(color,'#12101c',.82)
    const styles:Record<EffectTextPreset,[string,number]> = {
        brush_glow:['#fff4ed',6], ink:['#181219',12], speed:[dark,7], impact:[light,8],
        metal:[light,10], aura:[light,5], echo:[dark,4],
    }
    return {enabled:true,color:styles[preset][0],width:styles[preset][1]}
}

function star(x:number,y:number, width:number,height:number): Point[] {
    return [p(x-width,y),p(x-width*.12,y-height*.13),p(x,y-height),p(x+width*.12,y-height*.13),
        p(x+width,y),p(x+width*.12,y+height*.13),p(x,y+height),p(x-width*.12,y+height*.13)]
}

function clipY(contour: Point[], line: number, above: boolean) {
    const out: Point[] = []
    let previous=contour[contour.length-1]
    for(const current of contour){
        const prevInside=above?previous[1]>=line:previous[1]<=line
        const nowInside=above?current[1]>=line:current[1]<=line
        if(prevInside!==nowInside)out.push(p(round(previous[0]+(current[0]-previous[0])*(line-previous[1])/(current[1]-previous[1])),line))
        if(nowInside)out.push(current)
        previous=current
    }
    return out
}

export function effectPaint(preset: EffectTextPreset, color: string, original: EffectBrushPaths,
    motion: 'left'|'right'|'up'|'down'|'still', appearance?: EffectTextAppearance): { geometry: EffectBrushPaths; layers: EffectPaint[] } | null {
    const custom = appearance?.outline !== undefined || appearance?.gradient !== undefined || appearance?.fillMode === 'solid'
    const customFill = appearance?.gradient !== undefined || appearance?.fillMode === 'solid'
    if (!original.length || (!custom && (preset==='brush_glow' || preset==='ink'))) return null
    const dark=mix(color,'#12101c',.82), light=mix(color,'#ffffff',.77)
    // These changes affect the outline itself, so the looks differ even when
    // the editor supplies the same color for each of them.
    const geometry = preset==='speed'?transform(original,1.18,.66,-.31):
        preset==='impact'?transform(original,1.17,1.08,-.10):
        preset==='metal'?transform(original,1.08,.88,-.11):
        preset==='echo'?transform(original,1,.84,.09):original
    const {x0,x1,y0,y1}=bounds(geometry)
    const height=y1-y0, width=x1-x0
    const layers: EffectPaint[]=[]
    function glyph(face: EffectPaint) {
        if(!custom){layers.push(face);return}
        const outline = appearance?.outline || defaultEffectOutline(preset,color)
        const opacity = customFill ? undefined : face.opacity
        if (outline.enabled) layers.push({role:'glyph-outline',stroke:outline.color,width:outline.width,...(opacity !== undefined && {opacity})})
        const gradient = appearance?.gradient
        const ink:EffectPaint = {role:'glyph-fill',fill:customFill ? color : face.fill, ...(opacity !== undefined && {opacity})}
        if(gradient){
            const middleX=(x0+x1)/2, middleY=(y0+y1)/2
            ink.gradient={endColor:gradient.endColor,
                start:[gradient.direction==='vertical'?middleX:x0,gradient.direction==='horizontal'?middleY:y0],
                end:[gradient.direction==='vertical'?middleX:x1,gradient.direction==='horizontal'?middleY:y1]}
        }
        layers.push(ink)
    }
    if (preset==='ink' || preset==='brush_glow') {
        if(preset==='brush_glow'){
            const halo=customFill?color:'#ff1a2b'
            layers.push({fill:halo,stroke:halo,width:22,opacity:.88,blur:16})
        }
        glyph({fill:color})
    } else if(preset==='speed'){
        const theta=motion==='left'?Math.PI:motion==='up'?-Math.PI/2:motion==='down'?Math.PI/2:0
        const rotate=(x:number,y:number):Point=>p(round(x*Math.cos(theta)-y*Math.sin(theta)),round(x*Math.sin(theta)+y*Math.cos(theta)))
        const trails=[[-.33,145],[-.08,230],[.26,174]].map(([shift,length],i)=>{
            const y=shift*Math.max(110,height), span=14+i*3
            return [rotate(-width*.23-length,y),rotate(-width*.14,y-span),rotate(-width*.21,y+span*.58)]
        })
        layers.push({paths:trails,fill:color,stroke:dark,width:4,opacity:.72},
            {fill:dark,stroke:dark,width:14,offset:[-11,12],opacity:.85})
        glyph({fill:color,stroke:dark,width:7})
    }else if(preset==='impact'){
        const back=Array.from({length:24},(_,i)=>{
            const angle=2*Math.PI*i/24, r=i%2 ? .72 : .98+(i%3)*.11
            return p(round(Math.cos(angle)*(width/2+100)*r),round(Math.sin(angle)*(height/2+108)*r))
        })
        const shards=[
            [p(x0-120,-15),p(x0-70,-33),p(x0-80,-2)],
            [p(x1+62,y0-41),p(x1+107,y0-79),p(x1+112,y0-49)],
            [p(x1+90,y1+16),p(x1+133,y1+36),p(x1+76,y1+42)],
            [p(x0-60,y1+30),p(x0-101,y1+61),p(x0-72,y1+62)],
        ]
        layers.push({paths:[back],fill:dark,stroke:color,width:9,opacity:.84},
            {paths:shards,fill:light,stroke:dark,width:4},
            {fill:dark,stroke:dark,width:21,offset:[8,15]})
        glyph({fill:color,stroke:light,width:8})
    }else if(preset==='metal'){
        layers.push({fill:dark,stroke:dark,width:20,offset:[10,13]})
        glyph({fill:color,stroke:light,width:10})
        const cuts=[0,.20,.44,.48,.68,1]
        const palette=[mix(color,'#ffffff',.94),mix(color,'#ffffff',.48),light,mix(color,'#101c31',.48),color]
        for(let i=0;!customFill && i<palette.length;i++){
            const low=round(y0+height*cuts[i]-.1), high=round(y0+height*cuts[i+1]+.1)
            const paths=geometry.map(contour=>clipY(clipY(contour,low,true),high,false)).filter(polygon=>polygon.length>2)
            if(paths.length)layers.push({paths,fill:palette[i]})
        }
        layers.push({paths:[star(x1-10,y0+16,55,44),star(x0+28,y1-13,28,23)],fill:'#fffbef',stroke:light,width:3})
    }else if(preset==='aura'){
        const sparks=Array.from({length:9},(_,i)=>{
            const angle=(i*133+12)*Math.PI/180
            const x=Math.cos(angle)*(width/2+65+(i%3)*20), y=Math.sin(angle)*(height/2+53+(i%3)*17)
            return star(round(x),round(y),8+i%4*3,13+i%3*5)
        })
        layers.push({stroke:color,width:35,blur:25,opacity:.87},
            {stroke:light,width:13,blur:8,opacity:.74},
            {paths:sparks,fill:light,stroke:color,width:3,opacity:.91})
        glyph({fill:dark,stroke:light,width:5})
    }else{
        layers.push({stroke:color,width:7,offset:[-47,27],opacity:.24},
            {stroke:color,width:7,offset:[-25,14],opacity:.46},
            {stroke:color,width:8,blur:12,opacity:.58})
        glyph({fill:light,stroke:dark,width:4,opacity:.88})
    }
    return {geometry,layers}
}
