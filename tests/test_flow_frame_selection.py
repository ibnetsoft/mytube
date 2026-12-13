from types import SimpleNamespace
from unittest.mock import Mock
import sys
import pytest
from scripts.flow_video_playwright import complete_frame_selection


class ClickTimedOut(Exception):pass


@pytest.fixture(autouse=True)
def timeout_type(monkeypatch):
    monkeypatch.setitem(sys.modules,'playwright.sync_api',SimpleNamespace(TimeoutError=ClickTimedOut))


def fixture(confirm_visible=True,picker_visible=False,click_error=True):
    heading=SimpleNamespace(is_visible=lambda:picker_visible,wait_for=Mock())
    confirm=SimpleNamespace(is_visible=lambda:confirm_visible,click=Mock(side_effect=ClickTimedOut() if click_error else None))
    thumbnail=SimpleNamespace(wait_for=Mock())
    attached=SimpleNamespace(wait_for=Mock(),get_by_role=lambda *a,**kw:thumbnail)
    def role(kind,name,exact):return heading if kind=='heading' else confirm if name=='프롬프트에 추가' else attached
    return SimpleNamespace(get_by_role=role),heading,confirm,thumbnail


def test_disappearing_confirmation_after_auto_attach_is_verified():
    page,heading,confirm,thumbnail=fixture()
    complete_frame_selection(page)
    confirm.click.assert_called_once_with(timeout=1500)
    heading.wait_for.assert_called_once_with(state='hidden',timeout=15000)
    thumbnail.wait_for.assert_called_once_with(state='visible',timeout=15000)


def test_timeout_with_still_open_picker_is_not_accepted():
    page,heading,confirm,thumbnail=fixture(picker_visible=True)
    with pytest.raises(ClickTimedOut):complete_frame_selection(page)
    thumbnail.wait_for.assert_not_called()


def test_existing_option_without_confirmation_requires_real_thumbnail():
    page,heading,confirm,thumbnail=fixture(confirm_visible=False)
    complete_frame_selection(page)
    confirm.click.assert_not_called();thumbnail.wait_for.assert_called_once()
