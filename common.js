// ======================================================
// GOVIS - COMMON.JS
// Shared helpers used by every page:
//   - fetchVoters()      -> always the live server dataset
//   - updateVoter(...)   -> save a flag/remark/leaning change
//                           back to the server (so it shows
//                           up in the Excel export too)
//   - addVoterAPI(...)   -> add a brand new voter
//   - toast(...)         -> small pop-up instead of alert()
//   - openVoterListModal(...) -> reusable "list of voters" popup
//     used by the clickable KPI cards
// ======================================================

// ----- ROLE-BASED SIDEBAR ------------------------------------------
// Admin gets the full sidebar (Dashboard, Reports, AI Prediction,
// 2022 Results, Strategic Report, Settings) - any <li> tagged
// data-role="admin" is hidden for non-Admin logins.
//
// Field Worker and Booth Officer logins are further split:
//   - Field Worker  -> ONLY Family Search
//   - Booth Officer -> Booth Analysis, Assembly Analysis, Party
//                       Support (not Family Search)
// Any <li> tagged data-hide-roles="Role Name" (comma-separated for
// more than one role) is hidden for whichever role(s) are listed.
// The real enforcement happens on the server (server.py) - this just
// keeps the menu honest so nobody sees a button for a page they
// can't open.
(function applyRoleBasedNav() {
    document.addEventListener("DOMContentLoaded", function () {
        const role = localStorage.getItem("user_role");
        if (!role) return; // login.html / register.html have no sidebar

        if (role !== "Admin") {
            document.querySelectorAll('.sidebar li[data-role="admin"]').forEach(function (li) {
                li.style.display = "none";
            });
        }

        document.querySelectorAll('.sidebar li[data-hide-roles]').forEach(function (li) {
            const hideFor = li.getAttribute("data-hide-roles").split(",").map(r => r.trim());
            if (hideFor.indexOf(role) !== -1) {
                li.style.display = "none";
            }
        });
    });
})();

// ----- SAVE CHANGES PERMANENTLY (writes to the live Excel file) ----
// Every flag / follow-up / support / remark / verify change already
// gets written into the live Excel workbook the instant it's saved
// (server.py syncs it on every /api/voter save). This just re-runs
// that sync on demand and confirms it, for the "Save Changes
// Permanently" button on Dashboard / Family Search / Booth Analysis
// / Assembly Analysis.

async function saveChangesPermanently() {
    try {
        const res = await fetch("/api/sync_excel", { method: "POST" });
        const data = await res.json();
        if (data.status === "success") {
            toast("✅ All changes saved permanently to the Excel file");
        } else {
            toast(data.message || "Could not save to Excel", "error");
        }
    } catch (e) {
        toast("Could not reach the server - is server.py running?", "error");
    }
}

// ----- LOGOUT ------------------------------------------------------
// Shared by every page's "Logout" sidebar link.

function logout() {
    fetch("/api/logout", { method: "POST" }).finally(function () {
        localStorage.removeItem("login");
        localStorage.removeItem("user_role");
        location.href = "login.html";
    });
}

// ----- DATA ACCESS -----------------------------------------------

async function fetchVoters() {
    // cache: "no-store" makes sure this always hits the server for the
    // live dataset - some browsers will otherwise serve a cached copy
    // of a GET request, which is exactly the kind of staleness that
    // makes different open tabs show different counts after an edit.
    const res = await fetch("/api/voters", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load voter data");
    return res.json();
}

async function updateVoter(epic, patch) {
    try {
        const res = await fetch("/api/voter/" + encodeURIComponent(epic), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch)
        });
        return await res.json();
    } catch (e) {
        toast("Could not reach the server - is server.py running?", "error");
        throw e;
    }
}

async function addVoterAPI(voter) {
    const res = await fetch("/api/voter", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(voter)
    });
    return res.json();
}

