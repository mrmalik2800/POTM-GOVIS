# ==========================================================
# GOA VOTER INTELLIGENCE SYSTEM (GOVIS)
# server.py  -  ONE Flask app that serves the website AND the
#               data API, both on port 5000.
#
# Previously this project needed TWO servers running at once
# (server.py on :5000 for pages, app.py on :8000 for data).
# That split was the reason edits made on the Dashboard/Family
# pages (flags, follow-ups, remarks, support changes) never
# reached the Excel export - they were only ever saved to the
# browser's localStorage, never sent back to app.py.
#
# Everything now lives in this single file:
#   - Serves index.html, login.html, dashboard.html, etc.
#   - /api/voters        GET   -> full voter list (source of truth)
#   - /api/voter/<epic>  POST  -> update ONE voter (flag, follow up,
#                                 remarks, support/leaning, etc.)
#                                 Writes straight to data/voters.json
#   - /api/voter         PUT   -> add a brand new voter record
#   - /api/upload        POST  -> replace the whole dataset from an
#                                 uploaded Excel/CSV file
#   - /api/export        GET   -> download the LIVE dataset (with all
#                                 flags/remarks/support changes) as an
#                                 .xlsx file
#
# Run with:   python server.py
# Open:       http://127.0.0.1:5000
# ==========================================================

from flask import Flask, request, jsonify, send_file, send_from_directory, session, redirect
import pandas as pd
import json
import os
import re
import shutil
import tempfile
import threading
import bcrypt
from functools import wraps
from datetime import datetime, timedelta
import uuid

try:
    import pdfplumber
    PDF_SUPPORT = True
except ImportError:
    PDF_SUPPORT = False

from db import USE_DB, db_load_collection, db_save_collection, db_seed_if_empty

app = Flask(__name__, static_folder=None)

# ---- SESSION / SECURITY CONFIG ----
# SECRET_KEY should be set as a Render environment variable (Render has
# a "Generate" button for this on the Environment tab) so sessions stay
# valid across restarts and can't be forged. The fallback below only
# exists so the app still runs locally without extra setup.
app.secret_key = os.environ.get("SECRET_KEY", "dev-only-change-me-in-render-env-vars")
if app.secret_key == "dev-only-change-me-in-render-env-vars":
    print("[STARTUP] WARNING: SECRET_KEY is not set. Set one in Render's "
          "Environment tab before sharing this link with others.")

IS_PRODUCTION = os.environ.get("FLASK_DEBUG", "1") != "1"
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,      # JS can't read the session cookie
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=IS_PRODUCTION,  # only sent over HTTPS in production
)
app.permanent_session_lifetime = timedelta(minutes=60)  # auto-logout after 1hr idle

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
UPLOAD_FOLDER = os.path.join(BASE_DIR, "uploads")
EXPORT_FOLDER = os.path.join(BASE_DIR, "exports")
DATABASE = os.path.join(DATA_DIR, "voters.json")
BACKUP_DATABASE = DATABASE + ".bak"  # last known-good copy, used to auto-heal DATABASE if it's ever corrupted
APP_USERS_FILE = os.path.join(DATA_DIR, "app_users.json")
STAFF_USERS_FILE = os.path.join(DATA_DIR, "staff_users.json")

# The actual Excel workbook everyone opens/shares. This file is rewritten
# automatically every time voter data changes anywhere in the app (flag,
# follow-up, remark, support change, new voter, bulk upload) so it is
# always "live" - whoever opens it, on whatever device, always sees the
# current data. No one needs to click Export for the file itself to be
# up to date; Export Excel on the Dashboard/Reports pages just downloads
# a copy of this same live file.
MASTER_EXCEL_PATH = os.path.join(BASE_DIR, "goa_voter_data_master.xlsx")

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(UPLOAD_FOLDER, exist_ok=True)
os.makedirs(EXPORT_FOLDER, exist_ok=True)

if USE_DB:
    db_seed_if_empty("voters", DATABASE, key_field="EPIC No")
    db_seed_if_empty("app_users", APP_USERS_FILE, key_field="EPIC No")

# A simple lock so two quick edits can't clobber each other while
# reading + writing the JSON file.
_data_lock = threading.Lock()


# ==========================================================
# ATOMIC / CRASH-SAFE JSON WRITES
# ----------------------------------------------------------
# Every JSON data file in this app used to be written with a plain
# open(path, "w") + json.dump(). That is NOT safe: if the process is
# killed, crashes, or (as happens routinely in Flask's debug/watchdog
# auto-reloader) gets restarted while that write is still in
# progress, the file is left half-written - which is exactly what
# produces errors like:
#   json.decoder.JSONDecodeError: Expecting value: line ... column ...
# on the NEXT startup, because the file now ends mid-record instead
# of with a closing "]".
#
# atomic_write_json() fixes this: it writes the complete JSON to a
# temporary file first, flushes it to disk, and only then swaps it
# into place with os.replace(). os.replace() is atomic on both
# Windows and Linux - anyone reading the file at that instant sees
# either the complete OLD version or the complete NEW version, never
# a partially-written one. If anything goes wrong mid-write, the
# temp file is discarded and the real file is left untouched.
# ==========================================================

def atomic_write_json(path, data):
    directory = os.path.dirname(path) or "."
    fd, tmp_path = tempfile.mkstemp(dir=directory, prefix=".tmp_", suffix=".json")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, path)
    except Exception:
        try:
            os.remove(tmp_path)
        except OSError:
            pass
        raise


# ==========================================================
# LOAD / SAVE
# ==========================================================

# Older exports/uploads may still use the retired "Without Us" label -
# normalize it to "Not With Us" wherever it shows up (Leaning and
# App_Support_Status columns) so old data still displays correctly.
_LEANING_RENAME = {"Without Us": "Not With Us"}


def normalize_leaning_values(records):
    for r in records:
        for col in ("Leaning", "App_Support_Status"):
            if r.get(col) in _LEANING_RENAME:
                r[col] = _LEANING_RENAME[r[col]]
    return records

def load_data():
    if USE_DB:
        return normalize_leaning_values(db_load_collection("voters"))
    if os.path.exists(DATABASE):
        try:
            with open(DATABASE, "r", encoding="utf-8") as f:
                return normalize_leaning_values(json.load(f))
        except json.JSONDecodeError as e:
            # The live file is corrupted (almost always caused by an
            # interrupted write - see atomic_write_json() above, which
            # prevents this from happening again going forward). Try
            # to self-heal from the last known-good backup instead of
            # crashing every single /api/voters request.
            print(f"[ERROR] {DATABASE} is corrupted ({e}).")
            if os.path.exists(BACKUP_DATABASE):
                try:
                    with open(BACKUP_DATABASE, "r", encoding="utf-8") as bf:
                        data = json.load(bf)
                    atomic_write_json(DATABASE, data)  # repair the primary file
                    print(f"[RECOVERED] Restored {len(data)} voter records from "
                          f"the backup copy ({BACKUP_DATABASE}) and repaired {DATABASE}.")
                    return normalize_leaning_values(data)
                except Exception as backup_error:
                    print(f"[ERROR] Backup copy could also not be read: {backup_error}")
            raise
    return []


