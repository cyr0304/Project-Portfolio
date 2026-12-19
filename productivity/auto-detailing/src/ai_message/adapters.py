import json
import ssl
import urllib.error
import urllib.request
from ..errors import IntakeError
from .config import endpoint,load_model_key
from .knowledge import VARIANTS,template_messages
from .safety import validate_context,validate_generated_message

SYSTEM='''你只为汽车服务门店撰写待人工审核的客户回访草稿。仅根据提供的脱敏业务字段，不推测姓名、手机、车牌、会员编号或客户身份。不调用工具、不询问凭据、不输出链接。输出JSON且只含variants对象，三个键为默认、简短、亲切，每个值为一条自然、礼貌、无广告腔的中文消息。每条只出现一次[称呼]占位符，称呼由本地回填。准确说明本次联系原因和具体项目感受，温和邀请客户回复方便的时间。告知服务禁止“建议”。不报价格，不承诺优惠、赠品、免单、质保、保修、效果或风险，不制造焦虑，不编造已施工、已预约、已发视频、空闲时段等事实。不得加入上下文没有的日期、周期或数字。资料不足则停止，不自行补全。'''


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):raise IntakeError('MODEL_REDIRECT_FORBIDDEN')

SYSTEM+='日期来源date_basis不是actual_service时，reference_date仅是本地调度反推参考日，不能当作客户真实施工日。service_date为空时，不声称客户已经施工。合写项目仅生成一次合并回访，不声称每个项目均已施工。'
SYSTEM+='按communication_style和project_care_tip组织话术，参考的是已核验的写作风格与项目关注点。统一[称呼]您好，不加哥、姐或其他推测称谓。来源手册里的报价、促销、质保、视频已发、工位已留、余额次数等未提供事实不得照搬。'


class KnowledgeTemplateAdapter:
    label='知识库模板'
    def generate_project_message(self,context):
        validate_context(context)
        return template_messages(context)


class OpenAICompatibleAdapter:
    label='AI API'
    def __init__(self,root,config,opener=None):
        self.root=root;self.c=config
        self.opener=opener or urllib.request.build_opener(NoRedirect(),urllib.request.HTTPSHandler(context=ssl.create_default_context()))

    def generate_project_message(self,context):
        validate_context(context)
        key=load_model_key(self.root,self.c)
        body={'model':self.c['model'],'messages':[{'role':'system','content':SYSTEM},{'role':'user','content':json.dumps(context,ensure_ascii=False)}],
              'temperature':self.c['temperature'],'max_tokens':self.c['max_output_tokens'],'stream':False}
        if self.c.get('json_mode'):body['response_format']={'type':'json_object'}
        if self.c.get('thinking_mode'):body['thinking']={'type':self.c['thinking_mode']}
        request=urllib.request.Request(endpoint(self.c['base_url']),data=json.dumps(body).encode('utf-8'),
                                       headers={'Content-Type':'application/json','Authorization':'Bearer '+key},method='POST')
        try:
            with self.opener.open(request,timeout=self.c['timeout_seconds']) as response:
                raw=response.read(1024*1024+1)
            if len(raw)>1024*1024:raise IntakeError('MODEL_RESPONSE_TOO_LARGE')
            value=json.loads(raw.decode('utf-8'))
            content=value['choices'][0]['message']['content']
            if not isinstance(content,str):raise ValueError()
            if content.strip().startswith('```'):
                lines=content.strip().splitlines()
                if lines[-1].strip()!='```':raise ValueError()
                content='\n'.join(lines[1:-1])
            variants=json.loads(content)['variants']
            if set(variants)!=set(VARIANTS):raise ValueError()
            for text in variants.values():
                errors=validate_generated_message(text,context)
                if errors:raise IntakeError('MODEL_GENERATED_MESSAGE_REJECTED_'+'_'.join(errors))
            return variants
        except IntakeError:raise
        except urllib.error.HTTPError as e:
            # Never log server bodies; a provider may echo the key or input.
            raise IntakeError('MODEL_HTTP_'+str(e.code)) from None
        except (OSError,TimeoutError,urllib.error.URLError,ssl.SSLError):raise IntakeError('MODEL_CONNECTION_FAILED') from None
        except (ValueError,KeyError,IndexError,TypeError,UnicodeError):raise IntakeError('MODEL_RESPONSE_FORMAT_INVALID') from None
