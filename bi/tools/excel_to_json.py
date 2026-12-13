"""把核验基准 Excel（bi/baseline/权益数据-<日期>.xlsx）原样读成 JSON，打印到标准输出，供核验脚本 bi/test/verify.js 逐格比对。
用法：python3 -I bi/tools/excel_to_json.py（不带参数）
输出：{ 日期: { 工作表: 行 } }。只读 bi/baseline/ 里文件名是“权益数据-<日期>.xlsx”的文件，不写任何文件。"""
import json
import re
import sys
from pathlib import Path

from openpyxl import load_workbook

BASELINE_DIR = Path(__file__).resolve().parent.parent / "baseline"
NAME = re.compile(r"^权益数据-(\d{4}-\d{2}-\d{2})\.xlsx$")


def main():
    out = {}
    for src in sorted(BASELINE_DIR.iterdir()):
        m = NAME.match(src.name)
        if not m:
            continue
        wb = load_workbook(src, read_only=True, data_only=True)
        out[m.group(1)] = {
            ws.title: [[(None if c is None else c) for c in r] for r in ws.iter_rows(values_only=True)]
            for ws in wb
        }
    if not out:
        sys.exit("bi/baseline/ 里没有“权益数据-<日期>.xlsx”")
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(out, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
