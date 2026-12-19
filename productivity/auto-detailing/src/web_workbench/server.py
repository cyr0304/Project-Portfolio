import base64,hashlib,json,secrets,sqlite3
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from ..common import RunLock
from ..errors import IntakeError
from .service import initialize,board,detail,save,export_snapshot,report_list

PORT=8765


def make_server(root,port=PORT):
    root=Path(root).resolve();initialize(root);token=secrets.token_urlsafe(32)
    instance=hashlib.sha256(str(root).encode()).hexdigest()[:16]
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def respond(self,status,value,kind='application/json; charset=utf-8',filename=None):
            raw=value if isinstance(value,bytes) else json.dumps(value,ensure_ascii=False).encode()
            self.send_response(status)
            for k,v in {'Content-Type':kind,'Content-Length':str(len(raw)),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
                        'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'Referrer-Policy':'no-referrer'}.items():self.send_header(k,v)
            if filename:self.send_header('Content-Disposition',"attachment; filename*=UTF-8''"+__import__('urllib.parse',fromlist=['quote']).quote(filename))
            self.end_headers();self.wfile.write(raw)
        def trusted(self,write=False):
            allowed={'127.0.0.1:'+str(self.server.server_port),'localhost:'+str(self.server.server_port)}
            if self.headers.get('Host') not in allowed:return False
            origin=self.headers.get('Origin')
            if origin and origin not in {'http://'+h for h in allowed}:return False
            return not write or secrets.compare_digest(self.headers.get('X-Workbench-Token',''),token)
        def do_GET(self):
            if not self.trusted():self.respond(403,{'error':'LOCAL_ACCESS_ONLY'});return
            path=urlsplit(self.path).path
            if path=='/api/health':self.respond(200,{'app':'auto-detailing-local','version':'0.3.0','instance':instance});return
            if path in ['/','/app.js','/app.css']:
                name={'/':'index.html','/app.js':'app.js','/app.css':'app.css'}[path]
                mime={'/':'text/html; charset=utf-8','/app.js':'text/javascript; charset=utf-8','/app.css':'text/css; charset=utf-8'}[path]
                self.respond(200,(Path(__file__).parent/'static'/name).read_bytes(),mime);return
            db=sqlite3.connect(root/'data/database/ingestion.sqlite3',timeout=15);db.row_factory=sqlite3.Row
            try:
                if path=='/api/board':self.respond(200,{**board(db,root),'token':token})
                elif path=='/api/report':
                    values=parse_qs(urlsplit(self.path).query).get('date',[])
                    if len(values)!=1:raise IntakeError('REPORT_DATE_INVALID')
                    versions=parse_qs(urlsplit(self.path).query).get('file_hash',[])
                    if len(versions)>1:raise IntakeError('REPORT_HASH_NOT_VALID_FOR_DATE')
                    self.respond(200,report_list(db,root,values[0],versions[0] if versions else None))
                elif path.startswith('/api/task/') and len(path.split('/'))==4:self.respond(200,detail(db,root,path.split('/')[-1]))
                else:self.respond(404,{'error':'NOT_FOUND'})
            except IntakeError as e:self.respond(409,{'error':e.code})
            except Exception:self.respond(500,{'error':'LOCAL_READ_FAILED'})
            finally:db.close()
        def do_POST(self):
            if not self.trusted(True):self.respond(403,{'error':'LOCAL_REQUEST_REJECTED'});return
            try:
                size=int(self.headers.get('Content-Length','0'))
                if not 0<size<=36*1024*1024:raise IntakeError('REQUEST_SIZE_INVALID')
                body=json.loads(self.rfile.read(size));path=urlsplit(self.path).path
                if not isinstance(body,dict):raise IntakeError('REQUEST_FORMAT_INVALID')
                if path.startswith('/api/task/') and path.endswith('/save'):
                    self.respond(200,save(root,path.split('/')[3],body));return
                if path in ['/api/import','/api/export']:
                    from ..email_ingestion.state import State
                    from ..reporting.service import build_workbench
                    with RunLock(root):
                        state=State(root/'data/database/ingestion.sqlite3')
                        try:
                            if path=='/api/export':
                                self.respond(200,export_snapshot(state.db,root),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','客户工作台全量汇总.xlsx');return
                            if path=='/api/import':
                                from ..email_ingestion.config import load_config
                                from ..email_ingestion.receiver import accept_attachment
                                from ..data_import.intake import process_pending
                                data=base64.b64decode(body['content'],validate=True)
                                if len(data)>25*1024*1024:raise IntakeError('ATTACHMENT_TOO_LARGE')
                                sha,_=accept_attachment(state,root,load_config(root/'config/email_config.json'),body['filename'],data)
                                process_pending(state,root)
                            report_day=state.db.execute('SELECT report_date FROM files WHERE sha256=?',(sha,)).fetchone()[0]
                            result=build_workbench(state,root,report_day,sha)
                            self.respond(200,{'imported':True,'eligible_tasks':result['eligible_tasks']})
                        finally:state.close()
                    return
                self.respond(404,{'error':'NOT_FOUND'})
            except IntakeError as e:self.respond(409,{'error':e.code})
            except (ValueError,KeyError,TypeError):self.respond(400,{'error':'REQUEST_FORMAT_INVALID'})
            except Exception:self.respond(500,{'error':'LOCAL_SAVE_FAILED'})
    return ThreadingHTTPServer(('127.0.0.1',port),Handler)


def serve(root,port=PORT):
    with RunLock(root,'web_workbench.lock'):
        server=make_server(root,port)
        try:server.serve_forever(poll_interval=0.5)
        finally:server.server_close()
