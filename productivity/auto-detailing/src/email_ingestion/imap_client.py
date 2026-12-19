import base64
import imaplib
import quopri
import re
import socket
import ssl
from email import policy
from email.parser import BytesHeaderParser
from email.utils import getaddresses
from datetime import date
from ..errors import IntakeError
from .bodystructure import parse_structure, flatten_response, attachment_parts
from .config import filename_allowed


def ok(response, failure):
    status, data=response
    if status!='OK': raise IntakeError(failure)
    return data


def literal(response, failure, max_size):
    data=ok(response,failure)
    chunks=[x[1] for x in data if isinstance(x,tuple)]
    if len(chunks)!=1 or not isinstance(chunks[0],bytes): raise IntakeError(failure)
    if len(chunks[0])>max_size: raise IntakeError('IMAP_RESPONSE_SIZE_LIMIT')
    return chunks[0]


def mailbox_wire(name):
    # IMAP4rev1 modified UTF-7, without changing mailbox configuration.
    out=[]; pending=[]
    def flush():
        if pending:
            raw=''.join(pending).encode('utf-16-be')
            out.append('&'+base64.b64encode(raw).decode().rstrip('=').replace('/',',')+'-')
            pending.clear()
    for char in name:
        if ' ' <= char <= '~':
            flush(); out.append('&-' if char=='&' else char)
        else: pending.append(char)
    flush()
    value=''.join(out)
    return '"'+value.replace('\\','\\\\').replace('"','\\"')+'"'


class ReadOnlyIMAP:
    def __init__(self, config, credentials, factory=imaplib.IMAP4_SSL):
        self.c=config; self.credentials=credentials; self.factory=factory; self.client=None

    def __enter__(self):
        stage='connection'
        try:
            context=ssl.create_default_context()
            context.minimum_version=ssl.TLSVersion.TLSv1_2
            self.client=self.factory(self.c['host'], self.c['port'],ssl_context=context,timeout=self.c['timeout_seconds'])
            stage='login'
            ok(self.client.login(self.credentials.username,self.credentials.auth_code),'IMAP_AUTHENTICATION_FAILED')
            stage='folder'
            ok(self.client.select(mailbox_wire(self.c['folder']),readonly=True),'IMAP_FOLDER_READONLY_SELECT_FAILED')
            _,v=self.client.response('UIDVALIDITY')
            if not v or not v[0] or not re.fullmatch(rb'\d+',v[0]): raise IntakeError('IMAP_UIDVALIDITY_MISSING')
            self.uid_validity=v[0].decode('ascii')
            return self
        except IntakeError:
            self._logout(); raise
        except imaplib.IMAP4.error:
            self._logout()
            code='IMAP_AUTHENTICATION_FAILED' if stage=='login' else 'IMAP_FOLDER_READONLY_SELECT_FAILED' if stage=='folder' else 'IMAP_PROTOCOL_CONNECTION_REJECTED'
            raise IntakeError(code) from None
        except ssl.SSLError:
            self._logout(); raise IntakeError('IMAP_TLS_VERIFICATION_FAILED') from None
        except socket.gaierror:
            self._logout(); raise IntakeError('IMAP_DNS_FAILED') from None
        except (OSError,TimeoutError):
            self._logout(); raise IntakeError('IMAP_CONNECTION_FAILED_OR_TIMEOUT') from None

    def _logout(self):
        if self.client:
            try: self.client.logout()
            except Exception: pass
            self.client=None

    def __exit__(self,*_): self._logout()

    def search(self):
        day=date.fromisoformat(self.c['since_date'])
        since=day.strftime('%d')+'-'+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][day.month-1]+'-'+str(day.year)
        # Server FROM/SINCE filter first. Unicode subjects are strictly checked in
        # selected header fields locally; QQ servers need not support UTF8 SEARCH.
        all_uids=set()
        for sender in self.c['senders']:
            query='(SINCE '+since+' FROM "'+sender.replace('"','\\"')+'")'
            data=ok(self.client.uid('SEARCH',None,query),'IMAP_SEARCH_FAILED')
            for block in data:
                for uid in (block or b'').split():
                    if not re.fullmatch(rb'\d+',uid): raise IntakeError('IMAP_UID_INVALID')
                    all_uids.add(uid.decode('ascii'))
        return sorted(all_uids,key=int)

    def headers(self,uid):
        raw=literal(self.client.uid('FETCH',uid,'(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT MESSAGE-ID DATE)])'),
                    'IMAP_HEADER_FETCH_FAILED',65536)
        msg=BytesHeaderParser(policy=policy.default).parsebytes(raw)
        senders=getaddresses(msg.get_all('From',[]))
        if len(senders)!=1 or senders[0][1].casefold() not in {s.casefold() for s in self.c['senders']}:
            return None
        subject=str(msg.get('Subject',''))
        # All configured keywords must match; an empty configuration is rejected.
        if not all(s.casefold() in subject.casefold() for s in self.c['subject_keywords']): return None
        return {'message_id':str(msg.get('Message-ID',''))[:1024]}

    def parts(self,uid):
        raw=flatten_response(ok(self.client.uid('FETCH',uid,'(BODYSTRUCTURE RFC822.SIZE)'),'IMAP_BODYSTRUCTURE_FETCH_FAILED'))
        m=re.search(rb'RFC822\.SIZE\s+(\d+)',raw,re.I)
        if not m or int(m.group(1))>self.c['max_message_bytes']: raise IntakeError('MAIL_SIZE_INVALID_OR_LIMIT')
        return [p for p in attachment_parts(parse_structure(raw)) if filename_allowed(p.filename,self.c)]

    def fetch_part(self,uid,part):
        max_wire=4*((self.c['max_attachment_bytes']+2)//3)+1024*1024
        if part.encoded_size>max_wire: raise IntakeError('ATTACHMENT_ENCODED_SIZE_LIMIT')
        raw=literal(self.client.uid('FETCH',uid,f'(BODY.PEEK[{part.section}])'),
                    'IMAP_ATTACHMENT_FETCH_FAILED',max_wire)
        if len(raw)!=part.encoded_size: raise IntakeError('ATTACHMENT_TRANSFER_INCOMPLETE')
        try:
            if part.encoding=='BASE64':
                data=base64.b64decode(re.sub(rb'\s+',b'',raw),validate=True)
            elif part.encoding=='QUOTED-PRINTABLE': data=quopri.decodestring(raw)
            elif part.encoding in ['7BIT','8BIT','BINARY']: data=raw
            else: raise IntakeError('ATTACHMENT_ENCODING_UNSUPPORTED')
        except (ValueError,base64.binascii.Error): raise IntakeError('ATTACHMENT_TRANSFER_INVALID') from None
        if len(data)>self.c['max_attachment_bytes']: raise IntakeError('ATTACHMENT_TOO_LARGE')
        return data