// ----- KPI PERCENTAGE HELPERS -----------------------------------
// Shared by every page with clickable / informational KPI cards
// (Dashboard, Booth Analysis, Assembly Analysis, AI Prediction,
// Reports) so every card shows "<count> (<percent>%)".

function pctOf(n, total) {
    if (!total) return "0%";
    return ((n / total) * 100).toFixed(1) + "%";
}

function setKPI(id, count, total) {
    let el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = count + ` <span class="card-pct">(${pctOf(count, total)})</span>`;
}

// Same as setKPI, but WITHOUT the "(xx.x%)" badge - used for KPI
// cards where a raw count reads better than a percentage of the
// whole dataset (Total Booths, Total Families, Total Villages).
function setKPIPlain(id, count) {
    let el = document.getElementById(id);
    if (!el) return;
    el.textContent = count;
}

// ----- SEARCHABLE SCROLL LISTS -----------------------------------
// Wires a text <input> to a scrollable <select size="N"> "pick
// list" (Name / EPIC No / House No filters on Family Search,
// Assembly Analysis, and the Dashboard search).
//
//   input      - the text box the user types into
//   select     - the scrollable <select> that shows matches
//   getFullList() - function returning the current full array of
//                   option strings (call-time, so it can depend on
//                   OTHER filters like Village/Booth/Gender/Age)
//   onPick(value) - optional, called when the user clicks/selects
//                   an option in the list
//
// Returns { refresh() } so the caller can rebuild the list when a
// dependent filter (e.g. Village) changes.

function wireSearchList(input, select, getFullList, onPick) {
    function render() {
        let q = input.value.trim().toLowerCase();
        let full = getFullList() || [];
        let list = q === "" ? full : full.filter(v => String(v).toLowerCase().includes(q));

        select.innerHTML = "";
        list.forEach(v => {
            let opt = document.createElement("option");
            opt.value = v;
            opt.textContent = v;
            select.appendChild(opt);
        });
    }

    input.addEventListener("input", render);

    select.addEventListener("change", function () {
        input.value = select.value;
        if (onPick) onPick(select.value);
    });

    render();

    return { refresh: render };
}



function toast(message, type) {
    type = type || "success";
    let box = document.getElementById("govisToastBox");
    if (!box) {
        box = document.createElement("div");
        box.id = "govisToastBox";
        box.className = "toast-box";
        document.body.appendChild(box);
    }
    const el = document.createElement("div");
    el.className = "toast toast-" + type;
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.classList.add("toast-show"), 10);
    setTimeout(() => {
        el.classList.remove("toast-show");
        setTimeout(() => el.remove(), 300);
    }, 2600);
}

// ----- VOTER LIST MODAL (used by clickable KPI cards) --------------

function ensureModalExists() {
    if (document.getElementById("govisModal")) return;

    const modal = document.createElement("div");
    modal.id = "govisModal";
    modal.className = "modal-overlay";
    modal.innerHTML = `
        <div class="modal-box">
            <div class="modal-header">
                <h3 id="govisModalTitle">Voters</h3>
                <span class="modal-close" onclick="closeVoterListModal()">&times;</span>
            </div>
            <input id="govisModalSearch" class="modal-search" type="text"
                   placeholder="Search by name, house no, EPIC..."
                   oninput="filterVoterListModal()">
            <div class="modal-body" id="govisModalBody"></div>
        </div>
    `;
    document.body.appendChild(modal);
    modal.addEventListener("click", function (e) {
        if (e.target === modal) closeVoterListModal();
    });
}

let _modalVoters = [];

// The shared modal can show either a list of VOTERS (the normal case)
// or a list of BOOTHS (used by the "Total Booths" KPI card, which
// drills down booth -> voters). _modalMode tracks which one is
// currently open so the search box + renderer know what to do.
let _modalMode = "voters";   // "voters" | "booths"
let _modalBooths = [];

