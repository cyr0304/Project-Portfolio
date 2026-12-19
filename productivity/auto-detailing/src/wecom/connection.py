"""Secrets and access tokens stay local/back-end. Never log remote bodies or URLs."""
import json
import os
import re
import ssl
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlencode
from ..common import now, RunLock
from ..email_ingestion.credentials import dpapi
from ..errors import IntakeError

HOST='https://qyapi.weixin.qq.com'
CREDENTIAL_FILE='config/private/wecom_credentials.dpapi'
STATUS_FILE='data/output/wecom_connection_status.json'
ALLOWED={'/cgi-bin/gettoken':'GET',
         '/cgi-bin/externalcontact/get_follow_user_list':'GET',
         '/cgi-bin/externalcontact/groupchat/list':'POST'}
HINTS={40013:'企业ID无效，请核对企业ID。',40001:'应用凭据无效，请核对应用Secret及启用状态。',
       40014:'访问凭证失效，请重新测试。',42001:'访问凭证过期，请重新测试。',
       41001:'缺少访问凭证。',41002:'缺少企业ID。',41004:'缺少应用Secret。',
       40164:'调用来源IP不受信任，请管理员核对官方后台的可信IP要求；程序不会自动修改。',
       60020:'调用来源IP不受信任，请管理员核对官方后台的可信IP要求；程序不会自动修改。',
       48002:'接口权限不足，请核对客户联系可调用应用及应用可见范围。',
       60011:'指定成员不在应用可见范围，请管理员核对权限。'}

@dataclass(repr=False)
class Credentials:
    corp_id:str
    secret:str
    def __repr__(self):return 'WeComCredentials(<redacted>)'

def validate(c):
    if not re.fullmatch(r'[A-Za-z0-9_-]{6,128}',c.corp_id):raise IntakeError('WECOM_CORP_ID_INVALID')
    if not re.fullmatch(r'[A-Za-z0-9_-]{10,256}',c.secret):raise IntakeError('WECOM_SECRET_INVALID')

def save_credentials(root,corp_id,secret):
    c=Credentials(corp_id.strip(),secret.strip());validate(c)
    payload=json.dumps({'corp_id':c.corp_id,'secret':c.secret}).encode()
    encrypted=dpapi(payload)
    target=Path(root)/CREDENTIAL_FILE;target.parent.mkdir(parents=True,exist_ok=True)
    with RunLock(root,'wecom_credentials.lock'):
        temp=target.with_suffix('.tmp');temp.write_bytes(encrypted);os.replace(temp,target)

def load_credentials(root):
    target=Path(root)/CREDENTIAL_FILE
    if not target.is_file():raise IntakeError('WECOM_CREDENTIALS_NOT_CONFIGURED')
    try:
        v=json.loads(dpapi(target.read_bytes(),decrypt=True).decode())
        c=Credentials(v['corp_id'],v['secret']);validate(c);return c
    except IntakeError:raise
    except Exception:raise IntakeError('WECOM_CREDENTIALS_READ_FAILED') from None

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise IntakeError('WECOM_REDIRECT_FORBIDDEN')

def _opener():
    context=ssl.create_default_context();context.minimum_version=ssl.TLSVersion.TLSv1_2
    return urllib.request.build_opener(NoRedirect(),urllib.request.HTTPSHandler(context=context))

def request(path,query=None,body=None,opener=None):
    method='POST' if body is not None else 'GET'
    if ALLOWED.get(path)!=method:raise IntakeError('WECOM_OPERATION_NOT_ALLOWED')
    url=HOST+path+('?' + urlencode(query) if query else '')
    data=None if body is None else json.dumps(body).encode()
    req=urllib.request.Request(url,data=data,method=method,headers={'Content-Type':'application/json','User-Agent':'Auto-Detailing-AI-Connection/0.3'})
    try:
        with (opener or _opener()).open(req,timeout=20) as r:raw=r.read(1024*1024+1)
        if len(raw)>1024*1024:raise IntakeError('WECOM_RESPONSE_TOO_LARGE')
        value=json.loads(raw.decode())
        if not isinstance(value,dict) or type(value.get('errcode')) is not int:raise ValueError()
        return value
    except IntakeError:raise
    except urllib.error.HTTPError as e:raise IntakeError('WECOM_HTTP_'+str(e.code)) from None
    except ssl.SSLError:raise IntakeError('WECOM_TLS_FAILED') from None
    except (urllib.error.URLError,OSError,TimeoutError):raise IntakeError('WECOM_CONNECTION_FAILED') from None
    except (ValueError,UnicodeError,TypeError):raise IntakeError('WECOM_RESPONSE_INVALID') from None

def check(value):
    if value['errcode']!=0:raise IntakeError('WECOM_API_'+str(value['errcode']))

