import sys
from types import SimpleNamespace
from unittest.mock import Mock
import pytest
from worker.flow_native_ui import activate


class MissingPattern(Exception):
    pass


class Control:
    def __init__(self,invoke=None,select=None):
        self.invoke=invoke;self.select=select;self.click_input=Mock()

    @property
    def iface_invoke(self):
        if self.invoke is None:raise MissingPattern()
        return SimpleNamespace(Invoke=self.invoke)

    @property
    def iface_selection_item(self):
        if self.select is None:raise MissingPattern()
        return SimpleNamespace(Select=self.select)


@pytest.fixture(autouse=True)
def patterns(monkeypatch):
    monkeypatch.setitem(sys.modules,'pywinauto.uia_defines',SimpleNamespace(NoPatternInterfaceError=MissingPattern))


def test_invoke_does_not_need_cursor():
    invoke=Mock();select=Mock();control=Control(invoke,select)
    activate(control)
    invoke.assert_called_once_with();select.assert_not_called();control.click_input.assert_not_called()


def test_selection_pattern_is_used_when_invoke_is_absent():
    select=Mock();control=Control(select=select)
    activate(control)
    select.assert_called_once_with();control.click_input.assert_not_called()


def test_cursor_fallback_only_when_both_patterns_are_absent():
    control=Control();activate(control)
    control.click_input.assert_called_once_with()


def test_ambiguous_action_failure_never_retries_or_clicks_again():
    invoke=Mock(side_effect=RuntimeError('unknown submission outcome'));select=Mock();control=Control(invoke,select)
    with pytest.raises(RuntimeError,match='unknown submission'):activate(control)
    invoke.assert_called_once_with();select.assert_not_called();control.click_input.assert_not_called()


def test_expandable_product_selector_uses_public_expand_pattern():
    expand=Mock();control=Control();control.iface_expand_collapse=SimpleNamespace(Expand=expand)
    activate(control)
    expand.assert_called_once_with();control.click_input.assert_not_called()


def test_legacy_clickable_image_uses_its_actual_default_action():
    action=Mock();control=Control();control.iface_legacy_iaccessible=SimpleNamespace(CurrentDefaultAction='click',DoDefaultAction=action)
    activate(control)
    action.assert_called_once_with();control.click_input.assert_not_called()
