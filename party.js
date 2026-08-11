// ======================================================
// GOA VOTER INTELLIGENCE SYSTEM
// party.js  -  "Party Support" page
//
// Groups every voter by who they actually support:
//   - BJP           -> everyone marked "With Us"
//   - INC / AAP / AITMC / GFP / RGP / SS(S) / NCP(AP) / NCP(SP)
//                   -> everyone marked "Not With Us" AND that
//                      specific party picked in their record
//   - IND/ND (Independent / Not Decided) -> "Not With Us" but no
//                      party chosen yet for them
//   - Neutral       -> everyone marked "Neutral"
//
// Click a party card to list everyone in that group, search within
// it, or export just that list as a CSV.
// ======================================================

let voters = [];
let activeParty = null;   // the currently selected group's key
let activeList = [];      // the currently selected group's voters

async function loadPartyPage(){
    voters = await fetchVoters();
    renderPartyCards();
    drawPartyLeadChart();
}

loadPartyPage();

// One colour per party so the cards (and the list above) are easy to
// tell apart at a glance. Falls back to the house colour for any
// party added later that isn't listed here.
const PARTY_COLORS = {
    "BJP": "#fd7e14",
    "INC": "#0074cc",
    "AAP": "#28a745",
    "AITMC": "#17a2b8",
    "GFP": "#6f42c1",
    "RGP": "#e83e8c",
    "SS(S)": "#20c997",
    "NCP(AP)": "#795548",
    "NCP(SP)": "#6610f2",
};
const UNASSIGNED_COLOR = "#dc3545";
const NEUTRAL_COLOR = "#6c757d";

function buildPartyGroups(){
    const groups = [];

    groups.push({
        key: "with_us_bjp",
        label: "🏛 BJP (With Us)",
        color: PARTY_COLORS.BJP,
        list: voters.filter(v => v.Leaning === "With Us")
    });

    OPPOSITION_PARTIES.forEach(p => {
        groups.push({
            key: "party_" + p,
            label: "🏛 " + p,
            color: PARTY_COLORS[p] || "#003366",
            list: voters.filter(v => v.Leaning === "Not With Us" && v.Party === p)
        });
    });

    groups.push({
        key: "not_with_us_unassigned",
        label: "🏳 IND/ND",
        color: UNASSIGNED_COLOR,
        list: voters.filter(v => v.Leaning === "Not With Us" && !v.Party)
    });

    groups.push({
        key: "neutral",
        label: "⚪ Neutral",
        color: NEUTRAL_COLOR,
        list: voters.filter(v => v.Leaning === "Neutral")
    });

    return groups;
}

function renderPartyCards(){
    const grid = document.getElementById("partyCardGrid");
    if (!grid) return;

    const groups = buildPartyGroups();
    const total = voters.length;

    document.getElementById("partyTotalVoters").textContent = total;

    grid.innerHTML = groups.map(g => `
        <div class="card party-card ${activeParty === g.key ? "party-card-active" : ""}"
             style="border-left-color:${g.color};"
             onclick="selectPartyGroup('${g.key}')">
            <h3>${g.label}</h3>
            <h1>${g.list.length}</h1>
            <span class="card-hint">${pctOf(g.list.length, total)} of all voters &middot; tap to view list</span>
        </div>
    `).join("");

    // Keep the open list (if any) in sync whenever the underlying data
    // changes (e.g. re-run after a fresh fetchVoters()).
    if (activeParty) {
        const found = groups.find(g => g.key === activeParty);
        if (found) openPartyList(found);
    }
}

// ======================================================
// "WHICH PARTY IS LEADING" CHART
// A combo bar + line chart (not a pie/doughnut, since those are
// already used elsewhere on Dashboard): bars show each party's raw
// voter count on the left axis, and the line traces its share of
// the total vote (%) on the right axis, so the leading party stands
// out both by bar height AND by where the line peaks.
// ======================================================

let partyLeadChart = null;

