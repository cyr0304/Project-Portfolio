from datetime import datetime
from pathlib import Path
from ..common import CHINA
from ..database.workbench_schema import migrate
from ..followup_engine.daily_tasks import daily_snapshot,select_daily_file
from ..ai_message.engine import generate_daily
from .workbench import export_workbench
from ..data_import.intake import process_pending


def build_workbench(state,root,day=None,file_hash=None,regenerate=False,adapter=None):
    day=day or datetime.now(CHINA).date().isoformat()
    # Decide version ambiguity before any local revalidation can change file
    # readiness. Never silently fall back to a different source version.
    select_daily_file(state.db,day,file_hash)
    revalidated=process_pending(state,root)
    migrate(state.db)
    snapshot=daily_snapshot(state.db,root,day,file_hash)
    generated=generate_daily(state.db,root,snapshot,regenerate,adapter)
    snapshot=daily_snapshot(state.db,root,day,file_hash)
    output=export_workbench(state.db,root,snapshot)
    return {'report_date':day,'source_received':snapshot['source'] is not None,'source_rows':snapshot['input_rows'],
            'generation':generated,'eligible_tasks':len(snapshot['tasks']),'held_source_rows':len(snapshot['anomalies']),
            'automatic_messages_sent':0,'revalidated_files':len(revalidated),**output}
