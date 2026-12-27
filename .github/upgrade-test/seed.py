"""Put a saved chat into the WebView storage of AgyShell 0.6.8, or read the saved state back."""
import json, pathlib, sqlite3, sys, time
root = pathlib.Path.home() / ".local/share/com.mtr.agyshell"
dbs = []
for f in root.rglob("*"):
    if f.is_file() and f.stat().st_size > 0:
        try:
            c = sqlite3.connect(f)
            if c.execute("select count(*) from sqlite_master where name='ItemTable'").fetchone()[0]:
                dbs.append(f)
            c.close()
        except sqlite3.DatabaseError:
            pass
print("localStorage files:", [str(d.relative_to(root)) for d in dbs])
assert dbs, "no localStorage found"
KEY = "agyshell-v2"
now = int(time.time() * 1000)
for db in dbs:
    c = sqlite3.connect(db)
    if sys.argv[1] == "seed":
        state = {"version": 8, "state": {"settings": {"uiLanguage": "fa", "theme": "light"}, "sidebarOpen": True, "sessions": [
            {"id": "old-1", "title": "گفتگوی قدیمی از AgyShell", "taskId": "correct", "createdAt": now, "updatedAt": now, "messages": [
                {"id": "m1", "role": "user", "text": "این پیام پیش از تغییر نام ذخیره شده است.", "timestamp": now},
                {"id": "m2", "role": "assistant", "text": "پاسخ قدیمی", "timestamp": now, "status": "done"}]}]}}
        c.execute("insert or replace into ItemTable(key,value) values(?,?)", (KEY, json.dumps(state, ensure_ascii=False).encode("utf-16-le")))
        c.commit()
    else:
        row = c.execute("select value from ItemTable where key=?", (KEY,)).fetchone()
        st = json.loads(bytes(row[0]).decode("utf-16-le"))["state"]
        print("language:", st["settings"].get("uiLanguage"), "chats:", [s["title"] for s in st.get("sessions", [])])
        assert st["settings"]["uiLanguage"] == "fa" and st["sessions"][0]["id"] == "old-1"
    c.close()