function openVoterListModal(title, list) {
    ensureModalExists();
    _modalMode = "voters";
    _modalVoters = list;
    document.getElementById("govisModalTitle").textContent =
        title + " (" + list.length + ")";
    document.getElementById("govisModalSearch").value = "";
    renderVoterListModal(list);
    document.getElementById("govisModal").classList.add("modal-visible");
    document.body.style.overflow = "hidden";
}

// Booth-summary version of the modal - one row per booth (with its
// village + voter count) instead of one row per voter. Clicking a
// booth row opens the normal voter list, filtered to that booth.
function openBoothListModal(title, boothList) {
    ensureModalExists();
    _modalMode = "booths";
    _modalBooths = boothList;
    document.getElementById("govisModalTitle").textContent =
        title + " (" + boothList.length + ")";
    document.getElementById("govisModalSearch").value = "";
    renderBoothListModal(boothList);
    document.getElementById("govisModal").classList.add("modal-visible");
    document.body.style.overflow = "hidden";
}

function renderBoothListModal(list) {
    const body = document.getElementById("govisModalBody");
    if (!list.length) {
        body.innerHTML = `<div class="modal-empty">No booths match.</div>`;
        return;
    }
    body.innerHTML = list.map(b => `
        <div class="modal-row modal-row-clickable" onclick="showKPIModal('boothno:${b.booth}')">
            <div class="modal-row-main">
                <span class="voter-name-link">🏘 Booth ${b.booth}</span>
                <span class="modal-row-sub">${b.village || "-"} &middot; ${b.count} voter${b.count === 1 ? "" : "s"}</span>
            </div>
            <div class="modal-row-tags">
                <span class="status-pill" style="background:#0074cc">${b.count} Voters</span>
            </div>
        </div>
    `).join("");
}

function closeVoterListModal() {
    const modal = document.getElementById("govisModal");
    if (modal) modal.classList.remove("modal-visible");
    document.body.style.overflow = "";
}

function filterVoterListModal() {
    const q = document.getElementById("govisModalSearch").value.trim().toLowerCase();

    if (_modalMode === "booths") {
        if (!q) return renderBoothListModal(_modalBooths);
        const filteredBooths = _modalBooths.filter(b =>
            String(b.booth || "").toLowerCase().includes(q) ||
            String(b.village || "").toLowerCase().includes(q)
        );
        return renderBoothListModal(filteredBooths);
    }

    if (!q) return renderVoterListModal(_modalVoters);
    const filtered = _modalVoters.filter(v =>
        String(v.Name || "").toLowerCase().includes(q) ||
        String(v["House No"] || "").toLowerCase().includes(q) ||
        String(v["EPIC No"] || "").toLowerCase().includes(q) ||
        String(v.Villages || "").toLowerCase().includes(q)
    );
    renderVoterListModal(filtered);
}

// ----- POLITICAL PARTY (used by every person card) -----------------
// "With Us" always means BJP (no picker needed). "Not With Us" shows
// a scrollable pick-list of the opposition parties below so the
// specific party the voter supports can be recorded. "Neutral" shows
// no party control.

const OPPOSITION_PARTIES = ["INC", "AAP", "AITMC", "GFP", "RGP", "SS(S)", "NCP(AP)", "NCP(SP)"];

// The party a voter currently supports, for display purposes:
//   - "With Us"     -> always BJP
//   - "Not With Us" -> whichever opposition party is picked, or
//                      "IND/ND" (Independent / Not Decided) if none
//                      has been picked yet
//   - "Neutral"     -> nothing to show
function partyDisplayName(v) {
    if (v.Leaning === "With Us") return "BJP";
    if (v.Leaning === "Not With Us") return v.Party || "IND/ND";
    return "";
}