def save_data(data):
    if USE_DB:
        db_save_collection("voters", data, key_field="EPIC No")
    else:
        # Refresh the backup copy from the CURRENT (still-good) file
        # before overwriting it, so load_data() always has something
        # to recover from if a write is ever interrupted.
        if os.path.exists(DATABASE):
            try:
                shutil.copyfile(DATABASE, BACKUP_DATABASE)
            except Exception as e:
                print(f"[WARN] Could not refresh {BACKUP_DATABASE}: {e}")
        atomic_write_json(DATABASE, data)
    # Keep the live master Excel workbook in sync with every save, on
    # every device that hits this server - see MASTER_EXCEL_PATH above.
    sync_master_excel(data)


def sync_master_excel(voters):
    """Rewrites MASTER_EXCEL_PATH from the given voter list so the actual
    .xlsx file on disk always mirrors the live dataset. Never raises -
    a failure here (e.g. file locked because someone has it open) should
    never break a flag/remark/leaning save."""
    try:
        df = pd.DataFrame(voters)
        preferred = ["Name", "Father / Husband Name", "Surname", "Age", "Gender",
                     "House No", "Villages", "Booth no.", "EPIC No", "Voter_ID",
                     "Leaning", "Party", "Flag", "Flag_Date", "Follow_Up", "Remarks", "Priority",
                     "AI_Score", "Data_Verification_Status", "Status", "Mobile_No"]
        ordered = [c for c in preferred if c in df.columns]
        ordered += [c for c in df.columns if c not in ordered]
        if ordered:
            df = df[ordered]
        df.to_excel(MASTER_EXCEL_PATH, index=False)
        # Also refresh the downloadable copy so /api/export never needs a
        # separate write step.
        df.to_excel(os.path.join(EXPORT_FOLDER, "Voter_Report.xlsx"), index=False)
    except Exception as e:
        print(f"[WARN] Could not sync live Excel file: {e}")


# ---- STARTUP DIAGNOSTIC ----
# Prints straight to the Render/terminal logs on every boot so it's
# obvious immediately whether voters.json made it into the deploy.
# Uses load_data() so a corrupted file (e.g. from before this
# atomic-write fix was applied) is auto-repaired from its backup
# copy right away, instead of erroring on every request.
if os.path.exists(DATABASE):
    try:
        _records = load_data()
        print(f"[STARTUP] Found {DATABASE} with {len(_records)} voter records.")
    except Exception as _e:
        print(f"[STARTUP] {DATABASE} exists but could not be read (and no usable "
              f"backup was found either): {_e}")
else:
    print(f"[STARTUP] WARNING: {DATABASE} does NOT exist. "
          f"/api/voters will return an empty list until it's added.")

# Make sure the live Excel workbook exists and is current the moment the
# server starts, not just after the first edit.
try:
    sync_master_excel(load_data())
except Exception as _e:
    print(f"[WARN] Could not build the live Excel file at startup: {_e}")


# ----- APP USER REGISTRATIONS (people who register to use the app,
#       not the voter database) -----------------------------------

