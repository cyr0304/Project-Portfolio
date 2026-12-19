import imaplib
import socket
import ssl
from datetime import datetime
from pathlib import Path
from ..common import CHINA,digest,now,write_once
from ..errors import IntakeError
from ..data_import.workbook import read_workbook,report_date
from .config import filename_allowed
from .imap_client import ReadOnlyIMAP


def accept_attachment(state,root,c,filename,data):
    if not filename_allowed(filename,c): raise IntakeError('ATTACHMENT_FILENAME_NOT_ALLOWED')
    day=report_date(filename,c)
    if day>datetime.now(CHINA).date(): raise IntakeError('REPORT_DATE_IN_FUTURE')
    if len(data)>c['max_attachment_bytes']: raise IntakeError('ATTACHMENT_TOO_LARGE')
    read_workbook(data)
    sha=digest(data)
    f=state.db.execute('SELECT * FROM files WHERE sha256=?',(sha,)).fetchone()
    if f:
        if f['report_date']!=day.isoformat():raise IntakeError('SAME_CONTENT_DIFFERENT_REPORT_DATE')
        return sha,False
    relative=Path('data/inbox')/(sha+'__'+filename)
    write_once(Path(root)/relative,data)
    with state.db:
        state.db.execute('INSERT INTO files(sha256,original_filename,inbox_path,received_at,status,report_date) VALUES(?,?,?,?,?,?)',
                         (sha,filename,str(relative),now(),'downloaded',day.isoformat()))
    return sha,True


def receive_once(state,root,c,credentials,client_factory=None):
    total={'matched_messages':0,'downloaded':0,'duplicate_attachments':0,'rejected_attachments':0,'failed_messages':0,'deferred_messages':0}
    client=ReadOnlyIMAP(c,credentials) if client_factory is None else ReadOnlyIMAP(c,credentials,factory=client_factory)
    with client as imap:
        scope=digest((credentials.username.casefold()+'\0'+c['folder']+'\0'+imap.uid_validity).encode())
        candidates=[]
        for uid in imap.search():
            key=scope+':'+uid
            old=state.db.execute('SELECT * FROM messages WHERE mail_key=?',(key,)).fetchone()
            if old and old['status'] in ['processed','no_match','processed_with_rejections']: continue
            candidates.append((old is not None,old['received_at'] if old else '',uid,key))
        candidates.sort(key=lambda x:(x[0],x[1],int(x[2])))
        total['deferred_messages']=max(0,len(candidates)-c['max_candidates_per_poll'])
        for _,__,uid,key in candidates[:c['max_candidates_per_poll']]:
            metadata=None
            try:
                metadata=imap.headers(uid)
                if metadata is None:
                    status='no_match'
                else:
                    total['matched_messages']+=1; status='processed'
                    for part in imap.parts(uid):
                        old=state.db.execute('SELECT * FROM attachments WHERE mail_key=? AND section=?',(key,part.section)).fetchone()
                        if old and old['status'] in ['downloaded','duplicate','rejected']:
                            if old['status']=='rejected': status='processed_with_rejections'
                            continue
                        try:
                            data=imap.fetch_part(uid,part)
                            sha,is_new=accept_attachment(state,root,c,part.filename,data)
                            ps='downloaded' if is_new else 'duplicate'; error=None
                            total['downloaded' if is_new else 'duplicate_attachments']+=1
                        except IntakeError as e:
                            # Transfer failures remain retryable; invalid workbook bytes are terminal
                            # for this immutable UID/part and do not download every ten minutes.
                            if e.code.startswith('IMAP_') or e.code=='ATTACHMENT_TRANSFER_INCOMPLETE': raise
                            sha=None; ps='rejected'; error=e.code; status='processed_with_rejections'
                            total['rejected_attachments']+=1
                        with state.db:
                            state.db.execute('INSERT OR REPLACE INTO attachments VALUES(?,?,?,?,?,?,?)',
                                             (key,part.section,part.filename,sha,now(),ps,error))
                with state.db:
                    state.db.execute('INSERT OR REPLACE INTO messages VALUES(?,?,?,?,?,?,?)',
                                     (key,imap.uid_validity,uid,metadata.get('message_id') if metadata else None,now(),status,None))
            except (IntakeError,imaplib.IMAP4.error,OSError,ssl.SSLError) as e:
                code=e.code if isinstance(e,IntakeError) else 'IMAP_MESSAGE_TRANSFER_FAILED'
                with state.db:
                    state.db.execute('INSERT OR REPLACE INTO messages VALUES(?,?,?,?,?,?,?)',
                                     (key,imap.uid_validity,uid,metadata.get('message_id') if metadata else None,now(),'failed',code))
                total['failed_messages']+=1
    return total
