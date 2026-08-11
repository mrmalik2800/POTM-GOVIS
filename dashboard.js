// ======================================================
// GOA VOTER INTELLIGENCE SYSTEM
// dashboard.js
// ======================================================

// Global Data
let voters = [];
let filtered = [];

// Load data straight from the server (the single source of truth)
async function loadData() {
    voters = await fetchVoters();
    filtered = [...voters];
    loadDashboard();
}

loadData();

// ======================================================
// DASHBOARD
// ======================================================

function loadDashboard() {
    updateKPIs();
    loadVillages();
    loadBooths();
    drawChart();
    setupHouseList();

    document.getElementById("familyContainer").innerHTML = `
        <div class="empty-hint">Search a House Number to View Family Details</div>
    `;
}

// ======================================================
// KPI
// ======================================================

function updateKPIs(){
    let total = voters.length;

    setKPI("totalVoters", total, total);

    let booths = [...new Set(voters.map(x => String(x["Booth no."]).trim()))];
    setKPIPlain("totalBooths", booths.length); // raw count, no (%) badge - same idea as Houses

    setKPI("withUs", voters.filter(x => x.Leaning === "With Us").length, total);

    setKPI("withoutUs", voters.filter(x => x.Leaning === "Not With Us").length, total);

    setKPI("neutral", voters.filter(x => x.Leaning === "Neutral").length, total);

    setKPI("flagCount", voters.filter(x => x.Flag === "Yes").length, total);

    let houses = [...new Set(voters.map(x => String(x["House No"]).trim()))];
    let houseCountEl = document.getElementById("houseCount");
    if (houseCountEl) houseCountEl.innerHTML = houses.length; // no (%) shown for Houses

    // SIR (Special Intensive Revision) additions/deletions - driven by
    // the Status column ("Additions" / "Deleted" / "Active").
    setKPI("sirAdditions", voters.filter(x => x.Status === "Additions").length, total);
    setKPI("sirDeletions", voters.filter(x => x.Status === "Deleted").length, total);
}

// ======================================================
// CLICKABLE KPI CARDS -> VOTER LIST MODAL
// ======================================================

function showKPIModal(kind){
    // "Total Booths" card -> a drill-down list of booths (not voters).
    // Clicking a booth inside that list then opens the normal voter
    // list for just that booth.
    if (kind === "boothsummary") {
        let map = {};
        voters.forEach(v => {
            let b = String(v["Booth no."]).trim();
            if (!map[b]) map[b] = { booth: b, village: v.Villages, count: 0 };
            map[b].count++;
        });
        let boothList = Object.values(map).sort((a, b) => Number(a.booth) - Number(b.booth));
        openBoothListModal("Total Booths", boothList);
        return;
    }
    if (typeof kind === "string" && kind.indexOf("boothno:") === 0) {
        let boothNo = kind.slice("boothno:".length);
        let list = voters.filter(v => String(v["Booth no."]).trim() === boothNo);
        openVoterListModal("Booth " + boothNo + " Voters", list);
        return;
    }

    let list = [];
    let title = "Voters";

    if (kind === "all")        { list = voters; title = "All Voters"; }
    if (kind === "withus")     { list = voters.filter(v => v.Leaning === "With Us"); title = "With Us"; }
    if (kind === "withoutus")  { list = voters.filter(v => v.Leaning === "Not With Us"); title = "Not With Us"; }
    if (kind === "neutral")    { list = voters.filter(v => v.Leaning === "Neutral"); title = "Neutral"; }
    if (kind === "flagged")    { list = voters.filter(v => v.Flag === "Yes"); title = "Flagged Voters"; }
    if (kind === "followup")   { list = voters.filter(v => v.Follow_Up === "Yes"); title = "Follow Up Voters"; }
    if (kind === "verified")   { list = voters.filter(v => String(v.Data_Verification_Status).toLowerCase() === "verified"); title = "Verified Voters"; }
    if (kind === "siradditions") { list = voters.filter(v => v.Status === "Additions"); title = "SIR Additions"; }
    if (kind === "sirdeletions") { list = voters.filter(v => v.Status === "Deleted"); title = "SIR Deletions"; }
    if (kind === "houses") {
        // one row per unique house
        let seen = new Set();
        list = voters.filter(v => {
            let h = String(v["House No"]).trim();
            if (seen.has(h)) return false;
            seen.add(h);
            return true;
        });
        title = "Houses";
    }

    openVoterListModal(title, list);
}

// ======================================================
// FILTERS
// ======================================================

function loadVillages(){
    let village = document.getElementById("village");
    let list = [...new Set(voters.map(x => x.Villages))].sort();
    list.forEach(v => {
        let option = document.createElement("option");
        option.value = v;
        option.innerHTML = v;
        village.appendChild(option);
    });
    village.addEventListener("change", refreshHouseList);
}

