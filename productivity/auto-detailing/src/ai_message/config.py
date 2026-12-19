import getpass
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit
from ..common import local_path
from ..email_ingestion.credentials import dpapi
from ..errors import IntakeError


def endpoint(base):
    try:
        url=urlsplit(base)
        if url.username or url.password or url.query or url.fragment or not url.hostname:
            raise ValueError()
        if url.scheme!='https' and not (url.scheme=='http' and url.hostname in ['127.0.0.1','localhost','::1']):
            raise ValueError()
        if any(c in base for c in '\r\n\x00'):raise ValueError()
    except (ValueError,TypeError):raise IntakeError('MODEL_BASE_URL_INVALID') from None
    return base.rstrip('/') if url.path.rstrip('/').endswith('/chat/completions') else base.rstrip('/')+'/chat/completions'


def load_model_config(root):
    p=Path(root)/'config/model_config.json'
    if not p.exists():p=Path(root)/'config/model_config.example.json'
    try:
        c=json.loads(p.read_text(encoding='utf-8-sig'))
        if c['provider'] not in ['knowledge_template','openai_compatible']:raise ValueError()
        if c['provider']=='openai_compatible':
            endpoint(c['base_url'])
            if not c.get('model') or len(c['model'])>160:raise ValueError()
        if not 1<=c['timeout_seconds']<=120 or not 100<=c['max_output_tokens']<=4000:raise ValueError()
        if not 0<=c['temperature']<=1:raise ValueError()
        if c['credentials']['provider'] not in ['windows_dpapi','environment']:raise ValueError()
        if c.get('thinking_mode') not in [None,'enabled','disabled']:raise ValueError()
        if type(c.get('json_mode',False)) is not bool:raise ValueError()
        def secrets_present(v):
            if isinstance(v,dict):return any(k.lower() in ['api_key','password','auth_code','authorization'] or secrets_present(x) for k,x in v.items())
            if isinstance(v,list):return any(secrets_present(x) for x in v)
            return False
        if secrets_present(c):raise IntakeError('PLAINTEXT_MODEL_KEY_CONFIG_FORBIDDEN')
        return c
    except IntakeError:raise
    except (OSError,KeyError,TypeError,ValueError):raise IntakeError('MODEL_CONFIG_INVALID') from None


def load_model_key(root,c):
    if c['credentials']['provider']=='environment':
        key=os.environ.get('AUTODETAIL_MODEL_API_KEY','')
    else:
        p=local_path(root,c['credentials']['encrypted_file'])
        if not p.is_file():raise IntakeError('MODEL_KEY_NOT_CONFIGURED')
        try:key=dpapi(p.read_bytes(),decrypt=True).decode('utf-8')
        except IntakeError:raise
        except (OSError,UnicodeError):raise IntakeError('MODEL_KEY_READ_FAILED') from None
    if not key or any(x in key for x in '\r\n\x00'):raise IntakeError('MODEL_KEY_NOT_CONFIGURED')
    return key


def save_model_configuration(root,base,model,key,overrides=None):
    """Store a locally entered key; it is never returned or logged."""
    c=load_model_config(root)
    base=base.strip();model=model.strip();key=key.strip()
    endpoint(base)
    if not model or len(model)>160 or any(x in model for x in '\r\n\x00'):raise IntakeError('MODEL_NAME_REQUIRED')
    if not key or any(x in key for x in '\r\n\x00'):raise IntakeError('MODEL_KEY_NOT_CONFIGURED')
    if overrides:
        allowed={'json_mode','thinking_mode','timeout_seconds','max_output_tokens'}
        if not set(overrides)<=allowed:raise IntakeError('MODEL_PRESET_INVALID')
        if overrides.get('thinking_mode') not in [None,'enabled','disabled']:raise IntakeError('MODEL_PRESET_INVALID')
        if type(overrides.get('json_mode',False)) is not bool:raise IntakeError('MODEL_PRESET_INVALID')
        if not 1<=overrides.get('timeout_seconds',30)<=120 or not 100<=overrides.get('max_output_tokens',1200)<=4000:raise IntakeError('MODEL_PRESET_INVALID')
    c.pop('thinking_mode',None)
    c.update(overrides or {})
    encrypted=dpapi(key.encode('utf-8'))
    target=local_path(root,c['credentials']['encrypted_file'])
    target.parent.mkdir(parents=True,exist_ok=True)
    temp=target.with_suffix('.tmp');temp.write_bytes(encrypted);os.replace(temp,target)
    c.update({'provider':'openai_compatible','base_url':base,'model':model})
    c['credentials']['provider']='windows_dpapi'
    target=Path(root)/'config/model_config.json'
    temp=target.with_suffix('.tmp');temp.write_text(json.dumps(c,ensure_ascii=False,indent=2),encoding='utf-8');os.replace(temp,target)


def configure_model(root):
    if not sys.stdin.isatty():raise IntakeError('RUN_MODEL_SETUP_IN_LOCAL_TERMINAL')
    print('配置兼容 Chat Completions 的独立API。只保存在本机，不要把密钥发给AI。')
    base=input('Base URL（包含服务要求的 /v1 等路径，不含密钥）：').strip()
    model=input('模型标识（按服务商提供的名称填写）：').strip()
    key=getpass.getpass('API Key（不显示字符或星号，输入/粘贴后按回车）：').strip()
    save_model_configuration(root,base,model,key)
    print('已保存模型配置和当前Windows用户DPAPI加密密钥。请运行 test-model 验证接口。')
