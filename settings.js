let voters = [];

async function loadAdmin(){
    voters = await fetchVoters();
    document.getElementById("adminTotal").innerHTML = voters.length;
}

loadAdmin();
loadRegisteredUsers();
loadActivityLog();

// =================================
// REGISTERED APP USERS
// (people who registered to use the app via register.html -
//  shows who has registered, so Admin can see EPIC No, Mobile
//  No, Booth No and the rest of their registration details)
// =================================

async function loadRegisteredUsers(){
    try {
        let res = await fetch("/api/app_users");
        let users = await res.json();

        let tbody = document.querySelector("#appUsersTable tbody");
        tbody.innerHTML = "";

        if (!users.length) {
            tbody.innerHTML = `<tr><td colspan="11" style="text-align:center;">No one has registered yet</td></tr>`;
            return;
        }

        users.forEach(u => {
            const status = u.Status || "Approved";
            const mobile = u["Mobile No"] || "";
            tbody.innerHTML += `
            <tr>
                <td>${u.Name || "-"}</td>
                <td>${u.Role || "-"}</td>
                <td>${u["EPIC No"] || "-"}</td>
                <td>${u.Gender || "-"}</td>
                <td>${u.Age || "-"}</td>
                <td>${mobile || "-"}</td>
                <td>${u.Assembly || "-"}</td>
                <td>${u["Booth No"] || "-"}</td>
                <td>${u.Registered_On || "-"}</td>
                <td>${appUserStatusPill(status)}</td>
                <td>${appUserActionButtons(mobile, status)}</td>
            </tr>
            `;
        });
    } catch (e) {
        toast("Could not load registered app users", "error");
    }
}

// Small coloured pill for the Status column.
function appUserStatusPill(status){
    const colors = { Approved: "#28a745", Pending: "#ffc107", Rejected: "#dc3545" };
    const textColor = status === "Pending" ? "black" : "white";
    const bg = colors[status] || "#6c757d";
    return `<span class="status-pill" style="background:${bg};color:${textColor};">${status}</span>`;
}

// Allow / Reject buttons for a Pending registration. Once decided,
// shows a "Move to Pending" link instead so an Admin can undo a
// mistaken Allow/Reject later.
function appUserActionButtons(mobile, status){
    if (!mobile) return "-";
    const m = mobile.replace(/'/g, "\\'");
    if (status === "Pending") {
        return `
            <button class="btn-sm btn-green" onclick="setAppUserStatus('${m}','Approved')">✔ Allow</button>
            <button class="btn-sm btn-red" onclick="setAppUserStatus('${m}','Rejected')">✘ Reject</button>
        `;
    }
    if (status === "Approved") {
        return `<button class="btn-sm btn-yellow" onclick="setAppUserStatus('${m}','Pending')">Move to Pending</button>`;
    }
    // Rejected
    return `<button class="btn-sm btn-green" onclick="setAppUserStatus('${m}','Approved')">✔ Allow</button>`;
}

async function setAppUserStatus(mobile, status){
    try {
        let res = await fetch(`/api/app_users/${encodeURIComponent(mobile)}/status`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ Status: status })
        });
        let result = await res.json();
        if (result.status === "success") {
            toast(status === "Approved" ? "User approved - they can now log in" :
                  status === "Rejected" ? "Registration rejected" : "Moved back to Pending");
            loadRegisteredUsers();
        } else {
            toast(result.message || "Could not update status", "error");
        }
    } catch (e) {
        toast("Could not reach the server", "error");
    }
}

// =================================
// ACTIVITY LOG
// (every Flag / Follow Up / support / remark change made by any
//  logged-in Field Worker or Booth Officer - so Admin can see
//  exactly who is doing what)
// =================================

// Full, unfiltered activity log fetched from the server - the "All /
// Flagged / With Us / Not With Us" pill buttons above the table filter
// a copy of this in memory, no extra server round-trip needed.
let _activityLogFull = [];
let _activityLogFilter = "all";

async function loadActivityLog(){
    try {
        let res = await fetch("/api/activity_log");
        let log = await res.json();
        _activityLogFull = log;
        renderActivityLogFiltered();
    } catch (e) {
        toast("Could not load activity log", "error");
    }
}