function loadBooths(){
    let booth = document.getElementById("booth");
    let list = [...new Set(voters.map(x => x["Booth no."]))].sort((a, b) => Number(a) - Number(b));
    list.forEach(v => {
        let option = document.createElement("option");
        option.value = v;
        option.innerHTML = v;
        booth.appendChild(option);
    });
    booth.addEventListener("change", refreshHouseList);
}

// ======================================================
// HOUSE NO - typing + scrollable pick-list, limited to whichever
// Village / Booth / Gender / Age is currently selected.
// ======================================================

let houseListWire;

function getDashboardHouseOptions(){
    let village = document.getElementById("village").value;
    let booth = document.getElementById("booth").value;
    let gender = document.getElementById("gender").value;
    let age = document.getElementById("age").value;

    let pool = voters.filter(function(v){
        let ok = true;
        if (village !== "All") ok = ok && v.Villages === village;
        if (booth !== "All") ok = ok && String(v["Booth no."]) === booth;
        if (gender !== "All") ok = ok && v.Gender === gender;
        if (age !== "") ok = ok && Number(v.Age) >= Number(age);
        return ok;
    });

    return [...new Set(pool.map(v => String(v["House No"]).trim()))].sort();
}

function setupHouseList(){
    let houseInput = document.getElementById("house");
    let houseSelect = document.getElementById("houseSelectList");
    if (!houseInput || !houseSelect) return;

    houseListWire = wireSearchList(houseInput, houseSelect, getDashboardHouseOptions, function(){
        searchHouse();
    });

    document.getElementById("gender").addEventListener("change", refreshHouseList);
    document.getElementById("age").addEventListener("input", refreshHouseList);
}

function refreshHouseList(){
    if (houseListWire) houseListWire.refresh();
}

// ======================================================
// EXACT HOUSE SEARCH
// ======================================================

function searchHouse(){
    let house = document.getElementById("house").value.trim().toLowerCase();
    let village = document.getElementById("village").value;
    let booth = document.getElementById("booth").value;
    let gender = document.getElementById("gender").value;
    let age = document.getElementById("age").value;

    filtered = voters.filter(function(v){
        let ok = true;

        if (house !== "") {
            ok = ok && String(v["House No"]).trim().toLowerCase().includes(house);
        }
        if (village !== "All") {
            ok = ok && v.Villages === village;
        }
        if (booth !== "All") {
            ok = ok && String(v["Booth no."]) === booth;
        }
        if (gender !== "All") {
            ok = ok && v.Gender === gender;
        }
        if (age !== "") {
            ok = ok && Number(v.Age) >= Number(age);
        }
        return ok;
    });

    updateSearchTotals();
    showFamilies();
}

// ======================================================
// SEARCH TOTALS - shows how many voters matched the current
// search, and (when Male/Female is picked in the Gender filter)
// highlights that specific total, e.g. "Total Males: 42".
// ======================================================

function updateSearchTotals(){
    let el = document.getElementById("searchTotals");
    if (!el) return;

    if (!filtered.length) {
        el.innerHTML = "";
        return;
    }

    let gender = document.getElementById("gender").value;
    let maleCount = filtered.filter(v => String(v.Gender).toLowerCase() === "male").length;
    let femaleCount = filtered.filter(v => String(v.Gender).toLowerCase() === "female").length;

    let headline;
    if (gender === "Male") headline = `Total Males: ${maleCount}`;
    else if (gender === "Female") headline = `Total Females: ${femaleCount}`;
    else headline = `Total Voters: ${filtered.length}`;

    el.innerHTML = `
        <span class="search-total-headline">${headline}</span>
        <span class="search-total-sub">👨 Males: ${maleCount} &nbsp;&middot;&nbsp; 👩 Females: ${femaleCount} &nbsp;&middot;&nbsp; Total: ${filtered.length}</span>
    `;
}

// ======================================================
// RESET
// ======================================================

function resetSearch(){
    document.getElementById("house").value = "";
    document.getElementById("age").value = "";
    document.getElementById("gender").value = "All";
    document.getElementById("booth").value = "All";
    document.getElementById("village").value = "All";

    filtered = [...voters];

    refreshHouseList();

    let totalsEl = document.getElementById("searchTotals");
    if (totalsEl) totalsEl.innerHTML = "";

    document.getElementById("familyContainer").innerHTML = `
        <div class="empty-hint">Search a House Number to View Family Details</div>
    `;
}

// ======================================================
// FAMILY CARDS
// ======================================================

