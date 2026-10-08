import runpy

runpy.run_path("/checks/check.py", run_name="__main__")
print("CHECK_TAIL_MARKER")
print("x" * 6000)
