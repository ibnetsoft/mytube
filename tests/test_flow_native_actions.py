import sys
from types import SimpleNamespace
from unittest.mock import Mock
import pytest
from worker.flow_native_ui import activate,ChromeFlow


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


def test_transient_unknown_uia_control_is_only_a_missing_observation():
    ui=object.__new__(ChromeFlow)
    element=SimpleNamespace(element_info=SimpleNamespace(name='completed',control_type='Image'),is_visible=lambda:True)
    document=SimpleNamespace(descendants=Mock(side_effect=[KeyError(None),[element]]))
    ui.document=lambda:document
    assert ui.matches('completed','Image')==[]
    assert ui.matches('completed','Image')==[element]
    document.descendants.side_effect=KeyError('unexpected')
    with pytest.raises(KeyError):ui.elements()


def test_selection_pattern_is_used_when_invoke_is_absent():
    select=Mock();control=Control(select=select)
    activate(control)
    select.assert_called_once_with();control.click_input.assert_not_called()


def test_missing_patterns_never_send_global_mouse_input():
    control=Control()
    with pytest.raises(RuntimeError,match='no public accessibility action'):activate(control)
    control.click_input.assert_not_called()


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


def test_job_text_is_written_to_assigned_value_pattern_and_read_back():
    values=[];setter=Mock(side_effect=values.append)
    control=SimpleNamespace(iface_value=SimpleNamespace(CurrentIsReadOnly=False,SetValue=setter),get_value=lambda:values[-1]+'\n')
    ChromeFlow.paste(None,control,'the assigned job prompt')
    setter.assert_called_once_with('the assigned job prompt')


def test_readonly_field_is_never_sent_keyboard_or_clipboard_input():
    setter=Mock();control=SimpleNamespace(iface_value=SimpleNamespace(CurrentIsReadOnly=True,SetValue=setter))
    with pytest.raises(RuntimeError,match='read-only'):ChromeFlow.paste(None,control,'job prompt')
    setter.assert_not_called()


def test_completed_decorative_image_activates_only_its_direct_named_card():
    action=Mock();image=Control();image.element_info=SimpleNamespace(control_type='Image',name='generated thumbnail')
    card=SimpleNamespace(element_info=SimpleNamespace(control_type='Group',name='This generated card'),descendants=lambda **kw:[image],iface_invoke=SimpleNamespace(Invoke=action))
    image.parent=lambda:card
    activate(image)
    action.assert_called_once_with();image.click_input.assert_not_called()


def test_image_parent_with_multiple_images_is_not_activated():
    action=Mock();image=Control();image.element_info=SimpleNamespace(control_type='Image',name='generated thumbnail')
    card=SimpleNamespace(element_info=SimpleNamespace(control_type='Group',name='many media cards'),descendants=lambda **kw:[image,image],iface_invoke=SimpleNamespace(Invoke=action))
    image.parent=lambda:card
    with pytest.raises(RuntimeError,match='no public accessibility action'):activate(image)
    action.assert_not_called();image.click_input.assert_not_called()


def test_native_configuration_selects_requested_portrait_ratio():
    from worker.flow_native_ui import ChromeFlow
    names=[]
    ui=SimpleNamespace(matches=lambda *a:True,click=lambda name,*a:names.append(name),
        one=lambda *a:SimpleNamespace(iface_range_value=SimpleNamespace(SetValue=lambda value:None)),text=lambda:'8초')
    ChromeFlow.configure(ui,{'aspect':'9:16','model':'fixture','seconds':8})
    assert '9:16' in names and '16:9' not in names
