"""Exercise the actual wallet method without starting legacy application services."""
import ast
import json
import logging
import os
from pathlib import Path
import sys
from types import MethodType, SimpleNamespace


def wallet_service(monkeypatch, path):
    source = Path(__file__).resolve().parents[1] / 'services/auth_service.py'
    tree = ast.parse(source.read_text(encoding='utf8'))
    cls = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == 'AuthService')
    method = next(n for n in cls.body if isinstance(n, ast.FunctionDef) and n.name == 'get_or_create_wallet_info')
    namespace = {'os': os}
    exec(compile(ast.Module(body=[method], type_ignores=[]), str(source), 'exec'), namespace)
    monkeypatch.setitem(sys.modules, 'config', SimpleNamespace(config=SimpleNamespace(WALLET_KEY_PATH=str(path))))
    monkeypatch.setitem(sys.modules, 'database', SimpleNamespace())
    service = SimpleNamespace(_user_email='', logger=logging.getLogger('synthetic-wallet-test'))
    service.get_wallet = MethodType(namespace[method.name], service)
    return service


def test_stored_wallet_key_and_future_fields_never_enter_template_context(monkeypatch, tmp_path):
    file = tmp_path / '.wallet_key'
    stored = {'address': 'synthetic-public-address', 'private_key': 'synthetic-private',
              'seed': 'synthetic-recovery', 'extra': {'signing': 'synthetic-secret'},
              'saved_external_wallet': 'synthetic-destination'}
    file.write_text(json.dumps(stored), encoding='utf8')
    original = file.read_bytes()
    result = wallet_service(monkeypatch, file).get_wallet()
    assert result == {'address': stored['address'], 'balance': 0,
                      'saved_external_wallet': 'synthetic-destination'}
    assert file.read_bytes() == original


def test_new_wallet_keeps_private_material_only_in_the_original_local_store(monkeypatch, tmp_path):
    file = tmp_path / '.wallet_key'
    service = wallet_service(monkeypatch, file)
    generated = {'address': 'synthetic-public-address', 'private_key': 'synthetic-private'}
    monkeypatch.setitem(sys.modules, 'services.crypto_service', SimpleNamespace(generate_bep20_wallet=lambda: generated.copy()))
    result = service.get_wallet()
    assert json.loads(file.read_text()) == generated
    assert result == {'address': generated['address'], 'balance': 0, 'saved_external_wallet': ''}
