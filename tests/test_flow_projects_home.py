from unittest.mock import Mock
from scripts.flow_video_playwright import projects_home

def fixture(legacy=False,walkthrough=False):
    page=Mock();create=Mock();tab=Mock();skip=Mock()
    create.is_visible.return_value=legacy;skip.is_visible.return_value=walkthrough
    def role(kind,name,exact):
        return create if name=='새 프로젝트' else tab if name=='프로젝트' else skip
    page.get_by_role.side_effect=role
    return page,create,tab,skip

def test_existing_projects_page_does_not_navigate_or_create_project():
    page,create,tab,skip=fixture(legacy=True)
    projects_home(page)
    create.wait_for.assert_called_once();create.click.assert_not_called()
    tab.click.assert_not_called();skip.click.assert_not_called()

def test_new_quick_flows_home_enters_projects_without_submitting():
    page,create,tab,skip=fixture(walkthrough=True)
    projects_home(page)
    skip.click.assert_called_once();tab.click.assert_called_once()
    create.wait_for.assert_called_once();create.click.assert_not_called()
