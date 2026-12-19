from __future__ import annotations

import json
import os
import queue
import shutil
import threading
from pathlib import Path
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from .bootstrap import initialize
from .config import load_config
from .pipeline import run
from .storage import connect, decide, rows, set_contact
from .util import local_now, project_lock


class App:
    def __init__(self, window, root: Path):
        self.window, self.root = window, root
        self.queue, self.busy = queue.Queue(), False
        initialize(root)
        self.cfg = load_config(root)
        window.title("汽车美容周期施工提醒 · 本地文件导入")
        window.geometry("1180x760")
        window.minsize(950, 620)
        style = ttk.Style()
        style.theme_use("clam")
        style.configure("Treeview", rowheight=28, font=("Microsoft YaHei", 10))
        style.configure("TButton", padding=(12, 8))
        outer = ttk.Frame(window, padding=18)
        outer.pack(fill="both", expand=True)
        ttk.Label(outer, text="周期施工待回访", font=("Microsoft YaHei", 20, "bold")).pack(anchor="w")
        ttk.Label(outer, text="数据来源：本地导出文件。门店系统 API / 自动导出尚未接通。", foreground="#6B4B16").pack(anchor="w", pady=(5, 12))
        actions = ttk.Frame(outer)
        actions.pack(fill="x")
        self.run_button = ttk.Button(actions, text="立即更新名单", command=self.start_run)
        self.run_button.pack(side="left")
        for label, action in (("放入消费明细", self.import_files), ("打开最新报表", self.open_report),
                              ("编辑项目规则", lambda: self.open_path(self.cfg.path("rules"))),
                              ("字段和交易配置", lambda: self.open_path(self.root / "config/settings.json")),
                              ("使用说明", lambda: self.open_path(self.root / "README.md"))):
            ttk.Button(actions, text=label, command=action).pack(side="left", padx=(7, 0))
        self.message = tk.StringVar(value="请先填写规则和字段配置，再放入真实消费明细。")
        ttk.Label(outer, textvariable=self.message, wraplength=1100, foreground="#203C56").pack(anchor="w", pady=14)
        tabs = ttk.Notebook(outer)
        tabs.pack(fill="both", expand=True)
        cycle_tab, error_tab = ttk.Frame(tabs, padding=8), ttk.Frame(tabs, padding=8)
        tabs.add(cycle_tab, text="当前施工周期")
        tabs.add(error_tab, text="异常与人工审核")
        self.cycles = self.table(cycle_tab, ["客户", "车辆", "项目", "最近施工", "建议日期", "联系状态"], [140, 150, 220, 120, 120, 110])
        ttk.Button(cycle_tab, text="记录联系 / 预约 / 暂缓", command=self.contact_dialog).pack(anchor="w", pady=8)
        self.errors = self.table(error_tab, ["类型", "原因", "来源"], [190, 620, 190])
        ttk.Button(error_tab, text="查看原始版本并审核选中记录", command=self.review_dialog).pack(anchor="w", pady=8)
        footer = ttk.Frame(outer)
        footer.pack(fill="x", pady=(10, 0))
        for label, p in (("打开导入文件夹", self.cfg.path("imports")), ("打开报表文件夹", self.cfg.path("reports")), ("打开日志", self.cfg.path("logs"))):
            ttk.Button(footer, text=label, command=lambda p=p: self.open_path(p)).pack(side="left", padx=(0, 8))
        self.error_keys = {}
        self.refresh()
        window.after(200, self.poll)
        window.protocol("WM_DELETE_WINDOW", self.close)

    def table(self, parent, columns, widths):
        box = ttk.Frame(parent)
        box.pack(fill="both", expand=True)
        tree = ttk.Treeview(box, columns=columns, show="headings", selectmode="browse")
        for c, width in zip(columns, widths):
            tree.heading(c, text=c)
            tree.column(c, width=width, minwidth=80)
        sy = ttk.Scrollbar(box, orient="vertical", command=tree.yview)
        sx = ttk.Scrollbar(box, orient="horizontal", command=tree.xview)
        tree.configure(yscrollcommand=sy.set, xscrollcommand=sx.set)
        tree.grid(row=0, column=0, sticky="nsew")
        sy.grid(row=0, column=1, sticky="ns")
        sx.grid(row=1, column=0, sticky="ew")
        box.columnconfigure(0, weight=1)
        box.rowconfigure(0, weight=1)
        return tree

    def open_path(self, p):
        try:
            os.startfile(str(p))
        except OSError as exc:
            messagebox.showerror("无法打开", str(exc), parent=self.window)

    def open_report(self):
        try:
            latest = json.loads((self.cfg.path("reports") / "latest.json").read_text(encoding="utf-8"))
            self.open_path(latest["report"])
        except (OSError, ValueError, KeyError):
            messagebox.showinfo("尚无报表", "请先点击“立即更新名单”。", parent=self.window)

    def refresh(self):
        try:
            self.cfg = load_config(self.root)
            db = connect(self.cfg.path("database"))
            try:
                cs = rows(db, "SELECT * FROM cycles WHERE active=1 ORDER BY due_date")
                es = rows(db, "SELECT * FROM exceptions WHERE active=1 ORDER BY kind")
                last = db.execute("SELECT status,started_at,error FROM runs ORDER BY id DESC LIMIT 1").fetchone()
            finally:
                db.close()
            self.cycles.delete(*self.cycles.get_children())
            self.errors.delete(*self.errors.get_children())
            for c in cs:
                self.cycles.insert("", "end", iid=c["cycle_key"], values=[c["customer_id"], c["plate"] or c["vehicle_id"], c["project"], c["service_date"], c["due_date"], c["contact_status"]])
            self.error_keys.clear()
            for i, e in enumerate(es):
                iid = str(i)
                self.error_keys[iid] = e.get("record_key")
                self.errors.insert("", "end", iid=iid, values=[e["kind"], e["detail"], e["file_path"] or e["record_key"] or "配置"])
            if last:
                labels = {"succeeded": "已完成", "partial": "本次数据未成功更新", "needs_configuration": "需要完成配置或尚无有效周期", "failed": "运行失败", "running": "正在运行", "interrupted": "上次任务中断"}
                self.message.set(f"最近运行：{last['started_at']}　{labels.get(last['status'], last['status'])}。当前 {len(cs)} 个周期，{len(es)} 项异常。普通回访提醒需在数据更新成功后执行。")
        except Exception as exc:
            self.message.set("读取配置或数据库失败：" + str(exc))

    def start_run(self):
        if self.busy:
            return
        self.busy = True
        self.run_button.configure(state="disabled")
        self.message.set("正在扫描文件、核对周期并生成报表…")

        def work():
            try:
                self.queue.put((True, run(self.root)))
            except Exception as exc:
                self.queue.put((False, str(exc)))
        threading.Thread(target=work, daemon=False).start()

    def poll(self):
        try:
            ok, result = self.queue.get_nowait()
            self.busy = False
            self.run_button.configure(state="normal")
            self.refresh()
            if not ok:
                messagebox.showerror("运行失败", result, parent=self.window)
            elif result["notification"]["status"] == "failed":
                self.message.set(self.message.get() + " 桌面通知提交失败，报表已生成，请检查日志。")
        except queue.Empty:
            pass
        self.window.after(200, self.poll)

    def import_files(self):
        if self.busy:
            return
        paths = filedialog.askopenfilenames(title="选择消费明细（客户档案不能替代）", filetypes=[("Excel / CSV", "*.xls *.xlsx *.csv *.tsv")])
        try:
            for filename in paths:
                source = Path(filename)
                dest = self.cfg.path("imports") / source.name
                if source.resolve() == dest.resolve():
                    continue
                if dest.exists():
                    from .util import digest
                    dest = dest.with_name(dest.stem + "_" + digest(source.read_bytes().hex())[:10] + dest.suffix)
                shutil.copy2(source, dest)
            if paths:
                self.message.set(f"已复制 {len(paths)} 个文件到导入目录。导出完成后点击“立即更新名单”。")
        except OSError as exc:
            messagebox.showerror("复制失败", str(exc), parent=self.window)

    def common_dialog(self, title):
        dialog = tk.Toplevel(self.window)
        dialog.title(title)
        dialog.geometry("740x570")
        dialog.transient(self.window)
        dialog.grab_set()
        frame = ttk.Frame(dialog, padding=16)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text="操作人").pack(anchor="w")
        operator = ttk.Entry(frame)
        operator.insert(0, os.environ.get("USERNAME", "店长"))
        operator.pack(fill="x")
        ttk.Label(frame, text="处理说明（必填）").pack(anchor="w", pady=(8, 0))
        note = ttk.Entry(frame)
        note.pack(fill="x")
        return dialog, frame, operator, note

    def contact_dialog(self):
        if self.busy or not self.cycles.selection():
            return
        ck = self.cycles.selection()[0]
        dialog, frame, operator, note = self.common_dialog("更新选中周期的联系状态")
        status = ttk.Combobox(frame, values=["已联系", "已预约", "暂缓", "未联系"], state="readonly")
        status.set("已联系")
        status.pack(fill="x", pady=12)
        ttk.Label(frame, text="预约或暂缓至日期：YYYY-MM-DD（已预约/暂缓时必填）").pack(anchor="w")
        day = ttk.Entry(frame)
        day.pack(fill="x")
        ttk.Label(frame, text="联系记录只对当前施工周期有效。后续实际施工应导入真实消费明细。", wraplength=650).pack(anchor="w", pady=14)

        def save():
            try:
                with project_lock(self.cfg.path("database").parent / "task.lock"):
                    db = connect(self.cfg.path("database"))
                    try:
                        with db:
                            set_contact(db, ck, status.get(), note.get(), operator.get(), local_now(self.cfg.timezone).isoformat(),
                                        day.get() if status.get() == "已预约" else None, day.get() if status.get() == "暂缓" else None)
                    finally:
                        db.close()
                dialog.destroy()
                self.start_run()
            except Exception as exc:
                messagebox.showerror("无法保存", str(exc), parent=dialog)
        ttk.Button(frame, text="保存并刷新报表", command=save).pack(anchor="w", pady=12)

    def review_dialog(self):
        if self.busy or not self.errors.selection():
            return
        key = self.error_keys.get(self.errors.selection()[0])
        if not key:
            messagebox.showinfo("请修复来源或配置", "此项是文件、运行或配置问题。请按照异常提示修复后重新更新，不能通过批准一条施工来消除。", parent=self.window)
            return
        dialog, frame, operator, note = self.common_dialog("核对原始版本并处理（保留完整审计）")
        db = connect(self.cfg.path("database"))
        try:
            versions = rows(db, "SELECT id,observed_at,normalized_json,raw_json FROM revisions WHERE record_key=? ORDER BY id DESC", (key,))
            current = db.execute("SELECT current_revision FROM records WHERE record_key=?", (key,)).fetchone()[0]
        finally:
            db.close()
        area = tk.Text(frame, wrap="word", height=13, font=("Consolas", 10))
        area.pack(fill="both", expand=True, pady=10)
        area.insert("1.0", f"当前候选版本：{current}\n" + json.dumps(versions, ensure_ascii=False, indent=2))
        area.configure(state="disabled")
        ttk.Label(frame, text="纳入仅确认当前候选版本的重复/退款/状态问题。缺失关键字段和未知项目仍须修复。", wraplength=680).pack(anchor="w")
        actions = ttk.Frame(frame)
        actions.pack(fill="x", pady=12)

        def save(action):
            try:
                with project_lock(self.cfg.path("database").parent / "task.lock"):
                    db = connect(self.cfg.path("database"))
                    try:
                        with db:
                            decide(db, key, action, note.get(), operator.get(), local_now(self.cfg.timezone).isoformat(), expected_revision=current)
                    finally:
                        db.close()
                dialog.destroy()
                self.start_run()
            except Exception as exc:
                messagebox.showerror("无法保存", str(exc), parent=dialog)
        for label, action in (("核对后纳入", "include"), ("核对后排除", "exclude"), ("撤销人工决定", "reset")):
            ttk.Button(actions, text=label, command=lambda action=action: save(action)).pack(side="left", padx=(0, 8))

    def close(self):
        if self.busy:
            messagebox.showinfo("任务运行中", "请等待任务完成后关闭窗口。", parent=self.window)
            return
        self.window.destroy()


def launch(root: Path):
    window = tk.Tk()
    App(window, root)
    window.mainloop()
