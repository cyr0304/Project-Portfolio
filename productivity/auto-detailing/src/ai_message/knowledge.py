import hashlib
import json
from pathlib import Path
from ..errors import IntakeError

PLACEHOLDER='[称呼]'
VARIANTS=('默认','简短','亲切')
STAGES=('正常周期提醒','提前到期提醒','已逾期提醒','长期未到店唤醒','金卡即将到期','金卡已经过期','套装即将到期','预约确认','会员卡即将到期','会员卡已经过期')


def focus_for(project):
    name=project['name']
    if '1号特色洗车' in name:return '车内清洁和日常洗护','最近车内清洁和日常洗护有什么需要我们留意的地方吗？'
    if '2号轮胎轮毂' in name:return '轮胎轮毂的清洁状态','轮胎轮毂最近的清洁状态怎么样？'
    if '3号快速360' in name:return '漆面及外观的清洁状态','最近漆面和外观的清洁状态怎么样？'
    if '玻璃' in name:return '玻璃清洁及雨天使用感受','最近玻璃清洁和雨天使用感受怎么样？'
    if '发动机舱' in name:return '发动机舱护理后的使用情况','发动机舱护理后，近期用车有什么需要我们了解的情况吗？'
    if '空调' in name:return '空调使用感受','最近使用空调时，气味和使用感受怎么样？'
    if '室内综合' in name:return '车内清洁和使用感受','最近车内清洁和日常使用感受怎么样？'
    if '车衣' in name or '三明治B' in name:return '车衣表面的清洁与外观','最近车衣表面的清洁和外观状态怎么样？'
    if '真皮' in name:return '真皮表面的清洁与使用感受','最近真皮表面清洁和日常使用感受怎么样？'
    if '织物' in name:return '内饰织物的清洁状态','最近内饰织物的清洁状态怎么样？'
    if '轮胎轮毂' in name:return '轮胎轮毂表面的清洁状态','最近轮胎轮毂表面的清洁状态怎么样？'
    if '橡塑' in name:return '外部橡塑件的清洁与外观','最近外部橡塑件的清洁和外观状态怎么样？'
    if '镀铬' in name:return '镀铬件表面的清洁与外观','最近镀铬件表面的清洁和外观状态怎么样？'
    if any(x in name for x in ['漆面','车漆','钛金','三明治A']):return '漆面护理后的清洁与外观','最近漆面护理后的清洁和外观状态怎么样？'
    return '项目使用情况','这个项目近期有什么需要我们了解的情况吗？'


class Knowledge:
    def __init__(self,root):
        folder=Path(root)/'knowledge/normalized'
        self.projects={p['project_id']:p for p in json.loads((folder/'project_catalog.json').read_text(encoding='utf-8'))['items']}
        self.communication=json.loads((folder/'communication_rules.json').read_text(encoding='utf-8'))
        playbook=folder/'message_playbook.json'
        self.playbook=json.loads(playbook.read_text(encoding='utf-8')) if playbook.exists() else {}
        raw=b''.join((folder/f).read_bytes() for f in ['project_catalog.json','bundle_catalog.json','followup_rules.json','communication_rules.json'])
        if playbook.exists():raw+=playbook.read_bytes()
        self.fingerprint=hashlib.sha256(raw).hexdigest()

    def context(self,project_id,stage,service_date=None,due_date=None,expiry_date=None,resolution=None):
        if stage not in STAGES:raise IntakeError('MESSAGE_STAGE_INVALID')
        profile_key='generic'
        if project_id.startswith('MEMBER_'):
            name=(resolution or {}).get('card_type') or ('金卡会员' if project_id=='MEMBER_GOLD' else '会员卡')
            category,focus,question='会员卡','会员期限','是否需要我们核对目前可使用的会员权益？'
            days=None
            profile_key='membership'
        elif resolution and resolution.get('combined'):
            parts=[self.projects[i] for i in resolution['project_ids']]
            name='、'.join(p['name'] for p in parts);category='合并项目回访'
            focus='、'.join(dict.fromkeys(focus_for(p)[0] for p in parts))
            question='这些项目近期的清洁和使用情况怎么样？有什么需要我们留意的地方吗？'
            days=resolution['followup_days']
            profile_key='combined'
        else:
            p=self.projects.get(project_id)
            if not p:raise IntakeError('MESSAGE_PROJECT_UNMATCHED')
            name,category=p['name'],p['category'];focus,question=focus_for(p);days=p['followup_days']
            profile_key=self.playbook.get('project_profiles',{}).get(project_id,'generic')
        profile=self.playbook.get('profiles',{}).get(profile_key,{})
        if not (resolution or {}).get('combined'):
            focus=profile.get('focus',focus)
        question=profile.get('question',question)
        combined=bool((resolution or {}).get('combined'))
        if combined:service_date=None
        return {'project_name':name,'project_category':category,'project_focus':focus,'project_question':question,
                'stage':stage,'service_date':service_date,'due_date':due_date,'expiry_date':expiry_date,'followup_days':days,
                'date_basis':'combined_reference' if combined else resolution['date_basis'] if resolution else ('actual_service' if service_date else 'membership_expiry' if expiry_date else None),
                'reference_date':resolution.get('reference_date') if resolution else service_date,
                'project_care_tip':profile.get('care_tip','有具体感受或在意的细节，您直接告诉我们就好。'),
                'communication_style':self.playbook.get('model_style_prompt','自然、礼貌、亲切；使用[称呼]您好，不称哥或姐，不推断性别。')}


def template_messages(c):
    project=c['project_name'];stage=c['stage'];question=c['project_question'];when=c.get('due_date') or c.get('expiry_date')
    if stage=='正常周期提醒':reason=f'到了咱们这次{project}的回访时间，想着先问问您这阵子的使用感受。'
    elif stage=='提前到期提醒':reason=f'提前跟您说一声，这次{project}的回访日期记在{when}，您按自己的时间安排就好。'
    elif stage=='已逾期提醒':reason=f'今天给您问候一声，也想聊聊{project}最近的使用情况，忙的时候不用急着回复。'
    elif stage=='长期未到店唤醒':reason=f'这次想和您联系一下，了解近期用车及{c["project_focus"]}方面的需要。'
    elif stage in ['金卡即将到期','会员卡即将到期']:reason=f'跟您同步一下会员期限：门店登记的{project}到期日是{when}，先提前告诉您，不用着急作决定。'
    elif stage in ['金卡已经过期','会员卡已经过期']:reason=f'这次和您核对一下会员状态，门店登记的{project}到期日是{when}，您近期有需要时咱们再一起核对。'
    elif stage=='套装即将到期':reason=f'门店记录中的{project}到期日为{when}，这次和您核对一下套装期限。'
    else:reason=f'这次想和您核对{project}的预约安排，具体时间以双方确认为准。'
    invite='您看最近哪天顺路？可以先告诉我们方便的时间，我们核对一下到店安排，不急着决定。'
    if stage in ['金卡即将到期','金卡已经过期','会员卡即将到期','会员卡已经过期','套装即将到期']:
        invite='您想了解目前的权益时，我们先核对实际记录后再回复，是否继续办理由您决定。'
    care=c.get('project_care_tip','')
    return {'默认':f'{PLACEHOLDER}您好，最近用车还顺心吗？{reason}{question}{care}{invite}',
            '简短':f'{PLACEHOLDER}您好，{reason}{question}有需要时欢迎回复，我们再核对安排。',
            '亲切':f'{PLACEHOLDER}您好，今天来给您问候一声。{reason}{question}{care}{invite}平时有哪里特别在意，也可以直接和我们说。'}
