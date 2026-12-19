import json
from datetime import datetime,timedelta
from pathlib import Path
from ..common import now,CHINA
from ..errors import IntakeError
from .knowledge import Knowledge
from .config import load_model_config
from .adapters import OpenAICompatibleAdapter


def test_model(root):
    c=load_model_config(root);target=Path(root)/'data/output/model_test_status.json'
    target.parent.mkdir(parents=True,exist_ok=True)
    result={'at':now(),'contains_customer_identifiers':False,'test_type':'公开项目知识的接口诊断，不创建真实客户或施工记录'}
    try:
        if c['provider']!='openai_compatible':raise IntakeError('MODEL_API_NOT_CONFIGURED')
        k=Knowledge(root)
        project=next(p for p in k.projects.values() if p['name']=='示例1号特色洗车')
        day=datetime.now(CHINA).date()
        context=k.context(project['project_id'],'正常周期提醒',(day-timedelta(days=15)).isoformat(),day.isoformat())
        variants=OpenAICompatibleAdapter(root,c).generate_project_message(context)
        result.update({'status':'API_VERIFIED','provider':'openai_compatible','generated_variants':len(variants)})
    except IntakeError as e:
        result.update({'status':'API_NOT_VERIFIED','error_code':e.code})
    target.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    return result
