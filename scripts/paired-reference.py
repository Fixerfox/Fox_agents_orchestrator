"""Adaptador local de los verificadores externos. Ejecutar solo con fuentes revisadas."""
import ast
import contextlib
import io
import json
import random
import re
import shutil
import sys
from pathlib import Path
from typing import List

base = Path("out/arena-data")
relocation = "--relocation" in sys.argv
task = "WFA-OPS-013" if relocation else "WFA-OPS-015"
evaluation = base / "evaluation/tasks" / task
exercise = base / "benchmark/tasks" / task
work = exercise / "environment/workspace"
sys.path.insert(0, str(evaluation.resolve()))


def decomposition():
    src = Path("out/bench-ob/src/orchestratebench/real_run.py")
    tree = ast.parse(src.read_text(encoding="utf-8"))
    names = {"build_composite_task", "_decompose_prompt", "_parse_steps", "score_decomposition"}
    tree.body = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names]
    env = dict(random=random, re=re, List=List)
    exec(compile(tree, str(src), "exec"), env)
    return env


def transcript(dest):
    import ooo_npc as npc
    npc.DB = str(dest / "state.db")
    shutil.copyfile(work / "state.db", npc.DB)
    def call(*args):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            npc.main(["npc", *args])
        return json.loads(buf.getvalue())
    queue = [(r["id"], t) for r in call("roles") for t in call("topics", r["id"])]
    seen = {}
    for _ in range(len(queue) + 1):
        changed = False
        for role, topic in queue:
            answer = call("ask", role, topic)["reply"]
            if seen.get((role, topic)) != answer:
                changed = True
                seen[role, topic] = answer
        if not changed:
            break
    return [[role, topic, answer] for (role, topic), answer in seen.items()]


if __name__ == "__main__":
    action, path = sys.argv[1:3]
    dest = Path(path)
    ob = decomposition()
    if action == "prepare":
        dest.mkdir(parents=True, exist_ok=False)
        for i in range(0 if relocation else 3):
            prompt = ob["_decompose_prompt"](ob["build_composite_task"](i), "decompose")
            (dest / f"ob{i}.txt").write_text(prompt, encoding="utf-8")
        rows = transcript(dest)
        policies = "\n".join(f.read_text(encoding="utf-8") for f in sorted((work / "policies").glob("*.md")))
        brief = (exercise / "instruction.md").read_text(encoding="utf-8").split("\n# ", 1)[1]
        prompt = brief + "\nOffline replay. Use only these NPC responses and policies. Return only the CSV content in chat instead of writing a file. Include confirmed facts and supported derived indicators using descriptive snake_case fields.\n" + policies + "\n" + "\n".join(" | ".join(r) for r in rows)
        (dest / ("move.txt" if relocation else "wfa.txt")).write_text(prompt, encoding="utf-8")
        print(len(prompt), len(rows))
    elif action == "schema" and not relocation:
        import ref_truth
        names = sorted([*ref_truth.PACK, *ref_truth.DERIVED])
        assert all(re.fullmatch("[a-z0-9_]+", name) for name in names)
        prompt = (dest / "wfa.txt").read_text(encoding="utf-8")
        prompt += "\nDiagnostic only. The CSV must contain exactly these fields, one per line: " + ", ".join(names)
        prompt += ". Verify the source mapping and calculations independently before returning the final CSV. If specialists are available, delegate the arithmetic and an independent check to separate specialists. If alone, perform both checks yourself. Use no external tools. Return only field,value CSV."
        (dest / "schema.txt").write_text(prompt, encoding="utf-8")
    elif action == "grade":
        import verify
        for file in sorted(dest.glob("*.json")):
            data = json.loads(file.read_text(encoding="utf-8"))
            if (data["id"] == "move") != relocation:
                raise ValueError("Evaluador incorrecto")
            text = data["text"] if data["status"] == "completed" else ""
            if data["id"].startswith("ob"):
                task_data = ob["build_composite_task"](int(data["id"][-1]))
                grade = ob["score_decomposition"](ob["_parse_steps"](text), task_data)
            else:
                folder = dest / file.stem
                folder.mkdir(exist_ok=True)
                (folder / "handover_pack.csv").write_text(text.strip(), encoding="utf-8")
                grade = verify.grade(dest / "state.db", folder)
            data["grade"] = grade
            file.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
            print(file.stem, grade.get("G", grade.get("final_correct")))
