'use strict';
// Same source-bound catalog as the web submission form. No downloaded code runs.
(() => {
  const form=document.getElementById('new-form');if(!form)return;
  const panel=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent='쇼츠 생성';panel.append(legend);
  const grid=document.createElement('div');grid.className='form-grid';panel.append(grid);
  const control=(name,title,tag='select')=>{const label=document.createElement('label');label.textContent=title;const input=document.createElement(tag);input.name=name;label.append(input);grid.append(label);return input;};
  const option=(select,value,text)=>{const o=document.createElement('option');o.value=value;o.textContent=text;select.append(o);};
  const mode=control('output_mode','영상 형식');option(mode,'longform','롱폼 · 기존 설정');option(mode,'shorts','쇼츠 · 세로 9:16');
  const category=control('shorts_resource_category','쇼츠 생성 카테고리');option(category,'','기본 쇼츠 · 직접 설정');
  const seconds=control('target_seconds','목표 길이 (초)','input');seconds.type='number';seconds.min='10';seconds.max='180';seconds.step='1';seconds.value='60';seconds.required=true;
  const structure=control('shorts_structure','쇼츠 대본 구성');option(structure,'story_turn','이야기·반전');option(structure,'problem_solution','문제·해결');option(structure,'explain','핵심 설명');
  const help=document.createElement('p');help.className='muted';help.textContent='쇼츠 카테고리를 불러오는 중…';panel.append(help);form.prepend(panel);
  let categories=[];
  function update(){
    const enabled=mode.value==='shorts';category.disabled=seconds.disabled=structure.disabled=!enabled;
    const item=categories.find(row=>row.id===category.value);
    form.elements.duration.disabled=enabled;
    if(form.elements.chapter_minutes)form.elements.chapter_minutes.disabled=enabled;
    if(enabled && item){
      form.elements.production_mode.value='standard';form.elements.script_style.value='story';
      const styles=form.elements.image_style;
      if(![...styles.options].some(o=>o.value===item.image_style))option(styles,item.image_style,item.image_style==='3d'?'3D':item.image_style==='minimal'?'미니멀':'일러스트');
      styles.value=item.image_style;structure.value=item.structure;
    }
    help.textContent=enabled?(item?item.label+' · 1080×1920 · 대본·이미지·연출 지침에 적용합니다.':'세로 9:16 · 10~180초. 기본 쇼츠 또는 리소스 카테고리를 선택하세요.'):'기존 롱폼 설정을 사용합니다.';
    window.updateNewSettingSummary?.();
  }
  mode.addEventListener('change',update);category.addEventListener('change',update);update();
  window.shortsResourceSettings=()=>{
    if(mode.value!=='shorts')return {};
    const item=categories.find(row=>row.id===category.value),target=Number(seconds.value);
    return {output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'},shorts_production:{version:1,target_seconds:target,structure:structure.value},duration_minutes:Math.ceil(target/60),duration_seconds:target,
      ...(item?{shorts_resource:{version:1,category_id:item.id,source_sha256:item.source_sha256},image_style:item.image_style}: {})};
  };
  api('shorts-resources').then(data=>{categories=data.categories;for(const row of categories)option(category,row.id,row.label);update();}).catch(()=>{help.textContent='쇼츠 리소스 카테고리를 불러오지 못했습니다. 워커 연결을 확인하세요.';});
})();
