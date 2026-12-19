from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from .bootstrap import create_demo, initialize
from .config import load_config
from .pipeline import run
from .storage import connect, decide, rows, set_contact
from .util import local_now, project_lock


def default_root():
    return Path(sys.executable).resolve().parent.parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parents[2]


def main(argv=None):
    # Frozen Python may ignore PYTHONIOENCODING; keep Chinese output readable in .bat and logs.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="backslashreplace")
            except (ValueError, OSError):
                pass
    parser = argparse.ArgumentParser(description="汽车美容周期施工本地提醒（SCRM文件导入模式）")
    parser.add_argument("--root", type=Path, default=default_root(), help="项目目录；数据库/配置/报表均相对此目录")
    parser.add_argument("--version", action="version", version="CarCareReminder 1.0.1")
    sub = parser.add_subparsers(dest="command")
    for cmd in ("init", "daily", "gui", "demo", "status", "open-report", "self-check", "scrm-status"):
        sub.add_parser(cmd)
    contact = sub.add_parser("contact", help="记录联系/预约状态")
    contact.add_argument("cycle_key")
    contact.add_argument("status", choices=["未联系", "已联系", "已预约", "暂缓"])
    contact.add_argument("--note", required=True)
    contact.add_argument("--operator", required=True)
    contact.add_argument("--appointment-date")
    contact.add_argument("--snooze-until")
    review = sub.add_parser("review", help="审核当前候选版本；不会补造缺失字段或未知项目规则")
    review.add_argument("record_key")
    review.add_argument("action", choices=["include", "exclude", "reset"])
    review.add_argument("--note", required=True)
    review.add_argument("--operator", required=True)
    inspect = sub.add_parser("inspect", help="仅检查文件格式、工作表和表头，不输出客户内容")
    inspect.add_argument("path", type=Path)
    roster = sub.add_parser("prepare-collection", help="从客户档案准备按车牌采集清单，不当作消费流水")
    roster.add_argument("path", type=Path)
    observation = sub.add_parser("stage-scrm-observation", help="校验并暂存已读取的卡消费页面原文，不生成施工或标记逐车完成")
    observation.add_argument("path", type=Path)
    args = parser.parse_args(argv)
    root = args.root.resolve()
    cmd = args.command or "gui"
    try:
        if cmd == "init":
            initialize(root)
            print("配置模板已就绪；已有配置不会被覆盖。请先阅读 README.md。")
            return 0
        if cmd == "inspect":
            from .tabular import read_tables
            kind, tables = read_tables(args.path.read_bytes(), args.path.suffix)
            print(json.dumps({"format": kind, "sheets": [{"name": t.name, "rows": len(t.rows) - 1,
                              "headers": t.rows[0] if t.rows else []} for t in tables]}, ensure_ascii=False, indent=2, default=str))
            return 0
        if cmd == "self-check":
            import tkinter as tk
            from .gui import App
            from .rules import load_rules
            import openpyxl
            import xlrd
            initialize(root)
            window = tk.Tk()
            window.withdraw()
            try:
                app = App(window, root)
                window.update_idletasks()
                print(json.dumps({"runtime": "ok", "gui": "loaded", "tk": tk.TkVersion,
                                  "openpyxl": openpyxl.__version__, "xlrd": xlrd.__version__,
                                  "rule_count": len(load_rules(app.cfg.path('rules'))[0]),
                                  "shop_date": str(local_now(app.cfg.timezone).date())}, ensure_ascii=False))
            finally:
                window.destroy()
            return 0
        if cmd == "gui":
            from .gui import launch
            launch(root)
            return 0
        if cmd == "daily":
            result = run(root)
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return result["exit_code"]
        if cmd == "demo":
            demo = create_demo(root)
            result = run(demo, demo=True)
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return result["exit_code"]
        cfg = load_config(root)
        if cmd == "stage-scrm-observation":
            from .scrm_observations import stage_card_observation
            print(json.dumps(stage_card_observation(cfg, args.path), ensure_ascii=False, indent=2))
            return 0
        if cmd == "scrm-status":
            from .scrm_observations import observation_status
            print(json.dumps(observation_status(cfg), ensure_ascii=False, indent=2))
            return 0
        if cmd == "prepare-collection":
            from .roster import prepare_collection
            print(json.dumps(prepare_collection(cfg, args.path), ensure_ascii=False, indent=2))
            return 0
        if cmd == "open-report":
            latest = json.loads((cfg.path("reports") / "latest.json").read_text(encoding="utf-8"))
            if not Path(latest["report"]).is_file():
                raise ValueError("最近报表已被移动，请重新运行")
            os.startfile(latest["report"])
            return 0
        with project_lock(cfg.path("database").parent / "task.lock"):
            db = connect(cfg.path("database"))
            try:
                now = local_now(cfg.timezone).isoformat(timespec="seconds")
                if cmd == "status":
                    print(json.dumps({"cycles": rows(db, "SELECT * FROM cycles WHERE active=1 ORDER BY due_date"),
                                      "exceptions": rows(db, "SELECT * FROM exceptions WHERE active=1"),
                                      "last_run": rows(db, "SELECT * FROM runs ORDER BY id DESC LIMIT 1")}, ensure_ascii=False, indent=2))
                    return 0
                with db:
                    if cmd == "contact":
                        set_contact(db, args.cycle_key, args.status, args.note, args.operator, now,
                                    args.appointment_date, args.snooze_until)
                    elif cmd == "review":
                        decide(db, args.record_key, args.action, args.note, args.operator, now)
            finally:
                db.close()
        result = run(root)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return result["exit_code"]
    except Exception as exc:
        print(f"运行失败：{type(exc).__name__}：{exc}\n请查看 config/settings.json 和 logs/daily.log。", file=sys.stderr)
        if cmd == "daily" and not (isinstance(exc, RuntimeError) and "已有任务正在运行" in str(exc)):
            try:
                from .pipeline import record_fatal_failure
                failure = record_fatal_failure(root, f"{type(exc).__name__}：{exc}")
                print(json.dumps(failure, ensure_ascii=False, indent=2))
            except Exception as secondary:
                print(f"失败报告或通知也未完成：{secondary}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