// Renders the party block for a person. `onchangeFn` is the name of a
// page-level function (e.g. "boothSetParty") that will be called as
// onchangeFn(epic, selectedParty) whenever the scroll list changes.
function partyBlockHtml(person, onchangeFn) {
    const epic = person["EPIC No"];
    const leaning = person.Leaning;
    const party = person.Party || "";

    if (leaning === "With Us") {
        return `<div class="party-block"><span class="status-pill" style="background:#003366">🏛 Party: BJP</span></div>`;
    }

    if (leaning === "Not With Us") {
        const options = OPPOSITION_PARTIES.map(p =>
            `<option value="${p}" ${party === p ? "selected" : ""}>${p}</option>`
        ).join("");
        // A normal (non-"size") dropdown: it opens when tapped, and the
        // moment a party is picked the list closes on its own and the
        // field shows just that party - e.g. tap AAP and it collapses
        // back down showing "AAP".
        return `
            <div class="party-block">
                <label class="party-label">🏛 Which party? (Not With Us)</label>
                <select class="party-select" onchange="${onchangeFn}('${epic}', this.value)">
                    <option value="">Select party...</option>
                    ${options}
                </select>
            </div>
        `;
    }

    return "";
}

// ----- MOBILE NUMBER (used by every person card, same idea as
// Remarks: a box to type into + a Save button that posts straight
// to the server). `saveFn` is the name of a page-level function
// (e.g. "boothSaveMobile") called as saveFn(epic).
function mobileBlockHtml(person, saveFn) {
    const epic = person["EPIC No"];
    const value = person.Mobile_No || "";
    return `
        <div class="mobile-block">
            <label for="mobile_${epic}">📱 Mobile Number</label>
            <input id="mobile_${epic}" class="mobile-input" type="tel" maxlength="15"
                   placeholder="Enter mobile number" value="${value}">
            <button class="btn-sm btn-blue" style="margin-top:6px;" onclick="${saveFn}('${epic}')">💾 Save Mobile</button>
        </div>
    `;
}

