import {useState} from 'react'
import {categoryArt,categoryPreset,type VideoCategory} from '@/lib/videoCategories'
import styles from './VideoCatalog.module.css'

export default function VideoCatalog({items,choose,error,notice,pending,retry}:{pending:boolean;retry:()=>void;items:VideoCategory[];choose:(c:VideoCategory)=>void;error:string;notice:string}) {
    const [daily,setDaily]=useState(false)
    const scheduled=items.filter(c=>c.dailyEnabled)
    return <section className={styles.page} aria-label="영상 제작 카테고리">
        <div className={styles.crumb}>워크스페이스 <span>/</span> <b>새 영상</b></div>
        <div className={styles.body}>
            <header className={styles.header}><div><h1>새 영상 만들기</h1><p>제작할 카테고리를 선택하세요.</p></div>
                <div className={styles.filters} aria-label="제작 빈도">
                    <button aria-pressed={!daily||!!error} onClick={()=>setDaily(false)}>전체 {items.length}</button>
                    <button disabled={pending||!!error} aria-pressed={daily&&!error} onClick={()=>setDaily(true)}>
                        {pending?'예약 확인 중':error?'예약 확인 불가':'매일 자동 제작 '+scheduled.length}
                    </button>
                </div>
            </header>
            {error && <p className={styles.alert} role="alert">{error} <button onClick={retry}>다시 불러오기</button></p>}{notice && <p role="status">{notice}</p>}
            {daily && !pending && !error && scheduled.length===0 && <p role="status">매일 자동 제작이 켜진 카테고리가 없습니다.</p>}
            {(['longform','shorts'] as const).map(format=>{
                const group=(daily&&!error?scheduled:items).filter(c=>c.format===format)
                if(daily&&!group.length)return null
                const long=format==='longform'
                return <section key={format} aria-label={long?'롱폼':'쇼츠'}>
                    <div className={styles.heading}><h2>{long?'롱폼':'쇼츠'}</h2><span>{long?'16:9':'9:16'}</span><small>{group.length}개 카테고리</small></div>
                    <div className={styles.grid}>{group.map(category=>{
                        const preset=categoryPreset(category),image=categoryArt(category)
                        return <button className={styles.card} key={category.name} onClick={()=>choose(category)}>
                            <span className={styles.art}>{image?<img src={image} alt="" style={preset?.asset==='amazon'&&!category.image?{objectFit:'contain'}:undefined}/>:<span aria-hidden="true">{long?'16:9':'9:16'}</span>}
                                {category.dailyEnabled&&<small className={styles.daily}>매일 자동 제작</small>}</span>
                            <span className={styles.caption}><span><strong>{category.name}</strong>{preset?.summary&&<small>{preset.summary}</small>}</span><i aria-hidden="true">↗</i></span>
                        </button>
                    })}</div>
                </section>
            })}
        </div>
    </section>
}
