GOA VOTER INTELLIGENCE SYSTEM (GOVIS) — FIX NOTES v2
======================================================

WHAT WAS BROKEN, AND WHAT WAS DONE ABOUT IT
---------------------------------------------

1) KPI CARDS ("With Us" / "Without Us" / "Neutral") DIDN'T SHOW A LIST
   Fixed. Every KPI card on the Dashboard is now clickable - it opens a
   searchable popup listing every matching voter (name, house, village,
   booth, EPIC, current status). This covers Total Voters, With Us,
   Without Us, Neutral, Flagged, Follow Up, Verified and Houses.

2) AI PREDICTION PAGE DID NOTHING
   Root cause: ai.html never actually loaded ai.js - only ai_engine.js
   was included, so "Total Families", "Strong Support", "Swing Voters",
   "High Risk" and the Priority Voters table never had their numbers
   filled in. Fixed by adding the missing <script src="ai.js"> tag and
   giving the page a proper chart canvas to draw into.

3) FLAGS / FOLLOW-UP / REMARKS NEVER MADE IT INTO THE EXCEL EXPORT
   Root cause: these were only ever saved to the browser's localStorage
   - never sent back to the server - so the Excel export (which read
   straight from data/voters.json) never saw them. This also required
   running TWO separate servers at once (server.py on :5000 for pages,
   app.py on :8000 for the API), which was fragile.
   Fixed by merging everything into ONE Flask server (server.py) with
   a real API:
       GET  /api/voters        -> current live dataset
       POST /api/voter/<epic>  -> save a flag / follow-up / remark /
                                   support change straight to
                                   data/voters.json
       PUT  /api/voter         -> add a new voter (Settings page)
       POST /api/upload        -> replace the dataset from Excel/CSV
       GET  /api/export        -> download the LIVE dataset (with every
                                   change made anywhere in the app) as
                                   an .xlsx file
   Every page (Dashboard, Family Search, AI Prediction, Booth, Village,
   Reports, Settings) now reads from /api/voters and every edit action
   (Flag, Follow Up, Save Remarks, With Us/Without Us/Neutral) posts to
   /api/voter/<epic> immediately, so it's in the next Excel export too.

4) OVERSIZED / OVERLAPPING CHARTS ON THE DASHBOARD
   Root cause: there was no CSS at all constraining chart size, so
   Chart.js let the doughnut/pie charts grow to fill all available
   space (exactly what you saw in the screenshot). dashboard.html also
   had broken markup - two elements sharing id="supportChart", and a
   filter section missing its opening <div> - which threw the layout
   off. Fixed: every chart now sits in a fixed-height ".chart-box"
   container, dashboard.html's markup was rebuilt cleanly, and the
   filter row uses a proper responsive grid so nothing overlaps.

5) SMALLER BUGS FIXED ALONG THE WAY
   - dashboard.js looked up "Father/Husband Name" but the data column
     is actually "Father / Husband Name" (with spaces) - it always
     showed blank. Fixed.
   - alert() popups for every action (flag, follow up, save remark)
     replaced with small non-blocking toast notifications.
   - Every sidebar now links to all pages, including Settings (some
     pages were missing it).

HOW TO RUN IT
--------------
Only ONE server is needed now.

  1. pip install -r requirements.txt
  2. python server.py
  3. Open your browser to: http://127.0.0.1:5000

Login with one of: admin/admin123, booth/booth123, worker/worker123
(role dropdown must match: Admin, Booth Officer, or Field Worker).

DATA SENSITIVITY REMINDER (unchanged from before)
----------------------------------------------------
This app stores caste and political-leaning data tied to named
individuals, with hardcoded login credentials visible in login.js.
Before this goes near real voter data or gets submitted to any
official body, you'll want:
  - Real authentication (not hardcoded passwords visible in source)
  - HTTPS instead of plain HTTP
  - A review of India's DPDP Act 2023 / Election Commission guidance
    on collecting and storing this kind of voter data
