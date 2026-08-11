let voters=[];

let villageChart;

let houseListWire;

// ==============================

async function loadVillage(){

voters=await fetchVoters();

dashboard();

loadVillages();

loadBooths();

setupHouseList();

}

loadVillage();

// ==============================

function dashboard(){

let total=voters.length;

setKPIPlain("totalVillages", new Set(voters.map(v=>v.Villages)).size);

setKPIPlain("familyCount", new Set(voters.map(v=>v["House No"])).size);

setKPI("withUsCount", voters.filter(v=>v.Leaning=="With Us").length, total);

setKPI("againstCount", voters.filter(v=>v.Leaning=="Not With Us").length, total);

setKPI("neutralCount", voters.filter(v=>v.Leaning=="Neutral").length, total);

}

// ==============================

function loadVillages(){

let villages=[

...new Set(voters.map(v=>v.Villages))

].sort();

let select=document.getElementById("villageSelect");

villages.forEach(function(v){

select.innerHTML+=

`<option value="${v}">${v}</option>`;

});

select.onchange=onVillageBoothChange;

}

// ==============================

function loadBooths(){

let booths=[

...new Set(voters.map(v=>v["Booth no."]))

].sort((a, b) => Number(a) - Number(b));

let select=document.getElementById("boothSelect");

booths.forEach(function(b){

select.innerHTML+=

`<option value="${b}">${b}</option>`;

});

select.onchange=onVillageBoothChange;

}

// ==============================

function onVillageBoothChange(){

showVillage();

if(houseListWire) houseListWire.refresh();

}

// ==============================
// HOUSE NO - typing + scrollable pick-list, limited to whichever
// Village / Booth is currently selected.
// ==============================

function getVillageHouseOptions(){

let village=document.getElementById("villageSelect").value;

let booth=document.getElementById("boothSelect").value;

let pool=voters.filter(function(v){

let ok=true;

if(village!=="") ok=ok && v.Villages===village;

if(booth!=="") ok=ok && String(v["Booth no."])===String(booth);

return ok;

});

return [...new Set(pool.map(v=>String(v["House No"]).trim()))].sort();

}

function setupHouseList(){

let houseInput=document.getElementById("houseNo");

let houseSelect=document.getElementById("houseSelect");

if(!houseInput || !houseSelect) return;

houseListWire=wireSearchList(houseInput, houseSelect, getVillageHouseOptions, function(){

showVillage();

});

houseInput.addEventListener("input", showVillage);

}

// ==============================

function showVillage(){

let village=document.getElementById("villageSelect").value;

let booth=document.getElementById("boothSelect").value;

let house=document.getElementById("houseNo").value.trim();

let data=voters.filter(function(v){

let ok=true;

if(village!=="") ok=ok && v.Villages===village;

if(booth!=="") ok=ok && String(v["Booth no."])===String(booth);

if(house!=="") ok=ok && String(v["House No"]).trim().toLowerCase().includes(house.toLowerCase());

return ok;

});

drawChart(data);

render(data);

}

// ==============================

function drawChart(data){

let withUs=data.filter(v=>v.Leaning=="With Us").length;

let neutral=data.filter(v=>v.Leaning=="Neutral").length;

let against=data.filter(v=>v.Leaning=="Not With Us").length;

if(villageChart)

villageChart.destroy();

villageChart=new Chart(

document.getElementById("villageChart"),

{

type:"pie",

data:{

labels:[

"With Us",

"Neutral",

"Not With Us"

],

datasets:[{

data:[

withUs,

neutral,

against

],

backgroundColor:[

"#28a745",

"#ffc107",

"#dc3545"

]

}]

},

options:{

responsive:true,

maintainAspectRatio:false

}

}

);

}

// ==============================