def load_app_users():
    if USE_DB:
        return db_load_collection("app_users")
    if os.path.exists(APP_USERS_FILE):
        with open(APP_USERS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def save_app_users(data):
    if USE_DB:
        db_save_collection("app_users", data, key_field="EPIC No")
        return
    atomic_write_json(APP_USERS_FILE, data)


# ----- STAFF LOGIN ACCOUNTS (admin / booth / worker) --------------
# Kept as a JSON file (not the database) since these 3 accounts are
# fixed at deploy time and password hashes are safe to keep in the
# repo - unlike voter data, they don't need Postgres to stay safe.

def load_staff_users():
    if os.path.exists(STAFF_USERS_FILE):
        with open(STAFF_USERS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def verify_staff_login(username, password, role):
    """
    Checks two sources, in order:
      1. The 3 fixed staff accounts (admin / booth / worker) in
         data/staff_users.json. These are never subject to the
         approval gate below - only self-registered accounts are.
      2. Self-registered accounts created via mobile OTP registration
         (data/app_users.json / Postgres) - these log in with their
         Mobile No as the username and the password they chose at
         registration, as whichever role (Field Worker or Booth
         Officer) they picked on the registration form.

    Return value - one of three shapes, so the caller (api_login) can
    tell exactly what happened:
      - dict  -> credentials correct AND account approved -> log in.
      - str   -> credentials correct but the account is NOT approved
                 yet. The string is the Admin-set Status ("Pending"
                 or "Rejected") so the caller can show the right
                 message.
      - None  -> username/password/role did not match anything.
    """
    username = (username or "").strip()
    role = (role or "").strip()

    for u in load_staff_users():
        if u["username"] == username and u["role"] == role:
            if bcrypt.checkpw(password.encode("utf-8"), u["password_hash"].encode("utf-8")):
                return {"username": u["username"], "role": u["role"]}

    if role in ("Field Worker", "Booth Officer"):
        for u in load_app_users():
            if (str(u.get("Mobile No", "")).strip() == username
                    and u.get("Role") == role
                    and "password_hash" in u):
                if bcrypt.checkpw(password.encode("utf-8"), u["password_hash"].encode("utf-8")):
                    # Registrations made before this Admit/Allow feature
                    # existed have no "Status" field at all - treat those
                    # as already-approved so nobody who could already log
                    # in gets locked out retroactively. Only NEW
                    # registrations (which now always start as
                    # "Pending" - see api_register) are gated.
                    status = u.get("Status", "Approved")
                    if status != "Approved":
                        return status
                    return {"username": username, "role": role}

    return None


# ----- ACTIVITY LOG (who changed what, for the Admin) --------------
# Every flag / follow-up / support / remark change made from Family
# Search, Booth Analysis, Assembly Analysis or the Dashboard is
# recorded here with the logged-in username, their role, which voter
# was touched, and the before/after value - so an Admin can see
# exactly what each Field Worker / Booth Officer has been doing.

ACTIVITY_LOG_FILE = os.path.join(DATA_DIR, "activity_log.json")
ACTIVITY_LOG_MAX_ENTRIES = 3000

# Only these voter-record fields are worth showing to the Admin as
# "activity" - Remarks changes are logged too but the field itself
# isn't diffed character by character, just noted as edited. Party and
# Mobile_No are included so the Admin can see exactly which party a
# voter was marked as supporting (BJP / Congress / AAP / RGP / etc.)
# and whenever a mobile number is added or changed for a voter.
TRACKED_FIELDS = {"Leaning", "Party", "Flag", "Follow_Up", "Remarks",
                   "Mobile_No", "Data_Verification_Status", "Flag_Date"}

# Friendly labels shown in the "Field Changed" column of the Activity
# Log on Settings, instead of the raw internal column names.
FIELD_LABELS = {
    "Leaning": "Support Status",
    "Party": "Party Supporting",
    "Flag": "Flag",
    "Follow_Up": "Follow Up",
    "Remarks": "Remarks",
    "Mobile_No": "Mobile Number",
    "Data_Verification_Status": "Verification Status",
    "Flag_Date": "Flag Date",
}


def _log_display_value(field, value):
    """Shortens long free-text values (Remarks) so the Activity Log
    table stays readable; every other field is shown in full."""
    text = "" if value is None else str(value)
    if field == "Remarks" and len(text) > 80:
        return text[:80] + "..."
    return text


def load_activity_log():
    if USE_DB:
        return db_load_collection("activity_log")
    if os.path.exists(ACTIVITY_LOG_FILE):
        with open(ACTIVITY_LOG_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def save_activity_log(entries):
    # Keep the file from growing forever - only the most recent
    # ACTIVITY_LOG_MAX_ENTRIES changes are kept.
    entries = entries[-ACTIVITY_LOG_MAX_ENTRIES:]
    if USE_DB:
        db_save_collection("activity_log", entries)
        return
    atomic_write_json(ACTIVITY_LOG_FILE, entries)


def log_activity(voter_before, patch, epic):
    """Records one row per changed, tracked field. Every row also
    carries the voter's Remarks, Mobile Number, and Supporting Party
    (BJP if With Us, the specific opposition party if Not With Us and
    one has been chosen, or blank/Neutral otherwise) AS OF the moment
    of this change - so the Admin can see who the voter supports and
    how to reach them without having to open the voter record."""
    username = session.get("username", "unknown")
    role = session.get("role", "unknown")
    voter_before = voter_before or {}
    voter_name = voter_before.get("Name", "")
    # The voter's state right after this patch is applied - used for
    # the Remarks / Mobile Number / Supporting Party context columns
    # so they always reflect the up-to-date value, even when the
    # change being logged is to some other field (e.g. Flag).
    voter_after = dict(voter_before)
    voter_after.update(patch)

    remarks = _log_display_value("Remarks", voter_after.get("Remarks", ""))
    mobile_number = voter_after.get("Mobile_No", "") or ""
    if voter_after.get("Leaning") == "With Us":
        supporting_party = "BJP"
    else:
        supporting_party = voter_after.get("Party", "") or ""
    # Snapshot of this voter's Flag + Leaning AS OF this change, so the
    # Settings -> Activity Log table can colour each row (Flagged =
    # purple, With Us = green, Not With Us = red) without needing to
    # cross-reference the current (possibly since-changed) voter list.
    flag_snapshot = voter_after.get("Flag", "No") or "No"
    leaning_snapshot = voter_after.get("Leaning", "Neutral") or "Neutral"

    changes = []
    for field, new_value in patch.items():
        if field not in TRACKED_FIELDS:
            continue
        old_value = voter_before.get(field, "")
        if str(old_value) == str(new_value):
            continue
        changes.append({
            "timestamp": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "username": username,
            "role": role,
            "epic": epic,
            "voter_name": voter_name,
            "field": field,
            "field_label": FIELD_LABELS.get(field, field),
            "old_value": _log_display_value(field, old_value),
            "new_value": _log_display_value(field, new_value),
            "remarks": remarks,
            "mobile_number": mobile_number,
            "supporting_party": supporting_party,
            "flag": flag_snapshot,
            "leaning": leaning_snapshot,
        })
    if not changes:
        return
    log = load_activity_log()
    log.extend(changes)
    save_activity_log(log)


# ----- AI PREDICTION HISTORY ----------------------------------------
# Every file dropped on the AI Prediction page (Excel/CSV/PDF) is kept
# here - filename, verdict, the percentage split, the AI-generated
# Recommended Points, and a free-text Remarks box the Admin can fill
# in with their own notes on that specific analysis. This means old
# uploads and their recommendations are never lost on refresh, and any
# remarks typed in are saved straight back to this file.

AI_PREDICTIONS_FILE = os.path.join(DATA_DIR, "ai_predictions.json")
AI_PREDICTIONS_MAX_ENTRIES = 200


def load_ai_predictions():
    if USE_DB:
        return db_load_collection("ai_predictions")
    if os.path.exists(AI_PREDICTIONS_FILE):
        with open(AI_PREDICTIONS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return []


def save_ai_predictions(entries):
    # Keep the file from growing forever - only the most recent
    # AI_PREDICTIONS_MAX_ENTRIES analyses are kept.
    entries = entries[-AI_PREDICTIONS_MAX_ENTRIES:]
    if USE_DB:
        db_save_collection("ai_predictions", entries, key_field="id")
        return
    atomic_write_json(AI_PREDICTIONS_FILE, entries)


# ----- ACCESS CONTROL DECORATORS -----------------------------------

def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if "username" not in session:
            if request.path.startswith("/api/"):
                return jsonify({"status": "error", "message": "Login required"}), 401
            return redirect("/login.html")
        return view(*args, **kwargs)
    return wrapped


def admin_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if "username" not in session:
            if request.path.startswith("/api/"):
                return jsonify({"status": "error", "message": "Login required"}), 401
            return redirect("/login.html")
        if session.get("role") != "Admin":
            return jsonify({"status": "error", "message": "Admins only"}), 403
        return view(*args, **kwargs)
    return wrapped


# ==========================================================
# STATIC PAGES  (html / css / js / images / data files)
# ==========================================================

PUBLIC_FILES = {"login.html", "register.html", "index.html", "login.js", "register.js", "style.css"}
BLOCKED_PREFIXES = ("data/", "uploads/", "exports/", ".git", "server.py", "db.py",
                     "requirements.txt", "Procfile", "render.yaml", ".gitignore",
                     "README_FIXES.txt", "convert_csv_to_json.py",
                     "goa_voter_data_master.xlsx", "goa_voter_app_TESTDATA_with_leaning.csv")

# ----- ROLE-BASED PAGE ACCESS ---------------------------------------
# Field Worker / Booth Officer logins are restricted to Family Search,
# Booth Analysis and Assembly Analysis only. Dashboard, Reports, AI
# Prediction, 2022 Results, Strategic Report and Settings are for the
# Admin login only. This list blocks both the .html page itself and
# its companion .js file so the restriction can't be bypassed by
# loading the script directly.
ADMIN_ONLY_FILES = {
    "dashboard.html", "dashboard.js",
    "reports.html", "reports.js",
    "ai.html", "ai.js", "ai_engine.js",
    "results.html", "results.js",
    "report.html", "report.js",
    "settings.html", "settings.js",
}
# Field Worker logins are restricted to Family Search only. Booth
# Officer logins get Booth Analysis, Assembly Analysis and Party
# Support, but not Family Search. Both restrictions block the .html
# page itself and its companion .js file so they can't be bypassed
# by loading the script directly.
FIELD_WORKER_BLOCKED_FILES = {
    "booth.html", "booth.js",
    "village.html", "village.js",
    "party.html", "party.js",
}
BOOTH_OFFICER_BLOCKED_FILES = {
    "family.html", "family.js",
}
# Where a restricted role lands after login / when it tries to open a
# page it can't reach directly by URL.
DEFAULT_LANDING_PAGE = {
    "Admin": "dashboard.html",
    "Booth Officer": "booth.html",
    "Field Worker": "family.html",
}


@app.route("/")
def home():
    return send_from_directory(BASE_DIR, "login.html")


@app.route("/<path:file>")
def files(file):
    # Source code, config, and the raw data files must NEVER be
    # reachable directly - only through the /api/... routes above.
    if file.startswith(BLOCKED_PREFIXES) or file in BLOCKED_PREFIXES:
        return jsonify({"status": "error", "message": "Not found"}), 404

    if file in PUBLIC_FILES or file.startswith("assets/"):
        return send_from_directory(BASE_DIR, file)

    # Everything else (dashboard.html, family.js, images, ...) requires
    # a logged-in session.
    if "username" not in session:
        if file.endswith(".html"):
            return redirect("/login.html")
        return jsonify({"status": "error", "message": "Login required"}), 401

    role = session.get("role")

    # Field Worker / Booth Officer accounts can't reach admin-only pages,
    # even by typing the URL directly.
    if file in ADMIN_ONLY_FILES and role != "Admin":
        landing = DEFAULT_LANDING_PAGE.get(role, "family.html")
        if file.endswith(".html"):
            return redirect("/" + landing)
        return jsonify({"status": "error", "message": "Admins only"}), 403

    # Field Worker -> Family Search only.
    if role == "Field Worker" and file in FIELD_WORKER_BLOCKED_FILES:
        if file.endswith(".html"):
            return redirect("/family.html")
        return jsonify({"status": "error", "message": "Not available for Field Worker logins"}), 403

    # Booth Officer -> Booth Analysis / Assembly Analysis / Party Support,
    # not Family Search.
    if role == "Booth Officer" and file in BOOTH_OFFICER_BLOCKED_FILES:
        if file.endswith(".html"):
            return redirect("/booth.html")
        return jsonify({"status": "error", "message": "Not available for Booth Officer logins"}), 403

    return send_from_directory(BASE_DIR, file)


# ==========================================================
# API - LOGIN / LOGOUT
# ==========================================================

@app.route("/api/login", methods=["POST"])
def api_login():
    payload = request.get_json(force=True, silent=True) or {}
    result = verify_staff_login(
        payload.get("username"), payload.get("password"), payload.get("role")
    )

    if isinstance(result, dict):
        user = result
        session.clear()
        session.permanent = True
        session["username"] = user["username"]
        session["role"] = user["role"]
        return jsonify({"status": "success", "role": user["role"]})

    if isinstance(result, str):
        # Correct password, but an Admin has not approved this
        # registration yet (or has rejected it) - see the Admit/Allow
        # feature on the Settings page.
        if result == "Rejected":
            message = ("Your registration was rejected by the Admin. "
                       "Please contact the Admin for details.")
        else:
            message = ("Your registration is pending Admin approval. "
                       "Please wait for the Admin to approve your account "
                       "in Settings before logging in.")
        return jsonify({"status": "error", "message": message, "pending": True}), 403

    return jsonify({"status": "error", "message": "Invalid Login Details"}), 401


@app.route("/api/logout", methods=["POST"])
def api_logout():
    session.clear()
    return jsonify({"status": "success"})


# ==========================================================
# API - GET ALL VOTERS  (always the live, up to date dataset)
# ==========================================================

@app.route("/api/voters")
@login_required
def api_voters():
    return jsonify(load_data())


# ==========================================================
# API - UPDATE ONE VOTER (flag / follow up / remarks / leaning)
# ==========================================================

@app.route("/api/voter/<epic>", methods=["POST"])
@login_required
def api_update_voter(epic):
    patch = request.get_json(force=True, silent=True) or {}

    with _data_lock:
        voters = load_data()
        found = None

        for voter in voters:
            if str(voter.get("EPIC No", "")).strip() == str(epic).strip():
                voter_before = dict(voter)  # snapshot for the activity log

                # The moment a voter is flagged, auto-fill today's date/time
                # into Flag_Date - unless the caller already sent one (a
                # manual edit from the Flag Date box) or one is already
                # saved on the record (don't clobber it on a re-flag).
                if patch.get("Flag") == "Yes" and not patch.get("Flag_Date") and not voter_before.get("Flag_Date"):
                    patch["Flag_Date"] = datetime.now().strftime("%d-%m-%Y %H:%M")

                voter.update(patch)
                found = voter
                break

        if found is None:
            return jsonify({"status": "error", "message": "Voter not found"}), 404

        save_data(voters)
        log_activity(voter_before, patch, epic)

    return jsonify({"status": "success", "voter": found})


# ==========================================================
# API - ADD A NEW VOTER  (used by Settings -> Add Voter)
# ==========================================================

@app.route("/api/voter", methods=["PUT"])
@login_required
def api_add_voter():
    voter = request.get_json(force=True, silent=True) or {}

    defaults = {
        "Leaning": "Neutral",
        "Flag": "No",
        "Follow_Up": "No",
        "Remarks": "",
        "AI_Score": "0",
        "Priority": "LOW",
        "Data_Verification_Status": "Pending",
    }
    for k, v in defaults.items():
        voter.setdefault(k, v)

    with _data_lock:
        voters = load_data()
        voters.append(voter)
        save_data(voters)

    return jsonify({"status": "success", "voter": voter, "total": len(voters)})


# ==========================================================
# API - MOBILE OTP REGISTRATION
#   Step 1: POST /api/send_otp    {mobile}          -> sends a 6-digit code
#   Step 2: POST /api/verify_otp  {mobile, otp}      -> confirms the code
#   Step 3: POST /api/register    {..., password}    -> creates the account
#            (only allowed once step 2 has succeeded for that mobile)
#
#   After registration, the person logs in with:
#     Username = their Mobile No
#     Password = the password they chose in step 3
#     Role     = whichever they picked at registration
#                (Field Worker or Booth Officer)
# ==========================================================

import random

_otp_store = {}          # mobile -> {"otp": "123456", "expires_at": dt, "verified": bool}
OTP_VALID_MINUTES = 5
OTP_VERIFIED_WINDOW_MINUTES = 15  # how long they have to finish step 3 after verifying


def send_sms(mobile, otp):
    """
    DEMO MODE ONLY - no real SMS gateway is wired up yet.
    This just logs the OTP to the server console so you can test the
    flow end-to-end. To go live, replace the body of this function
    with a call to an SMS provider such as Fast2SMS, MSG91, or
    Twilio (all have simple Python/HTTP APIs and Indian coverage).
    """
    print(f"[DEMO SMS] OTP for {mobile} is {otp} (would be sent via SMS in production)")


@app.route("/api/send_otp", methods=["POST"])
def api_send_otp():
    payload = request.get_json(force=True, silent=True) or {}
    mobile = str(payload.get("mobile", "")).strip()

    if not re.match(r"^[0-9]{10}$", mobile):
        return jsonify({"status": "error", "message": "Enter a valid 10-digit mobile number"}), 400

    with _data_lock:
        if any(str(u.get("Mobile No", "")).strip() == mobile for u in load_app_users()):
            return jsonify({"status": "error", "message": "This mobile number is already registered"}), 409

        otp = f"{random.randint(0, 999999):06d}"
        _otp_store[mobile] = {
            "otp": otp,
            "expires_at": datetime.now() + timedelta(minutes=OTP_VALID_MINUTES),
            "verified": False,
        }

    send_sms(mobile, otp)

    response = {"status": "success", "message": f"OTP sent to {mobile}"}
    # DEMO ONLY: echo the OTP back so you can test without a real SMS
    # gateway connected yet. Remove this line once send_sms() is wired
    # up to a real provider, so the OTP is never exposed in the response.
    response["demo_otp"] = otp
    return jsonify(response)


@app.route("/api/verify_otp", methods=["POST"])
def api_verify_otp():
    payload = request.get_json(force=True, silent=True) or {}
    mobile = str(payload.get("mobile", "")).strip()
    otp = str(payload.get("otp", "")).strip()

    entry = _otp_store.get(mobile)
    if not entry:
        return jsonify({"status": "error", "message": "Request an OTP first"}), 400
    if datetime.now() > entry["expires_at"]:
        del _otp_store[mobile]
        return jsonify({"status": "error", "message": "OTP expired, please request a new one"}), 400
    if entry["otp"] != otp:
        return jsonify({"status": "error", "message": "Incorrect OTP"}), 400

    entry["verified"] = True
    entry["expires_at"] = datetime.now() + timedelta(minutes=OTP_VERIFIED_WINDOW_MINUTES)
    return jsonify({"status": "success", "message": "Mobile number verified"})


# ==========================================================
# API - APP USER REGISTRATION (step 3, after OTP verification)
#   EPIC No, Mobile No, Booth No and Password are mandatory.
#   Name, Gender, Age and Assembly are optional.
#   Saved to data/app_users.json (or Postgres) so Admins can see
#   who has registered (Settings page). Password is bcrypt-hashed,
#   never stored or shown in plain text.
# ==========================================================

@app.route("/api/register", methods=["POST"])
def api_register():
    payload = request.get_json(force=True, silent=True) or {}

    epic = str(payload.get("EPIC No", "")).strip()
    mobile = str(payload.get("Mobile No", "")).strip()
    booth = str(payload.get("Booth No", "")).strip()
    password = str(payload.get("password", ""))
    role = str(payload.get("Role", "")).strip()

    if role not in ("Field Worker", "Booth Officer"):
        role = "Field Worker"

    if not epic or not mobile or not booth:
        return jsonify({
            "status": "error",
            "message": "EPIC No, Mobile No and Booth No are mandatory"
        }), 400

    if len(password) < 6:
        return jsonify({"status": "error", "message": "Password must be at least 6 characters"}), 400

    otp_entry = _otp_store.get(mobile)
    if not otp_entry or not otp_entry.get("verified") or datetime.now() > otp_entry["expires_at"]:
        return jsonify({
            "status": "error",
            "message": "Please verify your mobile number with an OTP first"
        }), 400

    with _data_lock:
        app_users = load_app_users()

        if any(str(u.get("EPIC No", "")).strip().lower() == epic.lower() for u in app_users):
            return jsonify({"status": "error", "message": "This EPIC No is already registered"}), 409
        if any(str(u.get("Mobile No", "")).strip() == mobile for u in app_users):
            return jsonify({"status": "error", "message": "This mobile number is already registered"}), 409

        password_hash = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

        record = {
            "Name": str(payload.get("Name", "")).strip(),
            "EPIC No": epic,
            "Gender": str(payload.get("Gender", "")).strip(),
            "Age": str(payload.get("Age", "")).strip(),
            "Mobile No": mobile,
            "Assembly": str(payload.get("Assembly", "")).strip(),
            "Booth No": booth,
            "Role": role,
            "password_hash": password_hash,
            "Registered_On": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            # New registrations always start Pending - an Admin must
            # Allow (or Reject) them from Settings before they can log
            # in. See verify_staff_login() / api_set_app_user_status().
            "Status": "Pending",
        }

        app_users.append(record)
        save_app_users(app_users)

    del _otp_store[mobile]

    public_record = {k: v for k, v in record.items() if k != "password_hash"}
    return jsonify({"status": "success", "user": public_record, "total": len(app_users)})


# ==========================================================
# API - GET ALL REGISTERED APP USERS (Settings page uses this
#   to show who has registered to use the app). Password hashes
#   are stripped out before this ever leaves the server.
# ==========================================================

@app.route("/api/app_users")
@admin_required
def api_app_users():
    users = load_app_users()
    safe_users = []
    for u in users:
        safe = {k: v for k, v in u.items() if k != "password_hash"}
        # Registrations made before the Admit/Allow feature existed
        # have no Status field - show those as Approved (they could
        # already log in, so nothing changes for them).
        safe.setdefault("Status", "Approved")
        safe_users.append(safe)
    return jsonify(safe_users)


# ==========================================================
# API - ADMIT / ALLOW (or reject) A REGISTERED APP USER
#   New Field Worker / Booth Officer registrations start out
#   "Pending" (see api_register) and cannot log in until an Admin
#   sets their Status to "Approved" here, from Settings -> Registered
#   App Users. An Admin can also Reject a registration, or move
#   someone back to Pending.
# ==========================================================

@app.route("/api/app_users/<mobile>/status", methods=["POST"])
@admin_required
def api_set_app_user_status(mobile):
    payload = request.get_json(force=True, silent=True) or {}
    new_status = str(payload.get("Status", "")).strip()

    if new_status not in ("Approved", "Pending", "Rejected"):
        return jsonify({
            "status": "error",
            "message": "Status must be Approved, Pending or Rejected"
        }), 400

    with _data_lock:
        users = load_app_users()
        found = None
        for u in users:
            if str(u.get("Mobile No", "")).strip() == str(mobile).strip():
                u["Status"] = new_status
                found = u
                break

        if found is None:
            return jsonify({"status": "error", "message": "Registered user not found"}), 404

        save_app_users(users)

    public_record = {k: v for k, v in found.items() if k != "password_hash"}
    return jsonify({"status": "success", "user": public_record})


# ==========================================================
# API - ACTIVITY LOG (Admin only)
#   Every flag / follow-up / support / remark change made by any
#   logged-in user, newest first, so the Admin can see exactly what
#   each Field Worker / Booth Officer has been doing.
# ==========================================================

@app.route("/api/activity_log")
@admin_required
def api_activity_log():
    log = load_activity_log()
    return jsonify(list(reversed(log)))


# ==========================================================
# API - UPLOAD EXCEL / CSV (replaces the dataset)
# ==========================================================

@app.route("/api/upload", methods=["POST"])
@admin_required
def api_upload():
    if "file" not in request.files:
        return jsonify({"status": "error", "message": "No file uploaded"}), 400

    file = request.files["file"]
    path = os.path.join(UPLOAD_FOLDER, file.filename)
    file.save(path)

    if file.filename.lower().endswith(".csv"):
        df = pd.read_csv(path)
    else:
        df = pd.read_excel(path)

    df.columns = [str(x).strip() for x in df.columns]

    required_columns = {
        "Leaning": "Neutral",
        "Flag": "No",
        "Follow_Up": "No",
        "Remarks": "",
        "AI_Score": 0,
        "Priority": "LOW",
    }
    for c, v in required_columns.items():
        if c not in df.columns:
            df[c] = v

    df = df.fillna("")
    records = normalize_leaning_values(df.to_dict(orient="records"))

    with _data_lock:
        save_data(records)

    return jsonify({"status": "success", "records": len(records)})


# ==========================================================
# API - AI PREDICTION FROM AN UPLOADED EXCEL/CSV
#   Used by the drag-and-drop box on the AI Prediction page.
#   This does NOT touch the live dataset (use Settings -> Backup/
#   Restore or /api/upload for that) - it just analyzes whatever
#   file was dropped and returns a Good/Risk verdict, the
#   percentage split, and a tailored set of recommendation bullets.
# ==========================================================

def _build_ai_bullets(verdict, support_pct, neutral_pct, against_pct):
    if verdict == "Safe Position":
        return [
            f"Support base is strong at {support_pct}% - lock this in with regular volunteer contact so it doesn't drift to Neutral.",
            f"{neutral_pct}% are still Neutral - target them first, they're the fastest voters to convert while sentiment is in your favour.",
            "Prioritise turnout planning (booth-level transport, reminder calls) since the numbers favour a win if these voters actually vote.",
            "Use verified supporters as local influencers for door-to-door visits in swing houses.",
            f"Keep an eye on the {against_pct}% Not With Us group - isolate the reasons (via Remarks/Follow-Up) so it doesn't grow.",
            "Repeat this analysis after every data refresh to confirm the lead is holding, not shrinking.",
        ]
    else:
        return [
            f"Opposition sentiment is high at {against_pct}% - this is a Risk Position and needs an active response, not routine follow-up.",
            "Run door-to-door visits in the booths with the most 'Not With Us' and 'Flagged' voters first.",
            f"{neutral_pct}% Neutral voters are the real battleground - prioritise them over trying to flip firm opposition.",
            "Identify the 2-3 highest-population houses driving the opposition and resolve their specific local issues directly.",
            "Increase Follow-Up frequency and log outcomes in Remarks so the next upload shows whether the approach is working.",
            "Re-run this prediction weekly during the campaign to check whether the Risk percentage is trending down.",
        ]


def _verdict_from_pcts(support_pct, against_pct):
    # Simple head-to-head comparison: whichever side has more voters wins.
    # A tie is treated as Risk (not yet a confirmed lead).
    return "Safe Position" if support_pct > against_pct else "Risk Position"


def _save_prediction_entry(result):
    """Appends one AI Prediction analysis (verdict, split, Recommended
    Points) to the persistent history so it survives a refresh, and
    gives it an id + empty Remarks box the Admin can fill in later via
    /api/ai_predictions/<id>/remarks."""
    entry = dict(result)
    entry["id"] = uuid.uuid4().hex[:12]
    entry["uploaded_by"] = session.get("username", "unknown")
    entry["uploaded_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    entry["remarks"] = ""

    history = load_ai_predictions()
    history.append(entry)
    save_ai_predictions(history)
    return entry


# ----------------------------------------------------------------------
# PDF PARSING - best-effort extraction of a With Us / Neutral / Not With
# Us style sentiment split out of a strategic report / score-card PDF
# (e.g. an MLA scorecard with a VERY GOOD / MODERATE / VERY POOR / NO
# RESPONSE / POOR approval breakdown), plus a few bonus data points if
# they're present (constituency name, MLA score, names flagged in the
# report as threats/assets).
# ----------------------------------------------------------------------

_PDF_SENTIMENT_HEADER = re.compile(
    r"VERY\s+GOOD\s+MODERATE\s+VERY\s+POOR\s+NO\s+RESPONSE\s+POOR", re.IGNORECASE
)
_PDF_PCT_TOKEN = re.compile(r"(\d{1,3}(?:\.\d+)?)\s*%|(—|-{1,2})")
_PDF_RESPONDENTS = re.compile(r"Survey\s*-\s*(\d+)\s*respondents", re.IGNORECASE)
_PDF_SCORE = re.compile(r"(\d{1,3})\s*\n?\s*GRADE\b", re.IGNORECASE)
_PDF_GRADE = re.compile(r"GRADE[\s\S]{0,40}?\n\s*([A-D][+-]?)\s*\n")
_PDF_CONSTITUENCY = re.compile(r"([A-Z][A-Z\s]+?)\s+ASSEMBLY CONSTITUENCY")
_PDF_NAME_LABEL_LINE = re.compile(r"^(Dr\.\s)?[A-Z][a-zA-Z.]*(\s[A-Z][a-zA-Z.]*){1,3}$")
_PDF_NAME_NOISE = {"POSITIVE", "INDICATOR", "INTERNAL", "DRIFT", "NETWORK", "CONSOLIDATION",
                    "RADAR", "THREAT", "WEAK", "STRUCTURAL", "MASSES"}
_RISK_WORDS = ("threat", "challenger", "risk", "drift", "leakage", "disrupt", "weak", "underestimate")
_STRENGTH_WORDS = ("anchor", "enabler", "fortress", "structural", "majority", "secure",
                    "strength", "strong", "delivery", "protect", "positive", "dominant", "irreplaceable")


def _extract_pdf_sentiment(text):
    """Look for the VERY GOOD / MODERATE / VERY POOR / NO RESPONSE / POOR
    approval breakdown and turn it into With Us / Neutral / Not With Us
    percentages. Returns (support_pct, neutral_pct, against_pct) or
    (None, None, None) if that block isn't present."""
    m = _PDF_SENTIMENT_HEADER.search(text)
    if not m:
        return None, None, None

    window = text[m.end():m.end() + 200]
    tokens = _PDF_PCT_TOKEN.findall(window)[:5]
    if len(tokens) < 5:
        return None, None, None

    values = []
    for pct, dash in tokens:
        values.append(float(pct) if pct else 0.0)

    very_good, moderate, very_poor, no_response, poor = values
    support_pct = round(very_good, 1)
    neutral_pct = round(moderate + no_response, 1)
    against_pct = round(very_poor + poor, 1)
    return support_pct, neutral_pct, against_pct


def _extract_pdf_sentiment_generic(text):
    """Fallback for PDFs that don't use the scorecard template above:
    look for 'With Us <n>%' / 'Not With Us <n>%' / 'Neutral <n>%' anywhere
    in the text."""
    def find_pct(*keywords):
        for kw in keywords:
            m = re.search(re.escape(kw) + r"[^%\d]{0,25}?(\d{1,3}(?:\.\d+)?)\s*%", text, re.IGNORECASE)
            if m:
                return float(m.group(1))
            m = re.search(r"(\d{1,3}(?:\.\d+)?)\s*%[^%\d]{0,25}?" + re.escape(kw), text, re.IGNORECASE)
            if m:
                return float(m.group(1))
        return None

    support_pct = find_pct("With Us", "Support", "In Favour")
    against_pct = find_pct("Not With Us", "Against", "Opposition")
    neutral_pct = find_pct("Neutral", "Undecided", "Swing")

    if support_pct is None or against_pct is None or neutral_pct is None:
        return None, None, None
    return round(support_pct, 1), round(neutral_pct, 1), round(against_pct, 1)


def _extract_pdf_extras(text):
    extras = {"constituency": None, "mla_score": None, "mla_grade": None, "key_names": []}

    m = _PDF_CONSTITUENCY.search(text)
    if m:
        extras["constituency"] = m.group(1).strip().title()

    m = _PDF_SCORE.search(text)
    if m:
        extras["mla_score"] = int(m.group(1))

    m = _PDF_GRADE.search(text)
    if m:
        extras["mla_grade"] = m.group(1)

    seen = set()
    names = []
    for line in text.split("\n"):
        line = line.strip()
        if " — " not in line and " - " not in line:
            continue
        sep = " — " if " — " in line else " - "
        parts = [p.strip() for p in line.split(sep)]
        if len(parts) < 2:
            continue
        name_c, label_c = parts[0], parts[1]
        if not name_c or name_c.upper() == name_c:
            continue
        if not _PDF_NAME_LABEL_LINE.match(name_c):
            continue
        if any(word in name_c.upper() for word in _PDF_NAME_NOISE):
            continue
        if not (3 <= len(label_c) <= 80):
            continue
        if name_c in seen:
            continue
        seen.add(name_c)
        label_lower = label_c.lower()
        if any(w in label_lower for w in _RISK_WORDS):
            category = "Risk / Watch"
        elif any(w in label_lower for w in _STRENGTH_WORDS):
            category = "Strength / Asset"
        else:
            category = "Mentioned"
        names.append({"name": name_c, "label": label_c, "category": category})
        if len(names) >= 6:
            break

    extras["key_names"] = names
    return extras


def _respondents_count(text):
    m = _PDF_RESPONDENTS.search(text)
    return int(m.group(1)) if m else None


@app.route("/api/ai_predict", methods=["POST"])
@admin_required
def api_ai_predict():
    if "file" not in request.files:
        return jsonify({"status": "error", "message": "No file uploaded"}), 400

    file = request.files["file"]
    if not file.filename:
        return jsonify({"status": "error", "message": "No file selected"}), 400

    filename_lower = file.filename.lower()

    # ------------------------------------------------------------
    # PDF - strategic report / score-card
    # ------------------------------------------------------------
    if filename_lower.endswith(".pdf"):
        if not PDF_SUPPORT:
            return jsonify({
                "status": "error",
                "message": "PDF support isn't installed on the server (pip install pdfplumber)."
            }), 500

        try:
            with pdfplumber.open(file) as pdf:
                text = "\n".join(page.extract_text() or "" for page in pdf.pages)
        except Exception as e:
            return jsonify({"status": "error", "message": f"Could not read PDF: {e}"}), 400

        if not text.strip():
            return jsonify({
                "status": "error",
                "message": "No readable text found in this PDF (it may be a scanned image)."
            }), 400

        support_pct, neutral_pct, against_pct = _extract_pdf_sentiment(text)
        if support_pct is None:
            support_pct, neutral_pct, against_pct = _extract_pdf_sentiment_generic(text)

        if support_pct is None:
            return jsonify({
                "status": "error",
                "message": ("Could not find recognizable voter sentiment data in this PDF "
                             "(looked for a Very Good/Moderate/Very Poor/No Response/Poor "
                             "approval breakdown, or With Us/Not With Us/Neutral percentages).")
            }), 400

        total = _respondents_count(text)
        verdict = _verdict_from_pcts(support_pct, against_pct)
        extras = _extract_pdf_extras(text)

        result = {
            "status": "success",
            "source": "pdf",
            "filename": file.filename,
            "total": total,
            "support_pct": support_pct,
            "neutral_pct": neutral_pct,
            "against_pct": against_pct,
            "good_percentage": round(100 - against_pct, 1),
            "risk_percentage": against_pct,
            "verdict": verdict,
            "constituency": extras["constituency"],
            "mla_score": extras["mla_score"],
            "mla_grade": extras["mla_grade"],
            "key_names": extras["key_names"],
            "bullets": _build_ai_bullets(verdict, support_pct, neutral_pct, against_pct),
        }
        entry = _save_prediction_entry(result)
        result["id"] = entry["id"]
        result["uploaded_by"] = entry["uploaded_by"]
        result["uploaded_at"] = entry["uploaded_at"]
        result["remarks"] = entry["remarks"]
        return jsonify(result)

    # ------------------------------------------------------------
    # EXCEL / CSV - raw voter sheet with a Leaning column
    # ------------------------------------------------------------
    try:
        if filename_lower.endswith(".csv"):
            df = pd.read_csv(file)
        else:
            df = pd.read_excel(file)
    except Exception as e:
        return jsonify({"status": "error", "message": f"Could not read file: {e}"}), 400

    df.columns = [str(x).strip() for x in df.columns]
    if "Leaning" not in df.columns:
        return jsonify({
            "status": "error",
            "message": "This file has no 'Leaning' column (With Us / Neutral / Not With Us), so it can't be scored."
        }), 400

    df["Leaning"] = df["Leaning"].replace(_LEANING_RENAME).fillna("Neutral")

    total = len(df)
    if total == 0:
        return jsonify({"status": "error", "message": "The file has no rows"}), 400

    support = int((df["Leaning"] == "With Us").sum())
    neutral = int((df["Leaning"] == "Neutral").sum())
    against = int((df["Leaning"] == "Not With Us").sum())

    support_pct = round(support / total * 100, 1)
    neutral_pct = round(neutral / total * 100, 1)
    against_pct = round(against / total * 100, 1)

    verdict = _verdict_from_pcts(support_pct, against_pct)
    good_percentage = round(100 - against_pct, 1)   # share that is not actively against
    risk_percentage = against_pct

    result = {
        "status": "success",
        "source": "sheet",
        "filename": file.filename,
        "total": total,
        "support": support,
        "neutral": neutral,
        "against": against,
        "support_pct": support_pct,
        "neutral_pct": neutral_pct,
        "against_pct": against_pct,
        "good_percentage": good_percentage,
        "risk_percentage": risk_percentage,
        "verdict": verdict,
        "bullets": _build_ai_bullets(verdict, support_pct, neutral_pct, against_pct),
    }
    entry = _save_prediction_entry(result)
    result["id"] = entry["id"]
    result["uploaded_by"] = entry["uploaded_by"]
    result["uploaded_at"] = entry["uploaded_at"]
    result["remarks"] = entry["remarks"]
    return jsonify(result)


# ==========================================================
# API - AI PREDICTION HISTORY
#   GET  /api/ai_predictions            -> every file ever analyzed on
#                                           the AI Prediction page,
#                                           newest first, each with its
#                                           Recommended Points and
#                                           whatever Remarks were saved
#                                           against it.
#   POST /api/ai_predictions/<id>/remarks -> save/update the Admin's
#                                           own notes for one analysis.
#                                           {"remarks": "..."}
# ==========================================================

@app.route("/api/ai_predictions")
@admin_required
def api_ai_predictions():
    return jsonify(list(reversed(load_ai_predictions())))


@app.route("/api/ai_predictions/<pred_id>", methods=["DELETE"])
@admin_required
def api_delete_ai_prediction(pred_id):
    with _data_lock:
        history = load_ai_predictions()
        remaining = [e for e in history if e.get("id") != pred_id]

        if len(remaining) == len(history):
            return jsonify({"status": "error", "message": "Analysis not found"}), 404

        save_ai_predictions(remaining)

    return jsonify({"status": "success", "id": pred_id})


@app.route("/api/ai_predictions/<pred_id>/remarks", methods=["POST"])
@admin_required
def api_ai_prediction_remarks(pred_id):
    payload = request.get_json(force=True, silent=True) or {}
    remarks = str(payload.get("remarks", ""))

    with _data_lock:
        history = load_ai_predictions()
        found = None
        for entry in history:
            if entry.get("id") == pred_id:
                entry["remarks"] = remarks
                entry["remarks_updated_by"] = session.get("username", "unknown")
                entry["remarks_updated_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                found = entry
                break

        if found is None:
            return jsonify({"status": "error", "message": "Analysis not found"}), 404

        save_ai_predictions(history)

    return jsonify({"status": "success", "entry": found})


# ==========================================================
# API - EXPORT LIVE DATA AS EXCEL
#   Includes every Flag / Follow_Up / Remarks / Leaning change
#   made anywhere in the app, because it reads straight from
#   data/voters.json (the same file /api/voter writes into).
# ==========================================================

@app.route("/api/export")
@admin_required
def api_export():
    # MASTER_EXCEL_PATH is kept live by sync_master_excel() on every save,
    # so this always hands out the current data - no re-generation needed
    # (and no chance of it going stale between edits and download).
    voters = load_data()
    if not os.path.exists(MASTER_EXCEL_PATH):
        sync_master_excel(voters)
    return send_file(MASTER_EXCEL_PATH, as_attachment=True,
                      download_name="Goa_Voter_Data_Live.xlsx")


# ==========================================================
# API - "SAVE PERMANENTLY" BUTTON
#   Every single flag / follow-up / support / remark / verify
#   change already rewrites the live Excel file the moment it's
#   saved (see sync_master_excel(), called from save_data()).
#   This endpoint just re-runs that sync on demand and confirms
#   it, for the "Save Changes Permanently" button on each page -
#   available to every logged-in role (Admin, Booth Officer,
#   Field Worker), not just Admin, since anyone making changes
#   should be able to confirm they're saved to the Excel file.
# ==========================================================

@app.route("/api/sync_excel", methods=["POST"])
@login_required
def api_sync_excel():
    voters = load_data()
    sync_master_excel(voters)
    return jsonify({
        "status": "success",
        "message": "All changes saved permanently to the Excel file",
        "total": len(voters),
    })


# ==========================================================
# API - 2022 ELECTION RESULTS & STRATEGIC REPORT
#   Read-only reference data (not editable through the app).
#   Loaded from data/*.json at startup - same login_required
#   protection as every other data page.
# ==========================================================

ELECTION_RESULTS_FILE = os.path.join(DATA_DIR, "election_results_2022.json")
ELECTION_SUMMARY_FILE = os.path.join(DATA_DIR, "election_summary_2022.json")
STRATEGIC_REPORT_FILE = os.path.join(DATA_DIR, "strategic_report.json")


def load_json_file(path, default):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return default


@app.route("/api/election_results")
@admin_required
def api_election_results():
    return jsonify(load_json_file(ELECTION_RESULTS_FILE, []))


@app.route("/api/election_summary")
@admin_required
def api_election_summary():
    return jsonify(load_json_file(ELECTION_SUMMARY_FILE, {"key_summary": {}, "lost_booths": []}))


@app.route("/api/strategic_report")
@admin_required
def api_strategic_report():
    return jsonify(load_json_file(STRATEGIC_REPORT_FILE, {}))


if __name__ == "__main__":
    # PORT is set automatically by hosting platforms like Render/Railway.
    # Locally it just falls back to 5000, so `python server.py` behaves
    # exactly like before.
    port = int(os.environ.get("PORT", 5000))
    debug_mode = os.environ.get("FLASK_DEBUG", "1") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug_mode)