function showFamilies(){
    let container = document.getElementById("familyContainer");
    container.innerHTML = "";

    if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-hint empty-hint-error">No Records Found</div>`;
        return;
    }

    // Group by House Number
    let houses = {};
    filtered.forEach(function(v){
        let key = String(v["House No"]).trim();
        if (!houses[key]) houses[key] = [];
        houses[key].push(v);
    });

    let allHtml = [];

    Object.keys(houses).forEach(function(house){
        let members = houses[house];
        let village = members[0].Villages;
        let booth = members[0]["Booth no."];

        let html = `
        <div class="family-card">
            <div class="family-title">
                🪪 EPIC No : ${members[0]["EPIC No"] || "-"} &nbsp;|&nbsp; 🏠 House No : ${house}<br>
                Village : ${village}<br>
                Booth : ${booth}<br>
                Total Members : ${members.length}
            </div>
        `;

        members.forEach(function(person){
            html += personCard(person);
        });

        html += `
            <center>
                <button class="btn btn-blue" onclick="printFamily('${house}')">🖨 Print Family</button>
            </center>
        </div>
        `;

        allHtml.push(html);
    });

    container.innerHTML = allHtml.join("");
}

// ======================================================
// PERSON CARD
// ======================================================

function personCard(person){
    let color = "#ffc107";
    if (person.Leaning === "With Us") color = "#28a745";
    if (person.Leaning === "Not With Us") color = "#dc3545";

    let epic = person["EPIC No"];

    return `
    <div class="person-card">
        <div>
            <h2 class="voter-name-link" onclick="openVoterDetail('${epic}')" title="Click to view full details">${person.Name}</h2>
            <p><b>Father / Husband :</b> ${person["Father / Husband Name"] || ""}</p>
            <p><b>Age :</b> ${person.Age}</p>
            <p><b>Gender :</b> ${person.Gender}</p>
            <p><b>Caste :</b> ${person.Caste || "-"}</p>
            <p><b>Sub-Caste :</b> ${person["Sub-Caste"] || "-"}</p>
            <p><b>EPIC :</b> ${epic}</p>
            <p><b>Status :</b> ${person.Status}</p>
        </div>
        <div>
            <div class="person-photo">PHOTO</div><br>
            <span class="status-pill" style="background:${color}">${person.Leaning}</span>
            ${partyBlockHtml(person, "dashboardSetParty")}
        </div>
    </div>

    <div class="action-row">
        <button class="btn btn-green" onclick="changeSupport('${epic}','With Us')">WITH US</button>
        <button class="btn btn-red" onclick="changeSupport('${epic}','Not With Us')">NOT WITH US</button>
        <button class="btn btn-yellow" onclick="changeSupport('${epic}','Neutral')">NEUTRAL</button>
        <button class="btn btn-red" onclick="flagPerson('${epic}')">🚩 FLAG</button>
    </div>

    <textarea id="remark_${epic}" class="remark-box" placeholder="Enter Remarks">${person.Remarks || ""}</textarea><br><br>
    <button class="btn btn-blue" onclick="saveRemark('${epic}')">💾 Save Remarks</button>

    ${mobileBlockHtml(person, "dashboardSaveMobile")}
    ${dateBlockHtml(person, "dashboardSaveFlagDate")}
    <hr>
    `;
}

// ======================================================
// ACTIONS - each of these updates the in-memory list AND
// saves the change to the server so it's included in the
// Excel export.
// ======================================================

async function changeSupport(epic, status){
    let voter = voters.find(x => x["EPIC No"] === epic);
    voter.Leaning = status;
    if (status === "With Us") voter.Party = "BJP";
    if (status === "Neutral") voter.Party = "";
    updateKPIs();
    searchHouse();
    drawChart();
    await updateVoter(epic, { Leaning: status, Party: voter.Party });
    toast("Support updated to \"" + status + "\"");
}

async function dashboardSetParty(epic, party){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Party = party;
    await updateVoter(epic, { Party: party });
    toast(party ? ("Party set to \"" + party + "\"") : "Party cleared");
}