function render(data){

let div=document.getElementById("villageData");

if(data.length==0){

div.innerHTML="<h3>No Data Found</h3>";

return;

}

let houses={};

data.forEach(function(v){

let h=String(v["House No"]).trim();

if(!houses[h])

houses[h]=[];

houses[h].push(v);

});

let allHtml=[];

Object.keys(houses).forEach(function(h){

let members=houses[h];

let html=`

<div class="family-card">

<h2>

🏠 House ${h}

</h2>

<p>

Family Members : ${members.length}

</p>

<table>

<tr>

<th>Name</th>

<th>Age</th>

<th>Gender</th>

<th>Caste</th>

<th>Sub-Caste</th>

<th>Support</th>

<th>Party</th>

<th>Actions</th>

<th>Remarks</th>

<th>Mobile</th>

<th>Flag Date</th>

</tr>

`;

members.forEach(function(p){

let badge="🟡";

if(p.Leaning=="With Us")

badge="🟢";

if(p.Leaning=="Not With Us")

badge="🔴";

let epic = p["EPIC No"];

html+=`

<tr>

<td>${voterNameLink(p)}</td>

<td>${p.Age}</td>

<td>${p.Gender}</td>

<td>${p.Caste || "-"}</td>

<td>${p["Sub-Caste"] || "-"}</td>

<td>${badge} ${p.Leaning}</td>

<td>${partyBlockHtml(p, "villageSetParty")}</td>

<td>
<div class="action-row-sm">
    <button class="btn-sm btn-green" onclick="villageSupport('${epic}','With Us')">With Us</button>
    <button class="btn-sm btn-red" onclick="villageSupport('${epic}','Not With Us')">Not With Us</button>
    <button class="btn-sm btn-yellow" onclick="villageSupport('${epic}','Neutral')">Neutral</button>
    <button class="btn-sm btn-purple" onclick="villageFlag('${epic}')">🚩 Flag</button>
</div>
</td>

<td>
<textarea id="villageRemark_${epic}" class="remark-box" style="min-width:160px;height:44px;">${p.Remarks || ""}</textarea>
<button class="btn-sm btn-blue" style="margin-top:4px;" onclick="villageSaveRemark('${epic}')">💾 Save</button>
</td>

<td>
<input id="mobile_${epic}" class="mobile-input" type="tel" maxlength="15" style="min-width:140px;" placeholder="Mobile number" value="${p.Mobile_No || ""}">
<button class="btn-sm btn-blue" style="margin-top:4px;" onclick="villageSaveMobile('${epic}')">💾 Save</button>
</td>

<td>
<input id="flagdate_${epic}" class="mobile-input" type="text" maxlength="20" style="min-width:140px;" placeholder="e.g. ${todayDisplayString()}" value="${p.Flag_Date || ""}">
<button class="btn-sm btn-blue" style="margin-top:4px;" onclick="villageSaveFlagDate('${epic}')">💾 Save</button>
</td>

</tr>

`;

});

html+=`

</table>

<br>

<button

class="btn btn-blue"

onclick="window.print()">

🖨 Print

</button>

</div>

`;

allHtml.push(html);

});

div.innerHTML = allHtml.join("");

}

// ======================================================
// PER-PERSON ACTIONS (Assembly Analysis) - same idea as
// Family Search / Booth Analysis / Dashboard: update the
// in-memory list AND save the change to the server so it
// shows up everywhere (Dashboard, Reports, Excel export).
// ======================================================

async function villageSupport(epic, status){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) {
        voter.Leaning = status;
        if (status === "With Us") voter.Party = "BJP";
        if (status === "Neutral") voter.Party = "";
    }
    dashboard();
    showVillage();
    await updateVoter(epic, { Leaning: status, Party: voter ? voter.Party : "" });
    toast("Support updated to \"" + status + "\"");
}

async function villageSetParty(epic, party){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Party = party;
    await updateVoter(epic, { Party: party });
    toast(party ? ("Party set to \"" + party + "\"") : "Party cleared");
}

async function villageSaveMobile(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let box = document.getElementById("mobile_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Mobile_No = text;
    await updateVoter(epic, { Mobile_No: text });
    toast("Mobile number saved");
}

async function villageFlag(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Flag = "Yes";
    dashboard();
    let res = await updateVoter(epic, { Flag: "Yes" });
    if (voter && res && res.voter && res.voter.Flag_Date) voter.Flag_Date = res.voter.Flag_Date;
    showVillage();
    toast("Person flagged");
}

async function villageSaveFlagDate(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let box = document.getElementById("flagdate_" + epic);
    let text = box ? box.value.trim() : "";
    if (voter) voter.Flag_Date = text;
    await updateVoter(epic, { Flag_Date: text });
    toast("Flag date saved");
}

async function villageFollow(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Follow_Up = "Yes";
    dashboard();
    await updateVoter(epic, { Follow_Up: "Yes" });
    toast("Follow up added");
}

async function villageVerify(epic, status){
    let voter = voters.find(x => x["EPIC No"] === epic);
    if (voter) voter.Data_Verification_Status = status;
    await updateVoter(epic, { Data_Verification_Status: status });
    toast("Marked as \"" + status + "\"");
}

async function villageSaveRemark(epic){
    let voter = voters.find(x => x["EPIC No"] === epic);
    let box = document.getElementById("villageRemark_" + epic);
    let text = box ? box.value : "";
    if (voter) voter.Remarks = text;
    await updateVoter(epic, { Remarks: text });
    toast("Remark saved");
}

// Called by the shared Voter Detail popup (common.js) after an edit
// is saved from there, so this page's table/KPIs stay in sync too.
let govisRefreshHook = function(){
    dashboard();
    showVillage();
};