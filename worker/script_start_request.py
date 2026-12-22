"""Validated settings shared by the local console and cloud chat."""
from pydantic import BaseModel, Field, model_validator
from typing import Literal

class StartRequest(BaseModel):
    mode: str
    settings_confirmed: bool = False
    manual_stages: bool = Field(default=False, strict=True)
    kind: str = 'topic'
    source_id: str = Field(default='', max_length=64)
    title: str = Field(default='', max_length=200)
    category: str = Field(default='', max_length=80)
    category_id: str = Field(default='', max_length=16)
    duration_minutes: int = Field(default=15, ge=1, le=360)
    duration_seconds: int | None = Field(default=None, ge=1, le=3600)
    output_format: dict | None = None
    shorts_production: dict | None = None
    shorts_resource: dict | None = None
    language: Literal['ko', 'en', 'ja', 'es'] = 'ko'
    setting_country: str = Field(default='', max_length=80)
    era_region: str = Field(default='현대 지방 소도시', max_length=120)
    image_style: str = Field(default='실사', max_length=80)
    script_style: Literal['story', 'story_animation_2d', 'japanese_historical_documentary', 'japanese_domestic_drama', 'nonverbal_preschool'] = 'story'
    production_mode: Literal['standard', 'moving_comic', 'nonverbal_preschool', 'flow_all_scenes'] = 'standard'
    direction_profile: Literal['auto', 'standard', 'japanese_folktale', 'vertical_webtoon_speed'] = 'auto'
    parallax_mode: Literal['selective', 'all_scenes'] = 'selective'
    image_layer_mode: Literal['hybrid', 'full_psd'] = 'hybrid'
    generation_defaults_profile: Literal['efficient_v1'] | None = None
    generate_publish_package: bool | None = Field(default=None, strict=True)
    reuse_check_policy: Literal['compatible_first_v2', 'compatible_first_v3'] | None = None
    concentrated_scene_effects: bool = False
    character_state_count: Literal[0, 2, 3] = 0
    character_state_scene_start: int | None = Field(default=None, ge=1, le=999)
    character_state_scene_end: int | None = Field(default=None, ge=1, le=999)
    image_layer_scene_start: int | None = Field(default=None, ge=1, le=999)
    image_layer_scene_end: int | None = Field(default=None, ge=1, le=999)
    required_video_scene_count: int = Field(default=18, ge=0, le=999)
    ae_scene_delivery: Literal['local', 'gcs'] = 'local'
    generate_bgm_prompt: bool = Field(default=False, strict=True)
    notes: str = Field(default='', max_length=4000)
    youtube_url: str = Field(default='', max_length=2048)
    web_topic_id: str = Field(default='', max_length=36)
    web_brief: dict = Field(default_factory=dict)
    historical_sources: list[dict] | None = Field(default=None, max_length=12)
    source_ids: list[str] = Field(default_factory=list, max_length=256)
    grounded_type: Literal['sermon', 'education'] = 'sermon'
    audience: str = Field(default='시니어 성도', max_length=200)
    perspective: str = Field(default='', max_length=500)
    passage: str = Field(default='', max_length=200)
    chapter_minutes: int = Field(default=15, ge=5, le=20)
    sermon_voice_id: str = Field(default='', max_length=100, pattern=r'^[A-Za-z0-9_-]*$')
    sermon_voice_speed: float = Field(default=1., ge=.85, le=1.15)

    @model_validator(mode='after')
    def validate_image_layer_scene_range(self):
        from worker.shorts_resources import selected, selection
        resource = selected(self.model_dump())
        if resource:
            self.shorts_resource = selection(self.model_dump())
            self.image_style = resource['image_style']
        from worker.shorts_production import is_shorts, profile
        if is_shorts(self.model_dump()):
            selected = profile(self.model_dump())
            self.duration_seconds = selected['target_seconds']
            self.duration_minutes = (self.duration_seconds + 59) // 60
            self.manual_stages = self.production_mode != 'nonverbal_preschool'
        elif self.duration_seconds is not None and self.duration_seconds < 60:
            raise ValueError('일반 제작의 초 단위 길이는 60초 이상입니다.')
        if self.manual_stages and (self.mode != 'new' or self.production_mode == 'nonverbal_preschool'):
            raise ValueError('단계별 진행은 신규 대본 작업에서 사용하세요. 논버벌 전용 작업은 기존 흐름을 유지합니다.')
        if self.production_mode == 'flow_all_scenes':
            if self.mode != 'new' or self.script_style in ('nonverbal_preschool', 'story_animation_2d'):
                raise ValueError('전체 씬 Flow는 신규 이야기·다큐 제작에서 선택하세요.')
            self.manual_stages = True
            self.parallax_mode = 'selective'
            self.image_layer_mode = 'hybrid'
            self.required_video_scene_count = 0  # Derived from the final scene list.
            self.concentrated_scene_effects = False
            self.character_state_count = 0
            self.character_state_scene_start = self.character_state_scene_end = None
            self.image_layer_scene_start = self.image_layer_scene_end = None
        if self.character_state_count and (self.mode != 'new' or self.production_mode != 'standard'):
            raise ValueError('장면 상태 레이어는 신규 기본 영상 작업에서 선택하세요.')
        if self.character_state_count:
            if self.character_state_scene_start is None or self.character_state_scene_end is None:
                raise ValueError('장면 상태 레이어를 적용할 시작 씬과 종료 씬을 입력하세요.')
            if self.character_state_scene_start > self.character_state_scene_end:
                raise ValueError('장면 상태 레이어의 시작 씬은 종료 씬보다 클 수 없습니다.')
            self.image_layer_mode = 'full_psd'
        long_sermon = self.mode == 'grounded' and self.grounded_type == 'sermon'
        from worker.story_chapters import applies as long_story
        if not long_sermon and ((self.duration_minutes > 60 and not long_story(self.model_dump())) or len(self.source_ids) > 12):
            raise ValueError('일반 모드는 최대 60분입니다. 일본어·이야기·기존 영상 신규 생성은 장별 야담으로 최대 180분까지 가능합니다.')
        if long_story(self.model_dump()) and (self.duration_seconds is not None or self.youtube_url):
            raise ValueError('장편 야담은 분 단위 목표와 직접 입력한 이야기로 제작하세요. 원본 영상 길이 지정과 함께 사용할 수 없습니다.')
        if long_story(self.model_dump()) and self.chapter_minutes < 15:
            raise ValueError('장편 야담은 장별 목표를 15~20분으로 설정하세요.')
        if self.production_mode == 'nonverbal_preschool':
            if self.duration_minutes > 10 or (self.duration_seconds and self.duration_seconds > 600):
                raise ValueError('논버벌 유아 애니메이션은 1~10분으로 설정하세요.')
            self.script_style = 'nonverbal_preschool'
            self.required_video_scene_count = 0
            self.image_layer_mode = 'full_psd'
        if self.parallax_mode == 'all_scenes':
            if self.production_mode != 'standard':raise ValueError('전체 패럴럭스는 기본 제작 모드에서 선택하세요.')
            self.required_video_scene_count=0
            self.image_layer_mode='full_psd'
            self.image_layer_scene_start=None
            self.image_layer_scene_end=None
        start, end = self.image_layer_scene_start, self.image_layer_scene_end
        if self.concentrated_scene_effects and self.production_mode == 'standard':
            if self.parallax_mode == 'all_scenes' or self.image_layer_mode == 'full_psd':
                raise ValueError('효과 집중 범위는 선택 패럴럭스와 하이브리드 레이어 모드에서 사용하세요.')
            if start is None or end is None or start <= self.required_video_scene_count:
                raise ValueError('효과 시작·종료 씬을 입력하고 시작 씬은 영상 구간 다음으로 지정하세요.')
        if (start is None) != (end is None):
            raise ValueError('레이어 생성 시작 씬과 종료 씬을 함께 입력하세요.')
        if start is not None and start > end:
            raise ValueError('레이어 생성 시작 씬은 종료 씬보다 클 수 없습니다.')
        return self

