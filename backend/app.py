"""
IRIS — Integration server (Person 3)
Connects the three parts of the project:
  Person 1 -> eye_tracker.py   (camera + eye tracking)
  Person 2 -> mouse_control.py (moves and clicks the mouse)
  Person 3 -> frontend/        (Dashboard, Settings, Virtual Keyboard) + this file

Run:  python backend/app.py   then open http://127.0.0.1:5000
"""
import json
import os
import threading
import time

from flask import Flask, Response, jsonify, request, send_from_directory

BASE = os.path.dirname(os.path.abspath(__file__))
FRONT = os.path.join(BASE, "..", "frontend")
SETTINGS_FILE = os.path.join(BASE, "settings.json")

DEFAULTS = {"sensitivity": 5, "cursor_speed": 5, "dwell_time": 1000,
            "sound": True, "click_method": "dwell"}

# ------------------------------------------------------------------
# Teammates' modules. If a file is missing, the server still runs
# and the Dashboard shows "Module missing".
#
# Person 1 must provide in backend/eye_tracker.py:
#   start()                -> open the camera
#   stop()                 -> release the camera
#   get_eye_data()         -> dict: face(bool), x(0..1), y(0..1),
#                             blink(bool), direction(str), fps(float)
#   get_frame()            -> latest frame as JPEG bytes (or None)
#
# Person 2 must provide in backend/mouse_control.py:
#   move_cursor(x, y, settings)   x, y are 0..1 of the screen
#   click()
# ------------------------------------------------------------------
try:
    import eye_tracker
except Exception as e:
    eye_tracker = None
    print("[iris] eye_tracker.py not loaded:", e)

try:
    import mouse_control
except Exception as e:
    mouse_control = None
    print("[iris] mouse_control.py not loaded:", e)


def load_settings():
    try:
        with open(SETTINGS_FILE, encoding="utf-8") as f:
            return {**DEFAULTS, **json.load(f)}
    except Exception:
        return dict(DEFAULTS)


settings = load_settings()
state = {"running": False, "clicks": 0, "blinks": 0, "last": {}}
lock = threading.Lock()


# ------------------------- control loop ---------------------------
def control_loop():
    """Reads eye data from Person 1 and drives Person 2's mouse."""
    dwell_start, dwell_pos, was_blink, blink_start = None, None, False, 0
    while state["running"]:
        try:
            d = eye_tracker.get_eye_data() or {}
        except Exception as e:
            print("[iris] eye error:", e)
            d = {}
        with lock:
            state["last"] = d
        now = time.time()

        if d.get("face") and mouse_control:
            x, y = float(d.get("x", .5)), float(d.get("y", .5))
            try:
                mouse_control.move_cursor(x, y, settings)
            except Exception as e:
                print("[iris] mouse error:", e)

            method = settings["click_method"]
            # dwell: gaze stays inside a small circle for dwell_time
            if method in ("dwell", "both"):
                if dwell_pos and abs(x - dwell_pos[0]) < .03 and abs(y - dwell_pos[1]) < .03:
                    if now - dwell_start >= settings["dwell_time"] / 1000:
                        do_click()
                        dwell_start = now + 0.6  # short pause before the next click
                else:
                    dwell_pos, dwell_start = (x, y), now

        # blink: eyes closed between 0.3 s and 1.2 s = click
        blink = bool(d.get("blink"))
        if blink and not was_blink:
            blink_start = now
        if not blink and was_blink:
            state["blinks"] += 1
            if settings["click_method"] in ("blink", "both") and .3 <= now - blink_start <= 1.2:
                do_click()
        was_blink = blink

        time.sleep(1 / 30)


def do_click():
    state["clicks"] += 1
    if mouse_control:
        try:
            mouse_control.click()
        except Exception as e:
            print("[iris] click error:", e)


# ----------------------------- routes -----------------------------
app = Flask(__name__, static_folder=FRONT, static_url_path="")


@app.get("/")
def index():
    return send_from_directory(FRONT, "index.html")


@app.get("/api/health")
def health():
    return jsonify(ok=True, eye=eye_tracker is not None,
                   mouse=mouse_control is not None, running=state["running"])


@app.post("/api/start")
def start():
    if eye_tracker is None:
        return jsonify(ok=False, error="eye_tracker.py is missing")
    if not state["running"]:
        try:
            eye_tracker.start()
        except Exception as e:
            return jsonify(ok=False, error=f"Camera error: {e}")
        state.update(running=True, clicks=0, blinks=0)
        threading.Thread(target=control_loop, daemon=True).start()
    return jsonify(ok=True)


@app.post("/api/stop")
def stop():
    state["running"] = False
    if eye_tracker:
        try:
            eye_tracker.stop()
        except Exception:
            pass
    return jsonify(ok=True, clicks=state["clicks"], blinks=state["blinks"])


@app.get("/api/eye")
def eye():
    with lock:
        d = dict(state["last"])
    d.setdefault("face", False)
    d.setdefault("x", .5)
    d.setdefault("y", .5)
    d.setdefault("blink", False)
    d.setdefault("direction", "center")
    d.setdefault("fps", 0)
    d.update(clicks=state["clicks"], blinks=state["blinks"])
    return jsonify(d)


@app.route("/api/settings", methods=["GET", "POST"])
def api_settings():
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        for k in DEFAULTS:
            if k in data:
                settings[k] = data[k]
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(settings, f, indent=2)
        # let Person 1 use sensitivity too, if they support it
        if eye_tracker and hasattr(eye_tracker, "apply_settings"):
            eye_tracker.apply_settings(settings)
    return jsonify(settings)


@app.get("/video_feed")
def video_feed():
    def gen():
        while state["running"]:
            frame = eye_tracker.get_frame() if eye_tracker else None
            if frame:
                yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + frame + b"\r\n"
            time.sleep(1 / 20)
    return Response(gen(), mimetype="multipart/x-mixed-replace; boundary=frame")


if __name__ == "__main__":
    print("IRIS running on http://127.0.0.1:5000")
    app.run(debug=False, threaded=True)
