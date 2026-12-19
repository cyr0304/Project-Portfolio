import hashlib
import json
from ..common import now
from ..errors import IntakeError
from .adapters import KnowledgeTemplateAdapter,OpenAICompatibleAdapter
from .config import load_model_config
from .knowledge import VARIANTS
from .safety import validate_generated_message,local_salutation,INFORMAL_ADDRESS


def generate_project_message(db,root,item,knowledge,regenerate=False,adapter=None):
    state=item['state'];key=state['task_id'];context=item['context']
    if state['send_status']=='已人工发送':return 'already_sent'
    if state['review_status'] in ['审核通过','修改后通过','拒绝发送'] and not regenerate:return 'review_preserved'
    if regenerate and state['review_status'] in ['审核通过','修改后通过','拒绝发送']:
        raise IntakeError('REOPEN_REVIEW_BEFORE_REGENERATION')
    c=load_model_config(root)
    digest=hashlib.sha256(json.dumps(context,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    if item['drafts'] and not regenerate:
        draft=next(iter(item['drafts'].values()))
        same_provider=(c['provider']=='openai_compatible' and draft['provider']=='AI API') or (c['provider']=='knowledge_template' and '模板' in draft['provider'])
        current_policy_valid=all(not validate_generated_message(d['safe_text'],context) and not INFORMAL_ADDRESS.search(d['local_text']) for d in item['drafts'].values())
        if draft['context_hash']==digest and draft['knowledge_hash']==knowledge.fingerprint and same_provider and current_policy_valid:return 'existing_draft_preserved'
    provider=adapter or (OpenAICompatibleAdapter(root,c) if c['provider']=='openai_compatible' else KnowledgeTemplateAdapter())
    error=None;cache_hit=False
    public_config={k:c.get(k) for k in ['base_url','model','temperature','json_mode','thinking_mode','max_output_tokens']}
    adapter_hash=hashlib.sha256(json.dumps(public_config,sort_keys=True).encode()).hexdigest()
    try:
        cached=db.execute('SELECT variants_json FROM model_context_cache WHERE context_hash=? AND knowledge_hash=? AND adapter_hash=?',
                          (digest,knowledge.fingerprint,adapter_hash)).fetchone() if adapter is None and c['provider']=='openai_compatible' else None
        if cached:
            try:
                variants=json.loads(cached['variants_json'])
                cache_hit=set(variants)==set(VARIANTS) and all(not validate_generated_message(v,context) for v in variants.values())
            except (ValueError,TypeError):cache_hit=False
        if not cache_hit:variants=provider.generate_project_message(context)
        for text in variants.values():
            if validate_generated_message(text,context):raise IntakeError('GENERATED_MESSAGE_REJECTED')
        label=provider.label
    except IntakeError as e:
        error=e.code
        with db:db.execute('INSERT INTO generation_attempts(task_id,provider,status,error_code,created_at) VALUES(?,?,?,?,?)',
                           (key,provider.label,'failed',error,now()))
        old_policy=bool(item['drafts']) and any(d['knowledge_hash']!=knowledge.fingerprint or d['context_hash']!=digest or validate_generated_message(d['safe_text'],context) or INFORMAL_ADDRESS.search(d['local_text']) for d in item['drafts'].values())
        if (item['drafts'] and not old_policy) or not c.get('fallback_to_template',False):return 'failed_previous_content_preserved'
        # A changed salutation/policy needs a usable current-policy fallback.
        # Keep old drafts as history rather than exposing them as the new draft.
        variants=KnowledgeTemplateAdapter().generate_project_message(context)
        label='知识库模板（API失败回退）'
    if c['provider']=='knowledge_template' and adapter is None:label='知识库模板（API未配置）'
    generation=state['current_generation']+1
    with db:
        if label=='AI API' and not cache_hit and adapter is None:
            db.execute('INSERT OR REPLACE INTO model_context_cache VALUES(?,?,?,?,?)',
                       (digest,knowledge.fingerprint,adapter_hash,json.dumps(variants,ensure_ascii=False),now()))
        for variant in VARIANTS:
            text=variants[variant]
            if validate_generated_message(text,context):raise IntakeError('TEMPLATE_VALIDATION_FAILED')
            db.execute('INSERT INTO message_drafts VALUES(?,?,?,?,?,?,?,?,?)',
                       (key,generation,variant,text,local_salutation(text,item['payload'].get('name')),label,digest,knowledge.fingerprint,now()))
        if regenerate:
            db.execute("UPDATE followup_tasks SET current_generation=?,row_version=row_version+1,review_status='待审核',final_text='',selected_variant='默认',updated_at=? WHERE task_id=?",(generation,now(),key))
        else:
            db.execute("UPDATE followup_tasks SET current_generation=?,row_version=row_version+1,review_status='待审核',updated_at=? WHERE task_id=?",(generation,now(),key))
        db.execute('INSERT INTO generation_attempts(task_id,provider,status,error_code,created_at) VALUES(?,?,?,?,?)',
                   (key,label,'template' if '模板' in label else 'ai_cache_reused' if cache_hit else 'ai_success',error,now()))
    return 'template_generated' if '模板' in label else 'ai_context_reused' if cache_hit else 'ai_generated'


def generate_daily(db,root,snapshot,regenerate=False,adapter=None):
    from collections import Counter
    summary=Counter()
    for item in snapshot['tasks']:
        force=regenerate or item['state']['review_status']=='退回重新生成'
        try:summary[generate_project_message(db,root,item,snapshot['knowledge'],force,adapter)]+=1
        except IntakeError as e:
            with db:db.execute('INSERT INTO generation_attempts(task_id,provider,status,error_code,created_at) VALUES(?,?,?,?,?)',
                               (item['state']['task_id'],'configured_adapter','failed',e.code,now()))
            summary['failed_task_preserved']+=1
    return dict(summary)
