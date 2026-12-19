"""闲鱼虚拟资料自动化流水线（5-Bot 架构的本地执行层）。"""

__version__ = "0.1.0"

from .util import setup_console  # noqa: E402

# Windows 控制台默认 GBK，含中文/符号的输出会崩；导入包时就切到 UTF-8。
setup_console()
