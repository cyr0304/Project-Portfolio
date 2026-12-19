import argparse
import importlib.util
import json
import socket
import ssl
import sys
import time
from datetime import datetime,timedelta
from pathlib import Path
from .common import ROOT,RunLock,json_bytes,now,CHINA
from .errors import IntakeError
from .email_ingestion.config import load_config,filename_allowed
from .email_ingestion.credentials import load_credentials,setup_credentials
from .email_ingestion.imap_client import ReadOnlyIMAP
from .email_ingestion.receiver import receive_once,accept_attachment
from .email_ingestion.state import State
from .email_ingestion.daily_schedule import seconds_until_due
from .data_import.intake import process_pending
from .data_import.workbook import read_workbook


def emit(data): print(json.dumps(data,ensure_ascii=False,indent=2,default=str))


def tls_probe(c):
    try:
        context=ssl.create_default_context(); context.minimum_version=ssl.TLSVersion.TLSv1_2
        with socket.create_connection((c['host'],c['port']),timeout=c['timeout_seconds']) as raw:
            with context.wrap_socket(raw,server_hostname=c['host']) as tls:
                tls.settimeout(c['timeout_seconds']); greeting=tls.recv(2048)
                return {'status':'TLS_CONNECTED','tls_version':tls.version(),
                        'certificate_verified':True,'imap_greeting':greeting.startswith(b'* OK'),
                        'authenticated':False,'attachments_downloaded':0}
    except ssl.SSLError: raise IntakeError('IMAP_TLS_VERIFICATION_FAILED') from None
    except socket.gaierror: raise IntakeError('IMAP_DNS_FAILED') from None
    except (OSError,TimeoutError): raise IntakeError('IMAP_CONNECTION_FAILED_OR_TIMEOUT') from None


def run_cycle(args,c):
    root=args.root
    with RunLock(root):
        state=State(root/'data/database/ingestion.sqlite3')
        try:
            result={}
            if args.command in ['receive','poll']:
                credentials=load_credentials(c,root)
                result['email']=receive_once(state,root,c,credentials)
            elif args.command=='manual-import':
                sha,new=accept_attachment(state,root,c,args.file.name,args.file.read_bytes())
                result['manual_import']={'new_file':new,'sha256':sha}
            elif args.command=='process-inbox':
                copied=0
                folder=root/'data/inbox';folder.mkdir(parents=True,exist_ok=True)
                # Only exact allowlisted filenames are picked up; hash-named downloaded
                # files already have a persisted record and are not recursively copied.
                for p in sorted(folder.glob('*.xlsx'),reverse=True):
                    if filename_allowed(p.name,c):
                        try:
                            _,new=accept_attachment(state,root,c,p.name,p.read_bytes());copied+=new
                        except IntakeError as e:
                            result.setdefault('local_errors',[]).append(e.code)
                result['local_files_registered']=copied
            result['processing']=process_pending(state,root)
            # A reporting failure must not undo successfully received/archived mail.
            try:
                from .reporting.service import build_workbench
                result['workbench']=build_workbench(state,root)
            except IntakeError as e:
                result['workbench']={'error_code':e.code,'existing_data_preserved':True}
            except Exception:
                result['workbench']={'error_code':'WORKBENCH_BUILD_FAILED','existing_data_preserved':True}
            state.run(args.command,'CYCLE_COMPLETE',result)
            return result
        except IntakeError as e:
            state.run(args.command,e.code,{'existing_data_preserved':True})
            raise
        except Exception:
            state.run(args.command,'UNEXPECTED_LOCAL_ERROR',{'existing_data_preserved':True})
            raise
        finally: state.close()


