import sys
import runpy

callback = r'''
replacements = {
    b"9aa4c0071c18a64a0ca363f4c7044fbd4bb6c515": b"feat: enhance landing page, dashboards, and backend workflows",
    b"0136c676c8502c3acae76bc4e32b12a3ace01069": b"feat(ai): improve evaluation service and add experiments",
    b"329c6e87662b9d93169aff0259c0bd27f17ea456": b"refactor(server): simplify server configuration",
    b"c50dbc00992452daf3e94c71b1de82c67ec223f5": b"chore: remove deprecated mobile app and debug utilities",
    b"873e2e49f1387601b5914c44b92e651cd996d636": b"fix(server): update CORS configuration",
    b"f10f28c62132426fe03d35c5581dd46544566aed": b"fix(auth): improve authentication and environment configuration",
    b"13da56c301956d9ddfd5bced9014d245004793ac": b"feat(server): improve authentication and API configuration",
    b"671c0cd82c7f6c8705821226ee0a9cf7cfbac5fe": b"chore: update deployment configuration and backend modules",
    b"6903c5616a18644ebb5c8e5fafb4a938bc4183c9": b"chore: remove node_modules from version control",
    b"89ddf6633f3624a54cd24fdb006daadc903f88ce": b"chore: initialize HackFlow AI project structure",
}

new_message = replacements.get(commit.original_id)
if new_message is not None:
    commit.message = new_message + bytes([10])
'''

sys.argv = [
    "git-filter-repo",
    "--force",
    "--refs", "refs/heads/main",
    "--commit-callback", callback
]

runpy.run_module("git_filter_repo", run_name="__main__")