async function dashboardSaveMobile(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let box = document.getElementById("mobile_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Mobile_No = text;
    await updateVoter(epic, { Mobile_No: text });
    toast("Mobile number saved");
}

async function flagPerson(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    voter.Flag = "Yes";
    updateKPIs();
    let res = await updateVoter(epic, { Flag: "Yes" });
    if (voter && res && res.voter && res.voter.Flag_Date) voter.Flag_Date = res.voter.Flag_Date;
    showFamilies();
    toast("Person flagged");
}

async function dashboardSaveFlagDate(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let box = document.getElementById("flagdate_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Flag_Date = text;
    await updateVoter(epic, { Flag_Date: text });
    toast("Flag date saved");
}

async function followPerson(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    voter.Follow_Up = "Yes";
    updateKPIs();
    await updateVoter(epic, { Follow_Up: "Yes" });
    toast("Follow up added");
}

async function verifyPerson(epic, status){
    let voter = voters.find(x => x["EPIC No"] === epic);
    voter.Data_Verification_Status = status;
    updateKPIs();
    await updateVoter(epic, { Data_Verification_Status: status });
    toast("Marked as \"" + status + "\"");
}

async function saveRemark(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let text = document.getElementById("remark_" + epic).value;
    voter.Remarks = text;
    await updateVoter(epic, { Remarks: text });
    toast("Remarks saved");
}

// ======================================================
// PRINT FAMILY
// ======================================================

function printFamily(house){
    let content = document.body.innerHTML;
    let printData = document.querySelector("#familyContainer").innerHTML;
    document.body.innerHTML = printData;
    window.print();
    document.body.innerHTML = content;
    location.reload();
}

// ======================================================
// CHART.JS DASHBOARD
// ======================================================

let supportChart = null;
let boothChart = null;
let villageChart = null;
let genderChart = null;

const CHART_OPTS_BASE = {
    responsive: true,
    maintainAspectRatio: false
};

function drawChart(){
    drawSupportChart();
    drawBoothChart();
    drawVillageChart();
    drawGenderChart();
}

function drawSupportChart(){
    let ctx = document.getElementById("supportChart");
    if (!ctx) return;
    if (supportChart) supportChart.destroy();

    let withUs = voters.filter(v => v.Leaning === "With Us").length;
    let withoutUs = voters.filter(v => v.Leaning === "Not With Us").length;
    let neutral = voters.filter(v => v.Leaning === "Neutral").length;

    supportChart = new Chart(ctx, {
        type: "doughnut",
        data: {
            labels: ["With Us", "Not With Us", "Neutral"],
            datasets: [{
                data: [withUs, withoutUs, neutral],
                backgroundColor: ["#28a745", "#dc3545", "#ffc107"],
                borderWidth: 2
            }]
        },
        options: Object.assign({}, CHART_OPTS_BASE, {
            plugins: { legend: { position: "bottom" }, title: { display: true, text: "Support Overview" } }
        })
    });
}

function drawBoothChart(){
    let canvas = document.getElementById("boothChart");
    if (!canvas) return;
    if (boothChart) boothChart.destroy();

    let map = {};
    let boothVillage = {}; // booth no. -> village name, so the tooltip can show both
    voters.forEach(v => {
        let b = v["Booth no."];
        map[b] = (map[b] || 0) + 1;
        if (!boothVillage[b]) boothVillage[b] = v.Villages;
    });

    boothChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: Object.keys(map),
            datasets: [{ label: "Voters", data: Object.values(map), backgroundColor: "#0074cc" }]
        },
        options: Object.assign({}, CHART_OPTS_BASE, {
            plugins: {
                legend: { display: false },
                title: { display: true, text: "Voters per Booth" },
                tooltip: {
                    callbacks: {
                        // Village name + Booth no. as the tooltip title...
                        title: function(items){
                            if (!items.length) return "";
                            let b = items[0].label;
                            return (boothVillage[b] || "-") + " - Booth " + b;
                        },
                        // ...and the voter count as the tooltip body line.
                        label: function(item){
                            return "Voters: " + item.formattedValue;
                        }
                    }
                }
            }
        })
    });
}

function drawVillageChart(){
    let canvas = document.getElementById("villageChart");
    if (!canvas) return;
    if (villageChart) villageChart.destroy();

    let map = {};
    voters.forEach(v => {
        let village = v.Villages;
        map[village] = (map[village] || 0) + 1;
    });

    villageChart = new Chart(canvas, {
        type: "bar",
        data: {
            labels: Object.keys(map),
            datasets: [{ label: "Population", data: Object.values(map), backgroundColor: "#003366" }]
        },
        options: Object.assign({}, CHART_OPTS_BASE, {
            plugins: { legend: { display: false }, title: { display: true, text: "Population per Village" } }
        })
    });
}

function drawGenderChart(){
    let canvas = document.getElementById("genderChart");
    if (!canvas) return;
    if (genderChart) genderChart.destroy();

    let male = voters.filter(v => String(v.Gender).toLowerCase() === "male").length;
    let female = voters.filter(v => String(v.Gender).toLowerCase() === "female").length;

    genderChart = new Chart(canvas, {
        type: "pie",
        data: {
            labels: ["Male", "Female"],
            datasets: [{ data: [male, female], backgroundColor: ["#007bff", "#ff4081"] }]
        },
        options: Object.assign({}, CHART_OPTS_BASE, {
            plugins: { legend: { position: "bottom" }, title: { display: true, text: "Gender Split" } }
        })
    });
}

// Called by the shared Voter Detail popup (common.js) after an edit
// is saved from there, so this page's KPIs/table/charts stay in sync.
let govisRefreshHook = function(){
    updateKPIs();
    searchHouse();
    drawChart();
};
