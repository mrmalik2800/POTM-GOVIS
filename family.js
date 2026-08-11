// ============================================
// FAMILY SEARCH
// ============================================

let voters = [];

async function loadFamily(){
    voters = await fetchVoters();
    loadFilters();
}

loadFamily();

// ============================================
// FILTERS
// ============================================

function loadFilters(){
    let villages = [...new Set(voters.map(x => x.Villages))].sort();
    villages.forEach(v => {
        document.getElementById("village").innerHTML += `<option>${v}</option>`;
    });

    let booths = [...new Set(voters.map(x => x["Booth no."]))].sort((a, b) => Number(a) - Number(b));
    booths.forEach(v => {
        document.getElementById("booth").innerHTML += `<option>${v}</option>`;
    });

    let allHouses = [...new Set(voters.map(x => String(x["House No"]).trim()).filter(Boolean))].sort();
    let allNames = [...new Set(voters.map(x => x.Name).filter(Boolean))].sort();
    let allEpics = [...new Set(voters.map(x => x["EPIC No"]).filter(Boolean))].sort();

    wireSearchList(
        document.getElementById("houseSearch"),
        document.getElementById("houseSelect"),
        () => allHouses,
        () => searchFamily()
    );

    wireSearchList(
        document.getElementById("nameSearch"),
        document.getElementById("nameSelect"),
        () => allNames,
        () => searchFamily()
    );

    wireSearchList(
        document.getElementById("epicSearch"),
        document.getElementById("epicSelect"),
        () => allEpics,
        () => searchFamily()
    );
}

// ============================================
// SEARCH
// ============================================

function searchFamily(){
    let house = document.getElementById("houseSearch").value.trim().toLowerCase();
    let village = document.getElementById("village").value;
    let booth = document.getElementById("booth").value;
    let name = document.getElementById("nameSearch").value.trim().toLowerCase();
    let epic = document.getElementById("epicSearch").value.trim().toLowerCase();

    let list = voters.filter(v => {
        let ok = true;
        if (house !== "") ok = ok && String(v["House No"]).trim().toLowerCase().includes(house);
        if (village !== "") ok = ok && v.Villages === village;
        if (booth !== "") ok = ok && String(v["Booth no."]) === booth;
        if (name !== "") ok = ok && String(v.Name || "").toLowerCase().includes(name);
        if (epic !== "") ok = ok && String(v["EPIC No"] || "").toLowerCase().includes(epic);
        return ok;
    });

    renderFamilies(list);
}

// ============================================
// FAMILY VIEW
// ============================================

let lastFamilyList = [];

function renderFamilies(data){
    lastFamilyList = data;
    let div = document.getElementById("familyResults");

    if (data.length === 0) {
        div.innerHTML = `<div class="family-card"><h2>No Family Found</h2></div>`;
        return;
    }

    let houses = {};
    data.forEach(v => {
        let h = String(v["House No"]).trim();
        if (!houses[h]) houses[h] = [];
        houses[h].push(v);
    });

    let allHtml = [];

    Object.keys(houses).forEach(function(h){
        let members = houses[h];
        let html = `
        <div class="family-card">
            <div class="family-title">
                🪪 EPIC No : ${members[0]["EPIC No"] || "-"} &nbsp;|&nbsp; 🏠 House No : ${h}<br>
                Village : ${members[0].Villages}<br>
                Booth : ${members[0]["Booth no."]}<br>
                Family Members : ${members.length}
            </div>
        `;

        members.forEach(function(p){
            let color = "#ffc107";
            if (p.Leaning == "With Us") color = "#28a745";
            if (p.Leaning == "Not With Us") color = "#dc3545";

            let epic = p["EPIC No"];

            html += `
            <div class="person-card">
                <div>
                    <h2 class="voter-name-link" onclick="openVoterDetail('${epic}')" title="Click to view full details">${p.Name}</h2>
                    <p><b>Father/Husband :</b> ${p["Father / Husband Name"] || ""}</p>
                    <p><b>Age :</b> ${p.Age}</p>
                    <p><b>Gender :</b> ${p.Gender}</p>
                    <p><b>Caste :</b> ${p.Caste || "-"}</p>
                    <p><b>Sub-Caste :</b> ${p["Sub-Caste"] || "-"}</p>
                    <p><b>EPIC :</b> ${epic}</p>
                    <p><b>Status :</b> ${p.Status}</p>
                </div>
                <div>
                    <div class="person-photo">PHOTO</div><br>
                    <span class="status-pill" style="background:${color}">${p.Leaning}</span>
                    ${partyBlockHtml(p, "familySetParty")}
                </div>
            </div>

            <textarea id="remark_${epic}" class="remark-box" style="margin-top:10px;">${p.Remarks || ""}</textarea>
            <br><br>

            <div class="action-row">
                <button class="btn btn-green" onclick="support('${epic}','With Us')">With Us</button>
                <button class="btn btn-red" onclick="support('${epic}','Not With Us')">Not With Us</button>
                <button class="btn btn-yellow" onclick="support('${epic}','Neutral')">Neutral</button>
                <button class="btn btn-blue" onclick="saveRemark('${epic}')">Save Remark</button>
                <button class="btn btn-red" onclick="flag('${epic}')">Flag</button>
            </div>

            ${mobileBlockHtml(p, "familySaveMobile")}
            ${dateBlockHtml(p, "familySaveFlagDate")}
            <hr>
            `;
        });

        html += `
            <center><button class="btn btn-blue" onclick="window.print()">🖨 Print Family</button></center>
        </div>
        `;

        allHtml.push(html);
    });

    div.innerHTML = allHtml.join("");
}

