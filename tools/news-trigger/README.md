# 新闻简报调度

按日期与时间窗触发的本地简报调度原型，需自行提供自动化标识和工作区。

[查看入口文件](boot-trigger.cjs) · [返回项目目录](../../README.md)

配置读取 BRIEF_ID、BRIEF_WORKSPACE 和 BRIEF_DATABASE 三个环境变量。脚本涉及本机任务数据库，先在测试环境使用 --dry-run。