function drawPartyLeadChart(){
    const canvas = document.getElementById("partyLeadChart");
    if (!canvas || typeof Chart === "undefined") return;
    if (partyLeadChart) partyLeadChart.destroy();

    const groups = buildPartyGroups();
    const total = voters.length || 1;

    const labels = groups.map(g => g.label.replace(/^\S+\s/, ""));
    const counts = groups.map(g => g.list.length);
    const shares = groups.map(g => Number(((g.list.length / total) * 100).toFixed(1)));
    const colors = groups.map(g => g.color);

    partyLeadChart = new Chart(canvas, {
        data: {
            labels: labels,
            datasets: [
                {
                    type: "bar",
                    label: "Voters",
                    data: counts,
                    backgroundColor: colors,
                    borderRadius: 6,
                    order: 2,
                    yAxisID: "yCount"
                },
                {
                    type: "line",
                    label: "Vote Share %",
                    data: shares,
                    borderColor: "#003366",
                    backgroundColor: "#003366",
                    borderWidth: 3,
                    tension: 0.35,
                    pointRadius: 5,
                    pointHoverRadius: 7,
                    pointBackgroundColor: "#003366",
                    fill: false,
                    order: 1,
                    yAxisID: "yShare"
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: { position: "bottom" },
                title: { display: true, text: "Voters vs Vote Share by Party" }
            },
            scales: {
                yCount: {
                    beginAtZero: true,
                    position: "left",
                    title: { display: true, text: "Voters" }
                },
                yShare: {
                    beginAtZero: true,
                    position: "right",
                    grid: { drawOnChartArea: false },
                    title: { display: true, text: "Vote Share (%)" },
                    ticks: { callback: v => v + "%" }
                }
            }
        }
    });
}

function selectPartyGroup(key){
    activeParty = key;
    const groups = buildPartyGroups();
    const found = groups.find(g => g.key === key);
    if (!found) return;
    renderPartyCards();
    openPartyList(found);
    document.getElementById("partySearchBox").value = "";
    document.getElementById("partyListSection").scrollIntoView({ behavior: "smooth", block: "start" });
}

function openPartyList(group){
    activeList = group.list;
    document.getElementById("partyListSection").style.display = "block";
    document.getElementById("partyListTitle").textContent = group.label.replace(/^[^\s]+\s/, "") + " (" + group.list.length + ")";
    filterPartyList();
}

function filterPartyList(){
    const box = document.getElementById("partySearchBox");
    const q = box ? box.value.trim().toLowerCase() : "";
    const list = !q ? activeList : activeList.filter(v =>
        String(v.Name || "").toLowerCase().includes(q) ||
        String(v["House No"] || "").toLowerCase().includes(q) ||
        String(v["EPIC No"] || "").toLowerCase().includes(q) ||
        String(v.Villages || "").toLowerCase().includes(q)
    );

    const body = document.getElementById("partyListBody");
    if (!list.length) {
        body.innerHTML = `<div class="modal-empty">No voters match.</div>`;
        return;
    }

    body.innerHTML = list.map(v => `
        <div class="modal-row">
            <div class="modal-row-main">
                ${voterNameLink(v)}
                <span class="modal-row-sub">
                    EPIC ${v["EPIC No"] || "-"} &middot; House ${v["House No"] || "-"} &middot;
                    ${v.Villages || "-"} &middot; Booth ${v["Booth no."] || "-"}
                    ${v.Mobile_No ? " &middot; 📱 " + v.Mobile_No : ""}
                </span>
                ${v.Remarks ? `<span class="modal-row-remark">📝 ${v.Remarks}</span>` : ""}
            </div>
            <div class="modal-row-tags">
                <span class="status-pill" style="background:${leaningColor(v.Leaning)}">${v.Leaning || "Neutral"}</span>
                ${v.Flag === "Yes" ? `<span class="status-pill" style="background:${v.Flag_Verified === "Yes" ? "#28a745" : "#6f42c1"}">🚩 Flagged${v.Flag_Date ? " · " + v.Flag_Date : ""}</span>` : ""}
                ${v.Follow_Up === "Yes" ? `<span class="status-pill" style="background:#17a2b8">Follow Up</span>` : ""}
            </div>
        </div>
    `).join("");
}

function exportPartyListCSV(){
    if (!activeParty || !activeList.length) {
        toast("Select a party first", "error");
        return;
    }

    let rows = ["Name,EPIC,House,Village,Booth,Support,Party,Mobile"];
    activeList.forEach(v => {
        rows.push([
            v.Name, v["EPIC No"], v["House No"], v.Villages, v["Booth no."],
            v.Leaning, v.Party || "", v.Mobile_No || ""
        ].join(","));
    });

    let blob = new Blob([rows.join("\n")], { type: "text/csv" });
    let a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "party_support_" + activeParty + ".csv";
    a.click();
}

// Called by the shared Voter Detail popup (common.js) after an edit
// is saved from there, so the party groups/counts AND the leadership
// chart stay in sync too.
let govisRefreshHook = function(){
    renderPartyCards();
    drawPartyLeadChart();
};