// ============================================
// ACTIONS - saved to the server (data/voters.json) so they
// show up on the Dashboard, Reports, and the Excel export.
// ============================================

async function support(epic, status){
    let voter = voters.find(x => x["EPIC No"] == epic);
    voter.Leaning = status;
    if (status === "With Us") voter.Party = "BJP";
    if (status === "Neutral") voter.Party = "";
    renderFamilies(lastFamilyList);
    await updateVoter(epic, { Leaning: status, Party: voter.Party });
    toast("Support updated to \"" + status + "\"");
}

async function familySetParty(epic, party){
    let voter = voters.find(x => x["EPIC No"] == epic);
    if (voter) voter.Party = party;
    await updateVoter(epic, { Party: party });
    toast(party ? ("Party set to \"" + party + "\"") : "Party cleared");
}

async function familySaveMobile(epic){
    let voter = voters.find(x => x["EPIC No"] == epic);
    let box = document.getElementById("mobile_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Mobile_No = text;
    await updateVoter(epic, { Mobile_No: text });
    toast("Mobile number saved");
}

async function saveRemark(epic){
    let voter = voters.find(x => x["EPIC No"] == epic);
    let text = document.getElementById("remark_" + epic).value;
    voter.Remarks = text;
    await updateVoter(epic, { Remarks: text });
    toast("Remark saved");
}

async function flag(epic){
    let voter = voters.find(x => x["EPIC No"] == epic);
    voter.Flag = "Yes";
    let res = await updateVoter(epic, { Flag: "Yes" });
    if (voter && res && res.voter && res.voter.Flag_Date) voter.Flag_Date = res.voter.Flag_Date;
    renderFamilies(lastFamilyList);
    toast("Person flagged");
}

async function familySaveFlagDate(epic){
    let voter = voters.find(x => x["EPIC No"] == epic);
    let box = document.getElementById("flagdate_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Flag_Date = text;
    await updateVoter(epic, { Flag_Date: text });
    toast("Flag date saved");
}

async function follow(epic){
    let voter = voters.find(x => x["EPIC No"] == epic);
    voter.Follow_Up = "Yes";
    await updateVoter(epic, { Follow_Up: "Yes" });
    toast("Follow up added");
}

async function verify(epic, status){
    let voter = voters.find(x => x["EPIC No"] == epic);
    voter.Data_Verification_Status = status;
    await updateVoter(epic, { Data_Verification_Status: status });
    toast("Marked as \"" + status + "\"");
}

// Called by the shared Voter Detail popup (common.js) after an edit
// is saved from there, so this page's family cards stay in sync too.
let govisRefreshHook = function(){
    renderFamilies(lastFamilyList);
};
