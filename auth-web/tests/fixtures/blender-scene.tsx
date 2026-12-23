import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import StdBlenderSceneGeneration from '../../components/StdBlenderSceneGeneration'
function Fixture(){const [applied,setApplied]=useState(0);return <main style={{maxWidth:900,margin:'24px auto',fontFamily:'sans-serif',background:'#141b25',color:'white',padding:24}}><h1>Blender scene integration</h1><StdBlenderSceneGeneration projectId="fixture" scenes={[{id:'scene',scene_number:1,scene_title:'점화와 이륙',scene_text:'로켓이 점화됩니다. 발사대를 떠나 하늘로 솟아오릅니다.'},{id:'next',scene_number:2,scene_title:'궤도 진입'}]} headers={{Authorization:'Bearer fixture-only'}} onSceneReady={()=>setApplied(v=>v+1)}/><p data-testid="applied">applied={applied}</p></main>}
createRoot(document.getElementById('root')!).render(<Fixture/> )