// Called by the pill buttons: "all" | "flagged" | "withus" | "notwithus".
function filterActivityLog(kind){
    _activityLogFilter = kind;

    document.querySelectorAll(".activity-filter-pill").forEach(function(btn){
        btn.classList.remove("activity-filter-active");
    });
    let activeId = {
        all: "activityFilterAll",
        flagged: "activityFilterFlagged",
        withus: "activityFilterWithUs",
        notwithus: "activityFilterNotWithUs",
    }[kind];
    let activeBtn = document.getElementById(activeId);
    if (activeBtn) activeBtn.classList.add("activity-filter-active");

    renderActivityLogFiltered();
}

function renderActivityLogFiltered(){
    let log = _activityLogFull;

    if (_activityLogFilter === "flagged") {
        log = log.filter(e => e.flag === "Yes");
    } else if (_activityLogFilter === "withus") {
        log = log.filter(e => e.leaning === "With Us");
    } else if (_activityLogFilter === "notwithus") {
        log = log.filter(e => e.leaning === "Not With Us");
    }

    let tbody = document.querySelector("#activityLogTable tbody");
    tbody.innerHTML = "";

    if (!log.length) {
        tbody.innerHTML = `<tr><td colspan="11" style="text-align:center;">No activity found for this filter</td></tr>`;
        return;
    }

    log.forEach(entry => {
        const rowStyle = activityLogRowStyle(entry);
        tbody.innerHTML += `
        <tr style="${rowStyle}">
            <td>${entry.timestamp || "-"}</td>
            <td>${entry.username || "-"}</td>
            <td>${entry.role || "-"}</td>
            <td>${entry.epic ? voterNameLink({ Name: entry.voter_name || "-", "EPIC No": entry.epic }) : (entry.voter_name || "-")}</td>
            <td>${entry.epic || "-"}</td>
            <td>${entry.field_label || entry.field || "-"}</td>
            <td>${entry.old_value || "-"}</td>
            <td>${entry.new_value || "-"}</td>
            <td>${entry.remarks || "-"}</td>
            <td>${entry.mobile_number || "-"}</td>
            <td>${entry.supporting_party || "-"}</td>
        </tr>
        `;
    });
}

// Colours a whole Activity Log row by that voter's status AS OF this
// change, so it's easy to scan the table at a glance:
//   Flagged (Flag = Yes)         -> purple
//   With Us                       -> green
//   Not With Us                   -> red
//   Neutral / not yet flagged     -> no colour (default row)
// Flagged takes priority since it's the most actionable status, even
// for a voter who also happens to be With Us or Not With Us.
function activityLogRowStyle(entry){
    if (entry.flag === "Yes") {
        return "background:#f1e6fb;border-left:4px solid #6f42c1;";
    }
    if (entry.leaning === "With Us") {
        return "background:#e6f6ea;border-left:4px solid #28a745;";
    }
    if (entry.leaning === "Not With Us") {
        return "background:#fbe8e8;border-left:4px solid #dc3545;";
    }
    return "";
}

// =================================
// ADD VOTER  (saved to the server, not just this browser)
// =================================

async function addVoter(){
    let name = document.getElementById("name").value.trim();
    let epic = document.getElementById("epic").value.trim();

    if (!name || !epic) {
        toast("Name and EPIC Number are required", "error");
        return;
    }

    let voter = {
        Name: name,
        "EPIC No": epic,
        "House No": document.getElementById("house").value,
        Villages: document.getElementById("village").value,
        "Booth no.": document.getElementById("booth").value,
        Age: document.getElementById("age").value,
        Gender: document.getElementById("gender").value,
        Leaning: document.getElementById("support").value,
        Party: document.getElementById("support").value === "With Us" ? "BJP" : "",
        Flag: "No",
        Follow_Up: "No",
        Remarks: "",
        Mobile_No: ""
    };

    let result = await addVoterAPI(voter);

    if (result.status === "success") {
        voters.push(voter);
        document.getElementById("adminTotal").innerHTML = voters.length;
        toast("Voter added successfully");
    } else {
        toast("Could not add voter", "error");
    }
}

