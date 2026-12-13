"""Public UI fixtures for the observed model-specific settings, no paid requests."""
import pytest
from scripts.flow_video_playwright import configure


@pytest.mark.parametrize('initial,requested,seconds',[
    ('Veo 3.1 - Lite','Omni 1.2 Flash',5),
    ('Omni 1.2 Flash','Veo 3.1 - Lite',8),
    ('Veo 3.1 - Lite','Veo 3.1 - Lite',8),
])
def test_models_with_fixed_and_adjustable_controls_can_switch(initial,requested,seconds):
    from playwright.sync_api import sync_playwright
    html='''<button aria-label="설정 트리거" id="trigger" onclick="panel.hidden=false"></button>
    <section id="panel" hidden>
      <button aria-label="모델 제품군 선택" id="model" onclick="menu.hidden=false"></button>
      <div id="menu" role="menu" hidden>
        <button role="menuitem" onclick="selectModel('Omni 1.2 Flash')">Omni 1.2 Flash</button>
        <button role="menuitem" onclick="selectModel('Veo 3.1 - Lite')">Veo 3.1 - Lite</button>
      </div>
      <div id="common"></div><div id="variable"></div>
    </section><script>
      let current=INITIAL,seconds=3;
      function radio(name){return '<button role="radio" aria-label="'+name+'" aria-checked="false" onclick="this.ariaChecked=String(true)">'+name+'</button>'}
      function update(){trigger.textContent='동영상 · 720p · '+seconds+'초 x1'}
      function selectModel(name){current=name;model.textContent=name;menu.hidden=true;
        seconds=name==='Veo 3.1 - Lite'?8:3;
        variable.innerHTML=name==='Veo 3.1 - Lite'?'':radio('720p')+'<input type="range" aria-label="길이" min="3" max="15" value="3" oninput="seconds=Number(this.value);update()">';update();}
      common.innerHTML=['동영상','프레임','16:9','x1'].map(radio).join('');selectModel(current);
    </script>'''.replace('INITIAL',repr(initial))
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        try:
            page=browser.new_page();page.set_content(html)
            configure(page,{'model':requested,'seconds':seconds})
            assert page.get_by_role('button',name='모델 제품군 선택',exact=True).inner_text()==requested
            assert f'{seconds}초' in page.get_by_role('button',name='설정 트리거',exact=True).inner_text()
            assert page.get_by_role('slider',name='길이',exact=True).count()==(0 if requested=='Veo 3.1 - Lite' else 1)
        finally:browser.close()


def test_unsupported_fixed_model_duration_rejects_before_touching_page():
    with pytest.raises(ValueError,match='fixed8second'):
        configure(None,{'model':'Veo 3.1 - Lite','seconds':5})