// ----- FLAG DATE (used by every person card, same idea as Remarks
// and Mobile Number: a box to type into + a Save button that posts
// straight to the server). The server auto-fills this with today's
// date/time the moment a voter is flagged (see api_update_voter in
// server.py), but it stays fully editable here too - so a Field
// Worker / Booth Officer / Admin can correct it or set it manually.
// `saveFn` is the name of a page-level function (e.g. "boothSaveFlagDate")
// called as saveFn(epic).
function todayDisplayString() {
    const d = new Date();
    const pad = n => String(n).padStart(2, "0");
    return pad(d.getDate()) + "-" + pad(d.getMonth() + 1) + "-" + d.getFullYear() + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

function dateBlockHtml(person, saveFn) {
    const epic = person["EPIC No"];
    const value = person.Flag_Date || "";
    return `
        <div class="mobile-block">
            <label for="flagdate_${epic}">🗓 Flag Date</label>
            <input id="flagdate_${epic}" class="mobile-input" type="text" maxlength="20"
                   placeholder="e.g. ${todayDisplayString()}" value="${value}">
            <button class="btn-sm btn-blue" style="margin-top:6px;" onclick="${saveFn}('${epic}')">💾 Save Date</button>
        </div>
    `;
}

function leaningColor(leaning) {
    if (leaning === "With Us") return "#28a745";
    if (leaning === "Not With Us") return "#dc3545";
    return "#ffc107";
}

function renderVoterListModal(list) {
    const body = document.getElementById("govisModalBody");
    if (!list.length) {
        body.innerHTML = `<div class="modal-empty">No voters match.</div>`;
        return;
    }
    body.innerHTML = list.map(v => {
        const party = partyDisplayName(v);
        // For SIR Addition / SIR Deletion rows, the Leaning ("Neutral" /
        // "With Us" / "Not With Us") pill isn't meaningful - these are
        // new/removed electoral-roll entries, not support-leaning data
        // yet - so it's hidden and the SIR pill takes its place.
        const isSirRow = v.Status === "Additions" || v.Status === "Deleted";
        return `
        <div class="modal-row">
            <div class="modal-row-main">
                ${voterNameLink(v)}
                <span class="modal-row-sub">EPIC ${v["EPIC No"] || "-"} &middot; House ${v["House No"] || "-"} &middot; ${v.Villages || "-"} &middot; Booth ${v["Booth no."] || "-"}${v.Mobile_No ? " &middot; 📱 " + v.Mobile_No : ""}</span>
                ${v.Remarks ? `<span class="modal-row-remark">📝 ${v.Remarks}</span>` : ""}
            </div>
            <div class="modal-row-tags">
                ${isSirRow ? "" : `<span class="status-pill" style="background:${leaningColor(v.Leaning)}">${v.Leaning || "Neutral"}</span>`}
                ${party ? `<span class="status-pill" style="background:#003366">🏛 ${party}</span>` : ""}
                ${v.Status === "Additions" ? `<span class="status-pill" style="background:#17a2b8">SIR Addition</span>` : ""}
                ${v.Status === "Deleted" ? `<span class="status-pill" style="background:#fd7e14">SIR Deletion</span>` : ""}
                ${v.Reason ? `<span class="status-pill" style="background:#6c757d">${v.Reason}</span>` : ""}
                ${v.Flag === "Yes" ? `<span class="status-pill" style="background:${v.Flag_Verified === "Yes" ? "#28a745" : "#6f42c1"}">🚩 Flagged${v.Flag_Date ? " · " + v.Flag_Date : ""}</span>` : ""}
                ${v.Follow_Up === "Yes" ? `<span class="status-pill" style="background:#17a2b8">Follow Up</span>` : ""}
                ${flagDoneHtml(v)}
            </div>
        </div>
    `;
    }).join("");
}

// For a flagged voter, shows a small "Done" button so the field
// worker who has contacted/verified that person can mark it done.
// Once clicked, the "Flagged" pill itself turns green (see above) -
// no separate button/pill is needed anymore, so nothing extra is
// rendered here once verified.
function flagDoneHtml(v) {
    if (v.Flag !== "Yes") return "";
    if (v.Flag_Verified === "Yes") {
        return "";
    }
    const epic = v["EPIC No"];
    return `<button class="btn-sm btn-green" onclick="markFlagDone('${epic}', event)">✔ Done</button>`;
}

// Marks a flagged voter's follow-up contact as complete. Updates the
// in-memory record (so it's reflected immediately in this modal and
// in the page behind it), saves it to the server, then re-renders
// the modal (respecting whatever search text is currently typed).
async function markFlagDone(epic, ev) {
    if (ev && ev.stopPropagation) ev.stopPropagation();
    let voter = _modalVoters.find(v => String(v["EPIC No"]) === String(epic));
    if (!voter && typeof voters !== "undefined" && Array.isArray(voters)) {
        voter = voters.find(v => String(v["EPIC No"]) === String(epic));
    }
    if (!voter) return;
    voter.Flag_Verified = "Yes";
    await updateVoter(epic, { Flag_Verified: "Yes" });
    filterVoterListModal();
    _voterDetailRefreshPage();
    toast("Marked as verified ✔");
}

// ======================================================
// VOTER DETAIL POPUP (click any voter's NAME, on any page)
// ------------------------------------------------------
// Every page that lists voters wraps the name in a small clickable
// link built by voterNameLink(voter) which calls openVoterDetail(epic).
// That looks the voter up in the CURRENT page's own `voters` array
// (every page script declares one - family.js, dashboard.js,
// booth.js, village.js, ai.js, reports.js, party.js, settings.js)
// and shows their full record in a popup on top of everything else.
//
// Edits made from this popup (Support / Flag / Follow Up / Remarks /
// Mobile / Party) are saved to the server exactly like an edit made
// from the page's own table - and, if the current page defines a
// `govisRefreshHook` function, that is called afterwards so the
// page behind the popup (its table/KPIs/charts) stays in sync too.
// ======================================================

function voterNameLink(voter) {
    const epic = (voter && voter["EPIC No"]) || "";
    const name = (voter && voter.Name) || "-";
    if (!epic) return name; // no EPIC to look up - just show the plain name
    return `<span class="voter-name-link" onclick="openVoterDetail('${epic}')" title="Click to view full details">${name}</span>`;
}

function ensureVoterDetailModalExists() {
    if (document.getElementById("govisDetailModal")) return;

    const modal = document.createElement("div");
    modal.id = "govisDetailModal";
    modal.className = "modal-overlay voter-detail-overlay";
    modal.innerHTML = `
        <div class="modal-box voter-detail-box">
            <div class="modal-header">
                <h3 id="govisDetailTitle">Voter Details</h3>
                <span class="modal-close" onclick="closeVoterDetail()">&times;</span>
            </div>
            <div class="modal-body" id="govisDetailBody"></div>
        </div>
    `;
    document.body.appendChild(modal);
    modal.addEventListener("click", function (e) {
        if (e.target === modal) closeVoterDetail();
    });
}

function openVoterDetail(epic) {
    const voter = _voterDetailFind(epic);
    if (!voter) {
        toast("Could not find that voter's details on this page", "error");
        return;
    }
    ensureVoterDetailModalExists();
    renderVoterDetail(voter);
    document.getElementById("govisDetailModal").classList.add("modal-visible");
    document.body.style.overflow = "hidden";
}

function closeVoterDetail() {
    const modal = document.getElementById("govisDetailModal");
    if (modal) modal.classList.remove("modal-visible");
    // Only release the page scroll-lock if the voter LIST popup
    // (used by the clickable KPI cards) isn't also open behind this.
    const listModal = document.getElementById("govisModal");
    if (!listModal || !listModal.classList.contains("modal-visible")) {
        document.body.style.overflow = "";
    }
}

function _voterDetailFind(epic) {
    try {
        if (typeof voters !== "undefined" && Array.isArray(voters)) {
            return voters.find(v => String(v["EPIC No"]) === String(epic)) || null;
        }
    } catch (e) { /* no page-level `voters` array on this page */ }
    return null;
}

function _voterDetailRefreshPage() {
    try {
        if (typeof govisRefreshHook === "function") govisRefreshHook();
    } catch (e) { /* current page has no refresh hook - nothing to do */ }
}

function renderVoterDetail(voter) {
    const epic = voter["EPIC No"];
    const color = leaningColor(voter.Leaning);
    const titleEl = document.getElementById("govisDetailTitle");
    if (titleEl) titleEl.textContent = voter.Name || "Voter Details";

    const body = document.getElementById("govisDetailBody");
    if (!body) return;

    body.innerHTML = `
        <div class="person-card">
            <div>
                <p><b>Father / Husband :</b> ${voter["Father / Husband Name"] || "-"}</p>
                <p><b>Age :</b> ${voter.Age || "-"}</p>
                <p><b>Gender :</b> ${voter.Gender || "-"}</p>
                <p><b>Caste :</b> ${voter.Caste || "-"}</p>
                <p><b>Sub-Caste :</b> ${voter["Sub-Caste"] || "-"}</p>
                <p><b>EPIC No :</b> ${epic || "-"}</p>
                <p><b>House No :</b> ${voter["House No"] || "-"}</p>
                <p><b>Village :</b> ${voter.Villages || "-"}</p>
                <p><b>Booth No :</b> ${voter["Booth no."] || "-"}</p>
                <p><b>Status :</b> ${voter.Status || "-"}</p>
            </div>
            <div>
                <div class="person-photo">PHOTO</div><br>
                <span class="status-pill" style="background:${color}">${voter.Leaning || "Neutral"}</span>
                ${voter.Flag === "Yes" ? `<span class="status-pill" style="background:${voter.Flag_Verified === "Yes" ? "#28a745" : "#6f42c1"}">🚩 Flagged${voter.Flag_Date ? " · " + voter.Flag_Date : ""}</span>` : ""}
                ${voter.Follow_Up === "Yes" ? `<span class="status-pill" style="background:#17a2b8">Follow Up</span>` : ""}
                ${partyBlockHtml(voter, "voterDetailSetParty")}
            </div>
        </div>

        <div class="action-row">
            <button class="btn btn-green" onclick="voterDetailSupport('${epic}','With Us')">With Us</button>
            <button class="btn btn-red" onclick="voterDetailSupport('${epic}','Not With Us')">Not With Us</button>
            <button class="btn btn-yellow" onclick="voterDetailSupport('${epic}','Neutral')">Neutral</button>
            <button class="btn btn-red" onclick="voterDetailFlag('${epic}')">🚩 Flag</button>
            <button class="btn btn-blue" onclick="voterDetailFollow('${epic}')">🔁 Follow Up</button>
        </div>

        <textarea id="detailRemark_${epic}" class="remark-box" placeholder="Enter Remarks">${voter.Remarks || ""}</textarea><br><br>
        <button class="btn btn-blue" onclick="voterDetailSaveRemark('${epic}')">💾 Save Remarks</button>

        <div class="mobile-block">
            <label for="detailMobile_${epic}">📱 Mobile Number</label>
            <input id="detailMobile_${epic}" class="mobile-input" type="tel" maxlength="15"
                   placeholder="Enter mobile number" value="${voter.Mobile_No || ""}">
            <button class="btn-sm btn-blue" style="margin-top:6px;" onclick="voterDetailSaveMobile('${epic}')">💾 Save Mobile</button>
        </div>

        <div class="mobile-block">
            <label for="detailFlagDate_${epic}">🗓 Flag Date</label>
            <input id="detailFlagDate_${epic}" class="mobile-input" type="text" maxlength="20"
                   placeholder="e.g. ${todayDisplayString()}" value="${voter.Flag_Date || ""}">
            <button class="btn-sm btn-blue" style="margin-top:6px;" onclick="voterDetailSaveFlagDate('${epic}')">💾 Save Date</button>
        </div>
    `;
}

async function voterDetailSupport(epic, status) {
    let voter = _voterDetailFind(epic);
    let party = "";
    if (voter) {
        voter.Leaning = status;
        if (status === "With Us") voter.Party = "BJP";
        if (status === "Neutral") voter.Party = "";
        party = voter.Party || "";
    }
    await updateVoter(epic, { Leaning: status, Party: party });
    if (voter) renderVoterDetail(voter);
    _voterDetailRefreshPage();
    toast("Support updated to \"" + status + "\"");
}

async function voterDetailSetParty(epic, party) {
    let voter = _voterDetailFind(epic);
    if (voter) voter.Party = party;
    await updateVoter(epic, { Party: party });
    _voterDetailRefreshPage();
    toast(party ? ("Party set to \"" + party + "\"") : "Party cleared");
}

async function voterDetailFlag(epic) {
    let voter = _voterDetailFind(epic);
    if (voter) voter.Flag = "Yes";
    const res = await updateVoter(epic, { Flag: "Yes" });
    if (voter && res && res.voter && res.voter.Flag_Date) voter.Flag_Date = res.voter.Flag_Date;
    if (voter) renderVoterDetail(voter);
    _voterDetailRefreshPage();
    toast("Person flagged");
}

async function voterDetailSaveFlagDate(epic) {
    let voter = _voterDetailFind(epic);
    let box = document.getElementById("detailFlagDate_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Flag_Date = text;
    await updateVoter(epic, { Flag_Date: text });
    _voterDetailRefreshPage();
    toast("Flag date saved");
}

async function voterDetailFollow(epic) {
    let voter = _voterDetailFind(epic);
    if (voter) voter.Follow_Up = "Yes";
    await updateVoter(epic, { Follow_Up: "Yes" });
    if (voter) renderVoterDetail(voter);
    _voterDetailRefreshPage();
    toast("Follow up added");
}

async function voterDetailSaveMobile(epic) {
    let voter = _voterDetailFind(epic);
    let box = document.getElementById("detailMobile_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Mobile_No = text;
    await updateVoter(epic, { Mobile_No: text });
    _voterDetailRefreshPage();
    toast("Mobile number saved");
}

async function voterDetailSaveRemark(epic) {
    let voter = _voterDetailFind(epic);
    let box = document.getElementById("detailRemark_" + epic);
    let text = box ? box.value : "";
    if (voter) voter.Remarks = text;
    await updateVoter(epic, { Remarks: text });
    _voterDetailRefreshPage();
    toast("Remark saved");
}

// ======================================================
// LIVE CROSS-PAGE REFRESH
// ----------------------------------------------------------
// This app has no live server push - every page loads its own copy
// of the voter list once, at page load. That's why editing a few
// voters (flag / remarks / mobile / With Us / Not With Us) could
// show DIFFERENT counts on different pages: whichever tabs/pages
// were opened (or last loaded) before those edits happen simply
// never found out about them - Dashboard might still be showing the
// snapshot from 10 minutes ago while Booth Analysis was reloaded a
// minute ago and Party Support was just opened.
//
// This keeps every page's numbers in sync automatically: it
// re-fetches the live voter list from the server and asks the
// CURRENT page to redraw itself - using each page's own
// `govisRefreshHook` (the same function already used right after an
// edit made ON that page, so it only recomputes/redraws the current
// view - it does not reset search boxes, dropdown filters, or
// scroll position) - whenever:
//   - the tab regains focus or becomes visible again (the most
//     common case: edit on one tab/page, switch to another)
//   - the page is restored from the browser's back/forward cache
//   - every GOVIS_REFRESH_INTERVAL_MS in the background, as a safety
//     net so numbers stay live even if nobody switches tabs (e.g. an
//     Admin who just leaves Dashboard open while Field Workers make
//     changes elsewhere)
// ======================================================

let _govisLastRefresh = 0;
let _govisRefreshing = false;
const GOVIS_REFRESH_THROTTLE_MS = 4000;   // never refresh more than once every 4s
const GOVIS_REFRESH_INTERVAL_MS = 15000;  // background poll while the tab is visible

async function govisRefreshVotersFromServer(force) {
    // Pages with no page-level `voters` array (login/register) have
    // nothing to refresh.
    if (typeof voters === "undefined") return;
    if (_govisRefreshing) return;

    const now = Date.now();
    if (!force && (now - _govisLastRefresh) < GOVIS_REFRESH_THROTTLE_MS) return;

    _govisRefreshing = true;
    try {
        const fresh = await fetchVoters();
        // This assignment updates the SAME top-level `voters` binding
        // declared with `let voters = []` in the page's own script
        // (dashboard.js / booth.js / party.js / etc.) - classic
        // <script> tags on one page share a single global scope, so
        // common.js can read and reassign it directly. This is the
        // same cross-script pattern already used elsewhere (e.g.
        // markFlagDone() above reads this same `voters` binding).
        voters = fresh;
        _govisLastRefresh = Date.now();
        if (typeof govisRefreshHook === "function") govisRefreshHook();
    } catch (e) {
        // A background refresh failing shouldn't interrupt whatever
        // the user is doing - the next trigger (focus/interval) will
        // just try again.
    } finally {
        _govisRefreshing = false;
    }
}

(function setupGovisLiveRefresh() {
    document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "visible") govisRefreshVotersFromServer(true);
    });
    window.addEventListener("focus", function () {
        govisRefreshVotersFromServer();
    });
    // Bfcache restore (browser Back/Forward button) - the page's own
    // scripts don't re-run in this case, so without this the page
    // would keep showing whatever was on screen when the user
    // navigated away, however old that is.
    window.addEventListener("pageshow", function (e) {
        if (e.persisted) govisRefreshVotersFromServer(true);
    });
    setInterval(function () {
        // Only poll while the tab is actually visible/foregrounded,
        // so background tabs don't waste requests.
        if (document.visibilityState === "visible") govisRefreshVotersFromServer();
    }, GOVIS_REFRESH_INTERVAL_MS);
})();