// =================================
// BACKUP  (download current live data as JSON)
// =================================

function backupData(){
    let blob = new Blob([JSON.stringify(voters, null, 2)], { type: "application/json" });
    let a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "voter_backup.json";
    a.click();
}

// =================================
// RESTORE  (uploads the backup file through the same
// /api/upload endpoint used for Excel/CSV uploads)
// =================================

function restoreData(){
    let file = document.getElementById("restoreFile").files[0];
    if (!file) return toast("Select a backup file", "error");

    let reader = new FileReader();
    reader.onload = async function(){
        try {
            let parsed = JSON.parse(reader.result);
            let blob = new Blob([JSON.stringify(parsed)], { type: "application/json" });
            let form = new FormData();
            form.append("file", new File([blob], "restore.json"));
            // JSON restores go straight to the voters endpoint replace path
            // via upload isn't supported for .json, so restore locally +
            // push each record through /api/voter as a fallback.
            voters = parsed;
            toast("Backup file loaded. Re-upload as .xlsx/.csv from 'Upload Voter Database' to persist it to the server.", "success");
            document.getElementById("adminTotal").innerHTML = voters.length;
        } catch (e) {
            toast("Invalid backup file", "error");
        }
    };
    reader.readAsText(file);
}

// =================================
// EXPORT JSON (client-side snapshot of the live dataset)
// =================================

function exportJSON(){
    let blob = new Blob([JSON.stringify(voters, null, 2)], { type: "application/json" });
    let a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "voters.json";
    a.click();
}

// =================================
// EXPORT CSV (quick client-side CSV of the live dataset)
// =================================

function exportCSV(){
    let rows = ["Name,EPIC,House,Village,Booth,Age,Gender,Support,Party,Flag,Follow Up,Remarks,Mobile"];

    voters.forEach(v => {
        let row = [
            v.Name, v["EPIC No"], v["House No"], v.Villages, v["Booth no."],
            v.Age, v.Gender, v.Leaning, v.Party || "", v.Flag, v.Follow_Up,
            String(v.Remarks || "").replace(/,/g, ";"),
            v.Mobile_No || ""
        ];
        rows.push(row.join(","));
    });

    let csv = rows.join("\n");

    let blob = new Blob([csv], { type: "text/csv" });
    let a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "voter_database.csv";
    a.click();
}

// =================================
// CLEAR DATABASE (client view only - the server copy is
// untouched; reload the page to pull it back down)
// =================================

function clearDatabase(){
    if (confirm("Clear the voter list shown on this page? (The server's saved data is not affected - reload to bring it back.)")) {
        voters = [];
        document.getElementById("adminTotal").innerHTML = 0;
        toast("Local view cleared");
    }
}

// =================================
// UPLOAD EXCEL / CSV -> replaces the LIVE server dataset
// =================================

function uploadExcel(){
    let file = document.getElementById("excelFile").files[0];
    if (!file) {
        toast("Select an Excel or CSV file first", "error");
        return;
    }

    let form = new FormData();
    form.append("file", file);

    fetch("/api/upload", { method: "POST", body: form })
        .then(res => res.json())
        .then(data => {
            if (data.status === "success") {
                toast("Database uploaded: " + data.records + " voters");
                loadAdmin();
            } else {
                toast(data.message || "Upload failed", "error");
            }
        })
        .catch(() => toast("Could not reach the server", "error"));
}

// =================================
// DOWNLOAD EXCEL -> the LIVE server dataset, including every
// flag / follow up / remark / support change made anywhere
// in the app.
// =================================

function downloadExcel(){
    window.open("/api/export", "_blank");
}

// Called both after an edit made from the shared Voter Detail popup
// (common.js), and by the background live-refresh in common.js (see
// govisRefreshVotersFromServer) - so the voter total, Activity Log,
// AND the Registered App Users / approval table all stay in sync,
// without needing a manual page reload.
let govisRefreshHook = function(){
    document.getElementById("adminTotal").innerHTML = voters.length;
    loadActivityLog();
    loadRegisteredUsers();
};