class Client:
    def __init__(self,credentials,opener=None,clock=time.monotonic):
        validate(credentials);self.credentials=credentials;self.opener=opener;self.clock=clock
        self._token=None;self._until=0
    def __repr__(self):return 'WeComClient(<redacted>)'
    def token(self):
        if self._token and self.clock()<self._until:return self._token
        v=request('/cgi-bin/gettoken',{'corpid':self.credentials.corp_id,'corpsecret':self.credentials.secret},opener=self.opener);check(v)
        token=v.get('access_token');seconds=v.get('expires_in')
        if not isinstance(token,str) or not token or len(token)>4096 or any(c in token for c in '\r\n\x00') or type(seconds) is not int or not 60<=seconds<=86400:
            raise IntakeError('WECOM_TOKEN_RESPONSE_INVALID')
        self._token=token;self._until=self.clock()+seconds-30;return token
    def read(self,path,body=None):
        if path not in ALLOWED or path=='/cgi-bin/gettoken':raise IntakeError('WECOM_OPERATION_NOT_ALLOWED')
        for attempt in range(2):
            v=request(path,{'access_token':self.token()},body,self.opener)
            if v['errcode'] in (40014,42001) and attempt==0:
                self._token=None;continue
            check(v);return v

def explain(code):
    if code.startswith('WECOM_API_'):
        try:return HINTS.get(int(code.rsplit('_',1)[1]),'官方接口返回错误，请管理员按错误码查询官方文档。')
        except ValueError:pass
    return {'WECOM_CREDENTIALS_NOT_CONFIGURED':'尚未在本地填写企业ID与应用Secret。',
            'WECOM_CONNECTION_FAILED':'网络连接失败，请检查网络后重试。',
            'WECOM_CORP_ID_INVALID':'企业ID格式不正确，请核对。',
            'WECOM_SECRET_INVALID':'应用Secret格式不正确，请核对。',
            'WECOM_REDIRECT_FORBIDDEN':'官方接口发生重定向，已停止以保护凭据。'}.get(code,'检测未通过，请按错误码核对。')

def record(root,result,network=False):
    path=Path(root)/('data/output/wecom_network_status.json' if network else STATUS_FILE);path.parent.mkdir(parents=True,exist_ok=True)
    with RunLock(root,'wecom_status.lock'):
        temp=path.with_suffix('.tmp');temp.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');os.replace(temp,path)
    return result

def probe_network(root,opener=None):
    result={'at':now(),'scope':'network_only','authenticated':False,'messages_sent':0}
    try:
        value=request('/cgi-bin/gettoken',opener=opener)
        result.update(status='OFFICIAL_ENDPOINT_REACHABLE',official_error_code=value['errcode'],
                      note='仅验证HTTPS官方接口可达，未携带企业凭据，不代表账号连接成功。')
    except IntakeError as e:result.update(status='NETWORK_CHECK_FAILED',error_code=e.code,hint=explain(e.code))
    return record(root,result,network=True)

def test_connection(root,check_groups=True,client_factory=Client):
    result={'at':now(),'scope':'connection_and_read_permissions','authenticated':False,
            'customer_contact_read':False,'group_list_read':None,'send_permission_verified':False,
            'messages_sent':0,'chat_content_read':False,'business_data_modified':False}
    stage='credentials'
    try:
        client=client_factory(load_credentials(root));stage='authentication'
        client.token();result['authenticated']=True
        stage='customer_contact_read'
        v=client.read('/cgi-bin/externalcontact/get_follow_user_list')
        users=v.get('follow_user')
        if not isinstance(users,list) or any(not isinstance(x,str) for x in users):raise IntakeError('WECOM_MEMBER_RESPONSE_INVALID')
        result.update(customer_contact_read=True,visible_contact_employee_count=len(users))
        if check_groups:
            stage='group_list_read'
            if not users:
                result.update(status='AUTHENTICATED_NO_VISIBLE_EMPLOYEES',hint='已认证，但可见范围没有客户联系成员，无法验证对应客户群。')
                return record(root,result)
            # One employee and at most one group ID, no chat history or member details.
            v=client.read('/cgi-bin/externalcontact/groupchat/list',{'status_filter':0,'owner_filter':{'userid_list':[users[0]]},'limit':1})
            groups=v.get('group_chat_list')
            if not isinstance(groups,list):raise IntakeError('WECOM_GROUP_RESPONSE_INVALID')
            result.update(group_list_read=True,sampled_group_count=len(groups),
                          group_probe_scope='one_visible_employee_one_page_limit_1',
                          group_mapping_verified=False)
        result.update(status='CONNECTION_READ_CHECK_PASSED',hint='身份认证和所选只读检测通过，尚未验证发送权限或客户群映射。')
    except IntakeError as e:
        result.update(status='CONNECTION_CHECK_INCOMPLETE',failed_stage=stage,error_code=e.code,hint=explain(e.code))
    except Exception:
        result.update(status='CONNECTION_CHECK_INCOMPLETE',failed_stage=stage,error_code='WECOM_LOCAL_CHECK_FAILED',hint='本地检测失败，未输出凭据或远端原始响应。')
    return record(root,result)