def main(argv=None):
    if hasattr(sys.stdout,'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
    parser=argparse.ArgumentParser(description='第一阶段：只读QQ IMAP和本地Excel接收；不自动发送客户消息')
    parser.add_argument('--root',type=Path,default=ROOT)
    parser.add_argument('--config',type=Path)
    sub=parser.add_subparsers(dest='command',required=True)
    for name in ['doctor','tls-probe','connection-test','configure-credentials','receive','poll','process-inbox']:
        sub.add_parser(name)
    for name in ['configure-model','test-model','open-workbench']:
        sub.add_parser(name)
    p=sub.add_parser('build-workbench');p.add_argument('--date');p.add_argument('--file-hash');p.add_argument('--regenerate',action='store_true')
    p=sub.add_parser('import-reviews');p.add_argument('file',type=Path,nargs='?');p.add_argument('--open-updated',action='store_true')
    p=sub.add_parser('manual-import');p.add_argument('file',type=Path)
    p=sub.add_parser('inspect');p.add_argument('file',type=Path)
    p=sub.add_parser('backup');p.add_argument('destination',type=Path)
    args=parser.parse_args(argv);args.root=args.root.resolve()
    try:
        c=load_config(args.config or args.root/'config/email_config.json')
        if args.command=='doctor':
            emit({'python':sys.version.split()[0], 'openpyxl_available':bool(importlib.util.find_spec('openpyxl')),
                  'credentials_configured':(args.root/c['credentials']['encrypted_file']).is_file() if c['credentials']['provider']=='windows_dpapi' else 'environment_provider_not_inspected',
                  'read_only':True,'auto_send':False,'poll_interval_seconds':c['poll_interval_seconds'],
                  'daily_check_time':c.get('daily_check_time'),'schedule_timezone':c.get('schedule_timezone','Asia/Shanghai')})
        elif args.command=='tls-probe': emit(tls_probe(c))
        elif args.command=='configure-credentials': setup_credentials(c,args.root)
        elif args.command=='configure-model':
            from .ai_message.config import configure_model
            configure_model(args.root)
        elif args.command=='test-model':
            from .ai_message.api_test import test_model
            result=test_model(args.root);emit(result)
            if result['status']!='API_VERIFIED':return 2
        elif args.command=='build-workbench':
            from .reporting.service import build_workbench
            with RunLock(args.root):
                state=State(args.root/'data/database/ingestion.sqlite3')
                try:emit(build_workbench(state,args.root,args.date,args.file_hash,args.regenerate))
                finally:state.close()
        elif args.command=='import-reviews':
            from .database.workbench_schema import migrate
            from .approval.import_reviews import import_reviews
            target=args.file or Path(input('请粘贴已保存的工作台完整路径（可拖入窗口），然后回车：').strip().strip('"'))
            with RunLock(args.root):
                state=State(args.root/'data/database/ingestion.sqlite3')
                try:
                    migrate(state.db);result=import_reviews(state.db,args.root,target)
                    if result.get('imported') is False:
                        emit(result);return 2
                    from .reporting.service import build_workbench
                    updated=build_workbench(state,args.root,result['report_date'])
                    result['updated_workbench']=updated['workbook'];emit(result)
                    if args.open_updated:
                        import os
                        os.startfile(updated['workbook'])
                finally:state.close()
        elif args.command=='open-workbench':
            import os
            from .common import local_path
            info=json.loads((args.root/'data/output/latest_workbench.json').read_text(encoding='utf-8'))
            if info['report_date']!=datetime.now(CHINA).date().isoformat():raise IntakeError('NO_CURRENT_DAY_WORKBENCH_BUILD_FIRST')
            target=local_path(args.root,info['workbook'])
            if target.suffix.lower()!='.xlsx' or not target.is_relative_to(args.root/'data/output'):raise IntakeError('WORKBENCH_PATH_INVALID')
            os.startfile(str(target));emit({'status':'OPENED_LOCAL_WORKBENCH'})
        elif args.command=='connection-test':
            with ReadOnlyIMAP(c,load_credentials(c,args.root)):
                emit({'status':'AUTHENTICATED_READONLY_FOLDER_SELECTED','attachments_downloaded':0})
        elif args.command=='inspect':
            sheets=read_workbook(args.file.read_bytes())
            emit({'sheets':{n:{'headers':[str(x or '') for x in r[0]],'rows':len(r)-1} for n,r in sheets.items()},
                  'sha256':__import__('hashlib').sha256(args.file.read_bytes()).hexdigest()})
        elif args.command=='backup':
            with RunLock(args.root):
                state=State(args.root/'data/database/ingestion.sqlite3')
                try: state.backup(args.destination)
                finally: state.close()
            emit({'status':'LOCAL_DATABASE_BACKED_UP'})
        elif args.command=='poll':
            # A lifetime lock also prevents two sleeping foreground/background pollers.
            with RunLock(args.root,'poller.lock'):
                announced_deadline=None
                while True:
                    try:
                        clock=datetime.now(CHINA)
                        remaining=seconds_until_due(args.root,c['poll_interval_seconds'],at=clock,daily_time=c.get('daily_check_time'))
                        if remaining>0:
                            deadline=(clock+timedelta(seconds=remaining)).isoformat(timespec='seconds')
                            if deadline!=announced_deadline:
                                emit({'at':now(),'status':'WAITING_FOR_NEXT_DAILY_CHECK','remaining_seconds':round(remaining),
                                      'next_check_at':deadline,'daily_check_time':c.get('daily_check_time')})
                                announced_deadline=deadline
                            # This only checks the local clock, not the mailbox.
                            # After sleep/resume a stale long timer cannot delay the slot.
                            time.sleep(min(remaining,60))
                            continue
                        emit(run_cycle(args,c))
                        announced_deadline=None
                        continue
                    except IntakeError as e:
                        emit({'at':now(),'error_code':e.code,'existing_data_preserved':True})
                    time.sleep(c['poll_interval_seconds'])
        else: emit(run_cycle(args,c))
        return 0
    except KeyboardInterrupt:
        emit({'status':'STOPPED_BY_USER'});return 0
    except IntakeError as e:
        emit({'error_code':e.code,'existing_data_preserved':True});return 2
    except Exception:
        # Never echo remote exceptions, message contents or credential-bearing traces.
        emit({'error_code':'UNEXPECTED_LOCAL_ERROR','existing_data_preserved':True});return 3
