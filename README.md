# IRIS — UI/UX & Integration (الشخص التالت)

## الملفات
```
frontend/
  index.html      الواجهة كلها: Dashboard + Keyboard + Settings + Help
  css/style.css   الألوان والتصميم
  js/app.js       التفاعل والأزرار + الربط مع السيرفر
backend/
  app.py          سيرفر Flask اللي بيربط أجزاء المشروع
  requirements.txt
```

## التشغيل
```
pip install -r backend/requirements.txt
python backend/app.py
```
وافتح http://127.0.0.1:5000

لو فتحت index.html لوحده من غير سيرفر، بيشتغل Demo: كاميرا المتصفح + حرّك الماوس على مربع الكاميرا كأنه حركة العين.

## المطلوب من الشخص الأول — backend/eye_tracker.py
```python
def start(): ...            # يفتح الكاميرا
def stop(): ...             # يقفلها
def get_eye_data():         # يرجع:
    return {"face": True, "x": 0.5, "y": 0.5,   # x و y من 0 لـ 1
            "blink": False, "direction": "center", "fps": 30}
def get_frame(): ...        # آخر فريم JPEG bytes (لعرض الكاميرا في الـ Dashboard)
def apply_settings(s): ...  # اختياري: s["sensitivity"]
```

## المطلوب من الشخص التاني — backend/mouse_control.py
```python
def move_cursor(x, y, settings): ...  # x و y من 0 لـ 1، settings["cursor_speed"]
def click(): ...
```

السيرفر بياخد بيانات العين من الشخص الأول، ويحرك الماوس بدوال الشخص التاني، ويعمل الضغط بالـ Dwell أو الـ Blink حسب الإعدادات، ويبعت النتايج للـ Dashboard.
